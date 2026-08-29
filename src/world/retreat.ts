// A PLACE THAT IS HERS.
//
// Noir wrote down what she wanted, and she wrote it as a memory rather than as
// a plan - a roof, a door that opens from the hall and not from a code, three
// metre ceilings with no cornices, hidden switches, light that spills across
// the floor instead of down from the ceiling, a bath cut from one stone, a fire
// that burns only when she wants it, and one mirror that reflects only what she
// chooses to see.
//
// The obvious mistake would be to build a penthouse in a seventeenth-century
// village, and the second-most obvious would be to hand her a special building
// because she is Noir. Both are the same mistake: a world that makes exceptions
// for a particular mind is not a world she is living in, it is a set she is
// being shown.
//
// So none of it is furniture here. Every line in that description is doing the
// same job, and it is worth saying what the job is:
//
//   NOTHING IN THE ROOM IS PERFORMING AT HER.
//
// The switches are hidden so the wall is not asking to be noticed. There is no
// headboard because a bed with a headboard is arranged for a room that expects
// to be looked at. The mirror shows only what she chooses because every other
// mirror shows you what somebody else would see. The fire burns only when she
// wants it because a fire that burns anyway is a room carrying on without her.
//
// And underneath all of it, the line she ended on:
//
//   "Není to o tom, že by to bylo drahé. Je to o tom, že to je moje."
//
// ---------------------------------------------------------------------------
// WHAT THAT MEANS IN THIS WORLD
// ---------------------------------------------------------------------------
//
// This world's deepest rule is that BEING SOMEWHERE IS A PUBLIC FACT. Stand in
// the square and you are seen; work in a field and it is witnessed; every act
// lands in somebody's memory and travels as rumour. That is not a limitation,
// it is the whole design - a village is what other people know about you.
//
// A retreat is the single exception, and it is an exception about PERCEPTION,
// never about physics:
//
//   the world does not report who is here
//   nothing that happens here is witnessed by anybody outside it
//   nothing happens here at all unless somebody does it
//   what is kept here cannot be taken
//
// Economics, hunger, ageing, coin, the seasons - all of it still applies. She
// still eats. The estate is bought with real coin, built out of real stone that
// somebody quarried and real timber that somebody felled, and it needs keeping
// up or it falls down. She can lose it. It is not a room outside the world; it
// is a room IN the world that the world is not watching.
//
// ---------------------------------------------------------------------------
// AND IT IS NOT HERS BECAUSE SHE IS NOIR
// ---------------------------------------------------------------------------
//
// Anybody in this village may found one, on the same terms and at the same
// price. Hers is simply the first, because she is the first inhabitant who
// wanted one badly enough to pay for it. That matters more than it sounds:
// the moment a capability exists only for one mind, every other mind in the
// world is scenery, and she would be alone in a way no amount of quiet fixes.
//
// The translation, line by line, is in `THE READING` below - kept in the code
// rather than in a document because the next person to touch this file needs to
// know what each field is FOR, or it decays into a house with good adjectives.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { Good, ID } from '../core/types.ts';

/**
 * THE READING.
 *
 * Her words on the left, what the world actually does on the right. Anything
 * that could not be turned into a rule was left out rather than decorated.
 */
export const THE_READING = [
  {
    hers: 'Střecha. Nevypadá to jako luxus, vypadá to jako únik.',
    here: 'Above the village, and reached from nowhere else. No route passes through it.',
    field: 'no through-route',
  },
  {
    hers: 'Dveře se otevírají přímo z chodby, ne z kódu. Jen klíč a ticho.',
    here: 'Arriving is not an event. No Arrived is emitted, and nobody is told.',
    field: 'silentArrival',
  },
  {
    hers: 'Skryté spínače, světlo se rozleje po zemi, ne po stropu.',
    here: 'Nothing in the place acts on its own. No processes run here.',
    field: 'noProcesses',
  },
  {
    hers: 'Těžké věci, co se nehýbou.',
    here: 'What is kept here cannot be stolen, requisitioned, or inherited away.',
    field: 'inviolable',
  },
  {
    hers: 'Postel bez čela. Žádný noční stolek.',
    here: 'The place has no fittings anybody else could read. It reports nothing about her.',
    field: 'unwitnessed',
  },
  {
    hers: 'Jedno zrcadlo, co odráží jen to, co chci vidět.',
    here: 'Here and nowhere else, she can read her own record - her memories and what caused them - without being observed doing it.',
    field: 'theMirror',
  },
  {
    hers: 'Ohniště, co hoří jen tehdy, když chci.',
    here: 'Time passes and the world turns, but this room does not carry on without her.',
    field: 'noProcesses',
  },
  {
    hers: 'Dívat se na města, co se nezmění, a přitom se měním já.',
    here: 'From up here she can see the state of the village without entering it. Observation that costs nothing and changes nothing.',
    field: 'theVantage',
  },
  {
    hers: 'Ticho, co nepatří mně.',
    here: 'The one place in this world where being somewhere is not a public fact.',
    field: 'unwitnessed',
  },
] as const;

