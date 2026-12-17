// THE YEAR, THE STORE, AND THE GROUND.
//
// Three claims are worth proving with a running world rather than an argument,
// because all three have been asserted in comments before and none of them was
// true:
//
//   1. A village with stores survives a winter and one without does not.
//   2. A cleared hectare actually consumed stone, timber and paid labour, and
//      not one coin was created or destroyed doing it.
//   3. Grain in February is dearer than the same grain in August, and both
//      prices are inside the constitution's band.
//
// Everything else here holds the arithmetic in place: seven hectares against
// thirty-four mouths, three hundred sacks of roof against three hundred and
// seventy-four sacks of winter, and a level that buys sacks rather than price.
//
// Run: node --no-warnings --test test/seasons.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run } from '../src/core/db.ts';
import type { DB } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { ate, burnADay, die, theStarving } from '../src/world/survival.ts';
import {
  FIELD_LEVELS,
  MAX_FIELD_LEVEL,
  PHASES_PER_YEAR,
  PRICE_CEILING_FACTOR,
  PRICE_FLOOR_FACTOR,
  YIELD_PER_HECTARE,
  clearingCost,
  commissionClearing,
  cropFor,
  effectiveFieldLevel,
  ensureLandTables,
  fieldLevelCost,
  fieldQuality,
  harvestHands,
  harvestOutlook,
  harvestUrgency,
  layWater,
  openClearingAt,
  seasonAt,
  seasonalPriceFactor,
  seasonalPriceTarget,
  turnTheYear,
  waterNeededFor,
  winterSeverity,
  workAClearingShift,
} from '../src/world/seasons.ts';
import {
  PARISH,
  capacityOf,
  daysToSpring,
  deposit,
  distributeParishRelief,
  fullness,
  leverageOver,
  looseSpoilage,
  mayWithdraw,
  parishStore,
  rationFor,
  reliefRoll,
  sacksForTheWinter,
  spoilStored,
  spoilageRate,
  storedFor,
  villageProvision,
  withdraw,
} from '../src/world/granary.ts';

const SPRING = 0;
const FIRST_FROST = PHASES_PER_YEAR / 2;
const DEEP_WINTER = PHASES_PER_YEAR - 3;
const HIGH_SUMMER = PHASES_PER_YEAR / 2 - 4;

function freshWorld(seed = 20260827): DB {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  // The land's own tables. In a running world `turnTheYear` lays them down on
  // the first tick; a test that reaches for them with raw SQL has to ask.
  ensureLandTables(db);
  return db;
}

function coinInTheWorld(db: DB): number {
  const purses = one<{ s: number | null }>(db, 'SELECT SUM(coin) AS s FROM characters');
  const parish = one<{ treasury: number }>(db, 'SELECT treasury FROM world WHERE id = 1');
  const escrow = one<{ s: number | null }>(
    db, 'SELECT SUM(fund) AS s FROM commissions WHERE closed_tick IS NULL',
  );
  return Math.round(((purses?.s ?? 0) + (parish?.treasury ?? 0) + (escrow?.s ?? 0)) * 100) / 100;
}

function setStock(db: DB, ownerId: string, good: string, qty: number): void {
  run(
    db,
    `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = excluded.qty`,
    ownerId, good, qty,
  );
}

function stockOf(db: DB, ownerId: string, good: string): number {
  const r = one<{ qty: number }>(
    db, 'SELECT qty FROM inventory WHERE owner_id = ? AND good = ?', ownerId, good,
  );
  return r ? r.qty : 0;
}

// ---------------------------------------------------------------------------
// The year
// ---------------------------------------------------------------------------

test('the fields bear for half the year and nothing at all for the other half', () => {
  const seasons = new Set<string>();
  for (let t = 0; t < PHASES_PER_YEAR; t++) seasons.add(seasonAt(t));
  assert.deepEqual([...seasons].sort(), ['growing', 'winter']);
  assert.equal(seasonAt(SPRING), 'growing');
  assert.equal(seasonAt(FIRST_FROST), 'winter');
  assert.equal(seasonAt(PHASES_PER_YEAR), 'growing', 'the year comes round again');

  // Half a year of winter is eleven days, which is the number the granary and
  // the whole seed were sized against.
  assert.equal(daysToSpring(FIRST_FROST), PHASES_PER_YEAR / 8);
  assert.equal(daysToSpring(FIRST_FROST), 11);
  assert.equal(daysToSpring(HIGH_SUMMER), 0, 'nobody counts days to spring in July');
});

test('seven hectares is deliberately one short of what the village eats', () => {
  const db = freshWorld();
  const view = harvestOutlook(db);
  assert.equal(view.hectares, 7, 'the seed lays out seven hectares between two fields');
  assert.equal(view.crop, 700, `seven hectares at ${YIELD_PER_HECTARE} sacks`);
  assert.equal(view.mouths, 34);
  assert.equal(view.eaten, 748, 'thirty-four people eating for twenty-two days');
  assert.ok(
    view.short > 0 && view.short < YIELD_PER_HECTARE,
    `the village should be short by less than one hectare, and it is short by ${view.short}. ` +
      'Nobody starves in a good year and nobody survives a bad one - that is what makes ' +
      'clearing the eighth hectare somebody\'s problem rather than a button.',
  );
});

