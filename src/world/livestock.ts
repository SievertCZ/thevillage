// A GRANARY THAT WALKS.
//
// The village needed a second source of food, and the obvious way to build one
// is a second field with a different name. This is not that. An animal is
// interesting for exactly one reason, and it is not the meat:
//
//   GRAIN ROTS IN A SACK AND WAITS TO BE STOLEN.
//   AN ANIMAL KEEPS ITSELF, EATS WHAT PEOPLE CANNOT, AND CAN BE KILLED IN
//   FEBRUARY EXACTLY WHEN IT IS NEEDED.
//
// That makes a beast a STORE rather than a crop, which is why every poor
// village in history kept some, and why the decision that matters is never
// "shall I raise cattle" but "shall I slaughter now, or feed it through the
// winter and eat in February". Both answers are defensible and the wrong one
// kills somebody.
//
// ---------------------------------------------------------------------------
// THE ARITHMETIC, CHECKED BEFORE THE NUMBERS WERE CHOSEN
// ---------------------------------------------------------------------------
//
// This is written down because the last calibration in this world was set by
// eye and made survival arithmetically impossible - 17.6 sacks a day against 34
// mouths - and everything downstream was blamed for it for a week.
//
//   a game year          22 days = 88 phases, half growing, half winter
//   the village eats     34 people x 22 days   =  748 day-meals a year
//   the fields give      7 hectares x 100      =  700, one hectare short
//
// A beast takes four months to come on - 29 phases - and it only puts on flesh
// while there is grass. The growing season is 44 phases, so 29 fits ONCE and
// never twice. That single fact is the whole balance, and it is a fact about
// the world rather than a cap somebody chose:
//
//   600 portions x 2 day-meals  =  1200 day-meals per beast
//   the village eats            =   748 a year
//   so ONE BEAST IS ABOUT A YEAR AND A HALF of eating for everybody
//
// That is a real carcass rather than a token, and it is the honest number: it
// is exactly why people kept cattle. It is survivable as a design only because
// of what the animal DRINKS - eight buckets a day, every day, for the four
// months it takes to come on, and fodder through a winter that comes out of the
// same sacks people eat.
//
// So a beast is not free food. It is a standing obligation somebody has to
// carry water for, and if they stop it dies and takes the three years with it.
//
// Eight buckets a head was tried first and killed every herd before it grew.
//
// ---------------------------------------------------------------------------
// AND THE PART THAT MAKES IT PRESS ON EVERYTHING ELSE
// ---------------------------------------------------------------------------
//
// Beasts drink. Every day, whatever the season, and nobody has ever persuaded
// a cow to fetch its own water. THREE HEAD IS TWENTY-FOUR BUCKETS A DAY -
// eight shifts at the well, every single day, for ever. That is not a chore.
// That is somebody's whole living, and it is the first standing demand for
// labour this world has ever had.
//
//   no water carried -> the beasts fail -> no meat -> hunger -> theft
//   a herd to water  -> steady paid work -> a hungry man earns -> he buys bread
//
// Which is the rule this world runs on: everything presses on something, and
// that something presses on something else.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { ID } from '../core/types.ts';
import { seasonAt } from './seasons.ts';

/** Phases from a calf to a beast worth killing. Four months of a 22-day year. */
export const MATURE_PHASES = 29;

/**
 * What one grown beast comes to. Six hundred portions - a real carcass, not a
 * token - which is 1200 day-meals, or about a year and a half of eating for the
 * whole village out of one animal.
 *
 * That is exactly why people kept cattle, and it is only survivable as a design
 * because of what it DRINKS. Eight buckets a day, every day, for four months,
 * and six of fodder a day through a winter that comes out of the same sacks
 * people eat. A beast is not free food; it is a standing obligation that
 * somebody has to carry water for, and if they stop, it dies and takes the
 * three years with it.
 */
export const PORTIONS_PER_BEAST = 600;

/**
 * Day-meals in a portion of meat. Two, the same as a loaf - a portion is a
 * portion, and meat being dearer per day than bread is what makes it the
 * luxury rather than the ration.
 */
export const MEAT_DAYS = 2;

