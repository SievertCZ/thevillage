// THE CONTENT MODEL, AS AN EXECUTABLE CHECK.
//
// Three things are being proved here, and the first one is the whole reason the
// migration was done this way round.
//
// 1. EQUIVALENCE. Every recipe, every gatherable and every rung of the
//    improvement ladder now lives in a table, and what comes back out of that
//    table is byte-for-byte the JSON that came out of the constant. Not
//    "equivalent", not "close enough to be going on with": the same string. A
//    migration nobody can prove is a rewrite, and a rewrite of the economy is
//    how a village quietly starts baking bread out of nothing.
//
// 2. A BREWERY IS DATA. The test Jan set for the whole design was "adding a
//    brewery must not need a new hardcoded system". So one is added here as
//    four rows - a capability, a building type granting it, a recipe requiring
//    it, five rungs - and the validator accepts it. No file in `src/world/` is
//    touched, no union is widened, and no brewery appears in the village.
//
// 3. THE VALIDATOR HAS TEETH. Each of the five invariants that matter is fed
//    exactly the content it exists to refuse, one case each, and refuses it.
//    A validator that has never rejected anything is a comment.
//
// Run: node --no-warnings --test test/content.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run, type DB } from '../src/core/db.ts';
import { FACILITY_KINDS, GOODS } from '../src/core/types.ts';
import { GATHERABLE, RECIPES } from '../src/world/engine.ts';
import { MAX_LEVEL, improvementCost, outputMultiplier, yieldMultiplier } from '../src/world/estate.ts';
import { REFERENCE_PRICE, SHIFT_WAGE, customaryWage } from '../src/world/wages.ts';
import {
  buildingTypeIds,
  capabilitiesOf,
  customaryWageFor,
  gatherableFor,
  getRecipe,
  improvementCostFor,
  itemTypeIds,
  listBuildingLevels,
  listRecipes,
  recipeFor,
  recipesForKind,
  referencePriceFor,
  retire,
  throughputFor,
  yieldMultiplierFor,
} from '../src/content/store.ts';
import {
  contentCounts,
  publishContent,
  validateContent,
  type ContentDraft,
  type ValidationResult,
} from '../src/content/validate.ts';
import {
  contentFromConstants,
  seedContentFromConstants,
  validateConstants,
} from '../src/content/from-constants.ts';

function seeded(): DB {
  const db = openDb(':memory:');
  const r = seedContentFromConstants(db);
  assert.equal(r.ok, true, `the seed itself must pass the validator: ${JSON.stringify(r.errors)}`);
  return db;
}

/** Which invariants a result complained about. */
const broke = (r: ValidationResult): number[] => [...new Set(r.errors.map((e) => e.invariant))].sort();

// ---------------------------------------------------------------------------
// 1. Equivalence: the tables say exactly what the constants said
// ---------------------------------------------------------------------------

test('every recipe comes back byte-for-byte identical to RECIPES', () => {
  const db = seeded();
  // Iterating the kinds rather than the recipe keys proves the negative too:
  // a kind with no recipe must still come back undefined, not an empty one.
  for (const kind of FACILITY_KINDS) {
    const before = RECIPES[kind];
    const after = recipeFor(db, kind);
    assert.equal(
      JSON.stringify(after ?? null),
      JSON.stringify(before ?? null),
      `recipeFor(${kind}) differs from RECIPES.${kind}`,
    );
    assert.deepEqual(after, before, `recipeFor(${kind}) is not deep-equal to RECIPES.${kind}`);
  }
  // And nothing has been invented: every key RECIPES has is a real kind, so
  // the loop above covered all of them.
  for (const key of Object.keys(RECIPES)) {
    assert.ok((FACILITY_KINDS as readonly string[]).includes(key), `RECIPES has an unknown kind ${key}`);
  }
  assert.equal(
    listRecipes(db).filter((r) => r.mode === 'production').length,
    Object.keys(RECIPES).length,
  );
});

test('every gatherable comes back byte-for-byte identical to GATHERABLE', () => {
  const db = seeded();
  for (const kind of FACILITY_KINDS) {
    assert.equal(
      JSON.stringify(gatherableFor(db, kind) ?? null),
      JSON.stringify(GATHERABLE[kind] ?? null),
      `gatherableFor(${kind}) differs from GATHERABLE.${kind}`,
    );
  }
  assert.equal(
    listRecipes(db).filter((r) => r.mode === 'gathering').length,
    Object.keys(GATHERABLE).length,
  );
});

