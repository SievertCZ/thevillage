// THE REASON AUTHORING CAN BE OPENED UP AT ALL.
//
// The moment content stops being TypeScript, anybody who can post JSON can
// change what the world is capable of - the administration, and eventually an
// external mind writing its own items. That is the point of the whole design,
// and it is also the moment the economy becomes forgeable. A recipe that turns
// one loaf into two loaves is a money printer in a costume, and it does not
// look like one in a diff; it looks like a row.
//
// So nothing is published until it has walked past all ten of these. There is
// no exemption, not for the seed and not for Noir. The seed goes through the
// same door as everybody else, which is how we know the door works.
//
// The five with teeth:
//
//   1  conservation      nothing comes from nothing, and extraction is only
//                        legal against a finite, regenerating pool
//   2  no loop of gain   walk the graph; A -> B -> A at a profit is refused
//   3  inputs exist      no recipe may name a thing that does not exist
//   4  purpose + source  a good that can be neither made, gathered nor used
//                        is decoration, which the canon forbids
//   5  price in the band 0.7-2.0x of the anchor, and a level may move a price
//                        by at most a quarter - without that cap, improving
//                        buildings inflates the whole village and one rich
//                        owner drags every price up behind him
//
// And five that are cheap to keep honest once the tables exist: bread stays the
// anchor, a wage stays survivable, intimate content is adults-only in the
// DEFINITION as well as at the moment, a definition creates no instance, and
// every row says who wrote it.

import { all, one, type DB } from '../core/db.ts';
import type { BuildingLevel, BuildingType, Capability, ItemType, Recipe } from './schema.ts';
import { MAX_PRICE_EFFECT, PRICE_BAND_HIGH, PRICE_BAND_LOW, ensureContentTables } from './schema.ts';
import {
  defineBuildingLevel,
  defineBuildingType,
  defineCapability,
  defineItemType,
  defineRecipe,
  listBuildingLevels,
  listBuildingTypes,
  listCapabilities,
  listItemTypes,
  listRecipes,
} from './store.ts';

export type Finding = {
  /** Which of the ten. Keeps the message and the rule from drifting apart. */
  invariant: number;
  code: string;
  subject: string;
  message: string;
};

export type ValidationResult = { ok: boolean; errors: Finding[]; warnings: Finding[] };

export { MAX_PRICE_EFFECT, PRICE_BAND_HIGH, PRICE_BAND_LOW };

/** Floating point comparisons on ratios need a little room. */
const EPS = 1e-9;

const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);

const err = (invariant: number, code: string, subject: string, message: string): Finding =>
  ({ invariant, code, subject, message });

// ---------------------------------------------------------------------------
// 2. No closed loop of gain
// ---------------------------------------------------------------------------

type Edge = { from: string; to: string; w: number; via: string };

/**
 * The goods graph. One edge per (input good -> output good) pair of a recipe,
 * weighted by how much of the output one unit of that input buys.
 *
 * The check is DELIBERATELY CONSERVATIVE. It ignores the recipe's other inputs,
 * so it asks "could this cycle ever return more than it took", not "does it, at
 * these exact quantities". A validator that under-detects a money printer has
 * failed at the only job it has; one that over-detects makes an author use a
 * byproduct or a worse ratio, which costs an afternoon. Where several recipes
 * link the same two goods, the best ratio is the one that counts, because an
 * author would obviously use it.
 */
function buildGoodsGraph(recipes: Recipe[]): { nodes: string[]; adj: Map<string, Edge[]> } {
  const best = new Map<string, Edge>();
  const nodes = new Set<string>();
  for (const r of recipes) {
    const outs = { ...r.outputs, ...r.byproducts };
    for (const [a, qa] of Object.entries(r.inputs)) {
      if (qa <= 0) continue;
      nodes.add(a);
      for (const [b, qb] of Object.entries(outs)) {
        if (qb <= 0) continue;
        nodes.add(b);
        const key = `${a}>${b}`;
        const w = qb / qa;
        const prev = best.get(key);
        if (!prev || w > prev.w) best.set(key, { from: a, to: b, w, via: r.id });
      }
    }
    for (const b of Object.keys(outs)) nodes.add(b);
  }
  const adj = new Map<string, Edge[]>();
  for (const e of best.values()) {
    const list = adj.get(e.from);
    if (list) list.push(e);
    else adj.set(e.from, [e]);
  }
  for (const list of adj.values()) list.sort((x, y) => (x.to < y.to ? -1 : x.to > y.to ? 1 : 0));
  return { nodes: [...nodes].sort(), adj };
}

