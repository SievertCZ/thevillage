// PAID COMPANY — the part of the intimate layer that is also an economy.
//
// The LADDER is not tested here. `test/bonds.test.ts` owns it, because
// `relationships.ts` is its single authority, and two test files asserting the
// same rungs in two vocabularies is the same mistake as two implementations:
// they look sensible apart, and their small differences change the world.
//
// What lives here is what the ladder deliberately does not cover. Buying an
// evening is NOT a rung and must never become a way to climb one. It moves real
// coin out of a real purse, the house takes its share, and the answer belongs
// entirely to the person being asked.
//
// Run: node --no-warnings --test test/paid-company.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import { applyFeeling } from '../src/world/relationships.ts';
import type { ID } from '../src/core/types.ts';

function world(seed = 3) {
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

/** Somebody who works at the Lantern House, and a man with a purse. */
function pair(w: World, which = 1) {
  const her = w.character('ch_nissa');
  assert.ok(her, 'the Lantern House should be seeded');
  const him = w.livingCharacters().filter((c) => c.gender === 'm' && c.age >= 20)[which];
  w.moveCharacter(him.id, her.placeId);
  return { her, him };
}

test('she names her own price rather than simply refusing a mean offer', () => {
  const { world: w } = world();
  const { her, him } = pair(w);
  assert.equal(
    act(w, him.id, 'proposition', { to: her.id, coin: 1 }).textKey,
    'ev.namesHerPrice',
    'a figure is a conversation; a flat no is not',
  );
});

test('no sum of money reaches past her own judgement', () => {
  const { db, world: w } = world();
  const { her, him } = pair(w);
  applyFeeling(db, her.id, him.id, { rivalry: 0.6 }, null, w.tick, 0);
  run(db, 'UPDATE characters SET coin = 60 WHERE id = ?', him.id);

  assert.equal(
    act(new World(db), him.id, 'proposition', { to: her.id, coin: 40 }).textKey,
    'ev.refusedHim',
    'a provider who can be bought past her own judgement is a vending machine, and a ' +
      'vending machine generates transactions where a person generates stories',
  );
});

test('nobody under eighteen, and money does not change that', () => {
  const { db, world: w } = world();
  const { her, him } = pair(w);
  run(db, 'UPDATE characters SET age_years = 17 WHERE id = ?', her.id);
  assert.equal(
    act(new World(db), him.id, 'proposition', { to: her.id, coin: 50 }).code,
    'not_adult',
  );
});

test('coin for company comes from a real purse and the house takes its share', () => {
  const { db, world: w } = world();
  const { her, him } = pair(w);
  const purse = (id: string) =>
    one<{ coin: number }>(db, 'SELECT coin FROM characters WHERE id = ?', id)?.coin ?? 0;
  const before = { him: purse(him.id), her: purse(her.id), house: purse('ch_sera') };

  assert.equal(act(w, him.id, 'proposition', { to: her.id, coin: 7 }).textKey, 'ev.paidForCompany');

  const after = { him: purse(him.id), her: purse(her.id), house: purse('ch_sera') };
  assert.equal(Math.round((before.him - after.him) * 10) / 10, 7, 'he paid it himself');
  assert.ok(after.house > before.house, 'the house takes a cut of what is earned under its roof');
  const arrived = (after.her - before.her) + (after.house - before.house);
  assert.ok(
    Math.abs(arrived - 7) < 0.05,
    'every coin he paid arrived somewhere and none was created: the first law holds here too',
  );
});

test('buying an evening is not a rung and does not climb the ladder', () => {
  const { db, world: w } = world();
  const { her, him } = pair(w);
  act(w, him.id, 'proposition', { to: her.id, coin: 7 });

  const rungs = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM events
      WHERE type IN ('Flirted', 'Courted', 'Kissed', 'Intimacy', 'LayWith')
        AND ((actor_id = ? AND target_id = ?) OR (actor_id = ? AND target_id = ?))`,
    him.id, her.id, her.id, him.id,
  );
  assert.equal(
    rungs?.n ?? 0,
    0,
    'physical access bought is not emotional access earned; the ladder must not record it as one',
  );
});
