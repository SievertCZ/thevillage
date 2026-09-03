// THE TICK
//
// One phase of world time. The order matters and is fixed:
//
//   1. world processes   - harvest, spoilage, prices, hunger. No minds involved.
//   2. queued intents    - whatever external minds submitted since last tick.
//   3. native cognition  - inhabitants this repository thinks for.
//   4. consequences      - relationship decay, deaths, office vacancies.
//
// External intents are resolved BEFORE native ones on purpose: a person or an
// external agent who committed to an act should not lose the race to a loop
// that runs at machine speed.

import { all, one, run } from '../core/db.ts';
import type { ActionIntent, Good, ID } from '../core/types.ts';
import { PHASES } from '../core/types.ts';
import { clamp01 } from '../core/util.ts';
import { decide, driftMotivation, driftNeeds } from '../agent/native.ts';
import { sawThat, witnessPlace } from '../agent/beliefs.ts';
import { suspect as suspectOf } from './crime.ts';
import { execute, type World } from './engine.ts';
import { decayFeelings } from './relationships.ts';
import { ageEveryone, ate, burnADay, conditionDrift, die, theStarving } from './survival.ts';
import { yieldMultiplier } from './estate.ts';
import { electionDawn } from './elections.ts';
import { onboardingDawn } from './onboarding.ts';
import { addToTreasury, treasury } from './estate.ts';
import { DUES_INTERVAL_DAYS, FOOD_DAYS, OFFICE_STIPEND, REFERENCE_PRICE, STIPEND_INTERVAL_DAYS, WEEKLY_DUES } from './wages.ts';
import {
  MAINTENANCE_COIN,
  SETTLEMENT_COIN,
  WORKING_AGE,
  bearChild,
  birthOutcome,
  due as pregnanciesDue,
  drawAttraction,
  newbornMotivation,
  siblingsOf,
  keptBy,
  nameChild,
  recordBirth,
  contextOfChild,
  judgementOf,
  openSupport as openSupportFor,
  recordMissed,
  standingCostOf,
  supportDue,
  surnameFor,
} from './birth.ts';
import { commonStore, distributeParishRelief, intoCommonStore, looseSpoilage, outOfCommonStore, sacksForTheWinter, spoilStored } from './granary.ts';
import { livestockDay } from './livestock.ts';
import { seasonAt, turnTheYear, yearOf } from './seasons.ts';
import { bondBetween, createBond } from './relationships.ts';
import { NATURES } from '../core/nature.ts';
import { worldShocks } from './shocks.ts';
import { outsideWorld } from './warfare.ts';
import { combatUpkeep } from './combat.ts';

/**
 * How much of a good the whole village is holding. Scarcity is a fact about
 * the village, not about one shelf: a bakery with an empty counter beside a
 * granary with seventy sacks is a distribution problem, and charging famine
 * prices for it is how bread reached eleven coin.
 */
function totalHeld(world: World, good: string): number {
  const r = one<{ s: number | null }>(
    world.db, 'SELECT SUM(qty) AS s FROM inventory WHERE good = ?', good,
  );
  return r?.s ?? 0;
}

/**
 * THE AGE AT WHICH A PERSON BEGINS TO DECIDE.
 *
 * Below it a child is carried, fed and watched; it has wants, and no way to
 * pursue any of them that the grammar could carry. Three, because that is
 * roughly when a person can cross a room on an errand of their own and say
 * what they came for, and both of those are preconditions of every verb in the
 * world.
 *
 * It sits beside `WORKING_AGE` in spirit and would be better beside it in
 * `birth.ts`, with the rest of what an age means. It is here because that file
 * belongs to somebody else this round.
 */
const MINDED_AGE = 3;

/** Intents submitted through the World Adapter, waiting for the next tick. */
const pending: ActionIntent[] = [];

export function queueIntent(intent: ActionIntent): void {
  pending.push(intent);
}

export function pendingCount(): number {
  return pending.length;
}

export type TickReport = {
  tick: number;
  day: number;
  phase: string;
  accepted: number;
  rejected: number;
  events: number;
  externalAccepted: number;
};

