// PERCEPTION - the only channel through which any mind learns about the world.
//
// This is the wall that makes the whole design honest. Nobody, native or
// external, ever receives a database row about another character. They get a
// scene: who is here, what just happened where they could see it, what they
// carry, and what they may do next.
//
// Nothing in an Observation contains another character's internal state. No
// trust score, no secret goal, no bank balance. An impression is a phrase, not
// a number, and it comes from the OBSERVER's own feelings, not from the target.

import type { DB } from '../core/db.ts';
import { all, one } from '../core/db.ts';
import type {
  BondKind,
  Character,
  ID,
  LocalizedText,
  Observation,
  Register,
} from '../core/types.ts';
import { ACTIONS, getAction } from './grammar.ts';
import type { World } from './engine.ts';
import { AGE_GATE, GATHERABLE, RECIPES } from './engine.ts';
import { bondBetween, getRelationship, impressionKey, nextRung } from './relationships.ts';
import { brawlOf, openInjuries, pendingCall, sizeUp } from './combat.ts';
import { ensureOnboardingTables } from './onboarding.ts';
import { employmentOf, isEmployedAt } from './employment.ts';
import { socialKnowledge } from '../agent/beliefs.ts';
import { starvationOf } from './survival.ts';
import { isUnwitnessed } from './retreat.ts';
import { openSupportsOf } from './birth.ts';
import { holdingsOf } from './granary.ts';
import { herdAt, herdOf } from './livestock.ts';

/** How far back an arriving character can catch up on what happened here. */
const RECENT_WINDOW = 4;

/** A week, in ticks. Long enough for "again" to mean something. */
const A_WEEK = 28;

/**
 * The acts that are done TO somebody rather than merely near them. An act on
 * this list, aimed at you, is a thing that happened to you and belongs in its
 * own stream - not mixed into the scenery where it is read as weather.
 *
 * The list is deliberately explicit rather than "anything with a target": a
 * PriceDrift has a target and is not an experience, and the moment this
 * becomes a filter on the schema instead of a judgement about what matters,
 * the flowers go back to being one line among sixty.
 */
const TOWARD_YOU = new Set([
  'Spoke', 'Asked', 'Answered', 'Gave', 'Gifted', 'Paid', 'WagesPaid', 'WagesMissed',
  'Courted', 'Comforted', 'Helped', 'Taught', 'Invited', 'Promised',
  'Hired', 'Dismissed', 'OfferedWork', 'SoughtWork', 'Lent', 'Repaid',
  'Refused', 'Rejected', 'Threatened', 'Accused', 'Assaulted', 'Stolen',
  'Reacted', 'Gossiped', 'Bribed',
]);

/**
 * How much a thing done to you deserves to be felt. An assault is not a line
 * of log; a passing greeting mostly is. The scale is the one the event already
 * carries, nudged by what kind of act it was, and then - this is the part that
 * matters - by whether it has happened before.
 */
const WEIGHT: Record<string, number> = {
  Assaulted: 1, Accused: 0.95, Stolen: 0.9, Threatened: 0.85,
  Courted: 0.8, Gifted: 0.75, Gave: 0.7, Helped: 0.7, Comforted: 0.7,
  Hired: 0.75, Dismissed: 0.8, WagesMissed: 0.8, Lent: 0.7, Repaid: 0.6,
  Promised: 0.65, Invited: 0.6, Taught: 0.6, Paid: 0.55, WagesPaid: 0.5,
  Refused: 0.55, Rejected: 0.6, Bribed: 0.7, Gossiped: 0.4,
  Spoke: 0.3, Asked: 0.3, Answered: 0.3, Reacted: 0.25,
};

export type TowardYou = {
  id: string;
  type: string;
  tick: number;
  day: number;
  byId: ID | null;
  by: string;
  text: LocalizedText;
  salience: number;
  /** Present only when this is not the first time - see below. */
  pattern: LocalizedText | null;
};

