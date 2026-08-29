// THE ADMINISTRATOR'S DOOR.
//
// Separation first: an administrator is an ACCOUNT FACT, never a world fact.
// The role lives beside the email in `data/accounts.sqlite`, no inhabitant can
// perceive it, and no event carries it. A player and an administrator may even
// be the same person at the same keyboard - what differs is which doors their
// session opens, and every door here checks the role, not the client.
//
// Two kinds of power, deliberately kept apart and labelled in the UI:
//
//   DEFINITIONS  (item types, recipes, building types, levels, capabilities)
//     go through `publishContent` in src/content/validate.ts - the same ten
//     invariants that bind the seed and would bind Noir. There is NO admin
//     bypass. An administrator who wants a money printer is refused in the
//     same words as anybody else, which is how we know the door works.
//
//   INSTANCES    (an actual place standing in the village)
//     are the administrator's prerogative: they write to `places` + `routes`
//     directly, because putting a building on the map is world-shaping, not
//     content authoring. The event log still records it with provenance.
//
// And one kind of sight: `GET /api/admin/state` reads WORLD TRUTH. The belief
// wall (ADR: agents get beliefs, never truth) exists to keep MINDS honest; the
// administrator is not a mind in the world, and pretending the operator cannot
// see the tables they run on would be theatre. The dashboard says this out
// loud in a banner so it is a stance, not a leak.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { all, one, pj, run, type DB } from '../core/db.ts';
import type { Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import { World } from '../world/engine.ts';
import { casteCensus } from '../world/caste.ts';
import { ensureShockTables } from '../world/shocks.ts';
import { ensureWarTables } from '../world/warfare.ts';
import { ensureBirthTables } from '../world/birth.ts';
import { ensureGranaryTables } from '../world/granary.ts';
import { ensureSeatTables } from '../world/seat.ts';
import { accountForSession, type Account } from './auth.ts';
import { HOUSE_NEG, HOUSE_ROOT, hashOf } from '../visual/identity.ts';
import { provider, providerNote, renderTo, type RenderSpec } from '../visual/render.ts';
import {
  contentCounts,
  ensureContentTables,
  getBuildingType,
  listBuildingLevels,
  listBuildingTypes,
  listCapabilities,
  listItemTypes,
  listRecipes,
  publishContent,
  retire,
  retireBuildingLevel,
  validateContent,
  type BuildingLevel,
  type BuildingType,
  type Capability,
  type ContentDraft,
  type ItemType,
  type Recipe,
} from '../content/index.ts';

/**
 * The one account promoted by rule. Everything else stays a player until an
 * administrator (or the operator, with sqlite3 in hand) says otherwise.
 */
const SEED_ADMIN_EMAIL = 'jan.zitko@sievert-consulting.cz';

// ---------------------------------------------------------------------------
// The role column, added the way every late column is added (see core/db.ts):
// CREATE-if-missing against whatever store is actually there, because an
// accounts file you have to destroy in order to update logs everybody out.
// core/db.ts itself is not touched - accounts predate the role, and the
// migration lives with the feature that needs it.
// ---------------------------------------------------------------------------

export function ensureAdminAccounts(accounts: DB): void {
  let present: { name: string }[] = [];
  try {
    present = accounts.prepare('PRAGMA table_info(accounts)').all() as unknown as { name: string }[];
  } catch {
    return; // no accounts table is not this module's problem
  }
  if (present.length === 0) return;
  if (!present.some((c) => c.name === 'role')) {
    try {
      accounts.exec("ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'player'");
    } catch {
      /* a column that cannot be added must not stop the world from opening */
    }
  }
  promoteSeedAdmin(accounts);
}

/** The seed rule: the named account is an admin whenever it exists. */
function promoteSeedAdmin(accounts: DB): void {
  try {
    run(accounts, "UPDATE accounts SET role = 'admin' WHERE email = ? AND role != 'admin'", SEED_ADMIN_EMAIL);
  } catch {
    /* role column missing: ensureAdminAccounts will add it first next boot */
  }
}

export function roleOf(accounts: DB, accountId: string): string {
  try {
    const r = one<{ role: string }>(accounts, 'SELECT role FROM accounts WHERE id = ?', accountId);
    return r ? r.role : 'player';
  } catch {
    // A store that has not been migrated yet holds no admins.
    return 'player';
  }
}

/**
 * The session behind this token, but only if the account holds the admin role.
 * The seed rule is applied lazily as well as at boot, so registering the seed
 * address on a running server does not require a restart to take effect.
 */
export function adminAccount(accounts: DB, token: string): Account | null {
  const account = accountForSession(accounts, token);
  if (!account) return null;
  if (account.email === SEED_ADMIN_EMAIL) promoteSeedAdmin(accounts);
  return roleOf(accounts, account.id) === 'admin' ? account : null;
}

// ---------------------------------------------------------------------------
// Small local helpers. `render` mirrors the one in server.ts: nested keys like
// `good.bread` in params resolve to words before the sentence is built.
// ---------------------------------------------------------------------------

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function render(locale: Locale, key: string, params: Record<string, string | number>): string {
  const resolved: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    resolved[k] = typeof v === 'string' && /^(good|office|phase|bond|imp|inj)\./.test(v) ? t(locale, v) : v;
  }
  return t(locale, key, resolved);
}