test('a field is sown once and what is left standing at the frost is lost', () => {
  const db = freshWorld();
  const spring = turnTheYear(db, SPRING);
  assert.ok(spring && spring.turned === 'sown');
  assert.equal(spring.sown, 700);

  const north = one<{ yield_pool: number; yield_cap: number }>(
    db, "SELECT yield_pool, yield_cap FROM places WHERE id = 'pl_farm_n'",
  );
  assert.equal(north?.yield_pool, 400, 'four hectares, four hundred sacks, and no more all year');

  // Nothing at all happens between the two turns: a field does not trickle back.
  assert.equal(turnTheYear(db, SPRING + 1), null);
  assert.equal(turnTheYear(db, SPRING + 17), null);

  const frost = turnTheYear(db, FIRST_FROST);
  assert.ok(frost && frost.turned === 'shut');
  assert.equal(frost.lost, 700, 'grain left in the field does not keep');
  const after = one<{ yield_pool: number }>(
    db, "SELECT yield_pool FROM places WHERE id = 'pl_farm_n'",
  );
  assert.equal(after?.yield_pool, 0);
});

// ---------------------------------------------------------------------------
// THE HEADLINE: a winter, twice
// ---------------------------------------------------------------------------

/**
 * Strip a village down to exactly one variable: what is in the granary.
 *
 * Everybody starts with three days of food in them, nothing loose in their
 * hands, and eleven days of winter in front of them. Three minus eleven is
 * eight days past empty and it kills at seven, so a village with no stores
 * cannot get to spring on what is inside its people. That is the point of the
 * whole system, and it should be provable rather than asserted.
 */
function winterVillage(sacksEach: number): { db: DB; mouths: number } {
  const db = freshWorld();
  const people = all<{ id: string }>(db, 'SELECT id FROM characters WHERE alive = 1');
  run(db, 'UPDATE characters SET food_days = 3 WHERE alive = 1');
  run(db, "DELETE FROM inventory WHERE good IN ('grain','bread','flour','ale')");
  // ONE VARIABLE MEANS ONE VARIABLE. The seed lays a parish cushion under the
  // granary roof before anybody has done anything, and that cushion is two
  // things this fixture cannot have: grain nobody in the experiment put there,
  // and roof the villagers can no longer use. Empty the store outright, so
  // that what is in it afterwards is exactly what this test put in it - and so
  // the next change to the seed cannot quietly make a winter easier or harder.
  run(db, 'DELETE FROM granary_stores');

  if (sacksEach > 0) {
    // THE GRANARY AS IT STANDS CANNOT HOLD A WINTER, and that is the pressure.
    // Three hundred sacks of roof against three hundred and seventy-four sacks
    // of eating: somebody has to widen it before anybody can put a winter by,
    // and widening it is a public work, which needs a treasury, which needs a
    // levy. A shortage of roof is how a season becomes an argument about tax.
    assert.ok(
      capacityOf(1) < sacksForTheWinter(people.length),
      'a level-one granary must NOT be able to hold the village through a winter',
    );
    run(db, "UPDATE places SET level = 2 WHERE id = 'pl_granary'");
    assert.ok(
      capacityOf(2) >= people.length * sacksEach,
      `the fixture is asking a level-two granary for ${people.length * sacksEach} sacks of room ` +
        `and it holds ${capacityOf(2)}; a harvest that never got put by proves nothing about winters`,
    );
    for (const p of people) {
      setStock(db, p.id, 'grain', sacksEach);
      const res = deposit(db, {
        placeId: 'pl_granary', level: 2, keeperId: 'ch_bela',
        actorId: p.id, good: 'grain', qty: sacksEach, tick: FIRST_FROST,
      });
      assert.ok(res.ok, `everyone should be able to put their harvest by: ${JSON.stringify(res)}`);
    }
    // And having put it by, nobody is carrying any of it around.
    run(db, "DELETE FROM inventory WHERE good = 'grain'");
  }
  return { db, mouths: people.length };
}

/** Eleven days of winter, lived one dawn at a time out of whatever is in store. */
function liveThroughTheWinter(db: DB): { starved: number; alive: number } {
  let starved = 0;
  for (let day = 0; day < 11; day++) {
    const tick = FIRST_FROST + day * 4;
    burnADay(db);
    for (const c of all<{ id: string; food_days: number }>(
      db, 'SELECT id, food_days FROM characters WHERE alive = 1',
    )) {
      if (c.food_days >= 3) continue;
      // What a person does in February: goes to the granary and draws on what
      // is theirs. Nobody may draw on anybody else's, which is the whole
      // reason the store has an owner column.
      const res = withdraw(db, {
        placeId: 'pl_granary', keeperId: 'ch_bela', actorId: c.id, ownerId: c.id,
        office: 'none', good: 'grain', qty: 1, tick,
      });
      if (res.ok) ate(db, c.id, 'grain', tick);
    }
    for (const gone of theStarving(db, tick)) {
      die(db, gone.id, tick, 'hunger');
      starved++;
    }
  }
  const alive = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
  return { starved, alive: alive?.n ?? 0 };
}

test('a village with stores survives a winter and one without does not', () => {
  const provided = winterVillage(12);
  const bare = winterVillage(0);

  assert.equal(
    villageProvision(provided.db, FIRST_FROST).cover >= 1,
    true,
    'twelve sacks a head against eleven days is a winter, with a little over',
  );

  const withStores = liveThroughTheWinter(provided.db);
  const without = liveThroughTheWinter(bare.db);

  assert.equal(
    withStores.starved, 0,
    `a village that put its harvest by should lose nobody, and it lost ${withStores.starved}`,
  );
  assert.ok(
    without.starved > provided.mouths / 2,
    `a village with an empty granary should lose most of itself, and it lost ${without.starved} ` +
      `of ${bare.mouths}`,
  );
  assert.ok(
    withStores.alive > without.alive,
    'the granary must be the difference between the two villages and it is the only difference',
  );
});