export function tick(world: World): TickReport {
  const t0 = world.tick;
  const time = world.time(t0);
  let accepted = 0;
  let rejected = 0;
  let externalAccepted = 0;
  const eventsBefore = countEvents(world);

  // --- 0. ARRIVE FIRST ----------------------------------------------------
  //
  // A journey has to land BEFORE anybody decides anything, and this used to run
  // afterwards. The gap it left was measured twice: a three-phase trip set
  // `busyUntilTick` to 7, the world declared the traveller free on tick 7, and
  // the arrival happened on tick 8. Anything they chose to do in that one free
  // tick overwrote `busyWith` - and the journey vanished. No event, no message,
  // three phases of walking simply gone, and the character still standing where
  // they set out from ten ticks later.
  //
  // Putting it first closes the gap entirely: you are travelling, and then you
  // are there, and there is no phase in between where you are neither.
  // Anybody whose journey has ended arrives. Travel is the one act that
  // finishes somewhere other than where it started, so the world has to do the
  // last step on their behalf.
  for (const c of world.livingCharacters()) {
    if (!c.busyWith || !c.busyWith.startsWith('travel:')) continue;
    if (c.busyUntilTick > world.tick) continue;
    const destId = c.busyWith.slice('travel:'.length);
    const dest = world.place(destId);
    if (!dest) continue;
    world.moveCharacter(c.id, destId);
    world.setBusy(c.id, world.tick, null);
    world.emit({
      type: 'Arrived',
      placeId: destId,
      actorId: c.id,
      visibility: 'local',
      salience: 0.15,
      process: true,
      textKey: 'ev.arrived',
      textParams: { actor: c.name, place: dest.name },
    });
  }

  // --- 1. processes of the world -----------------------------------------
  worldProcesses(world);

  // Everyone standing somewhere sees what is on its shelves. This is the only
  // way stock knowledge enters an agent's head - being there, or being told.
  for (const place of world.places()) witnessPlace(world, place.id);

  // --- 2. intents from external minds -------------------------------------
  const queued = pending.splice(0, pending.length);
  for (const intent of queued) {
    const res = execute(world, intent);
    if (res.ok) {
      accepted++;
      externalAccepted++;
      world.recordIntent(intent, true, null, res.eventId);
    } else {
      rejected++;
      world.recordIntent(intent, false, res.reason, null);
    }
  }

  // --- 3. native cognition -------------------------------------------------
  //
  // Everyone decides FIRST, from the world as it stands at the top of the
  // phase, and only then does anything resolve. Deciding and acting one
  // character at a time would let each agent see the world already rearranged
  // by the agents before it - a subtler kind of divine access, and one that
  // makes every intent valid by construction.
  //
  // Simultaneous decision is what produces honest contention: two people reach
  // for the last loaf, one of them gets it, and the other is refused. That
  // refusal is not a bug. It is the world telling somebody they were wrong.
  const decisions: ActionIntent[] = [];
  for (const c of world.livingCharacters()) {
    if (c.mind !== 'native') continue;
    driftNeeds(world, c);
    // Once a day, wants shift with circumstances: a sated need stops
    // motivating, and a starving man thinks of nothing else.
    if (world.tick % 4 === 0) driftMotivation(world, c);
    // A NEWBORN DOES NOT DECIDE ANYTHING.
    //
    // This loop ran cognition for every living native mind with no age filter
    // at all, and the world duly gave a child born at The Lantern House its
    // first five phases: rest, rest, walk to the café, speak to Maya Fenn, walk
    // to the chapel - aged sixteen days. By the twelfth phase it was working a
    // field. It also walked out of the room it was born in, which is what
    // `test/birth.test.ts` catches: nobody is born somewhere their mother was
    // not standing, and a newborn does not follow her about either.
    //
    // The needs above still drift, because a metabolism is not a mind: an
    // infant grows hungry, tired and lonely on the same clock as everybody, and
    // it can starve, be grieved for and be inherited from. It simply has no
    // intentions the world can execute. What happens instead is that somebody
    // feeds it - see `childrenAreFed`.
    if (c.age < MINDED_AGE) continue;
    const fresh = world.character(c.id);
    if (!fresh || fresh.busyUntilTick > world.tick) continue;
    const intent = decide(world, fresh);
    if (intent) decisions.push(intent);
  }

  for (const intent of decisions) {
    const res = execute(world, intent);
    if (res.ok) {
      accepted++;
      world.recordIntent(intent, true, null, res.eventId);
    } else {
      rejected++;
      world.recordIntent(intent, false, res.reason, null);
    }
  }


  // --- 4. consequences -----------------------------------------------------
  // Everyone's allowance of small acts refills with the new phase.
  run(world.db, 'UPDATE characters SET intent_quota = 30 WHERE alive = 1');
  decayFeelings(world.db, world.tick);
  starvation(world);
  // The herd. Flesh goes on in summer only, condition falls on neglect, and a
  // beast forgotten long enough dies - which is a real loss of real capital and
  // somebody's fault.
  livestockDay(world.db, world.tick);
  // GRAIN ROTS, AND UNDER A BED IT ROTS FASTER.
  //
  // This is the arithmetic that makes a granary worth its fee, and without it
  // hoarding at home was strictly better than storing - so one man ended a
  // hundred and twenty days sitting on 478 sacks, more than a year's food for
  // the whole village, while twenty-four people starved around him. He had no
  // reason to sell, store, lend or give any of it away, because keeping it cost
  // him nothing at all.
  //
  // A fifth of a private hoard goes over a winter against four hundredths of a
  // stored one. That is the pressure: a heap too big to eat is a heap losing
  // value every morning, and the answer to it is a granary, a buyer, or a
  // neighbour who will owe you.
  // THE PARISH FEEDS ITS OWN, IN WINTER.
  //
  // Twenty-four people starved in a hundred and twenty days while one man sat
  // on four hundred and seventy-eight sacks. The village had a common store,
  // a bailiff, and a written rule about relief - and nothing ever called it,
  // so a granary full of parish grain watched its neighbours die.
  //
  // Only in winter, only for those nearest to it, and only from what the
  // parish actually holds. A man with three days of his own is not a case for
  // relief, and the roll is ordered by who is closest to the end.
  parishFeedsTheHungry(world);
  parishBuysIn(world);
  spoilEverything(world);
  bornToday(world);
  keepOwed(world);
  // BLOWS FROM OUTSIDE. Probabilistic processes bound to the state of the
  // world - hail on specific fields, fever in crowded rooms, murrain in an
  // unwatered herd, and above it all a war that occasionally reaches down and
  // takes six specific men. The world is not a closed dish.
  // Once a day, at dawn. This ran every phase at first, which quadrupled every
  // probability in the shock layer - fever alone took twenty-six people in a
  // hundred and twenty days, four times the rate its numbers were written for.
  if (world.time().phase === 'dawn' && world.tick > 0) {
    worldShocks(world);
    outsideWorld(world);
  }
  // Fights age, unanswered calls fall back to covering up, wounds heal or
  // fester. Runs every phase; the heavy accounting gates itself to dawn.
  combatUpkeep(world);
  landRecovers(world);
  fillVacantOffices(world);
  bailiffInvestigates(world);

  world.advanceTick();
  return {
    tick: t0,
    day: time.day,
    phase: time.phase,
    accepted,
    rejected,
    events: countEvents(world) - eventsBefore,
    externalAccepted,
  };
}

function countEvents(world: World): number {
  const r = one<{ n: number }>(world.db, 'SELECT COUNT(*) AS n FROM events');
  return r ? r.n : 0;
}