const dayOf = (tick: number): number => Math.floor(tick / 4) + 1;

// ---------------------------------------------------------------------------
// THE OVERVIEW - the whole village at a glance, from the truth tables.
// ---------------------------------------------------------------------------

export function adminState(world: World, locale: Locale): Record<string, unknown> {
  const db = world.db;
  ensureContentTables(db);
  ensureShockTables(db);
  ensureWarTables(db);
  ensureBirthTables(db);
  ensureGranaryTables(db);
  ensureSeatTables(db);

  const tick = world.tick;
  const alive = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1')?.n ?? 0;
  const dead = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 0')?.n ?? 0;

  // -- population -----------------------------------------------------------
  const deaths = all<{ cause: string | null; n: number }>(
    db,
    "SELECT death_cause AS cause, COUNT(*) AS n FROM characters WHERE alive = 0 GROUP BY death_cause ORDER BY n DESC",
  ).map((r) => ({ cause: t(locale, `death.${r.cause ?? 'age'}`), n: r.n }));
  const births = one<{ n: number }>(
    db, 'SELECT COUNT(*) AS n FROM pregnancies WHERE born_tick IS NOT NULL',
  )?.n ?? 0;
  const pregnancies = one<{ n: number }>(
    db, 'SELECT COUNT(*) AS n FROM pregnancies WHERE born_tick IS NULL',
  )?.n ?? 0;
  const conscripts = all<{ state: string; n: number }>(
    db, 'SELECT state, COUNT(*) AS n FROM conscripts GROUP BY state',
  );
  const away = conscripts.reduce((a, c) => a + c.n, 0);
  const minds = all<{ mind: string; n: number }>(
    db, 'SELECT mind, COUNT(*) AS n FROM characters WHERE alive = 1 GROUP BY mind',
  );

  // -- food -----------------------------------------------------------------
  // Day-meals: every unit of every edible good, weighted by how many days it
  // feeds. Purses and granaries both count - a sack in the common store is
  // still a sack.
  const foodByGood = all<{ good: string; qty: number; meals: number }>(
    db,
    `SELECT i.good, SUM(i.qty) AS qty, SUM(i.qty * it.food_days) AS meals
       FROM inventory i JOIN item_types it ON it.id = i.good AND it.retired = 0 AND it.food_days > 0
      GROUP BY i.good ORDER BY meals DESC`,
  ).map((r) => ({ good: t(locale, `good.${r.good}`), id: r.good, qty: Math.round(r.qty * 10) / 10, meals: Math.round(r.meals * 10) / 10 }));
  const granary = all<{ good: string; qty: number; meals: number }>(
    db,
    `SELECT g.good, SUM(g.qty) AS qty, SUM(g.qty * it.food_days) AS meals
       FROM granary_stores g JOIN item_types it ON it.id = g.good AND it.retired = 0 AND it.food_days > 0
      GROUP BY g.good ORDER BY meals DESC`,
  ).map((r) => ({ good: t(locale, `good.${r.good}`), id: r.good, qty: Math.round(r.qty * 10) / 10, meals: Math.round(r.meals * 10) / 10 }));
  const totalMeals =
    foodByGood.reduce((a, f) => a + f.meals, 0) + granary.reduce((a, f) => a + f.meals, 0);
  const holders = all<{ owner_id: string; name: string | null; meals: number }>(
    db,
    `SELECT i.owner_id, c.name, SUM(i.qty * it.food_days) AS meals
       FROM inventory i
       JOIN item_types it ON it.id = i.good AND it.retired = 0 AND it.food_days > 0
       LEFT JOIN characters c ON c.id = i.owner_id
      GROUP BY i.owner_id ORDER BY meals DESC LIMIT 8`,
  ).map((r) => ({ id: r.owner_id, name: r.name ?? r.owner_id, meals: Math.round(r.meals * 10) / 10 }));
  const reserves = one<{ avg: number; hungry: number; desperate: number; dying: number }>(
    db,
    `SELECT AVG(food_days) AS avg,
            SUM(CASE WHEN food_days < 1 THEN 1 ELSE 0 END) AS hungry,
            SUM(CASE WHEN food_days <= -5 THEN 1 ELSE 0 END) AS desperate,
            SUM(CASE WHEN food_days <= -7 THEN 1 ELSE 0 END) AS dying
       FROM characters WHERE alive = 1`,
  );

  // -- economy --------------------------------------------------------------
  const purseCoin = one<{ s: number }>(db, 'SELECT SUM(coin) AS s FROM characters')?.s ?? 0;
  const houseCoin = one<{ s: number }>(db, 'SELECT SUM(coin) AS s FROM houses')?.s ?? 0;
  const treasury = one<{ s: number }>(db, 'SELECT treasury AS s FROM world WHERE id = 1')?.s ?? 0;
  const inflow = one<{ s: number; n: number }>(db, 'SELECT SUM(coin) AS s, COUNT(*) AS n FROM inflows');
  const topPurses = all<{ id: string; name: string; coin: number }>(
    db, 'SELECT id, name, coin FROM characters WHERE alive = 1 ORDER BY coin DESC LIMIT 8',
  ).map((r) => ({ ...r, coin: Math.round(r.coin) }));
  const trades = all<{ type: string; payload: string }>(
    db, "SELECT type, payload FROM events WHERE type IN ('Bought','Sold') AND tick > ?", tick - 4,
  );
  const tradeVolume = trades.reduce((a, e) => {
    const p = pj<{ cost?: number; gain?: number }>(e.payload, {});
    return a + (p.cost ?? p.gain ?? 0);
  }, 0);

  // -- society --------------------------------------------------------------
  const castes = Object.entries(casteCensus(db)).map(([key, n]) => ({ caste: t(locale, key), n }));
  const bonds = all<{ kind: string; n: number }>(
    db, 'SELECT kind, COUNT(*) AS n FROM bonds WHERE until IS NULL GROUP BY kind ORDER BY n DESC',
  ).map((r) => ({ kind: t(locale, `bond.${r.kind}`), n: r.n }));

  // -- shocks ---------------------------------------------------------------
  const sky = one<{ brooding: number; last_shock: number }>(db, 'SELECT brooding, last_shock FROM sky WHERE id = 1');
  const ailing = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM ailments WHERE over = 0')?.n ?? 0;
  const war = one<{ war_intensity: number }>(db, 'SELECT war_intensity FROM outside_world WHERE id = 1');

  // -- the tail -------------------------------------------------------------
  const events = all<{ id: string; tick: number; type: string; text_key: string; text_params: string; actor_id: string | null; salience: number }>(
    db,
    'SELECT id, tick, type, text_key, text_params, actor_id, salience FROM events ORDER BY tick DESC, id DESC LIMIT 50',
  ).map((e) => ({
    id: e.id,
    day: dayOf(e.tick),
    tick: e.tick,
    type: e.type,
    salience: e.salience,
    actor: e.actor_id ? (world.character(e.actor_id)?.name ?? e.actor_id) : null,
    text: render(locale, e.text_key, pj<Record<string, string | number>>(e.text_params, {})),
  }));

  return {
    // The stance, stated where the client can print it, in the client's tongue.
    truth: locale === 'cs'
      ? 'Tento pohled čte pravdu světa. Zeď přesvědčení váže mysli ve světě; správce neváže.'
      : 'This view reads world truth. The belief wall binds minds in the world; it does not bind the administrator.',
    time: world.time(),
    population: {
      alive,
      dead,
      away,
      conscripts,
      births,
      pregnancies,
      deaths,
      minds,
    },
    food: {
      totalMeals: Math.round(totalMeals * 10) / 10,
      mealsPerHead: alive > 0 ? Math.round((totalMeals / alive) * 10) / 10 : 0,
      avgReserve: reserves ? Math.round((reserves.avg ?? 0) * 10) / 10 : 0,
      hungry: reserves?.hungry ?? 0,
      desperate: reserves?.desperate ?? 0,
      dying: reserves?.dying ?? 0,
      byGood: foodByGood,
      granary,
      holders,
    },
    economy: {
      coinSupply: Math.round(purseCoin + houseCoin + treasury),
      purses: Math.round(purseCoin),
      houses: Math.round(houseCoin),
      treasury: Math.round(treasury * 10) / 10,
      declaredInflows: { coin: Math.round(inflow?.s ?? 0), entries: inflow?.n ?? 0 },
      topPurses,
      tradesLastDay: trades.length,
      tradeVolumeLastDay: Math.round(tradeVolume * 10) / 10,
    },
    society: {
      castes,
      bonds,
      pregnancies,
      conscriptsAway: away,
    },
    shocks: {
      sky: sky ? { brooding: sky.brooding === 1, lastShockDay: sky.last_shock > 0 ? dayOf(sky.last_shock) : null } : null,
      ailing,
      warIntensity: war ? war.war_intensity : 0,
    },
    content: contentCounts(db),
    places: world.places().length,
    events,
  };
}

