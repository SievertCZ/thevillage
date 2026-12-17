// THE IMAGE DATASET
//
// Content Canon 0.1 §IV. Every place, every person and every good carries a SET
// of pictures rather than a picture. Three slots for a place, four for a person,
// and both numbers are a floor: the administration, Noir, or any external mind
// may bind a further image to whatever moment reveals it.
//
// The thing that makes this a content system instead of an art folder is
// `showWhen`. A picture that appears when the mill burns down is storytelling.
// The same picture always on screen is decoration. So `showWhen` is DATA - a
// small predicate tree that anybody may write over the API without shipping
// code - and this file is its evaluator.
//
// Two rules are deliberately NOT expressible in `showWhen`, because a rule that
// an external mind can author is a rule an external mind can weaken:
//
//   1. The `gate` column. An image gated `adult_private` is unreachable unless
//      BOTH people are adults and the world's own event log says the two of them
//      actually reached that rung together. No predicate can grant it, because
//      the gate is checked before the predicate is even read.
//   2. Deletion. Rows are superseded, never removed (canon §14 of the ATLAS
//      rules, and plain honesty: the chronicle does not get edited).
//
// Self-contained: creates its own tables on first use, touches no other schema.

import { all, one, run, type DB } from '../core/db.ts';

// ---------------------------------------------------------------------------
// The row
// ---------------------------------------------------------------------------

export const SUBJECT_KINDS = ['place', 'character', 'item'] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

export const ADDED_BY = ['seed', 'admin', 'noir', 'claude'] as const;
export type AddedBy = (typeof ADDED_BY)[number];

/**
 * `none` is an ordinary picture. `adult_private` is the state-of-dress slot: it
 * is never returned to a viewer who has not, in the world, reached that rung
 * with this person - and never for anybody under 18 on either side.
 */
export const GATES = ['none', 'adult_private'] as const;
export type Gate = (typeof GATES)[number];

export type ImageRow = {
  id: string;
  subjectKind: SubjectKind;
  subjectId: string;
  slot: string;
  url: string;
  showWhen: ShowWhen;
  addedBy: AddedBy;
  gate: Gate;
  /** Higher wins when two images are eligible at the same moment. */
  priority: number;
  /** What the picture is of, in words. For the administration, and for alt text. */
  caption: string | null;
  /** The prompt and seed that made it, so it can be made again the same way. */
  prompt: string | null;
  seed: number | null;
  createdTick: number;
  createdAt: string;
  /** The id of the row that replaced this one. History is never deleted. */
  supersededBy: string | null;
  supersedeReason: string | null;
};

// ---------------------------------------------------------------------------
// showWhen: a predicate you can post as JSON
// ---------------------------------------------------------------------------

export const OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists'] as const;
export type Op = (typeof OPS)[number];

/**
 * One comparison against one fact of the current situation.
 *
 *   { fact: 'place.level',  op: 'gt',       value: 1 }
 *   { fact: 'inside',       op: 'eq',       value: true }
 *   { fact: 'event.type',   op: 'eq',       value: 'Fire' }
 *   { fact: 'flags',        op: 'contains', value: 'after_the_fire' }
 *   { fact: 'season',       op: 'in',       value: ['autumn', 'winter'] }
 */
export type Comparison = { fact: string; op: Op; value?: unknown };

export type ShowWhen =
  | { always: true }
  | { all: ShowWhen[] }
  | { any: ShowWhen[] }
  | { not: ShowWhen }
  | Comparison;

export const ALWAYS: ShowWhen = { always: true };

/**
 * What the world is like at the moment somebody asks for a picture. Everything
 * is optional: a fact that is absent simply fails its comparison rather than
 * throwing, so a predicate written against a fact this caller did not supply
 * hides its image instead of breaking the page.
 */
