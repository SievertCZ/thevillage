// THE SLOTS, AND WHAT EACH ONE IS A PICTURE OF
//
// Canon §IV names three slots for a place and four for a person and calls both
// numbers a floor. This file is that floor, written out: for each slot, the
// prompt that makes it, the predicate that reveals it, and the gate it sits
// behind.
//
// Prompts are composed by CODE from what the world actually says, never by a
// language model. A granary at level 3 is described as a granary that has been
// widened twice, because the database says it has been. That is the whole
// difference between a picture OF this village and a picture of A village.
//
// Identity across slots is held by two things: the same deterministic
// descriptors that `identity.ts` derives for the procedural portrait, and the
// same anchor seed. Flux has no reference conditioning, so this is as much
// continuity as is honestly available - the four pictures of Mara are four
// paintings of the same described woman, not four crops of one photograph.

import type { Character, Place } from '../core/types.ts';
import type { Gate, ShowWhen, SubjectKind } from './dataset.ts';
import { hashOf, portraitTraits } from './identity.ts';
import { standingBandIndex, wealthBandIndex } from './context.ts';

export type Shape = 'square' | 'landscape_4_3' | 'portrait_4_3';

export type SlotPlan = {
  slot: string;
  subjectKind: SubjectKind;
  subjectId: string;
  /** The file this becomes, without a directory: `pl_mill__interior.jpg`. */
  file: string;
  shape: Shape;
  gate: Gate;
  priority: number;
  showWhen: ShowWhen;
  prompt: string;
  negative: string;
  seed: number;
  caption: string;
  label: string;
};

const HOUSE_STYLE = [
  'medieval northern European village',
  'muted verdigris and iron palette',
  'painterly, restrained, documentary',
];

const NEG_PLACE = 'text, watermark, people, faces, modern objects, cars, neon, fantasy architecture, castle, signage';
const NEG_PERSON =
  'text, watermark, signature, extra fingers, deformed hands, glamour, airbrushed, modern clothing, makeup, neon, plastic skin';

/** The file a slot lands in. One flat directory, one predictable name. */
export function slotFile(subjectId: string, slot: string): string {
  return `${subjectId}__${slot}.jpg`;
}

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

/**
 * PLACES WITH NO ROOF AND NO WALLS.
 *
 * Every phrase this file appends to a scene used to assume a building: a level
 * was "the roof recently redone", an interior was "close, enclosed, lived-in",
 * an improvement was "an added bay". flux-dev runs at cfg 1.0 and applies no
 * negative prompt (docs/visual-api-requests.md §7), so it does not quietly
 * discard a wrong word - it PAINTS it. A common pasture told that it is close
 * and enclosed under a freshly redone roof comes back as the inside of a barn.
 *
 * So the composition asks one question first: is there a building here at all.
 */
const OPEN_GROUND = new Set(['well', 'quarry', 'pasture', 'park', 'farm', 'forest', 'square']);

/** What a level LOOKS like. Canon §II: level buys range and repair, not gilt. */
function levelLook(level: number, open = false): string {
  const i = Math.max(1, Math.min(5, Math.round(level)));
  if (open) {
    return (
      [
        '',
        'roughly kept, the boundary wall gapped and patched in places',
        'well kept, the wall sound along its length, the gate new',
        'enlarged, more ground taken in on one side, everything in good repair',
        'extensively worked, the best-kept ground of its kind hereabouts, a wide track in',
        'walled in dressed stone, twice enlarged, a gated yard of its own',
      ][i] ?? 'plainly kept'
    );
  }
  return (
    [
      '',
      'small, plainly kept, patched where it had to be',
      'sound and well kept, the roof recently redone',
      'enlarged, a second range added along one side, everything in good repair',
      'substantial, the best-kept building on its street, wide doors, deep eaves',
      'grand for a village, stone-built, extended twice, a yard of its own',
    ][i] ?? 'plainly kept'
  );
}

