// NATIVE COGNITION
//
// This is the mind the repository supplies for ordinary inhabitants. It is
// deterministic on purpose: needs and motivations produce a score for every
// concrete act available, the best one wins, and the reasoning is written down
// as the act's justification.
//
// A language model is NOT required for the world to live. It is an optional
// upgrade at the point of genuine dilemma (see `needsJudgment`), and everything
// here works with it switched off. That also gives the ablation baseline for
// Experiment 001 for free.
//
// External minds (a person, Noir, someone else's agent) never come through
// here. They submit intents through the World Adapter and the world does not
// care how they were reached.

import { all, j, one, run } from '../core/db.ts';
import type {
  ActionIntent,
  Character,
  Good,
  ID,
  Justification,
  Memory,
  Motivation,
  Need,
} from '../core/types.ts';
import { FACILITY_KINDS, MOTIVATIONS } from '../core/types.ts';
import { NEUTRAL, type Sensitivities } from '../core/nature.ts';
import { clamp01 } from '../core/util.ts';
import type { World } from '../world/engine.ts';
import { gatherableOf, recipeOf } from '../world/engine.ts';
import {
  attraction,
  bondBetween,
  getRelationship,
  nextRung,
  romanticallyCompatible,
} from '../world/relationships.ts';
import {
  activeBrawlAt, brawlOf, combatCapacity, drunkennessOf, ensureCombatTables,
  pendingCall,
} from '../world/combat.ts';
import { candidatesFor, ensureElectionTables, myBallot, openElection } from '../world/elections.ts';
import { disreputeOf } from '../world/crime.ts';
import { desperation, starvationOf } from '../world/survival.ts';
import { harvestUrgency } from '../world/seasons.ts';
import {
  LEVY_COOLDOWN,
  improvementCost,
  lastLevyTick,
  materialsOf,
  treasury,
} from '../world/estate.ts';
import {
  employmentOf,
  isEmployedAt,
  loyalty,
  staffAt,
  staffOf,
  wageBill,
  wagesDue,
  wantsToQuit,
} from '../world/employment.ts';
import { skillKnownTo, tradeOf, wageMultiplier } from '../world/skill.ts';
import { ceilingFromCoin, standingFor, urgeToKeepPeople, urgeToRise } from '../world/caste.ts';
import {
  herdAt,
  herdOf,
  isReady,
  portionsFrom,
  slaughterCase,
  tendingCost,
} from '../world/livestock.ts';
import { FOOD_DAYS, REFERENCE_PRICE, customaryWage } from '../world/wages.ts';
import { plannedStock, socialKnowledge } from './beliefs.ts';
import type { Known } from './beliefs.ts';

export type Candidate = {
  type: string;
  params: Record<string, string | number>;
  score: number;
  /** Which need or motivation drove this, for the justification record. */
  driver: string;
  targetId?: ID;
  /**
   * Propositions this character's own beliefs about weighed on the score.
   * Named by proposition, because a belief row is keyed by holder and
   * proposition and has no id of its own; the holder is the actor. Empty
   * unless something he thinks he knows actually moved the number.
   */
  beliefIds?: ID[];
};

/**
 * Land anybody may work without being taken on, keeping the output less the
 * owner's toll. This mirrors the same set in the engine's `work` handler - if
 * the two ever disagree, people either ask for jobs they do not need or
 * propose shifts they will be turned away from.
 */
const COMMON_LAND = new Set(['farm', 'forest', 'mine']);

/** Weight of a need, sharpened so a critical need dominates rather than nudges. */
function pressure(n: number): number {
  return n * n * 1.8;
}

/**
 * HOW BADLY THE STANDING CROP NEEDS BRINGING IN, and nought anywhere a crop
 * cannot stand.
 *
 * `harvestUrgency` knows about the calendar and the pool; it cannot know that
 * the pool it is being handed belongs to a well. Only a FIELD has a harvest -
 * seasons.ts sows and shuts `kind = 'farm'` and nothing else - so this is the
 * one place that says so, and every reader of urgency goes through it.
 */
function cropUrgency(world: World, place: { kind: string; yieldPool: number; yieldCap: number }): number {
  if (place.kind !== 'farm') return 0;
  return harvestUrgency(world.tick, place.yieldPool, place.yieldCap);
}

function mot(c: Character, m: Motivation): number {
  return c.motivation[m] ?? 0;
}

function need(c: Character, n: Need): number {
  return clamp01(c.needs[n] ?? 0);
}

/**
 * How many times this actor has already performed this act toward this target
 * in the recent past. Every positive feedback loop in the world is damped with
 * this: without it a pair of characters exchange gifts thirty-three times in
 * four days, which is a spiral, not a life.
 */
function recentActs(world: World, actorId: ID, type: string, targetId: ID | undefined, window = 16): number {
  const like = targetId ? '%' + targetId + '%' : '%';
  const r = all<{ n: number }>(
    world.db,
    `SELECT COUNT(*) AS n FROM intents
      WHERE actor_id = ? AND type = ? AND accepted = 1 AND tick >= ? AND params LIKE ?`,

    actorId,
    type,
    world.tick - window,
    like,
  );
  return r.length > 0 ? r[0].n : 0;
}

/**
 * The same, counting the attempts that FAILED as well as the ones that worked.
 *
 * A refusal teaches you something and costs you the phase either way. Damping
 * on accepted acts alone meant a man could ask the same absent farmer for work
 * two hundred and eighty-five times in forty days and never once learn that he
 * is never there when the asking is done.
 */
function recentTries(world: World, actorId: ID, type: string, targetId: ID | undefined, window = 16): number {
  const like = targetId ? '%' + targetId + '%' : '%';
  const r = all<{ n: number }>(
    world.db,
    `SELECT COUNT(*) AS n FROM intents
      WHERE actor_id = ? AND type = ? AND tick >= ? AND params LIKE ?`,
    actorId,
    type,
    world.tick - window,
    like,
  );
  return r.length > 0 ? r[0].n : 0;
}

/** Standard saturation curve. Repetition is worth progressively less. */
function damp(count: number, k = 0.5): number {
  return 1 / (1 + count * k);
}

/** Temperament, with the gaps filled in. Mirrors `sensOf` in relationships.ts. */
function dispositionOf(c: Character): Sensitivities {
  return ({ ...NEUTRAL, ...c.sensitivities }) as Sensitivities;
}

/**
 * How much of a secret each kind of thing is.
 *
 * Who works for whom is common knowledge that merely travels slowly; a bribe
 * is not. This is a weight and not a gate - what it decides is whether the
 * mundane is worth a breath, which is why the incurious never mention it and
 * the curious cannot help themselves.
 */
const SECRECY: Record<string, number> = {
  works_for: 0.05,
  owes: 0.35,
  courting: 0.55,
  lied_to: 0.8,
  skimmed: 0.95,
  stole: 1,
  took_bribe: 1,
  unfaithful: 1,
};

/**
 * HOW BADLY A PIECE OF NEWS WANTS TO BE PASSED ON.
 *
 * Deliberately the same arithmetic a witness already runs when they decide
 * whether to carry what they just saw - the `gossip` consequence in
 * `relationships.ts`: curiosity and an open tongue push it out, a rival for a
 * subject sharpens it, and fondness for whoever it is about holds it back.
 * Two rules for the same act living in two files with two answers is how a
 * village ends up with two different ideas of who talks.
 *
 * It is a property of the news and the teller only. Who it gets told TO is
 * scored at the candidate, because the same rumour is worth telling to one
 * neighbour and not to another.
 */
function tellingWorth(world: World, self: Character, k: Known): number {
  const s = dispositionOf(self);
  const toSubject = getRelationship(world.db, self.id, k.subject).dims;
  // An object is a person for `works_for` and `unfaithful`, and a sack of
  // grain for `stole`. Only ask about the ones who can be felt about.
  const other = k.object ? world.character(k.object) : null;
  const toObject = other ? getRelationship(world.db, self.id, other.id).dims : null;
  const rivalry = Math.max(0, toSubject.rivalry, toObject ? toObject.rivalry : 0);
  const affection = Math.max(0, toSubject.affection, toObject ? toObject.affection : 0);
  return (
    clamp01(
      s.curiosity * 0.6 +
        rivalry * 0.5 +
        (SECRECY[k.kind] ?? 0.3) * 0.35 +
        s.socialOpenness * 0.2 -
        affection * 0.5,
    ) *
    // You do not pass on what you barely credit yourself. Hearsay arrives
    // weaker than sight and gets weaker again each time it is repeated, so
    // this is also what makes a rumour die of distance rather than circulate
    // for ever.
    k.confidence
  );
}

/** The floor a witness applies before carrying a thing at all. Same number. */
const WORTH_TELLING = 0.45;

/**
 * The best price this good fetches anywhere a person could reasonably carry it
 * within a day. Region, not the whole world: the market town pays three times
 * what the mill does, and a miller who priced his flour against Meridan would
 * think every shift a loss.
 */
function localPrice(world: World, good: Good, region: string): number {
  const r = one<{ p: number | null }>(
    world.db,
    `SELECT MAX(pr.price) AS p FROM prices pr JOIN places pl ON pl.id = pr.place_id
      WHERE pr.good = ? AND pl.region = ?`,
    good,
    region,
  );
  return r && r.p ? r.p : 0;
}

/**
 * And the other side of the same coin: the CHEAPEST this good can be had for
 * within a day's reach, which is what a sack of flour actually costs the woman
 * who is about to bake with it.
 *
 * Valuing both sides of a trade at the dearest price in the region made every
 * workshop in the village look like a losing proposition. The baker priced the
 * flour she was consuming at what SHE charged for flour on the same counter -
 * her own asking price, twice the mill's - so four loaves out of two sacks read
 * as barely worth the wood, and she went and talked to somebody instead. What
 * an input costs you is what it costs to replace, and that is the lowest price
 * you could pay for it, not the highest anybody asks.
 */
function replacementPrice(world: World, good: Good, region: string): number {
  const r = one<{ p: number | null }>(
    world.db,
    `SELECT MIN(pr.price) AS p FROM prices pr JOIN places pl ON pl.id = pr.place_id
      WHERE pr.good = ? AND pl.region = ?`,
    good,
    region,
  );
  return r && r.p ? r.p : 0;
}

/**
 * WHAT A SHIFT IS WORTH, beyond feeding the person who works it.
 *
 * Goods out at what they fetch, less goods in at what they cost. Only trades
 * that TRANSFORM something have this - a field with no inputs is already
 * covered by hunger, and pricing it here as well sends the whole village into
 * the corn and buries it in grain.
 *
 * Without this the mill and the bakery never ran once in twenty-five days.
 * Orin sat on four hundred sacks of grain and never turned the wheel, so no
 * flour existed, so no bread existed, so the one good food in the world was
 * never made and the chain the village is supposed to argue over was inert.
 */
function shiftMargin(
  world: World,
  region: string,
  recipe: { inputs: Partial<Record<Good, number>>; outputs: Partial<Record<Good, number>> },
): number {
  const ins = Object.entries(recipe.inputs);
  if (ins.length === 0) return 0;
  let value = 0;
  for (const [g, q] of Object.entries(recipe.outputs)) value += localPrice(world, g as Good, region) * (q ?? 0);
  for (const [g, q] of ins) value -= replacementPrice(world, g as Good, region) * (q ?? 0);
  return value;
}

/**
 * HOW MUCH MORE OF A THING IS WORTH HAVING.
 *
 * One at a full stock, falling away to nothing as the pile passes anything the
 * holder could plausibly do with it.
 *
 * There was no such number, and the world it made was absurd. The baker walked
 * to the well for one bucket, drew a hundred and thirty-nine, and stood there
 * for eleven days; then she walked to the wood for one log, cut twenty, and
 * stood there for ten more. Her oven wanted ONE of each. `larder` damped
 * gleaning food when the bag was full and nothing whatever damped anything
 * else, so every gathering shift in the village was worth the same on the
 * hundredth unit as on the first.
 *
 * What is enough:
 *   - eight shifts' worth of anything a works of mine actually consumes,
 *   - a dozen of anything somebody in the region will buy, because stock is
 *     stock and carrying it to a counter is a living,
 *   - a few of everything else, which is what a bag holds.
 */
function surfeit(world: World, self: Character, good: Good, perShift: number): number {
  const held = world.stock(self.id, good);
  const sellable = one<{ n: number }>(
    world.db,
    `SELECT COUNT(*) AS n FROM prices pr JOIN places pl ON pl.id = pr.place_id
      JOIN characters c ON c.id = pl.owner_id
      WHERE pr.good = ? AND c.alive = 1 AND pl.owner_id != ?`,
    good, self.id,
  );
  const room = perShift * 8 + ((sellable?.n ?? 0) > 0 ? 40 : 6) + (FOOD_DAYS[good] ? 10 : 0);
  return damp(Math.max(0, held - room) / Math.max(1, room), 2.5);
}

/**
 * SOMEBODY WHO WOULD ACTUALLY BUY THIS.
 *
 * A price on a board is not a market. The Woods list wood at one and a half and
 * belong to nobody, so nothing is ever bought there - and when "leads to food"
 * was allowed to mean "the oven burns it", the whole village went to the woods
 * to cut timber it could never turn into a loaf: 140 shifts and 296 refusals on
 * picked-over ground in thirty days. Grain is different, and the difference is
 * exactly this: the miller and the granary keeper stand behind a counter and
 * pay for it.
 */
function hasCounter(world: World, self: Character, good: Good): boolean {
  const r = one<{ n: number }>(
    world.db,
    `SELECT COUNT(*) AS n FROM prices pr JOIN places pl ON pl.id = pr.place_id
      JOIN characters c ON c.id = pl.owner_id
      WHERE pr.good = ? AND c.alive = 1 AND pl.owner_id != ?`,
    good, self.id,
  );
  return (r?.n ?? 0) > 0;
}

/**
 * WHETHER A THING ENDS UP AS SOMEBODY'S DINNER.
 *
 * Grain is not food and it is what bread and ale are made of; wood is not food
 * and the oven burns it. Both are reasons for a hungry man to work, and neither
 * is a meal. Two steps, which reaches grain through the mill AND through the
 * cafe, and stops well short of calling iron a foodstuff.
 */
const FEEDS_CACHE = new WeakMap<object, Set<string>>();
function leadsToFood(world: World, good: Good): boolean {
  const key = world.db as unknown as object;
  let set = FEEDS_CACHE.get(key);
  if (!set) {
    set = new Set<string>(Object.keys(FOOD_DAYS).filter((g) => (FOOD_DAYS[g] ?? 0) > 0));
    for (let step = 0; step < 2; step += 1) {
      for (const kind of FACILITY_KINDS) {
        const r = recipeOf(world, kind);
        if (!r) continue;
        if (!Object.keys(r.outputs).some((g) => set!.has(g))) continue;
        for (const g of Object.keys(r.inputs)) set.add(g);
      }
    }
    FEEDS_CACHE.set(key, set);
  }
  return set.has(good);
}

/**
 * WHAT A PLACE OF WORK CONSUMES IN A DAY.
 *
 * A workshop's appetite is its recipe. A pasture's appetite is its herd, and
 * the herd does not have a recipe - it has a thirst, and it has it whether or
 * not anybody feels like producing anything today. Every piece of machinery in
 * this file that reasons about a shortage (the errand, the reason to take
 * somebody on, the reason to go and buy) reads a place's needs through here,
 * so the beasts get fetched water by exactly the same means as the oven.
 */
function needsOf(world: World, place: { id: ID; kind: string }): Partial<Record<Good, number>> {
  if (place.kind === 'pasture') {
    const cost = tendingCost(world.db, place.id, world.tick);
    if (cost.head === 0) return {};
    const out: Partial<Record<Good, number>> = { water: cost.water };
    if (cost.fodder > 0) out.grain = cost.fodder;
    return out;
  }
  const r = recipeOf(world, place.kind);
  return r ? r.inputs : {};
}

/**
 * ANYTHING A PERSON CAN ACTUALLY LIVE ON, ASKED RATHER THAN LISTED.
 *
 * This was a hand-written `['bread', 'meat', 'grain']` while `wages.ts` said
 * grain is not food and the engine had already stopped serving it. So the mind
 * went on believing in a meal the world refuses, and the arithmetic that
 * followed was fatal: the miller stood in his own mill on the eighth day with
 * three sacks of grain, a hundred and twenty-nine coin and a full purse of
 * options, proposed `eat grain` at the top of his list, was refused, proposed
 * it again the next phase and the next, and starved to death over sixteen
 * phases without once trying anything else. The refusal cost him nothing he
 * could feel, so the score never moved. Every master in the village died the
 * same way, and with them the mill and the oven.
 *
 * It also silently dropped ALE, which is a day of food and the only thing the
 * cafe makes - so the one working food chain in the village was invisible to
 * everybody in it.
 *
 * One table. `wages.ts` says what food is, and this reads it.
 */
const FOODS: Good[] = (['bread', 'meat', 'ale', 'grain', 'flour'] as Good[]).filter(
  (g) => (FOOD_DAYS[g] ?? 0) > 0,
);

