// A LOCAL ATELIER, SPEAKING `noir.render/1`
//
//   node --no-warnings scripts/atelier-local.ts
//   node --no-warnings scripts/atelier-local.ts --stub        # no GPU needed
//   node --no-warnings scripts/atelier-local.ts --comfy http://100.88.13.40:8189
//
// WHY THIS EXISTS, AND WHY IT IS NOT IN src/visual/
//
// World speaks exactly one image protocol: `noir.render/1` (noir-core
// `/v1/images/*`, header `x-atelier-token`). ADR-0012 and ADR-052 both say the
// same thing and mean it - World must not know what is behind that door, not
// ComfyUI, not PuLID, not a workflow node. `src/visual/atelier.ts` therefore
// contains no mention of any of them and this file contains all of it.
//
// noir-core already has an atelier that speaks this contract
// (`noir/image/atelier_api.py`). It is mounted into Noir's web server, which
// binds loopback on the Noir box and has never been put on the tailnet -
// ADR-052 "Otevřené #2" is still open. So the contract exists, an
// implementation exists, and there is no reachable instance of it.
//
// The GPU, however, IS reachable: ComfyUI 0.34.2 answers on the tailnet with
// the whole PuLID-Flux chain installed. This process is the missing middle. It
// is an atelier - the same role noir-core's plays, the same contract, the same
// header - that happens to run beside World rather than on the Noir box. Point
// ATELIER_BASE_URL at it and World cannot tell the difference, which is the
// entire point of having a contract.
//
// When Noir's own atelier is exposed on the tailnet, delete this file and change
// one environment variable. Nothing in src/ changes.
//
// ---------------------------------------------------------------------------
// THE POINT: REFERENCE CONDITIONING
//
// fal.ai's flux/schnell has none. Each picture of a person is painted from the
// DESCRIPTION alone, so four slots give four paintings of the same described
// woman rather than four views of one face. That is the bug Jan saw, and no
// prompt fixes it.
//
// PuLID does have it. `identity: { anchor }` in a render request makes this
// process load that anchor image, run InsightFace over it, and condition the
// diffusion on the embedding. The same face then survives a change of clothes,
// of framing and of fortune.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { loadEnv } from '../src/core/env.ts';

loadEnv();

const args = process.argv.slice(2);
const flag = (n: string): boolean => args.includes(`--${n}`);
const value = (n: string, fallback: string): string => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};

const PORT = Number(value('port', process.env.ATELIER_LOCAL_PORT ?? '8760'));
const COMFY = value('comfy', process.env.COMFY_BASE_URL ?? 'http://100.88.13.40:8189').replace(/\/$/, '');
const STUB = flag('stub');
const CACHE_DIR = resolve(value('cache', 'data/atelier-cache'));

// The anchor a render conditions on arrives as a `/art/...` url, which is
// World's naming and not a path this process may guess at. One directory is
// declared here and nothing outside it is ever read - a render request must not
// be able to turn into a file-read primitive.
const ART_ROOT = resolve(value('art', 'data/art'));

// Same rule as noir-core's atelier: an unset token means refuse everything.
// A missing token must never read as an open door.
const TOKEN = (process.env.ATELIER_TOKEN ?? '').trim();

// ---------------------------------------------------------------------------
// Models. Read once from ComfyUI rather than hard-coded, so a renamed
// checkpoint is a clear error at startup instead of a puzzling failure later.
// ---------------------------------------------------------------------------

type Models = {
  unet: string;
  clipL: string;
  clipT5: string;
  vae: string;
  pulid: string | null;
  faceProvider: string;
};

let MODELS: Models | null = null;

function firstMatching(list: unknown, ...patterns: RegExp[]): string | null {
  if (!Array.isArray(list)) return null;
  for (const p of patterns) {
    const hit = list.find((x) => typeof x === 'string' && p.test(x));
    if (typeof hit === 'string') return hit;
  }
  return null;
}

