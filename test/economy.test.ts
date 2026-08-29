// The monetary constitution, as an executable check.
//
//   No coin comes from nothing. Every coin that moves has a payer.
//
// Three acts are allowed to destroy coin, because they pay for stone and iron
// and craftsmen from outside the village: improving a building, founding an
// institution, and public works. Nothing else may destroy coin, and NOTHING may
// create it.
//
// This test exists because the economy was quietly minting money for weeks. A
// sale at a place with no owner credited the seller from a purse that did not
// exist, and twelve such sales conjured fifteen coin out of the woods. That is
// invisible in a log and obvious in a total, so we take totals.
//
// Run: node --test test/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';
import {
  FOOD_DAYS,
  OFFICE_STIPEND,
  REFERENCE_PRICE,
  WEEKLY_DUES,
  amountDue,
  costPerDayFed,
  customaryWage,
  duesCover,
} from '../src/world/wages.ts';

/**
 * Every coin the world holds: in purses, in the common purse, and in escrow.
 *
 * The third one is new and it matters. Public works used to DESTROY the coin
 * they cost, so taxation could only ever shrink the money supply and over two
 * hundred days the village deflated to nothing. Now the treasury funds a
 * commission and the commission pays it out as wages and materials - so while
 * the work is under way, real money is sitting in a fund that is neither a
 * purse nor the treasury. It has not left the world, and a total that does not
 * count it reports a leak that is not there.
 */
function totalCoin(db: ReturnType<typeof openDb>): number {
  const purses = one<{ s: number | null }>(db, 'SELECT SUM(coin) AS s FROM characters');
  const parish = one<{ treasury: number }>(db, 'SELECT treasury FROM world WHERE id = 1');
  const escrow = one<{ s: number | null }>(
    db,
    'SELECT SUM(fund) AS s FROM commissions WHERE closed_tick IS NULL',
  );
  return (purses?.s ?? 0) + (parish?.treasury ?? 0) + (escrow?.s ?? 0);
}

/**
 * Money that legitimately entered from outside the village.
 *
 * The first law forbids coin appearing from nowhere INSIDE the village. It has
 * never said the village is the only place money exists - somebody arriving
 * from a city with a fortune is not counterfeiting, and their arrival is a real
 * economic event with a date and a cause. `inflows` records every one, so this
 * total can be subtracted exactly, the way declared burns are, and the law
 * still catches a genuine leak.
 *
 * If this is ever used to paper over a leak, the most valuable check in this
 * project quietly becomes decoration.
 */
function declaredInflows(db: ReturnType<typeof openDb>): number {
  try {
    return one<{ s: number | null }>(db, 'SELECT SUM(coin) AS s FROM inflows')?.s ?? 0;
  } catch {
    // No inflows table yet in a world that has never had one.
    return 0;
  }
}

/** What the declared burns took out, read back from the events they emitted. */
function declaredBurns(db: ReturnType<typeof openDb>): number {
  const rows = all<{ payload: string }>(
    db,
    "SELECT payload FROM events WHERE type IN ('Improved', 'InstitutionFounded', 'PublicWorks')",
  );
  let burned = 0;
  for (const r of rows) {
    try {
      const p = JSON.parse(r.payload) as { coin?: number; cost?: { coin?: number } };
      burned += p.cost?.coin ?? p.coin ?? 0;
    } catch {
      /* an unreadable payload cannot be counted, and the assertion will say so */
    }
  }
  return burned;
}

function freshWorld(seed = 20260827) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

// ---------------------------------------------------------------------------
// The constitution
// ---------------------------------------------------------------------------

test('no coin is created from nothing over a long run', () => {
  const { db, world } = freshWorld();
  const opening = totalCoin(db);
  runDays(world, 30);
  const closing = totalCoin(db);
  const burned = declaredBurns(db);

  // Rounding across thousands of transactions is allowed a little slack; a
  // minting bug is worth whole coins, not tenths.
  const arrived = declaredInflows(db);
  const drift = closing - (opening - burned + arrived);
  assert.ok(
    Math.abs(drift) < 1,
    `coin appeared from nowhere or vanished undeclared: opened ${opening.toFixed(1)}, ` +
      `closed ${closing.toFixed(1)}, declared burns ${burned.toFixed(1)}, ` +
      `declared inflow ${arrived.toFixed(1)}, unexplained ${drift.toFixed(1)}`,
  );
});