/**
 * Generate every concrete act this character could take right now, with a
 * score. Deliberately exhaustive and cheap - this is arithmetic, not search.
 *
 * IMPORTANT: anything concerning somebody else's property is read through
 * `plannedStock`, i.e. through what this character BELIEVES, never through
 * world truth. Being wrong is the point; a refusal at the counter is the world
 * correcting a mistaken belief.
 */
// TWO VILLAGE-WIDE NUMBERS, READ ONCE A TICK. `livingCharacters()` hydrates
// every row, and this was called twice per person per tick for two integers
// that are the same for everybody: 2 312 hydrations a tick at thirty-four
// people, 180 000 at three hundred - the single largest cost in the scaling
// audit, and pure waste.
let hungerMemo: { db: unknown; tick: number; over05: number; over06: number } | null = null;
function villageHunger(world: World): { over05: number; over06: number } {
  if (!hungerMemo || hungerMemo.db !== world.db || hungerMemo.tick !== world.tick) {
    let over05 = 0;
    let over06 = 0;
    for (const c of world.livingCharacters()) {
      const h = c.needs.hunger ?? 0;
      if (h > 0.5) over05 += 1;
      if (h > 0.6) over06 += 1;
    }
    hungerMemo = { db: world.db, tick: world.tick, over05, over06 };
  }
  return hungerMemo;
}