/**
 * Things that happen because the world is a place, not because anyone decided.
 * These are the roots of most causal chains.
 */
function worldProcesses(world: World): void {
  const time = world.time();

  // A day of life passes for everybody at dawn: they grow a day older, their
  // bodies drift with what they have been doing, and those who ran out of time
  // do not see the morning.
  if (time.phase === 'dawn' && world.tick > 0) {
    for (const gone of ageEveryone(world.db, world.tick, world.rng)) {
      world.emit({
        type: 'Died',
        // A DEATH HAPPENS SOMEWHERE, and until now it happened nowhere.
        //
        // Eighteen deaths in a sixty-day run - the elected bailiff among them -
        // carried no place, so not one of them reached the feed of the room the
        // body was in, not one became the grief card the client already draws,
        // and the weekly chronicle, which reads by place, dropped every one.
        // The village never learned that its bailiff was dead. Dying does not
        // move anybody: the row still says where they were standing.
        placeId: world.character(gone.id)?.placeId ?? null,
        actorId: gone.id,
        visibility: 'public',
        salience: 0.9,
        process: true,
        textKey: 'ev.diedAge',
        textParams: { actor: gone.name, age: gone.age },
      });
    }
    conditionDrift(world.db, world.tick);
  }

  // A day of living costs a day of food, for everybody, before anyone is
  // measured against the end of it.
  if (time.phase === 'dawn' && world.tick > 0) burnADay(world.db);

  // And then the ones who cannot feed themselves are fed, before the world
  // counts who has run out.
  if (time.phase === 'dawn' && world.tick > 0) childrenAreFed(world);

  // Nobody starves quietly overnight. Seven days from the last meal, checked
  // in the open at dawn, so a death is always something the village saw coming.
  if (time.phase === 'dawn' && world.tick > 0) {
    for (const c of theStarving(world.db, world.tick)) {
      // Where they were when it caught up with them. Read before the death is
      // written only because that is the order it happened in; the column
      // survives either way.
      const where = world.character(c.id)?.placeId ?? null;
      const left = die(world.db, c.id, world.tick, 'hunger');
      world.emit({
        type: 'Died',
        placeId: where,
        actorId: c.id,
        visibility: 'public',
        salience: 1,
        process: true,
        textKey: 'ev.diedHunger',
        textParams: { actor: c.name, days: c.days },
      });
      // The starving rarely leave anything - if they had had coin they would
      // have bought bread - but if they do, somebody gets it.
      if (left && (left.coin > 0 || left.goods.length > 0 || left.places > 0)) {
        const heir = world.character(left.heirId);
        if (heir) {
          world.emit({
            type: 'Inherited',
            placeId: null,
            actorId: left.heirId,
            targetId: c.id,
            visibility: 'public',
            salience: 0.4,
            process: true,
            textKey: 'ev.inherited',
            textParams: { actor: heir.name, target: c.name, coin: Math.round(left.coin) },
          });
        }
      }
    }
  }

  // The common purse: dues in once a week, an office's stipend out every day.
  //
  // Dues and stipends both fall on the same morning, once a week. The sums are
  // in docs/economy-0.1.md and enforced by test/economy.test.ts: fifteen in,
  // five out, and the surplus is what a bailiff can build with.
  if (time.phase === 'dawn' && world.tick > 0) {
    const day = Math.floor(world.tick / 4);
    if (day % DUES_INTERVAL_DAYS === 0) {
      let collected = 0;
      for (const c of world.livingCharacters()) {
        if (c.coin < WEEKLY_DUES) continue;
        world.addCoin(c.id, -WEEKLY_DUES);
        collected += WEEKLY_DUES;
      }
      if (collected > 0) {
        addToTreasury(world.db, collected);
        world.emit({
          type: 'DuesCollected',
          placeId: null,
          visibility: 'public',
          salience: 0.3,
          process: true,
          textKey: 'ev.duesCollected',
          textParams: { coin: Math.round(collected * 10) / 10 },
        });
      }
    }

    // Offices are paid weekly, on the same morning the dues come in.
    if (day % STIPEND_INTERVAL_DAYS === 0) {
    for (const c of world.livingCharacters()) {
      const stipend = OFFICE_STIPEND[c.office] ?? 0;
      if (stipend <= 0) continue;
      const purse = treasury(world.db);
      const paid = Math.min(stipend, purse);
      if (paid <= 0) {
        world.emit({
          type: 'StipendMissed',
          placeId: null,
          actorId: c.id,
          visibility: 'public',
          salience: 0.5,
          process: true,
          textKey: 'ev.stipendMissed',
          textParams: { actor: c.name, office: `office.${c.office}` },
        });
        continue;
      }
      addToTreasury(world.db, -paid);
      world.addCoin(c.id, paid);
    }
    }
  }

  // A WAGE IS PAID FOR A SHIFT, AND IT IS PAID ONCE.
  //
  // A daily settlement used to run here as well, and the two paths paid the
  // same morning's work twice: Tovin handed Sefa six coin at dawn and 4.8 again
  // for the very shift it was meant to cover, on an arrangement written at 5.5.
  // One employment collected five times in a single day. Coin was not minted -
  // it came out of the master's purse - but a day's labour cost him four days'
  // wages, which is not the economy anybody balanced.
  //
  // The shift is the authoritative path (`work` and `tend` in engine.ts), for
  // three reasons. `wages.ts` is written in coin PER SHIFT and every price in
  // the world is solved backwards from that table, so paying per day was
  // measuring against a number that does not exist. A shift is also the only
  // moment the world knows what the work actually was - a day at the forge is
  // not a day in a field, and a wage in kind can only be paid out of the heap
  // that was just lifted, which is what feeds a hungry man on a broke master's
  // land. And it is where the arrears already accrue: an employer who cannot
  // find the coin still gets his `WagesMissed` and his `unpaid_days`, so the
  // spiral this block was written for is reachable without it.
  //
  // What is genuinely lost is the idle employer who never acts and is never in
  // arrears. That is now correct rather than missing: nobody worked, so nothing
  // is owed. An employer who wants to settle up anyway still has `pay_wages`.

  // THE SEASON, WHICH UNTIL NOW DID NOT EXIST.
  //
  // A block here used to add six to nine sacks to each landowner's store every
  // dawn, out of nothing, for ever. It was written before the year had halves
  // and it quietly outranked everything built since: over two game-years it
  // minted 658 sacks the world had not grown, 337 of them in WINTER, when the
  // fields are shut and the whole point is that there is nothing coming in.
  // Thirty per cent of the food in this village was counterfeit, and
  // `turnTheYear` - correct since the day it was written - had never once
  // mattered.
  //
  // Nothing replaces it, because a harvest is not a process. Grain enters the
  // world in exactly one way now: somebody works a field and lifts it out of a
  // standing crop that was sown in spring and runs out. That is the invariant.
  //
  // The turn of the year is announced, because a village knows what day the
  // fields shut.
  const turn = turnTheYear(world.db, world.tick);
  if (turn) {
    if (turn.sown > 0) {
      world.emit({
        type: 'Sown',
        placeId: null,
        visibility: 'public',
        salience: 0.6,
        process: true,
        textKey: 'ev.sown',
        textParams: { qty: Math.round(turn.sown), year: yearOf(world.tick) },
      });
    } else {
      // DOŽÍNKY. The harvest is in - or lost - and either way the village
      // gathers, because that is what villages did the day the fields shut:
      // the one appointment in the year that nobody arranges and nobody
      // misses. For one day the square pulls everybody in, tongues loosen,
      // and half the year's courtships begin at this table. A player who
      // knows the date has a reason to be there; that is the whole point of
      // a festival in a real-clock game.
      world.emit({
        type: 'HarvestFeast',
        placeId: null,
        visibility: 'public',
        salience: 0.95,
        process: true,
        textKey: turn.lost > 20 ? 'ev.feastThin' : 'ev.feast',
        textParams: { qty: Math.round(turn.lost) },
      });
      // What is still standing when the frost comes is lost. This is the oldest
      // reason in the world to get the harvest in, and the number is a reproach.
      world.emit({
        type: 'FieldsShut',
        placeId: null,
        visibility: 'public',
        salience: turn.lost > 20 ? 0.8 : 0.5,
        process: true,
        textKey: turn.lost > 0 ? 'ev.fieldsShutLosing' : 'ev.fieldsShut',
        textParams: { qty: Math.round(turn.lost) },
      });
    }
  }

  // Prices drift toward scarcity. Nobody decides this; it is arithmetic, and
  // it is what turns a bad harvest into an argument at the bakery.
  if (time.phase === 'noon') {
    for (const place of world.places()) {
      if (!place.ownerId) continue;
      const rows = all<{ good: string; price: number }>(
        world.db,
        'SELECT good, price FROM prices WHERE place_id = ?',
        place.id,
      );
      for (const r of rows) {
        const meta = world.priceMeta(place.id, r.good as Good);
        if (!meta) continue;
        const stock = world.stock(place.ownerId, r.good as Good);
        // Scarcity pulls the price up, glut pulls it down, and in between it
        // drifts back toward the reference. Mean reversion is what stops the
        // loop from running away.
        const pull = stock < 2 ? 1.6 : stock > 10 ? 0.7 : 1;
        // The reference the constitution sets, not whatever the seed happened
        // to write. A bakery that had drifted to a reference of seven was
        // charging eleven for a loaf and calling it arithmetic.
        const reference = REFERENCE_PRICE[r.good] ?? meta.reference;
        const target = reference * pull;
        const drifted = r.price + (target - r.price) * 0.25;

        // Prices may move; a staple may not leave the constitution by an order
        // of magnitude. In ordinary times bread sits between 0.7 and 2 times
        // its reference. Only genuine scarcity - almost nothing on the shelf
        // anywhere in the village - opens the crisis band, and even a famine
        // stops at four. A loaf at eleven should mean a historical event, not
        // a Tuesday.
        const scarce = totalHeld(world, r.good) < 6;
        const ceiling = reference * (scarce ? 4 : 2);
        const floor = reference * 0.7;
        const next = Math.max(floor, Math.min(ceiling, Math.round(drifted * 10) / 10));
        if (Math.abs(next - r.price) >= 0.1) {
          world.setPrice(place.id, r.good as Good, next);
          world.emit({
            type: 'PriceDrift',
            placeId: place.id,
            visibility: 'public',
            salience: 0.12,
            process: true,
            textKey: 'ev.priceDrift',
            textParams: { good: `good.${r.good}`, place: place.name, price: next },
          });
        }
      }
    }
  }
}

