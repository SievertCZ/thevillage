// READING AND WRITING THE CONTENT TABLES.
//
// This file deliberately imports nothing from `src/world/`. It knows about the
// database and about `schema.ts` and nothing else, so the engine can read a
// recipe out of it without dragging four thousand lines of world back in the
// other direction. The migration that fills these tables FROM the current
// constants lives in `from-constants.ts`, which imports the engine; the
// dependency runs one way only and there is no cycle.
//
// The reads at the bottom - `recipeFor`, `gatherableFor`, `improvementCostFor`,
// `throughputFor` - are shaped as DROP-IN REPLACEMENTS for the constants they
// came from. Same arguments, same return shape, same key order in the returned
// JSON. `test/content.test.ts` asserts byte equality against the originals for
// every kind and every level, because a migration you cannot prove is a
// rewrite wearing a migration's coat.

import { all, j, one, pj, run, type DB } from '../core/db.ts';
import type { Good } from '../core/types.ts';
import {
  MAX_PRICE_EFFECT,
  ensureContentTables,
  type BuildingLevel,
  type BuildingType,
  type BuildingYield,
  type Capability,
  type ItemType,
  type Recipe,
  type RecipeMode,
} from './schema.ts';

export { ensureContentTables };

// ---------------------------------------------------------------------------
// Row shapes and hydration
// ---------------------------------------------------------------------------

type CapabilityRow = { id: string; name_key: string; note: string; added_by: string };

type ItemRow = {
  id: string; name_key: string; capabilities: string; portability: number;
  decay: string | null; reference_price: number; food_days: number;
  sourced_by: string | null; added_by: string;
};

type BuildingRow = {
  id: string; name_key: string; capabilities: string; base_work_slots: number;
  base_storage: number; yields: string | null; default_toll: number;
  shift_wage: number; adults_only: number; added_by: string;
};

type LevelRow = {
  type: string; level: number; cost_coin: number; cost_materials: string;
  cost_worker_phases: number; grants_slots: number; grants_storage: number;
  efficiency: number; throughput: number; yield_multiplier: number;
  unlocks_recipes: string; price_effect: number; added_by: string;
};

type RecipeRow = {
  id: string; mode: string; requires_capability: string; inputs: string;
  tools: string; worker_count: number; worker_capability: string | null;
  time_phases: number; outputs: string; byproducts: string;
  draws_land: number; bound_to_type: string | null; added_by: string;
};

const hydrateCapability = (r: CapabilityRow): Capability => ({
  id: r.id, nameKey: r.name_key, note: r.note, addedBy: r.added_by,
});

const hydrateItem = (r: ItemRow): ItemType => ({
  id: r.id,
  nameKey: r.name_key,
  capabilities: pj<string[]>(r.capabilities, []),
  portability: r.portability,
  decay: r.decay,
  referencePrice: r.reference_price,
  foodDays: r.food_days,
  sourcedBy: r.sourced_by,
  addedBy: r.added_by,
});

const hydrateBuilding = (r: BuildingRow): BuildingType => ({
  id: r.id,
  nameKey: r.name_key,
  capabilities: pj<string[]>(r.capabilities, []),
  baseWorkSlots: r.base_work_slots,
  baseStorage: r.base_storage,
  yields: r.yields ? pj<BuildingYield | null>(r.yields, null) : null,
  defaultToll: r.default_toll,
  shiftWage: r.shift_wage,
  adultsOnly: r.adults_only === 1,
  addedBy: r.added_by,
});

const hydrateLevel = (r: LevelRow): BuildingLevel => ({
  type: r.type,
  level: r.level,
  costCoin: r.cost_coin,
  costMaterials: pj<Record<string, number>>(r.cost_materials, {}),
  costWorkerPhases: r.cost_worker_phases,
  grantsSlots: r.grants_slots,
  grantsStorage: r.grants_storage,
  efficiency: r.efficiency,
  throughput: r.throughput,
  yieldMultiplier: r.yield_multiplier,
  unlocksRecipes: pj<string[]>(r.unlocks_recipes, []),
  priceEffect: r.price_effect,
  addedBy: r.added_by,
});

const hydrateRecipe = (r: RecipeRow): Recipe => ({
  id: r.id,
  mode: (r.mode === 'gathering' ? 'gathering' : 'production') as RecipeMode,
  requiresCapability: r.requires_capability,
  inputs: pj<Record<string, number>>(r.inputs, {}),
  tools: pj<Record<string, number>>(r.tools, {}),
  workerCount: r.worker_count,
  workerCapability: r.worker_capability,
  timePhases: r.time_phases,
  outputs: pj<Record<string, number>>(r.outputs, {}),
  byproducts: pj<Record<string, number>>(r.byproducts, {}),
  drawsLand: r.draws_land === 1,
  boundToType: r.bound_to_type,
  addedBy: r.added_by,
});