export function candidates(world: World, self: Character): Candidate[] {
  const out: Candidate[] = [];
  const place = world.place(self.placeId);
  const others = world.charactersAt(self.placeId).filter((c) => c.id !== self.id);
  const inv = world.inventory(self.id);
  const contracts = world.contractsOf(self.id);

  const hunger = need(self, 'hunger');
  const coinNeed = need(self, 'coin');
  const belonging = need(self, 'belonging');
  const intimacy = need(self, 'intimacy');
  const safety = need(self, 'safety');

  // THE FEAST DAY.
  //
  // Once a year, the day the fields shut, the village gathers on the square.
  // Read off the event rather than the calendar, so a feast that was never
  // called never haunts anybody - and for that one day the pull of the square
  // outweighs almost any chore, which is historically just true and is what
  // makes the date an appointment.
  const feastToday = Boolean(one<{ id: string }>(
    world.db,
    `SELECT id FROM events WHERE type = 'HarvestFeast' AND tick > ? LIMIT 1`,
    world.tick - 4,
  ));

  // AMBITION, READ ONCE.
  //
  // Both halves of it, because both are the same for every candidate below and
  // both are what turn a hoard into something a person would part with:
  // `rise` is what selling buys, and `patron` is what hiring buys when there is
  // nobody in the village rich enough to buy anything.
  const rise = urgeToRise(world.db, self);

  // What his barn is worth, and how badly a man with a full one wants PEOPLE
  // rather than coin. Read once: it is the same for every offer he might make.
  const barnWorth = Object.entries(world.inventory(self.id))
    .reduce((a, [g, q]) => a + (q ?? 0) * (REFERENCE_PRICE[g] ?? 0), 0);
  const patron = urgeToKeepPeople(world.db, self, barnWorth);

  // --- survival -----------------------------------------------------------
  //
  // The clock, read once and used everywhere below. Hunger is a need and moves
  // smoothly; starvation is a countdown and does not. A person can be only
  // moderately hungry and two days from dying, because what kills is the time
  // since the last meal, not the number.
  const starving = starvationOf(world.db, self.id, world.tick);
  const desperate = desperation(starving);

  const haveFood = FOODS.find((g) => (inv[g] ?? 0) >= 1);

  // WHAT IS ALREADY IN THE BAG.
  //
  // Roughly how many meals this person is carrying; a loaf goes nearly twice
  // as far as a handful of raw grain. Opening the fields to gleaning without
  // this turned every inhabitant into a machine that worked seventy per cent
  // of its waking phases and buried the village under six thousand sacks of
  // grain - which is not a solved famine, it is a different broken world, and
  // it removes exactly the pressure the whole design rests on. Somebody with
  // three days of food in their bag has no business in a field this afternoon.
  // Days, not units, and read off the one table that says what a thing is
  // worth to eat. Counting a sack of grain as a meal is how a bag of chaff came
  // to look like a full larder.
  const mealsInHand = FOODS.reduce((n, g) => n + (inv[g] ?? 0) * (FOOD_DAYS[g] ?? 0), 0);
  const larder = damp(Math.max(0, mealsInHand - 2), 0.8);
  if (haveFood && hunger > 0.25) {
    out.push({
      type: 'eat',
      params: { good: haveFood },
      // FOOD IN HAND IS NOT A PREFERENCE TO BE WEIGHED.
      //
      // It used to be exactly that, and the arithmetic was fatal. `seek_work`
      // scored `0.35 + pressure(hunger) * 1.6 + ...`, which is this line plus
      // a positive number - so a hungry person standing in a field with grain
      // in their bag asked the owner for a job instead of eating, every phase,
      // until they died of it. Twenty-three of thirty-two did, and eight of
      // them were carrying grain when they went.
      //
      // The cubic term is the countdown, not the need: by the fifth day
      // without a meal it is worth more than anything else this function can
      // produce, including robbery, and on the seventh day it is not close.
      score: pressure(hunger) * 1.6 + Math.pow(starving.severity, 3) * 6,
      driver: 'need:hunger',
    });
  }

  // Where this person stands with an employer, if anywhere. Read once: it
  // decides whether they may work, where they should be, and whether they have
  // had enough of it.
  const job = employmentOf(world.db, self.id);

  // WHAT A TRADE RUNS ON.
  //
  // Read HERE, before anything is scored, because two different questions need
  // it: what to go and buy, and how much more of a thing is worth carrying.
  //
  // The only purchase this mind could ever propose was a loaf for itself when
  // it was hungry. A baker short of flour therefore had no way to think about
  // getting any, and the bakery - the only source of the one good food in the
  // world - stood idle for a month with its owner's purse full. What somebody
  // is short of FOR THEIR TRADE is as real a reason to buy as an empty stomach.
  const trade = new Map<Good, number>();
  /** Per shift, what each facility of mine consumes of a good. */
  const worksWith = new Map<Good, number>();
  // Every works of mine, and every field my beasts are standing in - the herd
  // is a mouth that has to be supplied exactly like an oven, and if it is not
  // read here its owner has no reason to buy so much as a bucket for it.
  const myWorks = world
    .places()
    .filter((p) => p.ownerId === self.id || herdAt(world.db, p.id).some((b) => b.ownerId === self.id));
  for (const p of myWorks) {
    for (const [g, q] of Object.entries(needsOf(world, p))) {
      worksWith.set(g as Good, Math.max(worksWith.get(g as Good) ?? 0, q ?? 0));
      // A TRADE KEEPS A STOCK, NOT ONE SHIFT'S WORTH.
      //
      // Two shifts was a fortnight of walking: the baker bought flour for one
      // loaf, went home, baked it, and set off for the mill again - one shift
      // at the oven for every eight phases on the road. A bin holds a week.
      const short = (q ?? 0) * 3 - world.stock(self.id, g as Good);
      if (short > 0) trade.set(g as Good, Math.max(trade.get(g as Good) ?? 0, short));
    }
  }


  // --- work and gathering -------------------------------------------------
  if (place && recipeOf(world, place.kind)) {
    const recipe = recipeOf(world, place.kind);
    const source = place.ownerId ?? self.id;
    // Somebody else's facility is only workable if you are on their books.
    // Proposing a shift you would be turned away from is not "being wrong
    // about the world", it is not knowing whether you have a job.
    const onTheBooks = Boolean(place.ownerId) && place.ownerId !== self.id
      ? isEmployedAt(world.db, self.id, place.id)
      : false;
    // A WORKSHOP IS SOMEBODY'S LIVELIHOOD; A FIELD HAS ALWAYS BEEN GLEANED.
    //
    // The world has allowed this for some time - `work` in the engine lets
    // anybody put in a shift on farm, forest or mine and keep the output less
    // the owner's toll - but the mind that decides never proposed it, so the
    // door was open and nobody could see it. Sela Ward asked for a job
    // thirty-three times standing in a field she was entitled to work, worked
    // none, and starved.
    const gleanable = COMMON_LAND.has(place.kind);
    const gleaning = Boolean(place.ownerId) && place.ownerId !== self.id && !onTheBooks && gleanable;
    const mayWork = !place.ownerId || place.ownerId === self.id || onTheBooks || gleaning;
    // Your own stores you know exactly; another's you only estimate.
    const hasInputs = Object.entries(recipe!.inputs).every(([g, q]) =>
      source === self.id
        ? world.stock(self.id, g as Good) >= q
        : plannedStock(world, self, place.id, g as Good) >= q,
    );
    // STANDING CORN IS A VISIBLE THING.
    //
    // The engine has refused a shift on exhausted ground since finite land was
    // built, and this function never checked, so a quarter of every phase in
    // the village was spent being told the same thing: "North Field has been
    // picked over" - 777 times in forty days on one field, 1,340 across the
    // two, against 279 shifts actually worked. Nobody needs a belief system to
    // know a field is bare; you can see it from the road. Reading the pool is
    // reading what is in front of them.
    const bare = Object.keys(recipe!.inputs).length === 0 && place.yieldCap > 0 && place.yieldPool < 1;
    if (mayWork && hasInputs && !bare) {
      // FOOD MEANS FOOD.
      //
      // This said `bread || grain`, and grain stopped being food. So 227 of the
      // 390 shifts in a forty-day run were people gleaning wheat under the
      // belief that it was their dinner, in a village where every one of them
      // starved to death holding it. A field is still worth working - but for
      // what the sacks FETCH, not for what they feed, and those are now two
      // different arguments that have to be made separately.
      const produceFood = Object.keys(recipe!.outputs).some((g) => (FOOD_DAYS[g] ?? 0) > 0);
      // AND WHEAT IS STILL THE FIRST LINK OF A LOAF.
      //
      // Taking grain off the food list must not take the fields off the food
      // CHAIN. A sack is not a meal and it is one step from being two of them,
      // and a man who is hungry has every reason to lift it - he simply has to
      // sell it or have it ground first. Half weight, because a step is a step:
      // he cannot eat it tonight.
      // ...and only where there is somebody to sell it to. A step towards a
      // loaf that nobody will pay for is not a step towards a loaf.
      const feedsChain = !produceFood &&
        Object.keys(recipe!.outputs).some(
          (g) => leadsToFood(world, g as Good) && hasCounter(world, self, g as Good),
        );
      // What share of the shift ends up in your own hands. A hired shift makes
      // the master's goods and pays a wage; a gleaned one pays in grain, less
      // whatever the landlord takes. Hunger cares about the second and not at
      // all about the first, which is why the two are weighed apart.
      const keepsShare = onTheBooks ? 0 : gleaning ? 1 - clamp01(place.toll) : 1;
      // A day in somebody else's field is a day you chose; a day in your own
      // trade, or one you are paid for, is a day you owe. Only the first
      // slackens when the bag is full.
      const chosen = gleaning ? larder : 1;
      // Trade is worth plying when the thing that comes out is worth more than
      // the thing that goes in - and only to whoever ends up holding it.
      const margin = keepsShare > 0 ? shiftMargin(world, place.region, recipe!) * keepsShare : 0;
      // A TRADE IS HOW YOU EAT, NOT A THING YOU DO WHEN YOU FEEL LIKE IT.
      //
      // The output of your own works is your stock in trade: it is the only
      // thing standing between you and an empty purse, and it should press as
      // hard as an empty purse does. Priced at a flat 0.3 of the coin need,
      // baking lost to conversation twenty phases running - the baker walked
      // out of her own bakery holding seventeen loaves and no coin and spent
      // the afternoon greeting people at the cafe.
      const forSale = place.ownerId === self.id &&
        Object.keys(recipe!.outputs).some((g) => world.price(place.id, g as Good) !== null);
      // ENOUGH IS ENOUGH.
      //
      // Most of this sum is economics and needs no help: the margin prices the
      // trade, `forSale` prices the counter, hunger prices the bread. What has
      // no economics in it at all is the flat 0.32 - "work is a thing people
      // do" - and that is the term that paid the baker to draw her hundred and
      // thirty-ninth bucket. So it, and it alone, saturates.
      //
      // One for a hired shift: what he makes is not his, and turning up is what
      // the wage is for.
      const appetite = keepsShare <= 0
        ? 1
        : Math.min(
            ...Object.keys(recipe!.outputs).map((g) =>
              surfeit(world, self, g as Good, worksWith.get(g as Good) ?? 0)),
          );
      // AND A SHIFT THAT DOES NOT FEED YOU WAITS BEHIND ONE THAT DOES.
      //
      // The parish block has said this since it was written - "Hunger is what
      // makes EATING urgent; everything else has to wait behind it" - and
      // ordinary work never had it. So the one number that climbs as a man's
      // purse empties, `pressure(coinNeed)`, went on climbing while he starved,
      // and it is the biggest term in this sum. Measured: from the twenty-first
      // phase the miller ground flour at 2.09 every phase against 0.92 for
      // walking to the bakery, his reserve going 0, -1, -2, until it killed him
      // at his own wheel beside a hundred sacks of grain and twenty-six of
      // flour. Coin is for later. There was no later.
      //
      // Not applied to the food term: working to MAKE food while starving is
      // the right answer, and that term carries hunger already.
      const later = 1 / (1 + Math.pow(starving.severity, 2) * 5);
      out.push({
        type: 'work',
        params: {},
        score:
          0.32 * chosen * appetite * later +
          pressure(coinNeed) * (forSale ? 1.2 : 0.3) * later +
          (produceFood || feedsChain
            ? pressure(hunger) * (0.4 + keepsShare * 0.9) * larder * (produceFood ? 1 : 0.55)
            : 0) +
          Math.max(0, Math.min(1.4, margin / 5)) * (0.5 + mot(self, 'WEALTH') * 1.4) * later +
          mot(self, 'WEALTH') * 0.4 * chosen * appetite +
          // Turning up is what the wage is for.
          (onTheBooks ? 0.45 : 0) +
          // BRING THE HARVEST IN.
          //
          // A shift in a field was scored on what it produces and nothing else,
          // which is right in a world with no calendar. This one has one: the
          // whole year's crop has to come off the ground in eleven days and
          // whatever is still standing when the frost comes is simply lost.
          // That is why every hand in a village turns out for a harvest, and
          // without it a third of the corn was left standing to rot while the
          // people who would have eaten it went to talk in the square.
          //
          // Zero in winter, zero on ground already picked over, and approaching
          // one when there is a great deal standing and very little time.
          //
          // AND ONLY A FIELD HAS A HARVEST.
          //
          // This read `yieldCap > 0`, which is true of the well (cap 30), the
          // woods (14), the quarry and the seam - every bounded pool in the
          // world. So through the whole growing season a shift at the WELL
          // carried up to 2.08 of "bring the harvest in", rising with the
          // season, on top of everything else. The baker walked to the well
          // for one bucket on the first morning and stood there for eleven
          // days drawing a hundred and thirty-nine, because leaving was never
          // once worth more than staying. A well does not rot in the frost.
          cropUrgency(world, place) * 1.6 * (0.3 + keepsShare),
        driver: onTheBooks ? 'obligation' : produceFood ? 'need:hunger' : 'need:coin',
      });
    }
  }
  // --- THE HERD ------------------------------------------------------------
  //
  // Two acts, and they are the two halves of what an animal is: it has to be
  // watered every day of its life, and one day somebody decides it has been
  // watered long enough.
  if (place && place.kind === 'pasture') {
    const herd = herdAt(world.db, place.id);
    if (herd.length > 0) {
      const cost = tendingCost(world.db, place.id, world.tick);
      const paid = job && job.placeId === place.id;
      const store = paid ? job!.employerId : self.id;
      const mineHere = herd.filter((b) => b.ownerId === self.id);
      const canPay = world.stock(store, 'water') >= cost.water &&
        (cost.fodder === 0 || world.stock(store, 'grain') >= cost.fodder);
      if (canPay) {
        // A FIELD FORGOTTEN FOR A WEEK IS A FIELD. A HERD FORGOTTEN FOR A WEEK
        // IS DEAD CAPITAL, and its owner should feel that before anybody else.
        const neglect = Math.max(0, world.tick - Math.min(...herd.map((b) => b.lastTendedTick)));
        out.push({
          type: 'tend',
          params: {},
          score:
            0.3 +
            (mineHere.length > 0 ? Math.min(1.6, neglect * 0.12) + 0.35 : 0) +
            // Turning up is what the wage is for, and here the wage is paid
            // on the spot rather than at some settlement he may not see.
            (paid ? 0.5 + pressure(coinNeed) * 0.5 : 0) +
            mot(self, 'WEALTH') * 0.2,
          driver: paid ? 'obligation' : 'motivation:WEALTH',
        });
      }
    }
    // KILLING IT IS A DECISION, AND THE ARGUMENT IS NOT MINE TO RESTATE.
    //
    // `slaughterCase` states the case for waiting and the case for killing in
    // one place, so a native, a player and an external mind all meet the same
    // one. This only weighs how hard the conclusion presses.
    for (const b of herd) {
      if (b.ownerId !== self.id) continue;
      const verdict = slaughterCase(world.db, b, world.tick, starving.reserve);
      if (verdict.advise !== 'kill') continue;
      const portions = portionsFrom(b);
      if (portions <= 0) continue;
      out.push({
        type: 'slaughter',
        params: { beast: b.id },
        score:
          0.5 +
          // Meat now against days without it. A man three days from the end
          // does not stand in the field arguing about next February.
          pressure(hunger) * 1.2 +
          Math.pow(starving.severity, 2) * 3 +
          (isReady(b) ? 0.4 : 0) +
          // A failing beast is worth less every day it is left standing.
          (b.condition < 0.3 ? 0.8 : 0) +
          mot(self, 'WEALTH') * 0.3,
        driver: 'need:hunger',
      });
    }
  }

  if (place && gatherableOf(world, place.kind)) {
    const g = gatherableOf(world, place.kind)!;
    // No point standing in the meadow picking your twelfth bouquet.
    if ((inv[g.good] ?? 0) < 3) {
    // Flowers are worth picking only if there is somebody worth giving them to.
    // You do not need them standing next to you to be worth picking flowers for.
    const romanticInterest =
      g.good === 'flowers'
        ? all<{ to_id: string; dims: string }>(
            world.db,
            'SELECT to_id, dims FROM relationships WHERE from_id = ?',
            self.id,
          ).some((r) => (JSON.parse(r.dims).affection ?? 0) > 0.2)
        : false;
    out.push({
      type: 'gather',
      params: {},
      score: 0.22 + (g.good === 'wood' ? 0.2 : 0) + (romanticInterest ? intimacy * 1.1 + 0.45 : 0),
      driver: g.good === 'flowers' ? 'motivation:INTIMACY' : 'need:coin',
    });
    }
  }

  // --- ERRANDS: FETCH WHAT THE WORK IS SHORT OF ---------------------------
  //
  // The bread chain was complete on paper - field to mill to bakery - and in
  // forty days it produced no bread at all, because the oven also needs wood
  // and water and nobody in this function had any reason to go and get them.
  // A supply chain is not a diagram. It is somebody deciding to make a journey
  // for a thing they cannot use themselves.
  //
  // This is that decision: if the place you work is short of an input, going
  // for it is worth something, and it is worth more the more the shortage is
  // costing you.
  {
    // YOUR shop, wherever you happen to be standing. Reading it off the place
    // underfoot meant an errand forgot itself the moment it succeeded: the
    // baker walked to the well, and at the well her "workshop" was the well,
    // which lacked nothing, so she had no reason to draw any water and turned
    // round and went home. An errand has to be remembered at the far end of
    // the journey or it is not an errand.
    //
    // EVERY works of yours, not the first one the query happened to return.
    // A farmer with two beasts on the common owns a farm and a herd; reading
    // only the farm meant the beasts went eight days without water and died of
    // it, in a village where the well is a short walk and never dry.
    // A MAN WITH A JOB STILL OWNS HIS OWN MILL.
    //
    // This was `mine ? [the master's place] : [everything of mine]`, so the
    // day a craftsman took a wage anywhere his own works fell out of his mind
    // entirely. The miller hired himself out to the north field for a fortnight
    // and never once thought about the wheel he owns, which is the only wheel
    // in the village; the flour the bakery was waiting for was never ground
    // because the man who grinds it was earning two coin a day lifting somebody
    // else's corn. A wage is a claim on your hours, not on your property.
    const mine = employmentOf(world.db, self.id);
    const employer = mine ? world.place(mine.placeId) : null;
    const own = world
      .places()
      .filter(
        (pl) =>
          (pl.ownerId === self.id && recipeOf(world, pl.kind)) ||
          herdAt(world.db, pl.id).some((b) => b.ownerId === self.id),
      );
    const sites = employer && !own.some((pl) => pl.id === employer.id) ? [employer, ...own] : own;
    for (const shop of sites) {
      // Whether THIS site is the one somebody is paying him to keep. His own
      // yard is his living; it is not a wage, and it must not be scored as one.
      const paidHere = Boolean(mine && mine.placeId === shop.id);
      const recipe = recipeOf(world, shop.kind);
      // The herd is included here, not only the recipe: see `needsOf`.
      const wants = needsOf(world, shop);
      // A pasture belongs to nobody, so the beasts' owner is the store the
      // water has to end up in - his bucket, not the common's.
      const store = shop.kind === 'pasture'
        ? (paidHere ? mine!.employerId : self.id)
        : (shop.ownerId ?? self.id);
      // A BEAST GOES OFF WHILE YOU ARE BUSY, AND A FIELD DOES NOT.
      //
      // Once the harvest was worth what it is worth, the two men who own the
      // beasts spent the whole growing season in their fields - which is right,
      // and it killed the herd every single run. An errand for a field can wait
      // until this afternoon. An errand for something that drinks cannot, and
      // how long it has been waiting is exactly how loud it should be.
      const pining = shop.kind === 'pasture'
        ? (() => {
            const herd = herdAt(world.db, shop.id);
            if (herd.length === 0) return 0;
            const since = world.tick - Math.min(...herd.map((b) => b.lastTendedTick));
            return Math.min(1.5, Math.max(0, since - 2) * 0.12);
          })()
        : 0;
      let missing = 0;
      for (const [g, need] of Object.entries(wants)) {
        const held = world.stock(store, g as Good) + (self.id === store ? 0 : (inv[g] ?? 0));
        if (held >= need) continue;
        missing += 1;
        // Where does this come from? Somewhere that makes it AND that this
        // person may actually put a shift in at - nobody's ground, their own
        // works, or the one they are on the books at. Taking the first place
        // in the list that happens to output the good sent the baker to the
        // miller's wheel, where she was turned away every single time, and
        // the phase was spent all the same. A source you would be refused at
        // is not a source; it is a shop, and buying is scored elsewhere.
        const source = world
          .places()
          .filter((pl) => {
            const r = recipeOf(world, pl.kind);
            if (!r || !Object.keys(r.outputs).includes(g) || pl.id === shop.id) return false;
            if (!pl.ownerId || pl.ownerId === self.id) return true;
            if (mine && mine.placeId === pl.id) return true;
            return COMMON_LAND.has(pl.kind);
          })
          .sort((a, b) => {
            const ra = world.pathTo(self.placeId, a.id);
            const rb = world.pathTo(self.placeId, b.id);
            return (ra ? ra.path.length : 99) - (rb ? rb.path.length : 99);
          })[0];
        // SOME THINGS YOU CANNOT FETCH. YOU HAVE TO GO AND BUY THEM.
        //
        // Flour is made at one wheel, the wheel belongs to the miller, and the
        // baker may not put in a shift there - so this loop found no source,
        // fell through, and proposed NOTHING. Worse, `missing` had already been
        // counted, which switched off the walk home as well. Measured: the
        // bakery's flour decayed from 2.00 to 1.96 - four hundredths under the
        // recipe - and with that the baker had no reason to go home and no
        // reason to go anywhere else, so she stood at the well for eleven days
        // drawing water she had a hundred and thirty-nine of.
        //
        // Buying stock IS an errand. It is the errand of a trade that depends
        // on another trade, which is the whole of what this village is.
        if (!source) {
          // AND YOU BUY FOR YOUR OWN TRADE, NOT FOR YOUR MASTER'S.
          //
          // A hired hand sent to the counter would spend his own coin and come
          // away holding stock that goes in his bag, not his master's bin. What
          // a wage buys is his LABOUR - errands he can work, not purchases he
          // has to fund. Buying in is the master's decision because it is the
          // master's money.
          if (store !== self.id) continue;
          const counter = world
            .places()
            .filter((pl) => {
              if (pl.id === shop.id || !pl.ownerId || pl.ownerId === self.id) return false;
              const p = world.price(pl.id, g as Good);
              if (p === null || self.coin < p) return false;
              const keeper = world.character(pl.ownerId);
              if (!keeper || !keeper.alive) return false;
              return plannedStock(world, self, pl.id, g as Good) >= 1;
            })
            // The near counter first and the cheap one second. Sorted on price
            // alone, the baker walked to the market town for a sack of flour
            // because it was a tenth cheaper there, and spent nine phases and
            // twenty coin on a journey that bought her one shift at the oven.
            .sort((a, b) => {
              const ra = world.pathTo(self.placeId, a.id);
              const rb = world.pathTo(self.placeId, b.id);
              const pa = ra ? ra.phases : 99;
              const pb = rb ? rb.phases : 99;
              if (pa !== pb) return pa - pb;
              return (world.price(a.id, g as Good) ?? 9) - (world.price(b.id, g as Good) ?? 9);
            })[0];
          if (!counter) continue;
          if (self.placeId === counter.id) continue; // standing at it: `buy` is scored below.
          const route = world.pathTo(self.placeId, counter.id);
          if (!route) continue;
          const shortOfIt = (need - held) / Math.max(1, need);
          out.push({
            type: 'move',
            params: { to: counter.id },
            score:
              ((0.5 + shortOfIt * 1.1 + mot(self, 'WEALTH') * 0.4) / (1 + route.phases * 0.6)) *
              damp(recentActs(world, self.id, 'move', counter.id, 8), 0.35),
            driver: 'errand:buy:' + g,
            targetId: null,
          });
          continue;
        }
        // CAPACITY IS THE RESERVE, NOT THE APPETITE.
        //
        // This used to be damped by `hunger`, which is an appetite: it rises
        // every phase for everybody and sits above a half for most of any
        // ordinary day. So from mid-morning onwards nobody in the village
        // would fetch anything for anybody, and that - not the recipe, not
        // the map - is why the three inputs of a loaf never once met in the
        // same room. What should stop an errand is running OUT of food, which
        // is the reserve and the death clock, not the fact that a person
        // could eat.
        const spare = 1 / (1 + starving.severity * 6 + Math.max(0, hunger - 0.6) * 1.5);
        // A STOPPED WORKS IS STOPPED, WHETHER IT IS SHORT BY A SACK OR BY A
        // FORTIETH OF ONE.
        //
        // This was the bare fraction of the gap, so an errand was worth almost
        // nothing exactly when a works had only just fallen below its recipe -
        // which is the ordinary case, because decay nibbles a bin under the
        // line every day or two. Measured: the cafe keeper sat on 0.96 grain
        // for a fortnight with the north field two minutes away and the errand
        // scoring 0.17, under conversation, under standing about, under
        // everything. He never fetched the four hundredths, so his cafe - the
        // only trade in the village whose margin actually pays - made five
        // barrels of ale in sixty days. The baker had the same fortnight with
        // 1.96 flour.
        //
        // The gap still says how MUCH is wanted. Whether the wheel has stopped
        // is a different question and it is already answered by being here.
        const short = Math.min(1, 0.6 + ((need - held) / Math.max(1, need)) * 0.4);
        if (self.placeId === source.id) {
          // You are standing in it. Take what you came for.
          //
          // Lifting a bucket where you already are is not a journey and must
          // not be priced as one. It was: `short` already carried the hunger
          // damper and then the whole score was multiplied by it again, so
          // walking to the well always beat drawing the water once you got
          // there. The baker oscillated between the well and the wood for
          // eighteen straight phases, carrying neither, and the oven stayed
          // cold.
          out.push({
            type: 'work',
            params: {},
            score: 0.55 + short * 1.6 + pining + (paidHere ? 0.5 : 0) + mot(self, 'WEALTH') * 0.3,
            driver: 'errand:' + g,
            targetId: null,
          });
        } else {
          out.push({
            type: 'move',
            params: { to: source.id },
            // Being PAID to fetch it is different from choosing to. Somebody on
            // a wage has already agreed the journey is their work, so it does
            // not have to out-compete a field they could glean instead.
            score:
              (0.35 + short * 0.9 + pining + (paidHere ? 0.5 : 0)) *
              spare *
              damp(recentActs(world, self.id, 'move', null), 0.4),
            driver: 'errand:' + g,
            targetId: null,
          });
        }
      }
      // THE WAY BACK IS PART OF THE ERRAND.
      //
      // Fetching is only half of it. A baker with flour, wood and water in her
      // arms standing at the well has done everything except the thing that
      // matters, and until this existed the walk home had to win on general
      // wanderlust against every field in the village.
      //
      // A herd is the same journey with a harder deadline: the water is in the
      // bucket and the beasts are on the common, and every phase it is not
      // carried there is a phase off an animal's condition.
      // A WORKS WITH NOTHING TO FETCH HAS NO ERRAND AND SO NO WAY BACK.
      //
      // A field consumes nothing, so it is never short of anything, so
      // `missing` is nought there every phase of every day - which turned this
      // into a standing 1.1 pull dragging every landowner back to his own gate
      // for ever. Moves went from 739 to 1,263 and half the village spent the
      // day walking to a farm it was already standing in front of.
      const errandable = Object.keys(wants).length > 0;
      if (errandable && missing === 0 && shop.id !== self.placeId) {
        const route = world.pathTo(self.placeId, shop.id);
        const herd = shop.kind === 'pasture'
          ? herdAt(world.db, shop.id).filter((b) => (paidHere ? true : b.ownerId === self.id))
          : [];
        const neglect = herd.length > 0
          ? Math.max(0, world.tick - Math.min(...herd.map((b) => b.lastTendedTick)))
          : 0;
        if (route) {
          out.push({
            type: 'move',
            params: { to: shop.id },
            // The walk back is worth exactly what the shift at the end of it is
            // worth, and for somebody whose trade is their only income that is
            // the difference between a purse and no purse. At a flat 1.1 it
            // lost to standing in the cafe making conversation, and the baker
            // spent the afternoon there with a full basket.
            score:
              (0.8 + pressure(coinNeed) * 0.9 + (paidHere ? 0.4 : 0) + Math.min(1.6, neglect * 0.12)) /
              (1 + route.phases * 0.6),
            driver: 'errand:home',
            targetId: null,
          });
        }
      }
    }
  }

  // --- THE PARISH IS HIRING ------------------------------------------------
  //
  // A commissioned public work pays a wage out of the common purse to anybody
  // who turns up, which makes it the one job in the village that never asks
  // who you are. For somebody with no employer and an empty larder it should
  // be the most attractive thing on the board.
  {
    const job = one<{ place_id: string; wage: number; fund: number }>(
      world.db,
      'SELECT place_id, wage, fund FROM commissions WHERE closed_tick IS NULL LIMIT 1',
    );
    // A COMMISSION IS A PURSE, AND A PURSE RUNS OUT.
    //
    // Everybody decides at once, so a fund with one shift left in it drew the
    // whole village and paid one of them: 347 refusals in forty days, all of
    // them "No work at The Chapel", every one a phase somebody could have
    // spent eating. Two shifts' worth is the least that makes the walk sane,
    // and being turned away teaches you the rest.
    if (job && job.fund >= job.wage * 2) {
      // NOT scaled by hunger. Scoring parish work off an empty stomach is the
      // same mistake `seek_work` once made: a starving man went and asked for
      // a job every phase until he died with grain in his bag. Hunger is what
      // makes EATING urgent. Everything else has to wait behind it, so this is
      // damped to nothing as the larder empties.
      const fed = 1 / (1 + starving.severity * 6 + Math.max(0, hunger - 0.6) * 1.5);
      const turnedAway = damp(recentTries(world, self.id, 'work', undefined, 4) -
        recentActs(world, self.id, 'work', undefined, 4), 0.8);
      const drive = (0.4 + pressure(coinNeed) * 0.9) * fed * turnedAway;
      if (self.placeId === job.place_id) {
        out.push({ type: 'work', params: {}, score: drive + 0.35, driver: 'parish:work', targetId: null });
      } else {
        out.push({
          type: 'move',
          params: { to: job.place_id },
          score: drive * 0.7,
          driver: 'parish:work',
          targetId: null,
        });
      }
    }
  }

  // THE CUSTOM MILL, FROM THE CUSTOMER'S SIDE.
  //
  // Somebody carrying grain can have it ground for a share; carrying flour,
  // wood and water, they can bake. This is the road a hungry person with a
  // full bag actually takes, and until the mind knew it existed, the door the
  // engine opened stood unentered.
  {
    const spareC = 1 / (1 + pressure(hunger) * 2);
    for (const pl of world.places()) {
      const r = recipeOf(world, pl.kind);
      if (!r || !pl.ownerId || pl.ownerId === self.id) continue;
      if (!['mill', 'bakery'].includes(pl.kind)) continue;
      const canFeed = Object.keys(r.outputs).some((g) => (FOOD_DAYS[g] ?? 0) > 0 || g === 'flour');
      if (!canFeed) continue;
      const haveAll = Object.entries(r.inputs).every(([g, q]) => (inv[g] ?? 0) >= (q as number));
      if (!haveAll) continue;
      const drive = 0.35 + pressure(hunger) * 1.2 + (pl.kind === 'bakery' ? 0.2 : 0);
      if (self.placeId === pl.id) {
        out.push({ type: 'work', params: {}, score: drive, driver: 'custom:' + pl.kind, targetId: null });
      } else {
        out.push({
          type: 'move', params: { to: pl.id },
          score: drive * 0.75 * spareC * damp(recentActs(world, self.id, 'move', null), 0.4),
          driver: 'custom:' + pl.kind, targetId: null,
        });
      }
    }
  }

  // --- seeking someone out -------------------------------------------------
  // Holding a gift for somebody who is not here is a reason to cross the
  // village. Without this, affection can never turn into an act.
  if ((inv.flowers ?? 0) >= 1) {
    const cared = all<{ to_id: string; dims: string }>(
      world.db,
      'SELECT to_id, dims FROM relationships WHERE from_id = ?',
      self.id,
    )
      .map((r) => ({ id: r.to_id, aff: (JSON.parse(r.dims).affection ?? 0) as number }))
      .filter((r) => r.aff > 0.2)
      .sort((a, b) => b.aff - a.aff);
    for (const c of cared.slice(0, 2)) {
      const target = world.character(c.id);
      if (!target || !target.alive || target.placeId === self.placeId) continue;
      const hop = world.nextHopToward(self.placeId, target.placeId);
      if (!hop) continue;
      out.push({
        type: 'move',
        params: { to: hop.placeId },
        score: (0.5 + c.aff * 1.2 + intimacy * 0.8) / (1 + hop.hops * 0.5),
        driver: 'motivation:INTIMACY',
        targetId: target.id,
      });
    }
  }

  // --- employment ---------------------------------------------------------
  //
  // A facility is worth what the hands in it produce. An owner standing alone
  // in a mill has a building; an owner with three people in it has a business.

  // Getting to work. A wage is earned by being there, and somebody who takes a
  // job and then wanders off is not employed, they are a rumour.
  if (job && job.placeId !== self.placeId) {
    const hop = world.nextHopToward(self.placeId, job.placeId);
    if (hop) {
      out.push({
        type: 'move',
        params: { to: hop.placeId },
        score: (0.5 + pressure(coinNeed) * 0.5) / (1 + hop.hops * 0.4),
        driver: 'obligation',
        targetId: job.employerId,
      });
    }
  }

  // Hiring. Note what is NOT consulted here: whether the other person would
  // actually say yes. That lives in their feelings, not in the employer's head.
  // An owner offers on what they can see - who is standing here, how well they
  // know them, what the wage would cost - and a refusal is how they find out.
  //
  // A herd standing on common ground counts as a works. The pasture belongs to
  // nobody and the beasts on it belong to somebody, and a herdsman has always
  // been hired by the second rather than the first.
  const myHerdHere = place ? herdAt(world.db, place.id).filter((b) => b.ownerId === self.id) : [];
  const hiringHere = Boolean(place) && ((place!.ownerId === self.id && recipeOf(world, place!.kind)) || myHerdHere.length > 0);
  if (place && hiringHere) {
    const staff = staffAt(world.db, place.id);
    const room = Math.max(1, place.workSlots) - staff.length;

    // A WORKSHOP THAT CANNOT RUN IS A REASON TO EMPLOY SOMEBODY.
    //
    // This is the pressure that turns a craftsman into an employer, and it is
    // the whole reason the bread chain sat dead for weeks. A baker holding
    // seventeen sacks of flour and no water cannot bake; if she walks to the
    // well herself she is not minding her shop, and she has no other way to
    // eat, because her living IS the loaf. So she has to find somebody, name a
    // wage, and pay it out of a purse that will be empty if she is wrong.
    //
    // The other half is already built: an employee's errand drive fetches what
    // their master's workshop is short of. What was missing was any reason for
    // the master to take anybody on in the first place.
    //
    // Read off the place being hired FOR, not off the first place in the world
    // this person happens to own - a farmer with beasts on the common was
    // pricing the herdsman's day by how much grain was in his barn.
    const shortOf = (() => {
      let missing = 0;
      for (const [g, want] of Object.entries(needsOf(world, place))) {
        if (world.stock(self.id, g as Good) < (want ?? 0)) missing += 1;
      }
      return missing;
    })();
    // A BEAST GOES OFF IN A WAY A FIELD DOES NOT.
    //
    // A field left a week is a field. A herd left a week is dead capital and
    // its owner should feel that before anybody else does, so neglect presses
    // on both the wage and the willingness to name one.
    const neglect = myHerdHere.length > 0
      ? Math.max(0, world.tick - Math.min(...myHerdHere.map((b) => b.lastTendedTick)))
      : 0;
    // A HARVEST IS THE LOUDEST REASON TO TAKE SOMEBODY ON THERE HAS EVER BEEN.
    //
    // `shortOf` counts inputs a works is missing, and a field has no inputs, so
    // it was always nought there - which meant the two men who own all the land
    // in this village had no reason to employ anybody, ever, in any season. A
    // hundred sacks standing with eleven days before the frost is a reason
    // measured in the whole of next winter, and it is exactly the thing a
    // landowner has that a labourer does not.
    const crop = cropUrgency(world, place);
    const urgency = shortOf + Math.min(3, neglect / 4) + crop * 2.5;

    // WHAT THE BARN WILL PAY FOR WHEN THE PURSE WILL NOT.
    //
    // A man may be cash-poor and food-rich, and in this village the two who
    // hold every sack of grain usually are. The `work` handler settles a wage
    // out of the heap when the purse cannot cover it, so refusing to hire on
    // the purse alone was leaving the one channel through which grain ever
    // reaches a hungry man shut for want of coin nobody needed.
    const barn = (() => {
      const r = recipeOf(world, place.kind);
      if (!r) return 0;
      let worth = 0;
      for (const g of Object.keys(r.outputs) as Good[]) {
        if (!FOODS.includes(g)) continue;
        worth += world.stock(self.id, g) * (REFERENCE_PRICE[g] ?? 0);
      }
      return worth;
    })();

    if (room > 0) {
      for (const o of others) {
        if (employmentOf(world.db, o.id)) continue;
        const rel = getRelationship(world.db, self.id, o.id);
        // A stranger will not come for less than four; someone who knows you
        // will. Offering more than a third of your purse for one day is folly.

        // WHAT A SHIFT IS WORTH TODAY, NOT WHAT IT IS WORTH IN GENERAL.
        //
        // A wage that never moves is a price list, and a price list cannot
        // carry the one thing this world is built on: that everything presses
        // on something else. A miller with no water needs a carrier badly and
        // should say so with money; a miller whose yard is full of it should
        // not be paying a premium for more. The same walk to the same well is
        // worth four coin in one week and two in the next, and a hungry man
        // reads that number and goes.
        //
        // So need moves the offer, and the offer is what makes carrying water
        // a living rather than a chore nobody chose.
        // WHAT HE BELIEVES THIS MAN IS WORTH, not what the man is worth.
        //
        // A master pays for the skill he has SEEN. Ten years of watching
        // somebody reap is ten years of knowing exactly what they are worth;
        // a stranger is a stranger, however good he actually is. That gap is
        // the whole reason anybody ever stayed in a job, and it is a fact about
        // knowledge rather than a loyalty coupon that would have to be taken
        // away from him the day he left.
        const shop2 = world.places().find((pl) => pl.ownerId === self.id);
        const trade = tradeOf(shop2 ? shop2.kind : 'farm');
        const known = skillKnownTo(world.db, self.id, o.id, trade);
        const skilled = wageMultiplier(known, trade);
        const asking = Math.round((rel.dims.familiarity < 0.12 ? 4 : 3) * skilled * 10) / 10;
        const wage = Math.min(
          // Never more than a third of what he actually has for a single day,
          // however badly it is wanted. Desperation may raise a price; it may
          // not conjure the means to pay it. What he has is the purse and, on
          // land that grows food, the heap in the barn.
          Math.max(1, Math.floor((self.coin + barn) / 3)),
          Math.round((asking + urgency * 1.5) * 10) / 10,
        );
        // Either the purse covers two days of it, or the barn does.
        if (wage < 1 || (self.coin < wage * 2 && barn < wage * 2)) continue;
        // WHAT HE HAS HEARD ABOUT THE MAN HE IS ABOUT TO GIVE THE KEYS TO.
        //
        // "The parish takes your coin; the baker simply never employs you
        // again, and that is worse" - crime.ts has said so since it was
        // written, and this is the baker. A cautious master weighs a story
        // more heavily than a careless one, because the whole of the cost is
        // borne by whoever was wrong to trust.
        const ill = disreputeOf(world.db, self.id, o.id);
        out.push({
          type: 'hire',
          params: { to: o.id, wage },
          beliefIds: ill.beliefIds,
          score:
            (0.3 +
              // Wanting the shift is one thing. NEEDING it, because the oven is
              // cold and the flour is going stale, is another, and it should
              // outweigh temperament.
              urgency * 0.9 +
              // AND THE OTHER REASON TO TAKE SOMEBODY ON.
              //
              // A man holding more goods than the whole village has coin cannot
              // sell his way up the ladder - there is nobody to sell to. What
              // he CAN do is keep people, because standing counts whoever
              // depends on you. So the barn stops being safety and becomes the
              // thing he pays them out of, which is how every patron in history
              // turned a heap into being somebody.
              patron * 1.6 +
              mot(self, 'WEALTH') * 1.0 +
              mot(self, 'POWER') * 0.4 +
              rel.dims.familiarity * 0.5 +
              rel.dims.affection * 0.4 +
              room * 0.12 -
              self.riskAversion * 0.25 -
              ill.weight * (0.8 + self.riskAversion * 1.2)) *
            // Asking the same person again and again is pestering, not commerce.
            damp(recentActs(world, self.id, 'hire', o.id), 1.2),
          driver: 'motivation:WEALTH',
          targetId: o.id,
        });
      }
    }
  }

  // Payday. An employer who can pay and does not is choosing the grievance.
  const myStaff = staffOf(world.db, self.id);
  if (myStaff.length > 0 && wagesDue(world.db, self.id, world.tick)) {
    const bill = wageBill(world.db, self.id);
    const owed = myStaff.reduce((m, e) => Math.max(m, e.unpaidDays), 0);
    if (self.coin >= bill) {
      out.push({
        type: 'pay_wages',
        params: {},
        score:
          (0.6 + owed * 0.3 + self.standing * 0.3 + mot(self, 'STATUS') * 0.3 - mot(self, 'WEALTH') * 0.25) *
          damp(recentActs(world, self.id, 'pay_wages', undefined, 4), 2),
        driver: 'obligation',
      });
    }
  }

  // Walking out. The decision is already made in `wantsToQuit`; what is scored
  // here is how badly, and how soon.
  if (job && wantsToQuit(world.db, job, self)) {
    const l = loyalty(world.db, self.id, job.employerId);
    out.push({
      type: 'quit',
      params: {},
      score:
        (0.45 + job.unpaidDays * 0.3 - l * 0.8 - (hunger > 0.7 || coinNeed > 0.75 ? 0.35 : 0)) *
        damp(recentActs(world, self.id, 'quit', undefined, 8), 1.5),
      driver: 'obligation',
      targetId: job.employerId,
    });
  }


  // --- market -------------------------------------------------------------
  const sold = all<{ good: string; price: number }>(
    world.db,
    'SELECT good, price FROM prices WHERE place_id = ?',
    self.placeId,
  );
  // Somebody has to be behind the counter. An ownerless stall neither pays nor
  // stocks anything, and proposing a sale at one produced forty-four refusals
  // in a single month for the same reason every time.
  const counterparty = place && place.ownerId && place.ownerId !== self.id ? world.character(place.ownerId) : null;

  for (const s of sold) {
    const g = s.good as Good;
    const isFood = FOODS.includes(g);
    // What they think is on the shelf, which may be yesterday's news.
    const onSale = place ? plannedStock(world, self, place.id, g) : 1;
    if (isFood && hunger > 0.3 && self.coin >= s.price && onSale >= 1) {
      out.push({
        type: 'buy',
        params: { good: g, qty: 1 },
        score: pressure(hunger) * 1.2 - (s.price / Math.max(1, self.coin)) * 0.6,
        driver: 'need:hunger',
      });
    }
    const short = trade.get(g) ?? 0;
    if (short >= 1 && counterparty && self.coin >= s.price && onSale >= 1) {
      const qty = Math.max(1, Math.min(Math.ceil(short), Math.floor(self.coin / s.price), Math.floor(onSale), 4));
      out.push({
        type: 'buy',
        params: { good: g, qty },
        score:
          0.4 +
          mot(self, 'WEALTH') * 1.2 +
          Math.min(1, short / 4) * 0.6 -
          // Spending the last of the purse on stock is a gamble, not a plan.
          ((s.price * qty) / Math.max(1, self.coin)) * 0.8,
        driver: 'motivation:WEALTH',
        targetId: counterparty.id,
      });
    }

    // SELLING IS ABOUT SURPLUS, NOT ABOUT BEING BROKE.
    //
    // This was gated behind `coinNeed > 0.3`, which was true of two or three
    // people in thirty because nothing ever took money out of anybody's purse.
    // The result: a farmer sat on a hundred and seventy-five sacks of grain
    // and never once offered any of it, while people a field away had nothing
    // to buy. A man with more than he can eat sells because it is more than he
    // can eat; needing the money is a reason on top, not the permission.
    const held = inv[g] ?? 0;
    // What a person will not part with: a week's eating, or a working stock of
    // the thing their trade runs on. A miller who sells every sack of grain
    // has nothing to grind in the morning.
    const reserve = Math.max(isFood ? 7 : 2, (worksWith.get(g) ?? 0) * 4);
    const surplus = held - reserve;
    if (surplus >= 1 && counterparty) {
      const takeHome = s.price * 0.85;
      const qty = Math.max(1, Math.min(Math.floor(surplus), Math.floor(counterparty.coin / Math.max(0.5, takeHome)), 5));
      const meta = world.priceMeta(place!.id, g);
      // Is this a good price, or merely a price? Above the reference is a
      // reason to sell today rather than tomorrow.
      const dear = meta && meta.reference > 0 ? clamp01((s.price / meta.reference - 1) * 1.2) : 0;
      if (counterparty.coin >= takeHome) {
        out.push({
          type: 'sell',
          params: { good: g, qty },
          score:
            0.2 +
            // A little over is a nudge; a barn full is a standing reason.
            Math.min(1, surplus / 12) * 1.0 +
            // And what this particular sale actually puts in the purse.
            Math.min(1, (takeHome * qty) / 10) * 0.7 +
            dear * 0.8 +
            pressure(coinNeed) * 0.8 +
            mot(self, 'WEALTH') * 1.1 +
            // THE REASON A FULL BARN GETS SOLD.
            //
            // A man ended one run holding sixteen hundred day-meals while
            // nineteen people starved around him - not out of malice, and not
            // because trade was broken. He had no reason to want coin. Above
            // staying alive there was nothing worth having, so there was
            // nothing to turn the heap into.
            //
            // `urgeToRise` is that reason. It is strongest for somebody who is
            // ALMOST at the next rung, because that is how ambition behaves: a
            // man four coin short of being a cottager sells his coat, and a man
            // eight hundred short does not bother. It is scaled by what he
            // wants out of life, so somebody indifferent to standing walks past
            // all of it - the world offers the room, never the inclination.
            rise * 1.4 -
            // Selling the food out from under yourself while hungry is not
            // commerce, and the reserve alone does not stop it.
            (isFood ? pressure(hunger) * 0.6 : 0),
          driver: mot(self, 'WEALTH') > coinNeed ? 'motivation:WEALTH' : 'need:coin',
          targetId: counterparty.id,
        });
      }
    }
  }
  // Owner of a facility under pressure raises the price. This is where the
  // bakery shortage turns into a political event.
  if (place && place.ownerId === self.id) {
    for (const s of sold) {
      const g = s.good as Good;
      const meta = world.priceMeta(place.id, g);
      // One price move per good per day. Without this the owner re-prices
      // every phase and the market runs away.
      if (meta && world.tick - meta.lastChangeTick < 4) continue;
      if (meta && s.price >= meta.reference * 2.4) continue;
      const stock = world.stock(self.id, g);
      // A PRICE HAS TO ANSWER A FULL YARD AS WELL AS AN EMPTY ONE.
      //
      // This only ever went up. An owner raised on scarcity and never lowered
      // on glut, so every price in the village ratcheted to its ceiling and sat
      // there, and the one half of the market that is supposed to make a good
      // year FEEL like a good year was missing. A miller whose yard is full of
      // flour that nobody is buying has exactly as much reason to move the
      // price as one whose shelf is bare, and it is the same reason.
      if (stock < 3) {
        out.push({
          type: 'set_price',
          params: { good: g, price: Math.round(s.price * 1.25 * 10) / 10 },
          score: 0.3 + mot(self, 'WEALTH') * 0.8 + pressure(coinNeed) * 0.5,
          driver: 'motivation:WEALTH',
        });
      } else {
        // Has anybody actually bought any of this lately? A shelf that does not
        // move is the market saying the price is wrong, and it is the only
        // thing an owner can see without being told.
        const sales = one<{ n: number }>(
          world.db,
          `SELECT COUNT(*) AS n FROM events
            WHERE type = 'Bought' AND place_id = ? AND tick >= ? AND payload LIKE ?`,
          place.id,
          world.tick - 12,
          '%"' + g + '"%',
        );
        const stale = (sales?.n ?? 0) === 0;
        const glut = stock > 12;
        if ((stale || glut) && s.price > (meta ? meta.reference : s.price) * 0.75) {
          out.push({
            type: 'set_price',
            params: { good: g, price: Math.round(s.price * 0.8 * 10) / 10 },
            score:
              0.25 +
              (glut ? Math.min(1, stock / 30) * 0.8 : 0) +
              (stale ? 0.35 : 0) +
              // Needing money is a reason to shift stock, not a reason to sit
              // on it: a man who must eat this week undercuts one who need not.
              pressure(coinNeed) * 0.6 +
              mot(self, 'WEALTH') * 0.3,
            driver: 'motivation:WEALTH',
          });
        }
      }
    }
  }

  // --- the fifth day -------------------------------------------------------
  //
  // Five days without food and the ordinary ways have failed. From here a
  // person will take what they need and fight for it - not because hunger has
  // made them bold, but because it has stopped them counting the cost. Both
  // acts can end badly for them, and the scoring does not pretend otherwise.
  if (desperate > 0) {
    if (place && place.ownerId && place.ownerId !== self.id) {
      // A STARVING MAN TAKES FOOD, and grain and flour are not food.
      //
      // 202 refusals in forty days, all of them "No grain here", because a
      // hungry man proposed to steal a sack he could not have eaten if he had
      // got it - and the refusal cost him nothing, so he proposed it again the
      // next phase, and the next. Half the village spent its last week
      // shoplifting chaff.
      for (const g of FOODS) {
        if (plannedStock(world, self, place.id, g) < 1) continue;
        out.push({
          type: 'steal',
          params: { good: g, qty: 1 },
          // Overwhelms conscience, reputation and the fear of witnesses.
          score: 1.2 + desperate * 2.4 - self.riskAversion * 0.3,
          driver: 'need:hunger',
        });
        break;
      }
    }
    // Setting upon somebody stays the last resort: it needs more desperation
    // than theft, and you do not rob the people you love until you nearly do.
    for (const o of others) {
      const carries = FOODS.some((g) => world.stock(o.id, g) >= 1);
      if (!carries) continue;
      const rel = getRelationship(world.db, self.id, o.id);
      out.push({
        type: 'assault',
        params: { to: o.id },
        score:
          desperate * 2.6 - 0.9 - rel.dims.affection * 1.4 - rel.dims.fear * 0.8 -
          self.riskAversion * 0.5 - others.length * 0.08,
        driver: 'need:hunger',
        targetId: o.id,
      });
    }
  }

  // --- THE HOUSE KEEPS ITS HOURS --------------------------------------------
  //
  // Jan walked into the Lantern House at dusk and found nobody home - the
  // keeper was gossiping in the cafe and both women were lifting grain in
  // South Field. Historically exactly backwards: day work is day work, but a
  // house that sells company LIVES at dusk and night, and its people are
  // there then, ready, or the house is nothing. The tie is employment at (or
  // ownership of) a brothel-kind place; the pull beats field wages in the
  // evening and vanishes at dawn.
  {
    const evening = ['dusk', 'night'].includes(world.time().phase);
    if (evening) {
      // The house that is HIS - owned or worked at - not the first one in id
      // order. `found` can raise a second brothel, and with the first one
      // matched a keeper of the second never came home at dusk.
      const emp = employmentOf(world.db, self.id);
      const house = world.places().find(
        (pl) => pl.kind === 'brothel' && (pl.ownerId === self.id || (emp !== null && emp.placeId === pl.id)),
      );
      if (house && self.placeId !== house.id) {
        out.push({
          type: 'move', params: { to: house.id },
          score: 1.15 + pressure(coinNeed) * 0.3,
          driver: 'trade:company', targetId: null,
        });
      }
    }
  }

  // --- THE ELECTION WEEK -----------------------------------------------------
  //
  // When the call is out, politics is personal: a mind gives its voice to the
  // candidate it trusts and likes - or fears, which is also a reason villages
  // voted for men. One voice, changeable; the damp keeps anybody from
  // re-voting every phase. And the ambitious with standing put THEMSELVES
  // forward, which is what makes a defence a contest instead of a formality.
  {
    ensureElectionTables(world.db);
    const el = openElection(world.db, 'bailiff');
    if (el && world.tick <= el.closesTick) {
      const runners = candidatesFor(world.db, 'bailiff').filter((c) => c.id !== self.id);
      const mine = myBallot(world.db, 'bailiff', self.id);
      for (const cand of runners) {
        if (mine === cand.id) continue;
        const rel = getRelationship(world.db, self.id, cand.id);
        out.push({
          type: 'support',
          params: { who: cand.id, office: 'bailiff' },
          score:
            0.12 + rel.dims.trust * 1.2 + rel.dims.affection * 0.8 +
            (rel.dims.fear ?? 0) * 0.4 + cand.standing * 0.3 -
            (mine ? 0.5 : 0),
          driver: 'election', targetId: cand.id,
        });
      }
      // Standing for it yourself: ambition, standing, and no current office.
      if (self.office === 'none') {
        const wantsIt = mot(self, 'POWER') + mot(self, 'STATUS');
        const already = candidatesFor(world.db, 'bailiff').some((c) => c.id === self.id);
        if (!already && wantsIt > 0.25) {
          out.push({
            type: 'claim_office', params: { office: 'bailiff' },
            score: wantsIt * 1.4 + self.standing * 0.5 - self.riskAversion * 0.3,
            driver: 'election', targetId: null,
          });
        }
      }
    }
  }

  // --- THE FIGHT IN FRONT OF ME --------------------------------------------
  //
  // Three positions a mind can be in, and each is a real decision, never a
  // reflex: I have been struck and the world is waiting on my answer; a fight
  // is happening beside me; or somebody just insulted me and my pride (and
  // the ale) is doing arithmetic. World decides what is possible - these
  // candidates only say what this person WANTS.
  {
    ensureCombatTables(world.db);
    const call = pendingCall(world.db, self.id);
    const myBrawl = brawlOf(world.db, self.id);
    if (call || myBrawl) {
      const brawl = myBrawl;
      const foe = call ? world.character(call.fromId) : null;
      const cap = combatCapacity(world, self).value;
      const foeCap = foe ? combatCapacity(world, foe).value : cap;
      const rel = foe ? getRelationship(world.db, self.id, foe.id) : null;
      // Steel out doubles the fear of everyone still standing in the room.
      const fear = (rel?.dims.fear ?? 0.1) + ((brawl?.escalation ?? 0) >= 4 ? 0.5 : 0);
      const edge = cap - foeCap;
      const grudge = rel ? Math.max(0, (rel.dims.rivalry ?? 0) - rel.dims.affection) : 0.2;

      out.push({
        type: 'fight_back', params: foe ? { to: foe.id } : {},
        score: 0.6 + edge * 1.2 + grudge * 0.8 - fear * 1.2 - self.riskAversion * 0.6,
        driver: 'fight', targetId: foe?.id ?? null,
      });
      out.push({ type: 'defend', params: {}, score: 0.55 + fear * 0.4 - edge * 0.3, driver: 'fight', targetId: null });
      out.push({
        type: 'flee_fight', params: {},
        score: 0.3 + fear * 1.1 - edge * 0.8 + self.riskAversion * 0.5,
        driver: 'fight', targetId: null,
      });
      out.push({ type: 'yield', params: {}, score: 0.2 + fear * 0.9 - edge * 0.9, driver: 'fight', targetId: null });
      if ((brawl?.escalation ?? 0) < 4 && world.stock(self.id, 'knife' as Good) >= 1) {
        // Reaching for steel is what a losing, frightened armed man does -
        // which is exactly why everyone fears the loser with a knife.
        out.push({
          type: 'draw_weapon', params: {},
          score: -0.2 + fear * 0.8 + (edge < -0.3 ? 0.6 : 0) - self.riskAversion * 0.8,
          driver: 'fight', targetId: null,
        });
      }
    } else {
      const here = place ? activeBrawlAt(world.db, place.id) : null;
      if (here) {
        // A WITNESS IS A PARTICIPANT WHO HAS NOT CHOSEN YET. Friends wade in,
        // owners and office-holders step between, the frightened make for the
        // door, and everybody else watches and will retell it their own way.
        const fighters = all<{ character_id: string; side: number }>(world.db,
          `SELECT character_id, side FROM brawlers WHERE brawl_id = ? AND out IS NULL AND side > 0`, here.id);
        let dearest: { id: string; aff: number } | null = null;
        for (const f of fighters) {
          if (f.character_id === self.id) continue;
          const r = getRelationship(world.db, self.id, f.character_id);
          if (!dearest || r.dims.affection > dearest.aff) dearest = { id: f.character_id, aff: r.dims.affection };
        }
        const steelOut = here.escalation >= 4;
        if (dearest && dearest.aff > 0.45) {
          out.push({
            type: 'intervene', params: { protect: dearest.id },
            score: dearest.aff * 1.4 - self.riskAversion * 0.6 - (steelOut ? 0.6 : 0),
            driver: 'fight', targetId: dearest.id,
          });
        }
        const owner = place?.ownerId === self.id;
        out.push({
          type: 'intervene', params: {},
          score: (owner ? 0.9 : 0.2) + (self.office ? 0.5 : 0) - (steelOut ? 0.7 : 0) - self.riskAversion * 0.3,
          driver: 'fight', targetId: null,
        });
      }
      // PRIDE'S ARITHMETIC. A fresh insult from somebody standing right here,
      // weighed against affection, fear, caution - and the evening's ale,
      // which lowers exactly the wrong side of the scale.
      const courage = Math.min(0.4, drunkennessOf(world.db, self.id, world.tick) * 0.15);
      for (const o of others) {
        const slight = one<{ id: string }>(
          world.db,
          `SELECT id FROM events WHERE type IN ('Insulted', 'Threatened') AND actor_id = ? AND target_id = ? AND tick > ? LIMIT 1`,
          o.id, self.id, world.tick - 8,
        );
        if (!slight) continue;
        const rel = getRelationship(world.db, self.id, o.id);
        out.push({
          type: 'shove', params: { to: o.id },
          score:
            0.15 + (rel.dims.rivalry ?? 0) * 0.8 - rel.dims.affection * 1.0 -
            (rel.dims.fear ?? 0) * 0.9 - self.riskAversion * 0.7 + courage,
          driver: 'pride', targetId: o.id,
        });
      }
    }
  }

  // --- theft, when nothing else works -------------------------------------
  if (place && place.ownerId && place.ownerId !== self.id && hunger > 0.65) {
    // Whatever they believe is on the shelf that a person could live on. It
    // fell back to `grain` whether or not there was any and whether or not it
    // was food, which is a wasted phase dressed up as a decision.
    const target = FOODS.find((g) => plannedStock(world, self, place.id, g) > 0);
    if (target) {
      out.push({
        type: 'steal',
        params: { good: target, qty: 1 },
        // Desperation minus conscience minus fear of being seen.
        score: pressure(hunger) * 1.4 - self.riskAversion * 0.9 - self.standing * 0.5 - others.length * 0.12,
        driver: 'need:hunger',
      });
    }
  }

  // --- WHAT THE VILLAGE HAS TO SAY ABOUT ITSELF ---------------------------
  //
  // The grammar has had a mouth since `gossip` was written and the village has
  // never once opened it, because nothing here proposed the verb: 645 of 645
  // beliefs in a measured run were things people saw with their own eyes and
  // not one was something they were told. A fact that cannot travel is not a
  // social fact, it is scenery - so a secret could be witnessed by two people
  // and go no further for the rest of their lives.
  //
  // Read once, outside the loop over the room: what is worth telling is a fact
  // about the teller and the news. Who hears it is decided per person below.
  const rumours = others.length === 0
    ? []
    : socialKnowledge(world, self.id, 10)
        .map((k) => ({ k, worth: tellingWorth(world, self, k) }))
        .filter((r) => r.worth >= WORTH_TELLING)
        .sort((a, b) => b.worth - a.worth);

  // --- social -------------------------------------------------------------
  for (const o of others) {
    const rel = getRelationship(world.db, self.id, o.id);
    const theirView = getRelationship(world.db, o.id, self.id);
    const fam = rel.dims.familiarity;
    const aff = rel.dims.affection;

    // Ordinary conversation: how you speak follows how you feel.
    const register = aff > 0.45 ? 'warm' : aff < -0.3 ? 'rude' : fam > 0.25 ? 'polite' : 'plain';
    // You run out of things to say. Without this the whole village stands in
    // one room talking forever and never goes anywhere.
    const saidEnough = damp(rel.interactions, 0.35) * damp(recentActs(world, self.id, 'speak', o.id), 0.6);
    const justSpoke = world.tick - rel.lastInteractionTick <= 1 ? 0.35 : 1;

    // WHY EVERYBODY WAS IN THE CAFE.
    //
    // Twenty-five of thirty-four people in one room, and nobody working. It was
    // not that they wanted to talk that much - it was an accident of counting.
    //
    // `speak` gets one candidate PER PERSON PRESENT and the decision takes the
    // best score of all of them, while `work` gets exactly one throw. So a room
    // of twenty-five people gave conversation twenty-five chances to beat one,
    // and the winner was almost always somebody's greeting. Worse, it feeds
    // itself: the fuller the room, the more certainly the next person stays,
    // and the fuller it gets.
    //
    // This is the same max-of-many bias that was damped for movement, and the
    // fix is the same: one person's willingness to talk is a fact about THEM,
    // not about how many people are standing there. A crowd should make you
    // more likely to find SOMEBODY to talk to, not more likely to talk than to
    // eat - so the crowd's contribution grows as a root rather than linearly.
    const crowd = 1 / Math.sqrt(Math.max(1, others.length));

    out.push({
      type: 'speak',
      params: { to: o.id, register, text: '' },
      score:
        (0.16 + pressure(belonging) * 0.8 + aff * 0.35 + (fam < 0.2 ? 0.2 : 0)) *
        saidEnough * justSpoke * crowd *
        // At the feast, tongues are loose and the crowd damper eases - but only
        // ON THE SQUARE. Boosting talk everywhere made people celebrate where
        // they happened to be standing, and nobody walked to the feast at all:
        // seventy-one conversations and an empty green. The pull has to come
        // first, and the loosened tongue is the reward for arriving.
        (feastToday && world.place(self.placeId)?.kind === 'square' ? 1.8 : 1),
      driver: 'need:belonging',
      targetId: o.id,
    });

    // Passing it on. The item is chosen for THIS listener rather than for the
    // room, because of the one hard rule in it:
    //
    //   A PERSON DOES NOT GOSSIP TO THE SUBJECT OF THE GOSSIP.
    //
    // Not a penalty - an exclusion. Telling a man his own business to his face
    // is a different act with a different cost, and the grammar already has
    // two of them (`accuse`, `threaten`). Passing it to him as news would also
    // hand him a `told` belief about himself weaker than the certainty he
    // already has, which is nonsense the belief table should never hold.
    const tale = rumours.find((r) => r.k.subject !== o.id && r.k.object !== o.id);
    if (tale) {
      // SAYING IT WHERE THE SUBJECT CAN HEAR is allowed and made rare, rather
      // than forbidden. `gossip` is a LOCAL act: everybody standing there sees
      // it said, the subject included. The discreet drop their voice and wait
      // for another afternoon; somebody with little enough caution says it
      // anyway, and should be able to - the world has to be able to produce
      // the scene where a man hears his own name.
      const overheard = others.some((c) => c.id === tale.k.subject || c.id === tale.k.object);
      const discretion = overheard ? 0.15 + (1 - self.riskAversion) * 0.3 : 1;
      out.push({
        type: 'gossip',
        params: { to: o.id, about: tale.k.propositionId },
        // The plainest case of a belief moving a choice there is: without this
        // row in his head there is no act at all, and the record should be
        // able to say which one it was and therefore who he had it from.
        beliefIds: [tale.k.propositionId],
        score:
          (0.18 + tale.worth * 1.5) *
          // News is for people you know. A stranger gets the weather.
          (0.4 + fam * 0.9 + Math.max(0, rel.dims.trust) * 0.3) *
          discretion *
          // The same max-of-many correction the greeting above carries: one
          // person's readiness to talk is a fact about them, not about how
          // many pairs of ears happen to be standing in the room.
          crowd *
          damp(recentActs(world, self.id, 'gossip', o.id), 0.9) *
          // And NOBODY IS A RUMOUR MILL. Damped on telling anybody anything,
          // the way charity is: a village of thirty is thirty chances in one
          // afternoon to become the person who always has something, and a
          // world where every idle phase produces a rumour is as wrong as one
          // where none does.
          damp(recentActs(world, self.id, 'gossip', undefined, 8), 0.55),
        driver: 'social:gossip',
        targetId: o.id,
      });
    }

    // --- THE LADDER ------------------------------------------------------
    //
    // INTIMACY IS NOT A HUNGER. This is the invariant, and it is worth stating
    // plainly because the first version of this block broke it and the numbers
    // said so immediately: scoring the rungs off a flat `INTIMACY` motivation
    // produced 285 refusals and one success in sixty days, and a sixty-one
    // year old priest propositioning twelve people. A need that rises until it
    // is met and then points at the nearest eligible body is how thirst works.
    // It is not how this works.
    //
    // A targeted social motivation instead, and all three parts are required:
    //
    //     I want THIS person            (mutual, derived attraction)
    //   + our relationship is HERE      (the rung below, actually reached)
    //   + this moment may be right      (their state, my state, who is watching)
    //
    // Take any one away and the act should not be proposed at all. Note what
    // is absent: there is no term that grows because nothing has happened for
    // a while. Being alone does not make anybody want a particular person.
    const offer = nextRung(world.db, self, o, world.tick);
    // The world only proposes a rung for a mind it actually models. A human or
    // an external mind is ASKED, and that ask comes from somebody else's act,
    // never from this function deciding on their behalf.
    const step = offer.worldMayAct ? offer.offered : null;
    if (step && self.age >= 18 && o.age >= 18) {
      const pull = attraction(world.db, self, o);
      const theirPull = attraction(world.db, o, self);
      // Wanting somebody who does not want you back is a real state and it
      // stays one-sided. It may still be acted on - but far more faintly, and
      // it gets fainter every time it is refused.
      const mutual = Math.min(pull.value, theirPull.value);
      const oneSided = pull.value - mutual;

      // Capacity. Two people can love each other and still have nothing left
      // today: this is what turns "affection 0.75 unlocks kiss" into "they are
      // fond of each other, but one of them has not eaten."
      const spare = 1 / (1 + pressure(hunger) * 6);
      const refusedBefore = recentActs(world, self.id, step, o.id);

      out.push({
        // The ladder calls the fourth rung `intimacy`; the grammar calls it
        // `lie_with`. Proposing the ladder's name produced `unknown_action`
        // every time - and the damper counts accepted intents, so it never
        // stopped trying.
        type: step === 'intimacy' ? 'lie_with' : step,
        params: { to: o.id },
        // The motivation SHAPES the pull; it does not supply it. Somebody with
        // no interest in any of this walks past, and somebody with a great deal
        // of it still needs a particular person who wants them back.
        score:
          (mutual * 1.6 + oneSided * 0.25 + mot(self, 'INTIMACY') * mutual * 1.2) *
          spare *
          damp(refusedBefore, 1.4) *
          // Half the year's courtships begin at the harvest table.
          (feastToday ? 1.5 : 1),
        driver: `bond:${step}`,
        targetId: o.id,
      });
    }

    // Paying for company is a different act with a different reason, and it is
    // deliberately NOT on the ladder: buying an evening is not a rung, and it
    // must never become a way to climb one. It competes with eating, because
    // it is money out of the same purse.
    const here = world.place(self.placeId);
    if (
      here && here.kind === 'brothel' && here.ownerId !== o.id &&
      self.age >= 18 && o.age >= 18 && self.id !== o.id &&
      self.coin >= 6 && romanticallyCompatible(self, o)
    ) {
      out.push({
        type: 'proposition',
        params: { to: o.id, coin: Math.min(8, Math.round(self.coin * 0.3)) },
        score:
          (mot(self, 'INTIMACY') * 0.9 + attraction(world.db, self, o).value * 0.6 -
            pressure(hunger) * 1.6) *
          damp(recentActs(world, self.id, 'proposition', o.id), 0.8),
        driver: 'motivation:INTIMACY',
        targetId: o.id,
      });
    }

    if ((o.needs.belonging ?? 0) > 0.5 || (o.needs.hunger ?? 0) > 0.6) {
      out.push({
        type: 'comfort',
        params: { to: o.id },
        score:
          (0.2 + aff * 0.7 + mot(self, 'KIN') * 0.5 + mot(self, 'FAITH') * 0.4) *
          damp(recentActs(world, self.id, 'comfort', o.id), 0.8),
        driver: 'motivation:KIN',
        targetId: o.id,
      });
    }

    // Gifts. Flowers when there is affection, bread when they are starving.
    if ((inv.flowers ?? 0) >= 1 && aff > 0.15) {
      out.push({
        type: 'gift',
        params: { to: o.id, good: 'flowers', qty: 1 },
        // Saturating: the fourth bouquet in three days says less than the first.
        score:
          (0.45 + aff * 1.3 + intimacy * 1.0 + mot(self, 'INTIMACY') * 0.9) *
          damp(recentActs(world, self.id, 'gift', o.id), 0.9),
        driver: 'motivation:INTIMACY',
        targetId: o.id,
      });
    }
    // A MOUNTAIN OF GRAIN BESIDE A STARVING MAN IS NOT AN INERT FACT.
    //
    // This looked only at bread, so the two men holding 347 of the village's
    // 375 sacks could stand beside somebody dying of hunger for a whole winter
    // and the thought never crossed the arithmetic. And it weighed one loaf the
    // same whether you had two or three hundred: a tenth of your larder is a
    // sacrifice and a thousandth of it is not, and people know the difference.
    {
      const theirs = starvationOf(world.db, o.id, world.tick);
      const give = FOODS.filter((g) => (inv[g] ?? 0) >= 2)
        .sort((a, b) => (inv[b] ?? 0) - (inv[a] ?? 0))[0];
      // CHARITY IS FOR SOMEBODY IN TROUBLE, NOT FOR EVERYBODY WHO IS PECKISH.
      //
      // Opened to any food and any hungry neighbour, this became a firehose:
      // 445 gifts in forty-four days, grain circulating as alms instead of
      // being worked, milled or sold, and the mill turning over exactly once
      // in the whole run because the miller had given his grain away. What it
      // is for is the man who is actually running out - the reserve, not the
      // appetite - and there has to be a real heap behind it.
      const inTrouble = theirs.reserve < 2;
      if (give && inTrouble && (inv[give] ?? 0) >= 8) {
        // What it costs you, as a share of what you have. A heap so large that
        // giving from it is barely felt is a heap that ought to be given from.
        const cheap = clamp01(1 - 1 / Math.max(1, (inv[give] ?? 0) / 6));
        out.push({
          type: 'gift',
          params: { to: o.id, good: give, qty: 1 },
          score:
            (0.15 +
              aff * 0.6 +
              mot(self, 'FAITH') * 0.6 +
              mot(self, 'KIN') * 0.5 +
              cheap * 0.35 +
              // Somebody actually dying in front of you is a different thing
              // from somebody who missed their dinner.
              theirs.severity * 1.2 +
              self.standing * 0.3 -
              pressure(hunger) * 0.8 -
              0.35) *
            // Damped on how much you have been giving away AT ALL, not only on
            // how often to this one man. A village of thirty is thirty chances
            // to be generous in a single afternoon.
            damp(recentActs(world, self.id, 'gift', o.id, 8), 0.7) *
            damp(recentActs(world, self.id, 'gift', undefined, 8), 0.5),
          driver: 'motivation:FAITH',
          targetId: o.id,
        });
      }
    }

    // Courtship, only where the ground has been prepared.
    // You do not court your sister. The world refuses it - a hundred and
    // thirty-five times in one run - and every refusal is a phase somebody
    // spent finding out something they have known all their life.
    const kinship = bondBetween(world.db, self.id, o.id);
    const kin = kinship !== null && ['spouse', 'sibling', 'parent', 'child'].includes(kinship.kind);
    // A second `court` candidate used to stand here, blind to the ladder. It
    // re-courted every two phases, and each `Courted` reset the clock the kiss
    // was waiting on - measured fifty courtships and not one kiss. The
    // ladder-aware candidate above already proposes `court` when it is the
    // rung that is next; nothing else may.
    void kin;

    // Grudges become acts once they are strong enough to overcome caution.
    if (rel.dims.rivalry > 0.35 || rel.dims.affection < -0.4) {
      out.push({
        type: 'threaten',
        params: { to: o.id, about: '' },
        // Revenge saturates too, or a grudge becomes a daily ritual.
        score:
          (rel.dims.rivalry * 0.9 + mot(self, 'VENGEANCE') * 1.1 - self.riskAversion * 0.8 - 0.3) *
          damp(recentActs(world, self.id, 'threaten', o.id), 1.2),
        driver: 'motivation:VENGEANCE',
        targetId: o.id,
      });
    }

    // A HUNGRY NEIGHBOUR IS A BORROWER. Credit used to be offered only to
    // somebody short of coin whom one already trusted, so a starving man with
    // no history got nothing, and nineteen loans were made in six years while
    // thirty-three people died with empty purses beside neighbours holding
    // hundreds. Hunger is the oldest reason to lend: the interest is already
    // in the contract, the man with a field to seize is the safer risk, and a
    // creditor who cares for wealth more than for faith is what a village
    // calls a usurer (the owner's instruction, 2026-09-03).
    const starving = (o.foodDays ?? 0) < 2 || (o.needs.hunger ?? 0) > 0.6;
    const wantsCoin = (o.needs.coin ?? 0) > 0.5;
    // One open debt at a time, and not again this week: the first version of
    // the hunger clause made 360 loans in a year, lending the same man his own
    // repayment back the phase after he made it, and nobody worked a field.
    const alreadyOwes = starving || wantsCoin
      ? one<{ n: number }>(
          world.db,
          "SELECT COUNT(*) AS n FROM contracts WHERE status = 'active' AND creditor_id = ? AND debtor_id = ?",
          self.id, o.id,
        )?.n ?? 0
      : 0;
    if (self.coin >= 10 && alreadyOwes === 0 && (wantsCoin || starving) && (rel.dims.trust > 0.1 || starving)) {
      // Credit is worse than a wage. A day's work at least gets done before
      // the master finds out he was wrong about the man; coin handed over is
      // gone the moment it leaves the purse, so the same story counts for more
      // here than it does at the hiring.
      const ill = disreputeOf(world.db, self.id, o.id);
      const canRepay = world.places().some((p) => p.ownerId === o.id) ? 0.3 : 0;
      out.push({
        type: 'lend',
        params: { to: o.id, coin: Math.min(20, Math.round(self.coin * 0.3)), days: starving ? 7 : 4 },
        beliefIds: ill.beliefIds,
        score:
          (0.15 +
            mot(self, 'WEALTH') * 0.5 +
            rel.dims.trust * 0.4 +
            theirView.dims.obligation * 0.2 +
            (starving ? 0.35 + mot(self, 'WEALTH') * 0.5 + mot(self, 'FAITH') * 0.3 + canRepay : 0) -
            ill.weight * 1.2) *
          damp(recentActs(world, self.id, 'lend', undefined, 28), 1.5),
        driver: 'motivation:WEALTH',
        targetId: o.id,
      });
    }
  }

  // --- debts --------------------------------------------------------------
  for (const c of contracts) {
    if (c.debtorId === self.id && self.coin >= c.principal) {
      out.push({
        type: 'repay',
        params: { contract: c.id },
        score: 0.3 + (world.tick >= c.dueTick ? 0.8 : 0) + self.standing * 0.4,
        driver: 'obligation',
      });
    }
    if (c.creditorId === self.id && world.tick >= c.dueTick) {
      const debtorRel = getRelationship(world.db, self.id, c.debtorId);
      out.push({
        type: 'seize_collateral',
        params: { contract: c.id },
        score: 0.2 + mot(self, 'WEALTH') * 0.9 - debtorRel.dims.affection * 1.2 - self.standing * 0.3,
        driver: 'motivation:WEALTH',
        targetId: c.debtorId,
      });
      out.push({
        type: 'forgive_debt',
        params: { contract: c.id },
        score: debtorRel.dims.affection * 1.3 + mot(self, 'FAITH') * 0.8 + mot(self, 'STATUS') * 0.4 - 0.5,
        driver: 'motivation:FAITH',
        targetId: c.debtorId,
      });
    }
  }

  // --- asking for work -----------------------------------------------------
  //
  // Gating `work` behind employment closed the one door a hungry person had:
  // they could no longer simply put in a shift on somebody's field. Asking has
  // to be at least as available as working was, or hunger becomes a sentence
  // rather than a pressure.
  if (!employmentOf(world.db, self.id)) {
    const here = place && place.ownerId && place.ownerId !== self.id ? place : null;
    // Asking is for the doors that are shut. On common land the door is open,
    // so a request there is not initiative, it is a wasted phase - and it was
    // a wasted phase scored ABOVE eating, which is how the village died.
    if (here && recipeOf(world, here.kind) && !COMMON_LAND.has(here.kind)) {
      const owner = others.find((o) => o.id === here.ownerId) ?? null;
      const room = staffAt(world.db, here.id).length < Math.max(1, here.workSlots);
      // You can see whether a man has the money to take anyone on. He does not
      // hide his mill's emptiness, and asking a pauper for a wage is not hope,
      // it is not looking. Three hundred and eight of three hundred and
      // thirteen requests were refused for exactly this.
      const canPay = owner ? owner.coin >= 9 : false;
      if (owner && room && canPay) {
        out.push({
          type: 'seek_work',
          params: { from: owner.id },
          // Below `work` and far below `eat`, and saturating: a man who has
          // been turned away four times this week has learned something.
          score:
            (0.3 + pressure(hunger) * 0.55 + pressure(coinNeed) * 0.9) *
            damp(recentTries(world, self.id, 'seek_work', owner.id, 24), 0.8),
          driver: 'need:coin',
          targetId: owner.id,
        });
      }
    }
    // Otherwise go where the work is - the fields first, because that is where
    // food comes from and nobody's permission is needed to lift it.
    if (hunger > 0.35 || coinNeed > 0.4) {
      for (const exit of world.exits(self.placeId)) {
        const dest = world.place(exit.placeId);
        if (!dest || !recipeOf(world, dest.kind)) continue;
        const open = COMMON_LAND.has(dest.kind);
        const ownerThere = dest.ownerId
          ? world.charactersAt(dest.id).some((c) => c.id === dest.ownerId)
          : false;
        if (!open && !ownerThere) continue;
        // Bare ground is bare whether or not you are hungry.
        if (dest.yieldCap > 0 && dest.yieldPool < 1) continue;
        out.push({
          type: 'move',
          params: { to: dest.id },
          score: 0.3 + pressure(hunger) * (open ? 0.9 : 0.5),
          driver: 'need:hunger',
        });
      }
    }
  }

  // --- building it up ------------------------------------------------------
  // An owner with money and materials sitting idle should be putting them into
  // the thing that earns.
  if (place && place.ownerId === self.id && place.level < 5) {
    const cost = improvementCost(place.level);
    const mats = materialsOf(world.db, self.id);
    if (self.coin >= cost.coin && mats.wood >= cost.wood && mats.tools >= cost.tools) {
      out.push({
        type: 'improve',
        params: {},
        score: 0.5 + mot(self, 'WEALTH') * 1.1 + mot(self, 'LEGACY') * 0.8 + mot(self, 'STATUS') * 0.5,
        driver: 'motivation:WEALTH',
      });
    }
  }

  // A bailiff has a purse that is not his, and both halves of what to do with
  // it: fill it, and spend it where people can see.
  if (self.office === 'bailiff') {
    const purse = treasury(world.db);
    // The cheapest thing the office could actually build. An empty treasury is
    // not a virtue; it is a bailiff who has not done the first half of the job.
    const nextWork = world
      .places()
      .filter((p) => ['granary', 'square', 'church', 'library', 'park'].includes(p.kind) && p.level < 5)
      .reduce((m, p) => Math.min(m, improvementCost(p.level).coin), Infinity);
    const shortfall = Number.isFinite(nextWork) ? clamp01(1 - purse / nextWork) : 0;

    // Proposing a levy inside the cooldown is a wasted phase and a refusal on
    // the record, so it is simply not proposed.
    if (world.tick - lastLevyTick(world.db) >= LEVY_COOLDOWN) {
      out.push({
        type: 'levy_tax',
        params: { rate: 0.08 + mot(self, 'WEALTH') * 0.18 },
        // Taxing is unpopular, so it takes ambition or need to reach for it -
        // but it used to take so much of both that no bailiff in any run ever
        // levied a penny, the treasury stayed at nought, and the only thing in
        // the world that removes coin from a purse never once fired.
        score:
          (0.5 +
            mot(self, 'POWER') * 1.5 +
            mot(self, 'STATUS') * 0.6 +
            // Taxing for a purpose is defensible; taxing because you may is not.
            shortfall * 1.2 -
            // A well-regarded bailiff has more to lose by it.
            self.standing * 0.5 -
            self.riskAversion * 0.3) *
          // A LEVY IS REMEMBERED. The cooldown says how often it is LEGAL, not
          // how often it is bearable. Left undamped the bailiff taxed at every
          // legal opportunity - twelve levies in twenty-five days - and since
          // public works burn the treasury rather than paying anybody to build,
          // two thirds of every coin in the village left circulation for good
          // and the market died of the cure.
          damp(recentActs(world, self.id, 'levy_tax', undefined, 32), 0.4),
        driver: 'motivation:POWER',
      });
    }
    for (const p of world.places()) {
      if (!['granary', 'square', 'church', 'library', 'park'].includes(p.kind)) continue;
      if (p.level >= 5) continue;
      if (purse < improvementCost(p.level).coin) continue;
      out.push({
        type: 'public_works',
        params: { place: p.id },
        // Spending it well is how the office is kept.
        score: 1.1 + mot(self, 'STATUS') * 1.0 + mot(self, 'LEGACY') * 0.8 + (1 - self.standing) * 0.5,
        driver: 'motivation:STATUS',
      });
    }
  }

  // --- office -------------------------------------------------------------
  const vacantOffices = ['bailiff', 'baker', 'miller'].filter(
    (o) => !world.db.prepare('SELECT 1 FROM characters WHERE office = ? AND alive = 1').get(o as never),
  );
  for (const office of vacantOffices) {
    const already = world.truth(world.propositionId('wants_office', self.id, office));
    if (already !== null && already > 0.5) continue;
    // AN EMPTY OFFICE HAS TO BE WORTH REACHING FOR.
    //
    // This scored around half a point for the most ambitious woman in the
    // village and lost to a conversation every phase for twenty-three days, so
    // the bailiff's chair stayed empty from the second morning on: no levy, no
    // treasury, no public works, and no reason for anybody to want money. It
    // is a rare act - once claimed, this branch never fires again for that
    // person - so it can afford to be loud.
    const hungryVillage = clamp01(villageHunger(world).over06 / 10);
    out.push({
      type: 'claim_office',
      params: { office },
      // Standing is measured AGAINST the ordinary half-point, not from zero.
      // Scored from zero, every labourer in the village was as plausible a
      // bailiff as the woman who had just held the office, and all thirty-one
      // inhabitants put themselves forward within a single morning. A
      // stampede is not a contest.
      score:
        mot(self, 'POWER') * 3.6 +
        mot(self, 'STATUS') * 1.8 +
        mot(self, 'LEGACY') * 0.9 +
        (self.standing - 0.5) * 2.2 +
        // A place with nobody minding it is a call to the sort of person who
        // minds things - and to the sort who sees an opening.
        (office === 'bailiff' ? hungryVillage * 0.5 : 0) -
        self.riskAversion * 0.7 -
        0.55,
      driver: 'motivation:POWER',
    });
  }

  // RELIEF IS WHAT YOU DO WITH A SURPLUS, NOT WITH YOUR STOCK IN TRADE.
  //
  // `baker` is an office, so this fired for Mara, and it emptied the bakery
  // every time: she baked twelve loaves over three shifts, gave away fourteen
  // in five handfuls, took not one coin for any of them, and was destitute and
  // wandering by the second week - which is why no bread was ever ON SALE in a
  // world where bread was occasionally baked. Charity out of a full barn is a
  // virtue. Charity out of the till is a bankruptcy, and the village loses its
  // baker either way.
  {
    const loaves = inv.bread ?? 0;
    // What a household keeps back: a week of its own eating, and - if this is
    // the thing you sell - enough left on the shelf to be a shop tomorrow.
    const sells = world.places().some((p) => p.ownerId === self.id && world.price(p.id, 'bread') !== null);
    const keep = 7 + (sells ? 6 : 0);
    const spare = loaves - keep;
    if (self.office !== 'none' && spare >= 2) {
      const hungryCount = villageHunger(world).over05;
      if (hungryCount > 0) {
        out.push({
          type: 'distribute_relief',
          params: { good: 'bread', qty: Math.min(3, Math.floor(spare)) },
          score:
            (0.2 + mot(self, 'STATUS') * 0.9 + mot(self, 'FAITH') * 0.7 + hungryCount * 0.05) *
            damp(recentActs(world, self.id, 'distribute_relief', undefined, 12), 0.8),
          driver: 'motivation:STATUS',
        });
      }
    }
  }

  // The feast pulls toward the square, from everywhere, for everybody who is
  // not at death's door.
  if (feastToday) {
    const square = world.places().find((pl) => pl.kind === 'square' && pl.region === 'village');
    if (square && self.placeId !== square.id) {
      out.push({
        type: 'move',
        params: { to: square.id },
        score: (1.5 + pressure(belonging) * 0.6) / (1 + pressure(hunger) * 3),
        driver: 'feast',
        targetId: null,
      });
    }
  }

  // --- movement: go where the need can actually be met --------------------
  // Is there anything left for me here? If not, that itself is a reason to go.
  const canWorkHere = Boolean(place && recipeOf(world, place.kind));
  const canTradeHere = sold.length > 0;
  const strangersHere = others.filter(
    (o) => getRelationship(world.db, self.id, o.id).dims.familiarity < 0.25,
  ).length;
  const restless = canWorkHere || canTradeHere || strangersHere > 0 ? 0 : 0.28;
  // Somebody standing where they could be working, who needs what the work
  // makes, should not wander off. Letting a mind weigh every place in the
  // village fixed the starving-in-sight-of-grain problem and immediately
  // created its opposite: people walked all day and worked a third as much.
  // A TRADE KEEPS HOURS.
  //
  // Measured over sixty days: the bakery was cold for 143 of 240 phases with
  // its owner alive and simply somewhere else, and the mill for 80. Whenever
  // she WAS standing in it with flour in the bin she baked - seven phases ready,
  // six shifts worked - so nothing was wrong with the reason to work. What was
  // wrong is that this block offers twenty destinations every phase against one
  // reason to stay, and the best of twenty noisy sums wins.
  //
  // A baker with a hot oven and the makings of a loaf in front of her is not
  // weighing the square against the park. Her day is here, and it stays here
  // until the bin is empty - at which point the works can no longer run, this
  // drops away, and the errands take over. Desperation still overrides it:
  // a man five days from starving goes wherever the food is.
  const worksHere = place && recipeOf(world, place.kind) &&
    (place.ownerId === self.id || (job && job.placeId === place.id));
  const shiftInHand = Boolean(worksHere) && (() => {
    const r = recipeOf(world, place!.kind)!;
    const store = place!.ownerId ?? self.id;
    return Object.entries(r.inputs).every(([g, q]) => world.stock(store, g as Good) >= (q ?? 0)) &&
      !(Object.keys(r.inputs).length === 0 && place!.yieldCap > 0 && place!.yieldPool < 1);
  })();
  // ...but a man with nothing left in him has somewhere else to be, and the
  // test for that is the CLOCK, not the appetite. Gated on `desperate` - five
  // days past empty - this held the miller at his own wheel from the moment his
  // reserve ran out: he ground flour every phase for eleven days, piled up
  // twenty-six sacks of it beside a hundred of grain, and starved to death
  // there with the bakery two minutes' walk away. A day's food left is late
  // enough.
  const shouldStay = shiftInHand && starving.reserve > 1
    ? 0.2
    : canWorkHere && (hunger > 0.35 || coinNeed > 0.35) ? 0.55 : 1;

  const hasWork = Boolean(job);

  // Everywhere reachable, not only the next doorway.
  //
  // This was adjacency-only, and it starved the village. The fields are two
  // steps from the square, so a hungry man standing in the square could not
  // even CONSIDER walking to them: he weighed the bakery, the chapel and the
  // café, found no food, and stayed. Two farmers ended a month sitting on nine
  // hundred sacks of grain while twenty-nine people died within a few minutes'
  // walk of it. `move` has been able to cross the village for some time; the
  // mind that chooses where to go had not caught up.
  for (const dest of world.places()) {
    if (dest.id === self.placeId) continue;
    const route = world.pathTo(self.placeId, dest.id);
    if (!route) continue;
    const exit = { placeId: dest.id, phases: route.phases };
    let s = 0.14 + restless;
    // Hunger drives you to where food can be had - bought at the bakery, or
    // earned with your hands in a field. Without the second the poor starve
    // next to a shop they cannot afford.
    // A field with nothing standing in it is not a reason to walk anywhere.
    // This is the difference between a hungry man walking to work and a hungry
    // man walking two miles to be turned away - 1,340 of those in forty days,
    // against 279 shifts actually worked.
    const worthWalkingTo = dest.yieldCap > 0 ? clamp01(dest.yieldPool / 3) : 1;
    if (hunger > 0.35) {
      if (dest.kind === 'farm') s += pressure(hunger) * 1.1 * worthWalkingTo;
      // A MARKET IS SOMEWHERE FOOD IS SOLD, NOT A LIST OF TWO BUILDINGS.
      //
      // This named `bakery` and `granary` and nothing else, so the mill and
      // the cafe - both of which sell food, both of which had it - were
      // invisible to a hungry man with coin in his hand. Worse, it did not
      // ask whether there was anything on the shelf or whether he could
      // afford it, so a pauper was drawn to a bakery he could not buy at while
      // seventeen people starved with six hundred sacks of grain in the
      // village. What draws somebody is FOOD HE CAN PAY FOR, wherever it is.
      if (dest.ownerId && dest.ownerId !== self.id) {
        let bestMeal = 0;
        for (const g of FOODS) {
          const p = world.price(dest.id, g);
          if (p === null || self.coin < p) continue;
          // What they believe is on the shelf, which may be yesterday's news -
          // and being wrong is how a belief gets corrected.
          if (plannedStock(world, self, dest.id, g) < 1) continue;
          // A loaf goes further than a handful of grain, and cheap is better
          // than dear when the purse is thin.
          const meals = (FOOD_DAYS[g] ?? 1) / Math.max(0.2, p);
          bestMeal = Math.max(bestMeal, Math.min(1, meals));
        }
        // Kept BELOW the pull of a field with corn standing in it, and it has
        // to be. Priced at par, this drew everybody with a coin off the land
        // and into a queue at a counter that was usually bare, and the village
        // went from seventeen dead to twenty-five in one change: buying is a
        // second-best way to eat, and it should read as one to somebody who
        // could go and lift his own dinner instead.
        // AND THE COUNTDOWN, NOT THE APPETITE.
        //
        // `eat` has carried the cube of the death clock since the day somebody
        // starved with grain in their bag; the walk to the counter never did,
        // so it was priced on how peckish a man felt and nothing else. The
        // miller had a hundred and twenty coin, a baker two minutes away with
        // loaves on the shelf, and four days past empty - and going to buy one
        // was worth 1.2 against 2.1 for another turn of his own wheel, every
        // phase, until it killed him. Hunger is a preference. This is not.
        s += (pressure(hunger) * 0.7 + Math.pow(starving.severity, 2) * 2.6) * bestMeal;
      }
    }
    if (coinNeed > 0.4 && recipeOf(world, dest.kind)) s += pressure(coinNeed) * 0.6;
    // A MASTER WHO NEEDS HANDS IS A THING YOU CAN SEE FROM THE ROAD.
    //
    // Jan's loop needs both halves: a craftsman who cannot run his works must
    // become an employer, AND a hungry man with no land must be able to find
    // him. The first half was built and the second was not - hiring could only
    // happen where the two of them happened to be standing in the same room,
    // so eight arrangements were made in forty days and the landless spent
    // 1,846 phases making conversation instead. An idle wheel and a master
    // standing beside it are not a secret.
    if (!hasWork && dest.ownerId && dest.ownerId !== self.id && recipeOf(world, dest.kind)) {
      const master = world.character(dest.ownerId);
      const wage = customaryWage(dest.kind);
      const room = staffAt(world.db, dest.id).length < Math.max(1, dest.workSlots);
      if (master && master.alive && master.placeId === dest.id && room && master.coin >= wage * 3) {
        // How badly he needs somebody, read off his own yard: an oven with no
        // wood, a wheel with no grain, beasts nobody has watered.
        let shortOfHands = 0;
        for (const [g, want] of Object.entries(needsOf(world, dest))) {
          if (world.stock(master.id, g as Good) < (want ?? 0)) shortOfHands += 1;
        }
        s += (0.25 + shortOfHands * 0.5) * (pressure(coinNeed) * 0.8 + pressure(hunger) * 0.5) *
          damp(recentTries(world, self.id, 'seek_work', master.id, 24), 0.5);
      }
    }
    // A field you may work without asking is worth walking to whether or not
    // its owner happens to be standing in it.
    if (COMMON_LAND.has(dest.kind) && (hunger > 0.3 || coinNeed > 0.3)) {
      s += (pressure(hunger) * larder * 0.5 + pressure(coinNeed) * 0.3) *
        (1 - clamp01(dest.toll) * 0.6) * worthWalkingTo;
    }
    // A LOAD OF GRAIN AND NOWHERE TO SELL IT IS NOT WEALTH.
    //
    // Surplus only becomes coin somewhere with a counter, a price and somebody
    // behind it with money. The market town pays three times what the mill
    // does and nobody had ever made the journey, because carrying stock
    // somewhere was not a reason to go anywhere.
    // YOUR OWN TRADE IS SOMEWHERE, AND IT IS NOT WHERE YOU ARE.
    //
    // A miller with four hundred sacks of grain who spends the month in the
    // square is not running a mill, and the flour he never grinds is the flour
    // the baker never gets, which is the bread nobody ever eats. In a run of
    // twenty-five days the mill turned over exactly once and not one loaf was
    // baked in the whole village.
    if (dest.ownerId === self.id && recipeOf(world, dest.kind)) {
      const r = recipeOf(world, dest.kind)!;
      const ready = Object.entries(r.inputs).every(
        ([g, q]) => world.stock(self.id, g as Good) >= (q ?? 0),
      );
      if (ready) {
        s += 0.5 +
          Math.max(0, Math.min(1.2, shiftMargin(world, dest.region, r) / 6)) *
            (0.6 + mot(self, 'WEALTH') * 1.2);
      }
    }
    // Somewhere you can simply make what your trade is short of. The bakery
    // burns wood, nobody sells wood, and the trees belong to no one - so the
    // baker has to go and cut it herself or the oven stays cold.
    if (!dest.ownerId && trade.size > 0) {
      const r = recipeOf(world, dest.kind);
      const gth = gatherableOf(world, dest.kind);
      for (const [g, short] of trade) {
        const madeHere = (r && (r.outputs[g] ?? 0) > 0) || (gth && gth.good === g);
        if (madeHere) s += Math.min(1, short / 2) * (1.1 + mot(self, 'WEALTH') * 1.0);
      }
    }
    if (dest.ownerId && dest.ownerId !== self.id) {
      const trader = world.character(dest.ownerId);
      if (trader && trader.alive && trader.coin >= 2) {
        // And the other direction: where what your trade is short of is sold.
        for (const [g, short] of trade) {
          const p = world.price(dest.id, g);
          if (p === null || self.coin < p || world.stock(trader.id, g) < 1) continue;
          s += Math.min(1, short / 4) * (0.55 + mot(self, 'WEALTH') * 0.9);
        }
        for (const [gg, qty] of Object.entries(inv)) {
          const g = gg as Good;
          const spare = (qty ?? 0) - (FOODS.includes(g) ? 7 : 2);
          if (spare < 1) continue;
          const p = world.price(dest.id, g);
          if (p === null) continue;
          const worth = Math.min(spare, Math.floor(trader.coin / Math.max(0.5, p * 0.85)), 6) * p * 0.85;
          s += Math.min(1.4, worth / 10) * (0.5 + mot(self, 'WEALTH') * 1.4 + pressure(coinNeed) * 0.5);
        }
      }
    }
    if (belonging > 0.4 && (dest.kind === 'square' || dest.kind === 'tavern' || dest.kind === 'cafe')) {
      s += pressure(belonging) * 0.7;
    }
    // Go where the flowers are, if there is someone to bring them to.
    if (dest.kind === 'park' && (inv.flowers ?? 0) < 1) {
      s += intimacy * 0.8 + mot(self, 'INTIMACY') * 0.6;
    }
    if (safety > 0.6 && dest.kind === 'house') s += safety * 0.5;
    // Somewhere a person you care about was last seen.
    const draw = world
      .charactersAt(dest.id)
      .reduce((acc, c) => Math.max(acc, getRelationship(world.db, self.id, c.id).dims.affection), 0);
    s += draw * 0.5;
    // Somewhere you have not been lately is worth a look.
    const crowd = world.charactersAt(dest.id).length;
    s += crowd === 0 ? 0.04 : crowd > 6 ? -0.05 : 0.02;
    // A journey out of the settlement is a real undertaking; a walk across it
    // is not. Both are damped, but not equally.
    const hops = route.path.length;
    out.push({
      type: 'move',
      params: { to: dest.id },
      // A DAY HAS A SHAPE, AND WALKING IS PART OF IT.
      //
      // Crossing the village costs no phase, by design - a walk to the square
      // is not a journey to the next valley. But this block proposes one
      // candidate PER PLACE, so `move` gets twenty throws of the dice against
      // one throw for working, and the best of twenty noisy sums wins almost
      // every time. 1,399 walks against 320 shifts, in a village where people
      // were starving next to grain.
      //
      // The honest correction is not to make walking expensive; it is that
      // somebody who has already been up and down the village four times this
      // morning is not about to do it again. Errands are damped separately and
      // more gently, because an errand is a reason.
      score: ((s * shouldStay) / (1 + exit.phases * 0.9 + hops * 0.12)) *
        damp(recentActs(world, self.id, 'move', undefined, 6), 0.55),
      driver: 'movement',
    });
  }

  // Meaningful inactivity. Someone with nothing pressing should be free to
  // rest or simply watch - an idle rate of zero means busy agents, not
  // believable inhabitants.
  const contentment = Math.max(0, 1 - Math.max(hunger, coinNeed, belonging, intimacy));
  out.push({
    type: 'rest',
    params: {},
    score: 0.1 + safety * 0.3 + contentment * 0.5,
    driver: 'need:safety',
  });
  out.push({ type: 'wait', params: {}, score: 0.08 + contentment * 0.35, driver: 'idle' });
  return out;
}