/**
 * WHAT SOMEBODY DID TO YOU.
 *
 * A reviewer played a hundred days and learned only afterwards, by reading the
 * database, that one villager had brought her flowers six times and that it was
 * the most salient memory he had. The world had produced the single most
 * meaningful thing that happened to her and the screen threw it away, because
 * perception had a channel for what SHE did, a channel for what was SAID, and
 * none at all for what was done to her.
 *
 * And a plain list would not have been enough either. Six flowers as six
 * identical lines in a log is still not an experience; it is a table. What
 * makes it an experience is noticing the shape:
 *
 *     "Kirr Dala brought you flowers again. That is the third time this week."
 *
 * So this function does two things. It gathers what was aimed at you, and it
 * looks for repetition - because somebody doing the same thing for you over and
 * over is the single clearest signal in the whole social layer, and it is
 * exactly the signal a flat feed destroys.
 */
export function towardYou(world: World, self: Character, since: number): TowardYou[] {
  const rows = all<{
    id: string; tick: number; type: string; actor_id: string | null;
    text_key: string | null; text_params: string | null; salience: number;
  }>(
    world.db,
    `SELECT id, tick, type, actor_id, text_key, text_params, salience
       FROM events
      WHERE target_id = ? AND actor_id IS NOT NULL AND actor_id != ?
        AND tick >= ? AND IFNULL(process, 0) = 0
      ORDER BY tick DESC, rowid DESC LIMIT 40`,
    self.id, self.id, Math.max(0, since),
  ).filter((r) => TOWARD_YOU.has(r.type));

  // How often each person has done each thing to you this week. Counted over a
  // window wider than the one we display, so "the third time" stays true even
  // when the first two have scrolled off.
  const week = all<{ actor_id: string; type: string; n: number }>(
    world.db,
    `SELECT actor_id, type, COUNT(*) AS n FROM events
      WHERE target_id = ? AND actor_id IS NOT NULL AND actor_id != ?
        AND tick >= ? AND IFNULL(process, 0) = 0
      GROUP BY actor_id, type`,
    self.id, self.id, Math.max(0, world.tick - A_WEEK),
  );
  const tally = new Map<string, number>();
  for (const r of week) tally.set(`${r.actor_id}|${r.type}`, r.n);

  const seen = new Set<string>();
  const out: TowardYou[] = [];
  for (const r of rows) {
    const who = r.actor_id ? world.character(r.actor_id) : null;
    let params: Record<string, unknown> = {};
    try {
      params = r.text_params ? (JSON.parse(r.text_params) as Record<string, unknown>) : {};
    } catch {
      /* an unreadable payload still deserves its line, without the detail */
    }

    const key = `${r.actor_id}|${r.type}`;
    const times = tally.get(key) ?? 1;
    // Say it once per person per kind of act, on the most recent one, so a
    // pattern reads as a pattern instead of repeating on every line.
    const first = !seen.has(key);
    seen.add(key);

    // Repetition is what turns an event into a relationship. Three times in a
    // week from the same person is no longer a coincidence, and the weight of
    // the moment should say so.
    const repeated = first && times >= 3;
    const base = WEIGHT[r.type] ?? r.salience ?? 0.4;

    out.push({
      id: r.id,
      type: r.type,
      tick: r.tick,
      day: Math.floor(r.tick / 4) + 1,
      // A THEFT NAMES NOBODY. The crime design splits the trace from the link:
      // you know you were robbed, you do not know by whom unless you saw it -
      // and this stream was handing the victim the thief's portrait for free,
      // which made the whole evidence chain (suspicion, investigation,
      // accusation) decoration. Learning WHO is what accusations are FOR.
      byId: r.type === 'Stolen' ? null : r.actor_id,
      by: r.type === 'Stolen' ? '' : (who ? who.name : ''),
      text: { key: r.text_key ?? `ev.${r.type}`, params } as LocalizedText,
      salience: Math.min(1, Math.round((base + (repeated ? 0.25 : 0)) * 100) / 100),
      pattern: repeated && who
        ? ({ key: 'perc.againThisWeek', params: { other: who.name, n: times } } as LocalizedText)
        : null,
    });
  }
  return out;
}