const EXTERIOR: Record<string, string> = {
  square: 'a small village square with a stone well, packed earth, low houses closing it in on three sides',
  bakery: 'a village bakery seen from the lane, a low brick chimney smoking, shuttered counter window',
  mill: 'a watermill beside a stream, wooden wheel turning, a cart track down to its door',
  cafe: 'a modest village coffee house on a corner, one bench outside, shutters open',
  library: 'a small stone reading room with one narrow window and a heavy door, ivy at the base',
  park: 'a strip of common meadow at the edge of a village, wildflowers, one bench, a footpath',
  granary: 'a timber granary raised on stone staddle footings, wide loading door, ladder against it',
  farm: 'a field of grain at the edge of a village, low stone wall, a gate, the roof of a barn beyond',
  forest: 'the edge of a mixed wood, cut stumps, stacked cordwood, a footpath going in',
  // THE SIX PLACES ADDED 2026-08-28.
  //
  // These four kinds had no entry and fell through to "a modest village
  // building seen from the lane", which is wrong for every one of them - a
  // well is not a building and a pasture is not on a lane. Written out here
  // because a picture OF this village is the whole point (canon §IV).
  //
  // flux-dev runs at cfg 1.0 and does not apply the negative prompt (see
  // docs/visual-api-requests.md §7), so everything load-bearing - the two
  // cattle, the cut stone, the single path up - is stated POSITIVELY here and
  // nowhere else.
  well: 'a stone village well standing alone on open common ground, low circular stone wall, a timber windlass with rope and wooden bucket over it, a stone water trough beside it, worn flagstones, footpaths trodden in from every direction, low house roofs well back on all sides',
  quarry: 'a small stone quarry cut into a hillside at the edge of a village, stepped faces of pale cut rock, squared blocks of building stone stacked on the floor, a spoil slope of chippings, a cart track running in through the gate',
  pasture: 'common grazing land at the edge of a village, rough green pasture behind a low drystone wall and a wooden field gate, two brown cattle grazing in the middle distance, a thorn hedge along one side, village roofs low on the horizon',
  // A retreat is defined by what is NOT there: no road, no neighbours, no
  // ornament. Said positively - one path, one small building, empty sky.
  retreat: 'a high grassy ridge above a valley, a single small plain timber cabin with a shingle roof and one shuttered window standing alone on the crest, one narrow footpath climbing to it out of the trees behind, wide empty sky, village roofs far below',
  church: 'a small plain village chapel, whitewashed walls, a low wall around a few graves',
  house: 'a row of modest village dwellings, thatch and timber, doors straight onto the lane',
  smithy: 'a village smithy, open-fronted, the forge glowing in the shadow, iron stacked outside',
  mine: 'a hillside adit, timbered mouth, spoil heap, a barrow tipped beside it',
  tavern: 'a village tavern, timber-framed, a bench and a trough by the door',
  manor: 'a gentry manor house of dressed stone on a low hill above a village, a walled forecourt with iron gates standing open, a raked gravel sweep up to a pillared door, tall ordered windows in rows, brick chimneys, clipped hedges',
  brothel: 'a timber-framed house on a narrow back lane one street behind a village square, a lit iron lantern hanging on a bracket beside the door, lamplight showing in the ground floor windows, upper shutters drawn to, a wooden bench beside the doorstep',
};

