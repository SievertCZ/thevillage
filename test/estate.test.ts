// WHAT BECOMES OF WHAT THE DEAD LEFT.
//
// Family first, and if there is no family, the PARISH - not the bailiff. That
// distinction was wrong here for a long time: the office inherited personally,
// which made holding it the fastest way to become the richest man in the
// village and turned every heirless death into a private windfall for whoever
// was in the chair.
//
// The estate goes to the common store, and the bailiff decides what becomes of
// it. Administering something is not owning it, and the difference is most of
// what an office means.
//
// Run: node --no-warnings --test test/estate.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import { die, heirOf } from '../src/world/survival.ts';
import { createBond } from '../src/world/relationships.ts';
import { intoCommonStore } from '../src/world/granary.ts';

const granaryId = (db: ReturnType<typeof openDb>) =>
  one<{ id: string }>(db, "SELECT id FROM places WHERE kind = 'granary' LIMIT 1")?.id ?? '';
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

// The common store is `granary_stores`, and it is the ONLY one. It was briefly
// two - an estate went to `inventory` under owner 'parish' while relief read
// `granary_stores` under owner 'parish' - and sixty-five sacks lay unreachable
// between them while the village starved.
const parishHolds = (db: ReturnType<typeof openDb>, good: string) =>
  one<{ q: number }>(
    db,
    "SELECT SUM(qty) AS q FROM granary_stores WHERE owner_id = 'parish' AND good = ?",
    good,
  )?.q ?? 0;

const bailiffOf = (db: ReturnType<typeof openDb>) =>
  one<{ id: string; name: string }>(db, "SELECT id, name FROM characters WHERE office = 'bailiff' AND alive = 1");

// ---------------------------------------------------------------------------
// Where it goes
// ---------------------------------------------------------------------------

test('family first, and it is a real order', () => {
  const { db, world: w } = village();
  const [man, wife] = w.livingCharacters();
  run(db, 'DELETE FROM bonds WHERE a_id = ? OR b_id = ?', man.id, man.id);
  assert.equal(heirOf(db, man.id), null, 'a man with nobody has nobody');

  createBond(db, 'b_sp', 'spouse', man.id, wife.id, 0, {});
  assert.equal(heirOf(db, man.id)?.id, wife.id);
});

test('with no family it goes to the parish, and NOT to the bailiff personally', () => {
  const { db, world: w } = village();
  const man = w.livingCharacters().find((c) => c.office === 'none');
  assert.ok(man);
  if (!man) return;
  // Whatever the seed already gave him, plus sixty.
  const had = one<{ q: number }>(
    db, "SELECT IFNULL(qty, 0) AS q FROM inventory WHERE owner_id = ? AND good = 'grain'", man.id,
  )?.q ?? 0;
  w.addStock(man.id, 'grain', 60);
  run(db, 'DELETE FROM bonds WHERE a_id = ? OR b_id = ?', man.id, man.id);

  const bailiff = bailiffOf(db);
  assert.ok(bailiff, 'this seed should have a bailiff, or the test proves nothing');
  const before = one<{ q: number }>(
    db, "SELECT IFNULL(qty, 0) AS q FROM inventory WHERE owner_id = ? AND good = 'grain'", bailiff!.id,
  )?.q ?? 0;
  // The common store is not empty at dawn - the seed lays a cushion of the
  // harvest's tithe in it - so the question this test asks is what the DEATH
  // moved, not what is under the roof. A total would only be re-measuring the
  // seed, and it would go wrong again the next time the seed changed its mind.
  const commonBefore = parishHolds(db, 'grain');

  assert.equal(heirOf(db, man.id), null, 'the office is not an heir');
  die(db, man.id, 10, 'hunger');

  assert.equal(
    parishHolds(db, 'grain') - commonBefore,
    had + 60,
    'the whole estate is in the common store, to the sack',
  );
  const after = one<{ q: number }>(
    db, "SELECT IFNULL(qty, 0) AS q FROM inventory WHERE owner_id = ? AND good = 'grain'", bailiff!.id,
  )?.q ?? 0;
  assert.equal(
    after,
    before,
    'holding an office must not be the fastest way to become the richest man in the village',
  );
});

test('nothing is ever left in a corpse', () => {
  const { db, world: w } = village();
  const man = w.livingCharacters().find((c) => c.office === 'none');
  assert.ok(man);
  if (!man) return;
  w.addStock(man.id, 'grain', 40);
  w.addStock(man.id, 'bread', 6);
  run(db, 'DELETE FROM bonds WHERE a_id = ? OR b_id = ?', man.id, man.id);
  die(db, man.id, 10, 'hunger');

  assert.equal(
    all<{ good: string }>(db, 'SELECT good FROM inventory WHERE owner_id = ? AND qty > 0', man.id).length,
    0,
    '696 of 776 sacks were once held by three dead men; every "grain in the village" ' +
      'number in this project was counting the contents of graves',
  );
});