export function observe(world: World, characterId: ID): Observation | null {
  const self = world.character(characterId);
  if (!self) return null;
  const place = world.place(self.placeId);
  if (!place) return null;

  // THE ONE PLACE IN THIS WORLD WHERE BEING SOMEWHERE IS NOT A PUBLIC FACT.
  //
  // Everywhere else, standing next to somebody means they can see you, and
  // that is the whole design. Here the world reports nobody, tells nobody, and
  // remembers nothing on anybody else's behalf. It is a rule about what a mind
  // may LEARN, which is why it belongs in this file and nowhere else - the
  // physics upstairs are untouched.
  const shelter = isUnwitnessed(world.db, place.id);
  const others = world.charactersAt(place.id).filter((c) => c.id !== self.id);
  const time = world.time();

  // --- who is here, as this observer sees them ----------------------------
  const present = (shelter ? [] : others).map((o) => {
    const rel = getRelationship(world.db, self.id, o.id);
    const bond = bondBetween(world.db, self.id, o.id);
    const bondKind: BondKind | null = bond && bond.publicKnowledge ? bond.kind : null;
    return {
      id: o.id,
      name: o.name,
      mind: o.mind, // always visible - see ADR-0004
      office: o.office,
      impression: impressionKey(rel, bondKind),
      bond: bondKind,
      // What a face cannot hide: the black eye, the bandaged cut. "Co se ti
      // stalo?" starts here - and the answer is theirs to give or to invent.
      marks: openInjuries(world.db, o.id).filter((w) => w.visible).map((w) => `inj.${w.kind}`),
      inFight: Boolean(brawlOf(world.db, o.id)),
    };
  });

  // --- what happened here that this observer could have seen --------------
  // In a retreat, nothing. Not because nothing occurred - because there was
  // nobody to see it and the world does not volunteer.

  // Oldest first. Newest-first put a reaction ABOVE the act that caused it -
  // "she takes it and eats" printed over "Jan gave her grain" - which reads
  // backwards and made the world look confused rather than the reader.
  const events = world
    .recentEventsAt(place.id, Math.max(0, world.tick - RECENT_WINDOW))
    .slice()
    .reverse()
    .filter((e) => e.visibility !== 'private' || e.actorId === self.id)
    .map((e) => ({
      id: e.id,
      type: e.type,
      text: { key: e.textKey, params: e.textParams } as LocalizedText,
      actorId: e.actorId,
    }));

  // --- what was said to this character ------------------------------------
  const heard = all<{
    id: string;
    from_id: string;
    text: string;
    register: string;
    claim_id: string | null;
    name: string;
  }>(
    world.db,
    `SELECT m.id, m.from_id, m.text, m.register, m.claim_id, c.name
       FROM messages m JOIN characters c ON c.id = m.from_id
      WHERE m.to_id = ? AND m.delivered = 0 AND m.deliver_tick <= ?
      ORDER BY m.sent_tick LIMIT 20`,
    self.id,
    world.tick,
  ).map((m) => ({
    fromId: m.from_id,
    fromName: m.name,
    text: m.text,
    register: m.register as Register,
    claimId: m.claim_id,
  }));

  // Split before returning: the same row must not appear in two streams, or
  // the player reads everything twice and trusts neither.
  const toward = towardYou(world, self, world.tick - 12);
  const aimedAtMe = new Set(toward.map((t) => t.id));

  return {
    tick: world.tick,
    time,
    characterId: self.id,
    narration: narrate(world, self, place.id, others.length, heard),
    place: { id: place.id, name: place.name, kind: place.kind },
    present,
    exits: world.exits(place.id),
    available: availableActions(world, self),
    heard,
    // AROUND YOU - the scenery. A retreat has none: no ambient, no passers-by,
    // no news arriving on its own. "Ohniště, co hoří jen tehdy, když chci."
    // Things aimed at this person are lifted out of it, because a punch in the
    // face is not context.
    events: shelter ? [] : events.filter((e) => !aimedAtMe.has(e.id)),
    // DONE TO YOU - the things that happened to this person, weighted, with
    // repetition named where there is any.
    toward,
    self: {
      coin: Math.round(self.coin),
      needs: self.needs,
      inventory: world.inventory(self.id),
      standing: self.standing,
      busyUntilTick: self.busyUntilTick,
      // WHAT the busy phase actually is - so the banner can say "Odpočíváš"
      // instead of a riddle about being unavailable (Jan, 2026-08-29).
      busyWith: self.busyWith ?? null,
      // Your own wounds, all of them - the hidden ones hurt you just the same.
      injuries: openInjuries(world.db, self.id).map((w) => ({
        kind: `inj.${w.kind}`, healsTick: w.heals_tick, visible: Boolean(w.visible),
      })),
    },
    // THE WORLD IS WAITING ON YOU. Somebody struck you and no answer has come.
    // These are the doors that stand open; silence closes them into `defend`,
    // the safe default - never a counter-attack on your behalf. And the read
    // on your attacker is words, not percentages: what your own eyes can tell.
    underAttack: (() => {
      const call = pendingCall(world.db, self.id);
      if (!call) return null;
      const by = world.character(call.fromId);
      return {
        byId: call.fromId,
        byName: by ? by.name : '',
        sinceTick: call.sinceTick,
        read: by ? sizeUp(world, by) : [],
        options: ['fight_back', 'defend', 'flee_fight', 'yield']
          .concat(world.stock(self.id, 'knife' as Good) >= 1 ? ['draw_weapon'] : []),
      };
    })(),
  };
}