test('a sale at a place nobody owns is refused rather than paid from thin air', () => {
  const { db, world } = freshWorld();
  const woods = world.places().find((p) => p.kind === 'forest');
  assert.ok(woods, 'the seed should contain woodland');
  if (!woods) return;
  assert.equal(woods.ownerId, null, 'the woods are meant to be common ground');

  const somebody = world.livingCharacters()[0];
  world.moveCharacter(somebody.id, woods.id);
  world.addStock(somebody.id, 'wood', 5);
  const before = totalCoin(db);

  const intent = world.makeIntent(
    somebody.id,
    'sell',
    { good: 'wood', qty: 2 },
    {
      goalId: null, beliefIds: [], causeEventIds: [], memoryIds: [],
      score: 1, alternatives: [], decidedBy: 'utility', externalReasonRefs: null,
    },
  );
  // Imported lazily so the test reads as a story rather than a wiring diagram.
  const { execute } = world as unknown as { execute?: never };
  void execute;
  const result = (globalThis as never as { __exec?: never }).__exec;
  void result;

  // The engine's own executor, via the module the world came from.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return import('../src/world/engine.ts').then((m) => {
    const res = m.execute(world, intent);
    assert.equal(res.ok, false, 'selling into an ownerless place must be refused');
    assert.equal(totalCoin(db), before, 'a refused sale must not move a single coin');
  });
});

// ---------------------------------------------------------------------------
// The anchor
// ---------------------------------------------------------------------------

test('bread is the cheapest way to stay alive', () => {
  const perDay = Object.keys(FOOD_DAYS).map((g) => ({ good: g, cost: costPerDayFed(g) }));
  const cheapest = perDay.sort((a, b) => a.cost - b.cost)[0];
  assert.equal(cheapest.good, 'bread', `${cheapest.good} undercuts bread, which breaks the anchor`);
  assert.equal(REFERENCE_PRICE.bread, 1, 'bread is the unit the whole table is measured in');
  assert.equal(FOOD_DAYS.bread, 2);
});

test('unskilled work pays about four times subsistence', () => {
  const field = customaryWage('farm');
  const daysFedPerShift = (field / REFERENCE_PRICE.bread) * FOOD_DAYS.bread;
  assert.ok(
    daysFedPerShift >= 3 && daysFedPerShift <= 5,
    `a field shift feeds somebody for ${daysFedPerShift} days; the constitution says about four`,
  );
});

test('skill pays better than no skill, and an office better than a trade', () => {
  assert.ok(customaryWage('bakery') > customaryWage('farm'));
  assert.ok(customaryWage('tavern') > customaryWage('bakery'));
  assert.ok(OFFICE_STIPEND.bailiff > 0);
});

// ---------------------------------------------------------------------------
// The common purse
// ---------------------------------------------------------------------------

test('the parish can actually pay its bailiff', () => {
  // The arithmetic that decided the stipend, kept where it can fail loudly if
  // somebody changes one of the numbers without checking the other.
  const budget = duesCover(30, 'bailiff');
  assert.ok(
    budget.covered,
    `dues of ${budget.weeklyIn}/week cannot carry a stipend of ${budget.weeklyOut}/week; ` +
      'either lower the stipend, raise the dues, or give the parish another revenue',
  );
  assert.equal(WEEKLY_DUES, 0.5);
});

// ---------------------------------------------------------------------------
// Lending
// ---------------------------------------------------------------------------

test('a debt grows while it is owed', () => {
  assert.equal(amountDue(20, 0), 20);
  assert.equal(amountDue(20, 7), 22);
  assert.equal(amountDue(20, 14), 24);
  assert.ok(amountDue(20, 70) > amountDue(20, 7), 'time owed must cost the debtor something');
});
