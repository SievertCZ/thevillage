// THE AUTHOR'S DOOR - definitions, never instances.
//
// The design (docs/content-model-design.md §7, docs/content-canon-0.1.md §VI)
// gives an external mind two capabilities and keeps them apart on purpose:
//
//   WORLD PARTICIPANT          WORLD AUTHOR
//   lives in the world         defines what CAN exist
//   same acts as anybody       world.author.*
//   same physics               server-side capability by runtime context
//   cannot mint coin           cannot place instances
//
// This file is the WORLD AUTHOR half and nothing else. Everything posted here
// lands in the content tables through `publishContent` and the ten invariants
// of `src/content/validate.ts`, with no exemption: Noir may publish
// `building_type: brewery` and no brewery appears - somebody in the world still
// has to found it, pay for it, build it and own it, out of a real purse.
//
// Authorization is a server-side token: the `x-author-token` header must match
// WORLD_AUTHOR_TOKEN from the environment. NEVER a secret in a prompt - the
// token lives in .env and in Noir's runtime config, and nowhere a mind can
// read it back out of its own context. When the variable is not set, every
// route answers 503: a capability that is off is OFF, not open.
//
// Every successful publish emits a public `ContentAuthored` event, so the news
// that a new thing exists arrives IN the world as village talk - "they say
// there is a new thing called mead" - and costs nothing.

import { timingSafeEqual } from 'node:crypto';
import { all, one, type DB } from '../core/db.ts';
import type {
  BuildingLevel,
  BuildingType,
  BuildingYield,
  Capability,
  ItemType,
  Recipe,
} from '../content/schema.ts';
import {
  listBuildingLevels,
  listBuildingTypes,
  listCapabilities,
  listItemTypes,
  listRecipes,
} from '../content/store.ts';
import { contentCounts, publishContent, type ContentDraft } from '../content/validate.ts';
import { allPurposes, definePurpose } from '../world/purposes.ts';
import { putImage, type ShowWhen } from '../visual/dataset.ts';

// ---------------------------------------------------------------------------
// What the handler needs from the world. `World` satisfies this structurally;
// declaring the slice here keeps the author's door from importing the engine.
// ---------------------------------------------------------------------------

export type AuthorWorld = {
  db: DB;
  tick: number;
  emit(ev: {
    type: string;
    placeId?: string | null;
    actorId?: string | null;
    targetId?: string | null;
    payload?: Record<string, unknown>;
    visibility?: 'public' | 'local' | 'private';
    salience?: number;
    textKey: string;
    textParams?: Record<string, string | number>;
  }): string;
};

export type AuthorCall = {
  method: string;
  path: string;
  /** The `x-author-token` header, exactly as received. Null when absent. */
  token: string | null;
  body: Record<string, unknown>;
};

export type AuthorReply = { status: number; body: Record<string, unknown> };

// ---------------------------------------------------------------------------
// Configuration. Read at call time, not module load, so a test - or a restart
// with a fresh .env - sees the current truth.
// ---------------------------------------------------------------------------

export function configuredAuthorToken(env: Record<string, string | undefined> = process.env): string | null {
  const v = (env.WORLD_AUTHOR_TOKEN ?? '').trim();
  return v === '' ? null : v;
}

/** Constant-time where it matters; length is not a secret worth hiding. */
function tokenMatches(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Normalization. The body is JSON from outside; every field is coerced and
// every row's provenance is FORCED to 'noir'. An author does not get to sign
// somebody else's name, and forgetting to sign is not an error here because
// the signature was never theirs to write.
// ---------------------------------------------------------------------------

const ID_RE = /^[a-z][a-z0-9_]{0,47}$/;

const s = (v: unknown, d: string): string => (typeof v === 'string' && v.trim() !== '' ? v.trim() : d);
const sOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const flag = (v: unknown): boolean => v === true || v === 1;

function idOf(v: unknown): string | null {
  return typeof v === 'string' && ID_RE.test(v) ? v : null;
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** `{ good: qty }` maps. A non-numeric quantity becomes NaN and the validator refuses it loudly. */
function goodsMap(v: unknown): Record<string, number> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, q] of Object.entries(v as Record<string, unknown>)) out[k] = Number(q);
  return out;
}

type Normalized<T> = { ok: true; row: T } | { ok: false; problem: string };

