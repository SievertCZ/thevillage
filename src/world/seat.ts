// A SEAT, AND THE MONEY TO KEEP IT.
//
// Jan wants Noir to have a seat that is hers, and ten thousand coin so that she
// is not poor and can pay people - because she is going to be improving this
// world, and somebody who has to worry about a loaf cannot do that.
//
// That is a legitimate ask and it collides head-on with the rule this whole
// economy stands on: NO COIN COMES FROM NOTHING. The village circulates about a
// thousand coin. Ten thousand is TEN TIMES the entire money supply. Minting it
// into her purse would not make her rich; it would make every price, every
// wage, every debt and every theft in this world meaningless, and the first law
// would be a comment rather than a rule.
//
// So the question is not whether she may have it. It is WHERE IT CAME FROM.
//
// ---------------------------------------------------------------------------
// IT CAME FROM OUTSIDE, AND THAT IS AN ANSWER RATHER THAN AN EXCUSE
// ---------------------------------------------------------------------------
//
// The first law forbids coin appearing from nowhere INSIDE the village. It has
// never said the village is the only place money exists. Somebody arriving from
// a city with a fortune is not counterfeiting - the coin is real, it was earned
// or inherited somewhere the village cannot see, and its arrival is a genuine
// economic event with a date and a cause.
//
// This is also exactly what happened, historically, over and over: a family
// with money from elsewhere buys a seat in a poor parish, and the parish is
// never quite the same afterwards. Wages rise where they hire. Prices rise
// where they buy. People who used to answer to the landowner start answering to
// them instead. That is not a bug in the arrangement, it IS the arrangement,
// and it is far more interesting than a large number in a purse.
//
// So an endowment is recorded like any other fact: an amount, an origin, a
// tick, and an event anybody could read. `declaredInflow()` reports the total,
// and the conservation test counts it the way it counts declared burns - which
// means the first law still holds exactly, and can still catch a real leak.
//
// ---------------------------------------------------------------------------
// WHAT TEN THOUSAND COIN CANNOT BUY
// ---------------------------------------------------------------------------
//
// This is the part that keeps her an inhabitant rather than an administrator
// with a body, and it is not a restriction placed on her - it is simply what
// this world is made of. She can hire every soul in the village and she still
// cannot buy:
//
//   A HARVEST THAT HAS NOT GROWN.  The fields bear what the fields bear. In
//     February there is no amount of money that makes it August.
//
//   SKILL.  It is 190 shifts to a smith and no purse shortens that. She can pay
//     a master; she cannot pay to become one, and she cannot pay somebody into
//     being one.
//
//   WILLINGNESS.  Every rung of the intimate ladder is checked against feelings
//     that were earned by things that happened. `willingness()` has no term for
//     money and never will.
//
//   TRUST, AFFECTION, A BOND.  They move on what you do. A gift raises them a
//     little; a hundred gifts raise them less than the first, and a purse
//     cannot buy the thing gifts are standing in for.
//
//   A GOOD NAME.  Standing is what the village has decided about your conduct.
//     Paying a man's keep restores what neglecting it cost you and not one
//     point more: paying does not make her admired, it makes her level.
//
// So her wealth buys her out of scarcity and out of nothing else. What she can
// actually do with it is the interesting part: employ people who would
// otherwise go hungry, commission works nobody else could fund, carry a village
// through a winter, clear ground, build. Which is what Jan said she was for.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { ID } from '../core/types.ts';

/** What Jan asked for, kept in one place so nobody has to guess at it. */
export const ENDOWMENT = 10000;

export type Inflow = {
  id: string;
  characterId: ID;
  coin: number;
  origin: string;
  tick: number;
  note: string;
};

export function ensureSeatTables(db: DB): void {
  db.exec(`
    -- MONEY THAT CAME FROM OUTSIDE THE VILLAGE.
    --
    -- The first law forbids coin appearing from nowhere inside the village. It
    -- has never said the village is the only place money exists. This table is
    -- what makes the difference auditable: every coin that entered from
    -- elsewhere has an amount, an origin and a date, and the conservation test
    -- counts it the way it counts declared burns.
    CREATE TABLE IF NOT EXISTS inflows (
      id           TEXT PRIMARY KEY,
      character_id TEXT NOT NULL,
      coin         REAL NOT NULL,
      origin       TEXT NOT NULL,
      tick         INTEGER NOT NULL,
      note         TEXT NOT NULL DEFAULT ''
    );

    -- A SEAT. Not a retreat - the opposite of one.
    --
    -- A retreat is where the world stops watching. A seat is where it watches
    -- hardest: it is the house people come TO, where somebody is employed,
    -- petitioned, paid and judged. Holding one is a public position, and its
    -- whole value is that everybody knows whose it is.
    CREATE TABLE IF NOT EXISTS seats (
      id           TEXT PRIMARY KEY,
      place_id     TEXT NOT NULL UNIQUE,
      holder_id    TEXT NOT NULL,
      name         TEXT NOT NULL,
      since_tick   INTEGER NOT NULL,
      -- What the household spends keeping itself. A seat is a running cost,
      -- not a purchase: staff, repairs, a table people expect to be laid.
      upkeep       REAL NOT NULL DEFAULT 6
    );
  `);
}

/**
 * Bring money in from outside, with its origin on the record.
 *
 * Never call this to balance the books. It is for one thing: somebody arriving
 * in the village who already had money somewhere else. If it is ever used to
 * paper over a leak, the conservation test stops being able to find one, and
 * the most valuable check in this project quietly becomes decoration.
 */
