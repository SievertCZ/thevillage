// THE ATELIER
//
// World's only door to image generation. It speaks the `noir.render/1` contract
// that ATLAS already uses (noir-core `/v1/images/*`, header `x-atelier-token`),
// and it knows nothing below that: not ComfyUI, not PuLID, not workflow nodes.
// Swapping the renderer changes nothing in this file, and World never learns
// what is behind the door.
//
// Configure with ATELIER_BASE_URL and ATELIER_TOKEN, typically a tailnet
// address. Until both are set this module is inert and the world falls back to
// the procedural portraits in `identity.ts` - which is a working state, not a
// degraded one.
//
// The hard rule, and the reason this is a separate process concern: A TICK
// NEVER WAITS FOR A PICTURE. Rendering takes seconds to minutes on a cold GPU.
// The world writes a request to a queue and moves on; the image arrives later
// or not at all. See ADR-0012.

import { all, one, run, type DB } from '../core/db.ts';

export type AtelierConfig = {
  baseUrl: string | undefined;
  token: string | undefined;
  jobTimeoutMs: number;
  pollIntervalMs: number;
};

export function atelierConfig(): AtelierConfig {
  return {
    baseUrl: process.env.ATELIER_BASE_URL || undefined,
    token: process.env.ATELIER_TOKEN || undefined,
    jobTimeoutMs: Number(process.env.ATELIER_JOB_TIMEOUT_MS ?? 600_000),
    pollIntervalMs: Number(process.env.ATELIER_POLL_INTERVAL_MS ?? 3_000),
  };
}

export function atelierConfigured(cfg = atelierConfig()): boolean {
  return Boolean(cfg.baseUrl && cfg.token);
}

/**
 * Five states rather than one boolean, matching the ATLAS client: "not healthy"
 * on its own does not say whether the capability is missing, switched off,
 * unreachable, or merely out of budget - and each of those wants a different
 * response from us.
 */
export type AtelierHealth = {
  configured: boolean;
  reachable: boolean;
  healthy: boolean;
  ready: boolean;
  reason: string | null;
  detail: string;
};

/**
 * WHO this picture is of, as far as World is willing to say.
 *
 * `anchor` is a url World already owns - the picture it decided was this
 * person's face. What the renderer DOES with it is the renderer's business:
 * ATLAS's client types this field the same way and its comment says the same
 * thing, "normalised on the Noir side". World does not know the word PuLID and
 * must not learn it.
 *
 * `weight` is how hard to hold the likeness, 0..1. High enough and every
 * picture is the same photograph; low enough and it is a stranger again.
 */
export type IdentityRef = {
  anchor?: string;
  weight?: number;
  angle?: string;
  expression?: string;
};

export type RenderRequest = {
  prompt: string;
  negative?: string;
  seed?: number;
  width?: number;
  height?: number;
  aspect?: string;
  /**
   * `false` for a thing or a place. `true` to ask for consistency with no
   * reference to offer. An object to name the reference - which is the only
   * form that actually makes one person look like one person, because the
   * other two leave the renderer painting from the description alone.
   */
  identity?: boolean | IdentityRef;
  requestedBy?: string;
  intent?: string;
};

export type RenderJob = {
  jobId: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | string;
  assetId?: string;
  url?: string;
  error?: string;
};