// ---------------------------------------------------------------------------
// Writing. History is never deleted (ADR-0005): a row that no longer applies is
// RETIRED, and stays where it is with its provenance intact.
// ---------------------------------------------------------------------------

export function defineCapability(db: DB, c: Capability): void {
  ensureContentTables(db);
  run(
    db,
    `INSERT OR REPLACE INTO capabilities (id, name_key, note, added_by, retired)
     VALUES (?, ?, ?, ?, 0)`,
    c.id, c.nameKey ?? '', c.note ?? '', c.addedBy ?? 'admin',
  );
}

export function defineItemType(db: DB, t: ItemType): void {
  ensureContentTables(db);
  run(
    db,
    `INSERT OR REPLACE INTO item_types
       (id, name_key, capabilities, portability, decay, reference_price, food_days, sourced_by, added_by, retired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    t.id, t.nameKey ?? `item.${t.id}`, j(t.capabilities ?? []), t.portability ?? 10,
    t.decay ?? null, t.referencePrice ?? 0, t.foodDays ?? 0,
    t.sourcedBy ?? null, t.addedBy ?? 'admin',
  );
}

export function defineBuildingType(db: DB, t: BuildingType): void {
  ensureContentTables(db);
  run(
    db,
    `INSERT OR REPLACE INTO building_types
       (id, name_key, capabilities, base_work_slots, base_storage, yields, default_toll, shift_wage, adults_only, added_by, retired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    t.id, t.nameKey ?? `place.${t.id}`, j(t.capabilities ?? []),
    t.baseWorkSlots ?? 0, t.baseStorage ?? 0,
    t.yields ? j(t.yields) : null,
    t.defaultToll ?? 0, t.shiftWage ?? 2, t.adultsOnly ? 1 : 0, t.addedBy ?? 'admin',
  );
}

export function defineBuildingLevel(db: DB, l: BuildingLevel): void {
  ensureContentTables(db);
  run(
    db,
    `INSERT OR REPLACE INTO building_levels
       (type, level, cost_coin, cost_materials, cost_worker_phases, grants_slots, grants_storage,
        efficiency, throughput, yield_multiplier, unlocks_recipes, price_effect, added_by, retired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    l.type, l.level, l.costCoin ?? 0, j(l.costMaterials ?? {}), l.costWorkerPhases ?? 0,
    l.grantsSlots ?? 0, l.grantsStorage ?? 0, l.efficiency ?? 1, l.throughput ?? 1,
    l.yieldMultiplier ?? 1, j(l.unlocksRecipes ?? []), l.priceEffect ?? 0, l.addedBy ?? 'admin',
  );
}

export function defineRecipe(db: DB, r: Recipe): void {
  ensureContentTables(db);
  run(
    db,
    `INSERT OR REPLACE INTO recipes
       (id, mode, requires_capability, inputs, tools, worker_count, worker_capability,
        time_phases, outputs, byproducts, draws_land, bound_to_type, added_by, retired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    r.id, r.mode ?? 'production', r.requiresCapability, j(r.inputs ?? {}), j(r.tools ?? {}),
    r.workerCount ?? 1, r.workerCapability ?? null, r.timePhases ?? 1,
    j(r.outputs ?? {}), j(r.byproducts ?? {}), r.drawsLand ? 1 : 0,
    r.boundToType ?? null, r.addedBy ?? 'admin',
  );
}

/** Retire, never delete. The row and its provenance stay; it stops applying. */
export function retire(db: DB, table: 'capabilities' | 'item_types' | 'building_types' | 'recipes', id: string): void {
  ensureContentTables(db);
  run(db, `UPDATE ${table} SET retired = 1 WHERE id = ?`, id);
}

export function retireBuildingLevel(db: DB, type: string, level: number): void {
  ensureContentTables(db);
  run(db, 'UPDATE building_levels SET retired = 1 WHERE type = ? AND level = ?', type, level);
}

// ---------------------------------------------------------------------------
// Listing. The unions in core/types.ts become DERIVED: what a good is, and what
// a facility kind is, is now whatever is in the table.
// ---------------------------------------------------------------------------

export function listCapabilities(db: DB): Capability[] {
  ensureContentTables(db);
  return all<CapabilityRow>(db, 'SELECT * FROM capabilities WHERE retired = 0 ORDER BY id').map(hydrateCapability);
}

export function listItemTypes(db: DB): ItemType[] {
  ensureContentTables(db);
  return all<ItemRow>(db, 'SELECT * FROM item_types WHERE retired = 0 ORDER BY id').map(hydrateItem);
}

export function listBuildingTypes(db: DB): BuildingType[] {
  ensureContentTables(db);
  return all<BuildingRow>(db, 'SELECT * FROM building_types WHERE retired = 0 ORDER BY id').map(hydrateBuilding);
}

export function listRecipes(db: DB): Recipe[] {
  ensureContentTables(db);
  return all<RecipeRow>(db, 'SELECT * FROM recipes WHERE retired = 0 ORDER BY id').map(hydrateRecipe);
}

export function listBuildingLevels(db: DB, type?: string): BuildingLevel[] {
  ensureContentTables(db);
  return type
    ? all<LevelRow>(db, 'SELECT * FROM building_levels WHERE retired = 0 AND type = ? ORDER BY level', type).map(hydrateLevel)
    : all<LevelRow>(db, 'SELECT * FROM building_levels WHERE retired = 0 ORDER BY type, level').map(hydrateLevel);
}

export function getItemType(db: DB, id: string): ItemType | undefined {
  ensureContentTables(db);
  const r = one<ItemRow>(db, 'SELECT * FROM item_types WHERE id = ? AND retired = 0', id);
  return r ? hydrateItem(r) : undefined;
}

export function getBuildingType(db: DB, id: string): BuildingType | undefined {
  ensureContentTables(db);
  const r = one<BuildingRow>(db, 'SELECT * FROM building_types WHERE id = ? AND retired = 0', id);
  return r ? hydrateBuilding(r) : undefined;
}

export function getRecipe(db: DB, id: string): Recipe | undefined {
  ensureContentTables(db);
  const r = one<RecipeRow>(db, 'SELECT * FROM recipes WHERE id = ? AND retired = 0', id);
  return r ? hydrateRecipe(r) : undefined;
}

/** Item type ids, as a derived union would have been. */
export function itemTypeIds(db: DB): string[] {
  return listItemTypes(db).map((t) => t.id);
}

/** Building type ids. This is what `FACILITY_KINDS` becomes. */
export function buildingTypeIds(db: DB): string[] {
  return listBuildingTypes(db).map((t) => t.id);
}

/** What verbs a building of this kind understands. */
export function capabilitiesOf(db: DB, kind: string): string[] {
  return getBuildingType(db, kind)?.capabilities ?? [];
}

/** Does a place of this kind grant what this recipe needs? The whole join. */
export function grants(db: DB, kind: string, capability: string): boolean {
  return capabilitiesOf(db, kind).includes(capability);
}

// ---------------------------------------------------------------------------
// Resolution: from a place's KIND to the recipe it can run
// ---------------------------------------------------------------------------

/**
 * Every recipe a building of this kind could run, best first.
 *
 * The rule, in order:
 *   1. a recipe bound to this exact type wins  (the tavern/cafe wart)
 *   2. then an unbound recipe requiring a capability this type grants
 *   3. a recipe bound to a DIFFERENT type never matches
 * Ties break on the position of the capability in the type's own list, then on
 * id, so the answer is deterministic and does not depend on insertion order.
 */
export function recipesForKind(db: DB, kind: string, mode: RecipeMode = 'production'): Recipe[] {
  const caps = capabilitiesOf(db, kind);
  if (caps.length === 0) return [];
  const rows = all<RecipeRow>(
    db,
    `SELECT * FROM recipes WHERE retired = 0 AND mode = ?
       AND requires_capability IN (${caps.map(() => '?').join(',')})`,
    mode,
    ...caps,
  ).map(hydrateRecipe);
  return rows
    .filter((r) => r.boundToType === null || r.boundToType === kind)
    .sort((a, b) => {
      const bound = (a.boundToType === kind ? 0 : 1) - (b.boundToType === kind ? 0 : 1);
      if (bound !== 0) return bound;
      const ci = caps.indexOf(a.requiresCapability) - caps.indexOf(b.requiresCapability);
      if (ci !== 0) return ci;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

/**
 * DROP-IN FOR `RECIPES[kind]` in `engine.ts`.
 *
 * Same argument, same return shape, same key order - the inputs and outputs
 * round-trip through JSON, which preserves insertion order, so
 * `JSON.stringify(recipeFor(db, k))` equals `JSON.stringify(RECIPES[k])` for
 * every one of the nineteen kinds. That equality is asserted in
 * `test/content.test.ts`; it is the proof that this is a migration.
 */
export function recipeFor(
  db: DB,
  kind: string,
): { inputs: Partial<Record<Good, number>>; outputs: Partial<Record<Good, number>> } | undefined {
  const r = recipesForKind(db, kind, 'production')[0];
  if (!r) return undefined;
  return { inputs: r.inputs as Partial<Record<Good, number>>, outputs: r.outputs as Partial<Record<Good, number>> };
}

/**
 * DROP-IN FOR `GATHERABLE[kind]` in `engine.ts`.
 *
 * `GATHERABLE` was only ever a recipe with no inputs and a single output, so
 * it is stored as one and collapsed back to `{good, qty}` on the way out.
 */
export function gatherableFor(db: DB, kind: string): { good: Good; qty: number } | undefined {
  const r = recipesForKind(db, kind, 'gathering')[0];
  if (!r) return undefined;
  const entry = Object.entries(r.outputs)[0];
  if (!entry) return undefined;
  return { good: entry[0] as Good, qty: entry[1] };
}

// ---------------------------------------------------------------------------
// The ladder
// ---------------------------------------------------------------------------

/** Levels below 1 are unreachable: `levelOf` clamps to 1 and `raiseLevel` caps at 5. */
const MIN_LEVEL = 1;

export function maxLevelOf(db: DB, kind: string): number {
  const rows = listBuildingLevels(db, kind);
  return rows.length ? rows[rows.length - 1].level : MIN_LEVEL;
}

export function buildingLevel(db: DB, kind: string, level: number): BuildingLevel | undefined {
  ensureContentTables(db);
  const max = maxLevelOf(db, kind);
  const want = Math.min(max, Math.max(MIN_LEVEL, level));
  const r = one<LevelRow>(
    db,
    'SELECT * FROM building_levels WHERE type = ? AND level = ? AND retired = 0',
    kind,
    want,
  );
  return r ? hydrateLevel(r) : undefined;
}

/**
 * DROP-IN FOR `improvementCost(level)` in `estate.ts`, with the kind supplied
 * so a brewery can cost something different from a granary. What it returns for
 * every current kind at every reachable level is exactly what the old single
 * curve returned, and the test walks all nineteen types and levels 1..7.
 */
export function improvementCostFor(
  db: DB,
  kind: string,
  level: number,
): { coin: number; wood: number; tools: number; phases: number } {
  const max = maxLevelOf(db, kind);
  const next = Math.min(max, level + 1);
  const row = buildingLevel(db, kind, next);
  if (!row) return { coin: 0, wood: 0, tools: 0, phases: 0 };
  return {
    coin: row.costCoin,
    wood: row.costMaterials.wood ?? 0,
    tools: row.costMaterials.tools ?? 0,
    phases: row.costWorkerPhases,
  };
}

/** DROP-IN FOR `outputMultiplier(level)`. */
export function throughputFor(db: DB, kind: string, level: number): number {
  return buildingLevel(db, kind, level)?.throughput ?? 1;
}

/** DROP-IN FOR `yieldMultiplier(level)`. */
export function yieldMultiplierFor(db: DB, kind: string, level: number): number {
  return buildingLevel(db, kind, level)?.yieldMultiplier ?? 1;
}

/** DROP-IN FOR `customaryWage(kind)` in `wages.ts`. */
export function customaryWageFor(db: DB, kind: string): number {
  return getBuildingType(db, kind)?.shiftWage ?? 2;
}

/** DROP-IN FOR `REFERENCE_PRICE[good]`. Undefined for an unknown good, as before. */
export function referencePriceFor(db: DB, good: string): number | undefined {
  const t = getItemType(db, good);
  return t ? t.referencePrice : undefined;
}

/** DROP-IN FOR `FOOD_DAYS[good]`. Undefined where the good is not food. */
export function foodDaysFor(db: DB, good: string): number | undefined {
  const t = getItemType(db, good);
  if (!t || t.foodDays <= 0) return undefined;
  return t.foodDays;
}

/**
 * What a level does to a price, already clamped. Even if a bad row got past the
 * validator, a read can never move a price by more than a quarter.
 */
export function priceEffectFor(db: DB, kind: string, level: number): number {
  const e = buildingLevel(db, kind, level)?.priceEffect ?? 0;
  return Math.max(-MAX_PRICE_EFFECT, Math.min(MAX_PRICE_EFFECT, e));
}

/** Has anything been published at all? Used to decide whether to seed. */
export function contentIsSeeded(db: DB): boolean {
  ensureContentTables(db);
  const r = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM building_types');
  return Boolean(r && r.n > 0);
}
