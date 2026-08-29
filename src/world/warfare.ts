// THE WORLD ABOVE THE VILLAGE.
//
// The village is not the whole world. Above it sits a manor and above that a
// king, and neither is simulated person by person - a slow macro layer is
// enough, one that occasionally reaches down and changes somebody's life:
//
//   A royal messenger has come. The manor asks for six men. They march in four
//   days.
//
// And the world must now resolve SIX SPECIFIC PEOPLE.
//
// The rules, all Jan's:
//
//   A LEVY IS NEVER `-6 population`. The man taken is Hale Dorn, 31, who owns
//   a field, employs two, owes eight coin, and has a courtship going quietly
//   on the side. His going leaves a field with nobody minding it, workers with
//   no patron, a debt that still stands, and a woman at home.
//
//   WHO GOES IS POLITICS, NOT A DIE ROLL. The manor sets the quota; the
//   bailiff makes the list. He may send the poor, shield his kin, take a
//   bribe, or draw honestly - and every one of those is visible.
//
//   A CONSCRIPT IS NEVER DELETED. He is `away`, the war goes on off the map,
//   and news arrives - "Pell Ordo is wounded", "nothing is known of Hale".
//   That last one matters most: THE WORLD KNOWS HALE IS ALIVE. THE VILLAGE
//   DOES NOT.
//
//   COMING BACK IS MORE INTERESTING THAN GOING. He may return whole, wounded,
//   with plunder, with nothing, changed - and meanwhile his wife may run the
//   holding, his field may be worked by another, his debt sold, his sweetheart
//   gone. "This is my field." "It was. You were gone three years."

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import { PHASES } from '../core/types.ts';
import type { World } from './engine.ts';
import { endow } from './seat.ts';
import { die } from './survival.ts';

export function ensureWarTables(db: DB): void {
  db.exec(`
    -- The war, as the village feels it. Intensity drifts slowly:
    -- 0 peace · 1 distant (taxes, levies) · 2 near (refugees, shortages).
    CREATE TABLE IF NOT EXISTS outside_world (
      id            INTEGER PRIMARY KEY CHECK (id = 1),
      war_intensity INTEGER NOT NULL DEFAULT 0,
      last_levy     INTEGER NOT NULL DEFAULT -999,
      last_drift    INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO outside_world (id) VALUES (1);

    -- Everybody serving. The character row stays; the man is simply not here.
    CREATE TABLE IF NOT EXISTS conscripts (
      character_id TEXT PRIMARY KEY,
      army         TEXT NOT NULL DEFAULT 'the levy',
      since_tick   INTEGER NOT NULL,
      -- What the war has already decided, and when the village finds out.
      -- 'serving' | 'wounded' | 'lost'; returns_tick NULL means not yet known.
      state        TEXT NOT NULL DEFAULT 'serving',
      returns_tick INTEGER,
      home_place   TEXT NOT NULL
    );
  `);
}

export function isAway(db: DB, characterId: string): boolean {
  ensureWarTables(db);
  return Boolean(one(db, 'SELECT 1 FROM conscripts WHERE character_id = ?', characterId));
}

export function warIntensity(db: DB): number {
  ensureWarTables(db);
  return one<{ war_intensity: number }>(db, 'SELECT war_intensity FROM outside_world WHERE id = 1')?.war_intensity ?? 0;
}

/**
 * The slow layer. Once a game-week the outside world shifts a little: peace
 * tends to hold, war tends to burn a while and gutter out. Nothing here knows
 * about the village at all - which is the point of it being OUTSIDE.
 */
