// WHAT THE WORLD IS MADE OF, AS ROWS.
//
// Until now a brewery could not exist without a release. `FACILITY_KINDS` was a
// closed union in `core/types.ts`, `RECIPES` was an object literal at the bottom
// of a four-thousand-line engine, and the improvement ladder was an array
// inside a function. Every one of those is a statement about what the world CAN
// contain, and none of them could be written by anybody who was not editing
// TypeScript.
//
// This file is the other half of `src/world/purposes.ts`: purposes say what a
// thing is FOR, and these tables say what a thing IS, where it can be made,
// what it costs to make the place better, and - the joining idea - what VERB
// the world has to understand for any of it to happen.
//
//   a BUILDING TYPE   grants capabilities to its instances
//   a RECIPE          requires a capability, inputs, a worker, time
//   an ITEM TYPE      has capabilities  (food, fuel, cut, weapon, carried)
//   a PROFESSION      confers a capability on a person        (not yet built)
//
// A capability is the socket. `bakery` grants `baking`; `bake_bread` requires
// `baking`; the engine asks the table "does this place have the capability this
// recipe needs" instead of switching on a string. Adding a brewery is then four
// rows and no code: the capability `brewing`, a building type that grants it, a
// recipe that requires it, and a level table. That is the whole point, and
// `test/content.test.ts` proves it by doing exactly that and nothing else.
//
// DEFINITION IS NOT INSTANCE. Publishing `building_type: brewery` puts no
// brewery in the village. Somebody still has to get the land, buy the stone,
// pay the labour and own the result. Nothing in this module writes to `places`
// or `characters`, and there is a test that watches it not happening.

import type { DB } from '../core/db.ts';

/**
 * The constitution's price band, and it binds absolutely (ADR-0008). A
 * reference price sits between 0.7 and 2.0 times the anchor for what it is.
 */
export const PRICE_BAND_LOW = 0.7;
export const PRICE_BAND_HIGH = 2.0;

/**
 * A building level may move a price by at most a quarter, in either direction.
 * Without this cap, improving buildings inflates the whole economy and one rich
 * owner drags every price in the village up behind him. Declared here rather
 * than in the validator so that the READ path clamps to the same number the
 * WRITE path refuses to exceed - a bad row that somehow got in still cannot
 * move a price by more than this.
 */
export const MAX_PRICE_EFFECT = 0.25;

/**
 * Who put this row here. Every table carries it, because a definition with no
 * author is a fact with no source, and this world does not accept those.
 */
export type AddedBy = 'seed' | 'admin' | 'noir' | 'claude' | string;

/**
 * A verb the world understands. Deliberately an open string: the entire reason
 * these tables exist is that a new one can arrive from outside without this
 * file changing.
 */
export type CapabilityId = string;

export type Capability = {
  id: CapabilityId;
  /** Translation key. The core never stores rendered prose (ADR-0010). */
  nameKey: string;
  /** What it means, for whoever is choosing between capabilities. */
  note: string;
  addedBy: AddedBy;
};

export type ItemType = {
  id: string;
  nameKey: string;
  /** What this thing is good for. Several, and they may disagree. */
  capabilities: CapabilityId[];
  /** How many units one person can carry at once. */
  portability: number;
  /** 'spoils' | 'rusts' | null. Nothing consumes this yet. */
  decay: string | null;
  /** A REFERENCE, never a law. The constitution's band binds around it. */
  referencePrice: number;
  /** Days of food per unit. 0 means it is not food. */
  foodDays: number;
  /**
   * Where a good comes from when it comes from something other than a recipe -
   * `market` for iron, which is bought at the town for five coin, `livestock`
   * for meat, which comes off a beast. Null means the recipe graph is the only
   * way it enters the world.
   *
   * Without this, "every good has a source" has to be answered either with a
   * lie (call the meat imported) or with a failure on content that is perfectly
   * true. Naming the subsystem is the honest third answer, and it is also the
   * list of everything the recipe graph does not yet reach.
   */
  sourcedBy: string | null;
  addedBy: AddedBy;
};

export type BuildingYield = { good: string; cap: number; regen: number };

export type BuildingType = {
  id: string;
  nameKey: string;
  capabilities: CapabilityId[];
  /** Default for a NEW instance. Existing places keep their own number. */
  baseWorkSlots: number;
  /** Not modelled yet; 0 means "no limit is enforced". */
  baseStorage: number;
  /** Natural ground only: what the land holds and how fast it comes back. */
  yields: BuildingYield | null;
  /** Default owner's share for a new instance, 0..1. Per-instance in truth. */
  defaultToll: number;
  /** What a shift here customarily fetches. Reference, not wage law. */
  shiftWage: number;
  /** Anything intimate is adults-only in the DEFINITION as well as the moment. */
  adultsOnly: boolean;
  addedBy: AddedBy;
};

/**
 * One rung, for one type. This is where the anti-inflation rule is structural
 * instead of a good intention: `priceEffect` is hard-capped at +-0.25 by the
 * validator, and the constitution's 0.7-2.0x band still binds on top of it.
 *
 * A level buys RANGE first (`unlocksRecipes`), then THROUGHPUT, then
 * EFFICIENCY. A level-3 bakery selling fine bread dearer is honest; a level-3
 * bakery selling the same loaf for double is a tax on being poor.
 */