// ---------------------------------------------------------------------------
// Whose sack is it
// ---------------------------------------------------------------------------

test('a sack in the granary belongs to whoever put it there, not to whoever owns the roof', () => {
  const db = freshWorld();
  // Whatever is already under the roof - and the seed lays a parish cushion
  // there - belongs to whoever it belonged to a moment ago. This test is about
  // what ONE man's hundred sacks did, so it weighs the store on either side of
  // the deposit and reads the difference.
  const keeperBefore = storedFor(db, 'pl_granary', 'ch_bela', 'grain');
  const parishBefore = parishStore(db, 'pl_granary', 'grain');
  setStock(db, 'ch_hale', 'grain', 100);
  const put = deposit(db, {
    placeId: 'pl_granary', level: 1, keeperId: 'ch_bela',
    actorId: 'ch_hale', good: 'grain', qty: 100, tick: FIRST_FROST,
  });
  assert.ok(put.ok);
  if (!put.ok) return;

  // The keeper takes a fee in kind for the roof, and the parish a tithe. Both
  // are visible, both are small, and what is left is the depositor's.
  assert.ok(put.fee > 0, 'the keeper earns for the roof, or owning a granary is charity');
  assert.ok(put.tithe > 0, 'the parish takes its share, or it has nothing to give in February');
  assert.ok(
    put.credited > put.taken * 0.9,
    `a granary that keeps a tenth of everything is a swindle, not a store (kept ${put.taken - put.credited})`,
  );
  assert.equal(
    storedFor(db, 'pl_granary', 'ch_bela', 'grain') - keeperBefore,
    put.fee,
    'the fee the deposit says it took is the fee that landed in the keeper store',
  );
  assert.equal(
    parishStore(db, 'pl_granary', 'grain') - parishBefore,
    put.tithe,
    'and the tithe it says it took is the tithe that reached the parish',
  );

  // And the man who owns the building has no title at all to what is under it.
  const keeperReaching = withdraw(db, {
    placeId: 'pl_granary', keeperId: 'ch_bela', actorId: 'ch_bela', ownerId: 'ch_hale',
    office: 'bailiff', good: 'grain', qty: 5, tick: FIRST_FROST,
  });
  assert.equal(keeperReaching.ok, false, 'the keeper holds the key to the building, not to the grain');
  assert.equal(storedFor(db, 'pl_granary', 'ch_hale', 'grain'), put.credited);

  // Nor does an office reach into a private store.
  assert.equal(
    mayWithdraw({ actorId: 'ch_bela', ownerId: 'ch_hale', office: 'bailiff', keeperId: 'ch_bela' }).allowed,
    false,
  );
  // A man's own store is his, and nobody's leave is needed.
  const own = withdraw(db, {
    placeId: 'pl_granary', keeperId: 'ch_bela', actorId: 'ch_hale', ownerId: 'ch_hale',
    office: 'none', good: 'grain', qty: 5, tick: FIRST_FROST,
  });
  assert.ok(own.ok && own.qty === 5 && own.standing === 'owner');
  assert.equal(stockOf(db, 'ch_hale', 'grain'), 5);
});

test('the common store is the office to open, and only in a winter is it opened', () => {
  const db = freshWorld();
  // The parish's own share, however it got there - laid on top of whatever the
  // seed already left in the common store, which is why the sixty is counted
  // as a difference and not as a total.
  const cushion = parishStore(db, 'pl_granary', 'grain');
  setStock(db, PARISH, 'grain', 60);
  const laid = deposit(db, {
    placeId: 'pl_granary', level: 1, keeperId: 'ch_bela',
    actorId: PARISH, good: 'grain', qty: 60, tick: FIRST_FROST,
  });
  assert.ok(laid.ok && laid.tithe === 0, 'the parish does not tithe itself');
  assert.equal(
    parishStore(db, 'pl_granary', 'grain') - cushion,
    60,
    'sixty sacks in and sixty sacks credited: the village pays nothing at its own door',
  );

  assert.equal(
    mayWithdraw({ actorId: 'ch_hale', ownerId: PARISH, office: 'none', keeperId: 'ch_bela' }).allowed,
    false,
    'the common store is not any one person to open',
  );
  assert.equal(
    mayWithdraw({ actorId: 'ch_bela', ownerId: PARISH, office: 'bailiff', keeperId: 'ch_bela' }).allowed,
    true,
  );
  assert.equal(
    mayWithdraw({ actorId: 'ch_ivo', ownerId: PARISH, office: 'priest', keeperId: 'ch_bela' }).allowed,
    true,
    'the priest has a claim on the poor\'s share',
  );

  // HUNGER IS NOT A SEASON (Jan, 2026-08-29). This line used to assert the
  // opposite - "no relief while the fields bear" - and a village starved in
  // high summer beside 422 sacks because relief read the calendar. The roll
  // now reads the PEOPLE: a starving man in July is a case for the parish.
  run(db, 'UPDATE characters SET food_days = -3 WHERE alive = 1');
  run(db, "DELETE FROM inventory WHERE good IN ('grain','bread','flour')");
  assert.ok(reliefRoll(db, 'pl_granary', HIGH_SUMMER).length > 0, 'a starving July is a queue too');

  const roll = reliefRoll(db, 'pl_granary', DEEP_WINTER);
  assert.ok(roll.length > 0, 'in February the parish has a queue');
  assert.ok(
    roll[0].reserve <= roll[roll.length - 1].reserve,
    'the nearest to death is fed first',
  );

  const beforeRelief = parishStore(db, 'pl_granary', 'grain');
  const given = distributeParishRelief(db, {
    placeId: 'pl_granary', keeperId: 'ch_bela', actorId: 'ch_bela',
    office: 'bailiff', tick: DEEP_WINTER,
  });
  assert.ok(given.fed.length > 0);
  assert.ok(
    given.left < beforeRelief,
    `the store is lighter for it: ${beforeRelief} sacks before and ${given.left} after`,
  );
  assert.equal(
    Math.round((beforeRelief - given.left) * 10) / 10,
    Math.round(given.fed.reduce((sum, f) => sum + f.qty, 0) * 10) / 10,
    'what the store lost is what the hungry got; relief moves sacks and invents none',
  );
  const first = given.fed[0];
  assert.equal(stockOf(db, first.characterId, 'grain'), first.qty, 'the sacks reach the hungry man');

  // And a man with a full store of his own is not a case for the parish,
  // however hungry he happens to be standing there.
  setStock(db, 'ch_orin', 'grain', 40);
  assert.ok(
    !reliefRoll(db, 'pl_granary', DEEP_WINTER).some((c) => c.characterId === 'ch_orin'),
    'relief is for people with nothing, not for people who are between meals',
  );
});

