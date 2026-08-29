// THE MODEL TRANSPORT
//
// One place where this repository talks to a language model, so that budget,
// caching, backpressure and failure are decided once instead of at every call
// site. Everything above this file (speech, voice) hands it a brief and gets
// back either words or null. It NEVER throws, and it never returns anything
// but text.
//
// It is not part of the world. Nothing here reads or writes world state, and
// no result of a call ever re-enters the simulation as a fact. A tick is still
// a pure function of (state, seed) with this file present or absent.
//
// THREE THINGS THIS FILE EXISTS TO GUARANTEE
//
//   1. A slow or dead model can never stall the village. Background work is
//      dropped the moment the pipe is full; only a call a person is actually
//      waiting on is allowed to queue, and even then briefly.
//   2. A dead model is noticed once, not thirty times a tick. Two consecutive
//      failures open a breaker and every call for the next minute returns null
//      instantly, with no socket opened at all. Without this, an unreachable
//      Tailscale host costs 30 s per character per tick.
//   3. The same facts give the same line. Ambient description is asked for on
//      every observation by every inhabitant, and almost all of those briefs
//      are identical - the bakery at noon with bread on the counter is one
//      brief, not thirty. The cache is what makes a language model affordable
//      at tick rate.
//
// ONE HARD-WON DETAIL, repeated from speech.ts because it is the single most
// important line in this layer: Qwen3.6 is a reasoning model, and asked
// politely for a sentence it will spend its whole budget thinking and return
// an empty string - 2359 reasoning tokens and 37 seconds for one line of
// dialogue. Seeding the assistant turn with the character's name skips
// deliberation entirely: 0 reasoning tokens, 1.6 seconds, and a better answer.
// Every call below therefore carries a prefill, and no call below asks for
// JSON.

/** Where an answer came from. */
export type Provider = 'local' | 'anthropic' | 'none';

/**
 * How urgently the caller needs this.
 *
 *   now     - a person clicked and is watching a spinner. May queue, briefly.
 *   ambient - nobody is waiting. Dropped without ceremony when the pipe is
 *             full, because a missing flourish costs nothing and a backlog
 *             costs everything.
 */
export type Urgency = 'now' | 'ambient';

export type AskOptions = {
  /** What this call is for. Accounting and stats only. */
  kind: string;
  system: string;
  user: string;
  /**
   * The assistant turn, seeded. Not a stylistic choice - see the header.
   * Usually the speaking character's name plus a colon.
   */
  prefill: string;
  urgency?: Urgency;
  maxTokens?: number;
  temperature?: number;
  /** Deterministic seed, so the same brief tends to produce the same words. */
  seed?: number;
  timeoutMs?: number;
  /** Omit to bypass the cache. Include for anything asked more than once. */
  cacheKey?: string;
  /**
   * Whether the prefill is part of the answer.
   *
   * Two kinds of prefill do two different jobs. `"Kirr:"` is a LABEL - it puts
   * the model in the character's mouth and is then thrown away. `"It is"` is
   * the OPENING OF THE SENTENCE, and throwing it away leaves a fragment. Set
   * this for the second kind and the two halves are rejoined, with the space
   * that a trim would otherwise have eaten.
   */
  keepPrefill?: boolean;
};

export type Answer = { text: string; provider: Provider; ms: number; cached: boolean };

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const LOCAL_URL = process.env.WORLD_LLM_URL || 'http://100.88.13.40:1234/v1/chat/completions';
const LOCAL_MODEL = process.env.WORLD_LLM_MODEL || 'qwen/qwen3.6-35b-a3b';
const CLOUD_MODEL = process.env.WORLD_CLOUD_MODEL || 'claude-opus-5';

const num = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

/**
 * How many calls may be in the air at once. LM Studio serialises a single
 * model anyway, so a bigger number does not buy throughput - it only turns one
 * slow answer into six slow answers.
 */
