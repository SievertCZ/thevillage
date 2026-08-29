// VISUAL IDENTITY
//
// Every inhabitant and every place has a face, and it is the SAME face every
// time you see it. That is the whole requirement: continuity. A portrait that
// changes between visits is worse than no portrait.
//
// Two providers, one identity:
//
//   1. A deterministic procedural portrait, drawn here as SVG from the
//      character's own id. Costs nothing, needs no GPU, is available the
//      instant a character exists, and never changes.
//   2. A rendered portrait from the atelier (ComfyUI behind the `noir.render/1`
//      contract), which replaces the procedural one when it arrives.
//
// The procedural version is not a placeholder to be embarrassed about. It is a
// woodcut-style medallion: a deliberate visual language for a village chronicle,
// and it keeps the world looking like a world even with no renderer attached.
//
// Nothing here is ever on the critical path of a tick. See ADR-0012.

import type { Character, Place } from '../core/types.ts';

/** Stable 32-bit hash. The same name always yields the same face. */
export function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A small deterministic stream of numbers derived from one seed. */
function streamOf(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0;
    return s / 4294967296;
  };
}

const pick = <T>(next: () => number, arr: readonly T[]): T => arr[Math.floor(next() * arr.length) % arr.length];

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

/** Verdigris, brass, iron and clay. One world, one set of inks. */
const SKIN = ['#C8A184', '#B08463', '#8E6248', '#E0BC9C', '#6E4A38', '#D2AE93'] as const;
const HAIR = ['#2B2119', '#4A3524', '#6E4B2A', '#8A6A3E', '#B99A5E', '#3A3A38', '#7A2E1C'] as const;
const CLOTH = ['#2F5D53', '#4A4030', '#5C3A2E', '#33445C', '#4E4459', '#3D5236', '#6A4A24'] as const;
const GROUND = ['#1B2320', '#20261F', '#1E2226', '#231F26'] as const;

/** A place's mark is drawn from what it is for, not from randomness. */
const PLACE_INK: Record<string, { ink: string; ground: string }> = {
  square: { ink: '#9FB3AC', ground: '#1C2422' },
  bakery: { ink: '#C79A55', ground: '#251E17' },
  mill: { ink: '#A8A08C', ground: '#211F1B' },
  cafe: { ink: '#B08968', ground: '#221B18' },
  library: { ink: '#7FA7C4', ground: '#1A1F26' },
  park: { ink: '#7BB08A', ground: '#18211A' },
  granary: { ink: '#C9B26A', ground: '#231F16' },
  farm: { ink: '#9FB870', ground: '#1D2119' },
  forest: { ink: '#5F9E7C', ground: '#151E19' },
  church: { ink: '#B9A9C9', ground: '#1F1B24' },
  house: { ink: '#A99A8A', ground: '#221F1C' },
  smithy: { ink: '#C08A6A', ground: '#241C19' },
  tavern: { ink: '#C2955F', ground: '#231C16' },
  mine: { ink: '#8F97A3', ground: '#1B1E22' },
  manor: { ink: '#C0A87E', ground: '#221E1A' },
};

// ---------------------------------------------------------------------------
// Character portrait
// ---------------------------------------------------------------------------

export type PortraitTraits = {
  skin: string;
  hair: string;
  cloth: string;
  ground: string;
  hairStyle: number;
  beard: boolean;
  jaw: number;
  brow: number;
  nose: number;
  collar: number;
};

/**
 * Derive a face from a character. Deterministic in the character id, so the
 * same person is recognisable across sessions, restarts and rerenders.
 */
export function portraitTraits(c: Pick<Character, 'id' | 'gender' | 'age' | 'nature'>): PortraitTraits {
  const next = streamOf(hashOf(c.id));
  const masculine = c.gender === 'm';
  return {
    skin: pick(next, SKIN),
    hair: pick(next, HAIR),
    cloth: pick(next, CLOTH),
    ground: pick(next, GROUND),
    hairStyle: Math.floor(next() * (masculine ? 3 : 4)),
    beard: masculine && next() < 0.45 && c.age > 24,
    jaw: 0.85 + next() * 0.3,
    brow: 0.9 + next() * 0.25,
    nose: 0.85 + next() * 0.3,
    collar: Math.floor(next() * 3),
  };
}

