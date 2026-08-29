// WHY ANYBODY EVER STAYED IN A JOB.
//
// The obvious build is a loyalty bonus: stay with a master, get paid more. It
// is a coupon, and it falls apart the moment you ask what happens when he
// leaves. If the bonus follows him it was never loyalty; if it does not, the
// world is punishing him for moving rather than rewarding him for staying.
//
// So: skill is in the MAN and he keeps it wherever he goes. But a master can
// only pay for skill he has SEEN - and the man who has reaped for him for ten
// years is known to the coin, while the same man across the valley is a
// stranger. Leaving costs the recognition, never the skill.
//
// Run: node --no-warnings --test test/skill.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import {
  callingOf,
  costOfLeaving,
  outputMultiplierFor,
  skillAt,
  skillFrom,
  skillKnownTo,
  shiftsAt,
  tradeOf,
  tradesOf,
  wageMultiplier,
  workedAt,
} from '../src/world/skill.ts';

function village(seed = 3) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

/** A person works about twelve shifts a game year - measured, not guessed. */
const SHIFTS_PER_YEAR = 12;

test('the wage curve hits the numbers it was designed to hit', () => {
  const field = 2;
  // Per trade now: a reaper and a water-carrier do not learn at the same pace,
  // so the curve has to be asked about the trade in question.
  const wageAfter = (years: number) =>
    field * wageMultiplier(skillFrom(years * SHIFTS_PER_YEAR, 'field'), 'field');

  assert.equal(Math.round(wageAfter(0) * 10) / 10, 2, 'a boy on his first morning is worth two');
  assert.ok(
    Math.abs(wageAfter(2) - 3) < 0.2,
    `two years should be about three coin, and it is ${wageAfter(2).toFixed(1)}`,
  );
  assert.ok(
    Math.abs(wageAfter(10) - 5) < 0.3,
    `ten years should be about five coin, and it is ${wageAfter(10).toFixed(1)}`,
  );
});

test('skill saturates, because a tenth year teaches less than a second', () => {
  const y2 = skillFrom(2 * SHIFTS_PER_YEAR, 'field');
  const y10 = skillFrom(10 * SHIFTS_PER_YEAR, 'field');
  const y20 = skillFrom(20 * SHIFTS_PER_YEAR, 'field');
  assert.ok(y2 < y10 && y10 < y20, 'more work is always more skill');
  assert.ok(
    y20 - y10 < y10 - y2,
    'but the gains must shrink, or a man of forty years is worth ten of a man of ten',
  );
  assert.ok(y20 < 1);
});

test('a better wage is paid out of more grain, not out of nothing', () => {
  assert.ok(
    outputMultiplierFor(0.82, 'field') > 1,
    'a reaper of ten years genuinely reaps faster; without this a higher wage is inflation',
  );
  assert.equal(outputMultiplierFor(0, 'field'), 1);
});

// ---------------------------------------------------------------------------
// The part that answers the question
// ---------------------------------------------------------------------------

test('the skill is his, and he takes it with him', () => {
  const { db, world: w } = village();
  const [master, , man] = w.livingCharacters();
  for (let i = 0; i < 121; i += 1) workedAt(db, man.id, 'field', master.id, i);

  assert.equal(shiftsAt(db, man.id, 'field'), 121);
  assert.ok(skillAt(db, man.id, 'field') > 0.8, 'ten years of reaping is ten years of reaping');
  assert.equal(
    skillAt(db, man.id, 'milling'),
    0,
    'and it is a trade, not a general goodness - a reaper is not a miller',
  );
});

test('but a master pays only for the skill he has watched', () => {
  const { db, world: w } = village();
  const [master, stranger, man] = w.livingCharacters();
  for (let i = 0; i < 121; i += 1) workedAt(db, man.id, 'field', master.id, i);

  const known = skillKnownTo(db, master.id, man.id, 'field');
  const unknown = skillKnownTo(db, stranger.id, man.id, 'field');
  assert.ok(known > 0.8, 'the man who paid for every one of those shifts knows exactly');
  assert.equal(unknown, 0, 'and the farmer across the valley sees a stranger');

  assert.ok(
    2 * wageMultiplier(known, 'field') - 2 * wageMultiplier(unknown, 'field') > 2,
    'which is the whole answer: leaving costs the recognition, never the skill',
  );
});

test('the cost of leaving is a number the decision layer can read', () => {
  const { db, world: w } = village();
  const [master, , man] = w.livingCharacters();
  assert.equal(costOfLeaving(db, man.id, master.id, 'field', 2), 0, 'on the first day, nothing');

  for (let i = 0; i < 121; i += 1) workedAt(db, man.id, 'field', master.id, i);
  assert.ok(
    costOfLeaving(db, man.id, master.id, 'field', 2) > 2,
    'and after ten years, more than the wage a stranger would start him at',
  );
});

test('watching somebody work is how you come to know them, and nothing else is', () => {
  const { db, world: w } = village();
  const [master, , man] = w.livingCharacters();
  for (let i = 0; i < 60; i += 1) workedAt(db, man.id, 'field', null, i);

  assert.ok(skillAt(db, man.id, 'field') > 0.5, 'he worked, so he learned');
  assert.equal(
    skillKnownTo(db, master.id, man.id, 'field'),
    0,
    'a man who worked his own land for years is still a stranger to every employer',
  );
});

// ---------------------------------------------------------------------------
// What somebody would call themselves
// ---------------------------------------------------------------------------

test('a calling is a description of a life, not a choice at registration', () => {
  const { db, world: w } = village();
  const [, , man] = w.livingCharacters();
  assert.equal(callingOf(db, man.id), null, 'nobody is anything on their first morning');

  for (let i = 0; i < 40; i += 1) workedAt(db, man.id, 'baking', null, i);
  assert.equal(callingOf(db, man.id)?.trade, 'baking');

  // And it changes when what he does changes.
  for (let i = 0; i < 90; i += 1) workedAt(db, man.id, 'field', null, i);
  assert.equal(
    callingOf(db, man.id)?.trade,
    'field',
    'a baker who spends two years reaping is a field hand who used to bake',
  );
  assert.equal(tradesOf(db, man.id).length, 2, 'and he has not forgotten the oven');
});

test('a trade is coarser than a building, so skill can move with a man', () => {
  assert.equal(tradeOf('farm'), 'field');
  assert.equal(tradeOf('tavern'), tradeOf('cafe'), 'brewing is brewing');
  assert.equal(tradeOf('mine'), tradeOf('quarry'));
  assert.notEqual(tradeOf('mill'), tradeOf('bakery'), 'but a miller is not a baker');
});
