// LIFE GOALS AND THE WEEKLY CHRONICLE, as executable checks.
//
//   A goal is a reading, never a row: it is derived from what is really true
//   of a character, and it must answer the same for the same world every time.
//   The chronicle is the village's shared memory, and the wall holds: only
//   PUBLIC events may ever reach its pages.
//
// Run: node --no-warnings --test test/goals.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';
import { lifeGoalsOf } from '../src/world/goals.ts';
import { createBond } from '../src/world/relationships.ts';
import { goalsPayload } from '../src/adapter/goals-route.ts';
import { chronicleOf, chroniclePayload, latestWeek, WEEK_TICKS } from '../src/adapter/chronicle.ts';

function freshWorld(seed = 20260829) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

test('a hungry character receives the survival goal, unfinished', () => {
  const { db, world } = freshWorld();
  const me = world.livingCharacters().find((c) => c.age >= 18);
  assert.ok(me, 'the seed should contain an adult');
  if (!me) return;

  // Two days of food against a fortnight's pantry: the year has one obvious want.
  run(db, 'UPDATE characters SET food_days = 2 WHERE id = ?', me.id);
  const hungry = world.character(me.id);
  assert.ok(hungry);
  if (!hungry) return;

  const goals = lifeGoalsOf(db, hungry, world.tick);
  assert.ok(goals.length >= 2 && goals.length <= 3, `expected 2-3 goals, got ${goals.length}`);
  const survive = goals.find((g) => g.id === 'survive-the-winter');
  assert.ok(survive, 'a character with two days of food must want to survive the winter');
  if (!survive) return;
  assert.ok(survive.progress < 1, `an empty pantry is not a finished goal (progress ${survive.progress})`);
  assert.equal(survive.done, false);
  for (const g of goals) {
    assert.ok(g.progress >= 0 && g.progress <= 1, `${g.id} progress out of range: ${g.progress}`);
  }
});

test('a married character never receives find-a-spouse', () => {
  const { db, world } = freshWorld();
  const adults = world.livingCharacters().filter((c) => c.age >= 18);
  assert.ok(adults.length >= 2, 'the seed should contain two adults');
  const [a, b] = adults;

  // Before the wedding the goal is at least POSSIBLE for an adult drawn to
  // anybody; after it, it must be gone no matter what drives them.
  createBond(db, 'bond_test_spouse', 'spouse', a.id, b.id, world.tick);

  for (const id of [a.id, b.id]) {
    const me = world.character(id);
    assert.ok(me);
    if (!me) continue;
    const goals = lifeGoalsOf(db, me, world.tick);
    assert.ok(
      !goals.some((g) => g.id === 'find-a-spouse'),
      `${me.name} is married and must not be told to find a spouse`,
    );
  }
});

test('goals are deterministic and render in Czech through the route payload', () => {
  const { db, world } = freshWorld();
  const me = world.livingCharacters()[0];
  const first = lifeGoalsOf(db, me, world.tick);
  const second = lifeGoalsOf(db, me, world.tick);
  assert.deepEqual(first, second, 'the same world must yield the same goals');

  const payload = goalsPayload(world, me, 'cs') as { title: string; goals: { text: string }[] };
  assert.equal(payload.title, 'Letos chci…');
  for (const g of payload.goals) {
    assert.ok(g.text.length > 0);
    assert.ok(!/\{\w+\}/.test(g.text), `unrendered parameter left in "${g.text}"`);
  }
});

// ---------------------------------------------------------------------------
// The chronicle
// ---------------------------------------------------------------------------

test('the chronicle serves finished weeks and only public events', () => {
  const { db, world } = freshWorld();

  // A private event inside week one, spelled like news the book would love.
  // If the wall holds, no page ever shows it.
  run(
    db,
    `INSERT INTO events (id, tick, type, place_id, actor_id, target_id, payload, visibility, salience, process, text_key, text_params)
     VALUES ('ev_secret', 3, 'Born', NULL, NULL, NULL, '{}', 'private', 0.99, 0, 'ev.customWork', '{"actor":"SECRET-NEVER-SHOWN"}')`,
  );

  // Eight days = 32 ticks: week one (ticks 0..27) is finished, week two is not.
  runDays(world, 8);
  assert.ok(world.tick >= WEEK_TICKS, 'eight days must finish a week');
  assert.equal(latestWeek(world), Math.floor(world.tick / WEEK_TICKS));

  // List mode names every finished week and nothing beyond.
  const list = chroniclePayload(world, new URL('http://x/api/chronicle'), 'en');
  assert.equal(list.status, 200);
  const weeks = list.body.weeks as number[];
  assert.ok(weeks.includes(1));
  assert.ok(!weeks.includes(latestWeek(world) + 1), 'an unfinished week has no page');

  // Week one, read back. Every entry must trace to a PUBLIC event in range.
  const page = chronicleOf(world, 1, 'en');
  assert.ok(page, 'week one is finished and must have a page');
  if (!page) return;
  assert.equal(page.from, 1);
  assert.equal(page.to, 7);

  const publicRows = all<{ type: string }>(
    db,
    `SELECT type FROM events WHERE tick >= 0 AND tick < ? AND visibility = 'public'`,
    WEEK_TICKS,
  );
  const publicTypes = new Set(publicRows.map((r) => r.type));
  for (const e of page.entries) {
    assert.ok(
      publicTypes.has(e.type),
      `chronicle entry of type ${e.type} has no public event behind it`,
    );
    assert.ok(e.day >= 1 && e.day <= 7, `entry day ${e.day} outside the week`);
    assert.ok(!e.text.includes('SECRET-NEVER-SHOWN'), 'a private event leaked into the chronicle');
  }
  assert.ok(
    page.headline === null || !page.headline.includes('SECRET-NEVER-SHOWN'),
    'a private event became the headline',
  );

  // The headline is the loudest public entry, chosen the same way every time.
  if (page.entries.length > 0) {
    const loudest = Math.max(...page.entries.map((e) => e.salience));
    const head = page.entries.find((e) => e.text === page.headline);
    assert.ok(head, 'the headline must be one of the entries');
    if (head) assert.equal(head.salience, loudest);
    const again = chronicleOf(world, 1, 'en');
    assert.ok(again);
    if (again) assert.equal(again.headline, page.headline, 'the headline must be deterministic');
  }

  // A week that never happened gets a 404, not an empty page.
  const missing = chroniclePayload(world, new URL('http://x/api/chronicle?week=99'), 'en');
  assert.equal(missing.status, 404);

  // And the Czech page renders Czech chrome.
  const cs = chroniclePayload(world, new URL('http://x/api/chronicle?week=1'), 'cs');
  assert.equal(cs.status, 200);
  assert.equal(cs.body.title, 'Týden 1');
  assert.equal(cs.body.chronicleTitle, 'Kronika obce');
});