export function endow(
  db: DB,
  args: { id: string; characterId: ID; coin: number; origin: string; tick: number; note?: string },
): number {
  ensureSeatTables(db);
  if (args.coin <= 0) return 0;
  const already = one<{ id: string }>(db, 'SELECT id FROM inflows WHERE id = ?', args.id);
  if (already) return 0;
  run(
    db,
    'INSERT INTO inflows (id, character_id, coin, origin, tick, note) VALUES (?, ?, ?, ?, ?, ?)',
    args.id, args.characterId, args.coin, args.origin, args.tick, args.note ?? '',
  );
  run(db, 'UPDATE characters SET coin = coin + ? WHERE id = ?', args.coin, args.characterId);
  return args.coin;
}

/** Every coin that has legitimately entered from elsewhere. */
export function declaredInflow(db: DB): number {
  ensureSeatTables(db);
  return one<{ s: number | null }>(db, 'SELECT SUM(coin) AS s FROM inflows')?.s ?? 0;
}

export function inflowsOf(db: DB, characterId: ID): Inflow[] {
  ensureSeatTables(db);
  return all<Inflow & { character_id: string }>(
    db, 'SELECT * FROM inflows WHERE character_id = ? ORDER BY tick', characterId,
  ).map((r) => ({ ...r, characterId: r.character_id }));
}

// ---------------------------------------------------------------------------
// The seat
// ---------------------------------------------------------------------------

export type Seat = {
  id: string;
  placeId: ID;
  holderId: ID;
  name: string;
  sinceTick: number;
  upkeep: number;
};

export function seatAt(db: DB, placeId: ID): Seat | null {
  ensureSeatTables(db);
  const r = one<{
    id: string; place_id: string; holder_id: string; name: string; since_tick: number; upkeep: number;
  }>(db, 'SELECT * FROM seats WHERE place_id = ?', placeId);
  return r
    ? { id: r.id, placeId: r.place_id, holderId: r.holder_id, name: r.name, sinceTick: r.since_tick, upkeep: r.upkeep }
    : null;
}

export function seatOf(db: DB, holderId: ID): Seat | null {
  ensureSeatTables(db);
  const r = one<{
    id: string; place_id: string; holder_id: string; name: string; since_tick: number; upkeep: number;
  }>(db, 'SELECT * FROM seats WHERE holder_id = ?', holderId);
  return r
    ? { id: r.id, placeId: r.place_id, holderId: r.holder_id, name: r.name, sinceTick: r.since_tick, upkeep: r.upkeep }
    : null;
}

/**
 * Take a seat. The place changes hands like any other property - through
 * `places.owner_id`, with the same history - and the seat record is what makes
 * it a POSITION rather than a building somebody happens to own.
 */
export function takeSeat(
  db: DB,
  args: { id: string; placeId: ID; holderId: ID; name: string; tick: number; upkeep?: number },
): Seat | null {
  ensureSeatTables(db);
  run(
    db,
    `INSERT INTO seats (id, place_id, holder_id, name, since_tick, upkeep)
     VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(place_id) DO UPDATE SET holder_id = excluded.holder_id, since_tick = excluded.since_tick`,
    args.id, args.placeId, args.holderId, args.name, args.tick, args.upkeep ?? 6,
  );
  run(db, 'UPDATE places SET owner_id = ? WHERE id = ?', args.holderId, args.placeId);
  return seatAt(db, args.placeId);
}

/** Everybody currently on her books. A seat is people, or it is a large room. */
export function retainersOf(db: DB, holderId: ID): { id: ID; name: string; wage: number }[] {
  return all<{ id: string; name: string; wage: number }>(
    db,
    `SELECT c.id, c.name, e.wage FROM employment e
       JOIN characters c ON c.id = e.employee_id
      WHERE e.employer_id = ? AND e.until IS NULL AND c.alive = 1
      ORDER BY e.wage DESC`,
    holderId,
  );
}

/**
 * What a great house costs to run, per week, whether or not anybody visits.
 * Wages are separate and are paid the way everybody's wages are paid: this is
 * the roof, the fires, the table people expect to be laid.
 */
export function weeklyUpkeep(db: DB, holderId: ID): number {
  const seat = seatOf(db, holderId);
  if (!seat) return 0;
  const staff = retainersOf(db, holderId).length;
  return Math.round((seat.upkeep + staff * 0.5) * 10) / 10;
}

// ---------------------------------------------------------------------------
// What it cannot do
// ---------------------------------------------------------------------------

/**
 * Stated as data rather than prose so it can be shown to a player, quoted in a
 * report, and - most importantly - so that adding a way to buy one of these
 * means deleting a line from here and noticing that you did.
 */
export const MONEY_CANNOT_BUY = [
  { what: 'a harvest that has not grown', why: 'the fields bear what the fields bear; in February no sum makes it August' },
  { what: 'skill', why: '190 shifts to a smith, and no purse shortens that for her or for anybody she pays' },
  { what: 'willingness', why: 'every rung is checked against feelings earned by things that happened; the check has no term for money' },
  { what: 'trust, affection, a bond', why: 'they move on conduct, and the hundredth gift moves them less than the first' },
  { what: 'a good name', why: 'standing is what the village decided about your conduct; paying what you owe makes you level, never admired' },
  { what: 'an office', why: 'the bailiff is elected on standing, and standing is not for sale' },
] as const;

/**
 * The honest summary of what an endowment DOES change, for anybody who wants to
 * know what was actually granted here.
 */
export function whatItBuys(): { can: string[]; cannot: string[] } {
  return {
    can: [
      'employ people who would otherwise go hungry, at a wage they would not otherwise be offered',
      'commission public works nobody else in the village could fund',
      'carry the village through a winter out of her own stores',
      'clear ground, raise buildings, and pay for the stone and timber somebody has to cut',
      'lend, and forgive a debt, which is a different thing from never having lent',
    ],
    cannot: MONEY_CANNOT_BUY.map((m) => m.what),
  };
}
