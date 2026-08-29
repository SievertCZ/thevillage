// A BEAST IS A GRANARY THAT WALKS.
//
// These tests pin the arithmetic rather than the code, because the numbers are
// the design. The last calibration in this world was set by eye and made
// survival impossible - 17.6 sacks a day against 34 mouths - and a week of
// symptoms were blamed on everything except the multiplication.
//
// Run: node --no-warnings --test test/livestock.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import {
  MATURE_PHASES,
  MEAT_DAYS,
  PORTIONS_PER_BEAST,
  herdAt,
  WATER_PER_DAY,
  livestockDay,
  portionsFrom,
  slaughter,
  slaughterCase,
  tended,
  tendingCost,
} from '../src/world/livestock.ts';
import { PHASES_PER_YEAR, seasonAt } from '../src/world/seasons.ts';
import { FOOD_DAYS, REFERENCE_PRICE, costPerDayFed } from '../src/world/wages.ts';

function village(seed = 1) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return db;
}

/** Look after the herd every phase, as a diligent owner would. */
function raise(db: ReturnType<typeof openDb>, from: number, phases: number) {
  for (let t = from; t < from + phases; t += 1) {
    tended(db, 'pl_pasture', t, true);
    livestockDay(db, t);
  }
}

// ---------------------------------------------------------------------------
// The balance
// ---------------------------------------------------------------------------

test('one plot yields one beast a year, not three', () => {
  // This is the whole balance and it is a fact about the world rather than a
  // cap somebody chose: flesh goes on only while there is grass, the growing
  // season is half the year, and four months fits into it exactly once.
  const growingSeason = PHASES_PER_YEAR / 2;
  assert.ok(
    MATURE_PHASES <= growingSeason,
    'a beast must be able to come on within a single summer',
  );
  assert.ok(
    MATURE_PHASES * 2 > growingSeason,
    `two beasts fit in one summer (${MATURE_PHASES} x 2 <= ${growingSeason}), which would make ` +
      'meat the staple: three cycles a year from one animal is 61% of what the village eats, ' +
      'and then nobody sows anything again',
  );
});

test('a beast is a store measured in years, and its price is the carrying', () => {
  // This test used to say a beast was a 10-30% supplement, on a carcass of 50
  // portions I had chosen by eye. Jan gave the real number - 667 portions off a
  // cow - and it is not a supplement at all: one animal is nearly three years
  // of eating for the whole village. That is why people kept cattle, and the
  // test now says what is actually true rather than what I had assumed.
  const perBeast = PORTIONS_PER_BEAST * MEAT_DAYS;
  const villageEatsPerYear = 34 * 22;
  assert.ok(
    perBeast > villageEatsPerYear,
    'a grown beast must be worth more than a year of the village eating, or it is ' +
      'not worth the four months and the water',
  );

  // And the balance is not in the carcass - it is in what the animal drinks
  // before it becomes one. Eight buckets a head killed every herd before it
  // grew; the cost has to be payable or the meat never arrives.
  const bucketsToRaise = WATER_PER_DAY * (MATURE_PHASES / 4);
  assert.ok(
    bucketsToRaise > 10,
    'raising one must be real work at the well - that is the standing demand for ' +
      'labour the whole water economy hangs on',
  );
  assert.ok(
    bucketsToRaise < 100,
    `${bucketsToRaise} buckets to raise one beast is more than anybody will carry, ` +
      'and a herd nobody waters dies before it is worth anything',
  );
});

test('bread stays the cheapest way to stay alive, even with meat in the world', () => {
  assert.equal(FOOD_DAYS.meat, 3);
  assert.ok(
    costPerDayFed('meat') > costPerDayFed('bread'),
    'the constitution anchors everything to bread; a food that undercuts it breaks the anchor',
  );
  assert.ok(REFERENCE_PRICE.meat > 0);
});

// ---------------------------------------------------------------------------
// The animal
// ---------------------------------------------------------------------------

test('a beast puts on flesh in summer and none at all in winter', () => {
  const db = village();
  assert.equal(seasonAt(0), 'growing');
  raise(db, 0, 10);
  const summer = herdAt(db, 'pl_pasture')[0];
  assert.equal(summer.grown, 10, 'ten phases of grass, ten phases of growth');

  const winterStart = PHASES_PER_YEAR / 2;
  assert.equal(seasonAt(winterStart), 'winter');
  raise(db, winterStart, 10);
  const later = herdAt(db, 'pl_pasture')[0];
  assert.equal(
    later.grown,
    summer.grown,
    'a beast standing in a February field is alive and no bigger for it',
  );
});

test('winter fodder comes out of the sacks people would have eaten', () => {
  const db = village();
  assert.equal(tendingCost(db, 'pl_pasture', 4).fodder, 0, 'in summer they eat grass, which is free');
  assert.ok(
    tendingCost(db, 'pl_pasture', PHASES_PER_YEAR / 2 + 4).fodder > 0,
    'in winter they eat what a person would otherwise have eaten - which is what makes ' +
      'keeping one a decision rather than a windfall',
  );
});

test('a forgotten beast fails, and then dies', () => {
  const db = village();
  raise(db, 0, 5);
  // Nobody comes near it for a fortnight.
  for (let t = 5; t < 60; t += 1) livestockDay(db, t);
  const herd = herdAt(db, 'pl_pasture');
  assert.ok(
    herd.length < 2,
    'an animal nobody waters must eventually die; capital that cannot be lost is not capital',
  );
});

test('a thin beast is worth less than a fat one', () => {
  const db = village();
  raise(db, 0, MATURE_PHASES);
  const fat = herdAt(db, 'pl_pasture')[0];
  assert.equal(portionsFrom(fat), PORTIONS_PER_BEAST, 'a grown, well-kept beast is worth its full yield');

  run(db, 'UPDATE livestock SET condition = 0.4 WHERE id = ?', fat.id);
  const thin = herdAt(db, 'pl_pasture').find((b) => b.id === fat.id);
  assert.ok(thin && portionsFrom(thin) < PORTIONS_PER_BEAST, 'neglect shows up on the hook');
});

// ---------------------------------------------------------------------------
// The decision
// ---------------------------------------------------------------------------

test('the case for killing it turns on the season and on who is hungry', () => {
  const db = village();
  raise(db, 0, MATURE_PHASES);
  const b = herdAt(db, 'pl_pasture')[0];

  // Midsummer, larder full: it keeps itself on grass and is worth more later.
  assert.equal(slaughterCase(db, b, 4, 20).advise, 'wait');
  // Midsummer, larder empty: meat now feeds somebody who is hungry now.
  assert.equal(slaughterCase(db, b, 4, 1).advise, 'kill');
  // Deep winter: fodder costs what people eat, and it is ready.
  assert.equal(slaughterCase(db, b, PHASES_PER_YEAR / 2 + 4, 2).advise, 'kill');
});

test('killing it yields meat once, and the beast is gone', () => {
  const db = village();
  raise(db, 0, MATURE_PHASES);
  const b = herdAt(db, 'pl_pasture')[0];

  const portions = slaughter(db, b.id, 100);
  assert.equal(portions, PORTIONS_PER_BEAST);
  assert.equal(
    herdAt(db, 'pl_pasture').filter((x) => x.id === b.id).length,
    0,
    'a slaughtered beast leaves the herd',
  );
  assert.equal(slaughter(db, b.id, 101), 0, 'and cannot be killed twice for a second dinner');
});