/**
 * A woodcut medallion. Flat shapes, heavy outline, no gradients - it reads at
 * 48px in a list and at 240px on a character sheet, and it never looks like a
 * failed attempt at a photograph.
 */
export function portraitSvg(
  c: Pick<Character, 'id' | 'name' | 'gender' | 'age' | 'nature' | 'office'> & { alive?: boolean },
  size = 96,
): string {
  const t = portraitTraits(c);
  const grey = c.age > 55;
  const hair = grey ? '#9A958C' : t.hair;

  const hairShape = [
    // cropped
    `<path d="M28 42 q0 -20 22 -20 q22 0 22 20 q-6 -9 -22 -9 q-16 0 -22 9 Z" fill="${hair}"/>`,
    // swept
    `<path d="M27 44 q-1 -23 23 -23 q24 0 23 23 q-8 -13 -18 -10 q-14 4 -28 10 Z" fill="${hair}"/>`,
    // receding
    `<path d="M30 40 q2 -17 20 -17 q18 0 20 17 q-9 -6 -20 -6 q-11 0 -20 6 Z" fill="${hair}" opacity="0.92"/>`,
    // long
    `<path d="M26 44 q0 -23 24 -23 q24 0 24 23 l0 26 q-5 -6 -7 -22 q-7 6 -17 6 q-10 0 -17 -6 q-2 16 -7 22 Z" fill="${hair}"/>`,
  ][t.hairStyle];

  const beard = t.beard
    ? `<path d="M35 60 q0 18 15 18 q15 0 15 -18 q-5 8 -15 8 q-10 0 -15 -8 Z" fill="${hair}" opacity="0.95"/>`
    : '';

  const collar = [
    `<path d="M22 100 q6 -18 28 -18 q22 0 28 18 Z" fill="${t.cloth}"/>`,
    `<path d="M22 100 q6 -18 28 -18 q22 0 28 18 Z" fill="${t.cloth}"/><path d="M42 84 l8 12 l8 -12 Z" fill="#0F1412" opacity="0.45"/>`,
    `<path d="M22 100 q6 -18 28 -18 q22 0 28 18 Z" fill="${t.cloth}"/><path d="M30 88 l40 0" stroke="#0F1412" stroke-opacity="0.35" stroke-width="3"/>`,
  ][t.collar];

  // An office is a fact about the world, so it shows on the portrait.
  const ring = c.office && c.office !== 'none' ? '#C7A354' : '#2A3833';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${escapeAttr(c.name)}">
  <defs><clipPath id="c${hashOf(c.id).toString(36)}"><circle cx="50" cy="50" r="46"/></clipPath></defs>
  <circle cx="50" cy="50" r="46" fill="${t.ground}"/>
  <g clip-path="url(#c${hashOf(c.id).toString(36)})">
    ${collar}
    <ellipse cx="50" cy="52" rx="${19 * t.jaw}" ry="${23 * t.jaw}" fill="${t.skin}"/>
    <path d="M${50 - 9 * t.brow} 45 q4 -3 8 0" stroke="#0F1412" stroke-opacity="0.5" stroke-width="2" fill="none"/>
    <path d="M${50 + 1 * t.brow} 45 q4 -3 8 0" stroke="#0F1412" stroke-opacity="0.5" stroke-width="2" fill="none"/>
    <circle cx="44" cy="51" r="2.1" fill="#171E1C"/>
    <circle cx="56" cy="51" r="2.1" fill="#171E1C"/>
    <path d="M50 54 l${-1.6 * t.nose} 6 l${3.2 * t.nose} 0 Z" fill="#0F1412" opacity="0.28"/>
    <path d="M45 66 q5 3 10 0" stroke="#0F1412" stroke-opacity="0.55" stroke-width="2" fill="none" stroke-linecap="round"/>
    ${beard}
    ${hairShape}
  </g>
  <circle cx="50" cy="50" r="46" fill="none" stroke="${ring}" stroke-width="3"/>
  ${c.alive === false ? MOURNING : ''}
</svg>`;
}

/**
 * A black ribbon across the corner. The dead stay in the world - in the
 * chronicle, in what people remember, in who owes whom - so their picture stays
 * too, marked. Removing them would be tidier and much worse.
 */
const MOURNING = `
  <g>
    <path d="M62 4 L96 38 L96 20 L80 4 Z" fill="#0B0E0D" opacity="0.92"/>
    <path d="M62 4 L96 38" stroke="#000" stroke-width="2" opacity="0.6"/>
  </g>`;

// ---------------------------------------------------------------------------
// Place mark
// ---------------------------------------------------------------------------

const PLACE_GLYPH: Record<string, string> = {
  bakery: '<path d="M20 58 q30 -26 60 0 q-30 12 -60 0 Z"/><path d="M34 52 l6 -10 M50 48 l0 -12 M66 52 l-6 -10" stroke-width="3" fill="none"/>',
  mill: '<circle cx="50" cy="50" r="8" fill="none" stroke-width="4"/><path d="M50 42 L50 16 M50 58 L50 84 M42 50 L16 50 M58 50 L84 50" stroke-width="5"/>',
  cafe: '<path d="M28 38 h34 v18 a17 17 0 0 1 -34 0 Z" fill="none" stroke-width="4"/><path d="M62 42 h8 a8 8 0 0 1 0 16 h-8" fill="none" stroke-width="4"/><path d="M30 76 h44" stroke-width="4"/>',
  library: '<path d="M26 28 h20 v46 h-20 Z M54 28 h20 v46 h-20 Z" fill="none" stroke-width="4"/><path d="M32 40 h8 M60 40 h8" stroke-width="3"/>',
  park: '<path d="M50 74 V48" stroke-width="5"/><path d="M50 50 q-20 -4 -18 -20 q14 -2 18 10 q4 -12 18 -10 q2 16 -18 20 Z" fill="none" stroke-width="4"/>',
  forest: '<path d="M38 74 V60 M62 74 V56" stroke-width="4"/><path d="M38 62 l-12 0 l12 -20 l12 20 Z M62 58 l-10 0 l10 -18 l10 18 Z" fill="none" stroke-width="4"/>',
  granary: '<path d="M24 76 V44 l26 -18 l26 18 v32 Z" fill="none" stroke-width="4"/><path d="M40 76 V56 h20 v20" fill="none" stroke-width="4"/>',
  farm: '<path d="M18 66 q16 -8 32 0 q16 8 32 0" fill="none" stroke-width="4"/><path d="M30 66 V46 M50 66 V42 M70 66 V46" stroke-width="4"/>',
  square: '<circle cx="50" cy="50" r="22" fill="none" stroke-width="4"/><path d="M50 28 V16 M50 84 V72 M28 50 H16 M84 50 H72" stroke-width="4"/>',
  church: '<path d="M50 16 V34 M42 24 h16" stroke-width="4"/><path d="M32 78 V44 l18 -12 l18 12 v34 Z" fill="none" stroke-width="4"/>',
  house: '<path d="M24 76 V46 l26 -20 l26 20 v30 Z" fill="none" stroke-width="4"/><path d="M44 76 V58 h12 v18" fill="none" stroke-width="4"/>',
  smithy: '<path d="M30 70 l24 -24" stroke-width="6"/><path d="M52 40 l14 -14 l10 10 l-14 14 Z" fill="none" stroke-width="4"/>',
  tavern: '<path d="M32 34 h30 v34 a15 15 0 0 1 -30 0 Z" fill="none" stroke-width="4"/><path d="M32 46 h30" stroke-width="3"/>',
  mine: '<path d="M26 72 l26 -30" stroke-width="6"/><path d="M48 40 q14 -14 28 -6 q-6 16 -22 18 Z" fill="none" stroke-width="4"/>',
  manor: '<path d="M20 76 V44 h60 v32 Z" fill="none" stroke-width="4"/><path d="M34 76 V58 h12 v18 M58 52 h10 v10 h-10 Z" fill="none" stroke-width="4"/>',
};

/** A place gets a mark for what it is for, not a random pattern. */
export function placeSvg(p: Pick<Place, 'id' | 'name' | 'kind'>, size = 120): string {
  const theme = PLACE_INK[p.kind] ?? { ink: '#9FB3AC', ground: '#1C2422' };
  const glyph = PLACE_GLYPH[p.kind] ?? PLACE_GLYPH.house;
  const next = streamOf(hashOf(p.id));
  // A faint texture so two places of the same kind are still distinguishable.
  const specks = Array.from({ length: 14 }, () => {
    const x = 8 + next() * 84;
    const y = 8 + next() * 84;
    const r = 0.6 + next() * 1.2;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.ink}" opacity="0.10"/>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${escapeAttr(p.name)}">
  <rect width="100" height="100" rx="10" fill="${theme.ground}"/>
  ${specks}
  <g stroke="${theme.ink}" fill="none" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>
  <rect x="1.5" y="1.5" width="97" height="97" rx="9" fill="none" stroke="${theme.ink}" stroke-opacity="0.35" stroke-width="2"/>
</svg>`;
}

