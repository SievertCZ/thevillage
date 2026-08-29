// WHOSE LARDER DOES THE CHILD EAT FROM.
//
// That is the question these tests pin, and it is not the question it looks
// like. A child by a wife, a child by a lover and a child by a woman who was
// paid differ in exactly one thing that the world can see: whether two people
// already pool what they have.
//
//   WIFE   a household. The marriage IS the obligation, discharged daily and
//          without anybody counting, so no obligation is opened at all.
//   LOVER  no household, but everyone can see he did not walk away.
//   PAID   no household, no attachment, and nobody would have assumed he would
//          provide - so the obligation is the whole of it.
//
// And in every case what the village judges is what he DOES about it. Not the
// act, not the woman, not the child. The situation only decides how loudly.
//
// Run: node --no-warnings --test test/keep.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import { createBond } from '../src/world/relationships.ts';
import {
  MAINTENANCE_COIN,
  SETTLEMENT_COIN,
  conceptionChance,
  contextOfChild,
  householdOf,
  judgementOf,
  openSupport,
  openSupportsOf,
  recordMissed,
  settlementFor,
  shareAHousehold,
  standingCostOf,
} from '../src/world/birth.ts';
import type { ID } from '../src/core/types.ts';

function village(seed = 11) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

function act(w: World, actor: ID, type: string, params: Record<string, unknown>) {
  return execute(
    w,
    w.makeIntent(actor, type, params, {
      goalId: null, beliefIds: [], causeEventIds: [], memoryIds: [],
      score: 1, alternatives: [], decidedBy: 'utility', externalReasonRefs: null,
    }),
  );
}

// ---------------------------------------------------------------------------
// The three situations
// ---------------------------------------------------------------------------

test('a wife shares a larder and a lover does not, and that is the whole difference', () => {
  const { db, world: w } = village();
  const [man, wife, lover] = w.livingCharacters();
  createBond(db, 'b_sp', 'spouse', man.id, wife.id, 0, {});
  createBond(db, 'b_lv', 'lover', man.id, lover.id, 0, {});

  assert.equal(shareAHousehold(db, man.id, wife.id), true);
  assert.equal(
    shareAHousehold(db, man.id, lover.id),
    false,
    'attachment is not a common store, however deep it runs',
  );
  assert.equal(householdOf(db, man.id).providers.length, 2);
});

test('the situation is read off the bonds that exist, never asserted', () => {
  const { db, world: w } = village();
  const [man, wife, lover, , , stranger] = w.livingCharacters();
  createBond(db, 'b_sp', 'spouse', man.id, wife.id, 0, {});
  createBond(db, 'b_lv', 'lover', man.id, lover.id, 0, {});

  assert.equal(contextOfChild(db, wife.id, man.id, false), 'household');
  assert.equal(contextOfChild(db, lover.id, man.id, false), 'lover');
  assert.equal(contextOfChild(db, stranger.id, man.id, true), 'paid');
  assert.equal(contextOfChild(db, stranger.id, man.id, false), 'stranger');
  assert.equal(contextOfChild(db, stranger.id, null, false), 'stranger');
});

test('a household is judged for nothing, because there is nothing to judge', () => {
  assert.equal(
    judgementOf('household'),
    0,
    'the marriage is the obligation; opening a second one would be counting the same thing twice',
  );
  assert.ok(judgementOf('lover') > 0);
  assert.ok(
    judgementOf('lover') < judgementOf('paid'),
    'everyone can see an attached man did not walk away',
  );
});

test('a woman who sells company conceives less often, and it is not biology', () => {
  assert.ok(conceptionChance('paid') < conceptionChance('bonded'));
  assert.ok(conceptionChance('bonded') < conceptionChance('married'));
  assert.ok(
    conceptionChance('paid') > 0,
    'less often is not never; a rule that cannot fire is not a rule',
  );
});

// ---------------------------------------------------------------------------
// What neglect costs, and what it stops costing
// ---------------------------------------------------------------------------