test('the ladder returns exactly what improvementCost returned, for every type and rung', () => {
  const db = seeded();
  for (const kind of FACILITY_KINDS) {
    // Levels below 1 are unreachable - `levelOf` clamps to 1 - and `raiseLevel`
    // caps at MAX_LEVEL, so 1..7 covers the whole domain including the top.
    for (let level = 1; level <= MAX_LEVEL + 2; level++) {
      assert.equal(
        JSON.stringify(improvementCostFor(db, kind, level)),
        JSON.stringify(improvementCost(level)),
        `improvementCostFor(${kind}, ${level}) differs from improvementCost(${level})`,
      );
    }
    for (let level = 1; level <= MAX_LEVEL; level++) {
      assert.equal(throughputFor(db, kind, level), outputMultiplier(level));
      assert.equal(yieldMultiplierFor(db, kind, level), yieldMultiplier(level));
    }
  }
  assert.equal(listBuildingLevels(db).length, FACILITY_KINDS.length * MAX_LEVEL);
});

test('wages and reference prices survive the move into the table', () => {
  const db = seeded();
  for (const kind of FACILITY_KINDS) {
    assert.equal(customaryWageFor(db, kind), customaryWage(kind), `wage for ${kind}`);
    if (SHIFT_WAGE[kind] !== undefined) assert.equal(customaryWageFor(db, kind), SHIFT_WAGE[kind]);
  }
  for (const good of GOODS) {
    assert.equal(referencePriceFor(db, good), REFERENCE_PRICE[good], `price of ${good}`);
  }
});

test('the closed unions become derived: the tables hold exactly GOODS and FACILITY_KINDS', () => {
  const db = seeded();
  assert.deepEqual(itemTypeIds(db).sort(), [...GOODS].sort());
  assert.deepEqual(buildingTypeIds(db).sort(), [...FACILITY_KINDS].sort());
  const counts = contentCounts(db);
  assert.equal(counts.item_types, GOODS.length);
  assert.equal(counts.building_types, FACILITY_KINDS.length);
  assert.equal(counts.recipes, Object.keys(RECIPES).length + Object.keys(GATHERABLE).length);
  assert.equal(counts.building_levels, FACILITY_KINDS.length * MAX_LEVEL);
});

test('the capability really is the join: every recipe is reachable through one', () => {
  const db = seeded();
  for (const kind of Object.keys(RECIPES)) {
    const recipe = recipesForKind(db, kind, 'production')[0];
    assert.ok(recipe, `${kind} has a recipe but no capability reaches it`);
    assert.ok(
      capabilitiesOf(db, kind).includes(recipe.requiresCapability),
      `${kind} does not grant ${recipe.requiresCapability}`,
    );
  }
  // The bakery bakes and the mill does not, which is the whole point of asking
  // a table instead of switching on a string.
  assert.deepEqual(capabilitiesOf(db, 'bakery'), ['baking', 'retail']);
  assert.equal(recipesForKind(db, 'mill', 'production')[0].requiresCapability, 'milling');
});

test('the seed passes its own validator, and says what it is unhappy about', () => {
  assert.equal(validateConstants().ok, true);
  const db = seeded();
  const r = validateContent(db);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  // Three warnings, and every one of them is a true statement about the world
  // as it stands: the mine, the park and the library hand out ore, flowers and
  // books with no standing crop behind any of them. `gather` never consults a
  // pool, so the park is an infinite flower press. Warned, not refused,
  // because refusing would mean this migration changed the world.
  assert.deepEqual(
    r.warnings.map((w) => w.subject).sort(),
    ['borrow_book', 'dig_ore', 'pick_flowers'],
  );
  for (const w of r.warnings) assert.equal(w.code, 'unbacked_extraction');
});

test('every row says who wrote it', () => {
  const db = seeded();
  const set = contentFromConstants();
  for (const rows of [set.capabilities, set.itemTypes, set.buildingTypes, set.recipes]) {
    for (const row of rows) assert.equal((row as { addedBy: string }).addedBy, 'seed');
  }
  for (const l of set.buildingLevels) assert.equal(l.addedBy, 'seed');
});

// ---------------------------------------------------------------------------
// 2. A brewery is data
// ---------------------------------------------------------------------------