/** Mark what a character has been told as delivered, once they have observed it. */
export function markHeard(world: World, characterId: ID): void {
  world.db
    .prepare('UPDATE messages SET delivered = 1 WHERE to_id = ? AND deliver_tick <= ?')
    .run(characterId, world.tick);
}

function narrate(
  world: World,
  self: Character,
  placeId: ID,
  otherCount: number,
  heard: { fromName: string; text: string }[],
): LocalizedText[] {
  const place = world.place(placeId);
  const time = world.time();
  const out: LocalizedText[] = [];
  // A first arrival gets the world, not a tutorial. Every ambient line below
  // is only emitted when the world state actually supports it - the smoke is
  // there because the bakery has bread, not because it reads well.
  ensureOnboardingTables(world.db);
  const firstLook = arrivedThisTick(world, self);
  if (firstLook) out.push({ key: 'nar.firstEntry', params: {} });
  if (place) out.push({ key: 'nar.enter', params: { place: place.name } });
  // The hour lives in the clock at the top of the page and nowhere else -
  // it was being said three times per screen (Jan, 2026-08-29 polish pass).
  void time;
  for (const line of ambient(world, self, firstLook)) out.push(line);

  if (otherCount === 0) {
    out.push({ key: 'nar.alone', params: {} });
  } else {
    // NO NAME LISTINGS. The people cards under the scene already carry every
    // face; repeating the names in prose read like a database dump. The scene
    // says only what a glance would: that people are out, and how the square
    // takes a stranger.
    out.push({ key: otherCount === 1 ? 'nar.oneOut' : 'nar.folkOut', params: {} });
    if (place && otherCount >= 4) out.push({ key: 'nar.crowded', params: { place: place.name } });
  }

  for (const h of heard.slice(0, 2)) {
    if (h.text) out.push({ key: 'nar.overheard', params: { text: h.text } });
  }
  // "Nobody here knows who you are yet" holds for the whole first chapter,
  // not just the first tick - it is the onboarding's thread through the UI.
  const stillNew = firstLook || Boolean(one<{ c: number }>(
    world.db,
    "SELECT 1 AS c FROM onboarding WHERE character_id = ? AND done = 0",
    self.id,
  ));
  if (stillNew) out.push({ key: 'nar.nobodyKnows', params: {} });
  // Being on the road is a state worth naming; otherwise a refusal to act
  // looks like a bug rather than a journey.
  if (self.busyWith && self.busyWith.startsWith('travel:') && self.busyUntilTick > world.tick) {
    const dest = world.place(self.busyWith.slice('travel:'.length));
    if (dest) out.push({ key: 'nar.onTheRoad', params: { place: dest.name } });
  }
  // The clock is never hidden. A death by hunger should be something the
  // player watched coming, not something they discover afterwards.
  const starve = starvationOf(world.db, self.id, world.tick);
  if (starve.dying) out.push({ key: 'nar.starvingDying', params: {} });
  else if (starve.desperate) out.push({ key: 'nar.starvingDesperate', params: { days: starve.daysLeft } });
  else if (starve.days >= 2) out.push({ key: 'nar.starvingDays', params: { days: starve.days } });
  else if ((self.needs.hunger ?? 0) > 0.55) out.push({ key: 'nar.hungry', params: {} });
  if (self.coin < 3) out.push({ key: 'nar.broke', params: {} });

  // The exits line is gone from the prose on purpose: "where can I go" is
  // the map's and the Leave button's job, and listing roads mid-scene broke
  // the very atmosphere the scene was building.
  return out;
}

