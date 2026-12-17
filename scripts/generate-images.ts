// THE IMAGE SET, MADE
//
//   node --no-warnings scripts/generate-images.ts --plan          # what it would cost
//   node --no-warnings scripts/generate-images.ts                 # make what is missing
//   node --no-warnings scripts/generate-images.ts --slots interior,improved
//   node --no-warnings scripts/generate-images.ts --only pl_mill,ch_mara
//   node --no-warnings scripts/generate-images.ts --adopt-only    # register existing art, render nothing
//   node --no-warnings scripts/generate-images.ts --selftest      # prove resolution and the gate
//   node --no-warnings scripts/generate-images.ts --anchors-only  # just pin the faces
//   node --no-warnings scripts/generate-images.ts --force-anchors # and pick new faces
//   node --no-warnings scripts/generate-images.ts --tidy          # retire what was replaced
//   node --no-warnings scripts/generate-images.ts --no-identity   # deliberately unconditioned
//
// A separate command rather than something the server does on boot, for the
// reason the existing runner already gives: rendering costs money and GPU time,
// so it happens when somebody asks.
//
// ONE directory: `data/art/`. Pictures that already existed are adopted by url
// rather than moved or re-rendered, and everything this runner makes lands
// beside them. The set was briefly split across `data/art` and `public/art`,
// which meant a url could name a file in either and the server only served one
// of them. That split is gone and must not come back.
//
// ---------------------------------------------------------------------------
// ANCHOR FIRST, THEN EVERYTHING ELSE
//
// The order in this file is the fix for the bug Jan reported - that a person
// looks slightly different in each of their pictures. Each slot used to be
// painted from the DESCRIPTION alone, so four slots gave four paintings of the
// same described woman rather than four views of one face.
//
// So before any of a person's slots are rendered, ONE picture of them is made
// and recorded as their anchor (`visual_identities.anchor_images`). Every slot
// after it is rendered with `identity: { anchor }`, and the renderer conditions
// on the face in that picture instead of on the sentence. `ensureAnchor` is
// idempotent, so this costs one extra render per person, once, ever.
//
// If the renderer cannot condition on a reference - fal's flux/schnell cannot -
// this runner says so plainly and renders the set anyway. Faces will drift.
// That is a worse world, not a broken one (ADR-0012).

import { copyFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from '../src/core/env.ts';
import { loadSecrets } from '../src/core/vault.ts';
import { openDb } from '../src/core/db.ts';
import { World } from '../src/world/engine.ts';
import { GOODS } from '../src/core/types.ts';
import { ADULT_AGE } from '../src/world/relationships.ts';
import { ART_DIR, artPath, identityAvailable, provider, providerNote, renderTo } from '../src/visual/render.ts';
import { anchorRef, anchorSubjectId, ensureAnchor } from '../src/visual/identity-record.ts';
import { characterSlots, itemSlot, placeSlots, type SlotPlan } from '../src/visual/slots.ts';
import { buildContext } from '../src/visual/context.ts';
import { countImages, listImages, putImage, resolveImage, supersedeImage } from '../src/visual/dataset.ts';

loadEnv();
await loadSecrets();

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const value = (n: string, fallback: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const list = (n: string) => value(n, '').split(',').map((s) => s.trim()).filter(Boolean);

const DB_PATH = value('db', 'data/world.sqlite');
const FORCE = flag('force');
const PLAN_ONLY = flag('plan');
const ADOPT_ONLY = flag('adopt-only');
const SELFTEST = flag('selftest');
const ANCHORS_ONLY = flag('anchors-only');
const TIDY = flag('tidy');
// SEPARATE FROM --force, deliberately.
//
// `--force` means "paint these slots again". It must NOT mean "and pick a new
// face for everybody first". Re-anchoring on every forced run would make the
// anchor worthless - the whole point of it is that it is decided once and
// referred back to, so a person who is re-rendered is still the same person.
// It would also undo the two-pass ordering, putting an unconditioned render
// between every conditioned one and making the GPU swap models all over again.
const FORCE_ANCHORS = flag('force-anchors');
// An escape hatch, not a default. Useful for exactly one thing: rendering the
// same slot with and without the anchor to see whether conditioning did
// anything, which is the only honest way to claim that it did.
const NO_IDENTITY = flag('no-identity');
const IDENTITY_WEIGHT = Number(value('identity-weight', '0.9'));
const ONLY = list('only');
const SLOTS = list('slots');
const LIMIT = Number(value('limit', '0')) || Infinity;

const db = openDb(DB_PATH);
const world = new World(db);

// ---------------------------------------------------------------------------
// What a picture costs
//
// fal's flux models are billed per megapixel. Keep the rate here, visible and
// overridable, rather than pretending a run was free.
// ---------------------------------------------------------------------------

const USD_PER_MP = Number(process.env.FAL_USD_PER_MEGAPIXEL ?? '0.003');
const PIXELS: Record<string, number> = {
  square: 512 * 512,
  square_hd: 1024 * 1024,
  landscape_4_3: 1024 * 768,
  portrait_4_3: 768 * 1024,
};
const costOf = (shape: string) => ((PIXELS[shape] ?? PIXELS.square) / 1_000_000) * USD_PER_MP;

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

const places = world.places();
const people = world.livingCharacters();

const plans: SlotPlan[] = [];
for (const p of places) plans.push(...placeSlots(p));
for (const c of people) plans.push(...characterSlots(c, ADULT_AGE));

const wanted = plans.filter(
  (j) => (ONLY.length === 0 || ONLY.includes(j.subjectId)) && (SLOTS.length === 0 || SLOTS.includes(j.slot)),
);

// ---------------------------------------------------------------------------
// Adoption: the 57 pictures that already exist
//
// `pl_bakery.jpg` IS the bakery's exterior and `ch_mara.jpg` IS Mara's portrait.
// They were rendered and paid for yesterday; the dataset records that fact
// rather than commissioning them again.
// ---------------------------------------------------------------------------

mkdirSync(ART_DIR, { recursive: true });

/**
 * The slot whose picture is ALSO known by the subject's bare name.
 *
 * `ch_mara.jpg` is Mara's portrait and `pl_mill.jpg` is the mill from outside.
 * Those names predate the dataset and the server still asks for them directly.
 */
function isSeedSlot(j: SlotPlan): boolean {
  return (j.subjectKind === 'place' && j.slot === 'exterior') || (j.subjectKind === 'character' && j.slot === 'portrait');
}

let adopted = 0;
function adoptExisting(): void {
  for (const j of wanted) {
    if (!isSeedSlot(j)) continue;
    if (!existsSync(artPath(j.subjectId))) continue;
    putImage(db, {
      subjectKind: j.subjectKind,
      subjectId: j.subjectId,
      slot: j.slot,
      url: `/art/${j.subjectId}.jpg`,
      showWhen: j.showWhen,
      addedBy: 'seed',
      gate: j.gate,
      priority: j.priority,
      caption: j.caption,
      prompt: j.prompt,
      seed: j.seed,
      createdTick: world.tick,
    });
    adopted++;
  }
  // The goods already have their pictures too. One slot, always shown.
  for (const good of [...GOODS, 'coin']) {
    if (!existsSync(join(ART_DIR, `good_${good}.jpg`))) continue;
    const s = itemSlot(good, `/art/good_${good}.jpg`);
    putImage(db, {
      subjectKind: 'item',
      subjectId: good,
      slot: 'icon',
      url: `/art/good_${good}.jpg`,
      showWhen: s.showWhen,
      addedBy: 'seed',
      priority: 0,
      caption: s.caption,
      seed: s.seed,
      createdTick: world.tick,
    });
    adopted++;
  }
}

/**
 * Where a `/art/...` url actually is on disk, if it is anywhere.
 *
 * One directory, checked once. This used to search two and that was the whole
 * problem: a url could name a file in `public/art` that the `/art/` route never
 * looked in, so the picture existed, the dataset row existed, and the page 404ed.
 */
function fileBehind(url: string): string | null {
  if (!url.startsWith('/art/')) return null;
  const f = join(ART_DIR, url.slice('/art/'.length));
  return existsSync(f) ? f : null;
}

/** Already in the dataset with a file behind it? Then it is done. */
function alreadyMade(j: SlotPlan): boolean {
  if (FORCE) return false;
  if (existsSync(join(ART_DIR, j.file))) return true;
  return listImages(db, j.subjectKind, j.subjectId).some((r) => r.slot === j.slot && fileBehind(r.url) !== null);
}

// ---------------------------------------------------------------------------
// Self-test: the parts that must not be trusted to a comment
// ---------------------------------------------------------------------------

function selftest(): void {
  const p = places.find((x) => x.id === 'pl_mill') ?? places[0];
  const c = people[0];
  const other = people.find((x) => x.id !== c.id);
  const out: string[] = [];

  const outside = buildContext(db, { subject: { kind: 'place', place: p }, inside: false });
  const inside = buildContext(db, { subject: { kind: 'place', place: p }, inside: true });
  out.push(`  ${p.name} from the lane -> ${JSON.stringify(resolveImage(db, 'place', p.id, outside))}`);
  out.push(`  ${p.name} standing in it -> ${JSON.stringify(resolveImage(db, 'place', p.id, inside, 'interior'))}`);
  out.push(`  ${p.name} improved? level is ${p.level} -> ${JSON.stringify(resolveImage(db, 'place', p.id, outside, 'improved'))}`);

  const raised = buildContext(db, { subject: { kind: 'place', place: { ...p, level: p.level + 1 } }, inside: false });
  out.push(`  ${p.name} after a level -> ${JSON.stringify(resolveImage(db, 'place', p.id, raised))}`);

  const stranger = buildContext(db, { subject: { kind: 'character', character: c }, viewer: other });
  out.push(`  ${c.name} to a stranger -> ${JSON.stringify(resolveImage(db, 'character', c.id, stranger))}`);
  out.push(`  ${c.name} undress asked for by a stranger -> ${JSON.stringify(resolveImage(db, 'character', c.id, stranger, 'undress'))}`);

  // The gate, forced: a caller who LIES about the rung still gets nothing unless
  // every other condition holds, and no showWhen an admin writes can grant it.
  const pretend = { ...stranger, rung: 'intimacy' };
  out.push(`  ...and to somebody who did reach it -> ${JSON.stringify(resolveImage(db, 'character', c.id, pretend, 'undress'))}`);
  const noViewer = { ...pretend, viewerId: null, viewerAdult: false };
  out.push(`  ...with no viewer at all -> ${JSON.stringify(resolveImage(db, 'character', c.id, noViewer, 'undress'))}`);

  console.log('\nself-test\n' + out.join('\n'));
  extensibilityDemo();
}

/**
 * The claim in canon §IV that is easiest to write down and hardest to actually
 * have: that ANYBODY may bind a new picture to the event that reveals it,
 * without a release. Proved on a scratch database so nothing is written to the
 * world - a free-form slot nobody declared, revealed by an event, taking over
 * the mill's tile while the event is true and giving it back afterwards.
 */
function extensibilityDemo(): void {
  const scratch = openDb(':memory:');
  putImage(scratch, {
    subjectKind: 'place',
    subjectId: 'pl_mill',
    slot: 'exterior',
    url: '/art/pl_mill.jpg',
    addedBy: 'seed',
    priority: 0,
  });
  putImage(scratch, {
    subjectKind: 'place',
    subjectId: 'pl_mill',
    slot: 'after_the_fire',
    url: '/art/pl_mill__after_the_fire.jpg',
    showWhen: {
      any: [
        { fact: 'event.type', op: 'eq', value: 'Fire' },
        { fact: 'flags', op: 'contains', value: 'burnt' },
      ],
    },
    addedBy: 'noir',
    priority: 9,
  });
  const lines = [
    `  ordinary day        -> ${resolveImage(scratch, 'place', 'pl_mill', {}).url}`,
    `  the night it burns  -> ${resolveImage(scratch, 'place', 'pl_mill', { event: { type: 'Fire' } }).url}`,
    `  the year after      -> ${resolveImage(scratch, 'place', 'pl_mill', { flags: ['burnt'] }).url}`,
    `  once repaired       -> ${resolveImage(scratch, 'place', 'pl_mill', { flags: [] }).url}`,
  ];
  console.log('\nextensibility (scratch db, nothing written to the world)\n' + lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// --tidy: retire the pre-dataset pictures a regeneration has replaced
//
// A slot can legitimately hold several pictures - that is how `after_the_fire`
// takes over the mill's tile while the fire is true, and this must never touch
// those. What it does touch is one specific pair: the picture adopted from
// before the dataset existed, filed under the subject's bare name
// (`ch_mara.jpg`), sitting in slot `portrait` beside the new anchored one
// (`ch_mara__portrait.jpg`) at the same priority. Which of those wins comes
// down to whose timestamp is later, and a village's faces should not hang on
// that.
//
// Superseded, never deleted - the files stay and the rows stay, because the
// chronicle keeps what was true once.
//
// Idempotent, and safe to run at any time. The render loop does this for the
// slots it renders; this exists for the ones it did not.
// ---------------------------------------------------------------------------

if (TIDY) {
  const subjects: [SlotPlan['subjectKind'], string][] = [
    ...places.map((p) => ['place', p.id] as [SlotPlan['subjectKind'], string]),
    ...people.map((c) => ['character', c.id] as [SlotPlan['subjectKind'], string]),
  ];
  let retired = 0;
  for (const [kind, id] of subjects) {
    const legacyUrl = `/art/${id}.jpg`;
    const rows = listImages(db, kind, id);
    const legacy = rows.find((r) => r.url === legacyUrl);
    if (!legacy) continue;
    // The replacement must be THE SLOT-NAMED RENDER and nothing else.
    //
    // Not merely "some other picture in this slot". A slot can hold a picture
    // that is only sometimes true - a winter exterior, the mill after the fire -
    // and those carry a `showWhen` that is false most of the time. Accepting one
    // of those as the replacement retires the only unconditional picture of the
    // place and leaves it falling through to the procedural mark on every
    // ordinary day. Measured, not theorised: an earlier version of this did
    // exactly that to the mill.
    const replacement = rows.find(
      (r) => r.slot === legacy.slot && r.id !== legacy.id && r.url === `/art/${id}__${legacy.slot}.jpg`,
    );
    if (!replacement) continue;
    supersedeImage(db, legacy.id, replacement.id, `superseded by the current ${legacy.slot} picture`);
    retired += 1;
    console.log(`  retire ${`${id}/${legacy.slot}`.padEnd(34)} ${legacy.url}`);
  }
  const n = countImages(db);
  console.log(`
${retired} pictures retired. ${n.total} live: ${JSON.stringify(n.bySlot)}`);
  process.exit(0);
}

adoptExisting();

if (ADOPT_ONLY) {
  const n = countImages(db);
  console.log(`adopted ${adopted} existing pictures. dataset now holds ${n.total}: ${JSON.stringify(n.bySlot)}`);
  if (SELFTEST) selftest();
  process.exit(0);
}

if (SELFTEST && PLAN_ONLY) {
  selftest();
  process.exit(0);
}

const todo = wanted.filter((j) => !alreadyMade(j)).slice(0, LIMIT === Infinity ? undefined : LIMIT);
const estimate = todo.reduce((s, j) => s + costOf(j.shape), 0);

console.log(`${providerNote()}`);
console.log(`${places.length} places, ${people.length} people.`);
console.log(`${plans.length} slots in the full set, ${adopted} already painted and adopted, ${todo.length} to render.`);
console.log(`estimated cost: $${estimate.toFixed(3)} at $${USD_PER_MP}/megapixel.\n`);

if (PLAN_ONLY) {
  const bySlot: Record<string, number> = {};
  for (const j of todo) bySlot[j.slot] = (bySlot[j.slot] ?? 0) + 1;
  // Counted separately because they are not slots and nothing displays them.
  // Left out of the estimate they would be a surprise on the bill, and they are
  // the one line item that buys the thing this whole run is for.
  const facesToPin = [...new Set(todo.filter((j) => j.subjectKind === 'character').map((j) => j.subjectId))]
    .filter((id) => !existsSync(artPath(anchorSubjectId(id)))).length;
  if (facesToPin) bySlot['(anchor, not displayed)'] = facesToPin;
  console.log(JSON.stringify(bySlot, null, 2));
  for (const j of todo.slice(0, 4)) console.log(`\n${j.label}\n  ${j.prompt}`);
  process.exit(0);
}

if (provider() === 'none') {
  console.error('No renderer configured. Set FAL_KEY (+ ATELIER_PROVIDER=fal) or ATELIER_BASE_URL + ATELIER_TOKEN.');
  process.exit(1);
}

// Asked, not assumed. A renderer that ignores the anchor still returns a
// perfectly good picture of the wrong person, so the failure is invisible in
// the output - the only way to find out is to ask before spending the GPU time.
const CONDITIONING = !NO_IDENTITY && (await identityAvailable());
console.log(
  CONDITIONING
    ? 'identity conditioning: ON - each person is anchored once, every later picture refers to it.'
    : NO_IDENTITY
      ? 'identity conditioning: OFF by --no-identity. Faces will drift between slots.'
      : 'identity conditioning: NOT AVAILABLE from this renderer. Each picture is painted from\n' +
        '  the description alone, so a person looks slightly different in each of their slots.',
);
console.log('');

// ---------------------------------------------------------------------------
// The anchors
//
// Made before any slot of that person, because a slot rendered first has
// nothing to refer to and quietly becomes a stranger. Cached per run, so a
// person with four slots is anchored once rather than four times.
// ---------------------------------------------------------------------------

type Ref = ReturnType<typeof anchorRef>;
const anchors = new Map<string, Ref>();
let anchorsMade = 0;

async function anchorFor(characterId: string): Promise<Ref> {
  if (!CONDITIONING) return null;
  const cached = anchors.get(characterId);
  if (cached !== undefined) return cached;

  const c = people.find((x) => x.id === characterId);
  if (!c) {
    anchors.set(characterId, null);
    return null;
  }
  const t0 = Date.now();
  let ref: Ref = null;
  try {
    const r = await ensureAnchor(db, c, world.tick, { force: FORCE_ANCHORS, weight: IDENTITY_WEIGHT });
    ref = r.ref;
    if (r.outcome === 'made') {
      anchorsMade += 1;
      console.log(`  face ${`${c.name} (anchor)`.padEnd(34)} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
  } catch (err) {
    // An anchor that will not render is no reason to render nothing. That
    // person simply goes back to being described rather than referred to.
    console.log(`  FACE ${c.name.padEnd(34)} anchor failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  anchors.set(characterId, ref);
  return ref;
}

// --anchors-only: pin every face and stop. The cheap half of a regeneration,
// and the half worth doing first - once the anchors exist, every slot rendered
// afterwards is of the same person, whenever it happens to be rendered.
if (ANCHORS_ONLY) {
  if (!CONDITIONING) {
    console.error('--anchors-only needs a renderer that can condition on a reference.');
    process.exit(1);
  }
  const subjects = [...new Set(wanted.filter((j) => j.subjectKind === 'character').map((j) => j.subjectId))];
  const t0 = Date.now();
  for (const id of subjects) await anchorFor(id);
  console.log(
    `\n${anchorsMade} faces anchored (${subjects.length - anchorsMade} already had one)` +
      ` in ${((Date.now() - t0) / 1000).toFixed(0)}s.`,
  );
  process.exit(0);
}

let done = 0;
let failed = 0;
let spent = 0;
const failures: string[] = [];
const started = Date.now();

for (const j of todo) {
  const t0 = Date.now();
  const stem = j.file.replace(/\.jpg$/, '');
  try {
    // ANCHOR FIRST. For a person this resolves - and on their first slot,
    // renders - the one picture every other picture of them refers back to.
    // For a place or a good it is null, correctly: a mill has no face to keep.
    const identity = j.subjectKind === 'character' ? await anchorFor(j.subjectId) : null;

    // The existing pipeline, otherwise unchanged: it picks the provider, holds
    // the credentials, and downloads the result so no face lives on a CDN.
    const url = await renderTo(stem, {
      prompt: j.prompt,
      negative: j.negative,
      seed: j.seed,
      shape: j.shape,
      identity: identity ?? undefined,
    });
    if (!url) {
      failed++;
      failures.push(`${j.label}: no provider`);
      continue;
    }
    // `renderTo` files it under the stem; the slot wants its own name. Same
    // directory either way - there is only one now - so this is a rename, and
    // where the two names already agree it is nothing at all.
    const from = artPath(stem);
    const to = join(ART_DIR, j.file);
    if (from !== to && existsSync(from)) renameSync(from, to);
    const bytes = existsSync(to) ? statSync(to).size : 0;
    if (bytes < 2048) throw new Error(`suspiciously small file (${bytes} bytes) - refused or blank`);

    const row = putImage(db, {
      subjectKind: j.subjectKind,
      subjectId: j.subjectId,
      slot: j.slot,
      url: `/art/${j.file}`,
      showWhen: j.showWhen,
      addedBy: 'claude',
      gate: j.gate,
      priority: j.priority,
      caption: j.caption,
      prompt: j.prompt,
      seed: j.seed,
      createdTick: world.tick,
    });

    // RETIRE THE ONE PICTURE THIS REPLACES - and only that one.
    //
    // A picture adopted from before the dataset existed sits in the same slot
    // under the subject's bare name (`ch_mara.jpg` beside
    // `ch_mara__portrait.jpg`), at the same priority. `resolveImage` breaks that
    // tie on recency, so the new one wins - but only by a timestamp, which is a
    // thin thing to hang a village's faces on. Marked superseded, the old one
    // cannot win at all.
    //
    // Deliberately narrow: ONLY the bare-name row. A slot is allowed to hold
    // several pictures - that is how `after_the_fire` takes the mill's tile
    // while the fire is true, and how anybody may bind a new picture to the
    // event that reveals it (canon §IV). Retiring every other row in the slot
    // would quietly delete that, and a regeneration must not be able to throw
    // away work somebody else added.
    //
    // Superseded, never deleted: the file stays, the row stays, and the
    // chronicle keeps what was true once.
    if (isSeedSlot(j)) {
      const legacyUrl = `/art/${j.subjectId}.jpg`;
      for (const old of listImages(db, j.subjectKind, j.subjectId)) {
        if (old.id === row.id || old.slot !== j.slot || old.url !== legacyUrl) continue;
        supersedeImage(
          db,
          old.id,
          row.id,
          identity
            ? 'replaced by an identity-conditioned render, anchored on this face'
            : 'replaced by a newer render of the same slot',
        );
      }
    }
    // KEEP THE OLD NAME POINTING AT THE NEW PICTURE.
    //
    // Every page in the server still asks `artUrl(id)`, which is
    // `/art/<id>.jpg` - the bare name, not the slot name (see
    // docs/visual-api-requests.md §2, which asks for `resolveImage` instead and
    // is not wired yet). Without this copy the whole regeneration would be
    // invisible in the actual game: the files would be right, the dataset would
    // be right, and every portrait on screen would still be the old drifting one.
    //
    // A copy of bytes already rendered, never a second render. Delete this once
    // §2 is wired.
    if (isSeedSlot(j)) copyFileSync(to, artPath(j.subjectId));

    spent += costOf(j.shape);
    done++;
    console.log(
      `  ok   ${j.label.padEnd(34)} ${((Date.now() - t0) / 1000).toFixed(1)}s  ${(bytes / 1024).toFixed(0)}kB` +
        (identity ? '  anchored' : ''),
    );
  } catch (err) {
    failed++;
    const msg = err instanceof Error ? err.message : String(err);
    failures.push(`${j.label}: ${msg}`);
    console.log(`  FAIL ${j.label.padEnd(34)} ${msg}`);
  }
}

const n = countImages(db);
console.log(
  `\n${done} rendered, ${anchorsMade} faces anchored, ${failed} failed,` +
    ` in ${((Date.now() - started) / 1000).toFixed(0)}s.` +
    ` spent about $${spent.toFixed(3)}.` +
    `\ndataset holds ${n.total} images: ${JSON.stringify(n.bySlot)}`,
);
if (failures.length) console.log(`\nfailures:\n  ${failures.join('\n  ')}`);
if (SELFTEST) selftest();
