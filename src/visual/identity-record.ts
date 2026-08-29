// WHY ONE PERSON LOOKS LIKE FOUR PEOPLE.
//
// The visual dataset holds a portrait, a full-length view and two more of every
// inhabitant, and Jan noticed immediately that they do not read as the same
// woman. That is not a prompt problem and no amount of describing her hair will
// fix it: the renderer was given a DESCRIPTION each time and never a REFERENCE,
// so it painted a fresh person who matched the words. Four paintings of the
// same described person, not four views of one face.
//
// A face has to be pinned once and then referred back to. That is what
// `visual_identities` is for - a seed, a prompt, permanent features that never
// change with mood or costume, and an ANCHOR IMAGE the renderer conditions on
// (PuLID, through the atelier's `identity: true`).
//
// The table has been in the schema since the beginning and the audit found the
// reason it never worked: there is exactly one `UPDATE` against it in the whole
// codebase and no `INSERT` anywhere. The update matched zero rows every time,
// `characters.visual_identity_id` was always null, and so identity conditioning
// had nothing to condition on. This file is the missing half.

import { existsSync, statSync } from 'node:fs';
import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { Character, ID } from '../core/types.ts';
import type { IdentityRef } from './atelier.ts';
import { artPath, renderTo } from './render.ts';

export type VisualIdentity = {
  id: string;
  characterId: ID;
  revision: number;
  seed: number;
  prompt: string;
  negativePrompt: string;
  ageBand: string;
  permanentFeatures: string[];
  clothingStyle: string;
  anchorImages: string[];
  status: 'pending' | 'ready' | 'failed';
};

/**
 * The band a face sits in. Ageing moves somebody between bands rather than
 * changing them every birthday - a face at 31 and a face at 34 is the same
 * face, and re-anchoring on every tick would defeat the whole purpose.
 */
export function ageBand(age: number): string {
  if (age < 25) return 'young';
  if (age < 40) return 'adult';
  if (age < 55) return 'middle';
  if (age < 70) return 'older';
  return 'aged';
}

/**
 * Features that belong to the person rather than to the moment. Everything
 * here must survive a change of clothes, of mood, of fortune and of season,
 * because it is what makes the pictures the same person. Anything that can
 * change - what they are wearing, what they are doing, whether they are
 * prospering - belongs in the per-slot prompt, never here.
 */
function permanentFeatures(c: Character, seed: number): string[] {
  // Deterministic from the character's own id, so the same person always gets
  // the same face in a replay, and a rebuilt world is not a different village.
  const pick = <T>(list: T[], salt: number): T => list[(seed + salt) % list.length];
  const build = pick(['slight', 'lean', 'sturdy', 'broad', 'stocky'], 1);
  const hair = pick(['dark', 'brown', 'fair', 'auburn', 'grey-streaked', 'black'], 2);
  const face = pick(
    ['a long face', 'a round face', 'high cheekbones', 'a square jaw', 'a narrow face'],
    3,
  );
  const mark = pick(
    ['a crooked nose', 'a scar through one eyebrow', 'freckles', 'deep-set eyes', 'a gap-toothed smile', 'heavy brows'],
    4,
  );
  return [`${build} build`, `${hair} hair`, face, mark];
}