function escapeAttr(s: string): string {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
}

// ---------------------------------------------------------------------------
// Prompt for the atelier
// ---------------------------------------------------------------------------

/**
 * The prompt is composed by CODE, never by a language model, and it is built
 * from the same deterministic traits as the procedural portrait. That is what
 * keeps a rendered face recognisably the same person as the drawn one, and the
 * same person as the last render.
 *
 * Layers, in order: locked identity, then age band, then permanent marks, then
 * status, then the transient moment. Only the last two may change between
 * renders; the first three are the identity and are frozen at creation.
 */
export function renderPrompt(
  c: Pick<Character, 'id' | 'name' | 'gender' | 'age' | 'nature' | 'office' | 'standing'>,
  opts: { permanentFeatures?: string[]; moment?: string } = {},
): { prompt: string; negative: string; seed: number } {
  const t = portraitTraits(c);
  const band =
    c.age < 20 ? 'in their late teens'
      : c.age < 35 ? 'in their late twenties'
        : c.age < 50 ? 'in their forties'
          : c.age < 62 ? 'in their fifties'
            : 'in their seventies';
  const build = t.jaw > 1.0 ? 'broad-faced' : 'narrow-faced';
  const hairWord = c.age > 55 ? 'grey' : ['black', 'dark brown', 'chestnut', 'light brown', 'fair', 'ash-grey', 'auburn'][HAIR.indexOf(t.hair as never)] ?? 'dark';
  const styleWord = ['close-cropped', 'swept back', 'thinning', 'long'][t.hairStyle];
  const person = c.gender === 'f' ? 'woman' : c.gender === 'm' ? 'man' : 'person';

  const identity = [
    `portrait of a ${person} ${band}`,
    `${build}`,
    `${hairWord} hair, ${styleWord}`,
    t.beard ? 'short beard' : '',
    ...(opts.permanentFeatures ?? []),
  ].filter(Boolean);

  const status =
    c.office && c.office !== 'none'
      ? `dressed as a village ${c.office}`
      : c.standing > 0.7
        ? 'well-kept working clothes'
        : c.standing < 0.3
          ? 'worn, patched clothing'
          : 'plain working clothes';

  const scene = [
    ...identity,
    status,
    opts.moment ?? '',
    'medieval northern European village',
    'muted verdigris and iron palette',
    'soft overcast daylight',
    'painterly, restrained, documentary',
  ].filter(Boolean);

  return {
    prompt: scene.join(', '),
    negative: 'text, watermark, signature, extra fingers, deformed, glamour, airbrushed, modern clothing, neon',
    // Same seed every time for this character: the anchor of visual continuity.
    seed: hashOf(`${c.id}:portrait`) % 2_000_000_000,
  };
}

