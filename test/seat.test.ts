// A SEAT, AND THE MONEY TO KEEP IT.
//
// Ten thousand coin is TEN TIMES this village's entire circulation. Minting it
// would not make somebody rich; it would make every price, wage, debt and theft
// in the world meaningless, and the first law would become a comment.
//
// So it came from outside, with its origin on the record - which is not an
// excuse but an answer. The first law forbids coin appearing from nowhere
// INSIDE the village; it has never said the village is the only place money
// exists. What these tests hold down is that the distinction stays REAL: the
// law must still catch a genuine leak with an endowment sitting in the world,
// or the most valuable check in this project has quietly become decoration.
//
// Run: node --no-warnings --test test/seat.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import {
  ENDOWMENT,
  MONEY_CANNOT_BUY,
  declaredInflow,
  endow,
  inflowsOf,
  retainersOf,
  seatOf,
  takeSeat,
  weeklyUpkeep,
  whatItBuys,
} from '../src/world/seat.ts';
import { skillFrom } from '../src/world/skill.ts';

function village(seed = 11) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

const purses = (db: ReturnType<typeof openDb>) =>
  one<{ s: number }>(db, 'SELECT SUM(coin) AS s FROM characters')?.s ?? 0;

// ---------------------------------------------------------------------------
// Where the money came from
// ---------------------------------------------------------------------------

test('an endowment is recorded with an origin, not conjured', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const before = purses(db);

  endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside the parish', tick: 0 });

  assert.equal(purses(db), before + ENDOWMENT);
  assert.equal(declaredInflow(db), ENDOWMENT, 'and it is declared, to the coin');
  const rows = inflowsOf(db, her.id);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].origin.length > 0, 'money with no stated origin is counterfeit with extra steps');
});

test('the same endowment cannot be taken twice', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside', tick: 0 });
  const again = endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside', tick: 4 });
  assert.equal(again, 0);
  assert.equal(declaredInflow(db), ENDOWMENT);
});

test('the first law still holds exactly, with ten thousand coin in the world', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const opening = purses(db) + (one<{ t: number }>(db, 'SELECT treasury AS t FROM world WHERE id = 1')?.t ?? 0);

  endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside', tick: 0 });
  const closing = purses(db) + (one<{ t: number }>(db, 'SELECT treasury AS t FROM world WHERE id = 1')?.t ?? 0);

  assert.equal(
    Math.round((closing - (opening + declaredInflow(db))) * 10) / 10,
    0,
    'declared inflow accounts for it precisely',
  );
});

test('and it still catches a real leak', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const opening = purses(db);
  endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside', tick: 0 });

  // Fifty coin from nowhere, with nothing to account for it.
  run(db, 'UPDATE characters SET coin = coin + 50 WHERE id = ?', her.id);
  assert.equal(
    Math.round((purses(db) - (opening + declaredInflow(db))) * 10) / 10,
    50,
    'if an endowment could hide a leak, the most valuable check in this project ' +
      'would quietly have become decoration',
  );
});

// ---------------------------------------------------------------------------
// The seat
// ---------------------------------------------------------------------------

test('a seat is a position, and the village can see whose it is', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const manor = w.places().find((p) => p.kind === 'manor');
  assert.ok(manor, 'the seed should contain a seat to take');
  if (!manor) return;
  assert.equal(manor.ownerId, null, 'and it starts as nobody’s');

  takeSeat(db, { id: 'seat_1', placeId: manor.id, holderId: her.id, name: manor.name, tick: 0 });

  assert.equal(seatOf(db, her.id)?.placeId, manor.id);
  assert.equal(
    new World(db).place(manor.id)?.ownerId,
    her.id,
    'it changes hands through places.owner_id like any other property',
  );
});

test('a seat is a running cost, not a purchase', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const manor = w.places().find((p) => p.kind === 'manor');
  if (!manor) return;
  takeSeat(db, { id: 'seat_1', placeId: manor.id, holderId: her.id, name: manor.name, tick: 0 });
  assert.ok(weeklyUpkeep(db, her.id) > 0, 'the roof, the fires, the table people expect to be laid');
});

test('retainers have to be hired like anybody else', () => {
  const { db, world: w } = village();
  const her = w.livingCharacters()[4];
  const manor = w.places().find((p) => p.kind === 'manor');
  if (!manor) return;
  takeSeat(db, { id: 'seat_1', placeId: manor.id, holderId: her.id, name: manor.name, tick: 0 });
  endow(db, { id: 'inf_1', characterId: her.id, coin: ENDOWMENT, origin: 'outside', tick: 0 });

  assert.equal(
    retainersOf(db, her.id).length,
    0,
    'ten thousand coin does not come with people; every one of them is an agreement ' +
      'that two parties had to reach',
  );
});

// ---------------------------------------------------------------------------
// What it cannot do
// ---------------------------------------------------------------------------

test('money buys her out of scarcity and out of nothing else', () => {
  const listed = whatItBuys();
  assert.ok(listed.can.length > 0);
  assert.deepEqual(listed.cannot, MONEY_CANNOT_BUY.map((m) => m.what));

  for (const m of MONEY_CANNOT_BUY) {
    assert.ok(m.why.length > 20, `"${m.what}" needs a reason, or it is a house rule rather than physics`);
  }
});

test('no purse shortens a trade', () => {
  // Stated here because it is the clearest of them: skill comes from shifts and
  // there is no argument from money anywhere in the function that produces it.
  assert.equal(skillFrom(0, 'smithing'), 0);
  assert.ok(
    skillFrom(190, 'smithing') > skillFrom(60, 'smithing'),
    'the only thing that moves it is having done it',
  );
});
