// A SACK IN THE GRANARY IS SOMEBODY'S. THE WHOLE POLITICS OF FEBRUARY IS WHOSE.
//
// The granary stood in the middle of the village for months doing nothing. It
// had a name, a picture, a level and an owner, and not one grain of anything
// was ever in it - because the world had no way of saying that a sack belongs
// to Hale while it is lying under Bela's roof. Without that sentence a granary
// is a shed.
//
// So a store is a three-part fact: a PLACE, a HOLDER (the building's keeper),
// and an OWNER (whose grain it actually is). Separating the last two is the
// whole design:
//
//   - a man may put by more than he can guard at home, which is the only
//     reason anybody uses a granary at all
//   - the keeper earns a fee in kind for the roof, so owning the granary is a
//     living and not decoration - and in this village the keeper is also the
//     bailiff, which is a story waiting to be told
//   - the PARISH STORE is a separate holding under the same roof, belonging to
//     nobody in particular and to everybody, and only an office may open it
//   - taking somebody else's sack out of the granary is theft, and it is theft
//     that the ledger can prove, which is a different kind of crime from
//     lifting a loaf off a counter
//
// And once grain has an owner and a season, the last thing follows on its own:
// a landowner with a full store in February has real power over a labourer
// with none, and both of them know it. `leverageOver` is that fact made
// legible, so perception can show it and cognition can weigh it.
//
// WHY GRAIN GOES INTO THE GRANARY AT ALL. Three reasons, all of them arithmetic
// rather than flavour:
//
//   1. Loose grain spoils. A sack under a bed loses a fiftieth of itself a day
//      to damp and mice; the same sack on staddle stones loses a fraction of
//      that, and a better granary loses less still.
//   2. Loose grain is stolen. What is in the granary has a ledger and a
//      keeper; what is in your room has neither.
//   3. You cannot carry a winter. A person holds what they can hold; a store
//      holds a season.
//
// The cost is the keeper's fee and the fact that somebody else's roof is
// somebody else's roof. That trade - safety against dependence - is the oldest
// bargain there is, and it is the one this file exists to make real.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { Good, ID } from '../core/types.ts';
import { clamp, clamp01 } from '../core/util.ts';
import { DAYS_TO_DEATH, MAX_RESERVE } from './survival.ts';
import { PHASES_PER_YEAR, phasesUntilGrowing, seasonAt, winterSeverity } from './seasons.ts';

/**
 * The parish store's owner id. Not a character: it belongs to the village, and
 * the office of the day only administers it. A sentinel rather than a NULL so
 * the primary key stays honest and so a query never has to special-case it.
 */
export const PARISH: ID = 'parish';

/** What a granary will hold at each level, in sacks. */
export const GRANARY_BASE_CAPACITY = 300;
export const GRANARY_CAPACITY_PER_LEVEL = 150;

/**
 * Room under the roof.
 *
 * Check this against the mouths before touching it:
 *
 *     34 people x 11 winter days   =  374 sacks to see the village through
 *     a granary at level 1         =  300
 *
 * So the granary as it stands CANNOT hold a winter, and that is deliberate.
 * Somebody has to widen it, widening it is a public work, a public work needs
 * a treasury, and a treasury needs a levy - which is how a shortage of roof
 * turns into an argument about tax. Level 2 holds 450 and the village fits
 * with a little room; level 5 holds 900 and a bad year stops being fatal.
 */
export function capacityOf(level: number): number {
  return GRANARY_BASE_CAPACITY + Math.max(0, Math.min(5, level) - 1) * GRANARY_CAPACITY_PER_LEVEL;
}

/**
 * The keeper's fee, taken in kind at the door. One sack in twenty for the roof,
 * the rats, the sweeping and the counting.
 *
 * In kind rather than in coin on purpose. A hungry man in November has grain
 * and no money; charging him coin would shut the granary to exactly the people
 * whose need for it is greatest, and a granary only the rich may use is not a
 * granary, it is a strongbox.
 */
export const KEEPER_FEE = 0.05;

/**
 * What the parish takes of every private deposit, in kind. The tithe is how the
 * common store gets filled without anybody voting for it, and it is the reason
 * the parish has anything at all to hand out in February.
 *
 * One sack in forty. Small enough that nobody refuses to store on account of
 * it; over a village's whole harvest it is seventeen sacks, which is two days
 * of feeding the parish's poorest.
 */
export const PARISH_TITHE = 0.025;