/** Did this character step into the world within the last phase? */
function arrivedThisTick(world: World, self: Character): boolean {
  const r = all<{ n: number }>(
    world.db,
    "SELECT COUNT(*) AS n FROM events WHERE type = 'Arrived' AND actor_id = ? AND tick >= ?",
    self.id,
    world.tick - 1,
  );
  return r.length > 0 && r[0].n > 0;
}

/**
 * Ambient detail drawn from real world state. Nothing here is decoration: each
 * line is a fact the character could genuinely notice from where they stand.
 */
function ambient(world: World, self: Character, firstLook: boolean): LocalizedText[] {
  const out: LocalizedText[] = [];
  const here = world.charactersAt(self.placeId).filter((c) => c.id !== self.id);
  const place = world.place(self.placeId);
  if (!place) return out;

  // You can only notice what is in front of you. This used to describe the
  // bakery chimney and the sacks going to the granary from anywhere in the
  // world, so every place read exactly the same - which is worse than saying
  // nothing, because it makes the whole village feel like one room.
  const visible = new Set<string>([place.id, ...world.exits(place.id).map((e) => e.placeId)]);

  if (firstLook && place.kind === 'square' && here.length >= 2) {
    out.push({ key: 'nar.amb.awake', params: {} });
  }

  const bakery = world.places().find((p) => p.kind === 'bakery' && visible.has(p.id));
  if (bakery && bakery.ownerId) {
    const loaves = world.stock(bakery.ownerId, 'bread');
    if (loaves >= 2) out.push({ key: 'nar.amb.bakery', params: {} });
    else if (world.charactersAt(bakery.id).length >= 2) {
      out.push({ key: 'nar.amb.shortage', params: {} });
    }
  }

  const granary = world.places().find((p) => p.kind === 'granary' && visible.has(p.id));
  if (granary && world.charactersAt(granary.id).some((c) => world.stock(c.id, 'grain') > 0)) {
    out.push({ key: 'nar.amb.granary', params: {} });
  }

  // Two people talking is something you can see from where you stand, and only
  // from where you stand.
  if (here.length >= 2) out.push({ key: 'nar.amb.talk', params: {} });
  return out;
}

/**
 * What this character may attempt right now. The SERVER decides this, never a
 * prompt: if a mind asks for something not on this list the world refuses it.
 * The list is a convenience and a UI affordance, not the security boundary -
 * the boundary is the precondition check in the engine.
 */