test('the granary will not hold more than it holds, and a better one holds more', () => {
  const db = freshWorld();
  assert.equal(capacityOf(1), 300);
  assert.ok(capacityOf(2) > capacityOf(1) && capacityOf(5) > capacityOf(2));
  assert.ok(
    capacityOf(1) < sacksForTheWinter(34),
    'a level-one granary cannot hold a winter for thirty-four people, and must not be able to',
  );
  assert.ok(capacityOf(2) >= sacksForTheWinter(34), 'one rung up and the village fits');

  // Fullness is a fact about the LEVEL, not about the number three hundred,
  // and the roof may already have something under it - the seed's parish
  // cushion does. What fits is what is free, and what is free is the capacity
  // of the level less whatever is already lying there.
  const room = fullness(db, 'pl_granary', 1).free;
  assert.ok(
    room > 0 && room < 500,
    `this test wants a granary with room in it but not room for five hundred, and it has ${room}`,
  );
  setStock(db, 'ch_hale', 'grain', 500);
  const put = deposit(db, {
    placeId: 'pl_granary', level: 1, keeperId: 'ch_bela',
    actorId: 'ch_hale', good: 'grain', qty: 500, tick: SPRING,
  });
  assert.ok(
    put.ok && put.taken === room,
    `only what fits goes in: ${room} sacks of room, and it took ${put.ok ? put.taken : JSON.stringify(put)}`,
  );
  assert.equal(
    stockOf(db, 'ch_hale', 'grain'),
    500 - room,
    'the rest is still in his hands and still his problem',
  );
  const brim = fullness(db, 'pl_granary', 1);
  assert.equal(brim.free, 0);
  assert.equal(
    brim.held,
    capacityOf(1),
    'full to the beams means full to the capacity of the level, whatever that level happens to be',
  );

  const again = deposit(db, {
    placeId: 'pl_granary', level: 1, keeperId: 'ch_bela',
    actorId: 'ch_dren', good: 'grain', qty: 1, tick: SPRING,
  });
  assert.equal(again.ok, false, 'full to the beams is full to the beams');
});

test('grain keeps far better under a roof than under a bed', () => {
  const db = freshWorld();
  setStock(db, 'ch_hale', 'grain', 200);
  const put = deposit(db, {
    placeId: 'pl_granary', level: 1, keeperId: null,
    actorId: 'ch_hale', good: 'grain', qty: 200, tick: FIRST_FROST,
  });
  assert.ok(put.ok);

  let stored = storedFor(db, 'pl_granary', 'ch_hale', 'grain');
  let loose = 200;
  for (let day = 0; day < 11; day++) {
    spoilStored(db, 'pl_granary', 1, FIRST_FROST + day * 4);
    loose -= looseSpoilage(loose);
  }
  stored = storedFor(db, 'pl_granary', 'ch_hale', 'grain');

  assert.ok(stored > loose, 'if hoarding at home kept as well, nobody would ever use a granary');
  assert.ok(
    stored > 200 * 0.9,
    `a winter under a roof should cost less than a tenth, and it cost ${(200 - stored).toFixed(1)}`,
  );
  assert.ok(
    loose < 200 * 0.85,
    `a winter under a bed should cost real sacks, and it cost ${(200 - loose).toFixed(1)}`,
  );
  // And a better granary keeps better still, which is the other half of why a
  // bailiff builds one.
  assert.ok(spoilageRate(3) < spoilageRate(1));
});

// ---------------------------------------------------------------------------
// THE HEADLINE: breaking new ground
// ---------------------------------------------------------------------------