/**
 * A genuine dilemma is where a language model would be worth paying for: the
 * top two options are close, and at least one of them is socially loaded.
 * Everything else is arithmetic and should stay arithmetic.
 */
export function needsJudgment(ranked: Candidate[]): boolean {
  if (ranked.length < 2) return false;
  const [a, b] = ranked;
  const close = Math.abs(a.score - b.score) < 0.12;
  const social = new Set(['court', 'threaten', 'accuse', 'bribe', 'gift', 'lie', 'seize_collateral', 'forgive_debt']);
  return close && (social.has(a.type) || social.has(b.type));
}

/** Top memories about a subject, used to explain a decision, not to make it. */
export function recallAbout(world: World, characterId: ID, subjectId: ID | undefined, limit = 3): Memory[] {
  if (!subjectId) return [];
  return all<{
    id: string;
    kind: string;
    text_key: string;
    text_params: string;
    salience: number;
    emotion: number;
    event_id: string | null;
    created_tick: number;
  }>(
    world.db,
    `SELECT id, kind, text_key, text_params, salience, emotion, event_id, created_tick
       FROM memories
      WHERE character_id = ? AND faded = 0 AND subject_ids LIKE ?
      ORDER BY salience DESC, created_tick DESC LIMIT ?`,
    characterId,
    `%${subjectId}%`,
    limit,
  ).map((r) => ({
    id: r.id,
    characterId,
    kind: r.kind as Memory['kind'],
    subjectIds: [subjectId],
    textKey: r.text_key,
    textParams: JSON.parse(r.text_params || '{}'),
    salience: r.salience,
    emotion: r.emotion,
    certainty: 1,
    source: 'witnessed',
    eventId: r.event_id,
    createdTick: r.created_tick,
    faded: false,
  }));
}