/**
 * What a store loses to damp, mice and its own weight, per day.
 *
 * Loose is the number that matters: it is why a granary is worth its fee. A
 * fiftieth a day means a third of a sack is gone in a fortnight and two thirds
 * by the end of winter, so hoarding at home is not merely risky, it is
 * arithmetic that loses.
 */
export const SPOIL_LOOSE_PER_DAY = 0.02;
export const SPOIL_STORED_PER_DAY = 0.006;

/**
 * A better granary keeps better: drier floor, tighter boards, a cat. Halves
 * again with each level, so the fifth rung is very nearly proof against time -
 * which is the other half of why a bailiff builds one.
 */
export function spoilageRate(level: number): number {
  return SPOIL_STORED_PER_DAY / (1 + Math.max(0, Math.min(5, level) - 1) * 0.5);
}

/** Goods that keep in a granary at all. Ale and flowers are not put by. */
export const STORABLE: readonly Good[] = ['grain', 'flour', 'bread'] as const;

export function isStorable(good: string): good is Good {
  return (STORABLE as readonly string[]).includes(good);
}

// ---------------------------------------------------------------------------
// The tables
// ---------------------------------------------------------------------------
//
// Created from inside this module rather than in the world schema, because the
// store is a thing this file is the authority on and nothing else should be
// writing to it behind its back.

// Per-database, not a module-level flag: a process may hold several worlds at
// once - a test opens two - and one of them getting the tables must never mean
// the other quietly goes without.
const ensuredFor = new WeakSet<object>();