/** A number that is this person's and nobody else's, stable across rebuilds. */
function seedFor(characterId: ID): number {
  let h = 2166136261;
  for (let i = 0; i < characterId.length; i += 1) {
    h ^= characterId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 2147483647;
}

export function identityOf(db: DB, characterId: ID): VisualIdentity | null {
  const r = one<{
    id: string; character_id: string; revision: number; seed: number; prompt: string;
    negative_prompt: string; age_band: string; permanent_features: string;
    clothing_style: string; anchor_images: string; status: string;
  }>(
    db,
    'SELECT * FROM visual_identities WHERE character_id = ? ORDER BY revision DESC LIMIT 1',
    characterId,
  );
  if (!r) return null;
  const parse = (raw: string): string[] => {
    try {
      return JSON.parse(raw) as string[];
    } catch {
      return [];
    }
  };
  return {
    id: r.id,
    characterId: r.character_id,
    revision: r.revision,
    seed: r.seed,
    prompt: r.prompt,
    negativePrompt: r.negative_prompt,
    ageBand: r.age_band,
    permanentFeatures: parse(r.permanent_features),
    clothingStyle: r.clothing_style,
    anchorImages: parse(r.anchor_images),
    status: r.status as VisualIdentity['status'],
  };
}

/**
 * Pin a face, once. Returns the existing one unless the person has crossed an
 * age band, in which case a NEW REVISION is written and the old one is kept -
 * the same rule as everywhere else in this world: history is superseded, never
 * deleted, so the pictures of a man at thirty survive him turning sixty.
 */
export function ensureIdentity(db: DB, c: Character, tick: number): VisualIdentity {
  const band = ageBand(c.age);
  const existing = identityOf(db, c.id);
  if (existing && existing.ageBand === band) return existing;

  const revision = existing ? existing.revision + 1 : 1;
  const seed = seedFor(c.id);
  const features = permanentFeatures(c, seed);
  const clothing =
    c.standing > 0.65 ? 'well-made wool, clean linen' :
    c.standing < 0.35 ? 'patched homespun, worn at the cuffs' :
    'plain wool and linen';

  // Deliberately free of anything that changes: no mood, no costume for the
  // hour, no wealth beyond the cut of the cloth. This sentence is the person.
  const prompt =
    `${c.gender === 'f' ? 'a woman' : 'a man'}, ${band === 'young' ? 'in their twenties' : band === 'adult' ? 'in their thirties' : band === 'middle' ? 'in their forties' : band === 'older' ? 'in their sixties' : 'elderly'}, ` +
    `${features.join(', ')}, ${clothing}, ` +
    'seventeenth-century northern European village, oil painting, natural light';

  const id = `vis_${c.id}_${revision}`;
  run(
    db,
    `INSERT INTO visual_identities
       (id, character_id, revision, seed, prompt, negative_prompt, age_band,
        permanent_features, clothing_style, anchor_images, workflow_version, status, created_tick)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'v1', 'pending', ?)`,
    id, c.id, revision, seed, prompt,
    'blurry, deformed, extra fingers, modern clothing, text, watermark',
    band, JSON.stringify(features), clothing, tick,
  );
  run(db, 'UPDATE characters SET visual_identity_id = ? WHERE id = ?', id, c.id);

  return {
    id, characterId: c.id, revision, seed, prompt,
    negativePrompt: 'blurry, deformed, extra fingers, modern clothing, text, watermark',
    ageBand: band, permanentFeatures: features, clothingStyle: clothing,
    anchorImages: [], status: 'pending',
  };
}

/** Everybody who still has no pinned face. The regeneration runner's work list. */
export function withoutIdentity(db: DB): ID[] {
  return all<{ id: string }>(
    db,
    `SELECT c.id FROM characters c
      WHERE c.alive = 1
        AND NOT EXISTS (SELECT 1 FROM visual_identities v WHERE v.character_id = c.id)`,
  ).map((r) => r.id);
}

/** Record the anchor the renderer produced. Everything later conditions on it. */
export function setAnchor(db: DB, characterId: ID, url: string): void {
  run(
    db,
    `UPDATE visual_identities SET status = 'ready', anchor_images = ?
      WHERE character_id = ? AND revision = (SELECT MAX(revision) FROM visual_identities WHERE character_id = ?)`,
    JSON.stringify([url]), characterId, characterId,
  );
}

// ---------------------------------------------------------------------------
// THE ANCHOR
//
// Everything above pins a face in WORDS. Words are not enough and that is the
// whole finding: a renderer given only a description paints somebody new who
// matches it, every time, which is how one woman became four.
//
// So one picture is made FIRST and made differently from all the others. It is
// not a slot, nothing displays it, and it exists only to be pointed at. Every
// later picture of that person is rendered with `identity: { anchor }` naming
// it, and the renderer conditions on the face in it rather than on the
// sentence that described her.
//
// The order matters and is not negotiable: anchor, then everything else. A
// slot rendered before the anchor exists has nothing to refer to and silently
// becomes a stranger - the original bug, reintroduced.
// ---------------------------------------------------------------------------

/** The subject id the anchor is filed under. Never a slot, never displayed. */
export function anchorSubjectId(characterId: ID): string {
  return `${characterId}__anchor`;
}

/**
 * The one prompt in this file that describes a PHOTOGRAPH rather than a scene.
 *
 * A face-embedding model needs a face it can actually find: front on, filling
 * the frame, evenly lit, nothing across it. An anchor that is a beautiful
 * three-quarter portrait in candlelight is a worse anchor than a dull one,
 * because InsightFace either misses the face or reads it badly, and then every
 * picture that refers to it inherits the mistake.
 */
export function anchorPrompt(identity: VisualIdentity, age?: number): string {
  // AGE FIRST, AND IN YEARS.
  //
  // Position matters to a diffusion model - what comes first is weighted most -
  // and the number does more work than any adjective. `a woman in their
  // forties` returned somebody about twenty-two; `a 54 year old woman` with the
  // physical markers behind it does not.
  const years = typeof age === 'number' ? `a ${Math.round(age)} year old ` : '';
  return [
    `head and shoulders portrait of ${years}${ageLook(identity.ageBand)}`,
    identity.prompt,
    'facing directly forward, looking straight at the viewer',
    'entire face clearly visible, sharp focus on the eyes',
    'even frontal light, plain neutral grey background',
    'neutral expression, mouth closed',
    'bare head, hair uncovered',
  ].join(', ');
}

/**
 * AGE, AS SOMETHING YOU CAN SEE.
 *
 * `in their forties` does almost nothing to a diffusion model - the first
 * anchors proved it, returning a woman of about twenty-two for a character the
 * database says is fifty-four. What moves it is physical description: lines,
 * slack, grey, weather.
 *
 * This matters more here than anywhere else in the set, and in both directions.
 * Everything now conditions on the anchor, so an anchor that comes back twenty
 * years too young locks that mistake into every later picture of the person -
 * but equally, fixing it HERE fixes it in all of them at once, which is exactly
 * what was impossible while each slot was painted from its own description.
 */
export function ageLook(band: string): string {
  switch (band) {
    case 'young':
      return 'young adult, smooth unlined face';
    case 'adult':
      return 'adult in their thirties, faint lines at the eyes, no longer youthful';
    case 'middle':
      return 'middle-aged, weathered lined face, crows feet at the eyes, deep lines from nose to mouth, ' +
        'a heavy softening jaw, grey coming in at the temples, coarse sun-damaged skin';
    case 'older':
      return 'old, deeply lined and creased face, grey hair, loose sagging skin at the jaw and throat, ' +
        'hooded eyelids, age spots';
    default:
      return 'very old and frail, deeply wrinkled face, thin white hair, hollow cheeks, sunken eyes';
  }
}

/**
 * THE NEGATIVE IS VERY NEARLY DECORATIVE HERE, AND THAT IS WORTH KNOWING.
 *
 * flux-dev is a distilled model: it runs at cfg 1.0, where classifier-free
 * guidance is not applied and the negative conditioning therefore has almost no
 * effect. Measured, not assumed - an anchor rendered with `hat, hood` in the
 * negative came back wearing a headscarf.
 *
 * So this is kept correct and honest for renderers that DO use it (fal applies
 * a negative; a future SDXL workflow would), and everything that actually has
 * to happen is said in the positive prompt instead. Anyone tuning these
 * prompts should spend their effort there.
 */
export function anchorNegative(band: string): string {
  const base =
    'profile, side view, looking away, cropped face, hat, hood, veil, mask, hands near face, ' +
    'multiple people, blurry, out of focus, text, watermark, modern clothing, ' +
    'glamour, fashion model, airbrushed, plastic skin, makeup';
  if (band === 'young') return base;
  // Never for the `young` band, where "child" in a negative would be the wrong
  // instruction; for every other band this is what keeps a fifty-year-old from
  // being painted as a girl.
  return `${base}, child, teenager, young woman, young man, youthful, smooth unlined skin, baby face`;
}

export type AnchorResult = {
  identity: VisualIdentity;
  /** The url every later render of this person conditions on, if there is one. */
  ref: IdentityRef | null;
  /** made | reused | unavailable */
  outcome: 'made' | 'reused' | 'unavailable';
  ms: number;
};

/**
 * Establish this person's face, once, and record it.
 *
 * Rendered WITHOUT identity conditioning, necessarily - it is the reference,
 * so there is nothing yet for it to refer to. This is the only picture of a
 * person in the whole set for which `identity` is legitimately absent.
 *
 * Returns `outcome: 'unavailable'` rather than throwing when no renderer can
 * do this. The world does not stop for a picture (ADR-0012), and a village
 * whose faces drift is still a village.
 */
export async function ensureAnchor(
  db: DB,
  c: Character,
  tick: number,
  opts: { force?: boolean; weight?: number } = {},
): Promise<AnchorResult> {
  const t0 = Date.now();
  const identity = ensureIdentity(db, c, tick);
  const subject = anchorSubjectId(c.id);
  const url = `/art/${subject}.jpg`;

  // Reuse only when the bytes are there AND they belong to THIS revision.
  //
  // A row saying `ready` with no file behind it is worse than no row - it makes
  // every later render ask for a reference that cannot be loaded. But the
  // reverse trap is subtler and this world walks into it on its own: people
  // age. When somebody crosses an age band `ensureIdentity` writes a NEW
  // revision with no anchor, while the file from their old face is still sitting
  // on disk under the same name. Reusing it would pin a man of seventy to the
  // face he had at fifty and call it continuity.
  //
  // `revision === 1` is the exception, and it is what lets an existing world
  // adopt anchors it already has: nobody at revision 1 has aged across a band,
  // so a file under their name is legitimately theirs.
  const onDisk = existsSync(artPath(subject));
  const belongsToThisRevision = identity.anchorImages[0] === url || identity.revision === 1;
  if (!opts.force && onDisk && belongsToThisRevision) {
    if (identity.status !== 'ready' || identity.anchorImages[0] !== url) setAnchor(db, c.id, url);
    return {
      identity: { ...identity, status: 'ready', anchorImages: [url] },
      ref: { anchor: url, weight: opts.weight ?? 0.9 },
      outcome: 'reused',
      ms: Date.now() - t0,
    };
  }

  const made = await renderTo(subject, {
    prompt: anchorPrompt(identity, c.age),
    negative: anchorNegative(identity.ageBand),
    seed: identity.seed,
    shape: 'square',
  });
  if (!made) {
    run(db, "UPDATE visual_identities SET status = 'pending' WHERE id = ?", identity.id);
    return { identity, ref: null, outcome: 'unavailable', ms: Date.now() - t0 };
  }

  // A blank or refused anchor is WORSE than no anchor: every later picture of
  // this person would be conditioned on garbage, and it would look like the
  // renderer was working. Refuse it here rather than propagate it four times.
  const size = statSync(artPath(subject), { throwIfNoEntry: false })?.size ?? 0;
  if (size < 2048) {
    run(db, "UPDATE visual_identities SET status = 'failed' WHERE id = ?", identity.id);
    throw new Error(`anchor came back blank or refused (${size} bytes)`);
  }

  setAnchor(db, c.id, made);
  return {
    identity: { ...identity, status: 'ready', anchorImages: [made] },
    ref: { anchor: made, weight: opts.weight ?? 0.9 },
    outcome: 'made',
    ms: Date.now() - t0,
  };
}

/**
 * The reference to hand a slot render, if this person already has one.
 *
 * Deliberately returns null rather than `{}` or `true` when there is no anchor
 * on disk. `identity: true` with nothing behind it is the exact shape of the
 * original bug - it reads at every call site as "identity is handled" while the
 * renderer goes on painting from the description.
 */
export function anchorRef(db: DB, characterId: ID, weight = 0.9): IdentityRef | null {
  const identity = identityOf(db, characterId);
  const url = identity?.anchorImages[0];
  if (!url) return null;
  if (!existsSync(artPath(anchorSubjectId(characterId)))) return null;
  return { anchor: url, weight };
}