/**
 * Decide. Returns an intent whose justification records what was considered and
 * rejected - this is what makes the causal graph real rather than a story told
 * afterwards.
 */
/**
 * WHAT THE VILLAGE SPENT THE WEEK DOING, BY REASON.
 *
 * An instrument, not state the world reads: the justification record keeps the
 * score and the runners-up but not which need or motivation produced the
 * winner, and without that a run of a thousand `move` acts is unreadable - you
 * can see that half the village walked all day and not why. Every probe in
 * `scripts/` reads this; nothing in the world does, and clearing it changes
 * nothing about what happens next.
 */
export const driverTally = new Map<string, number>();

export function decide(world: World, self: Character): ActionIntent | null {
  const ranked = candidates(world, self).sort((a, b) => b.score - a.score);
  if (ranked.length === 0) return null;
  const chosen = ranked[0];
  if (chosen.score <= 0) return null;
  const tag = `${chosen.type}:${chosen.driver}`;
  driverTally.set(tag, (driverTally.get(tag) ?? 0) + 1);

  const memories = recallAbout(world, self.id, chosen.targetId);
  const justification: Justification = {
    goalId: null,
    // WHAT HE THOUGHT HE KNEW WHEN HE CHOSE. Empty in 100 % of intents since
    // ADR-0001 promised the causal graph, because nothing a character believed
    // about anybody had ever entered a score. A proposition id here means: he
    // holds a belief about this, it weighed on the number below, and the row
    // (`beliefs` keyed by him and it) carries who told him and how sure he was.
    beliefIds: chosen.beliefIds ?? [],
    causeEventIds: recentCauses(world, self, chosen.driver),
    memoryIds: memories.map((m) => m.id),
    score: Math.round(chosen.score * 1000) / 1000,
    alternatives: ranked.slice(1, 4).map((c) => ({ type: c.type, score: Math.round(c.score * 1000) / 1000 })),
    decidedBy: 'utility',
    externalReasonRefs: null,
  };
  return world.makeIntent(self.id, chosen.type, chosen.params, justification);
}