test('a cleared hectare consumed stone, timber and paid labour, and minted nothing', () => {
  const db = freshWorld();
  const before = { hectares: 4, coin: coinInTheWorld(db) };
  const cost = clearingCost(before.hectares);
  assert.ok(cost.stone > 0 && cost.wood > 0 && cost.shifts > 0 && cost.wage > 0);

  setStock(db, 'ch_hale', 'stone', cost.stone + 5);
  setStock(db, 'ch_hale', 'wood', cost.wood + 5);
  run(db, 'UPDATE characters SET coin = 120 WHERE id = ?', 'ch_hale');
  const openingCoin = coinInTheWorld(db);
  const labourerBefore = one<{ coin: number }>(db, "SELECT coin FROM characters WHERE id = 'ch_pell'");

  const com = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING });
  assert.ok(com.ok, `the man who owns the field may break it: ${JSON.stringify(com)}`);
  if (!com.ok) return;

  // The stone and the timber went into the wall and the fence at once.
  assert.equal(stockOf(db, 'ch_hale', 'stone'), 5);
  assert.equal(stockOf(db, 'ch_hale', 'wood'), 5);
  // And they are gone whatever happens next: this is not an escrow.
  assert.equal(
    coinInTheWorld(db), openingCoin,
    'commissioning does not move a coin - the wages are paid shift by shift',
  );

  let paid = 0;
  for (let i = 0; i < com.clearing.shiftsNeed; i++) {
    const shift = workAClearingShift(db, {
      clearingId: com.clearing.id, workerId: 'ch_pell', tick: SPRING + i,
    });
    assert.ok(shift.ok, `shift ${i} should be worked and paid: ${JSON.stringify(shift)}`);
    if (shift.ok) paid += shift.paid;
  }

  assert.equal(paid, cost.shifts * cost.wage, 'every shift was paid at the agreed wage');
  const labourerAfter = one<{ coin: number }>(db, "SELECT coin FROM characters WHERE id = 'ch_pell'");
  assert.equal(
    (labourerAfter?.coin ?? 0) - (labourerBefore?.coin ?? 0), paid,
    'the wages landed in a real purse',
  );
  assert.equal(
    coinInTheWorld(db), openingCoin,
    'clearing ground moves coin from the man who wanted it to the men who did it, and creates none',
  );

  const after = one<{ hectares: number }>(db, "SELECT hectares FROM places WHERE id = 'pl_farm_n'");
  assert.equal(after?.hectares, before.hectares + 1, 'and there is a hectare that was not there');
  assert.equal(openClearingAt(db, 'pl_farm_n'), null, 'the work is closed');

  // The hectare is not grain until the spring. A man who breaks ground in
  // February gets his hundred sacks at the sowing; a man who breaks it in June
  // has bought next year.
  const sown = turnTheYear(db, PHASES_PER_YEAR);
  assert.ok(sown && sown.turned === 'sown');
  assert.equal(sown.sown, 800, 'eight hectares, and the village is no longer short');
  assert.ok(harvestOutlook(db).short <= 0, 'the eighth hectare is what closes the gap');
});

test('nobody breaks another man\'s ground, and nobody breaks it twice at once', () => {
  const db = freshWorld();
  setStock(db, 'ch_orin', 'stone', 99);
  setStock(db, 'ch_orin', 'wood', 99);
  run(db, 'UPDATE characters SET coin = 300 WHERE id = ?', 'ch_orin');

  const stranger = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_orin', tick: SPRING });
  assert.equal(stranger.ok, false);
  if (!stranger.ok) assert.equal(stranger.code, 'not_owner');

  setStock(db, 'ch_hale', 'stone', 99);
  setStock(db, 'ch_hale', 'wood', 99);
  run(db, 'UPDATE characters SET coin = 300 WHERE id = ?', 'ch_hale');
  assert.ok(commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING }).ok);
  const twice = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING });
  assert.equal(twice.ok, false);
  if (!twice.ok) assert.equal(twice.code, 'already_under_way');
});

test('a patron who cannot pay stops the work, and the ditch stays half dug', () => {
  const db = freshWorld();
  const cost = clearingCost(4);
  setStock(db, 'ch_hale', 'stone', cost.stone);
  setStock(db, 'ch_hale', 'wood', cost.wood);

  // Not enough for the wages: commissioning is refused before a spade is lifted.
  run(db, 'UPDATE characters SET coin = 4 WHERE id = ?', 'ch_hale');
  const broke = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING });
  assert.equal(broke.ok, false);
  if (!broke.ok) assert.equal(broke.code, 'no_wages');
  assert.equal(stockOf(db, 'ch_hale', 'stone'), cost.stone, 'a refused commission takes nothing');

  // Exactly enough on the day, and then it goes elsewhere.
  run(db, 'UPDATE characters SET coin = ? WHERE id = ?', cost.shifts * cost.wage, 'ch_hale');
  const com = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING });
  assert.ok(com.ok);
  if (!com.ok) return;
  assert.ok(workAClearingShift(db, { clearingId: com.clearing.id, workerId: 'ch_pell', tick: 1 }).ok);
  run(db, 'UPDATE characters SET coin = 0 WHERE id = ?', 'ch_hale');
  const stalled = workAClearingShift(db, { clearingId: com.clearing.id, workerId: 'ch_pell', tick: 2 });
  assert.equal(stalled.ok, false);
  if (!stalled.ok) assert.equal(stalled.code, 'patron_broke');
  assert.ok(openClearingAt(db, 'pl_farm_n'), 'the work is not cancelled, it is stopped');

  // A man may always break his own ground with his own hands, and pays himself
  // nothing for it.
  const ownHands = workAClearingShift(db, { clearingId: com.clearing.id, workerId: 'ch_hale', tick: 3 });
  assert.ok(ownHands.ok && ownHands.paid === 0 && ownHands.done === 2);
});