test('an unacknowledged child costs a man nothing until somebody says it aloud', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  const s = openSupport(db, man.id, mother.id, null, 0, false);
  assert.ok(s);
  if (!s) return;
  assert.equal(
    standingCostOf(s),
    0,
    'a secret is free until it is not one - which is the whole reason secrets are worth keeping',
  );
});

test('neglect reaches a floor rather than grinding a man to nothing', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  const s = openSupport(db, man.id, mother.id, null, 0, true);
  assert.ok(s);
  if (!s) return;

  const early = Math.abs(standingCostOf({ ...s, missedMonths: 1 }));
  const late = Math.abs(standingCostOf({ ...s, missedMonths: 40 }));
  assert.ok(late > early, 'going on ignoring it has to go on costing');
  assert.ok(
    late <= 0.6,
    'and it has to settle: a man known for this for five years is not five times ' +
      'worse than after one. A settled bad reputation, not a slow execution',
  );
});

test('paying is a thing he does; the world never reaches into his purse', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  openSupport(db, man.id, mother.id, null, 0, true);
  run(db, 'UPDATE characters SET coin = 40 WHERE id = ?', man.id);
  w.moveCharacter(man.id, w.character(mother.id)?.placeId ?? man.placeId);

  const fresh = new World(db);
  const before = {
    him: fresh.character(man.id)?.coin ?? 0,
    her: fresh.character(mother.id)?.coin ?? 0,
  };
  const r = act(fresh, man.id, 'provide', { to: mother.id });
  assert.equal(r.ok, true, r.reason ?? '');

  const after = {
    him: fresh.character(man.id)?.coin ?? 0,
    her: fresh.character(mother.id)?.coin ?? 0,
  };
  assert.equal(Math.round((before.him - after.him) * 10) / 10, MAINTENANCE_COIN);
  assert.equal(Math.round((after.her - before.her) * 10) / 10, MAINTENANCE_COIN);
  assert.equal(
    openSupportsOf(db, man.id)[0].missedMonths,
    0,
    'handing it over clears what he was behind by',
  );
});

test('the rich settle and are done; the poor pay for ever', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  const s = openSupport(db, man.id, mother.id, null, 0, true);
  assert.ok(s);
  if (!s) return;

  assert.equal(settlementFor(s), SETTLEMENT_COIN);
  // A settlement is less coin than the monthly keep reaches inside two years -
  // so the man who has it once pays less in total than the man who has not.
  const twoYearsOfKeep = MAINTENANCE_COIN * 24;
  assert.ok(
    twoYearsOfKeep > SETTLEMENT_COIN,
    'same guilt at a different price, decided by what he had when he incurred it',
  );

  run(db, 'UPDATE characters SET coin = 140 WHERE id = ?', man.id);
  w.moveCharacter(man.id, w.character(mother.id)?.placeId ?? man.placeId);
  const fresh = new World(db);
  const r = act(fresh, man.id, 'settle_keep', { to: mother.id });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.equal(openSupportsOf(db, man.id).length, 0, 'and then it is finished');
});

test('what he has already handed over comes off the settlement', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  const s = openSupport(db, man.id, mother.id, null, 0, true);
  assert.ok(s);
  if (!s) return;
  assert.equal(
    settlementFor({ ...s, paidTotal: 40 }),
    SETTLEMENT_COIN - 40,
    'a man who has paid for a year does not start again from nothing',
  );
});

test('a man who owes her nothing cannot pay her for a child that is not his', () => {
  const { db, world: w } = village();
  const [man, , mother] = w.livingCharacters();
  w.moveCharacter(man.id, w.character(mother.id)?.placeId ?? man.placeId);
  run(db, 'UPDATE characters SET coin = 140 WHERE id = ?', man.id);
  const fresh = new World(db);
  assert.equal(act(fresh, man.id, 'provide', { to: mother.id }).code, 'nothing_owed');
  assert.equal(act(fresh, man.id, 'settle_keep', { to: mother.id }).code, 'nothing_owed');
});