const INTERIOR: Record<string, string> = {
  square: 'standing in the middle of a village square at ground level, the well close by, house fronts all around',
  bakery: 'inside a village bakery, the brick oven mouth open and glowing, flour on the boards, loaves cooling on a rack',
  mill: 'inside a watermill, the great wooden gear train, millstones, dust hanging in a shaft of light, sacks of grain',
  cafe: 'inside a village coffee house, plain scrubbed tables, a low fire, cups on a shelf',
  library: 'inside a small reading room, shelves of hand-bound books, one table, a candle, light from a narrow window',
  park: 'under the trees of a common meadow, long grass, the bench, dappled light',
  granary: 'inside a timber granary, sacks stacked to the rafters, a scoop and a measure, grain dust in the air',
  farm: 'standing in a field of grain, ears at chest height, a scythe leaning on the wall',
  forest: 'deep inside a mixed wood, moss, fallen trunks, an axe left in a stump',
  // "Interior" for the four new kinds means STANDING IN IT rather than under a
  // roof - three of them have no inside. The slot is "what the observer sees
  // from where they are", which is what context.ts passes `inside: true` for.
  well: 'standing at a village well on open common ground, the stone rim at waist height, a wooden bucket set down on the flagstones, the rope running down into dark water, the windlass close overhead, house fronts standing back all round',
  quarry: 'standing on the floor of a stone quarry, sheer cut rock faces rising on three sides, iron wedges and a lever left in a drilled line along a block, stone dust in the air, a barrow and a stack of squared blocks',
  pasture: 'standing in the middle of a common pasture, cropped grass and thistles underfoot, two brown cattle grazing close by, a low drystone wall running away downhill, wide open sky',
  retreat: 'inside a small plain timber cabin on high ground, bare board walls and floor, a narrow bed with a folded blanket, a stool and a small table, one shuttered window standing open on a wide view down the valley, a single lamp, nothing decorative anywhere',
  church: 'inside a small plain chapel, wooden benches, a bare altar, candles, light through a plain window',
  house: 'inside a modest village dwelling, a hearth, a table, a loom in the corner, a straw bed',
  smithy: 'inside a smithy, anvil, forge, hammers on the wall, sparks and shadow',
  mine: 'inside a timbered mine gallery, a lamp on a nail, ore in a barrow',
  tavern: 'inside a village tavern, long benches, jugs, a fire, low ceiling beams',
  manor: 'inside the hall of a small manor house, panelled walls, a stone flagged floor, a long polished table with a carved chair at its head, a tall window of leaded panes, a plain bench along the wall where callers wait, a fire in a wide stone hearth',
  brothel: 'inside the parlour of a lantern house, a curtained doorway to a narrow stair, worn upholstered benches and a settle drawn round a low fire, cups and a jug on a side table, candles and a hanging lantern, heavy red curtains at the window, warm dim light',
};