/**
 * The world event this act is answering. A hunger pang, a price rise, a poor
 * harvest - these are the roots most causal chains actually start from, and
 * without them every need-driven act is an orphan in the graph.
 */
function recentCauses(world: World, self: Character, driver: string): string[] {
  const since = world.tick - 8;
  const pick = (sql: string, ...args: unknown[]): string[] =>
    all<{ id: string }>(world.db, sql, ...args).slice(0, 2).map((x) => x.id);

  if (driver === 'need:hunger') {
    const own = pick(
      "SELECT id FROM events WHERE type = 'Hunger' AND actor_id = ? AND tick >= ? ORDER BY tick DESC LIMIT 2",
      self.id,
      since,
    );
    if (own.length > 0) return own;
    return pick(
      "SELECT id FROM events WHERE type IN ('Harvest','PriceChanged','PriceDrift') AND tick >= ? ORDER BY tick DESC LIMIT 2",
      since,
    );
  }
  if (driver === 'need:coin' || driver === 'motivation:WEALTH') {
    return pick(
      "SELECT id FROM events WHERE type IN ('PriceChanged','PriceDrift','Harvest') AND tick >= ? ORDER BY tick DESC LIMIT 2",
      since,
    );
  }
  if (driver === 'motivation:POWER' || driver === 'motivation:STATUS') {
    return pick(
      "SELECT id FROM events WHERE type IN ('OfficeVacated','OfficeClaimed','CollateralSeized') AND tick >= ? ORDER BY tick DESC LIMIT 2",
      since,
    );
  }
  return [];
}