/**
 * Everything an administrator - or Noir through `world.author.*` - would post
 * to add a brewery. No union is widened, no handler is written, no file in
 * `src/world/` is opened. `brewing` already exists as a capability because the
 * tavern grants it; a brewery is simply another house that does.
 */
const BREWERY: ContentDraft = {
  buildingTypes: [{
    id: 'brewery',
    nameKey: 'place.brewery',
    capabilities: ['brewing', 'retail'],
    baseWorkSlots: 3,
    baseStorage: 0,
    yields: null,
    defaultToll: 0.3,
    shiftWage: 4,
    adultsOnly: false,
    addedBy: 'admin',
  }],
  recipes: [{
    id: 'brew_ale_brewery',
    mode: 'production',
    requiresCapability: 'brewing',
    inputs: { water: 2, grain: 2, wood: 1 },
    tools: {},
    workerCount: 1,
    workerCapability: null,
    timePhases: 1,
    outputs: { ale: 4 },
    byproducts: {},
    drawsLand: false,
    boundToType: null,
    addedBy: 'admin',
  }],
  buildingLevels: [1, 2, 3, 4, 5].map((level) => ({
    type: 'brewery',
    level,
    costCoin: [0, 0, 40, 80, 130, 190][level],
    costMaterials: { wood: 5 * level, stone: 2 * level },
    costWorkerPhases: 2 + level,
    grantsSlots: level > 1 ? 1 : 0,
    grantsStorage: 0,
    efficiency: 1,
    throughput: 1 + (level - 1) * 0.5,
    yieldMultiplier: 1,
    unlocksRecipes: [],
    // A better brewery sells more ale, not dearer ale. A tenth is inside the
    // quarter the validator allows; a third would not be.
    priceEffect: level >= 3 ? 0.1 : 0,
    addedBy: 'admin',
  })),
};

test('a brewery can be added purely as data, and the validator accepts it', () => {
  const db = seeded();
  const before = contentCounts(db);

  const r = publishContent(db, BREWERY);
  assert.equal(r.ok, true, JSON.stringify(r.errors));

  // It exists, and it works, entirely through the capability.
  assert.deepEqual(capabilitiesOf(db, 'brewery'), ['brewing', 'retail']);
  assert.deepEqual(recipeFor(db, 'brewery'), { inputs: { water: 2, grain: 2, wood: 1 }, outputs: { ale: 4 } });
  assert.equal(improvementCostFor(db, 'brewery', 2).coin, 80);
  assert.equal(throughputFor(db, 'brewery', 3), 2);

  // And it changed nothing that was already there. The tavern still brews its
  // own ale: a recipe bound to a house beats a general one, so the two
  // brewhouses coexist without either stealing the other's shift.
  assert.equal(JSON.stringify(recipeFor(db, 'tavern')), JSON.stringify(RECIPES.tavern));
  assert.equal(JSON.stringify(recipeFor(db, 'cafe')), JSON.stringify(RECIPES.cafe));
  assert.equal(contentCounts(db).building_types, before.building_types + 1);
  assert.equal(contentCounts(db).recipes, before.recipes + 1);
});