function driftOutside(world: World): void {
  const db = world.db;
  const ow = one<{ war_intensity: number; last_drift: number }>(
    db, 'SELECT war_intensity, last_drift FROM outside_world WHERE id = 1',
  );
  if (!ow || world.tick - ow.last_drift < 7 * PHASES.length) return;
  run(db, 'UPDATE outside_world SET last_drift = ? WHERE id = 1', world.tick);

  const r = world.rng.next();
  let next = ow.war_intensity;
  // Peace holds for years at a stretch: roughly one war a decade, and it
  // burns for a while once lit. The game plays at a century's scale.
  if (ow.war_intensity === 0 && r < 0.02) next = 1;
  else if (ow.war_intensity === 1 && r < 0.15) next = 0;
  else if (ow.war_intensity === 1 && r > 0.92) next = 2;
  else if (ow.war_intensity === 2 && r < 0.3) next = 1;
  if (next === ow.war_intensity) return;

  run(db, 'UPDATE outside_world SET war_intensity = ? WHERE id = 1', next);
  world.emit({
    type: 'WarNews', placeId: null, visibility: 'public',
    salience: next > ow.war_intensity ? 0.85 : 0.6, process: true,
    textKey: next > ow.war_intensity ? 'ev.warNears' : 'ev.warRecedes',
    textParams: {}, payload: { intensity: next },
  });
}

/**
 * THE LEVY.
 *
 * The manor asks for men; the bailiff drafts the list. His politics are simple
 * and visible: he never lists himself, he shields his own kin, he spares the
 * landed - and a man who quietly pays him is passed over, standing be damned.
 * Everything else falls on whoever has the least. Which is exactly how it
 * went, and everybody knew it then too.
 */
function maybeLevy(world: World): void {
  const db = world.db;
  const ow = one<{ war_intensity: number; last_levy: number }>(
    db, 'SELECT war_intensity, last_levy FROM outside_world WHERE id = 1',
  );
  if (!ow || ow.war_intensity === 0) return;
  // Between levies, years. A generation gave its men once or twice.
  if (world.tick - ow.last_levy < 60 * PHASES.length) return;
  if (!world.rng.chance(0.02 * ow.war_intensity)) return;
  run(db, 'UPDATE outside_world SET last_levy = ? WHERE id = 1', world.tick);

  const quota = 2 + world.rng.int(2 + ow.war_intensity);
  const bailiff = one<{ id: string }>(db, "SELECT id FROM characters WHERE office = 'bailiff' AND alive = 1");

  // Able-bodied men, the poor first, the bailiff's own blood never.
  const kin = bailiff
    ? new Set(all<{ a_id: string; b_id: string }>(
        db, "SELECT a_id, b_id FROM bonds WHERE (a_id = ? OR b_id = ?) AND kind IN ('parent','sibling','spouse')",
        bailiff.id, bailiff.id,
      ).flatMap((b) => [b.a_id, b.b_id]))
    : new Set<string>();

  const pool = world.livingCharacters().filter((c) =>
    c.gender === 'm' && c.age >= 18 && c.age <= 45 &&
    c.mind === 'native' &&
    c.id !== bailiff?.id && !kin.has(c.id) && !isAway(db, c.id),
  ).sort((a, b) => a.coin - b.coin);

  const taken = pool.slice(0, quota);
  if (taken.length === 0) return;

  world.emit({
    type: 'LevyCalled', placeId: null, visibility: 'public', salience: 0.95, process: true,
    textKey: 'ev.levyCalled', textParams: { quota },
  });
  for (const man of taken) {
    run(
      db,
      `INSERT OR IGNORE INTO conscripts (character_id, since_tick, home_place) VALUES (?, ?, ?)`,
      man.id, world.tick, man.placeId,
    );
    // Not deleted, not dead - simply not here. Busy with the king's business,
    // and perception hides the away entirely.
    // Off the map entirely. `place_id` points nowhere, so no scene lists him,
    // no one can act on him, and the village genuinely does not have him.
    run(db, "UPDATE characters SET busy_with = 'army', busy_until_tick = ?, place_id = 'away' WHERE id = ?",
      world.tick + 9999, man.id);
    run(db, 'UPDATE employment SET until = ? WHERE until IS NULL AND employee_id = ?', world.tick, man.id);
    world.emit({
      type: 'Conscripted', placeId: man.placeId, actorId: man.id, visibility: 'public',
      salience: 0.9, textKey: 'ev.conscripted', textParams: { actor: man.name },
    });
  }
}