/**
 * A CHILD EATS FROM THE FAMILY STORE.
 *
 * Nothing in this world had ever fed a child. Under-twelves stayed alive by
 * working fields at eight months old, which is exactly how the missing age gate
 * stayed invisible for so long: cognition was standing in for a parent. Close
 * that gate without this and every child born starves inside nine days, and the
 * village that finally learned to make people would be killing all of them.
 *
 * `keptBy` has existed since households did and had never once been called. It
 * answers precisely the right question - whose larder does this child eat from,
 * the household first and then any parent outside it - and this is the one
 * place in the world that needs the answer. Nobody DECIDES to feed their child
 * any more than anybody decides to give birth; it is what a household IS, so it
 * is written here beside the harvest and not as a verb.
 *
 * It comes out of a real store or it does not happen. A family with nothing
 * cannot feed anybody, and then the child goes hungry alongside them - which is
 * the pressure, and the reason the parish keeps a common store at all.
 */
function childrenAreFed(world: World): void {
  // Porridge before ale, for a child.
  const forAChild: Good[] = ['bread', 'meat', 'grain', 'ale'];
  for (const child of world.livingCharacters()) {
    if (child.age >= WORKING_AGE) continue;
    // A day still in them is a day they do not need feeding.
    if ((child.foodDays ?? 0) >= 1) continue;
    for (const keeper of keptBy(world.db, child.id)) {
      if (keeper === child.id) continue;
      // A whole unit or nothing: a family that cannot spare a loaf has not got
      // one to halve, and `ate` books meals whole.
      const good = forAChild.find((g) => world.stock(keeper, g) >= 1);
      if (!good) continue;
      world.addStock(keeper, good, -1);
      ate(world.db, child.id, good, world.tick);
      break;
    }
  }
}