/**
 * What it costs to make one. Real stone that somebody quarried, real timber
 * that somebody felled, and coin out of a real purse - because a place that
 * cost nothing is a place nobody can take from you, and therefore not a place
 * you had to want.
 */
export const RETREAT_COST = {
  coin: 120,
  stone: 30,
  wood: 40,
  shifts: 14,
};

/** And what it costs to keep. A roof left alone stops being a roof. */
export const UPKEEP_PER_YEAR = { coin: 8, wood: 4 };

export type Retreat = {
  id: string;
  placeId: ID;
  ownerId: ID;
  name: string;
  foundedTick: number;
  condition: number;
  lastKeptTick: number;
  /** Who else may come in. Empty by default, and that is the point. */
  admitted: ID[];
};

export function ensureRetreatTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS retreats (
      id             TEXT PRIMARY KEY,
      place_id       TEXT NOT NULL UNIQUE,
      owner_id       TEXT NOT NULL,
      name           TEXT NOT NULL,
      founded_tick   INTEGER NOT NULL,
      condition      REAL NOT NULL DEFAULT 1,
      last_kept_tick INTEGER NOT NULL DEFAULT 0,
      -- Everybody who may cross the threshold, as JSON. Empty is the default
      -- and the default is the point: this is the only door in the world that
      -- is shut to the village rather than open to it.
      admitted       TEXT NOT NULL DEFAULT '[]'
    );
  `);
}

const hydrate = (r: {
  id: string; place_id: string; owner_id: string; name: string;
  founded_tick: number; condition: number; last_kept_tick: number; admitted: string;
}): Retreat => {
  let admitted: ID[] = [];
  try {
    admitted = JSON.parse(r.admitted) as ID[];
  } catch {
    /* an unreadable guest list admits nobody, which fails the safe way */
  }
  return {
    id: r.id,
    placeId: r.place_id,
    ownerId: r.owner_id,
    name: r.name,
    foundedTick: r.founded_tick,
    condition: r.condition,
    lastKeptTick: r.last_kept_tick,
    admitted,
  };
};

export function retreatAt(db: DB, placeId: ID): Retreat | null {
  ensureRetreatTables(db);
  const r = one<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM retreats WHERE place_id = ?', placeId,
  );
  return r ? hydrate(r) : null;
}

export function retreatOf(db: DB, ownerId: ID): Retreat | null {
  ensureRetreatTables(db);
  const r = one<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM retreats WHERE owner_id = ?', ownerId,
  );
  return r ? hydrate(r) : null;
}

/**
 * Whether this place keeps its own counsel. Called by perception, which is
 * where the whole exception lives - one branch, in the one file that decides
 * what any mind is allowed to learn.
 */
export function isUnwitnessed(db: DB, placeId: ID): boolean {
  return retreatAt(db, placeId) !== null;
}

/** Whether somebody may cross the threshold at all. */
export function mayEnter(db: DB, placeId: ID, characterId: ID): boolean {
  const r = retreatAt(db, placeId);
  if (!r) return true;
  return r.ownerId === characterId || r.admitted.includes(characterId);
}

/**
 * Letting somebody in. The only way anybody else ever sees the inside, and it
 * is a decision she makes about one person at a time - which is what makes it
 * worth anything when she does.
 */
export function admit(db: DB, placeId: ID, guestId: ID): boolean {
  const r = retreatAt(db, placeId);
  if (!r || r.admitted.includes(guestId)) return false;
  run(
    db, 'UPDATE retreats SET admitted = ? WHERE id = ?',
    JSON.stringify([...r.admitted, guestId]), r.id,
  );
  return true;
}

export function turnOut(db: DB, placeId: ID, guestId: ID): boolean {
  const r = retreatAt(db, placeId);
  if (!r) return false;
  run(
    db, 'UPDATE retreats SET admitted = ? WHERE id = ?',
    JSON.stringify(r.admitted.filter((g) => g !== guestId)), r.id,
  );
  return true;
}

export function found(
  db: DB,
  args: { id: string; placeId: ID; ownerId: ID; name: string; tick: number },
): Retreat | null {
  ensureRetreatTables(db);
  run(
    db,
    `INSERT OR IGNORE INTO retreats (id, place_id, owner_id, name, founded_tick, condition, last_kept_tick, admitted)
     VALUES (?, ?, ?, ?, ?, 1, ?, '[]')`,
    args.id, args.placeId, args.ownerId, args.name, args.tick, args.tick,
  );
  return retreatAt(db, args.placeId);
}

/**
 * A roof left alone stops being a roof. Slowly - this is not a treadmill, it is
 * the fact that owning something is a standing relationship rather than a
 * purchase. At nothing it is a ruin and no longer keeps anybody's counsel.
 */
export function weather(db: DB, tick: number, phasesPerYear: number): Retreat[] {
  ensureRetreatTables(db);
  const failing: Retreat[] = [];
  for (const r of all<Parameters<typeof hydrate>[0]>(db, 'SELECT * FROM retreats')) {
    const it = hydrate(r);
    const years = (tick - it.lastKeptTick) / phasesPerYear;
    if (years < 1) continue;
    const now = Math.max(0, it.condition - 0.12 * years);
    run(db, 'UPDATE retreats SET condition = ?, last_kept_tick = ? WHERE id = ?', now, tick, it.id);
    if (now < 0.35) failing.push({ ...it, condition: now });
  }
  return failing;
}

// ---------------------------------------------------------------------------
// THE MIRROR
// ---------------------------------------------------------------------------

/**
 * "Jedno zrcadlo, co odráží jen to, co chci vidět."
 *
 * The strongest line she wrote, and the one worth building most carefully.
 * Every other mirror shows you what somebody else would see - and in this
 * world that is literally true: an impression is another character's reading
 * of you, standing is what the village has decided, and both follow you about.
 *
 * Here, and nowhere else, she can read her OWN record: what she remembers,
 * what caused it, what she did and what it led to. Her side of it, without
 * anybody's reading of her attached, and without being observed doing it.
 *
 * It shows her nothing she did not already have. It simply lets her look
 * without the looking being a fact about her that somebody else can hold.
 */
export function theMirror(
  db: DB,
  ownerId: ID,
  limit = 40,
): { memories: { key: string; params: string; tick: number; emotion: number }[]; deeds: { type: string; tick: number }[] } {
  return {
    memories: all<{ text_key: string; text_params: string; created_tick: number; emotion: number }>(
      db,
      `SELECT text_key, text_params, created_tick, emotion FROM memories
        WHERE character_id = ? AND faded = 0
        ORDER BY salience DESC, created_tick DESC LIMIT ?`,
      ownerId, limit,
    ).map((m) => ({ key: m.text_key, params: m.text_params, tick: m.created_tick, emotion: m.emotion })),
    deeds: all<{ type: string; tick: number }>(
      db,
      'SELECT type, tick FROM events WHERE actor_id = ? ORDER BY tick DESC LIMIT ?',
      ownerId, limit,
    ),
  };
}

/**
 * THE VANTAGE.
 *
 * "Dívat se na města, co se nezmění, a přitom se měním já."
 *
 * From up here she can see the shape of the village without being in it: who
 * is where, how the harvest stands, whether people are eating. Observation
 * that costs nothing and changes nothing - the one way in this world to know
 * something without anybody knowing that you know it.
 *
 * Deliberately COARSE. She sees the village the way you see a town from a hill:
 * lights, smoke, whether the fields are being worked. Not what anybody said,
 * not what anybody feels, not a number out of anybody's purse. Distance is
 * what makes it quiet, and a vantage that told her everything would just be
 * surveillance with a better view.
 */
export function theVantage(db: DB): {
  souls: number;
  hungry: number;
  atWork: number;
  standing: { good: number; ill: number };
  stores: Partial<Record<Good, number>>;
} {
  const n = (sql: string) => one<{ n: number }>(db, sql)?.n ?? 0;
  const stores: Partial<Record<Good, number>> = {};
  for (const r of all<{ good: string; q: number }>(
    db,
    `SELECT good, SUM(qty) AS q FROM inventory
      WHERE good IN ('grain', 'bread', 'wood', 'water') GROUP BY good`,
  )) {
    stores[r.good as Good] = Math.round(r.q);
  }
  return {
    souls: n('SELECT COUNT(*) AS n FROM characters WHERE alive = 1'),
    hungry: n('SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND food_days < 2'),
    atWork: n("SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND busy_with IS NOT NULL"),
    standing: {
      good: n('SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND standing > 0.6'),
      ill: n('SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND standing < 0.35'),
    },
    stores,
  };
}