function normCapability(o: Record<string, unknown>): Normalized<Capability> {
  const id = idOf(o.id);
  if (!id) return { ok: false, problem: `capability id must match ${ID_RE} (got ${JSON.stringify(o.id)})` };
  return {
    ok: true,
    row: { id, nameKey: s(o.nameKey, `cap.${id}`), note: s(o.note, ''), addedBy: 'noir' },
  };
}

function normItemType(o: Record<string, unknown>): Normalized<ItemType> {
  const id = idOf(o.id);
  if (!id) return { ok: false, problem: `item type id must match ${ID_RE} (got ${JSON.stringify(o.id)})` };
  return {
    ok: true,
    row: {
      id,
      nameKey: s(o.nameKey, `good.${id}`),
      capabilities: strArr(o.capabilities),
      portability: num(o.portability, 10),
      decay: sOrNull(o.decay),
      referencePrice: num(o.referencePrice, 0),
      foodDays: num(o.foodDays, 0),
      sourcedBy: sOrNull(o.sourcedBy),
      addedBy: 'noir',
    },
  };
}

function normBuildingType(o: Record<string, unknown>): Normalized<BuildingType> {
  const id = idOf(o.id);
  if (!id) return { ok: false, problem: `building type id must match ${ID_RE} (got ${JSON.stringify(o.id)})` };
  let yields: BuildingYield | null = null;
  if (typeof o.yields === 'object' && o.yields !== null) {
    const y = o.yields as Record<string, unknown>;
    yields = { good: s(y.good, ''), cap: num(y.cap, 0), regen: num(y.regen, 0) };
    if (yields.good === '') return { ok: false, problem: `${id}: yields.good is required when yields is given` };
  }
  return {
    ok: true,
    row: {
      id,
      nameKey: s(o.nameKey, `place.${id}`),
      capabilities: strArr(o.capabilities),
      baseWorkSlots: num(o.baseWorkSlots, 0),
      baseStorage: num(o.baseStorage, 0),
      yields,
      defaultToll: num(o.defaultToll, 0),
      shiftWage: num(o.shiftWage, 2),
      adultsOnly: flag(o.adultsOnly),
      addedBy: 'noir',
    },
  };
}

function normBuildingLevel(o: Record<string, unknown>): Normalized<BuildingLevel> {
  const type = idOf(o.type);
  if (!type) return { ok: false, problem: `building level type must match ${ID_RE} (got ${JSON.stringify(o.type)})` };
  const level = num(o.level, 0);
  if (!Number.isInteger(level) || level < 1) return { ok: false, problem: `${type}: level must be a positive integer` };
  return {
    ok: true,
    row: {
      type,
      level,
      costCoin: num(o.costCoin, 0),
      costMaterials: goodsMap(o.costMaterials),
      costWorkerPhases: num(o.costWorkerPhases, 0),
      grantsSlots: num(o.grantsSlots, 0),
      grantsStorage: num(o.grantsStorage, 0),
      efficiency: num(o.efficiency, 1),
      throughput: num(o.throughput, 1),
      yieldMultiplier: num(o.yieldMultiplier, 1),
      unlocksRecipes: strArr(o.unlocksRecipes),
      priceEffect: num(o.priceEffect, 0),
      addedBy: 'noir',
    },
  };
}

function normRecipe(o: Record<string, unknown>): Normalized<Recipe> {
  const id = idOf(o.id);
  if (!id) return { ok: false, problem: `recipe id must match ${ID_RE} (got ${JSON.stringify(o.id)})` };
  const cap = idOf(o.requiresCapability);
  if (!cap) return { ok: false, problem: `${id}: requiresCapability is required` };
  return {
    ok: true,
    row: {
      id,
      mode: o.mode === 'gathering' ? 'gathering' : 'production',
      requiresCapability: cap,
      inputs: goodsMap(o.inputs),
      tools: goodsMap(o.tools),
      workerCount: num(o.workerCount, 1),
      workerCapability: sOrNull(o.workerCapability),
      timePhases: num(o.timePhases, 1),
      outputs: goodsMap(o.outputs),
      byproducts: goodsMap(o.byproducts),
      drawsLand: flag(o.drawsLand),
      boundToType: sOrNull(o.boundToType),
      addedBy: 'noir',
    },
  };
}

function rows(body: Record<string, unknown>, ...keys: string[]): Record<string, unknown>[] {
  for (const k of keys) {
    const v = body[k];
    if (Array.isArray(v)) return v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null);
  }
  return [];
}

/**
 * A whole draft, from JSON. Accepts camelCase and snake_case keys because both
 * exist in this codebase's own documents. Every row comes back stamped `noir`.
 */
