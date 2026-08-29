// RENDERING
//
// One interface, two providers, and the world does not care which is behind it:
//
//   atelier - noir-core `/v1/images/*` (`noir.render/1`), which is ComfyUI on
//             your own hardware. Best identity consistency, needs the pod up.
//   fal     - fal.ai's hosted API. Works from a key alone, costs money per
//             image, and prompts leave the building.
//
// Whatever renders it, the result is DOWNLOADED and kept locally under
// `data/art/`. A world whose faces live on somebody else's CDN loses them the
// day that CDN expires a link, and a village that forgets what its people look
// like is worse than one that never knew.
//
// Nothing here is ever awaited by a tick. See ADR-0012.

import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  atelierConfig,
  atelierConfigured,
  render as atelierRender,
  job as atelierJob,
  capabilities as atelierCapabilities,
  type IdentityRef,
} from './atelier.ts';

export type Provider = 'atelier' | 'fal' | 'none';

export type RenderSpec = {
  prompt: string;
  negative?: string;
  seed?: number;
  /** 'square' for a portrait, 'landscape_4_3' for a place. */
  shape?: 'square' | 'landscape_4_3' | 'portrait_4_3';
  /**
   * The face this picture must be OF, rather than merely match the description
   * of. Absent for a place, a good, or the very first picture of a person -
   * that one is what everything afterwards refers back to.
   */
  identity?: IdentityRef;
};

/**
 * Pixels, not a ratio. `aspect: '4:3'` cannot tell a full-length portrait from
 * a landscape of a mill, and sending the wrong one crops people off at the
 * knees.
 */
const SIZES: Record<string, [number, number]> = {
  square: [1024, 1024],
  landscape_4_3: [1024, 768],
  portrait_4_3: [768, 1024],
};

/**
 * ONE directory for every picture in the world.
 *
 * The set was briefly split across `data/art` and `public/art` and the split
 * caused exactly the bug it looks like it would: a url named a file the server
 * never looked in. There is one directory now and it must stay that way.
 *
 * Overridable only so a test run can render into a scratch directory instead of
 * writing placeholder bytes over the real set. Nothing in the world sets it.
 */
export const ART_DIR = process.env.WORLD_ART_DIR || 'data/art';

export function provider(): Provider {
  const wanted = (process.env.ATELIER_PROVIDER || '').toLowerCase();
  if (wanted === 'fal' && process.env.FAL_KEY) return 'fal';
  if (wanted === 'atelier' && atelierConfigured()) return 'atelier';
  if (atelierConfigured()) return 'atelier';
  if (process.env.FAL_KEY) return 'fal';
  return 'none';
}

/** Where a subject's picture lives once it exists. */
export function artPath(subjectId: string): string {
  return join(ART_DIR, `${subjectId}.jpg`);
}

export function artUrl(subjectId: string): string | null {
  return existsSync(artPath(subjectId)) ? `/art/${subjectId}.jpg` : null;
}

const FAL_MODEL = process.env.FAL_MODEL || 'fal-ai/flux/schnell';

async function renderWithFal(spec: RenderSpec): Promise<string> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error('FAL_KEY not set');
  const res = await fetch(`https://fal.run/${FAL_MODEL}`, {
    method: 'POST',
    headers: { authorization: `Key ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      prompt: spec.prompt,
      image_size: spec.shape ?? 'square',
      num_images: 1,
      // The same seed for the same subject, every time: this is the only thing
      // holding a face together across regenerations on a model without
      // reference conditioning.
      seed: spec.seed,
      enable_safety_checker: false,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`fal ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { images?: { url: string }[] };
  const url = body.images && body.images[0] && body.images[0].url;
  if (!url) throw new Error('fal returned no image');
  return url;
}

async function renderWithAtelier(spec: RenderSpec): Promise<string> {
  const cfg = atelierConfig();
  const [width, height] = SIZES[spec.shape ?? 'square'] ?? SIZES.square;
  const submitted = await atelierRender(
    {
      prompt: spec.prompt,
      negative: spec.negative,
      seed: spec.seed,
      aspect: spec.shape === 'square' ? '1:1' : spec.shape === 'portrait_4_3' ? '3:4' : '4:3',
      width,
      height,
      // An anchor if we have one; otherwise plainly false. Sending `true` with
      // nothing to condition on used to be this file's bug: it read as "the
      // identity is handled" while the renderer went on painting from the
      // description, which is exactly how one woman became four.
      identity: spec.identity ?? false,
      requestedBy: 'world',
      intent: spec.identity ? 'world.portrait.identity' : 'world.portrait',
    },
    cfg,
  );
  const deadline = Date.now() + cfg.jobTimeoutMs;
  let j = submitted;
  while (Date.now() < deadline && (j.status === 'queued' || j.status === 'running')) {
    await new Promise((r) => setTimeout(r, cfg.pollIntervalMs));
    j = await atelierJob(submitted.jobId, cfg);
  }
  if (j.status !== 'succeeded' || !j.url) throw new Error(j.error || `atelier job ${j.status}`);
  return j.url;
}

/**
 * Render one picture and keep it. Returns the local URL, or null if there is no
 * provider - which is a normal state, not a failure.
 */
export async function renderTo(subjectId: string, spec: RenderSpec): Promise<string | null> {
  const p = provider();
  if (p === 'none') return null;
  const remote = p === 'fal' ? await renderWithFal(spec) : await renderWithAtelier(spec);

  const img = await fetch(remote, { signal: AbortSignal.timeout(60_000) });
  if (!img.ok) throw new Error(`could not fetch rendered image: HTTP ${img.status}`);
  const bytes = Buffer.from(await img.arrayBuffer());
  mkdirSync(ART_DIR, { recursive: true });
  writeFileSync(artPath(subjectId), bytes);
  return `/art/${subjectId}.jpg`;
}

/**
 * Can the current provider paint the same face twice?
 *
 * Only the atelier can, and only if the renderer behind it says so - which is
 * why this is `await capabilities()` and not a guess. fal's flux/schnell has no
 * reference conditioning at all, so with fal the honest answer is no and the
 * runner must not print anything that implies otherwise.
 */
export async function identityAvailable(): Promise<boolean> {
  if (provider() !== 'atelier') return false;
  const caps = await atelierCapabilities();
  return Boolean(caps?.identity);
}

export function providerNote(): string {
  switch (provider()) {
    case 'fal':
      return `rendering through fal.ai (${FAL_MODEL}) - no reference conditioning, so faces drift between slots`;
    case 'atelier':
      return 'rendering through the atelier (noir.render/1)';
    default:
      return 'no renderer configured - procedural portraits only';
  }
}