/**
 * Needs drift every phase. This is the metabolism that keeps the world moving
 * when nobody is doing anything interesting.
 */
/**
 * WANTS CHANGE WITH CIRCUMSTANCES, AND UNTIL NOW THEY DID NOT.
 *
 * Motivations were written once at the seed and never touched again. Hale Dorn
 * was seeded a survival-and-kin man - SURVIVAL 0.36, KIN 0.30, and no STATUS at
 * all - which was true of him as a poor farmer on day one. Then he became the
 * richest man in the village, sat on a year and a half of food, and his wants
 * were still those of a man afraid of the winter. Everything hung off ambition
 * - the caste ladder, patronage, the urge to hire - read his STATUS of 0.039
 * and correctly did nothing, for ever.
 *
 * The missing physics is old and simple: A SATED NEED STOPS MOTIVATING. A man
 * whose larder has been full for a season stops thinking about the larder, and
 * whatever is next in him grows into the room that frees up. A man starving
 * thinks of nothing else, whatever he used to want.
 *
 * So once a day, weight flows between motivations according to how life is
 * actually going:
 *
 *   fed and provisioned         SURVIVAL leaks back out across every other
 *                               want, in the direction of the person's nature
 *   starving                    everything drains into SURVIVAL, fast
 *   rich beyond his caste       WEALTH leaks into STATUS and POWER - money he
 *                               cannot spend stops being the point of money
 *
 * The first two are the SAME RATE in both directions, which is the whole point
 * and was the whole bug; see the note in the branch below.
 *
 * Small daily steps, deterministic, always normalised. Nature still matters:
 * the drift moves weight around, it does not invent a personality - a guarded
 * man grown rich becomes a guarded patron, not a different person.
 */