// ---------------------------------------------------------------------------
// THE CONSOLE - definitions through the validator, instances by prerogative.
// ---------------------------------------------------------------------------

/** Coerce a client draft into the shapes the store writes, admin provenance stamped. */
function normalizeDraft(body: Record<string, unknown>): ContentDraft {
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const num = (v: unknown, d: number): number => (Number.isFinite(Number(v)) ? Number(v) : d);
  const rec = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (v && typeof v === 'object') {
      for (const [k, q] of Object.entries(v as Record<string, unknown>)) out[k] = Number(q);
    }
    return out;
  };
  const caps = (v: unknown): string[] => arr<unknown>(v).map(String).filter(Boolean);

  return {
    capabilities: arr<Record<string, unknown>>(body.capabilities).map((c) => ({
      id: String(c.id ?? ''),
      nameKey: String(c.nameKey ?? `cap.${String(c.id ?? '')}`),
      note: String(c.note ?? ''),
      addedBy: 'admin',
    } satisfies Capability)),
    itemTypes: arr<Record<string, unknown>>(body.itemTypes).map((i) => ({
      id: String(i.id ?? ''),
      nameKey: String(i.nameKey ?? `good.${String(i.id ?? '')}`),
      capabilities: caps(i.capabilities),
      portability: num(i.portability, 10),
      decay: i.decay ? String(i.decay) : null,
      referencePrice: num(i.referencePrice, 0),
      foodDays: num(i.foodDays, 0),
      sourcedBy: i.sourcedBy ? String(i.sourcedBy) : null,
      addedBy: 'admin',
    } satisfies ItemType)),
    buildingTypes: arr<Record<string, unknown>>(body.buildingTypes).map((b) => ({
      id: String(b.id ?? ''),
      nameKey: String(b.nameKey ?? `place.${String(b.id ?? '')}`),
      capabilities: caps(b.capabilities),
      baseWorkSlots: num(b.baseWorkSlots, 0),
      baseStorage: num(b.baseStorage, 0),
      yields: b.yields && typeof b.yields === 'object'
        ? {
            good: String((b.yields as Record<string, unknown>).good ?? ''),
            cap: num((b.yields as Record<string, unknown>).cap, 0),
            regen: num((b.yields as Record<string, unknown>).regen, 0),
          }
        : null,
      defaultToll: num(b.defaultToll, 0),
      shiftWage: num(b.shiftWage, 2),
      adultsOnly: Boolean(b.adultsOnly),
      addedBy: 'admin',
    } satisfies BuildingType)),
    buildingLevels: arr<Record<string, unknown>>(body.buildingLevels).map((l) => ({
      type: String(l.type ?? ''),
      level: num(l.level, 1),
      costCoin: num(l.costCoin, 0),
      costMaterials: rec(l.costMaterials),
      costWorkerPhases: num(l.costWorkerPhases, 0),
      grantsSlots: num(l.grantsSlots, 0),
      grantsStorage: num(l.grantsStorage, 0),
      efficiency: num(l.efficiency, 1),
      throughput: num(l.throughput, 1),
      yieldMultiplier: num(l.yieldMultiplier, 1),
      unlocksRecipes: caps(l.unlocksRecipes),
      priceEffect: num(l.priceEffect, 0),
      addedBy: 'admin',
    } satisfies BuildingLevel)),
    recipes: arr<Record<string, unknown>>(body.recipes).map((r) => ({
      id: String(r.id ?? ''),
      mode: r.mode === 'gathering' ? 'gathering' : 'production',
      requiresCapability: String(r.requiresCapability ?? ''),
      inputs: rec(r.inputs),
      tools: rec(r.tools),
      workerCount: num(r.workerCount, 1),
      workerCapability: r.workerCapability ? String(r.workerCapability) : null,
      timePhases: num(r.timePhases, 1),
      outputs: rec(r.outputs),
      byproducts: rec(r.byproducts),
      drawsLand: Boolean(r.drawsLand),
      boundToType: r.boundToType ? String(r.boundToType) : null,
      addedBy: 'admin',
    } satisfies Recipe)),
  };
}

