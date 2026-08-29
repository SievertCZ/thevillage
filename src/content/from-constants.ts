// THE MIGRATION, AND THE ONLY REASON IT CAN BE TRUSTED.
//
// Every row below is GENERATED from the constants that are live in the world
// today - `GOODS`, `FACILITY_KINDS`, `RECIPES`, `GATHERABLE`, `REFERENCE_PRICE`,
// `FOOD_DAYS`, `SHIFT_WAGE`, the `LADDER` inside `improvementCost`, and the
// purposes graph. Nothing here is retyped by hand, because retyping is how a
// migration quietly becomes a rewrite: one transposed digit in the bakery's
// flour and the bread chain has a different shape and no test notices.
//
// `test/content.test.ts` closes the loop the other way round and asserts that
// `recipeFor(db, kind)` is byte-for-byte the same JSON as `RECIPES[kind]` for
// all nineteen kinds, that `gatherableFor` matches `GATHERABLE`, and that
// `improvementCostFor` matches `improvementCost` at every reachable level. If
// anybody edits either side, the equality fails and says which.
//
// WHAT THIS FILE ADDS that the constants did not contain: the capability each
// building grants and each recipe requires. That is the joining idea, and it is
// genuinely new information - `RECIPES` was keyed by the place you were
// standing in, which is not the same as saying what the place can DO. Once it
// is written down, a brewery is a building type granting `brewing` and a recipe
// requiring it, and the engine needs to learn nothing.
//
// This file imports the engine. `store.ts` does not, and never should: the
// dependency runs engine -> store, and migration -> engine, so there is no
// cycle and the engine can read a recipe without pulling the migration in.

import type { DB } from '../core/db.ts';
import { FACILITY_KINDS, GOODS } from '../core/types.ts';
import { GATHERABLE, RECIPES } from '../world/engine.ts';
import { MAX_LEVEL, improvementCost, outputMultiplier, yieldMultiplier } from '../world/estate.ts';
import { SEED_PURPOSES } from '../world/purposes.ts';
import { FOOD_DAYS, REFERENCE_PRICE, SHIFT_WAGE } from '../world/wages.ts';
import type {
  BuildingLevel,
  BuildingType,
  BuildingYield,
  Capability,
  ItemType,
  Recipe,
} from './schema.ts';
import { publishContent, validateSet, type ContentSet, type ValidationResult } from './validate.ts';

// ---------------------------------------------------------------------------
// What each house can DO. The one genuinely new fact in the migration.
// ---------------------------------------------------------------------------

/**
 * Order matters: where a building grants several capabilities and more than one
 * of them has a recipe, the first one listed wins. It reads as a priority of
 * trades - a tavern is a brewery first and a bed second.
 */
const BUILDING_CAPABILITIES: Record<string, string[]> = {
  farm: ['farming'],
  mill: ['milling'],
  bakery: ['baking', 'retail'],
  smithy: ['smithing'],
  mine: ['mining'],
  forest: ['forestry', 'gathering_wood'],
  tavern: ['brewing', 'lodging', 'retail'],
  granary: ['storage'],
  church: ['worship'],
  manor: ['governance'],
  square: ['assembly', 'retail'],
  cafe: ['brewing', 'retail'],
  library: ['learning', 'gathering_book'],
  park: ['recreation', 'gathering_flowers'],
  house: ['dwelling'],
  brothel: ['company', 'lodging'],
  well: ['drawing_water'],
  quarry: ['quarrying'],
  // Grass. It has no recipe: what happens on it belongs to
  // `src/world/livestock.ts`, and this row only records that a pasture is a
  // place where beasts are kept, so a future recipe can require it by name.
  pasture: ['grazing'],
};

/** A shift of work, by the kind of place. `RECIPES` keyed by kind becomes this. */
const PRODUCTION: Record<string, { id: string; capability: string; bound: boolean }> = {
  farm: { id: 'reap_grain', capability: 'farming', bound: false },
  mill: { id: 'mill_flour', capability: 'milling', bound: false },
  bakery: { id: 'bake_bread', capability: 'baking', bound: false },
  forest: { id: 'fell_timber', capability: 'forestry', bound: false },
  mine: { id: 'dig_ore', capability: 'mining', bound: false },
  smithy: { id: 'forge_tools', capability: 'smithing', bound: false },
  // THE ONE WART THE MIGRATION PRESERVES RATHER THAN FIXES.
  //
  // The tavern and the cafe both brew, and they brew different amounts from
  // different inputs. Under the capability model that is one verb and two
  // recipes, which is ambiguous, so each is bound to its own house. It is the
  // only place in the whole seed where a recipe is not reachable by capability
  // alone, and the right end state is one `brew_ale` whose difference between
  // the two houses is throughput on the level table. See
  // docs/content-api-requests.md.
  tavern: { id: 'brew_ale', capability: 'brewing', bound: true },
  cafe: { id: 'steep_ale', capability: 'brewing', bound: true },
  well: { id: 'draw_water', capability: 'drawing_water', bound: false },
  quarry: { id: 'cut_stone', capability: 'quarrying', bound: false },
};