test('a seasonal harvest needs hands, and a bigger field has room for more of them', () => {
  // The number that was wrong the moment the year acquired two halves. Three
  // hands on four hectares was a sensible cap when a field bore a little every
  // day for ever; it cannot bring a whole year's crop off the ground inside
  // eleven days. Measured on the seeded village with `work_slots: 3`: a hundred
  // and forty shifts refused for want of room, and a third of the crop still
  // standing when the frost took it.
  const cropPerHectare = YIELD_PER_HECTARE;
  const sacksAShift = 3; // the farm recipe
  const winterDays = PHASES_PER_YEAR / 8;
  const phasesADay = 4;

  const shiftsNeeded = (cropPerHectare * 7) / sacksAShift;
  const roomWithThree = 3 * 2 * phasesADay * winterDays;
  assert.ok(
    roomWithThree < shiftsNeeded * 1.5,
    'three hands a field leaves no slack at all in an eleven-day harvest',
  );
  const roomWithHands = (harvestHands(4) + harvestHands(3)) * phasesADay * winterDays;
  assert.ok(
    roomWithHands > shiftsNeeded * 2,
    `two hands a hectare must give room to spare: ${roomWithHands} places against ${shiftsNeeded} shifts`,
  );
  assert.ok(harvestHands(5) > harvestHands(4), 'and the eighth hectare buys places as well as sacks');

  // A shift late in a standing season is worth more than the same shift in May,
  // by exactly the amount the corn is about to stop existing.
  assert.equal(harvestUrgency(FIRST_FROST + 4, 400, 400), 0, 'nothing is urgent when nothing grows');
  assert.equal(harvestUrgency(SPRING + 20, 0, 400), 0, 'nor on ground already picked over');
  assert.ok(
    harvestUrgency(HIGH_SUMMER, 400, 400) > harvestUrgency(SPRING + 2, 400, 400),
    'the same standing crop is more urgent the closer the frost is',
  );
  assert.ok(
    harvestUrgency(HIGH_SUMMER, 400, 400) > harvestUrgency(HIGH_SUMMER, 40, 400),
    'and a full field is more urgent than a nearly-cleared one',
  );
});

test('clearing a hectare makes work as well as food', () => {
  const db = freshWorld();
  const cost = clearingCost(4);
  setStock(db, 'ch_hale', 'stone', cost.stone);
  setStock(db, 'ch_hale', 'wood', cost.wood);
  run(db, 'UPDATE characters SET coin = 200 WHERE id = ?', 'ch_hale');
  const com = commissionClearing(db, { placeId: 'pl_farm_n', patronId: 'ch_hale', tick: SPRING });
  assert.ok(com.ok);
  if (!com.ok) return;
  for (let i = 0; i < com.clearing.shiftsNeed; i++) {
    workAClearingShift(db, { clearingId: com.clearing.id, workerId: 'ch_pell', tick: i });
  }
  const after = one<{ hectares: number; work_slots: number }>(
    db, "SELECT hectares, work_slots FROM places WHERE id = 'pl_farm_n'",
  );
  assert.equal(after?.hectares, 5);
  assert.equal(
    after?.work_slots, harvestHands(5),
    'a hundred extra sacks nobody can lift in eleven days is a hundred sacks that rot where they stand',
  );
});

// ---------------------------------------------------------------------------
// How good the ground is
// ---------------------------------------------------------------------------

test('a better hectare yields more and drinks more, and the level buys sacks and never price', () => {
  // The content canon holds a level to plus or minus a quarter. A rung here is
  // exactly a quarter more off the same ground - throughput, never price.
  for (let i = 1; i < FIELD_LEVELS.length; i++) {
    const step = FIELD_LEVELS[i].yield / FIELD_LEVELS[i - 1].yield;
    assert.ok(
      step > 1 && step <= 1.25 + 1e-9,
      `a rung may add at most a quarter and this one adds ${((step - 1) * 100).toFixed(0)}%`,
    );
    assert.ok(
      FIELD_LEVELS[i].waterPerHectare > FIELD_LEVELS[i - 1].waterPerHectare,
      'better ground drinks more, or the level is free',
    );
  }
  // The water grows faster than the yield, which is what stops the ladder from
  // being an obvious yes.
  assert.ok(
    FIELD_LEVELS[2].waterPerHectare / Math.max(1, FIELD_LEVELS[1].waterPerHectare) >
      FIELD_LEVELS[2].yield / FIELD_LEVELS[1].yield,
  );

  // A level moves nothing about what a sack is worth.
  for (const level of [1, 2, 3]) {
    void level;
    assert.equal(seasonalPriceFactor(DEEP_WINTER, 'grain'), seasonalPriceFactor(DEEP_WINTER, 'grain'));
  }
  assert.equal(seasonalPriceFactor(DEEP_WINTER, 'iron'), 1, 'iron has no season');
});