/**
 * A thing, drawn as a thing: one object, plain ground, no hands, no scene. The
 * inventory is a shelf, not a diorama, and a bag of grain has to read at 40px.
 */
export function goodPrompt(good: string): { prompt: string; negative: string; seed: number } {
  const subject: Record<string, string> = {
    grain: 'a small heap of golden wheat grain and a few ears of wheat',
    flour: 'an open cloth sack of pale milled flour, a wooden scoop beside it',
    bread: 'a round dark rye loaf, one end cut',
    wood: 'a bundle of split firewood tied with cord',
    ore: 'several lumps of rough dark iron ore',
    iron: 'two forged iron bars, dark grey with hammer marks',
    tools: 'a hand axe and an iron chisel laid side by side',
    ale: 'a squat earthenware jug and a wooden cup of ale',
    flowers: 'a small bunch of wild meadow flowers, cornflowers and yarrow, stems bound with grass',
    book: 'a single hand-bound book with worn leather covers and a clasp',
    coin: 'a small pile of tarnished silver coins, irregular and hand-struck',
    meat: 'a joint of cured meat and two dark sausages hanging from a hook',
    water: 'a wooden pail of clear water, a dipper resting on its rim',
    stone: 'several rough-hewn blocks of grey building stone',
    livestock: 'a single brown cow standing in a straw-bedded stall',
    knife: 'a plain working knife with a worn wooden handle, on a leather sheath',
    armour: 'a padded gambeson and a simple open helmet resting on a bench',
  };
  return {
    prompt: [
      subject[good] ?? 'a plain everyday object',
      'single object, centred, plain dark stone surface, nothing else',
      'medieval northern European village',
      'muted verdigris and iron palette',
      'soft overcast daylight from one side',
      'painterly, restrained, documentary still life',
    ].join(', '),
    negative: 'text, watermark, hands, people, faces, multiple objects, clutter, modern items, neon, logo',
    seed: hashOf(`good:${good}`) % 2_000_000_000,
  };
}