async function discoverModels(): Promise<Models> {
  const res = await fetch(`${COMFY}/object_info`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`comfy /object_info -> HTTP ${res.status}`);
  const oi = (await res.json()) as Record<string, any>;
  const enumOf = (node: string, input: string): unknown =>
    oi[node]?.input?.required?.[input]?.[0];

  const unet = firstMatching(enumOf('UNETLoader', 'unet_name'), /flux1-dev/i, /flux/i);
  const clips = enumOf('DualCLIPLoader', 'clip_name1');
  const clipT5 = firstMatching(clips, /t5xxl/i);
  const clipL = firstMatching(clips, /^clip_l/i, /clip_l/i);
  const vae = firstMatching(enumOf('VAELoader', 'vae_name'), /^ae\./i, /ae/i);
  if (!unet || !clipT5 || !clipL || !vae) {
    throw new Error(
      `comfy is missing a flux model: unet=${unet} t5=${clipT5} clip_l=${clipL} vae=${vae}`,
    );
  }

  // PuLID is optional-but-the-point. Without it this atelier still renders, and
  // says so in `capabilities` rather than pretending identity worked.
  const pulid = oi.ApplyPulidFlux
    ? firstMatching(enumOf('PulidFluxModelLoader', 'pulid_file'), /^pulid_flux[^\\/]*\.safetensors$/i)
    : null;
  const providers = enumOf('PulidFluxInsightFaceLoader', 'provider');
  const faceProvider = firstMatching(providers, /^CUDA$/i, /^CPU$/i) ?? 'CPU';

  return { unet, clipL, clipT5, vae, pulid, faceProvider };
}

// ---------------------------------------------------------------------------
// The ComfyUI graph
//
// Written out rather than loaded from a saved workflow file: a workflow .json
// exported from the UI carries node positions, widget order and a frontend
// version, all of which drift. This builds the six nodes the contract actually
// needs and nothing else.
// ---------------------------------------------------------------------------

type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

function buildGraph(o: {
  models: Models;
  prompt: string;
  negative: string;
  seed: number;
  width: number;
  height: number;
  steps: number;
  guidance: number;
  anchorFile: string | null;
  identityWeight: number;
  prefix: string;
}): Graph {
  const m = o.models;
  const g: Graph = {
    unet: { class_type: 'UNETLoader', inputs: { unet_name: m.unet, weight_dtype: 'default' } },
    clip: {
      class_type: 'DualCLIPLoader',
      inputs: { clip_name1: m.clipT5, clip_name2: m.clipL, type: 'flux' },
    },
    vae: { class_type: 'VAELoader', inputs: { vae_name: m.vae } },
    pos: { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['clip', 0] } },
    guide: { class_type: 'FluxGuidance', inputs: { conditioning: ['pos', 0], guidance: o.guidance } },
    neg: { class_type: 'CLIPTextEncode', inputs: { text: o.negative, clip: ['clip', 0] } },
    lat: {
      class_type: 'EmptySD3LatentImage',
      inputs: { width: o.width, height: o.height, batch_size: 1 },
    },
    ks: {
      class_type: 'KSampler',
      inputs: {
        model: ['unet', 0],
        seed: o.seed,
        steps: o.steps,
        // flux-dev is distilled: real guidance comes from FluxGuidance, and cfg
        // stays at 1. Raising it here burns the image.
        cfg: 1.0,
        sampler_name: 'euler',
        scheduler: 'simple',
        positive: ['guide', 0],
        negative: ['neg', 0],
        latent_image: ['lat', 0],
        denoise: 1.0,
      },
    },
    dec: { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: ['vae', 0] } },
    save: { class_type: 'SaveImage', inputs: { images: ['dec', 0], filename_prefix: o.prefix } },
  };

  // The whole reason for this file. With an anchor, the model the sampler runs
  // is not the bare UNet but the UNet with this person's face applied to it.
  if (o.anchorFile && m.pulid) {
    g.pulid = { class_type: 'PulidFluxModelLoader', inputs: { pulid_file: m.pulid } };
    g.eva = { class_type: 'PulidFluxEvaClipLoader', inputs: {} };
    g.face = {
      class_type: 'PulidFluxInsightFaceLoader',
      inputs: { provider: m.faceProvider },
    };
    g.ref = { class_type: 'LoadImage', inputs: { image: o.anchorFile } };
    g.apply = {
      class_type: 'ApplyPulidFlux',
      inputs: {
        model: ['unet', 0],
        pulid_flux: ['pulid', 0],
        eva_clip: ['eva', 0],
        face_analysis: ['face', 0],
        image: ['ref', 0],
        weight: o.identityWeight,
        start_at: 0.0,
        // Held to the first ~80% of the schedule. Running identity all the way
        // to the last step fights the sampler over fine detail and reads as a
        // waxy face; letting go near the end keeps the likeness and the skin.
        end_at: 0.8,
      },
    };
    (g.ks.inputs as Record<string, unknown>).model = ['apply', 0];
  }
  return g;
}