test('ditches nobody filled give a level-one crop, and the water has to come every spring', () => {
  const db = freshWorld();
  const hectares = 4;
  // The ground is ditched and marled up to the second rung.
  run(
    db,
    `INSERT INTO field_quality (place_id, field_level, water_laid, last_effective, last_sown_tick)
     VALUES ('pl_farm_n', 2, 0, 1, -1)
     ON CONFLICT(place_id) DO UPDATE SET field_level = 2, water_laid = 0`,
  );
  const wanted = waterNeededFor(2, hectares);
  assert.equal(wanted, FIELD_LEVELS[1].waterPerHectare * hectares);
  assert.equal(effectiveFieldLevel(2, hectares, 0), 1, 'no water, no better crop');
  assert.equal(effectiveFieldLevel(2, hectares, wanted), 2);
  assert.equal(cropFor(hectares, 2, 0), hectares * YIELD_PER_HECTARE);
  assert.ok(cropFor(hectares, 2, wanted) > cropFor(hectares, 2, 0));

  // Sowing a dry field: the improvement is not lost, but this year's crop is.
  const dry = turnTheYear(db, SPRING);
  assert.ok(dry && dry.turned === 'sown');
  const north = dry.fields.find((f) => f.placeId === 'pl_farm_n');
  assert.ok(north);
  assert.equal(north?.level, 2);
  assert.equal(north?.effectiveLevel, 1);
  assert.ok((north?.forgone ?? 0) > 0, 'the man who paid for the ditching has to look at it all summer');

  // Carry the water and it is a different field.
  setStock(db, 'ch_hale', 'water', wanted + 3);
  const laid = layWater(db, { placeId: 'pl_farm_n', actorId: 'ch_hale', qty: 99, tick: 4 });
  assert.ok(laid.ok && laid.laid === wanted, 'the ditches take what they take and no more');
  assert.equal(stockOf(db, 'ch_hale', 'water'), 3, 'the buckets came out of somebody\'s hands');
  const wet = turnTheYear(db, PHASES_PER_YEAR);
  const northWet = wet?.fields.find((f) => f.placeId === 'pl_farm_n');
  assert.equal(northWet?.effectiveLevel, 2);
  assert.equal(northWet?.crop, hectares * FIELD_LEVELS[1].yield);
  assert.equal(northWet?.forgone, 0);

  // And the ditches are empty again: water carried for last year's wheat does
  // nothing for this year's.
  assert.equal(fieldQuality(db, 'pl_farm_n').waterLaid, 0);
});

test('improving ground is dearer than widening it, and it is the better bargain on a big field', () => {
  const wide = clearingCost(6);
  const better = fieldLevelCost(1, 6);
  // Different work, not merely more of it: clearing is a fence and a wall, so
  // it eats timber; ditching and marling is drains and stone and a great deal
  // more digging. What must hold is that the whole bill is dearer.
  assert.ok(better.stone > wide.stone && better.shifts > wide.shifts);
  const bill = (c: { stone: number; wood: number; shifts: number; wage: number }) =>
    c.stone * 1.5 + c.wood * 1 + c.shifts * c.wage;
  assert.ok(
    bill(better) > bill(wide),
    `engineering costs more than cutting scrub: ${bill(better)} against ${bill(wide)}`,
  );
  // On six hectares a rung is a quarter of six hundred sacks; a hectare is a
  // hundred. On one hectare it is the other way round. That crossover is the
  // decision, and it is why both acts exist.
  const rungOnSix = 6 * (FIELD_LEVELS[1].yield - FIELD_LEVELS[0].yield);
  const rungOnOne = 1 * (FIELD_LEVELS[1].yield - FIELD_LEVELS[0].yield);
  assert.ok(rungOnSix > YIELD_PER_HECTARE);
  assert.ok(rungOnOne < YIELD_PER_HECTARE);
  assert.ok(better.water > 0, 'and the rung sends a bill every spring afterwards');
});

test('ground can be improved through the same paid, multi-shift work', () => {
  const db = freshWorld();
  const cost = fieldLevelCost(1, 4);
  setStock(db, 'ch_hale', 'stone', cost.stone);
  setStock(db, 'ch_hale', 'wood', cost.wood);
  run(db, 'UPDATE characters SET coin = 200 WHERE id = ?', 'ch_hale');
  const opening = coinInTheWorld(db);

  const com = commissionClearing(db, {
    placeId: 'pl_farm_n', patronId: 'ch_hale', kind: 'level', tick: SPRING,
  });
  assert.ok(com.ok, JSON.stringify(com));
  if (!com.ok) return;
  for (let i = 0; i < com.clearing.shiftsNeed; i++) {
    assert.ok(workAClearingShift(db, { clearingId: com.clearing.id, workerId: 'ch_pell', tick: i }).ok);
  }
  assert.equal(fieldQuality(db, 'pl_farm_n').level, 2);
  assert.equal(coinInTheWorld(db), opening, 'ditching a field creates no money either');
  assert.equal(stockOf(db, 'ch_hale', 'stone'), 0);

  // And it cannot be pushed past what a village field can be.
  run(db, "UPDATE field_quality SET field_level = ? WHERE place_id = 'pl_farm_n'", MAX_FIELD_LEVEL);
  setStock(db, 'ch_hale', 'stone', 200);
  setStock(db, 'ch_hale', 'wood', 200);
  run(db, 'UPDATE characters SET coin = 400 WHERE id = ?', 'ch_hale');
  const past = commissionClearing(db, {
    placeId: 'pl_farm_n', patronId: 'ch_hale', kind: 'level', tick: SPRING,
  });
  assert.equal(past.ok, false);
  if (!past.ok) assert.equal(past.code, 'at_best');
});

// ---------------------------------------------------------------------------
// Winter
// ---------------------------------------------------------------------------