export type BuildingLevel = {
  type: string;
  level: number;
  costCoin: number;
  costMaterials: Record<string, number>;
  /** Phases of somebody's labour. You cannot buy a better mill into existence. */
  costWorkerPhases: number;
  grantsSlots: number;
  grantsStorage: number;
  /** Input multiplier. LOWER is better: less flour per loaf. */
  efficiency: number;
  /** Output multiplier. */
  throughput: number;
  /** Standing crop multiplier for natural ground. */
  yieldMultiplier: number;
  unlocksRecipes: string[];
  /** HARD-CAPPED at +-0.25. See `validate.ts`. */
  priceEffect: number;
  addedBy: AddedBy;
};

/**
 * 'production' is a shift of work. 'gathering' is what can simply be picked up.
 * They are the same row shape because they are the same idea - `GATHERABLE` was
 * only ever a recipe with no inputs - but the engine reaches them through two
 * different verbs, so the mode is recorded rather than inferred.
 */
export type RecipeMode = 'production' | 'gathering';

export type Recipe = {
  id: string;
  mode: RecipeMode;
  requiresCapability: CapabilityId;
  inputs: Record<string, number>;
  /** Required present, NOT consumed. Nothing reads this yet. */
  tools: Record<string, number>;
  workerCount: number;
  /** Null means anybody may. No profession gating exists today. */
  workerCapability: CapabilityId | null;
  timePhases: number;
  outputs: Record<string, number>;
  byproducts: Record<string, number>;
  /**
   * This recipe takes from a standing crop rather than making something from
   * nothing. Required of every recipe with outputs and no inputs - that is
   * invariant 1, and it is the only reason an input-less recipe is legal.
   */
  drawsLand: boolean;
  /**
   * Normally null: any building granting the capability can run it. Set only
   * where two houses run the same trade at a different scale - the tavern and
   * the cafe both brew, and they brew different amounts. That is a wart in
   * today's constants which this migration PRESERVES rather than quietly
   * fixes; see docs/content-api-requests.md for how to remove it.
   */
  boundToType: string | null;
  addedBy: AddedBy;
};

/**
 * Created on first use from inside this module, so nothing outside it has to
 * know these tables exist before they do.
 */
export function ensureContentTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS capabilities (
      id       TEXT PRIMARY KEY,
      name_key TEXT NOT NULL DEFAULT '',
      note     TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL DEFAULT 'seed',
      retired  INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS item_types (
      id              TEXT PRIMARY KEY,
      name_key        TEXT NOT NULL DEFAULT '',
      capabilities    TEXT NOT NULL DEFAULT '[]',
      portability     REAL NOT NULL DEFAULT 10,
      decay           TEXT,
      reference_price REAL NOT NULL DEFAULT 0,
      food_days       REAL NOT NULL DEFAULT 0,
      sourced_by      TEXT,
      added_by        TEXT NOT NULL DEFAULT 'seed',
      retired         INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS building_types (
      id              TEXT PRIMARY KEY,
      name_key        TEXT NOT NULL DEFAULT '',
      capabilities    TEXT NOT NULL DEFAULT '[]',
      base_work_slots INTEGER NOT NULL DEFAULT 0,
      base_storage    INTEGER NOT NULL DEFAULT 0,
      yields          TEXT,
      default_toll    REAL NOT NULL DEFAULT 0,
      shift_wage      REAL NOT NULL DEFAULT 2,
      adults_only     INTEGER NOT NULL DEFAULT 0,
      added_by        TEXT NOT NULL DEFAULT 'seed',
      retired         INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS building_levels (
      type               TEXT NOT NULL,
      level              INTEGER NOT NULL,
      cost_coin          REAL NOT NULL DEFAULT 0,
      cost_materials     TEXT NOT NULL DEFAULT '{}',
      cost_worker_phases REAL NOT NULL DEFAULT 0,
      grants_slots       INTEGER NOT NULL DEFAULT 0,
      grants_storage     INTEGER NOT NULL DEFAULT 0,
      efficiency         REAL NOT NULL DEFAULT 1,
      throughput         REAL NOT NULL DEFAULT 1,
      yield_multiplier   REAL NOT NULL DEFAULT 1,
      unlocks_recipes    TEXT NOT NULL DEFAULT '[]',
      price_effect       REAL NOT NULL DEFAULT 0,
      added_by           TEXT NOT NULL DEFAULT 'seed',
      retired            INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (type, level)
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id                  TEXT PRIMARY KEY,
      mode                TEXT NOT NULL DEFAULT 'production',
      requires_capability TEXT NOT NULL,
      inputs              TEXT NOT NULL DEFAULT '{}',
      tools               TEXT NOT NULL DEFAULT '{}',
      worker_count        INTEGER NOT NULL DEFAULT 1,
      worker_capability   TEXT,
      time_phases         INTEGER NOT NULL DEFAULT 1,
      outputs             TEXT NOT NULL DEFAULT '{}',
      byproducts          TEXT NOT NULL DEFAULT '{}',
      draws_land          INTEGER NOT NULL DEFAULT 0,
      bound_to_type       TEXT,
      added_by            TEXT NOT NULL DEFAULT 'seed',
      retired             INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_recipe_cap ON recipes(requires_capability, retired);
    CREATE INDEX IF NOT EXISTS idx_recipe_mode ON recipes(mode, retired);
    CREATE INDEX IF NOT EXISTS idx_level_type ON building_levels(type, retired);
  `);
}