/** One POSTed definition of :kind, wrapped as a one-entry draft. */
function draftForKind(kind: string, body: Record<string, unknown>): ContentDraft | null {
  switch (kind) {
    case 'capability': return normalizeDraft({ capabilities: [body] });
    case 'item-type': return normalizeDraft({ itemTypes: [body] });
    case 'building-type': return normalizeDraft({ buildingTypes: [body] });
    case 'building-level': return normalizeDraft({ buildingLevels: [body] });
    case 'recipe': return normalizeDraft({ recipes: [body] });
    default: return null;
  }
}

const LIST_KINDS: Record<string, (db: DB) => unknown> = {
  'capabilities': listCapabilities,
  'item-types': listItemTypes,
  'items': listItemTypes,
  'building-types': listBuildingTypes,
  'buildings': listBuildingTypes,
  'building-levels': (db) => listBuildingLevels(db),
  'levels': (db) => listBuildingLevels(db),
  'recipes': listRecipes,
};

const RETIRE_TABLE: Record<string, 'capabilities' | 'item_types' | 'building_types' | 'recipes'> = {
  'capability': 'capabilities',
  'capabilities': 'capabilities',
  'item-type': 'item_types',
  'item-types': 'item_types',
  'items': 'item_types',
  'building-type': 'building_types',
  'building-types': 'building_types',
  'buildings': 'building_types',
  'recipe': 'recipes',
  'recipes': 'recipes',
};