/**
 * WHAT A PERSON REACHES FOR WHEN THEY ARE NOT AFRAID.
 *
 * Sensitivities point inward (ADR-0011): they govern how strongly somebody
 * registers what happens to them, and this is exactly that reading applied to
 * an empty afternoon. Whose company is worth having, whether a name outlasting
 * you is worth anything, whether a slight is worth remembering - the answers
 * differ by temperament, and until now nothing in cognition ever asked.
 *
 * A direction, not a personality. It weights where freed weight goes; the
 * weight itself comes from the life the person is actually living.
 */
function appetite(s: Sensitivities): Record<string, number> {
  return {
    WEALTH: 0.2 + s.lossAversion * 0.5,
    POWER: 0.1 + s.statusSensitivity * 0.4 + s.riskTolerance * 0.2,
    KIN: 0.2 + s.commitmentStrength * 0.5,
    STATUS: 0.1 + s.statusSensitivity * 0.6,
    FAITH: 0.15 + (1 - s.riskTolerance) * 0.3,
    // Cautious of everyone and careless of consequence is what nurses a grudge.
    VENGEANCE: 0.05 + s.riskTolerance * 0.25 + (1 - s.trustSensitivity) * 0.15,
    LEGACY: 0.15 + s.curiosity * 0.35 + s.commitmentStrength * 0.2,
    INTIMACY: 0.15 + s.socialOpenness * 0.5,
  };
}

export function driftMotivation(world: World, self: Character): void {
  const m = { ...self.motivation } as Record<string, number>;
  const total = Object.values(m).reduce((a, b) => a + (b ?? 0), 0);
  if (total <= 0) return;

  // WHAT A PERSON HAS TO EAT, not what is in them this minute.
  //
  // The reserve counts days of food in the body and nothing else, so a miller
  // sitting on forty sacks read as a man with an empty larder every morning
  // before he had eaten - and the drain below fired on him, day after day,
  // while he was the best-provisioned person in the parish. A sack of grain is
  // a day of food that has not been eaten yet. A man knows the difference
  // between an empty stomach and an empty barn, and until now this did not.
  //
  // Same arithmetic as `mealsInHand` in `candidates`, off the same table:
  // counting a sack of chaff as a meal is how a bag of nothing came to look
  // like a larder.
  const st = starvationOf(world.db, self.id, world.tick);
  const inv = world.inventory(self.id);
  const security = st.reserve + FOODS.reduce((n, g) => n + (inv[g] ?? 0) * (FOOD_DAYS[g] ?? 0), 0);

  /** Per day, as a share of what is there. The way down and the way back. */
  const RATE = 0.12;
  /** Money past your station drifts more slowly; nothing about it is urgent. */
  const RICH_RATE = 0.012;
  /** Nobody stops wanting to live. Comfort quietens survival, it never ends it. */
  const NEVER_BELOW = 0.1;

  const move = (from: string, to: string[], amount: number) => {
    const have = m[from] ?? 0;
    const take = Math.min(have * 0.5, amount);
    if (take <= 0.0005) return;
    m[from] = have - take;
    for (const t of to) m[t] = (m[t] ?? 0) + take / to.length;
  };

  const rest = MOTIVATIONS.filter((k) => k !== 'SURVIVAL') as string[];

  if (security <= 0) {
    // Hunger is not one appetite among many. It empties the others.
    for (const k of rest) move(k, ['SURVIVAL'], (m[k] ?? 0) * RATE);
  } else {
    // THE WAY BACK HAS TO BE THE SAME SIZE AS THE WAY DOWN.
    //
    // It was not, and the asymmetry was ruinous. Twelve per cent of every
    // motivation drained away per hungry day; twelve THOUSANDTHS came back per
    // fed one, into three of the nine axes, behind a `reserve >= 5` gate that
    // a village living on porridge almost never cleared. KIN, FAITH,
    // VENGEANCE, INTIMACY and POWER had no way back at all.
    //
    // So the state was absorbing. Pressed down once, a want never returned,
    // however many comfortable weeks followed: mean motivation entropy fell
    // 1.95 at day three to 0.34 at day forty-five, and thirty-three of
    // thirty-four people sat at SURVIVAL 0.97. Everybody wanted the same one
    // thing, so `urgeToRise` read a village with no ambition in it and
    // switched the caste ladder off - and a parish of identical hungry people
    // has no social life to talk about either.
    //
    // A frightened man who has been safe for a fortnight stops being a
    // frightened man. That is the physics. Anything else is an absorbing state
    // wearing the word "drift".
    //
    // Eased in rather than gated: one day's grain in hand is not yet ease, and
    // a full barn is. Between security 1 and 5 the way back opens gradually,
    // which is also the band most of the village actually lives in.
    const ease = clamp01((security - 1) / 4);
    const give = Math.max(0, (m.SURVIVAL ?? 0) - NEVER_BELOW) * RATE * ease;
    if (give > 0.0005) {
      // WHERE THE FREED WEIGHT LANDS, and why it is not spread evenly.
      //
      // An even spread would hand every comfortable villager the same
      // comfortable personality, which is the erasure this fix exists to undo
      // wearing better numbers. Disposition is the one surviving record of who
      // somebody was before the winter pressed them flat (ADR-0011: nature is
      // a disposition, not a class), so it decides the direction, blended with
      // whatever shape is left of them so that recovery is not a second
      // rewriting of the person.
      const bent = appetite(dispositionOf(self));
      const held = rest.reduce((a, k) => a + (m[k] ?? 0), 0);
      const w = rest.map(
        (k) => (bent[k] ?? 0.2) * 0.6 + (held > 0 ? (m[k] ?? 0) / held : 0) * 0.4,
      );
      const sumW = w.reduce((a, b) => a + b, 0) || 1;
      m.SURVIVAL = (m.SURVIVAL ?? 0) - give;
      rest.forEach((k, i) => {
        m[k] = (m[k] ?? 0) + (give * w[i]) / sumW;
      });
    }
  }

  // Money past what your station can use stops being the point of money.
  const ceiling = ceilingFromCoin(self.coin);
  const standing = standingFor(world.db, self.id);
  if (ceiling > standing + 1) {
    move('WEALTH', ['STATUS', 'POWER'], RICH_RATE * (ceiling - standing));
  }

  // Renormalise and write back.
  const sum = Object.values(m).reduce((a, b) => a + (b ?? 0), 0);
  if (sum > 0) for (const k of Object.keys(m)) m[k] = (m[k] ?? 0) / sum;
  run(world.db, 'UPDATE characters SET motivation = ? WHERE id = ?', j(m), self.id);
}

export function driftNeeds(world: World, self: Character): void {
  const n = { ...self.needs };
  n.hunger = clamp01((n.hunger ?? 0) + 0.055);
  n.belonging = clamp01((n.belonging ?? 0) + 0.035);
  n.intimacy = clamp01((n.intimacy ?? 0) + 0.02);

  // WHAT MONEY IS FOR.
  //
  // The coin need used to be a flat line at eight coin: above it the need fell
  // by 0.05 a phase and nobody with nine coin cared about money at all. Since
  // nothing in the world removed coin from anybody's purse, almost everyone
  // sat above the line permanently, `coinNeed` was zero for twenty-eight of
  // thirty people, and every candidate gated on it - selling most of all -
  // was unreachable. The economy was not broken by the agents; it was
  // switched off by a constant.
  //
  // A purse is worth what it will buy. Pegging the line to the price of food
  // means a bad harvest at the bakery makes the whole village need money,
  // which is what a market is supposed to do, and a man with ambition wants
  // more than his supper regardless.
  const cheapestFood = one<{ p: number | null }>(
    world.db,
    "SELECT MIN(price) AS p FROM prices WHERE good IN ('bread', 'grain')",
  );
  const meal = cheapestFood && cheapestFood.p ? cheapestFood.p : 2;
  const wantsToHold = meal * 6 + mot(self, 'WEALTH') * 45;
  n.coin = clamp01(self.coin < wantsToHold ? (n.coin ?? 0) + 0.06 : (n.coin ?? 0) - 0.035);

  n.safety = clamp01((n.safety ?? 0) - 0.02);
  n.standing = clamp01(1 - self.standing);
  world.saveNeeds(self.id, n);
}

// ---------------------------------------------------------------------------
// Answering back with deeds, not only with words
// ---------------------------------------------------------------------------
//
// A player threatened a baker, called her names in the square, and she stood
// there. Her feelings moved, she said something sharp, and nothing happened -
// which reads as a broken game, because in a real village she would walk out,
// or go and find the bailiff.
//
// Reactions in `reactions.ts` say what somebody feels. This says what they DO
// about it, and it goes through the same grammar and the same validator as
// anybody else's act. Nobody gets a special power for being wronged.

/**
 * How a native inhabitant answers something done to them. Returns an intent to
 * be executed immediately, or null if they let it pass - which is often the
 * right answer, and always the right answer for a small slight.
 */
export function reactiveIntent(
  world: World,
  target: Character,
  actor: Character,
  act: string,
): ActionIntent | null {
  if (target.mind !== 'native' || !target.alive) return null;
  if (target.busyUntilTick > world.tick) return null;

  const rel = getRelationship(world.db, target.id, actor.id).dims;
  const bold = 1 - target.riskAversion;
  const hostile = act === 'threaten' || act === 'accuse' || act === 'steal';
  if (!hostile) return null;

  const justify = (driver: string): Justification => ({
    goalId: null,
    beliefIds: [],
    causeEventIds: [],
    memoryIds: recallAbout(world, target.id, actor.id, 2).map((m) => m.id),
    score: 1,
    alternatives: [],
    decidedBy: 'utility',
    externalReasonRefs: null,
  });

  // Somebody with authority standing right here is worth appealing to, and it
  // costs nothing but the asking.
  const authority = world
    .charactersAt(target.placeId)
    .find((c) => c.id !== target.id && c.id !== actor.id && c.office !== 'none');
  if (authority && (act === 'threaten' || act === 'steal') && rel.fear > 0.25) {
    return world.makeIntent(
      target.id,
      'accuse',
      { target: actor.id, crime: act === 'steal' ? 'theft' : 'threats' },
      justify('appeal'),
    );
  }

  // Frightened and not brave: leave. Anywhere but here.
  if (rel.fear > 0.35 && rel.fear > bold) {
    const ways = world.exits(target.placeId);
    if (ways.length > 0) {
      const away = ways[world.rng.int(ways.length)];
      return world.makeIntent(target.id, 'move', { to: away.placeId }, justify('flee'));
    }
  }

  // Brave, or angry enough not to care: answer in kind.
  if (bold > 0.45 && (rel.rivalry > 0.2 || rel.affection < -0.2)) {
    return world.makeIntent(target.id, 'threaten', { to: actor.id, about: '' }, justify('stand'));
  }

  // Wronged in public, with nobody to appeal to: say so publicly.
  if (act === 'accuse' && rel.rivalry > 0.15) {
    return world.makeIntent(
      target.id,
      'accuse',
      { target: actor.id, crime: 'slander' },
      justify('answer'),
    );
  }

  return null;
}