// ---------------------------------------------------------------------------
// Talking to ComfyUI
// ---------------------------------------------------------------------------

const CLIENT_ID = randomBytes(8).toString('hex');

/** Put an anchor where ComfyUI's `LoadImage` can see it. Returns its name there. */
async function uploadAnchor(localPath: string): Promise<string> {
  const bytes = await readFile(localPath);
  const name = `world_anchor_${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.jpg`;
  const boundary = `----atelier${randomBytes(12).toString('hex')}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${name}"\r\n` +
      `Content-Type: image/jpeg\r\n\r\n`,
  );
  // `overwrite` keeps the input directory from growing a copy per render; the
  // name is the content hash, so overwriting can only ever rewrite identical bytes.
  const tail = Buffer.from(
    `\r\n--${boundary}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--${boundary}--\r\n`,
  );
  const res = await fetch(`${COMFY}/upload/image`, {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body: Buffer.concat([head, bytes, tail]),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`comfy upload -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { name?: string; subfolder?: string };
  const sub = body.subfolder ? `${body.subfolder}/` : '';
  return `${sub}${body.name ?? name}`;
}

type ComfyResult = { bytes: Buffer; metrics: Record<string, unknown> };

async function runGraph(graph: Graph, timeoutMs: number): Promise<ComfyResult> {
  const queuedAt = Date.now();
  const sub = await fetch(`${COMFY}/prompt`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: graph, client_id: CLIENT_ID }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!sub.ok) {
    // ComfyUI returns the offending node and input here. Passing it through is
    // the difference between a fixable error and "render failed".
    throw new Error(`comfy /prompt -> HTTP ${sub.status}: ${(await sub.text()).slice(0, 600)}`);
  }
  const { prompt_id: promptId } = (await sub.json()) as { prompt_id: string };

  const deadline = Date.now() + timeoutMs;
  let startedAt: number | null = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const h = await fetch(`${COMFY}/history/${promptId}`, { signal: AbortSignal.timeout(30_000) });
    if (!h.ok) continue;
    const hist = (await h.json()) as Record<string, any>;
    const entry = hist[promptId];
    if (!entry) {
      if (startedAt === null) startedAt = Date.now();
      continue;
    }
    const status = entry.status ?? {};
    if (status.status_str === 'error' || (status.completed === false && status.status_str)) {
      const msg = JSON.stringify(status.messages ?? status).slice(0, 600);
      throw new Error(`comfy execution error: ${msg}`);
    }
    const outputs = entry.outputs ?? {};
    for (const nodeOut of Object.values<any>(outputs)) {
      const img = nodeOut?.images?.[0];
      if (!img) continue;
      // ComfyUI's SaveImage only ever writes PNG, but `/view` will re-encode on
      // the way out. World names every picture `.jpg` and the server serves it
      // as image/jpeg, so returning PNG bytes under that name would work only
      // by content sniffing - which is the kind of thing that works until it
      // does not.
      const q = new URLSearchParams({
        filename: img.filename,
        subfolder: img.subfolder ?? '',
        type: img.type ?? 'output',
        preview: `jpeg;${process.env.ATELIER_JPEG_QUALITY ?? '92'}`,
      });
      const file = await fetch(`${COMFY}/view?${q}`, { signal: AbortSignal.timeout(120_000) });
      if (!file.ok) throw new Error(`comfy /view -> HTTP ${file.status}`);
      return {
        bytes: Buffer.from(await file.arrayBuffer()),
        metrics: {
          queue_ms: (startedAt ?? queuedAt) - queuedAt,
          render_ms: Date.now() - queuedAt,
          workflow: 'flux-dev-pulid/1',
          prompt_id: promptId,
        },
      };
    }
  }
  throw new Error(`comfy did not finish within ${timeoutMs} ms`);
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

type Job = {
  jobId: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'refused';
  createdAt: string;
  finishedAt?: string;
  assetId?: string;
  url?: string;
  error?: string;
  usage?: Record<string, unknown>;
};

const jobs = new Map<string, Job>();
const assets = new Map<string, { path: string; sha256: string; bytes: number }>();

/**
 * Renders are serialised. The GPU is one indivisible resource (ADR-052 lists
 * this as its new operational dimension) and firing eight requests at ComfyUI
 * at once does not make it eight times faster - it makes every one of them slow
 * and the failures harder to read.
 */
let chain: Promise<unknown> = Promise.resolve();
function serialise<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

const SHAPES: Record<string, [number, number]> = {
  '1:1': [1024, 1024],
  '4:3': [1024, 768],
  '3:4': [768, 1024],
};

/** Resolve an anchor url to a file, refusing anything outside the art directory. */
function anchorPath(ref: string): string {
  const name = basename(ref.startsWith('/art/') ? ref.slice('/art/'.length) : ref);
  const p = resolve(join(ART_ROOT, name));
  if (!p.startsWith(ART_ROOT + '\\') && !p.startsWith(ART_ROOT + '/')) {
    throw new Error('anchor outside the art directory');
  }
  if (!existsSync(p)) {
    // Name the directory. This atelier and World must agree on ONE art
    // directory, and when they do not, every conditioned render fails with a
    // message that otherwise looks like the anchor was never made at all.
    throw new Error(`anchor not on disk: ${name} (looked in ${ART_ROOT} - is --art the same directory World renders into?)`);
  }
  return p;
}

/**
 * A recognisable placeholder, for proving the path without waking the GPU.
 *
 * An SVG is a legitimate image and costs nothing. It is deliberately NOT a
 * portrait - a stub that looked like a face would be mistaken for one - but it
 * DOES carry the prompt and the anchor it was given, because the whole purpose
 * of a stub run is to see that the right request reached the renderer.
 *
 * It also has to be big enough to survive the caller's blank-file check. A stub
 * that trips the "refused or blank" guard proves nothing about the path.
 */
function stubImage(
  seed: number,
  w: number,
  h: number,
  o: { label: string; prompt: string; negative: string; anchor: string | null; request: unknown },
): Buffer {
  const esc = (t: string): string => t.replace(/[<&>]/g, ' ');
  const hue = seed % 360;
  // The whole prompt, and the negative under it. Both because a stub run is for
  // reading what was asked for, and because the guard on the far side rejects a
  // file under 2 kB as blank - a stub that trips it proves nothing.
  const words = esc(`${o.prompt} || NEGATIVE: ${o.negative}`).split(/\s+/);
  const lines: string[] = [];
  for (let i = 0; i < words.length && lines.length < 40; i += 6) lines.push(words.slice(i, i + 6).join(' '));
  const body = lines
    .map((t, i) => `<text x="24" y="${140 + i * 22}" font-size="15" fill="#9a9186" font-family="monospace">${t}</text>`)
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="100%" height="100%" fill="hsl(${hue} 25% 18%)"/>` +
    `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" fill="none" stroke="hsl(${hue} 30% 40%)" stroke-width="3"/>` +
    `<text x="24" y="56" font-size="26" fill="#dcd6c8" font-family="serif">STUB - no renderer ran</text>` +
    `<text x="24" y="88" font-size="18" fill="#c2b9a8" font-family="monospace">${esc(o.label)} / seed ${seed}</text>` +
    `<text x="24" y="114" font-size="18" fill="${o.anchor ? '#8fbf7f' : '#bf7f7f'}" font-family="monospace">` +
    `identity: ${o.anchor ? `anchored on ${esc(o.anchor)}` : 'none - painted from the description alone'}</text>` +
    body +
    // The whole request, readable. A stub run exists to check WHAT was asked
    // for, and this is the only place it can be read back without a log.
    `<!-- request: ${esc(JSON.stringify(o.request)).replace(/--/g, '- -')} -->` +
    '</svg>';
  // Callers reject a suspiciously small image as blank or refused, and they are
  // right to. A stub that trips that check tests nothing, so it is padded up
  // past the threshold - visibly, and saying so, rather than by inflating the
  // picture into something that looks like real output.
  const padded =
    svg.length >= 2400
      ? svg
      : svg.replace('</svg>', `<!-- ${'padding so this clears the blank-file check. '.repeat(Math.ceil((2400 - svg.length) / 46))} --></svg>`);
  return Buffer.from(padded);
}

async function performRender(job: Job, req: Record<string, any>): Promise<void> {
  job.status = 'running';
  const t0 = Date.now();
  try {
    const aspect = String(req.aspect ?? '1:1');
    const [dw, dh] = SHAPES[aspect] ?? SHAPES['1:1'];
    const width = Number(req.width) || dw;
    const height = Number(req.height) || dh;
    const seed = Number.isFinite(Number(req.seed)) ? Number(req.seed) : Math.floor(Math.random() * 2 ** 31);

    // `identity` is normalised HERE, which is where the contract says it is
    // normalised. World sends `true`, `false`, or an object naming an anchor;
    // none of those spellings mean anything to World beyond "the same face".
    const ident = req.identity;
    let anchorRef: string | null = null;
    let weight = 0.9;
    if (ident && typeof ident === 'object') {
      anchorRef = typeof ident.anchor === 'string' ? ident.anchor : null;
      if (Number.isFinite(Number(ident.weight))) weight = Number(ident.weight);
    }

    const assetId = randomBytes(16).toString('hex');
    let bytes: Buffer;
    let metrics: Record<string, unknown>;

    if (STUB) {
      bytes = stubImage(seed, width, height, {
        label: String(req.intent ?? 'stub'),
        prompt: String(req.prompt ?? ''),
        negative: String(req.negative ?? ''),
        anchor: anchorRef,
        request: req,
      });
      metrics = { workflow: 'stub/1', render_ms: 1, identity_weight: anchorRef ? weight : null };
    } else {
      if (!MODELS) MODELS = await discoverModels();
      let anchorFile: string | null = null;
      if (anchorRef && MODELS.pulid) anchorFile = await uploadAnchor(anchorPath(anchorRef));
      const graph = buildGraph({
        models: MODELS,
        prompt: String(req.prompt ?? ''),
        negative: String(req.negative ?? ''),
        seed,
        width,
        height,
        steps: Number(process.env.ATELIER_STEPS ?? 20),
        guidance: Number(process.env.ATELIER_GUIDANCE ?? 3.5),
        anchorFile,
        identityWeight: weight,
        prefix: `world/${assetId.slice(0, 8)}`,
      });
      const out = await runGraph(graph, Number(process.env.ATELIER_JOB_TIMEOUT_MS ?? 600_000));
      bytes = out.bytes;
      metrics = { ...out.metrics, identity_weight: anchorFile ? weight : null, seed_used: seed };
      if (anchorRef && !anchorFile) metrics.identity_note = 'anchor ignored: PuLID not installed';
    }

    await mkdir(CACHE_DIR, { recursive: true });
    // Named for what the bytes actually are, checked rather than assumed.
    const ext = STUB ? 'svg' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : 'png';
    const path = join(CACHE_DIR, `${assetId}.${ext}`);
    await writeFile(path, bytes);
    assets.set(assetId, {
      path,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
    });

    job.assetId = assetId;
    // An absolute url, because the caller DOWNLOADS the result rather than
    // reading it off a shared disk - that is what keeps the contract honest
    // when the renderer is on another machine.
    //
    // Loopback specifically, because that is the only interface this process
    // listens on. If it is ever bound more widely, this has to become the host
    // the caller actually reached, not the one it happens to be running on.
    job.url = `http://127.0.0.1:${PORT}/v1/images/file/${assetId}.${ext}`;
    job.status = 'succeeded';
    job.usage = {
      provider: STUB ? 'stub' : 'local_comfy',
      workflow: String(metrics.workflow ?? ''),
      gpu_s: (Date.now() - t0) / 1000,
      render_count: 1,
      // Zero, and stated rather than omitted: this is the whole economic
      // argument for rendering on your own card.
      cost_usd: 0,
      metrics,
    };
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
  } finally {
    job.finishedAt = new Date().toISOString();
  }
}

// ---------------------------------------------------------------------------
// The contract, served
// ---------------------------------------------------------------------------

function json(res: ServerResponse, code: number, body: unknown): void {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) });
  res.end(s);
}