/** Hunger has consequences, otherwise it is not pressure. */
function starvation(world: World): void {
  for (const c of world.livingCharacters()) {
    const hunger = clamp01(c.needs.hunger ?? 0);
    if (hunger < 0.85) continue;
    world.setTruth('starving', c.id, null, 1);
    // Announce it once per day so the village can notice and respond.
    if (world.time().phase === 'dusk') {
      world.emit({
        type: 'Hunger',
        placeId: c.placeId,
        actorId: c.id,
        visibility: 'local',
        salience: 0.4,
        process: true,
        textKey: 'ev.hunger',
        textParams: { actor: c.name },
      });
    }
  }
}

/**
 * An office nobody holds is an opening, and an opening is the cheapest way to
 * start a political contest. The bailiff's term lapses on day two.
 */
/**
 * THE BAILIFF LOOKS INTO THINGS.
 *
 * The crime layer was half alive: forty-six thefts recorded, a hundred and
 * twenty-one suspicions genuinely held by real people, and not one accusation
 * in sixty days. Evidence accumulated and nothing ever came of it, which reads
 * deader than having no crime system at all - a player can be robbed, be seen
 * being robbed, and watch the village do precisely nothing.
 *
 * The missing step is investigation, and it belongs to the office rather than
 * to the physics. A bailiff has a reason to look into things that no private
 * villager has: it is the job he was elected to, and the parish takes a share
 * of every fine. So once a day he examines whatever the village is most sure
 * about, and if it will stand up he brings the charge himself.
 *
 * He goes through the ordinary `accuse` verb, not a private back door. The same
 * standard of proof applies to him as to anybody, he can be wrong, and when he
 * is wrong it costs him his standing exactly as it would cost anybody else.
 * An office is a reason to act, never a licence.
 */
function bailiffInvestigates(world: World): void {
  if (world.tick % PHASES.length !== 2) return; // once a day, at noon
  const bailiff = one<{ id: string; place_id: string }>(
    world.db,
    "SELECT id, place_id FROM characters WHERE office = 'bailiff' AND alive = 1",
  );
  if (!bailiff) return;

  // What the village is most sure about: the open crime carrying the most
  // accumulated suspicion, weighted by what the scene itself gave away.
  const lead = one<{ culprit_id: string; crime_id: string; weight: number; good: string }>(
    world.db,
    `SELECT c.culprit_id, c.id AS crime_id, c.good,
            IFNULL(SUM(s.weight), 0) + c.evidence AS weight
       FROM crimes c
       LEFT JOIN suspicions s ON s.crime_id = c.id
      WHERE c.solved_tick IS NULL
        AND c.culprit_id != ?
      GROUP BY c.id
      ORDER BY weight DESC
      LIMIT 1`,
    bailiff.id,
  );
  if (!lead || lead.weight < 0.9) return;

  // Looking into it is itself an act: he forms his own view of the matter,
  // which is what lets him meet the standard of proof at all.
  suspectOf(world.db, bailiff.id, lead.culprit_id, lead.crime_id, 0.45, world.tick);
  sawThat(world, bailiff.id, 'stole', lead.culprit_id, lead.good, 1);

  const accused = world.character(lead.culprit_id);
  if (!accused || !accused.alive) return;

  const intent = world.makeIntent(
    bailiff.id,
    'accuse',
    { target: accused.id, crime: lead.good },
    {
      goalId: null,
      beliefIds: [],
      causeEventIds: [],
      memoryIds: [],
      score: 1,
      alternatives: [],
      decidedBy: 'utility',
      externalReasonRefs: null,
    },
  );
  execute(world, intent);
}

/**
 * THE LAND COMES BACK.
 *
 * Every phase the crop grows a little toward what the ground can hold. A field
 * worked flat this morning is not worth walking to this afternoon, and by
 * tomorrow it is worth walking to again - which is the whole reason a village
 * has seasons of plenty and seasons of going without, and the reason anybody
 * ever bothered to store anything.
 */
/**
 * WHOEVER IS DUE.
 *
 * The village could not replace anybody. Every death was permanent, every long
 * run ended smaller than it began, and the most consequential thing two people
 * can do to each other resolved as a number moving. This is the other end of
 * that.
 *
 * A birth is written here rather than in a handler because nobody DECIDES to
 * give birth - it is the clock arriving, like a harvest or a winter, and the
 * one thing in the world that adds a person to it.
 */
