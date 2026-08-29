// WHAT A THING IS FOR.
//
// Until now the transformations of this world were code: a hard-coded RECIPES
// table that only the engine could read and only a release could change. That
// made every good a number in a bag. Nobody could add a use for water because
// water was not a good, and nobody could add water because adding a good meant
// editing three files and shipping.
//
// The Content Canon (docs/content-canon-0.1.md, section V) makes the rule
// explicit: NO ITEM EXISTS WITHOUT A USE, and the uses form a graph that is
// DATA rather than code, so the administration and any external mind can extend
// it without a release.
//
//   stone   --quarry--> building materials --> raising a level
//   wood    --fell----> fuel for the oven, and building materials
//   water   --draw----> bread, ale, drinking; and it must be CARRIED
//   grain   --mill----> flour
//   flour   + water + wood --bake--> bread
//   grain   + water --brew--> ale
//   ore     --smelt---> iron --forge--> tools, knife
//   knife   --> the kitchen, or somebody's ribs
//
// Two rules give the graph its meaning.
//
// WATER COMES FROM SOMEWHERE. A well or the stream, and somebody has to fetch
// it. A bakery without water does not bake, which is a real reason to walk.
//
// A PURPOSE MAY BE SEVERAL, AND THEY MAY DISAGREE. A knife is a kitchen tool
// and a weapon, and which one it is depends entirely on who is holding it and
// why. An item with one use is a token. An item with two is a decision.

import type { DB } from '../core/db.ts';
import { all, run } from '../core/db.ts';

/**
 * What you do with a thing. Deliberately a plain string rather than a closed
 * union: the whole point is that a new verb can be added from outside without
 * touching this file.
 */
export type PurposeVerb =
  | 'build' | 'burn' | 'mill' | 'bake' | 'brew' | 'forge' | 'smelt'
  | 'draw' | 'drink' | 'eat' | 'arm' | 'give' | 'read'
  | string;

export type Purpose = {
  id: string;
  /** The good this purpose belongs to - the node the edge leaves from. */
  good: string;
  verb: PurposeVerb;
  /** What else it takes, including the good itself. */
  inputs: Record<string, number>;
  /** What comes of it. Empty for a purpose that is not a transformation. */
  outputs: Record<string, number>;
  /** The kind of place it can be done in. Null means anywhere. */
  where: string | null;
  /** Free text, shown to a player deciding what to do with something. */
  noteKey: string;
  addedBy: 'seed' | 'admin' | 'noir' | 'claude' | string;
};

export function ensurePurposeTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS purposes (
      id        TEXT PRIMARY KEY,
      good      TEXT NOT NULL,
      verb      TEXT NOT NULL,
      inputs    TEXT NOT NULL DEFAULT '{}',
      outputs   TEXT NOT NULL DEFAULT '{}',
      where_kind TEXT,
      note_key  TEXT NOT NULL DEFAULT '',
      added_by  TEXT NOT NULL DEFAULT 'seed',
      retired   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_purpose_good ON purposes(good, retired);
    CREATE INDEX IF NOT EXISTS idx_purpose_where ON purposes(where_kind, retired);
  `);
}

function parse(raw: string): Record<string, number> {
  try {
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    // A purpose with an unreadable payload is inert rather than fatal: content
    // added from outside must never be able to stop the world.
    return {};
  }
}

type Row = {
  id: string; good: string; verb: string; inputs: string; outputs: string;
  where_kind: string | null; note_key: string; added_by: string;
};

const hydrate = (r: Row): Purpose => ({
  id: r.id,
  good: r.good,
  verb: r.verb,
  inputs: parse(r.inputs),
  outputs: parse(r.outputs),
  where: r.where_kind,
  noteKey: r.note_key,
  addedBy: r.added_by,
});

/** Everything this good is for. The answer to "what do I do with this?" */
export function purposesOf(db: DB, good: string): Purpose[] {
  return all<Row>(db, 'SELECT * FROM purposes WHERE good = ? AND retired = 0 ORDER BY verb', good)
    .map(hydrate);
}

/** Everything that can be done in a place of this kind. */
export function purposesAt(db: DB, kind: string): Purpose[] {
  return all<Row>(
    db,
    'SELECT * FROM purposes WHERE (where_kind = ? OR where_kind IS NULL) AND retired = 0 ORDER BY verb',
    kind,
  ).map(hydrate);
}

export function allPurposes(db: DB): Purpose[] {
  return all<Row>(db, 'SELECT * FROM purposes WHERE retired = 0 ORDER BY good, verb').map(hydrate);
}

/**
 * Add an edge to the graph. This is the function the administration and every
 * external mind reaches through: a purpose is a ROW, not a patch.
 *
 * It refuses a purpose that produces something out of nothing, because that is
 * the one thing the economy cannot survive. A transformation with outputs and
 * no inputs is either extraction - which belongs to the land, and the land has
 * a standing crop that runs out - or it is a money printer with a different
 * name.
 */
export function definePurpose(
  db: DB,
  p: Omit<Purpose, 'id'> & { id?: string },
): { ok: true; id: string } | { ok: false; reason: string } {
  ensurePurposeTables(db);
  if (!p.good) return { ok: false, reason: 'A purpose must belong to a good.' };
  if (!p.verb) return { ok: false, reason: 'A purpose must have a verb.' };

  const outputs = Object.values(p.outputs ?? {}).reduce((a, b) => a + b, 0);
  const inputs = Object.values(p.inputs ?? {}).reduce((a, b) => a + b, 0);
  if (outputs > 0 && inputs <= 0) {
    return {
      ok: false,
      reason:
        'A purpose that yields something must consume something. Making goods from ' +
        'nothing belongs to the land, which has a crop that runs out.',
    };
  }

  const id = p.id ?? `pur_${p.good}_${p.verb}`;
  run(
    db,
    `INSERT OR REPLACE INTO purposes (id, good, verb, inputs, outputs, where_kind, note_key, added_by, retired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    id,
    p.good,
    p.verb,
    JSON.stringify(p.inputs ?? {}),
    JSON.stringify(p.outputs ?? {}),
    p.where,
    p.noteKey ?? '',
    p.addedBy ?? 'admin',
  );
  return { ok: true, id };
}