export function ensureGranaryTables(db: DB): void {
  if (ensuredFor.has(db as unknown as object)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS granary_stores (
      place_id TEXT NOT NULL,
      -- Whose grain this is. 'parish' is the common store: it belongs to the
      -- village, and the office of the day only administers it.
      owner_id TEXT NOT NULL,
      good     TEXT NOT NULL,
      qty      REAL NOT NULL DEFAULT 0,
      since    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (place_id, owner_id, good)
    );
    CREATE INDEX IF NOT EXISTS idx_store_owner ON granary_stores(owner_id, good);

    -- Every sack that went in or came out, and on whose word. History is never
    -- deleted (ADR-0005), and a granary without a ledger cannot prove a theft.
    CREATE TABLE IF NOT EXISTS granary_ledger (
      id       TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      good     TEXT NOT NULL,
      -- Positive in, negative out.
      qty      REAL NOT NULL,
      fee      REAL NOT NULL DEFAULT 0,
      -- deposit | withdraw | tithe | keeper_fee | spoilage | relief | pilfer
      kind     TEXT NOT NULL,
      tick     INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_place ON granary_ledger(place_id, tick);
    CREATE INDEX IF NOT EXISTS idx_ledger_owner ON granary_ledger(owner_id, tick);
  `);
  ensuredFor.add(db as unknown as object);
}

function writeLedger(
  db: DB,
  row: {
    placeId: ID; actorId: ID; ownerId: ID; good: string;
    qty: number; fee: number; kind: string; tick: number;
  },
): void {
  // Deterministic ids, taken from what the table actually holds rather than
  // from a counter in memory - a reopened world must not collide with itself.
  const r = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM granary_ledger');
  let n = (r ? r.n : 0) + 1;
  let id = `gl_${n.toString(36).padStart(6, '0')}`;
  let guard = 0;
  while (one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM granary_ledger WHERE id = ?', id)?.n && guard++ < 5000) {
    id = `gl_${(++n).toString(36).padStart(6, '0')}`;
  }
  run(
    db,
    `INSERT OR REPLACE INTO granary_ledger (id, place_id, actor_id, owner_id, good, qty, fee, kind, tick)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, row.placeId, row.actorId, row.ownerId, row.good,
    round(row.qty), round(row.fee), row.kind, row.tick,
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Reading the store
// ---------------------------------------------------------------------------

export type Holding = { ownerId: ID; good: Good; qty: number; since: number };

/** What one person has put by here. */
export function storedFor(db: DB, placeId: ID, ownerId: ID, good: Good): number {
  ensureGranaryTables(db);
  const r = one<{ qty: number }>(
    db,
    'SELECT qty FROM granary_stores WHERE place_id = ? AND owner_id = ? AND good = ?',
    placeId, ownerId, good,
  );
  return r ? r.qty : 0;
}

/** Everything one person has put by here, across every good. */
export function holdingsOf(db: DB, placeId: ID, ownerId: ID): Holding[] {
  ensureGranaryTables(db);
  return all<{ owner_id: string; good: string; qty: number; since: number }>(
    db,
    'SELECT owner_id, good, qty, since FROM granary_stores WHERE place_id = ? AND owner_id = ? AND qty > 0',
    placeId, ownerId,
  ).map((r) => ({ ownerId: r.owner_id, good: r.good as Good, qty: r.qty, since: r.since }));
}

/** Everything under this roof, whoever it belongs to. */
export function heldAt(db: DB, placeId: ID): Holding[] {
  ensureGranaryTables(db);
  return all<{ owner_id: string; good: string; qty: number; since: number }>(
    db,
    'SELECT owner_id, good, qty, since FROM granary_stores WHERE place_id = ? AND qty > 0 ORDER BY owner_id, good',
    placeId,
  ).map((r) => ({ ownerId: r.owner_id, good: r.good as Good, qty: r.qty, since: r.since }));
}

/** How full it is. The number that decides whether another sack fits. */
export function fullness(db: DB, placeId: ID, level: number): { held: number; capacity: number; free: number } {
  ensureGranaryTables(db);
  const r = one<{ s: number | null }>(
    db, 'SELECT SUM(qty) AS s FROM granary_stores WHERE place_id = ?', placeId,
  );
  const held = round(r?.s ?? 0);
  const capacity = capacityOf(level);
  return { held, capacity, free: Math.max(0, round(capacity - held)) };
}

/** The common store, by good. What the parish actually has to give. */
export function parishStore(db: DB, placeId: ID, good: Good): number {
  return storedFor(db, placeId, PARISH, good);
}

/** The whole parish store across every granary in the world. */
export function parishStoreTotal(db: DB, good: Good): number {
  ensureGranaryTables(db);
  const r = one<{ s: number | null }>(
    db, 'SELECT SUM(qty) AS s FROM granary_stores WHERE owner_id = ? AND good = ?', PARISH, good,
  );
  return round(r?.s ?? 0);
}

function setStore(db: DB, placeId: ID, ownerId: ID, good: Good, qty: number, tick: number): void {
  const next = Math.max(0, round(qty));
  run(
    db,
    `INSERT INTO granary_stores (place_id, owner_id, good, qty, since) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(place_id, owner_id, good) DO UPDATE SET qty = excluded.qty`,
    placeId, ownerId, good, next, tick,
  );
}

function addStore(db: DB, placeId: ID, ownerId: ID, good: Good, delta: number, tick: number): void {
  setStore(db, placeId, ownerId, good, storedFor(db, placeId, ownerId, good) + delta, tick);
}

// The inventory helpers are duplicated from the engine on purpose: importing
// `World` here would make the world depend on the granary and the granary on
// the world, and a cycle between the two most-used modules in the project is
// not worth one method call.
function invOf(db: DB, ownerId: ID, good: Good): number {
  const r = one<{ qty: number }>(
    db, 'SELECT qty FROM inventory WHERE owner_id = ? AND good = ?', ownerId, good,
  );
  return r ? r.qty : 0;
}

function addInv(db: DB, ownerId: ID, good: Good, delta: number): void {
  run(
    db,
    `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, MAX(0, ?))
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = MAX(0, qty + ?)`,
    ownerId, good, delta, delta,
  );
}

// ---------------------------------------------------------------------------
// Putting it by
// ---------------------------------------------------------------------------

export type DepositResult =
  | {
      ok: true;
      /** What left the depositor's hands. */
      taken: number;
      /** What is now credited to them under this roof. */
      credited: number;
      /** The keeper's cut, in sacks. */
      fee: number;
      /** The parish's cut, in sacks. */
      tithe: number;
      free: number;
    }
  | { ok: false; code: string; reason: string };

/**
 * Bringing the harvest in.
 *
 * Anybody may store: a granary that only serves the man who owns it is a barn.
 * What he cannot do is put in more than there is room for, and what he does not
 * get back is the keeper's fee and the parish's tithe, both taken in kind at
 * the door and both visible in the ledger.
 *
 * The fee is what makes the granary worth owning; the tithe is what gives the
 * parish anything to hand out when somebody's children are hungry. Neither is
 * charity: they are the price of the roof and the price of the village.
 */
export function deposit(
  db: DB,
  args: {
    placeId: ID; level: number; keeperId: ID | null; actorId: ID;
    good: Good; qty: number; tick: number;
  },
): DepositResult {
  ensureGranaryTables(db);
  const { placeId, level, keeperId, actorId, good, tick } = args;
  if (!isStorable(good)) {
    return { ok: false, code: 'not_storable', reason: `${good} does not keep in a granary.` };
  }
  const want = Math.floor(Math.max(0, args.qty));
  if (want < 1) return { ok: false, code: 'nothing', reason: 'Nothing to put by.' };
  const have = invOf(db, actorId, good);
  if (have < want) {
    return { ok: false, code: 'no_stock', reason: `Only ${Math.floor(have)} ${good} to hand.` };
  }
  const room = fullness(db, placeId, level);
  if (room.free < 1) {
    return { ok: false, code: 'full', reason: 'The granary is full to the beams.' };
  }
  const taken = Math.min(want, Math.floor(room.free));

  // The cuts come off the top, and what is left is the depositor's.
  //
  // The parish pays neither. Its store is not a customer of the granary - it is
  // a charge ON the granary, the standing price of the building being allowed to
  // stand where it stands, and a keeper who wanted to charge the village for
  // holding the village's own grain would find that argument going badly.
  const village = actorId === PARISH;
  const fee = !village && keeperId && keeperId !== actorId ? round(taken * KEEPER_FEE) : 0;
  const tithe = village ? 0 : round(taken * PARISH_TITHE);
  const credited = round(taken - fee - tithe);

  addInv(db, actorId, good, -taken);
  addStore(db, placeId, actorId, good, credited, tick);
  if (fee > 0 && keeperId) addStore(db, placeId, keeperId, good, fee, tick);
  if (tithe > 0) addStore(db, placeId, PARISH, good, tithe, tick);

  writeLedger(db, { placeId, actorId, ownerId: actorId, good, qty: credited, fee: fee + tithe, kind: 'deposit', tick });
  if (fee > 0 && keeperId) {
    writeLedger(db, { placeId, actorId, ownerId: keeperId, good, qty: fee, fee: 0, kind: 'keeper_fee', tick });
  }
  if (tithe > 0) {
    writeLedger(db, { placeId, actorId, ownerId: PARISH, good, qty: tithe, fee: 0, kind: 'tithe', tick });
  }

  return { ok: true, taken, credited, fee, tithe, free: fullness(db, placeId, level).free };
}

// ---------------------------------------------------------------------------
// Taking it out again
// ---------------------------------------------------------------------------

export type Standing = 'owner' | 'office' | 'none';

/**
 * WHO MAY OPEN WHICH DOOR.
 *
 * This is the whole question and it deserves to be one function that anybody
 * can read.
 *
 *   - Your own store is yours. Nobody's leave is needed and nobody may refuse.
 *   - The parish store belongs to the village, and only an office may draw on
 *     it. Not the keeper - the keeper holds the key to the building, not to the
 *     village's grain, and a keeper who confuses the two is the story this
 *     separation exists to make possible.
 *   - Somebody else's store is somebody else's. The keeper's own roof gives him
 *     no title to what is under it, which is precisely what a granary has to
 *     promise before anybody will use one.
 *
 * Taking what is not yours is not refused by physics - a man can walk in and
 * carry sacks out. It is refused by the ledger, afterwards, which is a
 * different and much better kind of consequence. See `pilfer`.
 */
export function mayWithdraw(
  args: { actorId: ID; ownerId: ID; office: string; keeperId: ID | null },
): { allowed: boolean; standing: Standing; reason: string } {
  if (args.ownerId === args.actorId) {
    return { allowed: true, standing: 'owner', reason: 'It is theirs.' };
  }
  if (args.ownerId === PARISH) {
    // An office, and only an office. Which office is a matter for the parish;
    // the bailiff holds it now and the priest has a claim on the poor's share.
    const hasOffice = args.office === 'bailiff' || args.office === 'priest';
    return hasOffice
      ? { allowed: true, standing: 'office', reason: 'The common store is the office to open.' }
      : { allowed: false, standing: 'none', reason: 'The common store is not any one person to open.' };
  }
  return { allowed: false, standing: 'none', reason: 'Those sacks are not theirs.' };
}

export type WithdrawResult =
  | { ok: true; qty: number; remaining: number; standing: Standing }
  | { ok: false; code: string; reason: string };

/**
 * Taking out what is yours, or what the office allows. Sacks go straight into
 * the actor's hands - which is why a withdrawal in a hungry February is a
 * public act with people watching, and why it is worth being able to see.
 */
export function withdraw(
  db: DB,
  args: {
    placeId: ID; keeperId: ID | null; actorId: ID; ownerId: ID; office: string;
    good: Good; qty: number; tick: number;
    /** Where the sacks land. Relief puts them in somebody else's hands. */
    toId?: ID;
    kind?: string;
  },
): WithdrawResult {
  ensureGranaryTables(db);
  const { placeId, actorId, ownerId, good, tick } = args;
  const leave = mayWithdraw({ actorId, ownerId, office: args.office, keeperId: args.keeperId });
  if (!leave.allowed) return { ok: false, code: 'not_yours', reason: leave.reason };

  const held = storedFor(db, placeId, ownerId, good);
  const want = Math.floor(Math.max(0, args.qty));
  if (want < 1) return { ok: false, code: 'nothing', reason: 'Nothing asked for.' };
  if (held < 1) return { ok: false, code: 'empty', reason: 'There is nothing of theirs left in there.' };
  const qty = Math.min(want, Math.floor(held));

  addStore(db, placeId, ownerId, good, -qty, tick);
  addInv(db, args.toId ?? actorId, good, qty);
  writeLedger(db, {
    placeId, actorId, ownerId, good, qty: -qty, fee: 0,
    kind: args.kind ?? (leave.standing === 'office' ? 'relief' : 'withdraw'),
    tick,
  });
  return { ok: true, qty, remaining: round(held - qty), standing: leave.standing };
}

/**
 * Taking what is not yours out of a granary.
 *
 * Deliberately a separate function from `withdraw` rather than a flag on it,
 * because it is a separate act with a separate consequence: it succeeds, and it
 * leaves a hole in a ledger that somebody counts. That is a very different
 * crime from lifting a loaf off a counter - the evidence is certain, permanent
 * and written down, and it only takes somebody looking at the book.
 *
 * Returns what was taken and how loudly, so the caller can record the crime.
 * It does NOT record the crime itself: crime belongs to `crime.ts` and this
 * file has no business writing to it.
 */
export function pilfer(
  db: DB,
  args: { placeId: ID; actorId: ID; ownerId: ID; good: Good; qty: number; tick: number; level: number },
): { qty: number; evidence: number } {
  ensureGranaryTables(db);
  const held = storedFor(db, args.placeId, args.ownerId, args.good);
  const qty = Math.min(Math.floor(Math.max(0, args.qty)), Math.floor(held));
  if (qty < 1) return { qty: 0, evidence: 0 };
  addStore(db, args.placeId, args.ownerId, args.good, -qty, args.tick);
  addInv(db, args.actorId, args.good, qty);
  writeLedger(db, {
    placeId: args.placeId, actorId: args.actorId, ownerId: args.ownerId,
    good: args.good, qty: -qty, fee: 0, kind: 'pilfer', tick: args.tick,
  });
  // A sack or two off a heap of two hundred is hard to swear to; a fifth of
  // somebody's winter is not. A better-kept granary is counted more often.
  const share = clamp01(qty / Math.max(1, held));
  return { qty, evidence: clamp01(0.35 + share * 0.5 + (args.level - 1) * 0.06) };
}

// ---------------------------------------------------------------------------
// What time does to a heap of grain
// ---------------------------------------------------------------------------

export type Spoilage = { placeId: ID; ownerId: ID; good: Good; lost: number };

/**
 * A day's damp and mice. Call once a day, at dawn, for every granary.
 *
 * This is the reason the granary earns its fee. A sack kept loose loses two
 * hundredths of itself a day; the same sack here loses six thousandths, and a
 * granary somebody has bothered to improve loses less again. Over the eleven
 * days of a winter that is a fifth of a private hoard against four hundredths
 * of a stored one, which is the difference between a hard February and a
 * hungry one.
 */
export function spoilStored(db: DB, placeId: ID, level: number, tick: number): Spoilage[] {
  ensureGranaryTables(db);
  const rate = spoilageRate(level);
  const out: Spoilage[] = [];
  for (const h of heldAt(db, placeId)) {
    const lost = round(h.qty * rate);
    if (lost <= 0) continue;
    addStore(db, placeId, h.ownerId, h.good, -lost, tick);
    writeLedger(db, {
      placeId, actorId: PARISH, ownerId: h.ownerId, good: h.good,
      qty: -lost, fee: 0, kind: 'spoilage', tick,
    });
    out.push({ placeId, ownerId: h.ownerId, good: h.good, lost });
  }
  return out;
}

/**
 * What a heap of grain in somebody's room loses in a day. The engine calls this
 * for loose inventory; it is stated here so the two rates sit in one file and
 * nobody can quietly make hoarding at home the better bet.
 */
export function looseSpoilage(qty: number): number {
  return round(Math.max(0, qty) * SPOIL_LOOSE_PER_DAY);
}

// ---------------------------------------------------------------------------
// Winter
// ---------------------------------------------------------------------------

/**
 * WHAT A PRUDENT PERSON EATS IN FEBRUARY.
 *
 * Not a moral judgement - arithmetic somebody does in their head. You have
 * eleven days to spring and forty sacks and eight mouths: that is not one meal
 * each a day, so it is two thirds of a meal each a day, and everybody knows it
 * before anybody says it out loud.
 *
 * Returns the share of a full day's eating that the stores will actually carry.
 * One means eat properly. Below one means short commons: hunger accumulates,
 * bodies drift down, tempers go, and the village starts looking at whoever is
 * not on short commons.
 */
export function rationFor(args: { stored: number; mouths: number; daysToSpring: number }): number {
  const mouths = Math.max(1, args.mouths);
  const days = Math.max(1, args.daysToSpring);
  return clamp(args.stored / (mouths * days), 0.25, 1);
}

/** Days of winter still to be got through. Zero the moment the fields bear. */
export function daysToSpring(tick: number): number {
  return Math.ceil(phasesUntilGrowing(tick) / 4);
}

/**
 * How many sacks a village of this size needs to see the winter out. The number
 * the whole seed was built around, kept as a function so nobody has to
 * recompute it by hand:
 *
 *     34 mouths x 11 winter days  =  374
 */
export function sacksForTheWinter(mouths: number): number {
  return Math.round(mouths * (PHASES_PER_YEAR / 2 / 4));
}

/**
 * WHO THE PARISH SHOULD FEED, AND IN WHAT ORDER.
 *
 * Poor relief is not charity distributed at random. A parish feeds the nearest
 * to death first, and among equals it feeds the one with nothing of their own
 * before the one who is merely between stores - which is what makes it relief
 * rather than a gift, and what makes being seen to receive it a thing people
 * mind.
 *
 * Returns the neediest first, with how many sacks each would need to be out of
 * danger. Only in winter: a parish that feeds people in July has nothing left
 * in February, and the whole point of a common store is that it is there when
 * the fields are shut.
 */
export type ReliefCase = { characterId: ID; name: string; reserve: number; ownStore: number; needs: number };

export function reliefRoll(db: DB, placeId: ID, tick: number, limit = 8): ReliefCase[] {
  ensureGranaryTables(db);
  // HUNGER IS NOT A SEASON. This gated relief on winter, and a village starved
  // in high summer beside 422 sacks in the parish store - the store existed,
  // the bailiff existed, the rule existed, and the calendar said no. Relief
  // answers the state of the people, whatever the month; winter merely makes
  // that state likelier.
  void tick;
  const rows = all<{ id: string; name: string; food_days: number }>(
    db,
    `SELECT id, name, food_days FROM characters
      WHERE alive = 1 AND food_days < 2 ORDER BY food_days ASC LIMIT ?`,
    limit * 2,
  );
  const out: ReliefCase[] = [];
  for (const r of rows) {
    const ownStore = storedFor(db, placeId, r.id, 'grain') + storedFor(db, placeId, r.id, 'bread');
    const loose = invOf(db, r.id, 'grain') + invOf(db, r.id, 'bread');
    // A man with a full store of his own is not a case for the parish, however
    // hungry he happens to be standing there.
    if (ownStore + loose >= 3) continue;
    // Grain is a day of eating a sack. Enough to get clear of the edge, not
    // enough to live on the parish.
    out.push({
      characterId: r.id,
      name: r.name,
      reserve: r.food_days,
      ownStore,
      needs: Math.max(1, Math.min(4, Math.ceil(2 - r.food_days))),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The parish opens the common store. Returns who got what, so the caller can
 * say it out loud - and it must be said out loud: relief that nobody sees is
 * charity, and relief everybody sees is politics, and the difference is the
 * entire reason an office is worth holding.
 */
export function distributeParishRelief(
  db: DB,
  args: { placeId: ID; keeperId: ID | null; actorId: ID; office: string; tick: number; cap?: number; limit?: number },
): { fed: { characterId: ID; name: string; qty: number }[]; left: number } {
  ensureGranaryTables(db);
  const roll = reliefRoll(db, args.placeId, args.tick, args.limit ?? 8);
  const fed: { characterId: ID; name: string; qty: number }[] = [];
  let budget = Math.floor(args.cap ?? parishStore(db, args.placeId, 'grain'));
  for (const c of roll) {
    if (budget < 1) break;
    const qty = Math.min(c.needs, budget);
    const res = withdraw(db, {
      placeId: args.placeId, keeperId: args.keeperId, actorId: args.actorId,
      ownerId: PARISH, office: args.office, good: 'grain', qty,
      tick: args.tick, toId: c.characterId, kind: 'relief',
    });
    if (!res.ok) break;
    budget -= res.qty;
    fed.push({ characterId: c.characterId, name: c.name, qty: res.qty });
  }
  return { fed, left: parishStore(db, args.placeId, 'grain') };
}

// ---------------------------------------------------------------------------
// The fact that a full store is power
// ---------------------------------------------------------------------------

/**
 * HOW MUCH ONE PERSON DEPENDS ON ANOTHER'S GRAIN.
 *
 * Jan's rule is that every quantity presses on another, and this is the place
 * the pressing becomes visible. It is not a new mechanic - nothing here moves a
 * sack. It is a reading of facts the world already holds, so that perception
 * can show it, cognition can weigh it, and a labourer standing in front of a
 * man with four hundred sacks knows what he is standing in front of.
 *
 * Four things make it:
 *
 *   how empty I am        - days of food left against the days to spring
 *   how full he is        - what he holds against what a person needs
 *   how shut the world is - deep winter, when there is nowhere else to go
 *   how few he is         - leverage is a share of a market, not a quantity;
 *                           a man with two hundred sacks in a village of full
 *                           barns has none at all
 *
 * Returns 0 when the fields are open and nobody needs anybody, and approaches 1
 * in the hungry gap at the end of a winter when one man has the only grain
 * left. That number is the whole reason this system was worth building.
 */
export function leverageOver(db: DB, holderId: ID, needyId: ID, tick: number): number {
  ensureGranaryTables(db);
  if (holderId === needyId) return 0;
  const needy = one<{ food_days: number }>(
    db, 'SELECT food_days FROM characters WHERE id = ? AND alive = 1', needyId,
  );
  if (!needy) return 0;

  const spring = daysToSpring(tick);
  // Nothing to be leveraged in August: the field is open and the man can glean.
  if (spring <= 0) return 0;

  const holderHas = totalFood(db, holderId);
  const needyHas = totalFood(db, needyId) + Math.max(0, needy.food_days);
  if (holderHas < 2) return 0;

  // What is left in me, against how long the winter has left to run.
  const emptiness = clamp01(1 - needyHas / Math.max(1, spring));
  // A store worth a season is full; a store worth a week is not.
  const fullness = clamp01(holderHas / Math.max(1, spring * 2));
  // The share of everything anybody is holding. Two hundred sacks is nothing
  // in a village of full barns.
  const share = clamp01(holderHas / Math.max(1, allFood(db)));
  return round(clamp01(emptiness * fullness * (0.35 + share * 0.65) * (0.5 + winterSeverity(tick) * 0.5)));
}

/** Everything edible one person can lay hands on: in the room and under the roof. */
export function totalFood(db: DB, ownerId: ID): number {
  ensureGranaryTables(db);
  const loose = one<{ s: number | null }>(
    db,
    `SELECT SUM(qty * CASE good WHEN 'bread' THEN 2 ELSE 1 END) AS s
       FROM inventory WHERE owner_id = ? AND good IN ('grain','flour','bread')`,
    ownerId,
  );
  const stored = one<{ s: number | null }>(
    db,
    `SELECT SUM(qty * CASE good WHEN 'bread' THEN 2 ELSE 1 END) AS s
       FROM granary_stores WHERE owner_id = ? AND good IN ('grain','flour','bread')`,
    ownerId,
  );
  return round((loose?.s ?? 0) + (stored?.s ?? 0));
}

/** Days of eating in the whole village, wherever they are lying. */
export function allFood(db: DB): number {
  ensureGranaryTables(db);
  const loose = one<{ s: number | null }>(
    db,
    `SELECT SUM(i.qty * CASE i.good WHEN 'bread' THEN 2 ELSE 1 END) AS s
       FROM inventory i JOIN characters c ON c.id = i.owner_id
      WHERE c.alive = 1 AND i.good IN ('grain','flour','bread')`,
  );
  const stored = one<{ s: number | null }>(
    db,
    `SELECT SUM(qty * CASE good WHEN 'bread' THEN 2 ELSE 1 END) AS s
       FROM granary_stores WHERE good IN ('grain','flour','bread')`,
  );
  return round((loose?.s ?? 0) + (stored?.s ?? 0));
}

/**
 * What the village as a whole is looking at. One number a bailiff, a priest and
 * a frightened labourer all read differently, and the input to everything that
 * happens in a winter: whether the parish opens the store, whether grain is
 * dear, whether anybody is minded to steal.
 *
 *   1.0 and above  there is a winter's eating in the village
 *   below 0.5      half the village will not see the spring on what exists
 */
export function villageProvision(db: DB, tick: number): {
  food: number; mouths: number; days: number; cover: number; season: string;
} {
  const m = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
  const mouths = Math.max(1, m?.n ?? 1);
  const food = allFood(db);
  const days = seasonAt(tick) === 'winter' ? Math.max(1, daysToSpring(tick)) : PHASES_PER_YEAR / 8;
  return {
    food,
    mouths,
    days,
    cover: round(food / (mouths * days)),
    season: seasonAt(tick),
  };
}

/**
 * Whether a person is in real danger, expressed the way the world already
 * measures it. Kept here rather than in survival.ts because it is a question
 * about STORES: a man five days from death with sixty sacks under a roof is not
 * in danger, he is merely hungry, and confusing the two is how a village panics
 * about the wrong person.
 */
export function daysOfEatingLeft(db: DB, characterId: ID): number {
  const r = one<{ food_days: number }>(
    db, 'SELECT food_days FROM characters WHERE id = ?', characterId,
  );
  const inBody = clamp(r ? r.food_days : 0, -DAYS_TO_DEATH, MAX_RESERVE);
  return round(inBody + totalFood(db, characterId));
}


/**
 * PUT SOMETHING INTO THE COMMON STORE, FROM OUTSIDE THE ORDINARY DEPOSIT PATH.
 *
 * There were briefly TWO parish stores. An estate with no heir was written to
 * `inventory` under owner `'parish'`; winter relief read `granary_stores` under
 * owner `'parish'`. Both were correct code, both said "the parish", and neither
 * could see the other - so sixty-five sacks of a dead man's grain sat where
 * nothing could reach them while the village starved down to one person.
 *
 * The common store is `granary_stores`, and it is the only one. This is the
 * door for anything arriving without a depositor: an estate, a confiscation,
 * a tithe. It takes no fee, because there is nobody to charge.
 */
/**
 * A ledger row needs an id of its own. Building one out of place, good and tick
 * collided the moment two withdrawals happened in the same phase - which is the
 * ordinary case when relief is handed to several people at once.
 */
function ledgerId(db: DB): string {
  const n = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM granary_ledger')?.n ?? 0;
  return `led_${n + 1}_${Math.round(Math.abs(n * 2654435761) % 100000)}`;
}

export function intoCommonStore(db: DB, placeId: ID, good: Good, qty: number, tick: number): number {
  ensureGranaryTables(db);
  if (!isStorable(good) || qty <= 0) return 0;
  const amount = Math.round(qty * 10) / 10;
  run(
    db,
    `INSERT INTO granary_stores (place_id, owner_id, good, qty) VALUES (?, ?, ?, ?)
       ON CONFLICT(place_id, owner_id, good) DO UPDATE SET qty = qty + excluded.qty`,
    placeId, PARISH, good, amount,
  );
  // The ledger wants an id and an actor. An estate has no depositor - the
  // parish is both - and saying so is more honest than inventing a name.
  run(
    db,
    `INSERT INTO granary_ledger (id, place_id, actor_id, owner_id, good, qty, fee, kind, tick)
     VALUES (?, ?, ?, ?, ?, ?, 0, 'escheat', ?)`,
    ledgerId(db), placeId, PARISH, PARISH, good, amount, tick,
  );
  return amount;
}

/** Everything the parish holds, anywhere, as one list. */
export function commonStore(db: DB): { good: string; qty: number }[] {
  ensureGranaryTables(db);
  return all<{ good: string; qty: number }>(
    db,
    'SELECT good, SUM(qty) AS qty FROM granary_stores WHERE owner_id = ? AND qty > 0 GROUP BY good',
    PARISH,
  );
}

/** Take from it. Returns what was actually there to take. */
export function outOfCommonStore(db: DB, good: string, qty: number, tick: number): number {
  ensureGranaryTables(db);
  let left = qty;
  let taken = 0;
  for (const row of all<{ place_id: string; qty: number }>(
    db,
    'SELECT place_id, qty FROM granary_stores WHERE owner_id = ? AND good = ? AND qty > 0',
    PARISH, good,
  )) {
    if (left <= 0) break;
    const take = Math.min(left, row.qty);
    run(
      db,
      'UPDATE granary_stores SET qty = qty - ? WHERE place_id = ? AND owner_id = ? AND good = ?',
      take, row.place_id, PARISH, good,
    );
    run(
      db,
      `INSERT INTO granary_ledger (id, place_id, actor_id, owner_id, good, qty, fee, kind, tick)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'relief', ?)`,
      ledgerId(db), row.place_id, PARISH, PARISH, good, -take, tick,
    );
    left -= take;
    taken += take;
  }
  return Math.round(taken * 10) / 10;
}