function bornToday(world: World): void {
  for (const p of pregnanciesDue(world.db, world.tick)) {
    const mother = world.character(p.motherId);
    if (!mother || !mother.alive) {
      recordBirth(world.db, p.id, world.tick, 'birth.motherDiedBefore');
      continue;
    }
    const father = p.fatherId ? world.character(p.fatherId) : null;
    const outcome = birthOutcome(
      { age: mother.age, condition: mother.condition, foodDays: mother.foodDays ?? 0 },
      world.rng,
    );
    recordBirth(world.db, p.id, world.tick, outcome.why);

    if (!outcome.child) {
      world.emit({
        type: 'Stillbirth',
        placeId: mother.placeId,
        actorId: mother.id,
        visibility: 'local',
        salience: 0.9,
        textKey: 'ev.stillbirth',
        textParams: { mother: mother.name },
      });
    } else {
      const gender = world.rng.chance(0.5) ? 'f' : 'm';
      const surname = surnameFor(father ? father.name : null, mother.name);
      const name = nameChild(world.db, gender, surname, world.rng);
      // A nature of its own, drawn rather than inherited: two warm parents may
      // raise a watchful child, which is true of people and keeps a nature what
      // this world says it is - an initial condition, never a destiny.
      const nature = NATURES[world.rng.int(NATURES.length)];
      const child = bearChild(world.db, {
        id: `ch_${mother.id.slice(3)}_${world.tick}`,
        name,
        gender,
        attractedTo: drawAttraction(gender, world.rng),
        placeId: mother.placeId,
        motherId: mother.id,
        fatherId: father ? father.id : null,
        natureId: nature.id,
        sensitivities: JSON.stringify(nature.sensitivities),
        motivation: JSON.stringify(newbornMotivation(world.rng)),
        needs: JSON.stringify({ hunger: 0.2, belonging: 0.3, rest: 0.2 }),
        tick: world.tick,
      });
      if (child) {
        createBond(world.db, `bond_${child}_m`, 'parent', mother.id, child, world.tick, {
          strength: 0.9, publicKnowledge: true,
        });
        if (father) {
          createBond(world.db, `bond_${child}_f`, 'parent', father.id, child, world.tick, {
            strength: 0.8, publicKnowledge: true,
          });
        }
        for (const sib of siblingsOf(world.db, mother.id, father ? father.id : null, child)) {
          createBond(world.db, `bond_${child}_s_${sib}`, 'sibling', sib, child, world.tick, {
            strength: 0.7, publicKnowledge: true,
          });
        }
        // LEGITIMACY IS A FACT ABOUT THE PARENTS, NOT ABOUT THE CHILD.
        //
        // Born inside a marriage or a betrothal, and it is simply a child.
        // Born outside one, and there is an obligation attached to a man -
        // which he may meet, settle, or walk away from, and the village will
        // judge only the last of those.
        // WHOSE LARDER DOES IT EAT FROM. That is the question, not whose name
        // it carries. A child of a household is already provided for by two
        // people who pool everything - the marriage IS the obligation, met
        // daily and without anybody counting. A child outside one has only its
        // mother, and that is precisely why the father is bound instead.
        const context = contextOfChild(world.db, mother.id, father ? father.id : null, false);
        if (father && context !== 'household') {
          const support = openSupportFor(world.db, father.id, mother.id, child, world.tick, true);
          if (support) {
            world.emit({
              type: 'BornOutsideMarriage',
              placeId: mother.placeId,
              actorId: father.id,
              targetId: child,
              visibility: 'public',
              salience: 0.9,
              // A child by a woman he was courting is not the same news as a
              // child by a woman he paid, and the village does not pretend
              // otherwise.
              textKey: context === 'lover' ? 'ev.bornToLovers' : 'ev.bornOutsideMarriage',
              textParams: { father: father.name, mother: mother.name, child: name },
              payload: { supportId: support.id, settlement: SETTLEMENT_COIN, monthly: MAINTENANCE_COIN, context },
            });
          }
        }

        world.emit({
          type: 'Born',
          placeId: mother.placeId,
          actorId: mother.id,
          targetId: child,
          visibility: 'public',
          salience: 0.95,
          textKey: father ? 'ev.born' : 'ev.bornNoFather',
          textParams: { child: name, mother: mother.name, father: father ? father.name : '' },
        });
      }
    }

    // A birth can take the mother, and in a village with no physician it did.
    if (!outcome.motherLives) {
      // The same death as any other: the estate passes, the bonds close, the
      // employment ends. `endLife` did none of that, so a woman who died in
      // childbirth kept her land, her sacks and her husband for ever.
      const left = die(world.db, mother.id, world.tick, 'childbirth');
      world.emit({
        type: 'Died',
        placeId: mother.placeId,
        actorId: mother.id,
        visibility: 'public',
        salience: 1,
        textKey: 'ev.diedInChildbirth',
        textParams: { actor: mother.name },
      });
      if (left && (left.coin > 0 || left.goods.length > 0 || left.places > 0)) {
        const heir = world.character(left.heirId);
        if (heir) {
          world.emit({
            type: 'Inherited',
            placeId: null,
            actorId: left.heirId,
            targetId: mother.id,
            visibility: 'public',
            salience: 0.4,
            process: true,
            textKey: 'ev.inherited',
            textParams: { actor: heir.name, target: mother.name, coin: Math.round(left.coin) },
          });
        }
      }
    }
  }
}

/**
 * THE MONTH COMES ROUND.
 *
 * A man who owes for a child either hands something over or does not, and the
 * village notices which. What is judged here is NEGLECT - not the act, not the
 * woman, not the child. A man who provides loses nothing however it began; a
 * man who walks away loses a little more every month he keeps walking.
 *
 * Nothing here takes his coin. Paying is a thing he does, with a verb, and the
 * world will not reach into his purse on his behalf - it will only remember
 * that he did not.
 */
function keepOwed(world: World): void {
  for (const s of supportDue(world.db, world.tick)) {
    recordMissed(world.db, s.id);
    const father = world.character(s.fatherId);
    const mother = world.character(s.motherId);
    if (!father || !father.alive) continue;
    // The INCREMENT, not the total. Applying the whole cost every month ground
    // a man's name to nothing in two years and made the cap meaningless: what
    // is supposed to be a settled bad reputation became a slow execution.
    // Neglect should reach a floor and sit there - a man who has been known for
    // this for five years is not five times worse than after one.
    const before = standingCostOf(s);
    const after = standingCostOf({ ...s, missedMonths: s.missedMonths + 1 });
    // The situation decides how loudly, never whether. What is judged in every
    // case is still what he does about it.
    const weight = judgementOf(contextOfChild(world.db, s.motherId, s.fatherId, false));
    world.addStanding(father.id, (after - before) * weight);
    if (s.missedMonths + 1 === 1 || (s.missedMonths + 1) % 3 === 0) {
      world.emit({
        type: 'KeepUnpaid',
        placeId: father.placeId,
        actorId: father.id,
        targetId: mother ? mother.id : null,
        visibility: 'public',
        salience: 0.55,
        textKey: 'ev.keepUnpaid',
        textParams: {
          actor: father.name,
          target: mother ? mother.name : '',
          months: s.missedMonths + 1,
        },
      });
    }
  }
}