/** What can simply be picked up. `GATHERABLE` becomes this. */
const GATHERING: Record<string, { id: string; capability: string }> = {
  park: { id: 'pick_flowers', capability: 'gathering_flowers' },
  forest: { id: 'gather_deadwood', capability: 'gathering_wood' },
  library: { id: 'borrow_book', capability: 'gathering_book' },
};

/**
 * Defaults for a NEW instance, taken from the places the village actually has.
 * They are not law: every existing place keeps its own slots and its own toll,
 * and nothing reads these until somebody founds a building.
 *
 * `smithy`, `mine`, `tavern` and `manor` have no instance in the seed at all -
 * the world has recipes for trades nobody practises - so their numbers are a
 * plain default rather than an observation, and are marked as such.
 */
const BASE_SLOTS: Record<string, number> = {
  square: 0, bakery: 2, mill: 2, cafe: 2, library: 1, park: 0, granary: 1,
  farm: 3, forest: 3, well: 2, quarry: 2, brothel: 3, church: 1, house: 0,
  pasture: 2,
  smithy: 2, mine: 2, tavern: 2, manor: 1,
};

const DEFAULT_TOLL: Record<string, number> = {
  bakery: 0.3, mill: 0.4, cafe: 0.2, farm: 0.45, brothel: 0.35,
};

/**
 * What the ground of this kind holds, as a default. Only where the seed
 * actually shows one: a `mine` has no instance and therefore no observed pool,
 * which the validator reports as an unbacked extraction - correctly, because
 * `RECIPES.mine` makes ore out of nothing and there is no standing seam behind
 * it. A farm's cap is per hectare and its pool refills by season rather than by
 * phase, which is why its regen is nought here.
 */
const YIELDS: Record<string, BuildingYield> = {
  forest: { good: 'wood', cap: 14, regen: 3 },
  well: { good: 'water', cap: 30, regen: 10 },
  quarry: { good: 'stone', cap: 10, regen: 2 },
  farm: { good: 'grain', cap: 100, regen: 0 },
};

const ADULTS_ONLY = new Set(['brothel']);

/**
 * Goods that enter the world through something other than a recipe, and the
 * subsystem that brings them. This list IS the finding: it is everything the
 * recipe graph does not yet reach, written down instead of shrugged at.
 *
 *   iron    bought at Meridan Market for five coin. The purposes graph says a
 *           smith can smelt it out of ore; `RECIPES.smithy` says he makes tools
 *           straight from the seam and never handles a bar. The two disagree
 *           and this row records which one the engine is actually running.
 *   knife   priced at four, named in the purposes graph as a kitchen tool and a
 *   armour  weapon, and produced by nothing in this world. They can be bought,
 *           carried, given and used to hurt somebody; they cannot be made.
 *   meat    comes off a beast, not out of an oven - `src/world/livestock.ts`.
 *   livestock likewise: it is bought, kept, fed and slaughtered.
 *
 * A good that appears in `GOODS` and is on neither this list nor the output
 * side of a recipe fails invariant 4 loudly, which is the whole point.
 */
const SOURCED_OUTSIDE_RECIPES: Record<string, string> = {
  iron: 'market',
  knife: 'market',
  armour: 'market',
  meat: 'livestock',
  livestock: 'livestock',
};

/**
 * Capabilities the purposes graph does not yet describe. A beast is not eaten,
 * it is KEPT - a store of value that walks, eats and can be sold when the year
 * goes wrong - and without saying so it reads as a good with no use at all.
 */
const EXTRA_CAPABILITIES: Record<string, string[]> = {
  livestock: ['husbandry'],
};

/** What a verb in the purposes graph says about the thing it is done to. */
const VERB_CAPABILITY: Record<string, string> = {
  eat: 'food',
  drink: 'drink',
  burn: 'fuel',
  build: 'construction',
  arm: 'weapon',
  cook: 'prepare_food',
  read: 'literacy',
  give: 'gift',
};