test('a definition creates no instance: publishing a brewery puts no brewery in the village', () => {
  const db = seeded();
  run(
    db,
    "INSERT INTO places (id, name, kind, region, toll, work_slots) VALUES ('pl_x', 'The Bakery', 'bakery', 'village', 0, 2)",
  );
  const before = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM places')?.n;

  assert.equal(publishContent(db, BREWERY).ok, true);

  assert.equal(one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM places')?.n, before);
  assert.equal(all(db, "SELECT id FROM places WHERE kind = 'brewery'").length, 0);
  // A brewery still has to be founded by somebody who got the land, paid for
  // the stone and put in the labour. That the type exists changes nothing about
  // whose purse it comes out of.
});

test('a dry run tells you what would happen and leaves nothing behind', () => {
  const db = seeded();
  const before = contentCounts(db);
  const r = publishContent(db, BREWERY, { dryRun: true });
  assert.equal(r.ok, true);
  assert.deepEqual(contentCounts(db), before);
  assert.equal(recipeFor(db, 'brewery'), undefined);
});

test('history is never deleted: a retired recipe stops applying and stays on the shelf', () => {
  const db = seeded();
  assert.ok(recipeFor(db, 'bakery'));
  retire(db, 'recipes', 'bake_bread');
  assert.equal(recipeFor(db, 'bakery'), undefined);
  assert.equal(getRecipe(db, 'bake_bread'), undefined);
  const row = one<{ retired: number; added_by: string }>(
    db, 'SELECT retired, added_by FROM recipes WHERE id = ?', 'bake_bread',
  );
  assert.equal(row?.retired, 1);
  assert.equal(row?.added_by, 'seed');
});

// ---------------------------------------------------------------------------
// 3. The validator has teeth: one case per invariant
// ---------------------------------------------------------------------------

test('INVARIANT 1 - conservation: a recipe may not yield something from nothing', () => {
  const db = seeded();
  const r = publishContent(db, {
    recipes: [{
      id: 'conjure_bread',
      mode: 'production',
      requiresCapability: 'baking',
      inputs: {},
      tools: {},
      workerCount: 1,
      workerCapability: null,
      timePhases: 1,
      outputs: { bread: 5 },
      byproducts: {},
      // The lie: it claims no land and takes no inputs.
      drawsLand: false,
      boundToType: null,
      addedBy: 'noir',
    }],
  }, { dryRun: false });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [1]);
  assert.equal(r.errors[0].code, 'from_nothing');
  // Refused means refused: the row is not in the table afterwards.
  assert.equal(getRecipe(db, 'conjure_bread'), undefined);
  assert.equal(validateContent(db).ok, true);
});

