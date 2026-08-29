// THE YEAR TURNS, AND THAT IS WHY A GRANARY EXISTS.
//
// Land used to regrow at a flat rate, every phase, for ever. It made scarcity a
// dial rather than a season: there was never a reason to store anything,
// because tomorrow's field was exactly as generous as today's. The granary sat
// in the middle of the village doing nothing, and hoarding grain was the
// behaviour of a miser rather than the behaviour of somebody who has seen a
// winter.
//
// So the year has two halves. For half of it the fields bear; for the other
// half they bear nothing at all, and the village eats what it put by. Every
// interesting thing follows from that one fact:
//
//   - the granary becomes the most important building in the village
//   - hoarding stops being greed and becomes foresight, which is not the same
//     thing and the difference is worth arguing about in February
//   - a landowner with full stores in winter has real power over a labourer
//     with none, and both of them know it
//   - lending, charity, theft and the parish's poor relief all acquire a season
//   - and a bad harvest is a story that arrives four months late
//
// A field yields about a hundred sacks a hectare over a growing season. That
// number is not decoration - check it against the mouths before touching it:
//
//     34 people x 22 days a year   =  748 sacks eaten a year
//     7 hectares x 100             =  700       <- one hectare short, on purpose
//     34 people x 11 winter days   =  374       <- what must be in store
//
// Seven hectares is short deliberately. Nobody starves in a good year and
// nobody survives a bad one, so clearing the eighth hectare is SOMEBODY'S
// PROBLEM rather than a button - it costs stone, timber, a fortnight of labour
// and wages, and the man who pays gets the harvest, which lands the pressure to
// expand and the money to do it on the same person.
//
// ---------------------------------------------------------------------------
// WHAT A HECTARE IS
// ---------------------------------------------------------------------------
//
// Two separate numbers, and keeping them separate is the point:
//
//   HECTARES   how much ground. Bought with stone, timber and paid backs.
//   LEVEL      how good the ground is. Ditched, marled, watered.
//
// A better hectare yields more and DRINKS MORE. Level two wants four buckets a
// hectare over the season and gives a quarter more; level three wants ten and
// gives a half more. If the water is not carried, the ground yields as if it
// had never been improved - so the investment is not a purchase, it is an
// obligation that comes back every spring, and it competes for the same well
// the bakery needs. Everything presses on something.
//
// The quarter is not arbitrary. The content canon holds a level to +/-25%, and
// a level here buys THROUGHPUT - more sacks off the same ground - never a
// higher price for the sack.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import { PHASES } from '../core/types.ts';
import type { Good, ID } from '../core/types.ts';
import { clamp, clamp01 } from '../core/util.ts';
import { DAYS_PER_YEAR } from '../core/types.ts';

/** Phases in one turn of the year. */
export const PHASES_PER_YEAR = DAYS_PER_YEAR * PHASES.length;

/** What one hectare of ordinary ground gives over a whole growing season. */
export const YIELD_PER_HECTARE = 100;

export type Season = 'growing' | 'winter';

/**
 * Which half of the year it is. Deliberately two seasons rather than four:
 * the distinction that changes behaviour is "the fields bear" against "the
 * fields do not", and every extra subdivision is flavour until something in
 * the world actually reads it.
 */
export function seasonAt(tick: number): Season {
  const into = ((tick % PHASES_PER_YEAR) + PHASES_PER_YEAR) % PHASES_PER_YEAR;
  return into < PHASES_PER_YEAR / 2 ? 'growing' : 'winter';
}

/** How far through the current season we are, 0 to 1. */
export function seasonProgress(tick: number): number {
  const into = ((tick % PHASES_PER_YEAR) + PHASES_PER_YEAR) % PHASES_PER_YEAR;
  const half = PHASES_PER_YEAR / 2;
  return (into % half) / half;
}

/** Which year of the world this is, counting from the first. */
export function yearOf(tick: number): number {
  return Math.floor(tick / PHASES_PER_YEAR) + 1;
}

/** Phases until the fields bear again. What a hungry person counts in winter. */
export function phasesUntilGrowing(tick: number): number {
  if (seasonAt(tick) === 'growing') return 0;
  const into = ((tick % PHASES_PER_YEAR) + PHASES_PER_YEAR) % PHASES_PER_YEAR;
  return PHASES_PER_YEAR - into;
}

/**
 * How hard the winter is pressing. Zero while the fields bear; in winter it
 * climbs, because the first frost and the hungry gap are not the same thing.
 * In November there is grain in the barn and everybody is calm. In February
 * there is a heap on the floor, a count of days, and somebody watching the
 * granary door.
 */
export function winterSeverity(tick: number): number {
  if (seasonAt(tick) !== 'winter') return 0;
  return clamp01(0.15 + seasonProgress(tick) * 0.85);
}