function findLoopsOfGain(recipes: Recipe[]): Finding[] {
  const { nodes, adj } = buildGoodsGraph(recipes);
  const out: Finding[] = [];
  // A cycle through one good: a recipe that eats a thing and gives back more of
  // the same thing. The shortest money printer there is.
  for (const r of recipes) {
    const outs = { ...r.outputs, ...r.byproducts };
    for (const [g, qi] of Object.entries(r.inputs)) {
      const qo = outs[g] ?? 0;
      if (qi > 0 && qo > qi + EPS) {
        out.push(err(2, 'loop_of_gain', r.id,
          `${r.id} takes ${qi} ${g} and gives back ${qo} ${g}. A recipe that returns more of its own input than it consumed is a money printer.`));
      }
    }
  }
  let budget = 200000;
  const index = new Map(nodes.map((n, i) => [n, i]));
  const onPath = new Set<string>();
  const path: Edge[] = [];

  const walk = (cur: string, start: string, gain: number, floor: number): void => {
    if (budget-- <= 0 || out.length > 24) return;
    for (const e of adj.get(cur) ?? []) {
      if ((index.get(e.to) ?? -1) < floor) continue;
      if (e.to === start) {
        const total = gain * e.w;
        if (total > 1 + EPS) {
          const ring = [...path, e];
          const trail = `${start} -> ${ring.map((x) => x.to).join(' -> ')}`;
          const via = [...new Set(ring.map((x) => x.via))].join(', ');
          out.push(err(2, 'loop_of_gain', via,
            `The cycle ${trail} returns ${total.toFixed(2)} for every 1 put in (via ${via}). A closed loop that gains is refused however long it is.`));
        }
        continue;
      }
      if (onPath.has(e.to)) continue;
      onPath.add(e.to);
      path.push(e);
      walk(e.to, start, gain * e.w, floor);
      path.pop();
      onPath.delete(e.to);
    }
  };

  for (let i = 0; i < nodes.length; i++) {
    onPath.clear();
    path.length = 0;
    onPath.add(nodes[i]);
    walk(nodes[i], nodes[i], 1, i);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The whole check
// ---------------------------------------------------------------------------

export type ContentSet = {
  capabilities: Capability[];
  itemTypes: ItemType[];
  buildingTypes: BuildingType[];
  buildingLevels: BuildingLevel[];
  recipes: Recipe[];
};

export function readContent(db: DB): ContentSet {
  return {
    capabilities: listCapabilities(db),
    itemTypes: listItemTypes(db),
    buildingTypes: listBuildingTypes(db),
    buildingLevels: listBuildingLevels(db),
    recipes: listRecipes(db),
  };
}

const ALLOWED_PROVENANCE = new Set(['seed', 'admin', 'noir', 'claude', 'system']);

/** Capabilities that make a thing adults-only by definition, not by situation. */
const INTIMATE_CAPABILITIES = new Set(['company', 'intimacy', 'paid_company', 'courtesan']);

export function validateSet(set: ContentSet): ValidationResult {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];

  const capIds = new Set(set.capabilities.map((c) => c.id));
  const itemIds = new Set(set.itemTypes.map((t) => t.id));
  const typeIds = new Set(set.buildingTypes.map((t) => t.id));
  const recipeIds = new Set(set.recipes.map((r) => r.id));

  // -- 1. Conservation -------------------------------------------------------
  for (const r of set.recipes) {
    for (const [g, q] of Object.entries({ ...r.inputs, ...r.outputs, ...r.byproducts, ...r.tools })) {
      if (!(q > 0)) {
        errors.push(err(1, 'non_positive_quantity', r.id,
          `${r.id} names ${g} with quantity ${q}. Quantities are positive; a negative one is a hole in the ledger.`));
      }
    }
    const outs = sum(r.outputs) + sum(r.byproducts);
    const ins = sum(r.inputs);
    if (outs > 0 && ins <= 0 && !r.drawsLand) {
      errors.push(err(1, 'from_nothing', r.id,
        `${r.id} yields ${outs} out of nothing. Extraction with no inputs is legal only against a finite, regenerating land pool - set drawsLand and give the building type a yield.`));
    }
    if (outs <= 0 && ins <= 0) {
      warnings.push(err(1, 'inert_recipe', r.id, `${r.id} consumes nothing and produces nothing.`));
    }
    if (r.drawsLand) {
      const granting = set.buildingTypes.filter((t) => t.capabilities.includes(r.requiresCapability));
      const backed = granting.some((t) => t.yields !== null);
      if (granting.length > 0 && !backed) {
        warnings.push(err(1, 'unbacked_extraction', r.id,
          `${r.id} draws on land, but no building type granting ${r.requiresCapability} declares a yield pool. The standing crop it claims to draw on does not exist.`));
      }
    }
  }

  // -- 2. No closed loop of gain --------------------------------------------
  errors.push(...findLoopsOfGain(set.recipes));

  // -- 3. Every input exists -------------------------------------------------
  for (const r of set.recipes) {
    if (!capIds.has(r.requiresCapability)) {
      errors.push(err(3, 'unknown_capability', r.id,
        `${r.id} requires the capability "${r.requiresCapability}", which is not defined.`));
    }
    if (r.workerCapability !== null && !capIds.has(r.workerCapability)) {
      errors.push(err(3, 'unknown_capability', r.id,
        `${r.id} wants a worker with "${r.workerCapability}", which is not defined.`));
    }
    for (const g of [...Object.keys(r.inputs), ...Object.keys(r.outputs), ...Object.keys(r.byproducts), ...Object.keys(r.tools)]) {
      if (!itemIds.has(g)) {
        errors.push(err(3, 'unknown_item', r.id, `${r.id} names the item "${g}", which is not defined.`));
      }
    }
    if (r.boundToType !== null && !typeIds.has(r.boundToType)) {
      errors.push(err(3, 'unknown_building_type', r.id,
        `${r.id} is bound to the building type "${r.boundToType}", which is not defined.`));
    }
  }
  for (const t of set.buildingTypes) {
    for (const c of t.capabilities) {
      if (!capIds.has(c)) {
        errors.push(err(3, 'unknown_capability', t.id, `${t.id} grants "${c}", which is not defined.`));
      }
    }
    if (t.yields && !itemIds.has(t.yields.good)) {
      errors.push(err(3, 'unknown_item', t.id, `${t.id} yields "${t.yields.good}", which is not defined.`));
    }
  }
  for (const t of set.itemTypes) {
    for (const c of t.capabilities) {
      if (!capIds.has(c)) {
        errors.push(err(3, 'unknown_capability', t.id, `${t.id} has the capability "${c}", which is not defined.`));
      }
    }
  }
  for (const l of set.buildingLevels) {
    if (!typeIds.has(l.type)) {
      errors.push(err(3, 'unknown_building_type', `${l.type}#${l.level}`,
        `A level table exists for "${l.type}", which is not a defined building type.`));
    }
    for (const g of Object.keys(l.costMaterials)) {
      if (!itemIds.has(g)) {
        errors.push(err(3, 'unknown_item', `${l.type}#${l.level}`,
          `Level ${l.level} of ${l.type} costs "${g}", which is not defined.`));
      }
    }
    for (const rid of l.unlocksRecipes) {
      if (!recipeIds.has(rid)) {
        errors.push(err(3, 'unknown_recipe', `${l.type}#${l.level}`,
          `Level ${l.level} of ${l.type} unlocks "${rid}", which is not defined.`));
      }
    }
  }

  // -- 4. Every good has a purpose and a source ------------------------------
  const isInput = new Set<string>();
  const isOutput = new Set<string>();
  for (const r of set.recipes) {
    for (const g of [...Object.keys(r.inputs), ...Object.keys(r.tools)]) isInput.add(g);
    for (const g of [...Object.keys(r.outputs), ...Object.keys(r.byproducts)]) isOutput.add(g);
  }
  for (const t of set.buildingLevels) for (const g of Object.keys(t.costMaterials)) isInput.add(g);
  for (const t of set.itemTypes) {
    const hasPurpose = t.capabilities.length > 0 || isInput.has(t.id);
    const hasSource = isOutput.has(t.id) || Boolean(t.sourcedBy);
    if (!hasPurpose) {
      errors.push(err(4, 'no_purpose', t.id,
        `Nothing can be done with ${t.id}: it has no capability and no recipe consumes it. An item with no use is decoration.`));
    }
    if (!hasSource) {
      errors.push(err(4, 'no_source', t.id,
        `${t.id} can be neither made nor gathered, and names no subsystem it comes from. Where does it come from? Give it a recipe, or set sourcedBy to whatever brings it into the world.`));
    }
  }

  // -- 5. Price stays in the band -------------------------------------------
  //
  // The anchor is bread's own coin-per-day-fed, so bread is by construction
  // exactly 1.00x and everything else is measured against the loaf. Only what
  // people actually EAT is bound: ale is priced at four times the anchor and
  // the constitution says so out loud - "ale is not food; it is bought for
  // other reasons" - and flour is an intermediate good that happens to be
  // edible. Both are still policed by invariant 6 below.
  const bread = set.itemTypes.find((t) => t.id === 'bread');
  const anchorPerDay = bread && bread.foodDays > 0 ? bread.referencePrice / bread.foodDays : 0.5;
  for (const t of set.itemTypes) {
    if (t.foodDays <= 0 || !t.capabilities.includes('food')) continue;
    const expected = anchorPerDay * t.foodDays;
    if (expected <= 0) continue;
    const ratio = t.referencePrice / expected;
    if (ratio < PRICE_BAND_LOW - EPS || ratio > PRICE_BAND_HIGH + EPS) {
      errors.push(err(5, 'price_out_of_band', t.id,
        `${t.id} is priced at ${t.referencePrice} against an anchor of ${expected.toFixed(2)} for ${t.foodDays} day(s) of food - ${ratio.toFixed(2)}x, outside ${PRICE_BAND_LOW}-${PRICE_BAND_HIGH}x.`));
    }
  }
  for (const l of set.buildingLevels) {
    if (Math.abs(l.priceEffect) > MAX_PRICE_EFFECT + EPS) {
      errors.push(err(5, 'price_effect_capped', `${l.type}#${l.level}`,
        `Level ${l.level} of ${l.type} moves prices by ${(l.priceEffect * 100).toFixed(0)}%. A level may move a price by at most ${MAX_PRICE_EFFECT * 100}% - beyond that, improving buildings inflates the whole village. Buy range or throughput instead.`));
    }
  }

  // -- 6. Bread stays the anchor --------------------------------------------
  if (bread && bread.foodDays > 0) {
    const breadPerDay = bread.referencePrice / bread.foodDays;
    for (const t of set.itemTypes) {
      if (t.id === 'bread' || t.foodDays <= 0 || t.referencePrice <= 0) continue;
      if (t.referencePrice / t.foodDays < breadPerDay - EPS) {
        errors.push(err(6, 'undercuts_bread', t.id,
          `${t.id} feeds a person for ${(t.referencePrice / t.foodDays).toFixed(2)} a day against bread's ${breadPerDay.toFixed(2)}. Bread is the cheapest way to stay alive and everything is measured against it.`));
      }
    }
  }

  // -- 7. A wage stays survivable -------------------------------------------
  for (const t of set.buildingTypes) {
    if (t.shiftWage > 0 && t.shiftWage < anchorPerDay - EPS) {
      errors.push(err(7, 'wage_below_subsistence', t.id,
        `A shift at ${t.id} pays ${t.shiftWage}, less than the ${anchorPerDay.toFixed(2)} it costs to feed the person who worked it.`));
    }
  }

  // -- 8. Adults only, in the definition ------------------------------------
  for (const t of set.buildingTypes) {
    const intimate = t.capabilities.some((c) => INTIMATE_CAPABILITIES.has(c));
    if (intimate && !t.adultsOnly) {
      errors.push(err(8, 'not_marked_adults_only', t.id,
        `${t.id} grants an intimate capability and is not marked adults-only. That mark is required in the definition as well as at the moment.`));
    }
  }

  // -- 10. Provenance --------------------------------------------------------
  const provenance = (kind: string, id: string, addedBy: string): void => {
    if (!addedBy || !ALLOWED_PROVENANCE.has(addedBy)) {
      errors.push(err(10, 'no_provenance', id,
        `${kind} ${id} has provenance "${addedBy}". Every row says who wrote it; a definition with no author is a fact with no source.`));
    }
  };
  for (const c of set.capabilities) provenance('capability', c.id, c.addedBy);
  for (const t of set.itemTypes) provenance('item type', t.id, t.addedBy);
  for (const t of set.buildingTypes) provenance('building type', t.id, t.addedBy);
  for (const r of set.recipes) provenance('recipe', r.id, r.addedBy);
  for (const l of set.buildingLevels) provenance('building level', `${l.type}#${l.level}`, l.addedBy);

  return { ok: errors.length === 0, errors, warnings };
}

export function validateContent(db: DB): ValidationResult {
  ensureContentTables(db);
  return validateSet(readContent(db));
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

export type ContentDraft = Partial<ContentSet>;

function tableExists(db: DB, name: string): boolean {
  return Boolean(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name = ?", name)?.n);
}

/**
 * INVARIANT 9: A DEFINITION CREATES NO INSTANCE.
 *
 * Publishing `building_type: brewery` puts no brewery in the village. Somebody
 * still has to get the land, buy the stone, pay for the labour and own the
 * result, out of a real purse, under the same physics as everybody else. This
 * counts the world before and after a publish and refuses to call it done if a
 * single row appeared anywhere it should not have.
 */
function instanceCounts(db: DB): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of ['places', 'characters', 'inventory']) {
    if (!tableExists(db, t)) continue;
    out[t] = one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t}`)?.n ?? 0;
  }
  return out;
}

/**
 * Write a draft and keep it only if the whole world still passes. Everything
 * goes through here - the seed, the administration, and an external mind - with
 * no exemption for any of them.
 *
 * `dryRun` is the `/validate` endpoint from the design: it does the identical
 * work and then rolls back, so an author can be told exactly what would fail
 * before anything is published.
 */
export function publishContent(
  db: DB,
  draft: ContentDraft,
  opts: { dryRun?: boolean } = {},
): ValidationResult {
  ensureContentTables(db);
  const before = instanceCounts(db);
  db.exec('SAVEPOINT content_publish');
  let result: ValidationResult;
  try {
    for (const c of draft.capabilities ?? []) defineCapability(db, c);
    for (const t of draft.itemTypes ?? []) defineItemType(db, t);
    for (const t of draft.buildingTypes ?? []) defineBuildingType(db, t);
    for (const r of draft.recipes ?? []) defineRecipe(db, r);
    for (const l of draft.buildingLevels ?? []) defineBuildingLevel(db, l);
    result = validateContent(db);
  } catch (e) {
    db.exec('ROLLBACK TO content_publish');
    db.exec('RELEASE content_publish');
    return {
      ok: false,
      errors: [err(0, 'publish_failed', 'draft', e instanceof Error ? e.message : String(e))],
      warnings: [],
    };
  }

  const after = instanceCounts(db);
  for (const [t, n] of Object.entries(after)) {
    if ((before[t] ?? 0) !== n) {
      result.errors.push(err(9, 'definition_created_instance', t,
        `Publishing content changed the number of rows in ${t} from ${before[t]} to ${n}. A definition creates no instance.`));
      result.ok = false;
    }
  }

  if (!result.ok || opts.dryRun) db.exec('ROLLBACK TO content_publish');
  db.exec('RELEASE content_publish');
  return result;
}

/** Everything published, for `GET /api/admin/content/:kind`. */
export function contentCounts(db: DB): Record<string, number> {
  ensureContentTables(db);
  const n = (t: string): number =>
    all<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t} WHERE retired = 0`)[0]?.n ?? 0;
  return {
    capabilities: n('capabilities'),
    item_types: n('item_types'),
    building_types: n('building_types'),
    building_levels: n('building_levels'),
    recipes: n('recipes'),
  };
}