const MAX_INFLIGHT = num('WORLD_LLM_INFLIGHT', 2);
/** How many may wait for a slot. Beyond this, `now` calls are dropped too. */
const MAX_QUEUED = num('WORLD_LLM_QUEUE', 4);
/** Longest a queued call will wait for a slot before giving up on itself. */
const QUEUE_WAIT_MS = num('WORLD_LLM_QUEUE_WAIT_MS', 6_000);
const CACHE_MAX = num('WORLD_LLM_CACHE', 512);
/** Consecutive failures that open the breaker. */
const BREAK_AFTER = num('WORLD_LLM_BREAK_AFTER', 2);
const BREAK_MS = num('WORLD_LLM_BREAK_MS', 60_000);

/**
 * Measured, not guessed. The local model answers a village line in 200-500 ms
 * and the slowest call in the whole exercise was 1.4 s. The old 30 s ceiling
 * was inherited from before the prefill trick, when one reply genuinely took
 * 37 s - and it meant that with the workstation asleep, a player's first click
 * hung for half a minute before the breaker had seen enough to open.
 */
const DEFAULT_TIMEOUT: Record<Urgency, number> = { now: 12_000, ambient: 8_000 };

export function localConfigured(): boolean {
  return Boolean(LOCAL_URL) && process.env.WORLD_LLM_DISABLED !== '1';
}

export function llmProvider(): Provider {
  if (process.env.WORLD_LLM_DISABLED === '1') return 'none';
  if (LOCAL_URL) return 'local';
  return process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'none';
}

export function llmConfigured(): boolean {
  return llmProvider() !== 'none';
}

// ---------------------------------------------------------------------------
// A deterministic hash, for cache keys and for model seeds
// ---------------------------------------------------------------------------

/** FNV-1a. Used for cache keys and sampling seeds - never for world state. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Pick from a list by content rather than by chance. Two runs of the same world
 * choose the same line, which is what keeps the fallback prose replayable while
 * still differing between places, phases and people.
 */
export function pickBy<T>(items: readonly T[], key: string): T {
  return items[hash32(key) % items.length];
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

const cache = new Map<string, string>();

function cacheGet(key: string): string | null {
  const v = cache.get(key);
  if (v === undefined) return null;
  // Move to the end: a Map iterates in insertion order, so re-inserting is a
  // one-line LRU with no extra structure to keep correct.
  cache.delete(key);
  cache.set(key, v);
  return v;
}

function cacheSet(key: string, value: string): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    cache.delete(oldest.value);
  }
}

export function clearLlmCache(): void {
  cache.clear();
}

// ---------------------------------------------------------------------------
// Stats, so the cost of this layer is never a matter of opinion
// ---------------------------------------------------------------------------

export type LlmStats = {
  asked: number;
  answered: number;
  cached: number;
  dropped: number;
  failed: number;
  breakerOpen: boolean;
  inFlight: number;
  queued: number;
  cacheSize: number;
  totalMs: number;
  meanMs: number;
  byKind: Record<string, { n: number; ms: number; cached: number; dropped: number }>;
};

const stats = {
  asked: 0, answered: 0, cached: 0, dropped: 0, failed: 0, totalMs: 0,
  byKind: new Map<string, { n: number; ms: number; cached: number; dropped: number }>(),
};

function bump(kind: string, field: 'n' | 'cached' | 'dropped', ms = 0): void {
  let e = stats.byKind.get(kind);
  if (!e) {
    e = { n: 0, ms: 0, cached: 0, dropped: 0 };
    stats.byKind.set(kind, e);
  }
  e[field]++;
  e.ms += ms;
}

export function llmStats(): LlmStats {
  const byKind: Record<string, { n: number; ms: number; cached: number; dropped: number }> = {};
  for (const [k, v] of stats.byKind) byKind[k] = { ...v, ms: Math.round(v.ms) };
  return {
    asked: stats.asked,
    answered: stats.answered,
    cached: stats.cached,
    dropped: stats.dropped,
    failed: stats.failed,
    breakerOpen: breakerOpen(),
    inFlight,
    queued: queue.length,
    cacheSize: cache.size,
    totalMs: Math.round(stats.totalMs),
    meanMs: stats.answered > 0 ? Math.round(stats.totalMs / stats.answered) : 0,
    byKind,
  };
}