// ---------------------------------------------------------------------------
// The price of a sack, by the time of year
// ---------------------------------------------------------------------------
//
// A stored sack in February is worth more than the same sack in August. That
// sentence is the whole reason to store anything, and until it was true in
// arithmetic the granary could never be more than a shed.
//
// It is expressed as a multiplier on the REFERENCE, not on the price. The
// constitution's band (0.7x to 2x, and 4x only in genuine village-wide
// scarcity) is untouched and still measured against the constitutional
// reference, so seasonality moves the target price without ever widening what
// the constitution allows. February grain is dearer than August grain by about
// half again, and both are inside the band - which is exactly the shape a
// staple's price should have.
//
// The range is held to +/-25%, matching the content canon's rule for what a
// level may do to a price. A season is allowed to be felt; it is not allowed to
// be an inflation.

export const PRICE_FLOOR_FACTOR = 0.7;
export const PRICE_CEILING_FACTOR = 2.0;
export const PRICE_CRISIS_FACTOR = 4.0;

/** Goods whose worth depends on the time of year: the things that are put by. */
export const SEASONAL_GOODS: readonly Good[] = ['grain', 'flour', 'bread'] as const;

/**
 * What the time of year does to what a sack is worth.
 *
 *   sowing            1.00   the barn is empty and the field is full of promise
 *   after harvest     0.80   everybody has grain and nobody wants to buy any
 *   first frost       0.90   the barns are full and the counting has not started
 *   the hungry gap    1.25   there is a heap on the floor and eleven days to go
 *
 * Nothing else in the world moves: iron does not have a season, and neither
 * does an evening's company.
 */
export function seasonalPriceFactor(tick: number, good: string): number {
  if (!(SEASONAL_GOODS as readonly string[]).includes(good)) return 1;
  const p = seasonProgress(tick);
  if (seasonAt(tick) === 'growing') return round2(1.0 - 0.2 * p);
  return round2(0.9 + 0.35 * p);
}

/**
 * The price the drift should be aiming at, given the season - and never outside
 * what the constitution allows. The clamp is belt and braces: the factor is
 * inside the band by construction, and if anybody ever widens it, this refuses
 * to let a season become a famine.
 */