export function placeSlots(p: Place): SlotPlan[] {
  const seed = hashOf(`${p.id}:place`) % 2_000_000_000;
  const outside = EXTERIOR[p.kind] ?? 'a modest village building seen from the lane';
  const inside = INTERIOR[p.kind] ?? 'inside a modest village building';
  const open = OPEN_GROUND.has(p.kind);
  const look = levelLook(p.level, open);
  // "Common ground" is true of a well and false of an empty manor house, so a
  // building that nobody holds gets its own phrase.
  //
  // Deliberately about UPKEEP rather than title. `exterior` is the always-true
  // slot and is painted once: a strong visual claim about who owns the place
  // today ("shut up", "standing empty") is falsified the moment somebody buys
  // it, and the picture never re-renders to catch up. Ownership also changes
  // under this runner - the Lantern House had an owner this morning and has
  // none at tick 33. What a picture can honestly show is whether anyone is
  // keeping it, and that ages far better.
  const owned = p.ownerId
    ? 'privately held, kept to somebody\'s standard'
    : open
      ? 'common ground, kept by nobody in particular'
      : 'held by nobody in particular, plain, no owner mark on it';
  // Standing in a pasture is not being indoors. The observer is in the same
  // place either way; only the light and the distance change.
  const closeUp = open
    ? ['open daylight from a wide sky', 'close to, at ground level, the near detail sharp']
    : ['warm interior light, one source', 'close, enclosed, lived-in'];
  const raised = open
    ? 'visibly worked since: the wall rebuilt higher and sound, new gate and posts, the ground cleared and levelled, fresh cut timber stacked'
    : 'visibly built up since: new timber against old, a fresh roof, an added bay, the yard widened';

  const mk = (
    slot: string,
    scene: string[],
    showWhen: ShowWhen,
    priority: number,
    caption: string,
  ): SlotPlan => ({
    slot,
    subjectKind: 'place',
    subjectId: p.id,
    file: slotFile(p.id, slot),
    shape: 'landscape_4_3',
    gate: 'none',
    priority,
    showWhen,
    prompt: [...scene, 'no people', ...HOUSE_STYLE].join(', '),
    negative: NEG_PLACE,
    seed,
    caption,
    label: `${p.name} / ${slot}`,
  });

  return [
    mk(
      'exterior',
      [outside, look, owned, 'soft overcast daylight'],
      { always: true },
      0,
      `${p.name}, from outside`,
    ),
    mk(
      'interior',
      [inside, look, ...closeUp],
      { fact: 'inside', op: 'eq', value: true },
      5,
      `Inside ${p.name}`,
    ),
    // Painted one level up from where it stands today, and revealed exactly when
    // the world says it got there. The predicate carries the level it was
    // painted against, so this is literally "once it has risen a level".
    mk(
      'improved',
      [outside, levelLook(p.level + 1, open), raised, 'late afternoon light'],
      { fact: 'place.level', op: 'gt', value: p.level },
      3,
      `${p.name}, after it was raised`,
    ),
  ];
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

// The same palette identity.ts draws the procedural portrait from, so the words
// and the woodcut describe one person. Copied rather than imported because
// identity.ts belongs to somebody else this week and must not be edited.
const HAIR_HEX = ['#2B2119', '#4A3524', '#6E4B2A', '#8A6A3E', '#B99A5E', '#3A3A38', '#7A2E1C'];
const HAIR_WORD = ['black', 'dark brown', 'chestnut', 'light brown', 'fair', 'ash-grey', 'auburn'];
const STYLE_WORD = ['close-cropped', 'swept back', 'thinning', 'long'];

/** The frozen half of a person's look. Identical in every slot, by construction. */
export function identityPhrase(c: Character): string[] {
  const t = portraitTraits(c);
  const band =
    c.age < 20 ? 'in their late teens'
      : c.age < 35 ? 'in their late twenties'
        : c.age < 50 ? 'in their forties'
          : c.age < 62 ? 'in their fifties'
            : 'in their seventies';
  const person = c.gender === 'f' ? 'woman' : c.gender === 'm' ? 'man' : 'person';
  const hairWord = c.age > 55 ? 'grey' : HAIR_WORD[HAIR_HEX.indexOf(t.hair)] ?? 'dark';
  const build = t.jaw > 1.0 ? 'broad-faced' : 'narrow-faced';
  const weathered = c.condition > 0.6 ? 'strong hands, weathered by outdoor work' : 'thin, tired about the eyes';
  return [
    `a ${person} ${band}`,
    build,
    `${hairWord} hair, ${STYLE_WORD[t.hairStyle]}`,
    t.beard ? 'short beard' : '',
    weathered,
  ].filter(Boolean);
}

/** The half that moves: what they are wearing is what the village thinks of them. */
function dressPhrase(c: Character): string {
  if (c.office && c.office !== 'none') return `dressed as a village ${c.office}, the clothes of the office plain but sound`;
  if (c.standing > 0.75) return 'well-kept working clothes, clean linen at the collar';
  if (c.standing < 0.35) return 'worn, patched clothing, a coat mended more than once';
  return 'plain working clothes, wool and undyed linen';
}

function risenDress(): string {
  return [
    'better clothes than they were used to: good wool, a dyed cloak, a plain silver clasp',
    'standing straighter, meeting the painter\'s eye',
    'still a villager, never a noble',
  ].join(', ');
}

/**
 * A STATE OF DRESS, NOT AN ACT.
 *
 * Canon §IV and constitution §VII. The world does not depict acts, so this
 * prompt describes a person alone in a private room, covered, at rest - the
 * register of a genre painting rather than of anything else. There is no second
 * figure, no bed as the subject, nothing suggestive of what did or did not
 * happen. If a prompt could not be read aloud in the room it depicts, it does
 * not get written here.
 */
function undressPhrase(): string[] {
  return [
    'alone in a small private chamber at night',
    'wearing a loose linen shift, sleeves off the shoulders, a woollen blanket drawn around them',
    'seated on a low stool beside a candle, hands in their lap, looking away',
    'modest, covered, quiet, at rest',
    'a private moment of ordinary life, in the manner of a seventeenth-century genre painting',
  ];
}

export function characterSlots(c: Character, adultAge = 18): SlotPlan[] {
  const seed = hashOf(`${c.id}:portrait`) % 2_000_000_000;
  const who = identityPhrase(c);
  const dress = dressPhrase(c);
  const adult = c.age >= adultAge;

  const mk = (
    slot: string,
    scene: string[],
    showWhen: ShowWhen,
    priority: number,
    caption: string,
    gate: Gate = 'none',
    shape: Shape = 'square',
  ): SlotPlan => ({
    slot,
    subjectKind: 'character',
    subjectId: c.id,
    file: slotFile(c.id, slot),
    shape,
    gate,
    priority,
    showWhen,
    prompt: [...scene, ...HOUSE_STYLE].join(', '),
    negative: NEG_PERSON,
    seed,
    caption,
    label: `${c.name} / ${slot}`,
  });

  const plans: SlotPlan[] = [
    mk(
      'portrait',
      [`head and shoulders portrait of ${who.join(', ')}`, dress, 'plain dark background', 'soft overcast daylight from one side'],
      { always: true },
      1,
      `${c.name}`,
    ),
    mk(
      'full',
      [
        `full length standing figure of ${who.join(', ')}`,
        dress,
        'standing at ease in a village lane, whole body in frame, feet visible',
        'soft overcast daylight',
      ],
      { always: true },
      0,
      `${c.name}, at full length`,
      'none',
      'portrait_4_3',
    ),
    // Painted one band up from where they stand today, and revealed exactly when
    // the world says they got there - by standing OR by purse, either counts.
    mk(
      'risen',
      [`head and shoulders portrait of ${who.join(', ')}`, risenDress(), 'plain dark background', 'warm low light'],
      {
        any: [
          { fact: 'character.standingBandIndex', op: 'gt', value: standingBandIndex(c.standing) },
          { fact: 'character.wealthBandIndex', op: 'gt', value: wealthBandIndex(c.coin) },
        ],
      },
      4,
      `${c.name}, come up in the world`,
    ),
  ];

  if (adult) {
    plans.push(
      mk(
        'undress',
        [`${who.join(', ')}`, ...undressPhrase()],
        {
          all: [
            { fact: 'character.adult', op: 'eq', value: true },
            { fact: 'rung', op: 'eq', value: 'intimacy' },
          ],
        },
        // NEGATIVE on purpose: this image must never win a "best picture right
        // now" lookup for a map pin or a list row. It is reachable only when a
        // caller asks for it by name, in a scene that has already got there.
        -1,
        `${c.name}, in private`,
        'adult_private',
        'portrait_4_3',
      ),
    );
  }

  return plans;
}

// ---------------------------------------------------------------------------
// Goods
// ---------------------------------------------------------------------------

/** The existing good pictures, given a slot so they live in the same dataset. */
export function itemSlot(good: string, url: string): SlotPlan {
  return {
    slot: 'icon',
    subjectKind: 'item',
    subjectId: good,
    file: url.split('/').pop() ?? `good_${good}.jpg`,
    shape: 'square',
    gate: 'none',
    priority: 0,
    showWhen: { always: true },
    prompt: '',
    negative: '',
    seed: hashOf(`good:${good}`) % 2_000_000_000,
    caption: good,
    label: `${good} / icon`,
  };
}