export function resetLlmStats(): void {
  stats.asked = 0; stats.answered = 0; stats.cached = 0;
  stats.dropped = 0; stats.failed = 0; stats.totalMs = 0;
  stats.byKind.clear();
}

// ---------------------------------------------------------------------------
// Breaker
// ---------------------------------------------------------------------------
//
// `Date.now` is used here and nowhere that matters. This file is IO, outside
// the world; a breaker measured in ticks would keep an unreachable host being
// dialled once per phase for as long as the world runs slowly, which is the
// exact failure it exists to prevent.

let consecutiveFailures = 0;
let openUntilMs = 0;

function breakerOpen(): boolean {
  return openUntilMs > Date.now();
}

function recordFailure(): void {
  consecutiveFailures++;
  if (consecutiveFailures >= BREAK_AFTER) openUntilMs = Date.now() + BREAK_MS;
}

function recordSuccess(): void {
  consecutiveFailures = 0;
  openUntilMs = 0;
}

/** Force the breaker shut - used by a health probe and by tests. */
export function resetBreaker(): void {
  recordSuccess();
}

// ---------------------------------------------------------------------------
// Backpressure
// ---------------------------------------------------------------------------

let inFlight = 0;
const queue: { release: () => void; expiresAt: number }[] = [];

function pump(): void {
  while (inFlight < MAX_INFLIGHT && queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    if (next.expiresAt <= Date.now()) continue; // gave up while waiting
    inFlight++;
    next.release();
  }
}

/** A slot, or null if the caller should give up now rather than pile on. */
function acquire(urgency: Urgency): Promise<boolean> {
  if (inFlight < MAX_INFLIGHT) {
    inFlight++;
    return Promise.resolve(true);
  }
  // Nobody is waiting on ambient colour. Dropping it is the correct answer and
  // the only one that keeps a backlog from forming.
  if (urgency === 'ambient' || queue.length >= MAX_QUEUED) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const entry = { release: () => resolve(true), expiresAt: Date.now() + QUEUE_WAIT_MS };
    queue.push(entry);
    setTimeout(() => {
      const i = queue.indexOf(entry);
      if (i >= 0) {
        queue.splice(i, 1);
        resolve(false);
      }
    }, QUEUE_WAIT_MS).unref?.();
  });
}

function release(): void {
  inFlight = Math.max(0, inFlight - 1);
  pump();
}

// ---------------------------------------------------------------------------
// The one entry point
// ---------------------------------------------------------------------------

/**
 * Ask for words. Returns null for every kind of "no" there is - no model
 * configured, the breaker open, the pipe full, a timeout, a bad status, an
 * empty answer - and the caller is expected to have a deterministic line ready
 * for exactly that case. There is no error path because there is nothing a
 * caller could usefully do differently.
 */