export type ImageContext = {
  /** Who is looking. Gates and bonds are computed relative to this person. */
  viewerId?: string | null;
  /** True when the viewer is standing in the place, not looking at it. */
  inside?: boolean;
  season?: string;
  tick?: number;
  day?: number;
  phase?: string;
  /** The event being illustrated, when a picture is asked for on behalf of one. */
  event?: { type?: string; id?: string; [k: string]: unknown } | null;
  /** Free-form world states the caller wants to expose: 'fair_day', 'after_the_fire'. */
  flags?: string[];
  place?: Record<string, unknown>;
  character?: Record<string, unknown>;
  item?: Record<string, unknown>;
  /** The bond kind between viewer and subject, if any. */
  bond?: string | null;
  /** How far the two of them have actually got: none | flirt | court | kiss | intimacy. */
  rung?: string;
  [k: string]: unknown;
  /** Company paid for and given, between the viewer and this person. */
  paidCompany?: boolean;
};

const MAX_DEPTH = 8;

function factOf(ctx: ImageContext, path: string): unknown {
  let cur: unknown = ctx;
  for (const part of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function compare(c: Comparison, ctx: ImageContext): boolean {
  const actual = factOf(ctx, String(c.fact ?? ''));
  switch (c.op) {
    case 'exists':
      return c.value === false ? actual === undefined || actual === null : actual !== undefined && actual !== null;
    case 'eq':
      return actual === c.value;
    case 'ne':
      return actual !== c.value;
    case 'in':
      return Array.isArray(c.value) && c.value.some((v) => v === actual);
    case 'contains':
      if (Array.isArray(actual)) return actual.some((v) => v === c.value);
      if (typeof actual === 'string' && typeof c.value === 'string') return actual.includes(c.value);
      return false;
    default: {
      const a = num(actual);
      const b = num(c.value);
      if (a === null || b === null) return false;
      if (c.op === 'gt') return a > b;
      if (c.op === 'gte') return a >= b;
      if (c.op === 'lt') return a < b;
      if (c.op === 'lte') return a <= b;
      return false;
    }
  }
}

/**
 * Evaluate a predicate against the moment. Never throws: a malformed predicate
 * is FALSE, which hides one picture rather than breaking a scene. That is the
 * correct failure direction for content somebody else wrote.
 */
export function evaluateShowWhen(pred: unknown, ctx: ImageContext, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if (pred === null || typeof pred !== 'object') return false;
  const p = pred as Record<string, unknown>;
  if (p.always === true) return true;
  if (Array.isArray(p.all)) return p.all.every((s) => evaluateShowWhen(s, ctx, depth + 1));
  if (Array.isArray(p.any)) return p.any.some((s) => evaluateShowWhen(s, ctx, depth + 1));
  if (p.not !== undefined) return !evaluateShowWhen(p.not, ctx, depth + 1);
  if (typeof p.fact === 'string' && typeof p.op === 'string' && (OPS as readonly string[]).includes(p.op)) {
    return compare(p as unknown as Comparison, ctx);
  }
  return false;
}

/**
 * Checked at WRITE time, so a nonsense predicate is refused at the door rather
 * than silently hiding an image forever. Returns the reason, or null when good.
 */
export function validateShowWhen(pred: unknown, depth = 0): string | null {
  if (depth > MAX_DEPTH) return 'showWhen nested too deep';
  if (pred === null || typeof pred !== 'object' || Array.isArray(pred)) return 'showWhen must be an object';
  const p = pred as Record<string, unknown>;
  if (p.always === true) return null;
  for (const key of ['all', 'any'] as const) {
    if (p[key] !== undefined) {
      if (!Array.isArray(p[key]) || (p[key] as unknown[]).length === 0) return `${key} must be a non-empty array`;
      for (const s of p[key] as unknown[]) {
        const err = validateShowWhen(s, depth + 1);
        if (err) return err;
      }
      return null;
    }
  }
  if (p.not !== undefined) return validateShowWhen(p.not, depth + 1);
  if (typeof p.fact !== 'string' || p.fact.length === 0) return 'a leaf needs a fact';
  if (typeof p.op !== 'string' || !(OPS as readonly string[]).includes(p.op)) return `op must be one of ${OPS.join(', ')}`;
  if (p.op === 'in' && !Array.isArray(p.value)) return "op 'in' needs an array value";
  return null;
}

// ---------------------------------------------------------------------------
// Schema. Created here, on first use, so no other module's file is touched.
// ---------------------------------------------------------------------------

let ensured: WeakSet<object> = new WeakSet();

export function ensureImageSchema(db: DB): void {
  if (ensured.has(db as unknown as object)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS images (
      id               TEXT PRIMARY KEY,
      subject_kind     TEXT NOT NULL,
      subject_id       TEXT NOT NULL,
      slot             TEXT NOT NULL,
      url              TEXT NOT NULL,
      show_when        TEXT NOT NULL DEFAULT '{"always":true}',
      added_by         TEXT NOT NULL DEFAULT 'seed',
      gate             TEXT NOT NULL DEFAULT 'none',
      priority         INTEGER NOT NULL DEFAULT 0,
      caption          TEXT,
      prompt           TEXT,
      seed             INTEGER,
      created_tick     INTEGER NOT NULL DEFAULT 0,
      created_at       TEXT NOT NULL DEFAULT '',
      superseded_by    TEXT,
      supersede_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS images_subject
      ON images (subject_kind, subject_id, superseded_by);
    CREATE UNIQUE INDEX IF NOT EXISTS images_slot_url
      ON images (subject_kind, subject_id, slot, url);
  `);
  ensured.add(db as unknown as object);
}

type Raw = {
  id: string;
  subject_kind: string;
  subject_id: string;
  slot: string;
  url: string;
  show_when: string;
  added_by: string;
  gate: string;
  priority: number;
  caption: string | null;
  prompt: string | null;
  seed: number | null;
  created_tick: number;
  created_at: string;
  superseded_by: string | null;
  supersede_reason: string | null;
};

function hydrate(r: Raw): ImageRow {
  let showWhen: ShowWhen = ALWAYS;
  try {
    const parsed = JSON.parse(r.show_when) as unknown;
    if (parsed && typeof parsed === 'object') showWhen = parsed as ShowWhen;
  } catch {
    // A row whose predicate no longer parses is treated as never shown, not as
    // always shown. Silence is the safe direction.
    showWhen = { fact: '__unparseable', op: 'exists' };
  }
  return {
    id: r.id,
    subjectKind: r.subject_kind as SubjectKind,
    subjectId: r.subject_id,
    slot: r.slot,
    url: r.url,
    showWhen,
    addedBy: r.added_by as AddedBy,
    gate: r.gate as Gate,
    priority: r.priority,
    caption: r.caption,
    prompt: r.prompt,
    seed: r.seed,
    createdTick: r.created_tick,
    createdAt: r.created_at,
    supersededBy: r.superseded_by,
    supersedeReason: r.supersede_reason,
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export type PutImage = {
  subjectKind: SubjectKind;
  subjectId: string;
  slot: string;
  url: string;
  showWhen?: ShowWhen;
  addedBy?: AddedBy;
  gate?: Gate;
  priority?: number;
  caption?: string | null;
  prompt?: string | null;
  seed?: number | null;
  createdTick?: number;
  id?: string;
};

function idFor(p: PutImage): string {
  const key = `${p.subjectKind}|${p.subjectId}|${p.slot}|${p.url}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const base = `img_${p.subjectKind[0]}_${p.subjectId}_${p.slot}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 80);
  // The suffix is what keeps two images in one slot - a winter exterior and a
  // summer one - from fighting over a primary key.
  return `${base}_${(h >>> 0).toString(36)}`;
}

/**
 * Add or replace an image. Re-putting the same subject+slot+url updates that row
 * in place (a regeneration of the same picture is not a new fact); a DIFFERENT
 * url in the same slot is a new row that sits alongside, because two pictures may
 * legitimately share a slot under different conditions - a winter exterior and a
 * summer one are both `exterior`.
 */
export function putImage(db: DB, p: PutImage): ImageRow {
  ensureImageSchema(db);
  if (!(SUBJECT_KINDS as readonly string[]).includes(p.subjectKind)) throw new Error(`bad subjectKind ${p.subjectKind}`);
  if (!p.subjectId) throw new Error('subjectId required');
  if (!p.slot || !/^[a-z0-9_]{1,48}$/.test(p.slot)) throw new Error(`slot must be lowercase a-z0-9_ (got ${p.slot})`);
  if (!p.url) throw new Error('url required');
  const showWhen = p.showWhen ?? ALWAYS;
  const bad = validateShowWhen(showWhen);
  if (bad) throw new Error(`showWhen: ${bad}`);
  const addedBy = p.addedBy ?? 'seed';
  if (!(ADDED_BY as readonly string[]).includes(addedBy)) throw new Error(`bad addedBy ${addedBy}`);
  const gate = p.gate ?? 'none';
  if (!(GATES as readonly string[]).includes(gate)) throw new Error(`bad gate ${gate}`);

  const existing = one<Raw>(
    db,
    'SELECT * FROM images WHERE subject_kind = ? AND subject_id = ? AND slot = ? AND url = ?',
    p.subjectKind,
    p.subjectId,
    p.slot,
    p.url,
  );
  const id = existing ? existing.id : (p.id ?? idFor(p));
  run(
    db,
    `INSERT INTO images (id, subject_kind, subject_id, slot, url, show_when, added_by, gate, priority,
                         caption, prompt, seed, created_tick, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subject_kind, subject_id, slot, url) DO UPDATE SET
       show_when = excluded.show_when,
       added_by  = excluded.added_by,
       gate      = excluded.gate,
       priority  = excluded.priority,
       caption   = excluded.caption,
       prompt    = excluded.prompt,
       seed      = excluded.seed`,
    id,
    p.subjectKind,
    p.subjectId,
    p.slot,
    p.url,
    JSON.stringify(showWhen),
    addedBy,
    gate,
    p.priority ?? 0,
    p.caption ?? null,
    p.prompt ?? null,
    p.seed ?? null,
    p.createdTick ?? 0,
    new Date().toISOString(),
  );
  const row = one<Raw>(db, 'SELECT * FROM images WHERE id = ?', id);
  if (!row) throw new Error('image row vanished after write');
  return hydrate(row);
}

/**
 * Retire an image without erasing it. The chronicle keeps what was true once;
 * a picture that was wrong is marked wrong, not made to have never existed.
 */
export function supersedeImage(db: DB, id: string, replacementId: string | null, reason: string): void {
  ensureImageSchema(db);
  run(db, 'UPDATE images SET superseded_by = ?, supersede_reason = ? WHERE id = ?', replacementId ?? 'retired', reason, id);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function listImages(db: DB, subjectKind: SubjectKind, subjectId: string, includeSuperseded = false): ImageRow[] {
  ensureImageSchema(db);
  const rows = all<Raw>(
    db,
    `SELECT * FROM images WHERE subject_kind = ? AND subject_id = ?
      ${includeSuperseded ? '' : 'AND superseded_by IS NULL'}
      ORDER BY priority DESC, rowid ASC`,
    subjectKind,
    subjectId,
  );
  return rows.map(hydrate);
}

export function imagesInSlot(db: DB, subjectKind: SubjectKind, subjectId: string, slot: string): ImageRow[] {
  return listImages(db, subjectKind, subjectId).filter((r) => r.slot === slot);
}

export function countImages(db: DB): { total: number; bySlot: Record<string, number> } {
  ensureImageSchema(db);
  const rows = all<{ slot: string; n: number }>(
    db,
    'SELECT slot, COUNT(*) AS n FROM images WHERE superseded_by IS NULL GROUP BY slot ORDER BY n DESC',
  );
  const bySlot: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    bySlot[r.slot] = r.n;
    total += r.n;
  }
  return { total, bySlot };
}

// ---------------------------------------------------------------------------
// The gate. Code, not data, and it is checked first.
// ---------------------------------------------------------------------------

/**
 * Whether a gated image may be considered at all. The `adult_private` gate asks
 * the CONTEXT, which the caller fills from the world's own event log - so the
 * only way to see it is to have actually been there, with consent, in the world.
 *
 * Everything here is a conjunction of positives: an absent fact denies.
 */
export function gateOpen(row: ImageRow, ctx: ImageContext): boolean {
  if (row.gate === 'none') return true;
  if (row.gate !== 'adult_private') return false;
  // Both people adult...
  if (ctx.character?.adult !== true) return false;
  if (ctx.viewerAdult !== true) return false;
  // ...and the two of them actually got there IN THE WORLD: either the ladder
  // reached intimacy between them, or company was paid for and given here,
  // which is the same door by another key and just as real a fact in the log.
  if (ctx.rung !== 'intimacy' && ctx.paidCompany !== true) return false;
  // ...and you are looking at somebody, not at a list.
  if (!ctx.viewerId || ctx.viewerId === ctx.character?.id) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * When a slot has never been generated, what stands in for it. Data, so a new
 * slot can declare its own retreat without a release.
 *
 * `undress` has no fallback ON PURPOSE. Standing a clothed portrait in for it
 * would be harmless, and showing SOMETHING where the honest answer is "there is
 * no such picture" is exactly the habit that makes a gate leak.
 */
export const FALLBACK_CHAIN: Record<string, string[]> = {
  // places
  exterior: [],
  interior: ['exterior'],
  improved: ['exterior'],
  // people
  portrait: [],
  full: ['portrait'],
  risen: ['portrait'],
  undress: [],
  // goods
  icon: [],
};

export type Resolved = {
  url: string;
  /** The slot actually served, which may not be the slot asked for. */
  slot: string;
  /** The slot that was asked for and had nothing eligible. */
  askedFor: string | null;
  /** dataset | fallback | procedural */
  source: 'dataset' | 'fallback' | 'procedural';
  caption: string | null;
  imageId: string | null;
};

/**
 * The procedural woodcut. Not an apology - it is the world's own visual language
 * and it is always available, which is why nothing here can ever return nothing.
 */
export function proceduralUrl(subjectKind: SubjectKind, subjectId: string): string {
  if (subjectKind === 'character') return `/api/portrait/${subjectId}.svg`;
  if (subjectKind === 'place') return `/api/place/${subjectId}.svg?size=320`;
  return `/art/good_${subjectId}.jpg`;
}

function eligible(db: DB, kind: SubjectKind, id: string, ctx: ImageContext): ImageRow[] {
  return listImages(db, kind, id).filter((r) => gateOpen(r, ctx) && evaluateShowWhen(r.showWhen, ctx));
}

/**
 * The one call the rest of the world makes.
 *
 *   resolveImage(db, 'place', 'pl_mill', { inside: true })
 *   resolveImage(db, 'character', 'ch_mara', ctx, 'full')
 *
 * With no slot it answers "the best picture of this, right now", which is what
 * a map pin or a list row wants: the highest-priority eligible image, so an
 * `after_the_fire` picture posted by an external mind at priority 10 takes over
 * the mill's tile the moment the mill burns, and gives it back when it does not.
 */
export function resolveImage(
  db: DB,
  subjectKind: SubjectKind,
  subjectId: string,
  ctx: ImageContext = {},
  slot: string | null = null,
): Resolved {
  ensureImageSchema(db);
  const rows = eligible(db, subjectKind, subjectId, ctx);

  const best = (candidates: ImageRow[]): ImageRow | null => {
    if (candidates.length === 0) return null;
    let winner = candidates[0];
    for (const c of candidates) {
      if (c.priority > winner.priority) winner = c;
      else if (c.priority === winner.priority && c.createdAt > winner.createdAt) winner = c;
    }
    return winner;
  };

  if (slot === null) {
    const w = best(rows);
    if (w) return { url: w.url, slot: w.slot, askedFor: null, source: 'dataset', caption: w.caption, imageId: w.id };
    return {
      url: proceduralUrl(subjectKind, subjectId),
      slot: 'procedural',
      askedFor: null,
      source: 'procedural',
      caption: null,
      imageId: null,
    };
  }

  const direct = best(rows.filter((r) => r.slot === slot));
  if (direct) {
    return { url: direct.url, slot: direct.slot, askedFor: slot, source: 'dataset', caption: direct.caption, imageId: direct.id };
  }

  for (const alt of FALLBACK_CHAIN[slot] ?? []) {
    const w = best(rows.filter((r) => r.slot === alt));
    if (w) return { url: w.url, slot: w.slot, askedFor: slot, source: 'fallback', caption: w.caption, imageId: w.id };
  }

  // A slot with an empty chain and nothing generated returns the procedural
  // mark - EXCEPT the gated one, where "nothing" is the honest answer and the
  // caller is expected to show no picture at all.
  if (slot === 'undress') {
    return { url: '', slot: 'undress', askedFor: slot, source: 'procedural', caption: null, imageId: null };
  }
  return {
    url: proceduralUrl(subjectKind, subjectId),
    slot: 'procedural',
    askedFor: slot,
    source: 'procedural',
    caption: null,
    imageId: null,
  };
}