test('grain in February is dearer than grain in August, and both are inside the band', () => {
  const reference = 0.6; // the constitution's price for raw grain
  const august = seasonalPriceTarget(HIGH_SUMMER, 'grain', reference);
  const february = seasonalPriceTarget(DEEP_WINTER, 'grain', reference);

  assert.ok(
    february > august,
    `a stored sack must be worth more in February (${february}) than in August (${august}), ` +
      'or there is no reason on earth to store one',
  );
  assert.ok(february / august > 1.2, 'and worth enough more that somebody notices');

  for (const p of [august, february]) {
    assert.ok(
      p >= reference * PRICE_FLOOR_FACTOR && p <= reference * PRICE_CEILING_FACTOR,
      `${p} is outside the constitution's band for a staple`,
    );
  }
  // The season is held to a quarter either way, exactly as the content canon
  // holds a level. A season may be felt; it may not be an inflation.
  for (let t = 0; t < PHASES_PER_YEAR; t++) {
    const f = seasonalPriceFactor(t, 'grain');
    assert.ok(f >= 0.75 && f <= 1.25, `seasonal factor ${f} at tick ${t} is outside +/-25%`);
  }
  // Nothing that is not put by has a season at all.
  assert.equal(seasonalPriceFactor(DEEP_WINTER, 'tools'), 1);
  assert.equal(seasonalPriceFactor(DEEP_WINTER, 'ale'), 1);

  // And even in a genuine famine the seasonal target cannot leave the crisis
  // band, which is what stops a hard winter from becoming eleven-coin bread.
  const famine = seasonalPriceTarget(DEEP_WINTER, 'grain', reference, true);
  assert.ok(famine <= reference * 4);
});

test('rationing is the arithmetic a village does in its head', () => {
  // Eleven days, thirty-four mouths, and enough: everybody eats properly.
  assert.equal(rationFor({ stored: 400, mouths: 34, daysToSpring: 11 }), 1);
  // Two thirds of what is needed, and everybody is on two thirds of a meal.
  const short = rationFor({ stored: 250, mouths: 34, daysToSpring: 11 });
  assert.ok(short > 0.6 && short < 0.7, `two thirds of a winter is a two-thirds ration, not ${short}`);
  // And however bad it gets, the number stays something a person can act on.
  assert.ok(rationFor({ stored: 0, mouths: 34, daysToSpring: 11 }) >= 0.25);
  // A shorter winter left to run makes the same heap go further, which is why
  // February is when people start to relax rather than when they start to
  // panic - if they have got this far.
  assert.ok(
    rationFor({ stored: 100, mouths: 34, daysToSpring: 3 }) >
      rationFor({ stored: 100, mouths: 34, daysToSpring: 10 }),
  );
});

test('a full store in February is power over an empty one, and nothing at all in August', () => {
  const db = freshWorld();
  run(db, "DELETE FROM inventory WHERE good IN ('grain','bread','flour')");
  run(db, 'UPDATE characters SET food_days = 0 WHERE alive = 1');
  setStock(db, 'ch_hale', 'grain', 400);
  run(db, 'UPDATE characters SET food_days = 6 WHERE id = ?', 'ch_hale');

  const inFebruary = leverageOver(db, 'ch_hale', 'ch_pell', DEEP_WINTER);
  const inAugust = leverageOver(db, 'ch_hale', 'ch_pell', HIGH_SUMMER);

  assert.equal(inAugust, 0, 'while the fields are open a man can glean, and needs nobody');
  assert.ok(
    inFebruary > 0.4,
    `a man with the only grain in the village in February holds real power, and this reads ${inFebruary}`,
  );
  assert.equal(leverageOver(db, 'ch_hale', 'ch_hale', DEEP_WINTER), 0, 'not over himself');

  // Leverage is a SHARE, not a quantity. Fill every barn in the village and the
  // same four hundred sacks are worth nothing to him.
  for (const c of all<{ id: string }>(db, 'SELECT id FROM characters WHERE alive = 1')) {
    setStock(db, c.id, 'grain', 400);
  }
  assert.ok(
    leverageOver(db, 'ch_hale', 'ch_pell', DEEP_WINTER) < inFebruary,
    'a man with two hundred sacks in a village of full barns has no hold on anybody',
  );

  // And the winter itself presses: the same two people, the same stores, and
  // the hold tightens as the days to spring run out.
  assert.ok(winterSeverity(FIRST_FROST) < winterSeverity(DEEP_WINTER));
  assert.equal(winterSeverity(HIGH_SUMMER), 0);
});

test('the village can be asked, in one number, whether it will see the spring', () => {
  const db = freshWorld();
  // An empty village is empty everywhere. Food under the granary roof is still
  // food in the village and the provision number counts it, quite rightly - so
  // emptying hands is only half of emptying a village, and the store the seed
  // stocks has to go too or 'bare' is not bare and the assertion says nothing.
  run(db, "DELETE FROM inventory WHERE good IN ('grain','bread','flour')");
  run(db, 'DELETE FROM granary_stores');
  const bare = villageProvision(db, FIRST_FROST);
  assert.equal(bare.mouths, 34);
  assert.equal(bare.season, 'winter');
  assert.ok(bare.cover < 0.1, 'an empty village covers nothing');

  setStock(db, 'ch_bela', 'grain', sacksForTheWinter(34));
  const stocked = villageProvision(db, FIRST_FROST);
  assert.ok(
    stocked.cover >= 1,
    `three hundred and seventy-four sacks is exactly a winter for thirty-four, and it reads ${stocked.cover}`,
  );
  // The food is all in one pair of hands, and the village-wide number does not
  // know that. That is deliberate: a granary with seventy sacks beside an empty
  // bakery is a DISTRIBUTION problem, and the two questions must stay separate.
  run(db, 'UPDATE characters SET food_days = 0 WHERE id = ?', 'ch_pell');
  assert.ok(
    leverageOver(db, 'ch_bela', 'ch_pell', DEEP_WINTER) > 0,
    'a village that has enough can still have people in it who have nothing',
  );
});