/** History is not deleted. A purpose that no longer applies is retired. */
export function retirePurpose(db: DB, id: string): void {
  run(db, 'UPDATE purposes SET retired = 1 WHERE id = ?', id);
}

// ---------------------------------------------------------------------------
// The graph the world starts with
// ---------------------------------------------------------------------------

/**
 * The seed graph. Everything here could equally have been added from the
 * administration afterwards - that is the test of whether this is really data.
 */
export const SEED_PURPOSES: Omit<Purpose, 'id'>[] = [
  // --- the bread chain, which is the spine of the whole economy ------------
  { good: 'grain', verb: 'mill', inputs: { grain: 3 }, outputs: { flour: 2 }, where: 'mill', noteKey: 'use.mill', addedBy: 'seed' },
  // Grain is NOT a meal. It goes to the mill or into a beast; a person who
  // eats it raw is a person the bread chain has already failed.
  { good: 'grain', verb: 'feed', inputs: { grain: 1 }, outputs: {}, where: 'pasture', noteKey: 'use.fodder', addedBy: 'seed' },
  // Bread needs water, and water has to be carried here. That single input is
  // the difference between a bakery that runs itself and a bakery that is a
  // reason for somebody to walk to the well.
  { good: 'flour', verb: 'bake', inputs: { flour: 2, water: 1, wood: 1 }, outputs: { bread: 4 }, where: 'bakery', noteKey: 'use.bake', addedBy: 'seed' },
  { good: 'bread', verb: 'eat', inputs: { bread: 1 }, outputs: {}, where: null, noteKey: 'use.eat', addedBy: 'seed' },
  { good: 'grain', verb: 'brew', inputs: { grain: 2, water: 2 }, outputs: { ale: 3 }, where: 'tavern', noteKey: 'use.brew', addedBy: 'seed' },
  { good: 'ale', verb: 'drink', inputs: { ale: 1 }, outputs: {}, where: null, noteKey: 'use.drink', addedBy: 'seed' },

  // --- water --------------------------------------------------------------
  { good: 'water', verb: 'drink', inputs: { water: 1 }, outputs: {}, where: null, noteKey: 'use.drinkWater', addedBy: 'seed' },

  // --- timber and stone ---------------------------------------------------
  { good: 'wood', verb: 'burn', inputs: { wood: 1 }, outputs: {}, where: null, noteKey: 'use.burn', addedBy: 'seed' },
  { good: 'wood', verb: 'build', inputs: { wood: 4, stone: 2 }, outputs: {}, where: null, noteKey: 'use.build', addedBy: 'seed' },
  { good: 'stone', verb: 'build', inputs: { stone: 2, wood: 4 }, outputs: {}, where: null, noteKey: 'use.build', addedBy: 'seed' },

  // --- iron ---------------------------------------------------------------
  { good: 'ore', verb: 'smelt', inputs: { ore: 2, wood: 1 }, outputs: { iron: 1 }, where: 'smithy', noteKey: 'use.smelt', addedBy: 'seed' },
  { good: 'iron', verb: 'forge', inputs: { iron: 1, wood: 1 }, outputs: { tools: 1 }, where: 'smithy', noteKey: 'use.forgeTools', addedBy: 'seed' },
  { good: 'iron', verb: 'forge', inputs: { iron: 1, wood: 1 }, outputs: { knife: 1 }, where: 'smithy', noteKey: 'use.forgeKnife', addedBy: 'seed', id: 'pur_iron_forge_knife' } as Omit<Purpose, 'id'>,

  // --- the two-faced things -----------------------------------------------
  // A knife is a kitchen tool and it is a weapon, and the world does not decide
  // which. That is the point of listing both.
  { good: 'knife', verb: 'cook', inputs: { knife: 1 }, outputs: {}, where: null, noteKey: 'use.kitchen', addedBy: 'seed' },
  { good: 'knife', verb: 'arm', inputs: { knife: 1 }, outputs: {}, where: null, noteKey: 'use.arm', addedBy: 'seed' },
  { good: 'armour', verb: 'arm', inputs: { armour: 1 }, outputs: {}, where: null, noteKey: 'use.armour', addedBy: 'seed' },

  { good: 'flowers', verb: 'give', inputs: { flowers: 1 }, outputs: {}, where: null, noteKey: 'use.give', addedBy: 'seed' },
  { good: 'book', verb: 'read', inputs: { book: 1 }, outputs: {}, where: 'library', noteKey: 'use.read', addedBy: 'seed' },
  { good: 'tools', verb: 'build', inputs: { tools: 1, wood: 4, stone: 2 }, outputs: {}, where: null, noteKey: 'use.buildWell', addedBy: 'seed' },
];

export function seedPurposes(db: DB): void {
  ensurePurposeTables(db);
  for (const p of SEED_PURPOSES) definePurpose(db, p);
}
