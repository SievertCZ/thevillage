// THE WORLD IS NOT A CLOSED DISH.
//
// Everything built so far tests whether the system can produce a REASONABLE
// village. The real game will not be a reasonable village: it will be players
// doing irrational things, Noir with her own aims, hoarding, sabotage - and
// random blows from outside that nobody's strategy accounted for.
//
// Jan's rule, and it governs this whole file:
//
//   A SHOCK MUST NEVER BE A NUMBER. It must damage SPECIFIC things, and by
//   doing so change what SPECIFIC people can do.
//
// Not `famine: food production -30%` but: hail strips the South Field, Hale
// loses 220 sacks of standing crop, his workers are paid less in kind, bread
// runs short, the price rises, the parish opens its store, the poor borrow,
// debts grow, and a decision the bailiff made two years ago suddenly matters.
//
// And the second rule:
//
//   NOT SCRIPTED EVENTS. Probabilistic processes bound to the state of the
//   world. Hail depends on the season and what the weather has been doing;
//   illness depends on exposure, condition, age, nutrition and crowding. The
//   dice are the world's own seeded rng, so a replay is still a replay.
//
// Partly foreseeable, on purpose: "the sky looks bad" arrives a day before
// hail MIGHT arrive. A player can act on it without knowing. That is what
// gives information, experience and preparation their value.
//
//   World is not there to keep a balance. It is there to create conditions in
//   which balance has to be found again and again.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { ID } from '../core/types.ts';
import { PHASES } from '../core/types.ts';
import type { World } from './engine.ts';
import { seasonAt, seasonProgress } from './seasons.ts';
import { herdAt } from './livestock.ts';
import { die, starvationOf } from './survival.ts';

// ---------------------------------------------------------------------------
// THE CENTURY BUDGET
// ---------------------------------------------------------------------------
//
// Jan's correction, after the first calibration hit the village with misery
// every single year: A SHOCK IS SIZED BY HOW OFTEN A CENTURY SEES IT, not by a
// daily die that happens to feel right. One real year is a hundred game years,
// so the game actually plays out on that scale - and a peasant's century saw
// a few ruinous hailstorms, sickness most winters but deadly fever rarely,
// a murrain once in a generation, and a war that took its men once or twice
// in a lifetime.
//
// So every probability below is DERIVED from a per-century count, out loud:
//
//   a game year   = 22 days · a century = 2200 days, 1100 of them growing
//   hail          ~8 storms a century  -> ~16 broodings (half come to nothing)
//   deadly fever  rare unless starving or old - hunger is what makes fevers
//                 kill, and that is the world being honest, not the dice
//   murrain       ~3 a century, and only in a crowded, unwatered herd
//   war           reaches the village once or twice a generation
//
// Change the counts, never the divisions.
const CENTURY_DAYS = 2200;
const CENTURY_GROWING_DAYS = 1100;
const HAIL_PER_CENTURY = 8;
const BROODINGS_PER_CENTURY = HAIL_PER_CENTURY * 2;

// ---------------------------------------------------------------------------
// The sky
// ---------------------------------------------------------------------------

export function ensureShockTables(db: DB): void {
  db.exec(`
    -- What the weather is building up to. 'brooding' is the foreshadow: the
    -- sky looks bad, and it MAY come to nothing - about half the time it does.
    CREATE TABLE IF NOT EXISTS sky (
      id            INTEGER PRIMARY KEY CHECK (id = 1),
      brooding      INTEGER NOT NULL DEFAULT 0,
      last_shock    INTEGER NOT NULL DEFAULT -999
    );
    INSERT OR IGNORE INTO sky (id, brooding, last_shock) VALUES (1, 0, -999);

    -- Who is ill, with what has already been decided about how it ends.
    -- Deciding the course at infection keeps the replay honest and makes a
    -- sickbed a STATE the world can see, not a coin flipped every morning.
    CREATE TABLE IF NOT EXISTS ailments (
      id          TEXT PRIMARY KEY,
      character_id TEXT NOT NULL,
      kind        TEXT NOT NULL,
      caught_tick INTEGER NOT NULL,
      ends_tick   INTEGER NOT NULL,
      -- 'recovers' or 'dies'. The village does not know which; the record does.
      course      TEXT NOT NULL,
      over        INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ail_char ON ailments(character_id, over);
  `);
}