export function seasonalPriceTarget(tick: number, good: string, reference: number, scarce = false): number {
  const target = reference * seasonalPriceFactor(tick, good);
  const ceiling = reference * (scarce ? PRICE_CRISIS_FACTOR : PRICE_CEILING_FACTOR);
  return round2(clamp(target, reference * PRICE_FLOOR_FACTOR, ceiling));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// How good the ground is
// ---------------------------------------------------------------------------

/** The best a field can be got to. Three is a very good field for a village. */
export const MAX_FIELD_LEVEL = 3;

export type FieldLevel = {
  level: number;
  /** Sacks a hectare over a growing season. */
  yield: number;
  /** Buckets a hectare the season needs, or the ground yields as if it were poorer. */
  waterPerHectare: number;
};

/**
 * Each rung is a quarter more off the same ground, and drinks more than a
 * quarter more - which is what stops it from being free. Level three wants ten
 * buckets a hectare, and a seven-hectare village at level three is seventy
 * buckets a season out of a well that gives three to a shift. That is
 * twenty-four shifts of carrying water, in competition with the bakery, which
 * needs the same well for the same bread.
 */
export const FIELD_LEVELS: readonly FieldLevel[] = [
  { level: 1, yield: YIELD_PER_HECTARE, waterPerHectare: 0 },
  { level: 2, yield: Math.round(YIELD_PER_HECTARE * 1.25), waterPerHectare: 4 },
  { level: 3, yield: Math.round(YIELD_PER_HECTARE * 1.5), waterPerHectare: 10 },
];

export function fieldLevelSpec(level: number): FieldLevel {
  const i = clamp(Math.round(level), 1, MAX_FIELD_LEVEL) - 1;
  return FIELD_LEVELS[i];
}

/** Buckets this field wants for a whole season at this level. */
export function waterNeededFor(level: number, hectares: number): number {
  return Math.ceil(fieldLevelSpec(level).waterPerHectare * Math.max(0, hectares));
}

/**
 * WHAT THE GROUND WILL ACTUALLY DO THIS YEAR.
 *
 * A field is only as good as the water that was carried to it. If the ditches
 * were dug and nobody filled them, the ground bears as if it had never been
 * improved: the improvement is not lost - it is there next spring - but this
 * year's crop is a level-one crop, and the man who paid for the ditching has to
 * look at it all summer.
 *
 * That is the design and it is deliberate. A level is a standing obligation,
 * not a purchase, so improving land creates work for somebody every single
 * year rather than making work unnecessary.
 */
export function effectiveFieldLevel(level: number, hectares: number, waterLaid: number): number {
  let best = 1;
  for (const spec of FIELD_LEVELS) {
    if (spec.level > level) break;
    if (spec.waterPerHectare * Math.max(0, hectares) <= waterLaid) best = spec.level;
  }
  return best;
}

/** What this field will bear if it is sown now. */
export function cropFor(hectares: number, level: number, waterLaid: number): number {
  const eff = effectiveFieldLevel(level, hectares, waterLaid);
  return Math.round(Math.max(0, hectares) * fieldLevelSpec(eff).yield);
}

/**
 * HOW MANY CAN REAP AT ONCE.
 *
 * A seasonal harvest is not the same labour problem as a perpetual one, and
 * this is the number that was wrong the moment the year acquired two halves.
 *
 * When a field bore a little every day for ever, three hands on it was a
 * sensible cap: the work was spread over twenty-two days and nobody was ever in
 * a hurry. Now the whole year's crop has to come off the ground inside ELEVEN
 * days or it stands there and is lost at the frost, and three hands on four
 * hectares cannot do it. Measured: with the seed's `work_slots: 3` the two
 * fields refused a hundred and forty shifts for want of room, and a third of
 * the crop was still standing when the frost took it.
 *
 * So room is a property of the ACREAGE, which is what it always was in life:
 * you can put as many reapers in a field as the field has rows. Two a hectare
 * gives fourteen places on the seeded seven, which is enough to bring the
 * harvest in with hands to spare - and it means the eighth hectare buys two
 * more places as well as a hundred more sacks, so clearing ground makes work
 * as well as food.
 */
export function harvestHands(hectares: number): number {
  return Math.max(1, Math.round(Math.max(0, hectares) * 2));
}

/**
 * HOW BADLY THIS CROP NEEDS BRINGING IN, from nought to one.
 *
 * The other half of the same problem. A shift in a field used to be worth what
 * it produced and nothing else, which is right in a world with no calendar: the
 * corn would be there tomorrow. It will not be there after the frost.
 *
 * So a standing crop late in the season is worth more than the same crop in
 * May, by exactly the amount that it is about to stop existing. Zero in winter,
 * zero on ground already picked over, and approaching one when there is a great
 * deal still standing and very little time left - which is what a harvest is,
 * and why every hand in a village turns out for one.
 */
export function harvestUrgency(tick: number, yieldPool: number, yieldCap: number): number {
  if (seasonAt(tick) !== 'growing' || yieldCap <= 0 || yieldPool <= 0) return 0;
  return clamp01((yieldPool / yieldCap) * (0.2 + seasonProgress(tick) * 1.3));
}

// ---------------------------------------------------------------------------
// The land's own tables
// ---------------------------------------------------------------------------
//
// Kept here rather than in the world schema because this file is the authority
// on them, and a column nobody but one module writes to should live where that
// module can be read beside it.

const ensuredFor = new WeakSet<object>();

export function ensureLandTables(db: DB): void {
  if (ensuredFor.has(db as unknown as object)) return;
  db.exec(`
    -- HOW GOOD A FIELD IS, and what has been carried to it this year.
    CREATE TABLE IF NOT EXISTS field_quality (
      place_id       TEXT PRIMARY KEY,
      field_level    INTEGER NOT NULL DEFAULT 1,
      -- Buckets delivered since the last sowing. Reset when the field is sown,
      -- because water carried last July does not water this year's wheat.
      water_laid     REAL NOT NULL DEFAULT 0,
      -- What the ground actually managed last time it was sown, so a farmer can
      -- be told why his level-three field gave a level-one crop.
      last_effective INTEGER NOT NULL DEFAULT 1,
      last_sown_tick INTEGER NOT NULL DEFAULT -1
    );

    -- BREAKING NEW GROUND, or making old ground better.
    --
    -- Modelled on the parish's public commission and deliberately NOT the same
    -- table: a commission raises a BUILDING out of the common purse, and this
    -- is one man paying out of his own for ground that will be his. The two
    -- differ in who pays, who benefits and what happens at the end, so they are
    -- two things with the same shape rather than one thing.
    --
    -- There is no escrow. The patron pays each shift out of his own purse as it
    -- is worked, which is how a farmer actually pays a labourer - and it means
    -- a man who runs out of money halfway through has a half-cleared field and
    -- a labourer who will not come back, which is a better story than a refund.
    CREATE TABLE IF NOT EXISTS clearings (
      id           TEXT PRIMARY KEY,
      place_id     TEXT NOT NULL,
      -- Who is paying, and therefore who gets the ground.
      patron_id    TEXT NOT NULL,
      -- 'hectare' breaks new ground; 'level' improves what is already there.
      kind         TEXT NOT NULL,
      target       INTEGER NOT NULL,
      wage         REAL NOT NULL,
      shifts_need  INTEGER NOT NULL,
      shifts_done  INTEGER NOT NULL DEFAULT 0,
      -- What went into the ground before a spade was lifted. Gone either way:
      -- an abandoned clearing does not give the stone back.
      stone        REAL NOT NULL DEFAULT 0,
      wood         REAL NOT NULL DEFAULT 0,
      wages_paid   REAL NOT NULL DEFAULT 0,
      opened_tick  INTEGER NOT NULL,
      closed_tick  INTEGER,
      outcome      TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_clearing_open ON clearings(place_id, closed_tick);
    CREATE INDEX IF NOT EXISTS idx_clearing_patron ON clearings(patron_id, closed_tick);
  `);
  ensuredFor.add(db as unknown as object);
}

export type FieldQuality = {
  placeId: ID;
  level: number;
  waterLaid: number;
  lastEffective: number;
  lastSownTick: number;
};

export function fieldQuality(db: DB, placeId: ID): FieldQuality {
  ensureLandTables(db);
  const r = one<{
    place_id: string; field_level: number; water_laid: number;
    last_effective: number; last_sown_tick: number;
  }>(db, 'SELECT * FROM field_quality WHERE place_id = ?', placeId);
  if (!r) return { placeId, level: 1, waterLaid: 0, lastEffective: 1, lastSownTick: -1 };
  return {
    placeId: r.place_id,
    level: Math.max(1, r.field_level),
    waterLaid: Math.max(0, r.water_laid),
    lastEffective: Math.max(1, r.last_effective),
    lastSownTick: r.last_sown_tick,
  };
}

function writeQuality(db: DB, q: FieldQuality): void {
  ensureLandTables(db);
  run(
    db,
    `INSERT INTO field_quality (place_id, field_level, water_laid, last_effective, last_sown_tick)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(place_id) DO UPDATE SET
       field_level = excluded.field_level,
       water_laid = excluded.water_laid,
       last_effective = excluded.last_effective,
       last_sown_tick = excluded.last_sown_tick`,
    q.placeId, q.level, q.waterLaid, q.lastEffective, q.lastSownTick,
  );
}

/**
 * Carrying water to the field. Buckets come out of somebody's hands and go into
 * the ground, and they are only worth anything if they arrive BEFORE the sowing
 * - which is what makes a level-two field a thing somebody has to remember in
 * the last weeks of winter rather than a number on a building.
 */
export function layWater(
  db: DB,
  args: { placeId: ID; actorId: ID; qty: number; tick: number },
): { ok: true; laid: number; total: number; wanted: number } | { ok: false; code: string; reason: string } {
  ensureLandTables(db);
  const place = one<{ hectares: number; kind: string }>(
    db, 'SELECT hectares, kind FROM places WHERE id = ?', args.placeId,
  );
  if (!place || place.kind !== 'farm') {
    return { ok: false, code: 'not_a_field', reason: 'Water is carried to fields, not to buildings.' };
  }
  const q = fieldQuality(db, args.placeId);
  const wanted = waterNeededFor(q.level, place.hectares);
  if (wanted <= 0) {
    return { ok: false, code: 'not_thirsty', reason: 'This ground has no ditches to fill.' };
  }
  const have = one<{ qty: number }>(
    db, "SELECT qty FROM inventory WHERE owner_id = ? AND good = 'water'", args.actorId,
  );
  const laid = Math.floor(Math.min(Math.max(0, args.qty), have ? have.qty : 0, Math.max(0, wanted - q.waterLaid)));
  if (laid < 1) {
    return { ok: false, code: 'no_water', reason: 'No water to carry, or the ditches are already full.' };
  }
  run(db, "UPDATE inventory SET qty = MAX(0, qty - ?) WHERE owner_id = ? AND good = 'water'", laid, args.actorId);
  writeQuality(db, { ...q, waterLaid: q.waterLaid + laid });
  return { ok: true, laid, total: q.waterLaid + laid, wanted };
}

// ---------------------------------------------------------------------------
// Turning the year
// ---------------------------------------------------------------------------

export type SownField = {
  placeId: ID;
  name: string;
  hectares: number;
  level: number;
  effectiveLevel: number;
  waterLaid: number;
  waterWanted: number;
  crop: number;
  /** What it would have borne if the water had been carried. The lost quarter. */
  forgone: number;
};

export type YearTurn = {
  turned: 'sown' | 'shut';
  sown: number;
  lost: number;
  fields: SownField[];
};

/**
 * Turn the year over.
 *
 * At the first phase of a growing season every field is sown: its standing crop
 * is set to what its acreage AND ITS WATER will bear, and that is ALL it will
 * bear until the next spring. Work it out early and there is nothing left in
 * August. At the first phase of winter whatever is still standing is lost -
 * grain left in the field does not keep, which is the oldest reason in the
 * world to bring the harvest in.
 *
 * Woodland and stone are not seasonal: a tree can be felled in February and the
 * quarry does not sleep. Only what grows has a growing season.
 */
export function turnTheYear(db: DB, tick: number): YearTurn | null {
  ensureLandTables(db);
  const into = ((tick % PHASES_PER_YEAR) + PHASES_PER_YEAR) % PHASES_PER_YEAR;
  const half = PHASES_PER_YEAR / 2;
  if (into !== 0 && into !== half) return null;

  const fields = all<{ id: string; name: string; hectares: number; yield_pool: number }>(
    db,
    "SELECT id, name, hectares, yield_pool FROM places WHERE kind = 'farm'",
  );

  if (into === 0) {
    let sown = 0;
    const out: SownField[] = [];
    for (const f of fields) {
      const q = fieldQuality(db, f.id);
      const hectares = Math.max(0, f.hectares);
      const eff = effectiveFieldLevel(q.level, hectares, q.waterLaid);
      const crop = cropFor(hectares, q.level, q.waterLaid);
      const best = Math.round(hectares * fieldLevelSpec(q.level).yield);
      run(db, 'UPDATE places SET yield_pool = ?, yield_cap = ? WHERE id = ?', crop, crop, f.id);
      // The ditches are empty again. Water carried for last year's wheat does
      // nothing for this year's, so the obligation comes round every spring.
      writeQuality(db, {
        placeId: f.id, level: q.level, waterLaid: 0, lastEffective: eff, lastSownTick: tick,
      });
      sown += crop;
      out.push({
        placeId: f.id,
        name: f.name,
        hectares,
        level: q.level,
        effectiveLevel: eff,
        waterLaid: q.waterLaid,
        waterWanted: waterNeededFor(q.level, hectares),
        crop,
        forgone: Math.max(0, best - crop),
      });
    }
    return { turned: 'sown', sown, lost: 0, fields: out };
  }

  let lost = 0;
  const out: SownField[] = [];
  for (const f of fields) {
    const q = fieldQuality(db, f.id);
    lost += Math.max(0, f.yield_pool);
    run(db, 'UPDATE places SET yield_pool = 0 WHERE id = ?', f.id);
    out.push({
      placeId: f.id,
      name: f.name,
      hectares: Math.max(0, f.hectares),
      level: q.level,
      effectiveLevel: q.lastEffective,
      waterLaid: q.waterLaid,
      waterWanted: waterNeededFor(q.level, f.hectares),
      crop: 0,
      forgone: 0,
    });
  }
  return { turned: 'shut', sown: 0, lost, fields: out };
}

/**
 * What the whole village's ground will bear in a year as it stands, against
 * what the whole village will eat. The one number that says whether clearing
 * another hectare is a luxury or a necessity, and it should be readable by
 * anybody who owns a field.
 */
export function harvestOutlook(db: DB): {
  hectares: number; crop: number; mouths: number; eaten: number; short: number;
} {
  ensureLandTables(db);
  const fields = all<{ id: string; hectares: number }>(
    db, "SELECT id, hectares FROM places WHERE kind = 'farm'",
  );
  let hectares = 0;
  let crop = 0;
  for (const f of fields) {
    const q = fieldQuality(db, f.id);
    hectares += Math.max(0, f.hectares);
    // What it will bear if the water is carried. An outlook is a plan, and a
    // plan assumes the work gets done.
    crop += Math.round(Math.max(0, f.hectares) * fieldLevelSpec(q.level).yield);
  }
  const m = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
  const mouths = m ? m.n : 0;
  const eaten = mouths * DAYS_PER_YEAR;
  return { hectares, crop, mouths, eaten, short: eaten - crop };
}

// ---------------------------------------------------------------------------
// Breaking new ground
// ---------------------------------------------------------------------------

/**
 * What it costs to bring another hectare into cultivation. Not a coin price:
 * clearing ground is stone for the wall, timber for the fence, and a fortnight
 * of somebody's back - and that somebody has to be paid, which is where the
 * money comes from and where it goes.
 */
export function clearingCost(currentHectares: number): {
  stone: number;
  wood: number;
  shifts: number;
  wage: number;
} {
  // Each hectare is harder than the last: the good ground goes first, and what
  // is left is further out, stonier, or wetter.
  const n = Math.max(1, currentHectares + 1);
  return {
    stone: 4 + Math.round(n * 1.5),
    wood: 6 + Math.round(n * 2),
    shifts: 4 + n,
    wage: 2,
  };
}

/**
 * What it costs to make ground better rather than wider: ditching, marling, a
 * channel from the well. Dearer than clearing, because breaking a hectare is
 * cutting scrub and improving one is engineering - and it buys a quarter more
 * off ALL of it rather than a hundred sacks off one more acre, so on a big
 * field it is the better bargain and on a small one it is not.
 *
 * That crossover is the decision, and it is why both acts exist.
 */
export function fieldLevelCost(currentLevel: number, hectares: number): {
  stone: number;
  wood: number;
  shifts: number;
  wage: number;
  water: number;
} {
  const next = clamp(Math.round(currentLevel) + 1, 2, MAX_FIELD_LEVEL);
  const ha = Math.max(1, hectares);
  return {
    stone: 6 * next + Math.round(ha * 2),
    wood: 4 * next + Math.round(ha * 1.5),
    shifts: 5 + next * 3 + Math.round(ha),
    wage: 2,
    // Not a cost of the work - a bill that arrives every spring afterwards.
    water: waterNeededFor(next, ha),
  };
}

export type Clearing = {
  id: ID;
  placeId: ID;
  patronId: ID;
  kind: 'hectare' | 'level';
  target: number;
  wage: number;
  shiftsNeed: number;
  shiftsDone: number;
  stone: number;
  wood: number;
  wagesPaid: number;
  openedTick: number;
  closedTick: number | null;
  outcome: string | null;
};

function mapClearing(r: {
  id: string; place_id: string; patron_id: string; kind: string; target: number;
  wage: number; shifts_need: number; shifts_done: number; stone: number; wood: number;
  wages_paid: number; opened_tick: number; closed_tick: number | null; outcome: string | null;
}): Clearing {
  return {
    id: r.id,
    placeId: r.place_id,
    patronId: r.patron_id,
    kind: r.kind === 'level' ? 'level' : 'hectare',
    target: r.target,
    wage: r.wage,
    shiftsNeed: r.shifts_need,
    shiftsDone: r.shifts_done,
    stone: r.stone,
    wood: r.wood,
    wagesPaid: r.wages_paid,
    openedTick: r.opened_tick,
    closedTick: r.closed_tick,
    outcome: r.outcome,
  };
}

/** The work under way on this ground, if any. One at a time; ground is ground. */
export function openClearingAt(db: DB, placeId: ID): Clearing | null {
  ensureLandTables(db);
  const r = one<Parameters<typeof mapClearing>[0]>(
    db, 'SELECT * FROM clearings WHERE place_id = ? AND closed_tick IS NULL', placeId,
  );
  return r ? mapClearing(r) : null;
}

export function clearingById(db: DB, id: ID): Clearing | null {
  ensureLandTables(db);
  const r = one<Parameters<typeof mapClearing>[0]>(db, 'SELECT * FROM clearings WHERE id = ?', id);
  return r ? mapClearing(r) : null;
}

export function openClearings(db: DB): Clearing[] {
  ensureLandTables(db);
  return all<Parameters<typeof mapClearing>[0]>(
    db, 'SELECT * FROM clearings WHERE closed_tick IS NULL ORDER BY opened_tick',
  ).map(mapClearing);
}

export type CommissionResult =
  | { ok: true; clearing: Clearing; cost: { stone: number; wood: number; shifts: number; wage: number } }
  | { ok: false; code: string; reason: string };

/**
 * COMMISSIONING THE WORK.
 *
 * Who may: the man who owns the ground, and nobody else. Not because a stranger
 * could not physically dig, but because the hectare that comes out of it is
 * part of somebody's field, and improving another man's land without his leave
 * is not a favour, it is a claim. Anybody who wants the ground improved and
 * does not own it has the ordinary roads open to him - buy the field, or lend
 * the owner the money, and the loan system is already there.
 *
 * What it takes, before a spade is lifted:
 *
 *   STONE and TIMBER out of his own store, consumed at once. They go into the
 *   wall and the fence and they do not come back, whatever happens next.
 *
 *   COIN enough to cover the wages. Not escrowed - he pays shift by shift, out
 *   of his own purse, as the work is done. But he must have it on the day he
 *   commissions, because a man who commissions work he cannot pay for is not
 *   optimistic, he is about to have an argument.
 *
 * The materials being consumed up front and the wages being paid as they go is
 * the whole shape of the act: the risk is his, the labour is somebody else's,
 * and if he runs dry in the middle he has a half-dug ditch and a labourer with
 * a grievance.
 */
export function commissionClearing(
  db: DB,
  args: { placeId: ID; patronId: ID; kind?: 'hectare' | 'level'; tick: number },
): CommissionResult {
  ensureLandTables(db);
  const kind = args.kind ?? 'hectare';
  const place = one<{ id: string; kind: string; owner_id: string | null; hectares: number }>(
    db, 'SELECT id, kind, owner_id, hectares FROM places WHERE id = ?', args.placeId,
  );
  if (!place || place.kind !== 'farm') {
    return { ok: false, code: 'not_a_field', reason: 'Only ground that grows can be broken.' };
  }
  if (place.owner_id !== args.patronId) {
    return { ok: false, code: 'not_owner', reason: 'That ground is not theirs to break.' };
  }
  if (openClearingAt(db, args.placeId)) {
    return { ok: false, code: 'already_under_way', reason: 'There is work on that ground already.' };
  }

  const q = fieldQuality(db, args.placeId);
  if (kind === 'level' && q.level >= MAX_FIELD_LEVEL) {
    return { ok: false, code: 'at_best', reason: 'That ground cannot be made better than it is.' };
  }
  const cost = kind === 'level'
    ? fieldLevelCost(q.level, place.hectares)
    : clearingCost(place.hectares);

  const patron = one<{ coin: number; alive: number }>(
    db, 'SELECT coin, alive FROM characters WHERE id = ?', args.patronId,
  );
  if (!patron || patron.alive !== 1) {
    return { ok: false, code: 'no_patron', reason: 'Nobody to pay for it.' };
  }
  const stone = stockOf(db, args.patronId, 'stone');
  const wood = stockOf(db, args.patronId, 'wood');
  if (stone < cost.stone || wood < cost.wood) {
    return {
      ok: false,
      code: 'no_materials',
      reason: `That wants ${cost.stone} stone and ${cost.wood} timber; there are ${Math.floor(stone)} and ${Math.floor(wood)}.`,
    };
  }
  const bill = cost.shifts * cost.wage;
  if (patron.coin < bill) {
    return {
      ok: false,
      code: 'no_wages',
      reason: `${cost.shifts} shifts at ${cost.wage} is ${bill} coin in wages, and there are ${Math.round(patron.coin)}.`,
    };
  }

  // Into the ground. Materials do not come back from an abandoned clearing.
  addStock(db, args.patronId, 'stone', -cost.stone);
  addStock(db, args.patronId, 'wood', -cost.wood);

  const id = nextClearingId(db);
  const target = kind === 'level' ? q.level + 1 : Math.round(place.hectares) + 1;
  run(
    db,
    `INSERT INTO clearings
       (id, place_id, patron_id, kind, target, wage, shifts_need, shifts_done, stone, wood, wages_paid, opened_tick)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?)`,
    id, args.placeId, args.patronId, kind, target, cost.wage, cost.shifts, cost.stone, cost.wood, args.tick,
  );
  const clearing = clearingById(db, id);
  if (!clearing) return { ok: false, code: 'not_written', reason: 'The work was not recorded.' };
  return { ok: true, clearing, cost };
}

export type ShiftResult =
  | {
      ok: true;
      paid: number;
      done: number;
      need: number;
      finished: boolean;
      kind: 'hectare' | 'level';
      /** Set when the work finished: what the ground now is. */
      hectares?: number;
      level?: number;
    }
  | { ok: false; code: string; reason: string };

/**
 * A DAY OF BREAKING GROUND.
 *
 * Modelled on the parish's public commission, which is the working example of
 * paid multi-shift labour in this world - but the payer here is a man and not a
 * parish, so the money comes out of a purse that can be empty, and that is the
 * interesting difference.
 *
 * Anybody may put in a shift: the ground belongs to the patron, the work does
 * not, and a labourer who turns up and is paid does not need to be on anybody's
 * books. That is what makes a clearing a small labour market in itself - it is
 * the one place in the village where a stranger with a strong back can earn
 * without asking anybody's leave first.
 *
 * The patron pays at the end of the shift. If his purse is empty the shift does
 * not happen, and the work simply stops until he has money again.
 */
export function workAClearingShift(
  db: DB,
  args: { clearingId: ID; workerId: ID; tick: number },
): ShiftResult {
  ensureLandTables(db);
  const c = clearingById(db, args.clearingId);
  if (!c || c.closedTick !== null) {
    return { ok: false, code: 'no_work', reason: 'There is no work under way there.' };
  }
  const place = one<{ owner_id: string | null; hectares: number }>(
    db, 'SELECT owner_id, hectares FROM places WHERE id = ?', c.placeId,
  );
  const patron = one<{ coin: number; alive: number }>(
    db, 'SELECT coin, alive FROM characters WHERE id = ?', c.patronId,
  );

  // The ground changed hands, or the man who was paying is dead. Either way the
  // arrangement was with a person about a field, and one half of it is gone.
  if (!place || !patron || patron.alive !== 1 || place.owner_id !== c.patronId) {
    closeClearing(db, c.id, args.tick, 'abandoned');
    return { ok: false, code: 'abandoned', reason: 'Whoever was paying for that work is not paying for it now.' };
  }
  if (args.workerId === c.patronId) {
    // A man may break his own ground. He pays himself nothing, which is exactly
    // right: his labour is his contribution, and the shift still counts.
    return advanceClearing(db, c, 0, args.tick);
  }
  if (patron.coin < c.wage) {
    return {
      ok: false,
      code: 'patron_broke',
      reason: 'There is no money in that purse for a day\'s wages.',
    };
  }
  run(db, 'UPDATE characters SET coin = MAX(0, coin - ?) WHERE id = ?', c.wage, c.patronId);
  run(db, 'UPDATE characters SET coin = coin + ? WHERE id = ?', c.wage, args.workerId);
  return advanceClearing(db, c, c.wage, args.tick);
}

function advanceClearing(db: DB, c: Clearing, paid: number, tick: number): ShiftResult {
  const done = c.shiftsDone + 1;
  run(
    db,
    'UPDATE clearings SET shifts_done = ?, wages_paid = wages_paid + ? WHERE id = ?',
    done, paid, c.id,
  );
  if (done < c.shiftsNeed) {
    return { ok: true, paid, done, need: c.shiftsNeed, finished: false, kind: c.kind };
  }

  // THE GROUND BECOMES.
  //
  // A hectare does not appear in the field's crop until the next sowing. A man
  // who breaks ground in February gets his hundred sacks in the spring; a man
  // who breaks it in June has spent his money on next year, which is what
  // makes WHEN to do it a decision and not merely WHETHER.
  if (c.kind === 'level') {
    const q = fieldQuality(db, c.placeId);
    const level = clamp(Math.max(q.level + 1, c.target), 1, MAX_FIELD_LEVEL);
    writeQuality(db, { ...q, level });
    closeClearing(db, c.id, tick, 'improved');
    return { ok: true, paid, done, need: c.shiftsNeed, finished: true, kind: c.kind, level };
  }
  run(db, 'UPDATE places SET hectares = hectares + 1 WHERE id = ?', c.placeId);
  const after = one<{ hectares: number }>(db, 'SELECT hectares FROM places WHERE id = ?', c.placeId);
  // A bigger field has more rows, and more rows have room for more reapers. So
  // breaking ground buys places to work as well as sacks to eat, and the man
  // who paid for it needs both - a hundred extra sacks nobody can lift in
  // eleven days is a hundred sacks that rot where they stand.
  if (after) {
    run(db, 'UPDATE places SET work_slots = ? WHERE id = ?', harvestHands(after.hectares), c.placeId);
  }
  closeClearing(db, c.id, tick, 'cleared');
  return {
    ok: true, paid, done, need: c.shiftsNeed, finished: true, kind: c.kind,
    hectares: after ? after.hectares : 0,
  };
}

export function closeClearing(db: DB, id: ID, tick: number, outcome: string): void {
  ensureLandTables(db);
  run(db, 'UPDATE clearings SET closed_tick = ?, outcome = ? WHERE id = ?', tick, outcome, id);
}

/**
 * Work that has stalled because nobody has turned up or nobody has been paid.
 * A half-cleared field is a visible fact about a man's affairs and the village
 * should be able to see it: it says he over-reached, and everybody who walks
 * past the ditch knows it.
 */
export function stalledClearings(db: DB, tick: number, patience = 24): Clearing[] {
  return openClearings(db).filter((c) => tick - c.openedTick > patience && c.shiftsDone < c.shiftsNeed);
}

// --- small local helpers ---------------------------------------------------
//
// Duplicated from the engine rather than imported, because importing `World`
// here would put a cycle between the two files that most of the world depends
// on, and one method call is not worth it.

function stockOf(db: DB, ownerId: ID, good: Good): number {
  const r = one<{ qty: number }>(
    db, 'SELECT qty FROM inventory WHERE owner_id = ? AND good = ?', ownerId, good,
  );
  return r ? r.qty : 0;
}

function addStock(db: DB, ownerId: ID, good: Good, delta: number): void {
  run(
    db,
    `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, MAX(0, ?))
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = MAX(0, qty + ?)`,
    ownerId, good, delta, delta,
  );
}

function nextClearingId(db: DB): ID {
  const r = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM clearings');
  let n = (r ? r.n : 0) + 1;
  let id = `clr_${n.toString(36).padStart(5, '0')}`;
  let guard = 0;
  while (one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM clearings WHERE id = ?', id)?.n && guard++ < 1000) {
    id = `clr_${(++n).toString(36).padStart(5, '0')}`;
  }
  return id;
}