/**
 * Water a beast drinks in a day - twice what a person's errands come to, which
 * is the point: a herd is the first STANDING demand for water in this world.
 *
 * Eight was tried and it was too much. At eight buckets a head the herd died of
 * thirst before it ever came on, so the 2001 day-meals standing in a grown
 * beast never arrived and the animal was a cost with no return. Twice is enough
 * to make somebody's daily walk to the well worth paying for, and little enough
 * that the beast lives to be worth it.
 */
export const WATER_PER_DAY = 2;

/** Winter fodder, per beast per day, once the grass is gone. */
export const FODDER_PER_DAY = 2;

/**
 * How long a beast lives on neglect before it starts to fail. Long enough that
 * one missed day is forgivable and a forgotten week is not.
 */
export const NEGLECT_GRACE_PHASES = 8;

export type Beast = {
  id: string;
  ownerId: ID;
  placeId: ID;
  bornTick: number;
  /** Phases of actual growth. Only advances on grass, fed and watered. */
  grown: number;
  condition: number;
  lastTendedTick: number;
  diedTick: number | null;
  deathCause: string | null;
};

export function ensureLivestockTable(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS livestock (
      id               TEXT PRIMARY KEY,
      owner_id         TEXT NOT NULL,
      place_id         TEXT NOT NULL,
      born_tick        INTEGER NOT NULL,
      -- Phases of GROWTH, not phases of existence. A beast standing in a
      -- winter field is alive and getting no bigger, which is the whole reason
      -- the year has two halves.
      grown            INTEGER NOT NULL DEFAULT 0,
      condition        REAL NOT NULL DEFAULT 0.6,
      last_tended_tick INTEGER NOT NULL DEFAULT 0,
      died_tick        INTEGER,
      death_cause      TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_beast_place ON livestock(place_id, died_tick);
    CREATE INDEX IF NOT EXISTS idx_beast_owner ON livestock(owner_id, died_tick);
  `);
}

const hydrate = (r: {
  id: string; owner_id: string; place_id: string; born_tick: number; grown: number;
  condition: number; last_tended_tick: number; died_tick: number | null; death_cause: string | null;
}): Beast => ({
  id: r.id,
  ownerId: r.owner_id,
  placeId: r.place_id,
  bornTick: r.born_tick,
  grown: r.grown,
  condition: r.condition,
  lastTendedTick: r.last_tended_tick,
  diedTick: r.died_tick,
  deathCause: r.death_cause,
});

export function herdAt(db: DB, placeId: ID): Beast[] {
  ensureLivestockTable(db);
  return all<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM livestock WHERE place_id = ? AND died_tick IS NULL ORDER BY grown DESC', placeId,
  ).map(hydrate);
}

export function herdOf(db: DB, ownerId: ID): Beast[] {
  ensureLivestockTable(db);
  return all<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM livestock WHERE owner_id = ? AND died_tick IS NULL', ownerId,
  ).map(hydrate);
}

export function isReady(b: Beast): boolean {
  return b.grown >= MATURE_PHASES;
}

/** What killing it now would actually yield. A neglected beast is a thin one. */
export function portionsFrom(b: Beast): number {
  const ripeness = Math.min(1, b.grown / MATURE_PHASES);
  return Math.max(0, Math.round(PORTIONS_PER_BEAST * ripeness * Math.max(0.3, b.condition)));
}

/** Day-meals standing in the field, which is the number that matters in autumn. */
export function dayMealsStanding(db: DB, ownerId: ID): number {
  return herdOf(db, ownerId).reduce((sum, b) => sum + portionsFrom(b) * MEAT_DAYS, 0);
}

export function addBeast(db: DB, id: string, ownerId: ID, placeId: ID, tick: number): void {
  ensureLivestockTable(db);
  run(
    db,
    `INSERT INTO livestock (id, owner_id, place_id, born_tick, grown, condition, last_tended_tick)
     VALUES (?, ?, ?, ?, 0, 0.6, ?)`,
    id, ownerId, placeId, tick, tick,
  );
}

/**
 * A shift spent with the herd: watered, and in winter foddered too.
 *
 * Returns what it consumed so the caller can take it out of somebody's stores -
 * this function deliberately moves no goods and no coin itself, because the
 * engine is the only place where that may happen.
 */
export function tendingCost(db: DB, placeId: ID, tick: number): { water: number; fodder: number; head: number } {
  const head = herdAt(db, placeId).length;
  const winter = seasonAt(tick) === 'winter';
  return {
    head,
    water: head * WATER_PER_DAY,
    // In summer they eat grass, which costs nobody anything and is the reason
    // a beast is worth keeping at all. In winter they eat what a person would
    // otherwise have eaten, which is the reason keeping one is a decision.
    fodder: winter ? head * FODDER_PER_DAY : 0,
  };
}

/** Record that somebody actually did it. */
export function tended(db: DB, placeId: ID, tick: number, well: boolean): void {
  run(
    db,
    `UPDATE livestock
        SET last_tended_tick = ?,
            condition = MIN(1.0, condition + ?)
      WHERE place_id = ? AND died_tick IS NULL`,
    tick, well ? 0.12 : 0.02, placeId,
  );
}

/**
 * The daily pass over every beast in the world.
 *
 * Three things happen here and nothing else: flesh goes on, but only on grass
 * and only if the animal was looked after; condition falls when it was not; and
 * a beast that has been forgotten long enough dies, which is a real loss of
 * real capital and somebody's fault.
 */
export function livestockDay(
  db: DB,
  tick: number,
): { grew: number; failed: Beast[]; starved: Beast[] } {
  ensureLivestockTable(db);
  const growing = seasonAt(tick) === 'growing';
  const beasts = all<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM livestock WHERE died_tick IS NULL',
  ).map(hydrate);

  let grew = 0;
  const failed: Beast[] = [];
  const starved: Beast[] = [];

  for (const b of beasts) {
    const neglected = tick - b.lastTendedTick;
    if (neglected > NEGLECT_GRACE_PHASES) {
      const drop = 0.06 * Math.ceil((neglected - NEGLECT_GRACE_PHASES) / 4);
      const now = Math.max(0, b.condition - drop);
      if (now <= 0.05) {
        run(
          db,
          "UPDATE livestock SET died_tick = ?, death_cause = 'neglect', condition = 0 WHERE id = ?",
          tick, b.id,
        );
        starved.push(b);
        continue;
      }
      run(db, 'UPDATE livestock SET condition = ? WHERE id = ?', now, b.id);
      failed.push({ ...b, condition: now });
      continue;
    }
    // Flesh goes on in summer, on grass, on an animal that has been watered.
    // A beast in a February field is alive and no bigger for it.
    if (growing && b.condition > 0.25 && b.grown < MATURE_PHASES) {
      run(db, 'UPDATE livestock SET grown = grown + 1 WHERE id = ?', b.id);
      grew += 1;
    }
  }
  return { grew, failed, starved };
}

/**
 * Kill it. Returns the portions; the caller moves the meat and writes the
 * event, because taking a life is the engine's business and not this file's.
 */
export function slaughter(db: DB, beastId: string, tick: number): number {
  const r = one<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM livestock WHERE id = ? AND died_tick IS NULL', beastId,
  );
  if (!r) return 0;
  const portions = portionsFrom(hydrate(r));
  run(db, "UPDATE livestock SET died_tick = ?, death_cause = 'slaughtered' WHERE id = ?", tick, beastId);
  return portions;
}

/**
 * WHETHER TO KILL IT NOW.
 *
 * Not a rule the world enforces - a reading of the situation, for whoever is
 * deciding. It is put here rather than in the decision layer because the
 * argument is about the animal, and the same argument faces a native, a player
 * and an external mind alike.
 *
 * The case for waiting: a beast still growing is worth more every week, and it
 * keeps itself on grass for nothing.
 * The case for killing: winter fodder comes out of the same sacks people eat,
 * a beast can be stolen or fail, and meat now feeds somebody who is hungry now.
 */
export function slaughterCase(
  db: DB,
  b: Beast,
  tick: number,
  ownerFoodDays: number,
): { advise: 'wait' | 'kill'; because: string } {
  if (b.condition < 0.3) return { advise: 'kill', because: 'livestock.failing' };
  if (!isReady(b)) {
    if (seasonAt(tick) === 'winter' && ownerFoodDays < 3) {
      return { advise: 'kill', because: 'livestock.hungryNow' };
    }
    return { advise: 'wait', because: 'livestock.stillGrowing' };
  }
  if (seasonAt(tick) === 'growing' && ownerFoodDays > 10) {
    return { advise: 'wait', because: 'livestock.keepForWinter' };
  }
  return { advise: 'kill', because: 'livestock.ready' };
}