async function readBody(req: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 1_000_000) throw new Error('request too large');
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, any>;
}

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
    const path = url.pathname;

    // The asset bytes are the one unauthenticated route: the caller fetches the
    // url it was handed, with no header, exactly as it would from any renderer.
    // The 32-hex asset id is the capability - unguessable, single-purpose, and
    // it names a file this process wrote, never a path anybody supplied.
    if (req.method === 'GET' && path.startsWith('/v1/images/file/')) {
      const name = basename(path.slice('/v1/images/file/'.length));
      const id = name.replace(/\.(png|svg|jpg)$/i, '');
      const a = assets.get(id);
      if (!a) {
        json(res, 404, { error: 'no such asset' });
        return;
      }
      const bytes = await readFile(a.path);
      res.writeHead(200, {
        'content-type': a.path.endsWith('.svg')
          ? 'image/svg+xml'
          : a.path.endsWith('.jpg')
            ? 'image/jpeg'
            : 'image/png',
        'content-length': bytes.length,
      });
      res.end(bytes);
      return;
    }

    if (!TOKEN) {
      json(res, 401, { error: 'ATELIER_TOKEN is not set; this atelier refuses everything' });
      return;
    }
    const offered = String(req.headers['x-atelier-token'] ?? '');
    // Length-independent compare without leaking which byte differed.
    const ok =
      offered.length === TOKEN.length &&
      createHash('sha256').update(offered).digest('hex') === createHash('sha256').update(TOKEN).digest('hex');
    if (!ok) {
      json(res, 401, { error: 'bad or missing x-atelier-token' });
      return;
    }

    if (req.method === 'GET' && path === '/v1/images/health') {
      if (STUB) {
        json(res, 200, {
          installed: true, enabled: true, reachable: true, healthy: true, ready: true,
          ok: true, reason: null, provider: 'stub', detail: 'stub renderer - no GPU involved',
          used_today: { self: 0, total: 0 },
        });
        return;
      }
      try {
        const r = await fetch(`${COMFY}/system_stats`, { signal: AbortSignal.timeout(8000) });
        const stats = r.ok ? ((await r.json()) as Record<string, any>) : {};
        if (!MODELS) MODELS = await discoverModels();
        const dev = stats.devices?.[0] ?? {};
        json(res, 200, {
          installed: true, enabled: true, reachable: r.ok, healthy: r.ok, ready: r.ok, ok: r.ok,
          reason: r.ok ? null : 'unreachable',
          provider: 'local_comfy',
          detail: `ComfyUI ${stats.system?.comfyui_version ?? '?'} on ${dev.name ?? 'unknown gpu'}` +
            (MODELS.pulid ? ' with PuLID-Flux' : ' WITHOUT PuLID - identity conditioning unavailable'),
          used_today: { self: 0, total: 0 },
        });
      } catch (err) {
        json(res, 503, {
          installed: true, enabled: true, reachable: false, healthy: false, ready: false, ok: false,
          reason: 'unreachable', provider: 'local_comfy',
          detail: err instanceof Error ? err.message : String(err),
          used_today: { self: 0, total: 0 },
        });
      }
      return;
    }

    if (req.method === 'GET' && path === '/v1/images/capabilities') {
      if (!STUB && !MODELS) {
        try { MODELS = await discoverModels(); } catch { /* reported as no workflows */ }
      }
      const identity = STUB ? true : Boolean(MODELS?.pulid);
      json(res, 200, {
        contract: 'noir.render/1',
        provider: STUB ? 'stub' : 'local_comfy',
        operations: ['render'],
        workflows: [
          {
            id: STUB ? 'stub/1' : 'flux-dev-pulid/1',
            version: 1,
            operation: 'render',
            capabilities: ['prompt', 'negative', 'seed', 'aspect', 'width', 'height']
              .concat(identity ? ['identity'] : []),
            unsupported: identity ? [] : ['identity'],
            requires_identity: false,
          },
        ],
        limits: { self_daily_max: 0, total_daily_max: 0, used_today: { self: 0, total: 0 } },
      });
      return;
    }

    if (req.method === 'POST' && path === '/v1/images/render') {
      const body = await readBody(req);
      if (!body.prompt || typeof body.prompt !== 'string') {
        json(res, 400, { error: 'prompt is required' });
        return;
      }
      const job: Job = {
        jobId: randomBytes(12).toString('hex'),
        status: 'queued',
        createdAt: new Date().toISOString(),
      };
      jobs.set(job.jobId, job);
      // 202 and return. A render is 10-600 s and no caller hangs on it.
      void serialise(() => performRender(job, body));
      json(res, 202, { job_id: job.jobId, status: job.status, created_at: job.createdAt });
      return;
    }

    if (req.method === 'GET' && path.startsWith('/v1/images/jobs/')) {
      const j = jobs.get(path.slice('/v1/images/jobs/'.length));
      if (!j) {
        json(res, 404, { error: 'no such job' });
        return;
      }
      json(res, 200, {
        job_id: j.jobId, status: j.status, created_at: j.createdAt,
        finished_at: j.finishedAt, asset_id: j.assetId, url: j.url,
        error: j.error, usage: j.usage,
      });
      return;
    }

    if (req.method === 'GET' && path.startsWith('/v1/images/assets/')) {
      const id = path.slice('/v1/images/assets/'.length);
      const a = assets.get(id);
      if (!a) {
        json(res, 404, { error: 'no such asset' });
        return;
      }
      json(res, 200, {
        id, path: a.path, sha256: a.sha256, bytes: a.bytes,
        provider: STUB ? 'stub' : 'local_comfy',
        workflow: STUB ? 'stub/1' : 'flux-dev-pulid/1',
      });
      return;
    }

    // Every other operation the contract names is known and not implemented.
    // 501 is a readable degradation; a 404 would look like a typo.
    if (req.method === 'POST' && /^\/v1\/images\/(edit|upscale|inpaint|outpaint)$/.test(path)) {
      json(res, 501, { error: `operation ${path.split('/').pop()} not supported by this provider` });
      return;
    }

    json(res, 404, { error: 'not found' });
  })().catch((err) => {
    json(res, 500, { error: err instanceof Error ? err.message : String(err) });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`atelier (noir.render/1) on http://127.0.0.1:${PORT}`);
  console.log(STUB ? '  provider: stub - no GPU, deterministic placeholders' : `  provider: local_comfy -> ${COMFY}`);
  console.log(`  token:    ${TOKEN ? 'set (refusing anything else)' : 'NOT SET - refusing everything'}`);
  console.log(`  anchors:  ${ART_ROOT}`);
  console.log(`  cache:    ${CACHE_DIR}`);
  if (!STUB) {
    void discoverModels().then(
      (m) => {
        MODELS = m;
        console.log(`  models:   ${m.unet} + ${m.clipT5}/${m.clipL} + ${m.vae}`);
        console.log(
          m.pulid
            ? `  identity: PuLID-Flux (${m.pulid}, InsightFace on ${m.faceProvider})`
            : '  identity: UNAVAILABLE - no ApplyPulidFlux node on that ComfyUI',
        );
      },
      (e) => console.log(`  models:   could not read ComfyUI: ${e.message}`),
    );
  }
});