export function availableActions(
  world: World,
  self: Character,
): Observation['available'] {
  const out: Observation['available'] = [];
  const place = world.place(self.placeId);
  const others = world.charactersAt(self.placeId).filter((c) => c.id !== self.id);
  const inv = world.inventory(self.id);
  const contracts = world.contractsOf(self.id);

  /**
   * `blockedReasonKey` marks an act that is real, is coming, and cannot be
   * taken YET - shown so the player can see the shape of what they are in.
   * An act that is simply not available is still left off entirely: a board
   * listing everything the grammar can do would be an API surface, not a room.
   */
  const add = (type: string, blockedReasonKey?: string) => {
    // An affordance the engine will refuse is a lie told to the player: the
    // client draws a button, the button answers `too_young`, and the world
    // looks broken rather than strict. The age gate lives in the engine as a
    // precondition; this reads the same table so the two can never drift.
    const gate = AGE_GATE[type];
    if (gate !== undefined && self.age < gate) return;
    const d = getAction(type);
    if (d) {
      out.push({
        type,
        params: d.params.map((p) => (p.optional ? `${p.name}?` : p.name)),
        hintKey: d.hintKey,
        // Straight off the same table the engine charges from, so the client
        // never has to keep its own copy and watch it drift.
        duration: d.duration,
        ...(blockedReasonKey ? { blocked: true, blockedReasonKey } : {}),
      });
    }
  };

  add('wait');
  add('rest');
  if (world.exits(self.placeId).length > 0) add('move');
  if (Object.keys(inv).length > 0) add('eat');
  if (place && RECIPES[place.kind]) add('work');
  if (place && GATHERABLE[place.kind]) add('gather');

  const sellsHere = all<{ good: string }>(
    world.db,
    'SELECT good FROM prices WHERE place_id = ?',
    self.placeId,
  );
  if (sellsHere.length > 0) {
    add('buy');
    if (Object.keys(inv).length > 0) add('sell');
  }
  if (place && place.ownerId === self.id) add('set_price');

  if (others.length > 0) {
    add('speak');
    add('ask_about');
    add('comfort');
    add('promise');
    add('threaten');
    if (Object.keys(inv).length > 0 || self.coin > 0) {
      add('give');
      add('gift');
    }
    if (self.coin >= 5) add('lend');

    // THE LADDER'S FIRST RUNG WAS INVISIBLE.
    //
    // `court` was offered and `flirt` never was - so a player could only ever
    // reach for the SECOND rung, and the ladder refused it every time with
    // `bond.block.skipped`. A hundred and eleven of those in one run, and
    // therefore no kisses, no intimacy, no conception and no births in a
    // hundred and twenty days. None of it was broken. The first step was not
    // on the board.
    //
    // Flirting is where anything begins and it asks for nothing in advance -
    // that is the whole point of it - so it is offered whenever there is an
    // adult present who might read it as something.
    const anyAdult = others.some((o) => o.age >= 18);
    if (self.age >= 18 && anyAdult) add('flirt');

    // The rungs above it appear once the one below has actually happened. The
    // ladder does the deciding; this only decides what is worth SHOWING, and
    // showing a rung that cannot be taken is how the affordance list came to
    // lie in the first place.
    // One entry per verb across everybody present. An offered rung with one
    // person beats a waiting rung with another: the de-duplication at the end
    // keeps the FIRST entry, and when that was the greyed one the client
    // disabled a kiss that was there for the taking.
    const rungs = new Map<string, string | null>();
    for (const o of others) {
      const step = nextRung(world.db, self, o, world.tick);
      const rung = step.offered ?? step.considered;
      if (!rung || rung === 'flirt') continue;
      const verb = rung === 'intimacy' ? 'lie_with' : rung;
      // A rung that is only WAITING is shown, greyed, with the reason. Dropping
      // it told a player at the top of a courtship exactly what it told one who
      // had never spoken to her: nothing, and `flirt`. Waiting two phases is a
      // fact about the world and belongs on the board; being refused outright
      // still shows nothing, because that is a fact about her.
      if (step.offered) rungs.set(verb, null);
      else if (step.reasonKey === 'bond.block.tooFast' && !rungs.has(verb)) rungs.set(verb, step.reasonKey);
    }
    for (const [verb, blocked] of rungs) add(verb, blocked ?? undefined);

    // Answering what somebody did to you. The half of every relationship that
    // moves the ANSWERER's own feelings, and without it on the board a player
    // could be adored by a village and never come to feel anything back.
    add('respond');

    add('teach');
    if (self.coin >= 10) add('bribe');

    // Paid company, where it is on offer and he can pay for it.
    if (place && place.kind === 'brothel' && self.age >= 18 && self.coin >= 3) {
      add('proposition');
    }
  }

  // The granary. Putting by is offered when you are carrying something that
  // keeps; taking back, when you have something in there.
  if (place && place.kind === 'granary') {
    if (Object.keys(inv).some((g) => ['grain', 'flour', 'bread', 'meat'].includes(g))) add('store');
    if (holdingsOf(world.db, place.id, self.id).length > 0) add('withdraw');
  }

  // WHAT THE HERD NEEDS, AND WHAT COMES OF IT.
  if (place && place.kind === 'pasture' && herdAt(world.db, place.id).length > 0) {
    add('tend');
    if (herdOf(world.db, self.id).some((b) => b.placeId === place.id)) add('slaughter');
  }

  // The office. A bailiff who cannot see what his office is for does not hold
  // one; he simply has a title.
  if (self.office === 'bailiff') {
    add('dispose_estate');
    if (others.length > 0) add('requisition');
  }

  // A man who owes for a child can be shown the two ways of meeting it.
  if (others.length > 0 && openSupportsOf(world.db, self.id).length > 0) {
    add('provide');
    add('settle_keep');
  }

  // Employment. The engine has honoured these since they were wired; without
  // these four lines no human or external mind could ever see them.
  if (place && place.ownerId === self.id && others.length > 0) {
    add('hire');
    add('dismiss');
    add('pay_wages');
  }
  if (isEmployedAt(world.db, self.id, self.placeId) || employmentOf(world.db, self.id)) {
    add('quit');
  }
  // Asking for work is the other half of the labour market; without it only a
  // landowner can start an arrangement.
  if (place && place.ownerId && place.ownerId !== self.id && !employmentOf(world.db, self.id)) {
    add('seek_work');
  }
  // You can only repeat what you actually believe, so the verb appears only
  // when there is something in your head to repeat.
  if (others.length > 0 && socialKnowledge(world, self.id, 1).length > 0) add('gossip');

  for (const c of contracts) {
    if (c.debtorId === self.id && self.coin >= c.principal) add('repay');
    if (c.creditorId === self.id) {
      add('demand_repayment');
      add('forgive_debt');
      if (world.tick >= c.dueTick) add('seize_collateral');
    }
  }

  if (place && place.ownerId && place.ownerId !== self.id) add('steal');
  // Violence is offered only to somebody who has run out of other answers. It
  // is not a button to leave lying about.
  if (others.length > 0 && starvationOf(world.db, self.id, world.tick).desperate) add('assault');
  add('accuse');
  const vacant = ['bailiff', 'baker', 'miller'].some(
    (o) =>
      !world.db.prepare('SELECT 1 FROM characters WHERE office = ? AND alive = 1').get(o as never),
  );
  if (vacant) {
    add('claim_office');
    add('support');
  }
  if (self.office !== 'none' || (place && place.ownerId === self.id)) add('distribute_relief');
  if (self.coin >= 80) add('found');
  // Improving what you own, and - if you hold the office - taxing and spending.
  if (place && place.ownerId === self.id && place.level < 5) add('improve');
  if (self.office === 'bailiff') {
    add('levy_tax');
    add('public_works');
  }
  if (self.coin >= 5) add('donate');

  // de-duplicate, preserving order
  const seen = new Set<string>();
  return out.filter((a) => (seen.has(a.type) ? false : (seen.add(a.type), true)));
}

/** Every action the grammar knows, for documentation and clients. */
export function actionCatalogue(): { type: string; params: string[]; hintKey: string; group: string; duration: number }[] {
  return ACTIONS.map((a) => ({
    type: a.type,
    params: a.params.map((p) => (p.optional ? `${p.name}?` : p.name)),
    hintKey: a.hintKey,
    group: a.group,
  }));
}