const CAPABILITY_NOTES: Record<string, string> = {
  farming: 'Working ground that grows.',
  milling: 'Turning grain into flour.',
  baking: 'An oven, and somebody who knows it.',
  smithing: 'Heat, iron and a hammer.',
  mining: 'Taking ore out of a seam.',
  forestry: 'Felling standing timber.',
  brewing: 'Making a drink out of grain and water.',
  quarrying: 'Cutting stone out of the ground.',
  drawing_water: 'A well, and a bucket, and the walk.',
  storage: 'Keeping what has been made until it is wanted.',
  retail: 'Selling across a counter.',
  lodging: 'A bed for somebody who is not from here.',
  worship: 'The parish, and what it is for.',
  governance: 'Where the village is administered from.',
  assembly: 'Where people gather and hear things.',
  learning: 'Books, and somebody who can read them.',
  recreation: 'Ground kept for nothing but being on.',
  dwelling: 'Somewhere to live.',
  company: 'Paid company. Adults only, in the definition and at the moment.',
  gathering_wood: 'Picking up deadwood, which nobody owns.',
  gathering_flowers: 'Picking what grows wild.',
  gathering_book: 'Borrowing from a shelf.',
  grazing: 'Grass, and beasts standing on it.',
  husbandry: 'It is kept, fed and eventually sold or killed.',
  food: 'It feeds a person.',
  drink: 'It is drunk.',
  fuel: 'It burns.',
  construction: 'A building rises on it.',
  weapon: 'It settles an argument the wrong way.',
  prepare_food: 'A kitchen tool.',
  literacy: 'It is read.',
  gift: 'It is given, and the giving is the point.',
  recipe_input: 'Something else is made out of it.',
};

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

const PROVENANCE = 'seed';

/** Every good that some transformation consumes, from RECIPES and from purposes. */
function recipeInputGoods(): Set<string> {
  const out = new Set<string>();
  for (const r of Object.values(RECIPES)) {
    if (!r) continue;
    for (const g of Object.keys(r.inputs)) out.add(g);
  }
  for (const p of SEED_PURPOSES) {
    // A purpose with no outputs is a USE, not a transformation: holding a
    // knife does not make the knife an ingredient.
    if (Object.keys(p.outputs ?? {}).length === 0) continue;
    for (const g of Object.keys(p.inputs ?? {})) out.add(g);
  }
  return out;
}

/** Everything the world can actually produce, so we know what it cannot. */
function producibleGoods(): Set<string> {
  const out = new Set<string>();
  for (const r of Object.values(RECIPES)) {
    if (!r) continue;
    for (const g of Object.keys(r.outputs)) out.add(g);
  }
  for (const g of Object.values(GATHERABLE)) if (g) out.add(g.good);
  return out;
}

export function itemTypesFromConstants(): ItemType[] {
  const inputs = recipeInputGoods();
  const producible = producibleGoods();
  return GOODS.map((good): ItemType => {
    const caps = new Set<string>();
    for (const p of SEED_PURPOSES) {
      if (p.good !== good) continue;
      const c = VERB_CAPABILITY[p.verb];
      if (c) caps.add(c);
    }
    if (inputs.has(good)) caps.add('recipe_input');
    for (const c of EXTRA_CAPABILITIES[good] ?? []) caps.add(c);
    // WHAT COUNTS AS FOOD, AND WHY IT MATTERS.
    //
    // The price band binds what people buy to EAT, and only that. Four goods
    // carry days of food and they are not the same kind of thing:
    //
    //   bread   eaten           the anchor, 1.00x by construction
    //   grain   eaten, and milled                            1.20x
    //   meat    eaten                                        1.67x
    //   flour   an ingredient that happens to be edible      2.40x
    //   ale     "not food; it is bought for other reasons"   4.00x
    //
    // Binding the band to `FOOD_DAYS` would refuse flour and ale, both of which
    // are priced deliberately and correctly - the constitution says so about
    // ale in as many words. So the capability, not the food value, decides: a
    // good is food if somebody eats it, or if it feeds a person and is neither
    // a drink nor an ingredient. Flour and ale are still policed by invariant 6,
    // which is where they actually belong.
    const foodDays = FOOD_DAYS[good] ?? 0;
    if (foodDays > 0 && !caps.has('drink') && !caps.has('recipe_input')) caps.add('food');
    return {
      id: good,
      nameKey: `good.${good}`,
      capabilities: [...caps].sort(),
      portability: 10,
      decay: null,
      referencePrice: REFERENCE_PRICE[good] ?? 0,
      foodDays,
      sourcedBy: producible.has(good) ? null : (SOURCED_OUTSIDE_RECIPES[good] ?? null),
      addedBy: PROVENANCE,
    };
  });
}

export function buildingTypesFromConstants(): BuildingType[] {
  return FACILITY_KINDS.map((kind): BuildingType => ({
    id: kind,
    nameKey: `place.${kind}`,
    capabilities: BUILDING_CAPABILITIES[kind] ?? [],
    baseWorkSlots: BASE_SLOTS[kind] ?? 0,
    baseStorage: 0,
    yields: YIELDS[kind] ?? null,
    defaultToll: DEFAULT_TOLL[kind] ?? 0,
    shiftWage: SHIFT_WAGE[kind] ?? 2,
    adultsOnly: ADULTS_ONLY.has(kind),
    addedBy: PROVENANCE,
  }));
}