// ---------------------------------------------------------------------------
// And what the bailiff does with it
// ---------------------------------------------------------------------------

test('only the bailiff may dispose of it', () => {
  const { db, world: w } = village();
  const nobody = w.livingCharacters().find((c) => c.office === 'none');
  assert.ok(nobody);
  if (!nobody) return;
  intoCommonStore(db, granaryId(db), 'grain', 40, 0);
  assert.equal(act(w, nobody.id, 'dispose_estate', { how: 'share' }).code, 'no_office');
});

test('he is told what the village looks like, and may ignore it', () => {
  const { db, world: w } = village();
  const bailiff = bailiffOf(db);
  assert.ok(bailiff);
  if (!bailiff) return;
  intoCommonStore(db, granaryId(db), 'grain', 60, 0);

  run(db, 'UPDATE characters SET food_days = 0.5 WHERE alive = 1');
  const hungry = act(new World(db), bailiff.id, 'dispose_estate', { how: 'advise' });
  assert.equal(hungry.textParams?.advice, 'share');

  // Weighing it took him a phase, as it should; ask him again tomorrow.
  run(db, 'UPDATE characters SET food_days = 8, busy_until_tick = 0 WHERE alive = 1');
  const fed = act(new World(db), bailiff.id, 'dispose_estate', { how: 'advise' });
  assert.equal(
    fed.textParams?.advice,
    'sell',
    'a bailiff who always feeds presides over a village that never improves; ' +
      'one who always sells presides over funerals. The argument is the office',
  );
});

test('sharing it out reaches the hungriest, and is seen to', () => {
  const { db, world: w } = village();
  const bailiff = bailiffOf(db);
  assert.ok(bailiff);
  if (!bailiff) return;
  intoCommonStore(db, granaryId(db), 'grain', 60, 0);
  run(db, 'UPDATE characters SET food_days = 0.5 WHERE alive = 1');
  // Whatever else is under that roof, what matters is that handing sacks out
  // takes them OUT: the store afterwards is the store before minus exactly
  // what the village was told it got.
  const inStore = parishHolds(db, 'grain');

  const fresh = new World(db);
  const before = fresh.character(bailiff.id)?.standing ?? 0;
  const r = act(fresh, bailiff.id, 'dispose_estate', { how: 'share' });
  assert.equal(r.ok, true, r.reason ?? '');
  const handedOut = r.textParams?.qty as number;
  assert.ok(handedOut > 0);
  const dropped = inStore - parishHolds(db, 'grain');
  assert.ok(dropped > 0, `the store is lighter than it was, and it is lighter by ${dropped}`);
  assert.equal(
    dropped, handedOut,
    'the sacks the village was told about are the sacks that actually left the store',
  );
  assert.ok(
    (fresh.character(bailiff.id)?.standing ?? 0) > before,
    'feeding people out of the common store is the most visible thing an office can do',
  );
});

test('selling it turns a heap into a treasury, and creates no coin', () => {
  const { db, world: w } = village();
  const bailiff = bailiffOf(db);
  assert.ok(bailiff);
  if (!bailiff) return;
  intoCommonStore(db, granaryId(db), 'grain', 40, 0);

  const purses = () => one<{ s: number }>(db, 'SELECT SUM(coin) AS s FROM characters')?.s ?? 0;
  const treasury = () => one<{ t: number }>(db, 'SELECT treasury AS t FROM world WHERE id = 1')?.t ?? 0;
  const before = purses() + treasury();

  const r = act(new World(db), bailiff.id, 'dispose_estate', { how: 'sell' });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.ok(treasury() > 0, 'the parish is richer');
  assert.ok(
    Math.abs(purses() + treasury() - before) < 0.05,
    'and every coin came out of a real purse; the first law holds here too',
  );
});

test('an empty parish store is a refusal, not an empty ceremony', () => {
  const { db } = village();
  const bailiff = bailiffOf(db);
  assert.ok(bailiff);
  if (!bailiff) return;
  // A test about an EMPTY store has to empty it and say so. The seed lays a
  // cushion of grain in the common store, and this assertion used to rely on
  // the seed happening not to - which is how it quietly became a test of
  // something else ('nobody_hungry', from a village that had just eaten).
  run(db, "DELETE FROM granary_stores WHERE owner_id = 'parish'");
  assert.equal(parishHolds(db, 'grain'), 0, 'nothing under the roof, which is the whole premise');
  assert.equal(act(new World(db), bailiff.id, 'dispose_estate', { how: 'share' }).code, 'nothing');
});