export async function ask(o: AskOptions): Promise<Answer | null> {
  const urgency = o.urgency ?? 'ambient';
  stats.asked++;

  if (o.cacheKey) {
    const hit = cacheGet(o.cacheKey);
    if (hit !== null) {
      stats.cached++;
      bump(o.kind, 'cached');
      return { text: hit, provider: 'local', ms: 0, cached: true };
    }
  }

  const provider = llmProvider();
  if (provider === 'none') {
    stats.dropped++;
    bump(o.kind, 'dropped');
    return null;
  }

  // A dead host is noticed once. Everything for the next minute is free.
  //
  // The cloud is the only reason not to drop outright, and only for a call
  // somebody is waiting on - escalating ambient scenery to a metered API
  // because the workstation is asleep is how a quiet afternoon turns into a
  // bill.
  const canEscalate = Boolean(process.env.ANTHROPIC_API_KEY) && urgency === 'now';
  if (breakerOpen() && !canEscalate) {
    stats.dropped++;
    bump(o.kind, 'dropped');
    return null;
  }

  const got = await acquire(urgency);
  if (!got) {
    stats.dropped++;
    bump(o.kind, 'dropped');
    return null;
  }

  const started = Date.now();
  try {
    const timeout = o.timeoutMs ?? DEFAULT_TIMEOUT[urgency];
    let raw: string | null = null;
    let from: Provider = provider;

    if (provider === 'local' && !breakerOpen()) {
      raw = await askLocal(o, timeout);
      if (raw) recordSuccess();
      else recordFailure();
    }
    // Local is primary; the cloud is an escalation, not the default. It is
    // tried once, and only for something somebody is waiting on - paying a
    // per-token bill for ambient scenery thirty times a tick is exactly the
    // workload you do not want to meter.
    if (!raw && process.env.ANTHROPIC_API_KEY && (urgency === 'now' || provider === 'anthropic')) {
      raw = await askCloud(o, Math.min(timeout, 25_000));
      if (raw) from = 'anthropic';
    }

    const text = raw === null ? null : assemble(o, raw);
    const ms = Date.now() - started;
    if (!text) {
      stats.failed++;
      bump(o.kind, 'dropped', ms);
      return null;
    }
    stats.answered++;
    stats.totalMs += ms;
    bump(o.kind, 'n', ms);
    if (o.cacheKey) cacheSet(o.cacheKey, text);
    return { text, provider: from, ms, cached: false };
  } catch {
    // Nothing a model does may reach the simulation as an exception.
    stats.failed++;
    bump(o.kind, 'dropped', Date.now() - started);
    return null;
  } finally {
    release();
  }
}

async function askLocal(o: AskOptions, timeoutMs: number): Promise<string | null> {
  try {
    const res = await fetch(LOCAL_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: LOCAL_MODEL,
        messages: [
          { role: 'system', content: o.system },
          { role: 'user', content: o.user },
          // THE PREFILL. Do not remove; see the header of this file.
          { role: 'assistant', content: o.prefill },
        ],
        max_tokens: o.maxTokens ?? 140,
        temperature: o.temperature ?? 0.85,
        ...(o.seed === undefined ? {} : { seed: o.seed >>> 0 }),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    // Returned UNTRIMMED on purpose: whether the completion opened with a
    // space is the difference between "You watch" and "Youwatch" once a
    // sentence-opening prefill is rejoined to it.
    const content = body(await res.json());
    return content.trim() === '' ? null : content;
  } catch {
    return null;
  }
}

function body(j: unknown): string {
  const b = j as { choices?: { message?: { content?: string } }[] };
  return b.choices?.[0]?.message?.content ?? '';
}

/**
 * Put the prefill back on the front when it was the start of the sentence
 * rather than a name tag, and normalise whitespace either way.
 */
function assemble(o: AskOptions, raw: string): string | null {
  if (!o.keepPrefill) return raw.trim() || null;
  const head = o.prefill.trimEnd();
  const tail = raw.trimStart();
  if (!tail) return head || null;
  // Join with a space, except where the completion opens with punctuation that
  // belongs tight against the word before it: "It is" + ", dusk" must not
  // become "It is , dusk".
  const glue = /^[,.;:!?'’")\]]/.test(tail) ? '' : ' ';
  return `${head}${glue}${tail}`.trim() || null;
}

async function askCloud(o: AskOptions, timeoutMs: number): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: CLOUD_MODEL,
        max_tokens: o.maxTokens ?? 200,
        system: o.system,
        // The same prefill trick, and here it does a second job: it stops the
        // answer opening with "Sure, here is what they might say".
        messages: [
          { role: 'user', content: o.user },
          { role: 'assistant', content: o.prefill },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
    return text.trim() === '' ? null : text;
  } catch {
    return null;
  }
}

/** Is the local endpoint answering at all? Used by health reporting only. */
export async function localHealth(): Promise<{ ok: boolean; ms: number; model: string }> {
  const started = Date.now();
  try {
    const base = LOCAL_URL.replace(/\/chat\/completions$/, '/models');
    const res = await fetch(base, { signal: AbortSignal.timeout(4_000) });
    const ok = res.ok;
    if (ok) recordSuccess();
    return { ok, ms: Date.now() - started, model: LOCAL_MODEL };
  } catch {
    return { ok: false, ms: Date.now() - started, model: LOCAL_MODEL };
  }
}