export function placePrompt(p: Pick<Place, 'id' | 'name' | 'kind'>): { prompt: string; negative: string; seed: number } {
  const scene: Record<string, string> = {
    square: 'a small village square with a well, packed earth, low stone houses around it',
    bakery: 'a village bakery, brick oven, wooden counter, loaves cooling on a rack',
    mill: 'a watermill beside a stream, wooden wheel, sacks of grain',
    cafe: 'a modest village coffee house, plain wooden tables, a low fire',
    library: 'a small stone reading room, shelves of hand-bound books, one narrow window',
    park: 'a strip of common meadow at the edge of a village, wildflowers, a bench',
    granary: 'a timber granary raised on stone footings, sacks stacked inside',
    farm: 'a small field of grain at the edge of a village, low stone wall',
    forest: 'the edge of a mixed wood, cut stumps, a footpath',
    church: 'a small plain village chapel, whitewashed walls, wooden benches',
    house: 'a row of modest village dwellings, thatch and timber',
    quarry: 'a small open stone quarry, cut steps of grey rock, wooden sledges',
    pasture: 'a fenced pasture with a few cows grazing, a water trough',
    retreat: 'a quiet wooded ridge above a village, a narrow path, no buildings',
    manor: 'a modest fortified manor house of stone, walled yard, a heavy gate',
    well: 'a stone village well with a wooden windlass and a bucket',
    tavern: 'a low timber tavern, benches outside, a bush tied above the door',
    smithy: 'a village smithy, open forge glowing, anvil and tools',
    mine: 'a timber-framed mine entrance in a hillside, ore carts',
    brothel: 'a discreet timber house at the village edge, shuttered windows, a lantern by the door',
  };
  return {
    prompt: [
      scene[p.kind] ?? 'a modest village building',
      'no people',
      'medieval northern European village',
      'muted verdigris and iron palette',
      'soft overcast daylight',
      'painterly, restrained, documentary',
    ].join(', '),
    negative: 'text, watermark, people, faces, modern objects, neon, fantasy architecture',
    seed: hashOf(`${p.id}:place`) % 2_000_000_000,
  };
}

// ---------------------------------------------------------------------------
// THE HOUSE ROOT - the style is one decision, made once.
//
// Every picture in this world - the seed goods, the seed places, the portraits
// above, and anything an administrator renders from the console - ends in the
// same four phrases. That is not decoration; it is what makes a new picture
// belong on the same shelf as the old ones. The console shows the root
// read-only and appends it in code, so nobody can drift the world's look by
// typing a livelier prompt.
// ---------------------------------------------------------------------------

export const HOUSE_ROOT = [
  'medieval northern European village',
  'muted verdigris and iron palette',
  'soft overcast daylight from one side',
  'painterly, restrained, documentary',
] as const;

/** The negative prompt per subject kind, verbatim from the seed pipeline. */
export const HOUSE_NEG = {
  thing: 'text, watermark, hands, people, faces, multiple objects, clutter, modern items, neon, logo',
  place: 'text, watermark, people, faces, modern objects, cars, neon, fantasy architecture, castle, signage',
  person: 'text, watermark, signature, extra fingers, deformed hands, glamour, airbrushed, modern clothing, makeup, neon, plastic skin',
} as const;