/** What the damp takes, once a day at dawn, from both kinds of store. */
function spoilEverything(world: World): void {
  if (world.time().phase !== 'dawn' || world.tick === 0) return;

  for (const p of world.places()) {
    if (p.kind !== 'granary') continue;
    for (const s of spoilStored(world.db, p.id, p.level, world.tick)) {
      if (s.lost >= 1) {
        world.emit({
          type: 'Spoiled',
          placeId: p.id,
          visibility: 'local',
          salience: 0.3,
          process: true,
          textKey: 'ev.spoiled',
          textParams: { qty: Math.round(s.lost), good: s.good, place: p.name },
        });
      }
    }
  }

  // Under a bed. Three times the loss, and this is the half that does the work.
  for (const r of all<{ owner_id: string; good: string; qty: number }>(
    world.db,
    "SELECT owner_id, good, qty FROM inventory WHERE good IN ('grain','flour','bread') AND qty > 0",
  )) {
    const lost = looseSpoilage(r.qty);
    if (lost > 0) world.addStock(r.owner_id, r.good as Good, -lost);
  }
}

/** What the common store is for, on the days it is for anything. */
function parishFeedsTheHungry(world: World): void {
  if (world.time().phase !== 'dawn') return;
  // Hunger is not a season, and a starving village with no bailiff still has
  // a granary keeper standing next to the grain. The office matters for HOW
  // MUCH may be given out at once, not for whether anybody eats.
  const bailiff = one<{ id: string; name: string }>(
    world.db,
    `SELECT id, name FROM characters WHERE office = 'bailiff' AND alive = 1
     UNION ALL
     SELECT c.id, c.name FROM characters c
       JOIN places p ON p.owner_id = c.id AND p.kind = 'granary'
      WHERE c.alive = 1
     LIMIT 1`,
  );
  if (!bailiff) return;

  // WHAT RELIEF HANDS OUT MUST BE SOMETHING A MOUTH CAN USE.
  //
  // The dole used to be grain, and a starving man was handed raw wheat and
  // died with it in his bag fourteen times in one run while the store still
  // held three hundred sacks. That was a world in which grain was not food and
  // the engine's own eat verb refused it - which was half true and half a bug,
  // and both halves are now closed: porridge is a meal (`FOOD_DAYS.grain`) and
  // the verb finally serves it.
  //
  // The order below stands anyway, and for the better reason. Bread and meat
  // put two and three days into a man against grain's one, so a parish with a
  // shelf of loaves and a barn of wheat feeds twice as many people by reaching
  // for the loaves first. The grain follows immediately, out of the granary.
  // EVERYBODY WHO IS STARVING, NOT THE EIGHT NEAREST DEATH. Measured on seed
  // 777: twenty-four people at food_days -3 beside 512 sacks of parish grain,
  // fed eight at a time, two portions each - the store outlived the village.
  // Relief is meagre by design; it is not a lottery.
  const starving = all<{ id: string; name: string }>(
    world.db,
    'SELECT id, name FROM characters WHERE alive = 1 AND food_days < 1 ORDER BY food_days ASC',
  );
  for (const good of ['bread', 'meat', 'ale'] as Good[]) {
    for (const person of starving) {
      const c = world.character(person.id);
      if (!c || (c.foodDays ?? 0) >= 1) continue;
      const got = outOfCommonStore(world.db, good, 3, world.tick);
      if (got <= 0) break;
      world.addStock(person.id, good, got);
      world.emit({
        type: 'ReliefGiven', placeId: null, actorId: bailiff.id, targetId: person.id,
        visibility: 'public', salience: 0.6, textKey: 'ev.reliefGiven',
        textParams: { actor: bailiff.name, target: person.name, qty: got },
      });
    }
  }

  for (const p of world.places()) {
    if (p.kind !== 'granary') continue;
    const out = distributeParishRelief(world.db, {
      placeId: p.id,
      keeperId: p.ownerId,
      actorId: bailiff.id,
      office: 'bailiff',
      tick: world.tick,
      limit: 40,
    });
    for (const f of out.fed) {
      world.addStock(f.characterId, 'grain', f.qty);
      world.emit({
        type: 'ReliefGiven',
        placeId: p.id,
        actorId: bailiff.id,
        targetId: f.characterId,
        visibility: 'public',
        salience: 0.6,
        textKey: 'ev.reliefGiven',
        textParams: { actor: bailiff.name, target: f.name, qty: Math.round(f.qty) },
      });
    }
  }
}

/**
 * THE PARISH BUYS IN.
 *
 * Measured on seed 777 over six years: 787 of the village's 1 018 coin ended
 * in the treasury - dues, a levy, and every sack bought out of the common
 * store - and the only way out of it was a bailiff commissioning a better
 * chapel. The farmers could not pay wages, the fields went unworked, and
 * thirty-three people starved with nought in their purses beside a treasury
 * that could have bought the harvest three times over.
 *
 * So the common purse does what a parish purse was for: when the store is
 * short and the treasury is not, it buys grain from whoever has more than
 * their own household eats, at the granary's price. The coin goes to the man
 * with the sacks - who is the man with the field, who pays the hands - and
 * the grain sits where relief already knows to find it. The bailiff decides
 * nothing here; this is the parish keeping its own rule, the way relief does
 * (the owner's instruction, 2026-09-03).
 */