test('INVARIANT 2 - no closed loop of gain: A to B and back at a profit is refused', () => {
  const db = seeded();
  const r = publishContent(db, {
    capabilities: [{ id: 'alchemy', nameKey: 'cap.alchemy', note: '', addedBy: 'noir' }],
    recipes: [
      {
        id: 'spin_flour', mode: 'production', requiresCapability: 'alchemy',
        inputs: { grain: 1 }, tools: {}, workerCount: 1, workerCapability: null,
        timePhases: 1, outputs: { flour: 2 }, byproducts: {}, drawsLand: false,
        boundToType: null, addedBy: 'noir',
      },
      {
        // Innocent on its own. Fatal in company: a grain goes round the loop
        // and four come back, and nothing in either row says so.
        id: 'unspin_grain', mode: 'production', requiresCapability: 'alchemy',
        inputs: { flour: 1 }, tools: {}, workerCount: 1, workerCapability: null,
        timePhases: 1, outputs: { grain: 2 }, byproducts: {}, drawsLand: false,
        boundToType: null, addedBy: 'noir',
      },
    ],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [2]);
  const found = r.errors.find((e) => e.invariant === 2);
  assert.ok(found && /returns 4\.00 for every 1/.test(found.message), found?.message);
  assert.equal(getRecipe(db, 'spin_flour'), undefined);
});

test('INVARIANT 2 - a single recipe that returns more of its own input is refused too', () => {
  const db = seeded();
  const r = publishContent(db, {
    recipes: [{
      id: 'multiply_loaves', mode: 'production', requiresCapability: 'baking',
      inputs: { bread: 1 }, tools: {}, workerCount: 1, workerCapability: null,
      timePhases: 1, outputs: { bread: 2 }, byproducts: {}, drawsLand: false,
      boundToType: null, addedBy: 'noir',
    }],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [2]);
});

test('INVARIANT 3 - every input exists: no recipe may name a thing that does not', () => {
  const db = seeded();
  const r = publishContent(db, {
    recipes: [{
      id: 'bake_moonbread', mode: 'production', requiresCapability: 'moonbaking',
      inputs: { moondust: 1, flour: 1 }, tools: {}, workerCount: 1,
      workerCapability: 'astronomy', timePhases: 1, outputs: { bread: 1 },
      byproducts: {}, drawsLand: false, boundToType: 'observatory', addedBy: 'noir',
    }],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [3]);
  assert.deepEqual(
    r.errors.map((e) => e.code).sort(),
    ['unknown_building_type', 'unknown_capability', 'unknown_capability', 'unknown_item'],
  );
});

test('INVARIANT 4 - a good with no purpose, and a good with no source, are both refused', () => {
  const db = seeded();

  // Nothing consumes it, it has no capability, and nothing produces it either.
  const both = publishContent(db, {
    itemTypes: [{
      id: 'gravel', nameKey: 'good.gravel', capabilities: [], portability: 10,
      decay: null, referencePrice: 0.1, foodDays: 0, sourcedBy: null, addedBy: 'noir',
    }],
  });
  assert.equal(both.ok, false);
  assert.deepEqual(broke(both), [4]);
  assert.deepEqual(both.errors.map((e) => e.code).sort(), ['no_purpose', 'no_source']);

  // Useful, and unobtainable: it can be given, and nothing in the world makes
  // one. Decoration with a price tag.
  const noSource = publishContent(db, {
    itemTypes: [{
      id: 'trinket', nameKey: 'good.trinket', capabilities: ['gift'], portability: 10,
      decay: null, referencePrice: 2, foodDays: 0, sourcedBy: null, addedBy: 'noir',
    }],
  });
  assert.equal(noSource.ok, false);
  assert.deepEqual(noSource.errors.map((e) => e.code), ['no_source']);

  // Obtainable, and useless: the smelter's slag. Saying where it comes from
  // does not excuse it from being for something.
  const noPurpose = publishContent(db, {
    itemTypes: [{
      id: 'slag', nameKey: 'good.slag', capabilities: [], portability: 10,
      decay: null, referencePrice: 0.1, foodDays: 0, sourcedBy: 'market', addedBy: 'noir',
    }],
  });
  assert.equal(noPurpose.ok, false);
  assert.deepEqual(noPurpose.errors.map((e) => e.code), ['no_purpose']);
});

test('INVARIANT 5 - price stays in the band, and a level may not move it by more than a quarter', () => {
  const db = seeded();

  // Six times the anchor for a day of food. Bread feeds a person for half a
  // coin a day; this asks three.
  const dear = publishContent(db, {
    itemTypes: [{
      id: 'honeycake', nameKey: 'good.honeycake', capabilities: ['food'], portability: 10,
      decay: null, referencePrice: 3, foodDays: 1, sourcedBy: 'market', addedBy: 'noir',
    }],
  });
  assert.equal(dear.ok, false);
  assert.ok(dear.errors.some((e) => e.invariant === 5 && e.code === 'price_out_of_band'));

  // And the cap that is the actual point of the level table. Without it, a
  // rich owner improves his bakery and the price of bread in the village goes
  // up behind him.
  const inflating = publishContent(db, {
    buildingLevels: [{
      type: 'bakery', level: 3, costCoin: 100, costMaterials: { wood: 16, tools: 3 },
      costWorkerPhases: 6, grantsSlots: 0, grantsStorage: 0, efficiency: 1,
      throughput: 2.1, yieldMultiplier: 2.4, unlocksRecipes: [],
      priceEffect: 0.4, addedBy: 'admin',
    }],
  });
  assert.equal(inflating.ok, false);
  assert.deepEqual(broke(inflating), [5]);
  assert.equal(inflating.errors[0].code, 'price_effect_capped');
  // Rolled back, so the bakery's level 3 is still the one the seed wrote.
  assert.equal(improvementCostFor(db, 'bakery', 2).coin, improvementCost(2).coin);

  // A tenth is fine, in either direction.
  const modest = publishContent(db, {
    buildingLevels: [
      { ...BREWERY.buildingLevels![2], type: 'bakery', priceEffect: 0.25 },
      { ...BREWERY.buildingLevels![3], type: 'bakery', priceEffect: -0.25 },
    ],
  }, { dryRun: true });
  assert.equal(modest.ok, true, JSON.stringify(modest.errors));
});

test('INVARIANT 8 - an intimate capability is adults-only in the definition', () => {
  const db = seeded();
  const r = publishContent(db, {
    buildingTypes: [{
      id: 'lodging_house', nameKey: 'place.lodging_house', capabilities: ['company', 'lodging'],
      baseWorkSlots: 2, baseStorage: 0, yields: null, defaultToll: 0.3, shiftWage: 4,
      adultsOnly: false, addedBy: 'noir',
    }],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [8]);
  assert.equal(r.errors[0].code, 'not_marked_adults_only');
});

test('INVARIANT 10 - a row with no provenance is not published', () => {
  const db = seeded();
  const r = publishContent(db, {
    capabilities: [{ id: 'smuggling', nameKey: 'cap.smuggling', note: '', addedBy: 'anonymous' }],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(broke(r), [10]);
});