/** Whether somebody is currently down with something. */
export function ailing(db: DB, characterId: ID): { kind: string; endsTick: number } | null {
  ensureShockTables(db);
  const r = one<{ kind: string; ends_tick: number }>(
    db, 'SELECT kind, ends_tick FROM ailments WHERE character_id = ? AND over = 0', characterId,
  );
  return r ? { kind: r.kind, endsTick: r.ends_tick } : null;
}

/**
 * HAIL.
 *
 * Only in the growing season, likeliest in high summer, never twice in quick
 * succession, and always announced a day early by a brooding sky that half the
 * time comes to nothing. When it lands, each field takes its OWN damage - one
 * man's crop survives while his neighbour's is stripped, which is how a
 * hailstorm makes one farmer suddenly rich and another suddenly a borrower.
 */
function skyAndHail(world: World): void {
  const db = world.db;
  const sky = one<{ brooding: number; last_shock: number }>(db, 'SELECT brooding, last_shock FROM sky WHERE id = 1');
  if (!sky) return;

  if (sky.brooding > 0) {
    // The sky broke, or it passed.
    run(db, 'UPDATE sky SET brooding = 0 WHERE id = 1');
    if (!world.rng.chance(0.5)) {
      world.emit({
        type: 'SkyCleared', placeId: null, visibility: 'public', salience: 0.2,
        process: true, textKey: 'ev.skyCleared', textParams: {},
      });
      return;
    }
    // Hail. Every field takes its own share of it.
    run(db, 'UPDATE sky SET last_shock = ? WHERE id = 1', world.tick);
    for (const f of all<{ id: string; name: string; yield_pool: number; owner_id: string | null }>(
      db, "SELECT id, name, yield_pool, owner_id FROM places WHERE kind = 'farm' AND yield_pool > 0",
    )) {
      const share = 0.1 + world.rng.next() * 0.6;
      const lost = Math.round(f.yield_pool * share);
      if (lost < 1) continue;
      run(db, 'UPDATE places SET yield_pool = yield_pool - ? WHERE id = ?', lost, f.id);
      world.emit({
        type: 'Hailstorm', placeId: f.id, visibility: 'public',
        salience: share > 0.4 ? 0.9 : 0.6, process: true,
        textKey: 'ev.hailstorm',
        textParams: { place: f.name, share: Math.round(share * 100), qty: lost },
        payload: { lost, share },
      });
    }
    return;
  }

  // Does the sky begin to brood? Summer thing, and it keeps its distance.
  if (seasonAt(world.tick) !== 'growing') return;
  // A year at least between storms. A century has eight, not eighty.
  if (world.tick - sky.last_shock < 88) return;
  const p = (BROODINGS_PER_CENTURY / CENTURY_GROWING_DAYS) * (0.6 + seasonProgress(world.tick) * 0.8);
  if (world.rng.chance(p)) {
    run(db, 'UPDATE sky SET brooding = 1 WHERE id = 1');
    world.emit({
      type: 'SkyBrooding', placeId: null, visibility: 'public', salience: 0.55,
      process: true, textKey: 'ev.skyBrooding', textParams: {},
    });
  }
}

/**
 * ILLNESS.
 *
 * Never `character gets illness`. Exposure, condition, age, nutrition and
 * crowding decide the chance, and catching something is not dying: the course
 * is decided at infection - most recover, worn-out and old bodies sometimes do
 * not - and while it runs, the body it runs in is weaker.
 *
 * Contagion is real: a sick person in a crowded room is the exposure term for
 * everybody standing there. Which is all an epidemic is.
 */