function parishBuysIn(world: World): void {
  if (world.time().phase !== 'dawn') return;
  const purse = treasury(world.db);
  const RESERVE = 10;
  if (purse <= RESERVE) return;
  const granary = world.places().find((p) => p.kind === 'granary');
  if (!granary) return;
  const keeper = one<{ id: string; name: string }>(
    world.db,
    `SELECT id, name FROM characters WHERE office = 'bailiff' AND alive = 1
     UNION ALL
     SELECT c.id, c.name FROM characters c
       JOIN places p ON p.owner_id = c.id AND p.kind = 'granary'
      WHERE c.alive = 1
     LIMIT 1`,
  );
  if (!keeper) return;

  const living = world.livingCharacters();
  const hungry = living.filter((c) => (c.foodDays ?? 0) < 2).length;
  // A winter's sacks in the store when the fields are shut; half that in
  // summer, so the buying happens while there is a harvest to buy.
  const target = Math.round(sacksForTheWinter(living.length) * (seasonAt(world.tick) === 'winter' ? 1 : 0.5));
  const stored = commonStore(world.db).reduce((a, r) => a + r.qty * (FOOD_DAYS[r.good] ?? 0), 0);
  const want = Math.max(0, target - stored) + hungry * 2;
  if (want < 1) return;

  // The granary's own price, a little above it: a farmer must prefer the
  // parish to the mill, or nothing moves.
  const unit = Math.round((world.price(granary.id, 'grain') ?? REFERENCE_PRICE.grain) * 1.1 * 100) / 100;
  let fund = purse - RESERVE;
  let left = Math.min(want, 20);
  // Not from the miller or the baker: their grain is bread next week, and a
  // parish that outbids the mill for it feeds nobody. Measured: the store
  // held 512 sacks, the mill had none, and the oven was cold.
  const sellers = all<{ owner_id: string; qty: number }>(
    world.db,
    `SELECT i.owner_id, i.qty FROM inventory i JOIN characters c ON c.id = i.owner_id
      WHERE i.good = 'grain' AND c.alive = 1 AND i.qty > 0
        AND c.id NOT IN (SELECT owner_id FROM places WHERE owner_id IS NOT NULL AND kind IN ('mill', 'bakery'))
      ORDER BY i.qty DESC LIMIT 6`,
  );
  for (const s of sellers) {
    if (left < 1 || fund < unit) break;
    const seller = world.character(s.owner_id);
    if (!seller) continue;
    // What a household keeps back: a fortnight of its own eating, and half
    // of the rest - the parish is a buyer in the market, not the market.
    const spare = Math.floor((s.qty - 14) / 2);
    const qty = Math.min(left, spare, Math.floor(fund / unit));
    if (qty < 1) continue;
    const paid = Math.round(qty * unit * 10) / 10;
    world.addStock(seller.id, 'grain', -qty);
    world.addCoin(seller.id, paid);
    addToTreasury(world.db, -paid);
    intoCommonStore(world.db, granary.id, 'grain', qty, world.tick);
    fund -= paid;
    left -= qty;
    world.emit({
      type: 'ParishBought',
      placeId: granary.id,
      actorId: keeper.id,
      targetId: seller.id,
      visibility: 'public',
      salience: 0.45,
      process: true,
      textKey: 'ev.parishBought',
      textParams: { actor: keeper.name, target: seller.name, qty, coin: Math.round(paid) },
      payload: { qty, unit, coin: paid },
    });
  }
}

function landRecovers(world: World): void {
  // Woodland and the quarry only. A FIELD does not trickle back: it is sown
  // once a year and what you take out in July is not there in August. That
  // difference is the whole reason a granary is worth building.
  run(
    world.db,
    `UPDATE places
        SET yield_pool = MIN(yield_cap, yield_pool + yield_regen)
      WHERE yield_cap > 0 AND yield_regen > 0 AND hectares = 0`,
  );
}

function fillVacantOffices(world: World): void {
  const TERM_END_TICK = 8;

  // An election was written weeks ago and never called from anywhere, which is
  // the whole reason no bailiff was ever seated, no dues were ever levied and
  // nothing was ever built. The office is filled every day it stands empty.
  // THE ELECTION IS AN EVENT NOW (Jan, 2026-08-29): a vacancy or an expired
  // term CALLS a week of public voices - minds vote for whoever they are on
  // good terms with (or afraid of), players vote with the same `support` act -
  // and only the count seats anybody. Four game years, then the seat must be
  // defended. The instant electOffices() coin-flip is retired from this path.
  if (world.tick % PHASES.length === 0) {
    electionDawn(world);
    // The first chapter of every newcomer's life: day-2 "people remember",
    // day-3 the quiet sentence. Uses only real tables; see onboarding.ts.
    onboardingDawn(world);
  }

  if (world.tick !== TERM_END_TICK) return;
  const holder = one<{ id: string; name: string }>(
    world.db,
    "SELECT id, name FROM characters WHERE office = 'bailiff' AND alive = 1",
  );
  if (!holder) return;
  run(world.db, "UPDATE characters SET office = 'none' WHERE id = ?", holder.id);
  world.emit({
    type: 'OfficeVacated',
    placeId: null,
    actorId: holder.id,
    visibility: 'public',
    salience: 0.75,
    process: true,
    textKey: 'ev.officeClaimed',
    textParams: { actor: holder.name, office: 'office.bailiff' },
  });
}

/** Run N whole days (4 phases each). */
export function runDays(world: World, days: number, onTick?: (r: TickReport) => void): TickReport[] {
  const reports: TickReport[] = [];
  for (let i = 0; i < days * 4; i++) {
    const r = tick(world);
    reports.push(r);
    if (onTick) onTick(r);
  }
  return reports;
}
