// Bulk-render every inhabitant and every place, once.
//
//   node src/visual/generate.ts            # only what is still missing
//   node src/visual/generate.ts --force    # everything again
//   node src/visual/generate.ts --only ch_orin,pl_bakery
//
// Deliberately a separate command rather than something the server does on
// boot: rendering costs money and GPU time, so it happens when somebody asks
// for it, not as a side effect of starting a world.

import { existsSync, mkdirSync } from 'node:fs';
import { loadEnv } from '../core/env.ts';
import { loadSecrets } from '../core/vault.ts';
import { openDb } from '../core/db.ts';
import { World } from '../world/engine.ts';
import { goodPrompt, placePrompt, renderPrompt } from './identity.ts';
import { GOODS } from '../core/types.ts';
import { ART_DIR, artPath, identityAvailable, providerNote, provider, renderTo } from './render.ts';
import { ensureAnchor } from './identity-record.ts';

loadEnv();
await loadSecrets();

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const value = (n: string, fallback: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DB_PATH = value('db', 'data/world.sqlite');
const FORCE = flag('force');
const ONLY = value('only', '').split(',').map((s) => s.trim()).filter(Boolean);

if (provider() === 'none') {
  console.error('No renderer configured. Set FAL_KEY (+ ATELIER_PROVIDER=fal) or ATELIER_BASE_URL + ATELIER_TOKEN.');
  process.exit(1);
}

const db = openDb(DB_PATH);
const world = new World(db);
mkdirSync(ART_DIR, { recursive: true });

console.log(`${providerNote()}\n`);

// `characterId` is what separates a person from a mill here. A person's picture
// must refer back to an anchor; a mill has no face to keep.
type Job = {
  id: string;
  label: string;
  spec: ReturnType<typeof renderPrompt>;
  shape: 'square' | 'landscape_4_3';
  characterId?: string;
};

const jobs: Job[] = [];

// Things first: they are cheap, they are shared by everybody, and an inventory
// of grey labels is the fastest way to make a world feel like a spreadsheet.
for (const good of [...GOODS, 'coin']) {
  const id = `good_${good}`;
  if (ONLY.length && !ONLY.includes(id) && !ONLY.includes(good)) continue;
  jobs.push({ id, label: good, spec: goodPrompt(good), shape: 'square' });
}

for (const p of world.places()) {
  if (ONLY.length && !ONLY.includes(p.id)) continue;
  jobs.push({ id: p.id, label: p.name, spec: placePrompt(p), shape: 'landscape_4_3' });
}
for (const c of world.livingCharacters()) {
  if (ONLY.length && !ONLY.includes(c.id)) continue;
  jobs.push({ id: c.id, label: c.name, spec: renderPrompt(c), shape: 'square', characterId: c.id });
}

const todo = jobs.filter((j) => FORCE || !existsSync(artPath(j.id)));
console.log(`${jobs.length} subjects, ${todo.length} to render.\n`);

// The same rule as the slot runner: anchor a face once, then refer back to it.
// Without this, this command quietly undoes what that one fixed - it would
// repaint every portrait from the description alone and the village would go
// back to not recognising its own people.
const CONDITIONING = await identityAvailable();
console.log(
  CONDITIONING
    ? 'identity conditioning: ON'
    : 'identity conditioning: not available from this renderer - faces will drift',
);

let done = 0;
let failed = 0;
const started = Date.now();

for (const j of todo) {
  const t0 = Date.now();
  try {
    // ANCHOR FIRST for a person, and never for anything else.
    let identity: Awaited<ReturnType<typeof ensureAnchor>>['ref'] | undefined;
    if (CONDITIONING && j.characterId) {
      const c = world.livingCharacters().find((x) => x.id === j.characterId);
      if (c) identity = (await ensureAnchor(db, c, world.tick, { force: FORCE })).ref ?? undefined;
    }
    const url = await renderTo(j.id, {
      prompt: j.spec.prompt,
      negative: j.spec.negative,
      seed: j.spec.seed,
      shape: j.shape,
      identity,
    });
    if (url) {
      done++;
      console.log(`  ok   ${j.label.padEnd(22)} ${((Date.now() - t0) / 1000).toFixed(1)}s  ${url}`);
    } else {
      failed++;
      console.log(`  skip ${j.label}`);
    }
  } catch (err) {
    failed++;
    console.log(`  FAIL ${j.label.padEnd(22)} ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log(
  `\n${done} rendered, ${failed} failed, in ${((Date.now() - started) / 1000).toFixed(0)}s. Art lives in ${ART_DIR}/.`,
);