export function recipesFromConstants(): Recipe[] {
  const out: Recipe[] = [];
  for (const kind of FACILITY_KINDS) {
    const r = RECIPES[kind];
    const meta = PRODUCTION[kind];
    if (!r || !meta) continue;
    out.push({
      id: meta.id,
      mode: 'production',
      requiresCapability: meta.capability,
      // Spread, never retype: the key ORDER survives the round trip through
      // JSON, which is what makes the byte-for-byte assertion possible.
      inputs: { ...r.inputs } as Record<string, number>,
      tools: {},
      workerCount: 1,
      // Nothing gates work on a profession today, so nothing gates it here
      // either. This is the socket a `professions` table plugs into.
      workerCapability: null,
      timePhases: 1,
      outputs: { ...r.outputs } as Record<string, number>,
      byproducts: {},
      drawsLand: Object.keys(r.inputs).length === 0,
      boundToType: meta.bound ? kind : null,
      addedBy: PROVENANCE,
    });
  }
  for (const kind of FACILITY_KINDS) {
    const g = GATHERABLE[kind];
    const meta = GATHERING[kind];
    if (!g || !meta) continue;
    out.push({
      id: meta.id,
      mode: 'gathering',
      requiresCapability: meta.capability,
      inputs: {},
      tools: {},
      workerCount: 1,
      workerCapability: null,
      timePhases: 1,
      outputs: { [g.good]: g.qty },
      byproducts: {},
      drawsLand: true,
      boundToType: null,
      addedBy: PROVENANCE,
    });
  }
  return out;
}

/**
 * The `LADDER` becomes rows: one per type per rung, five rungs, nineteen types.
 *
 * Today one curve serves every building, so all nineteen tables are identical -
 * and that is exactly the point of writing them out. A brewery can now cost
 * something a granary does not without a branch appearing anywhere in the code,
 * and `improvementCostFor` returns for every one of them precisely what
 * `improvementCost` returned.
 *
 * `priceEffect` is nought on every rung, because today a level does not touch
 * price at all. The cap exists so that it never quietly starts to.
 */
export function buildingLevelsFromConstants(): BuildingLevel[] {
  const out: BuildingLevel[] = [];
  for (const kind of FACILITY_KINDS) {
    for (let level = 1; level <= MAX_LEVEL; level++) {
      // `improvementCost(n)` is the price of reaching n+1, so the cost OF a
      // level is read from the rung below it.
      const cost = improvementCost(level - 1);
      out.push({
        type: kind,
        level,
        costCoin: cost.coin,
        costMaterials: { wood: cost.wood, tools: cost.tools },
        costWorkerPhases: cost.phases,
        grantsSlots: 0,
        grantsStorage: 0,
        efficiency: 1,
        throughput: outputMultiplier(level),
        yieldMultiplier: yieldMultiplier(level),
        unlocksRecipes: [],
        priceEffect: 0,
        addedBy: PROVENANCE,
      });
    }
  }
  return out;
}

export function capabilitiesFromConstants(): Capability[] {
  const ids = new Set<string>();
  for (const caps of Object.values(BUILDING_CAPABILITIES)) for (const c of caps) ids.add(c);
  for (const r of recipesFromConstants()) {
    ids.add(r.requiresCapability);
    if (r.workerCapability) ids.add(r.workerCapability);
  }
  for (const t of itemTypesFromConstants()) for (const c of t.capabilities) ids.add(c);
  return [...ids].sort().map((id): Capability => ({
    id,
    nameKey: `cap.${id}`,
    note: CAPABILITY_NOTES[id] ?? '',
    addedBy: PROVENANCE,
  }));
}

/** The whole world's content, generated. Nothing is written yet. */
export function contentFromConstants(): ContentSet {
  return {
    capabilities: capabilitiesFromConstants(),
    itemTypes: itemTypesFromConstants(),
    buildingTypes: buildingTypesFromConstants(),
    buildingLevels: buildingLevelsFromConstants(),
    recipes: recipesFromConstants(),
  };
}

/** A dry run over the generated set, with no database at all. */
export function validateConstants(): ValidationResult {
  return validateSet(contentFromConstants());
}

/**
 * Fill the tables. Goes through `publishContent` like everybody else, so if the
 * seed itself ever stops satisfying the invariants it does not get written and
 * the caller is told which rule it broke. The seed has no privileges.
 */
export function seedContentFromConstants(db: DB, opts: { dryRun?: boolean } = {}): ValidationResult {
  return publishContent(db, contentFromConstants(), opts);
}