function illness(world: World): void {
  const db = world.db;
  ensureShockTables(db);

  // Courses that have run their course.
  for (const a of all<{ id: string; character_id: string; kind: string; course: string }>(
    db, 'SELECT id, character_id, kind, course FROM ailments WHERE over = 0 AND ends_tick <= ?', world.tick,
  )) {
    run(db, 'UPDATE ailments SET over = 1 WHERE id = ?', a.id);
    const c = world.character(a.character_id);
    if (!c || !c.alive) continue;
    if (a.course === 'dies') {
      // Through the same door as every other death, so the estate moves and
      // nothing is left in the corpse.
      die(db, c.id, world.tick, 'illness');
      world.emit({
        type: 'DiedOfIllness', placeId: c.placeId, actorId: c.id, visibility: 'public',
        salience: 1, textKey: 'ev.diedOfIllness', textParams: { actor: c.name },
      });
    } else {
      world.emit({
        type: 'Recovered', placeId: c.placeId, actorId: c.id, visibility: 'local',
        salience: 0.5, textKey: 'ev.recovered', textParams: { actor: c.name },
      });
    }
  }

  // New infections.
  const winter = seasonAt(world.tick) === 'winter';
  for (const c of world.livingCharacters()) {
    if (ailing(db, c.id)) continue;
    const here = world.charactersAt(c.placeId);
    const sickHere = here.filter((o) => o.id !== c.id && ailing(db, o.id)).length;
    const crowd = Math.min(1, here.length / 10);
    const st = starvationOf(db, c.id);
    const hungry = st && st.reserve < 1 ? 0.5 : 0;
    const frail = 1 - Math.min(1, Math.max(0, c.condition));
    const old = c.age > 55 ? 0.3 : 0;

    const p =
      0.0009 +                       // a few spells a year, village-wide
      sickHere * 0.03 +              // and this is the whole of an epidemic
      crowd * 0.002 +
      hungry * 0.004 +
      frail * 0.003 +
      old * 0.002 +
      (winter ? 0.002 : 0);
    if (!world.rng.chance(Math.min(0.25, p))) continue;

    // The course, decided now. Most get up again.
    const days = 2 + world.rng.int(4);
    const deathChance = Math.min(0.35, 0.008 + frail * 0.12 + old * 0.12 + hungry * 0.25);
    const course = world.rng.chance(deathChance) ? 'dies' : 'recovers';
    run(
      db,
      `INSERT INTO ailments (id, character_id, kind, caught_tick, ends_tick, course)
       VALUES (?, ?, 'fever', ?, ?, ?)`,
      `ail_${c.id}_${world.tick}`, c.id, world.tick, world.tick + days * PHASES.length, course,
    );
    // A sick body is a weaker one from the first day.
    run(db, 'UPDATE characters SET condition = MAX(0.05, condition - 0.15) WHERE id = ?', c.id);
    world.emit({
      type: 'TookIll', placeId: c.placeId, actorId: c.id, visibility: 'local',
      salience: 0.6, textKey: 'ev.tookIll', textParams: { actor: c.name },
      payload: { days },
    });
  }
}

/**
 * MURRAIN. The herd version of the same idea: rare, worse where beasts are
 * crowded and unwatered, and it damages CAPITAL - a beast is a year of food.
 */
function murrain(world: World): void {
  for (const p of world.places()) {
    if (p.kind !== 'pasture') continue;
    const herd = herdAt(world.db, p.id);
    if (herd.length < 2) continue;
    const thirsty = herd.filter((b) => world.tick - b.lastTendedTick > 6).length;
    const chance = 3 / CENTURY_DAYS + thirsty * 0.003 + Math.max(0, herd.length - 2) * 0.001;
    if (!world.rng.chance(chance)) continue;
    const victim = herd[world.rng.int(herd.length)];
    run(world.db, 'UPDATE livestock SET condition = MAX(0.05, condition - 0.35) WHERE id = ?', victim.id);
    world.emit({
      type: 'Murrain', placeId: p.id, visibility: 'public', salience: 0.7,
      process: true, textKey: 'ev.murrain', textParams: { place: p.name },
    });
  }
}

/** The daily pass. One entry point, so the tick stays legible. */
export function worldShocks(world: World): void {
  ensureShockTables(world.db);
  skyAndHail(world);
  illness(world);
  murrain(world);
}