// ---------------------------------------------------------------------------
// THE IMAGE DESK - one house style, enforced in code.
//
// The administrator types only the CORE of a prompt: what is in the picture.
// The framing for the subject kind and the four HOUSE_ROOT phrases are
// appended here, server-side, so every rendered picture keeps the one look the
// seed set - no matter how enthusiastic the prompt. The seed is deterministic
// per subject unless overridden, for the same reason portraits are: the same
// id must stay the same picture across regenerations.
//
// Pure composition is split from the HTTP handler so a test can prove the
// root is always present without standing a server up.
// ---------------------------------------------------------------------------

export type AdminRenderKind = 'thing' | 'place' | 'person';

const RENDER_FRAMING: Record<AdminRenderKind, string> = {
  thing: 'single object, centred, plain dark stone surface, nothing else',
  place: 'no people',
  person: 'head and shoulders portrait, plain dark background',
};

export type ComposedRender =
  | { ok: true; subjectId: string; kind: AdminRenderKind; spec: RenderSpec }
  | { ok: false; error: string };

/**
 * Turn a console request into a full RenderSpec, or refuse it. The subject id
 * becomes a filename under data/art, so it is held to one strict alphabet -
 * `../evil` is not a picture of anything.
 */
export function composeAdminRender(body: Record<string, unknown>): ComposedRender {
  const subjectId = String(body.subjectId ?? '').trim();
  if (!subjectId || !/^[a-z0-9_-]+$/i.test(subjectId)) return { ok: false, error: 'bad_subject' };
  const kind = String(body.kind ?? '') as AdminRenderKind;
  if (!(kind in RENDER_FRAMING)) return { ok: false, error: 'bad_kind' };
  const core = String(body.prompt ?? '').trim();
  if (!core) return { ok: false, error: 'empty_prompt' };
  const given = Number(body.seed);
  const seed = body.seed != null && body.seed !== '' && Number.isFinite(given)
    ? Math.abs(Math.round(given)) % 2_000_000_000
    : hashOf(`admin:${subjectId}`) % 2_000_000_000;
  return {
    ok: true,
    subjectId,
    kind,
    spec: {
      prompt: [core, RENDER_FRAMING[kind], ...HOUSE_ROOT].join(', '),
      negative: HOUSE_NEG[kind],
      seed,
      shape: kind === 'place' ? 'landscape_4_3' : 'square',
    },
  };
}