/**
 * The war, off the map. Thin on purpose: a weekly roll per man for news, and
 * eventually a homecoming or a silence that never ends. What the village hears
 * is not always what is true.
 */
function theWarGoesOn(world: World): void {
  const db = world.db;
  if (world.tick % (7 * PHASES.length) !== 0) return;

  for (const c of all<{ character_id: string; state: string; since_tick: number }>(
    db, "SELECT character_id, state, since_tick FROM conscripts WHERE returns_tick IS NULL",
  )) {
    const man = world.character(c.character_id);
    if (!man) continue;
    const r = world.rng.next();

    if (r < 0.06) {
      // Killed. The world knows now; the village hears only "no news".
      run(db, "UPDATE conscripts SET state = 'lost', returns_tick = -1 WHERE character_id = ?", c.character_id);
      die(db, c.character_id, world.tick, 'war');
      world.emit({
        type: 'WarNews', placeId: null, visibility: 'public', salience: 0.6, process: true,
        textKey: 'ev.noNewsOf', textParams: { actor: man.name },
      });
    } else if (r < 0.12) {
      run(db, "UPDATE conscripts SET state = 'wounded' WHERE character_id = ?", c.character_id);
      run(db, 'UPDATE characters SET condition = MAX(0.1, condition - 0.25) WHERE id = ?', c.character_id);
      world.emit({
        type: 'WarNews', placeId: null, visibility: 'public', salience: 0.7, process: true,
        textKey: 'ev.woundedInWar', textParams: { actor: man.name },
      });
    } else if (r < 0.22 && world.tick - c.since_tick > 30 * PHASES.length) {
      // Coming home - with what, decided now, found out on arrival.
      run(db, 'UPDATE conscripts SET returns_tick = ? WHERE character_id = ?',
        world.tick + 7 * PHASES.length, c.character_id);
    }
  }

  // Homecomings.
  for (const c of all<{ character_id: string; state: string; home_place: string; since_tick: number }>(
    db, 'SELECT character_id, state, home_place, since_tick FROM conscripts WHERE returns_tick IS NOT NULL AND returns_tick <= ? AND returns_tick > 0',
    world.tick,
  )) {
    const man = world.character(c.character_id);
    run(db, 'DELETE FROM conscripts WHERE character_id = ?', c.character_id);
    if (!man || !man.alive) continue;
    run(db, "UPDATE characters SET busy_with = NULL, busy_until_tick = ?, place_id = ? WHERE id = ?",
      world.tick, c.home_place, c.character_id);
    // Plunder or nothing. A soldier's pay is famously one or the other.
    const plunder = world.rng.chance(0.4) ? 5 + world.rng.int(25) : 0;
    if (plunder > 0) {
      // Money from outside the village, with its origin on the record - the
      // same door Noir's endowment came through, so the first law still holds
      // to the coin and still catches a real leak.
      endow(db, {
        id: `inf_war_${c.character_id}_${world.tick}`,
        characterId: c.character_id,
        coin: plunder,
        origin: 'war plunder',
        tick: world.tick,
      });
    }
    world.emit({
      type: 'ReturnedFromWar', placeId: c.home_place, actorId: c.character_id, visibility: 'public',
      salience: 0.9, textKey: plunder > 0 ? 'ev.returnedWithPlunder' : 'ev.returnedFromWar',
      textParams: { actor: man.name, coin: plunder },
      payload: { away: world.tick - c.since_tick, plunder },
    });
  }
}

/** One entry point for the tick. */
export function outsideWorld(world: World): void {
  ensureWarTables(world.db);
  driftOutside(world);
  maybeLevy(world);
  theWarGoesOn(world);
}