function normDraft(body: Record<string, unknown>): { draft: ContentDraft; problems: string[] } {
  const problems: string[] = [];
  const collect = <T>(items: Record<string, unknown>[], f: (o: Record<string, unknown>) => Normalized<T>): T[] => {
    const out: T[] = [];
    for (const o of items) {
      const r = f(o);
      if (r.ok) out.push(r.row);
      else problems.push(r.problem);
    }
    return out;
  };
  const draft: ContentDraft = {
    capabilities: collect(rows(body, 'capabilities'), normCapability),
    itemTypes: collect(rows(body, 'itemTypes', 'item_types'), normItemType),
    buildingTypes: collect(rows(body, 'buildingTypes', 'building_types'), normBuildingType),
    buildingLevels: collect(rows(body, 'buildingLevels', 'building_levels'), normBuildingLevel),
    recipes: collect(rows(body, 'recipes'), normRecipe),
  };
  return { draft, problems };
}

// ---------------------------------------------------------------------------
// The news. Content arrives AS an event: public, cheap, and on the record.
// ---------------------------------------------------------------------------

type Published = { kind: string; id: string };

function whatIsIn(draft: ContentDraft): Published[] {
  const out: Published[] = [];
  for (const c of draft.capabilities ?? []) out.push({ kind: 'capability', id: c.id });
  for (const t of draft.itemTypes ?? []) out.push({ kind: 'item_type', id: t.id });
  for (const t of draft.buildingTypes ?? []) out.push({ kind: 'building_type', id: t.id });
  for (const l of draft.buildingLevels ?? []) out.push({ kind: 'building_level', id: `${l.type}#${l.level}` });
  for (const r of draft.recipes ?? []) out.push({ kind: 'recipe', id: r.id });
  return out;
}

function announce(world: AuthorWorld, p: Published): string {
  return world.emit({
    type: 'ContentAuthored',
    visibility: 'public',
    salience: 0.6,
    textKey: 'ev.contentAuthored',
    textParams: { name: p.id, addedBy: 'noir' },
    payload: { kind: p.kind, id: p.id, addedBy: 'noir' },
  });
}

// ---------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------

const KIND_ROUTES: Record<string, keyof ContentDraft> = {
  '/api/author/capability': 'capabilities',
  '/api/author/item-type': 'itemTypes',
  '/api/author/building-type': 'buildingTypes',
  '/api/author/building-level': 'buildingLevels',
  '/api/author/recipe': 'recipes',
};

/**
 * Publish a draft through the same door as the seed and the administration.
 * `publishContent` writes inside a savepoint, validates the WHOLE world, counts
 * instances before and after, and rolls back on any failure - so this function
 * never has to clean up after a refusal.
 */
function publish(world: AuthorWorld, body: Record<string, unknown>, dryRun: boolean): AuthorReply {
  const { draft, problems } = normDraft(body);
  if (problems.length > 0) return { status: 400, body: { ok: false, error: 'bad_definition', problems } };
  const listed = whatIsIn(draft);
  if (listed.length === 0) return { status: 400, body: { ok: false, error: 'empty_draft' } };

  const r = publishContent(world.db, draft, { dryRun });
  if (dryRun) return { status: 200, body: { ok: r.ok, dryRun: true, errors: r.errors, warnings: r.warnings } };
  if (!r.ok) return { status: 422, body: { ok: false, errors: r.errors, warnings: r.warnings } };

  const events = listed.map((p) => announce(world, p));
  return { status: 200, body: { ok: true, published: listed, events, warnings: r.warnings } };
}