/**
 * The refusal a render request gets when no provider is configured - null when
 * one is. Factored out so the 503 is a testable fact, not an HTTP anecdote.
 */
export function renderGate(): { status: number; body: { error: string; note: string } } | null {
  if (provider() !== 'none') return null;
  return { status: 503, body: { error: 'no_renderer', note: providerNote() } };
}

/** A place id that cannot collide, on the same pattern as player bodies. */
function freshPlaceId(db: DB): string | null {
  for (let n = 1; n < 10_000; n++) {
    const candidate = `pl_a${String(n).padStart(4, '0')}`;
    if (!one<{ id: string }>(db, 'SELECT id FROM places WHERE id = ?', candidate)) return candidate;
  }
  return null;
}

/**
 * All /api/admin/* traffic. The caller (server.ts) has ALREADY verified the
 * session holds the admin role; nothing here re-litigates that, and nothing
 * here is reachable any other way.
 */
export async function handleAdmin(
  world: World,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  locale: Locale,
): Promise<void> {
  const path = url.pathname;
  const db = world.db;

  // --- the whole village at a glance --------------------------------------
  if (path === '/api/admin/state') {
    return json(res, 200, adminState(world, locale));
  }

  // --- dry run: every violation, nothing kept ------------------------------
  if (path === '/api/admin/content/validate' && req.method === 'POST') {
    const body = await readBody(req);
    const draft = normalizeDraft(body);
    const empty =
      !draft.capabilities?.length && !draft.itemTypes?.length && !draft.buildingTypes?.length &&
      !draft.buildingLevels?.length && !draft.recipes?.length;
    // An empty draft validates what is already published - a health check.
    const result = empty ? validateContent(db) : publishContent(db, draft, { dryRun: true });
    return json(res, 200, result);
  }

  // --- spawn: options for the instance form --------------------------------
  if (path === '/api/admin/spawn/options') {
    return json(res, 200, {
      kinds: listBuildingTypes(db).map((b) => ({ id: b.id, name: t(locale, b.nameKey) })),
      owners: world.livingCharacters().map((c) => ({ id: c.id, name: c.name, mind: c.mind })),
      places: world.places().map((p) => ({ id: p.id, name: p.name, region: p.region })),
      regions: [...new Set(world.places().map((p) => p.region))].sort(),
    });
  }

  // --- spawn: an INSTANCE, the admin's prerogative --------------------------
  //
  // Definitions go through the validator; instances do not, because "a place
  // now stands here" is not an economic rule, it is a fact on the map. The
  // building type must exist (so the instance can only be of a validated
  // kind), the owner must be living, and the road must lead somewhere real.
  if (path === '/api/admin/spawn/place' && req.method === 'POST') {
    const body = await readBody(req);
    const name = String(body.name ?? '').trim().slice(0, 48);
    const kind = String(body.kind ?? '');
    const region = (String(body.region ?? 'village').trim() || 'village').slice(0, 32);
    const ownerId = body.ownerId ? String(body.ownerId) : null;
    const connectTo = String(body.connectTo ?? '');
    const phases = Math.max(1, Math.min(8, Math.round(Number(body.phases ?? 1))));

    if (name.length < 2) return json(res, 400, { error: 'bad_name' });
    const type = getBuildingType(db, kind);
    if (!type) return json(res, 400, { error: 'unknown_building_type', known: listBuildingTypes(db).map((b) => b.id) });
    const owner = ownerId ? world.character(ownerId) : null;
    if (ownerId && (!owner || !owner.alive)) return json(res, 400, { error: 'owner_not_living' });
    const anchor = world.place(connectTo);
    if (!anchor) return json(res, 400, { error: 'unknown_connect_place' });
    if (one<{ id: string }>(db, 'SELECT id FROM places WHERE name = ? COLLATE NOCASE', name)) {
      return json(res, 409, { error: 'name_taken' });
    }
    const id = freshPlaceId(db);
    if (!id) return json(res, 503, { error: 'world_full' });

    // The instance inherits its type's defaults; the land, if the type has a
    // yield, starts with a full standing crop.
    run(
      db,
      `INSERT INTO places (id, name, kind, region, owner_id, toll, work_slots, level, hectares, yield_pool, yield_regen, yield_cap)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      id, name, kind, region, ownerId,
      type.defaultToll, type.baseWorkSlots,
      type.yields ? 1 : 0,
      type.yields ? type.yields.cap : 0,
      type.yields ? type.yields.regen : 0,
      type.yields ? type.yields.cap : 0,
    );
    run(db, 'INSERT OR REPLACE INTO routes (from_id, to_id, phases) VALUES (?, ?, ?)', id, anchor.id, phases);
    run(db, 'INSERT OR REPLACE INTO routes (from_id, to_id, phases) VALUES (?, ?, ?)', anchor.id, id, phases);

    // On the record, with provenance: the village saw an institution founded.
    world.emit({
      type: 'InstitutionFounded',
      placeId: id,
      actorId: ownerId,
      visibility: 'public',
      salience: 0.6,
      textKey: 'ev.institutionFounded',
      textParams: { actor: owner ? owner.name : 'The administration', name },
      payload: { addedBy: 'admin', kind, region, connectedTo: anchor.id, phases },
    });

    return json(res, 200, {
      ok: true,
      place: { id, name, kind, region, ownerId, level: 1, connectedTo: anchor.id, phases },
    });
  }

  // --- usage: who holds a good, and how it moved ---------------------------
  //
  // TRUTH, ON PURPOSE. This is the one page in the whole game where somebody
  // may see the quantities in other people's sacks. The belief wall exists to
  // keep MINDS honest; the operator reading the tables they run on is a
  // stance, stated in the banner, not a leak. Nothing here reaches a player.
  const usageMatch = path.match(/^\/api\/admin\/usage\/([A-Za-z0-9_-]+)$/);
  if (usageMatch) {
    const good = usageMatch[1];
    ensureGranaryTables(db);
    const purseQty = one<{ s: number }>(db, 'SELECT SUM(qty) AS s FROM inventory WHERE good = ?', good)?.s ?? 0;
    const granaryQty = one<{ s: number }>(db, 'SELECT SUM(qty) AS s FROM granary_stores WHERE good = ?', good)?.s ?? 0;
    const holders = all<{ id: string; name: string; mind: string; qty: number }>(
      db,
      `SELECT c.id, c.name, c.mind, i.qty
         FROM inventory i JOIN characters c ON c.id = i.owner_id AND c.alive = 1
        WHERE i.good = ? AND i.qty > 0
        ORDER BY i.qty DESC LIMIT 15`,
      good,
    ).map((r) => ({ ...r, qty: Math.round(r.qty * 10) / 10 }));

    // "Recently" is the last seven days. Production lands in Worked (recipe
    // outputs) and Gathered payloads; trade in Bought/Sold. There is no
    // separate ledger table - the event log IS the ledger.
    const recent = all<{ type: string; payload: string }>(
      db,
      "SELECT type, payload FROM events WHERE tick > ? AND type IN ('Worked', 'Gathered', 'Bought', 'Sold')",
      world.tick - 28,
    );
    let producedRecently = 0;
    let tradedRecently = 0;
    for (const e of recent) {
      const p = pj<{ good?: string; qty?: number; outputs?: Record<string, number> }>(e.payload, {});
      if (e.type === 'Worked' && p.outputs && Number.isFinite(p.outputs[good])) producedRecently += p.outputs[good];
      else if (e.type === 'Gathered' && p.good === good) producedRecently += p.qty ?? 0;
      else if ((e.type === 'Bought' || e.type === 'Sold') && p.good === good) tradedRecently += p.qty ?? 0;
    }
    return json(res, 200, {
      good,
      total: Math.round((purseQty + granaryQty) * 10) / 10,
      granary: Math.round(granaryQty * 10) / 10,
      holders,
      producedRecently: Math.round(producedRecently * 10) / 10,
      tradedRecently: Math.round(tradedRecently * 10) / 10,
    });
  }

  // --- render: the house style, read-only ----------------------------------
  if (path === '/api/admin/render/root') {
    return json(res, 200, {
      configured: provider() !== 'none',
      provider: providerNote(),
      root: HOUSE_ROOT.join(', '),
      negatives: HOUSE_NEG,
    });
  }

  // --- render: one picture, straight into the world's art directory --------
  //
  // The composed prompt is returned so the console can show exactly what was
  // sent - the administrator sees the root being appended, not just told.
  if (path === '/api/admin/render' && req.method === 'POST') {
    const body = await readBody(req);
    const composed = composeAdminRender(body);
    if (!composed.ok) return json(res, 400, { error: composed.error });
    const gate = renderGate();
    if (gate) return json(res, gate.status, gate.body);
    try {
      const artUrl = await renderTo(composed.subjectId, composed.spec);
      return json(res, 200, { url: artUrl, prompt: composed.spec.prompt, seed: composed.spec.seed });
    } catch (err) {
      return json(res, 502, { error: 'render_failed', detail: err instanceof Error ? err.message : String(err) });
    }
  }

  // --- content: list --------------------------------------------------------
  const listMatch = path.match(/^\/api\/admin\/content\/([a-z-]+)$/);
  if (listMatch && req.method !== 'POST') {
    const lister = LIST_KINDS[listMatch[1]];
    if (!lister) return json(res, 404, { error: 'unknown_kind', known: Object.keys(LIST_KINDS) });
    return json(res, 200, { kind: listMatch[1], counts: contentCounts(db), rows: lister(db) });
  }

  // --- content: publish one definition through the validator ----------------
  if (listMatch && req.method === 'POST') {
    const kind = listMatch[1];
    const body = await readBody(req);
    // A whole draft may also be posted at once to any of the aliases below.
    const draft = kind === 'draft' ? normalizeDraft(body) : draftForKind(kind, body);
    if (!draft) return json(res, 404, { error: 'unknown_kind', known: ['item-type', 'building-type', 'recipe', 'building-level', 'capability', 'draft'] });
    const result = publishContent(db, draft);
    return json(res, result.ok ? 200 : 422, result);
  }

  // --- content: retire, never delete ---------------------------------------
  const retireMatch = path.match(/^\/api\/admin\/content\/([a-z-]+)\/(.+)$/);
  if (retireMatch && req.method === 'DELETE') {
    const [, kind, rawId] = retireMatch;
    const id = decodeURIComponent(rawId);
    if (kind === 'building-level' || kind === 'building-levels' || kind === 'levels') {
      // A level is addressed as type#level.
      const [type, lvl] = id.split('#');
      if (!type || !Number.isFinite(Number(lvl))) return json(res, 400, { error: 'bad_level_id', hint: 'use type#level' });
      retireBuildingLevel(db, type, Number(lvl));
      return json(res, 200, { ok: true, retired: { kind: 'building-level', type, level: Number(lvl) } });
    }
    const table = RETIRE_TABLE[kind];
    if (!table) return json(res, 404, { error: 'unknown_kind', known: Object.keys(RETIRE_TABLE) });
    retire(db, table, id);
    return json(res, 200, { ok: true, retired: { kind, id } });
  }

  return json(res, 404, { error: 'no such admin endpoint' });
}