async function call<T>(cfg: AtelierConfig, path: string, init: RequestInit = {}): Promise<T> {
  if (!cfg.baseUrl || !cfg.token) throw new Error('atelier not configured');
  const res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      // Never logged, never echoed into world state.
      'x-atelier-token': cfg.token,
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`atelier ${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function health(cfg = atelierConfig()): Promise<AtelierHealth> {
  if (!atelierConfigured(cfg)) {
    return {
      configured: false,
      reachable: false,
      healthy: false,
      ready: false,
      reason: 'not_configured',
      detail: 'Set ATELIER_BASE_URL and ATELIER_TOKEN to enable rendered portraits.',
    };
  }
  try {
    const h = await call<Record<string, unknown>>(cfg, '/v1/images/health', { method: 'GET' });
    return {
      configured: true,
      reachable: true,
      healthy: Boolean(h.healthy ?? h.ok),
      ready: Boolean(h.ready ?? h.ok),
      reason: (h.reason as string) ?? null,
      detail: String(h.detail ?? ''),
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      healthy: false,
      ready: false,
      reason: 'unreachable',
      detail: String(err instanceof Error ? err.message : err),
    };
  }
}

/**
 * What the renderer behind the door can actually do.
 *
 * Worth asking rather than assuming, because `identity` is the one capability
 * whose absence is invisible in the output: a renderer that ignores the anchor
 * still returns a perfectly good picture of the wrong person. Asking first is
 * the difference between reporting "identity conditioning on" and having
 * quietly spent an hour of GPU time proving nothing.
 */
export type AtelierCapabilities = {
  contract: string;
  provider: string;
  operations: string[];
  identity: boolean;
  workflow: string | null;
};

export async function capabilities(cfg = atelierConfig()): Promise<AtelierCapabilities | null> {
  if (!atelierConfigured(cfg)) return null;
  try {
    const raw = await call<Record<string, any>>(cfg, '/v1/images/capabilities', { method: 'GET' });
    const workflows = (raw.workflows ?? []) as Record<string, any>[];
    const w = workflows.find((x) => (x.operation ?? 'render') === 'render') ?? workflows[0];
    return {
      contract: String(raw.contract ?? ''),
      provider: String(raw.provider ?? ''),
      operations: (raw.operations ?? []) as string[],
      identity: Boolean(w && Array.isArray(w.capabilities) && w.capabilities.includes('identity')),
      workflow: w ? String(w.id ?? '') : null,
    };
  } catch {
    // An older atelier may not serve this at all. Not knowing is not a failure;
    // it just means nobody may claim identity conditioning is on.
    return null;
  }
}

export async function render(req: RenderRequest, cfg = atelierConfig()): Promise<RenderJob> {
  const body: Record<string, unknown> = {
    prompt: req.prompt,
    identity: req.identity ?? false,
    requested_by: req.requestedBy ?? 'world',
  };
  if (req.negative) body.negative = req.negative;
  if (req.seed !== undefined) body.seed = req.seed;
  if (req.width) body.width = req.width;
  if (req.height) body.height = req.height;
  if (req.aspect) body.aspect = req.aspect;
  if (req.intent) body.intent = req.intent;
  const raw = await call<Record<string, unknown>>(cfg, '/v1/images/render', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalise(raw);
}

export async function job(jobId: string, cfg = atelierConfig()): Promise<RenderJob> {
  return normalise(await call<Record<string, unknown>>(cfg, `/v1/images/jobs/${jobId}`, { method: 'GET' }));
}

function normalise(raw: Record<string, unknown>): RenderJob {
  return {
    jobId: String(raw.job_id ?? raw.jobId ?? ''),
    status: String(raw.status ?? 'queued'),
    assetId: (raw.asset_id ?? raw.assetId) as string | undefined,
    url: (raw.url ?? raw.asset_url) as string | undefined,
    error: raw.error ? String(raw.error) : undefined,
  };
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export type RenderKind = 'portrait' | 'place' | 'event';

/** Enqueue a picture. Returns immediately; the world does not wait. */
export function enqueue(
  db: DB,
  id: string,
  kind: RenderKind,
  subjectId: string,
  payload: RenderRequest,
  tick: number,
  priority = 2,
): void {
  // One pending request per subject and kind is enough.
  const existing = one<{ id: string }>(
    db,
    "SELECT id FROM render_queue WHERE kind = ? AND subject_id = ? AND status IN ('queued','running')",
    kind,
    subjectId,
  );
  if (existing) return;
  run(
    db,
    `INSERT INTO render_queue (id, kind, subject_id, priority, payload, status, created_tick)
     VALUES (?, ?, ?, ?, ?, 'queued', ?)`,
    id,
    kind,
    subjectId,
    priority,
    JSON.stringify(payload),
    tick,
  );
}

export type QueueRow = {
  id: string;
  kind: string;
  subject_id: string;
  priority: number;
  payload: string;
  status: string;
};

export function pending(db: DB, limit = 4): QueueRow[] {
  return all<QueueRow>(
    db,
    "SELECT id, kind, subject_id, priority, payload, status FROM render_queue WHERE status = 'queued' ORDER BY priority ASC, rowid ASC LIMIT ?",
    limit,
  );
}

export function markQueue(db: DB, id: string, status: string, url?: string): void {
  run(
    db,
    'UPDATE render_queue SET status = ?, payload = json_set(payload, \'$.url\', ?) WHERE id = ?',
    status,
    url ?? null,
    id,
  );
}

/**
 * Drain the queue. Runs on its own timer, entirely outside the tick, and stops
 * quietly when there is no renderer configured. A failed render is recorded and
 * abandoned rather than retried forever - a picture is never worth blocking a
 * world over.
 */
export async function drain(db: DB, cfg = atelierConfig()): Promise<number> {
  if (!atelierConfigured(cfg)) return 0;
  const rows = pending(db, 2);
  let done = 0;
  for (const row of rows) {
    markQueue(db, row.id, 'running');
    try {
      const req = JSON.parse(row.payload) as RenderRequest;
      const submitted = await render(req, cfg);
      const deadline = Date.now() + cfg.jobTimeoutMs;
      let j = submitted;
      while (Date.now() < deadline && (j.status === 'queued' || j.status === 'running')) {
        await new Promise((r) => setTimeout(r, cfg.pollIntervalMs));
        j = await job(submitted.jobId, cfg);
      }
      if (j.status === 'succeeded' && j.url) {
        markQueue(db, row.id, 'ready', j.url);
        run(
          db,
          "UPDATE visual_identities SET status = 'ready', anchor_images = ? WHERE character_id = ? AND revision = (SELECT MAX(revision) FROM visual_identities WHERE character_id = ?)",
          JSON.stringify([j.url]),
          row.subject_id,
          row.subject_id,
        );
        done++;
      } else {
        markQueue(db, row.id, 'failed');
      }
    } catch {
      markQueue(db, row.id, 'failed');
    }
  }
  return done;
}

/** The URL of a finished render for this subject, if there is one. */
export function renderedUrl(db: DB, kind: RenderKind, subjectId: string): string | null {
  const r = one<{ payload: string }>(
    db,
    "SELECT payload FROM render_queue WHERE kind = ? AND subject_id = ? AND status = 'ready' ORDER BY rowid DESC LIMIT 1",
    kind,
    subjectId,
  );
  if (!r) return null;
  try {
    const p = JSON.parse(r.payload) as { url?: string };
    return p.url ?? null;
  } catch {
    return null;
  }
}
