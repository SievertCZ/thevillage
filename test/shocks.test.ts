// BLOWS FROM OUTSIDE, PINNED.
//
// Two rules from Jan govern this layer, and both have already been violated
// once, so they are tests now:
//
//   A SHOCK IS SIZED BY HOW OFTEN A CENTURY SEES IT. The first calibration hit
//   the village with misery every year - fever took twenty-six people in a
//   hundred and twenty days because the dice were rolled every phase instead
//   of every dawn.
//
//   A SHOCK MUST DAMAGE SPECIFIC THINGS. Hail strips a named field by its own
//   share; a levy takes named men; news reaches the village that is not always
//   what is true.
//
// Run: node --no-warnings --test test/shocks.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { observe } from '../src/world/perception.ts';
import { ailing, ensureShockTables } from '../src/world/shocks.ts';
import { ensureWarTables, isAway, outsideWorld } from '../src/world/warfare.ts';
import { reliefRoll } from '../src/world/granary.ts';
import { seasonAt } from '../src/world/seasons.ts';

function village(seed = 3) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

// ---------------------------------------------------------------------------
// Illness
// ---------------------------------------------------------------------------

test('the course of a fever is decided at infection, not flipped every morning', () => {
  const { db } = village();
  ensureShockTables(db);
  run(
    db,
    `INSERT INTO ailments (id, character_id, kind, caught_tick, ends_tick, course)
     VALUES ('ail_x', 'ch_mara', 'fever', 0, 12, 'recovers')`,
  );
  const a = ailing(db, 'ch_mara');
  assert.ok(a, 'a sickbed is a state the world can see');
  assert.equal(a?.endsTick, 12, 'and it knows when it ends, even if the village does not');
  // The record already holds the outcome - a replay cannot diverge on it.
  assert.equal(
    one<{ course: string }>(db, "SELECT course FROM ailments WHERE id = 'ail_x'")?.course,
    'recovers',
  );
});

// ---------------------------------------------------------------------------
// War
// ---------------------------------------------------------------------------

test('a conscript is away, not deleted - and not visible anywhere', () => {
  const { db, world: w } = village();
  ensureWarTables(db);
  const [watcher, man] = w.livingCharacters();
  w.moveCharacter(man.id, watcher.placeId);
  assert.equal(observe(w, watcher.id)?.present.length, 1);

  run(db, "INSERT INTO conscripts (character_id, since_tick, home_place) VALUES (?, 0, ?)", man.id, man.placeId);
  run(db, "UPDATE characters SET place_id = 'away', busy_with = 'army' WHERE id = ?", man.id);

  const w2 = new World(db);
  assert.equal(isAway(db, man.id), true);
  assert.equal(observe(w2, watcher.id)?.present.length, 0, 'the village genuinely does not have him');
  assert.equal(
    one<{ alive: number }>(db, 'SELECT alive FROM characters WHERE id = ?', man.id)?.alive,
    1,
    'and the world still knows he is alive, whatever the village hears',
  );
});

test('peace mostly holds: the outside world drifts on a generation scale', () => {
  const { db, world: w } = village();
  ensureWarTables(db);
  // A game year of weekly drifts, many times over: war should be the exception.
  let warWeeks = 0;
  let checks = 0;
  for (let i = 0; i < 2000; i += 1) {
    w.advanceTick();
    outsideWorld(w);
    if (w.tick % 28 === 0) {
      checks += 1;
      const it = one<{ war_intensity: number }>(db, 'SELECT war_intensity FROM outside_world WHERE id = 1');
      if ((it?.war_intensity ?? 0) > 0) warWeeks += 1;
    }
  }
  assert.ok(checks > 50);
  assert.ok(
    warWeeks / checks < 0.6,
    `war held ${warWeeks}/${checks} weeks - misery every year is exactly what the century budget forbids`,
  );
});

// ---------------------------------------------------------------------------
// Relief
// ---------------------------------------------------------------------------

test('hunger is not a season: the relief roll answers the state of the people', () => {
  const { db, world: w } = village();
  // High summer, and people starving anyway.
  assert.equal(seasonAt(w.tick), 'growing');
  run(db, 'UPDATE characters SET food_days = 0.5 WHERE alive = 1');
  run(db, "DELETE FROM inventory WHERE good IN ('bread','grain','meat','ale')");

  const granary = one<{ id: string }>(db, "SELECT id FROM places WHERE kind = 'granary'");
  assert.ok(granary);
  const roll = reliefRoll(db, granary!.id, w.tick);
  assert.ok(
    roll.length > 0,
    'a village starved in high summer beside 422 sacks because relief read the calendar; it must read the people',
  );
});