export function handleAuthor(
  world: AuthorWorld,
  call: AuthorCall,
  configured: string | null = configuredAuthorToken(),
): AuthorReply {
  // Off is off. Without a configured token there is no author capability in
  // this world, and no header can conjure one.
  if (!configured) return { status: 503, body: { error: 'authoring_not_configured' } };
  if (!tokenMatches(call.token, configured)) return { status: 403, body: { error: 'bad_author_token' } };

  const method = call.method.toUpperCase();
  const path = call.path;
  const body = call.body ?? {};

  // --- dry run: the whole truth, nothing kept ------------------------------
  if (path === '/api/author/validate') {
    if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
    return publish(world, body, true);
  }

  // --- a compound draft, atomically ----------------------------------------
  // An item and the recipe that produces it can only land together: the item
  // alone has no source, the recipe alone names an unknown good. One draft,
  // one savepoint, one verdict.
  if (path === '/api/author/publish') {
    if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
    return publish(world, body, false);
  }

  // --- one definition of one kind ------------------------------------------
  const kindKey = KIND_ROUTES[path];
  if (kindKey) {
    if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
    return publish(world, { [kindKey]: [body] }, false);
  }

  // --- a new edge in the purposes graph ------------------------------------
  if (path === '/api/author/purpose') {
    if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
    const good = idOf(body.good);
    const verb = idOf(body.verb);
    if (!good || !verb) return { status: 400, body: { ok: false, error: 'bad_definition', problems: ['a purpose needs a good and a verb, both lowercase ids'] } };
    // `definePurpose` itself refuses output-from-nothing; nothing is repeated here.
    const r = definePurpose(world.db, {
      id: typeof body.id === 'string' ? body.id : undefined,
      good,
      verb,
      inputs: goodsMap(body.inputs),
      outputs: goodsMap(body.outputs),
      where: sOrNull(body.where),
      noteKey: s(body.noteKey, ''),
      addedBy: 'noir',
    });
    if (!r.ok) return { status: 422, body: { ok: false, error: r.reason } };
    const event = announce(world, { kind: 'purpose', id: r.id });
    return { status: 200, body: { ok: true, id: r.id, event } };
  }

  // --- a picture for the dataset -------------------------------------------
  // The gate is FORCED to 'none'. An external mind may add pictures; it may
  // never mark one reachable through somebody's private life - the
  // `adult_private` gate is granted by the world's own event log alone, and a
  // rule an external mind can author is a rule an external mind can weaken
  // (src/visual/dataset.ts, the two rules at the top).
  if (path === '/api/author/image') {
    if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
    const requestedGate = typeof body.gate === 'string' ? body.gate : 'none';
    try {
      const row = putImage(world.db, {
        subjectKind: body.subjectKind as 'place' | 'character' | 'item',
        subjectId: String(body.subjectId ?? ''),
        slot: String(body.slot ?? ''),
        url: String(body.url ?? ''),
        showWhen: body.showWhen as ShowWhen | undefined,
        priority: num(body.priority, 0),
        caption: sOrNull(body.caption),
        prompt: sOrNull(body.prompt),
        seed: typeof body.seed === 'number' ? body.seed : null,
        createdTick: world.tick,
        addedBy: 'noir',
        gate: 'none',
      });
      const event = announce(world, { kind: 'image', id: row.id });
      return {
        status: 200,
        body: {
          ok: true,
          image: { id: row.id, gate: row.gate, slot: row.slot, subjectKind: row.subjectKind, subjectId: row.subjectId },
          event,
          ...(requestedGate !== 'none' ? { note: 'gate_forced_none: an author may add pictures, never open gates' } : {}),
        },
      };
    } catch (e) {
      return { status: 422, body: { ok: false, error: e instanceof Error ? e.message : String(e) } };
    }
  }

  // --- read back what exists, so she designs against reality ---------------
  if (path.startsWith('/api/author/content/')) {
    if (method !== 'GET') return { status: 405, body: { error: 'method_not_allowed' } };
    const kind = path.slice('/api/author/content/'.length);
    const db = world.db;
    switch (kind) {
      case 'capabilities': return { status: 200, body: { kind, rows: listCapabilities(db) } };
      case 'item-types': return { status: 200, body: { kind, rows: listItemTypes(db) } };
      case 'building-types': return { status: 200, body: { kind, rows: listBuildingTypes(db) } };
      case 'building-levels': return { status: 200, body: { kind, rows: listBuildingLevels(db) } };
      case 'recipes': return { status: 200, body: { kind, rows: listRecipes(db) } };
      case 'purposes': return { status: 200, body: { kind, rows: allPurposes(db) } };
      case 'images': {
        const n = one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='images'")?.n
          ? all<{ subject_kind: string; subject_id: string; slot: string; gate: string; added_by: string }>(
              db, 'SELECT subject_kind, subject_id, slot, gate, added_by FROM images WHERE superseded_by IS NULL ORDER BY subject_kind, subject_id, slot')
          : [];
        return { status: 200, body: { kind, rows: n } };
      }
      case 'counts': return { status: 200, body: { kind, counts: contentCounts(db) } };
      default: return { status: 404, body: { error: 'no_such_kind', kinds: ['capabilities', 'item-types', 'building-types', 'building-levels', 'recipes', 'purposes', 'images', 'counts'] } };
    }
  }

  return { status: 404, body: { error: 'no_such_author_endpoint' } };
}
