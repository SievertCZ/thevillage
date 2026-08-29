// VOICE - the meaning layer over resolved facts.
//
// THE RULE THIS FILE EXISTS TO OBEY
//
//   Determinism decides what is possible and what happened.
//   The model decides what it MEANS to a character.
//
// Everything below runs strictly AFTER something has already happened. Nothing
// here can move a coin, change a price, put anybody anywhere, choose what a
// native inhabitant does next, or write a row. It reads, and it returns words.
// Delete this file and the world is exactly the same world, told less well.
//
// Concretely, and checkable by grep:
//
//   - no call to `world.emit`, `run(...)`, `world.rng`, `world.addStock`,
//     `world.addCoin`, `world.moveCharacter` or anything else that writes;
//   - nothing here is called from inside `tick()`; the scheduler is invoked
//     after a tick has committed, and it awaits nothing;
//   - a character speaks from `buildDossier`, which reads their memories,
//     their feelings and their BELIEFS - never `truth`, and never a number.
//
// WHY IT IS FIVE THINGS AND NOT ONE
//
// The model was wired into exactly one place: answering when somebody spoke to
// you. Everything else in the village was a template, and the templates were
// thin enough that the same sentence about sacks going to the granary appeared
// in every building at every hour. A world is not made dynamic by making one
// reply better. It is made dynamic by putting a voice on the moments that
// already carry meaning and currently pass in silence:
//
//   1. act    - a character speaking as they do something to somebody. The act
//               resolves deterministically FIRST; the line comes after, and
//               cannot contradict it. This is the one that turns an event into
//               a scene.
//   2. place  - what this building, at this hour, with these people and these
//               goods actually in it, looks like. Composed only from facts the
//               caller established. If it says the bakery smells of bread, the
//               bakery holds bread.
//   3. rumour - the wording of a claim drifting at each hop while the claim
//               itself stays exactly what the deterministic gossip system said.
//   4. felt   - what something done to you meant to you. The interior of
//               `doneToYou`.
//   5. bargain- flavour over a price or a wage that is already settled.
//
// EVERY ONE OF THEM DEGRADES. Each returns a `VoiceLine` whichever way the
// model goes, with `source: 'fallback'` and a deterministic string from
// `voice-strings.ts` when nothing answers. There is no path through this file
// that produces silence where the old world produced a line.

import { all } from '../core/db.ts';
import { GOODS, type Character, type Good, type ID, type Locale, type WorldEvent } from '../core/types.ts';
import { goodName } from '../i18n/index.ts';
import { vt, vtVariant } from '../i18n/voice-strings.ts';
import type { World } from '../world/engine.ts';
import { getRelationship } from '../world/relationships.ts';
import { REFERENCE_PRICE } from '../world/wages.ts';
import { t } from '../i18n/index.ts';
import { ask, hash32, llmStats, pickBy, type Provider, type Urgency } from './llm.ts';
import { breaksCharacter, buildDossier, clean, grammarNote } from './speech.ts';

export const VOICE_KINDS = ['act', 'place', 'rumour', 'felt', 'bargain'] as const;
export type VoiceKind = (typeof VOICE_KINDS)[number];

export type VoiceLine = {
  key: string;
  kind: VoiceKind;
  text: string;
  source: 'model' | 'fallback';
  provider: Provider;
  ms: number;
};

const LANGUAGE: Record<Locale, string> = { en: 'English', cs: 'Czech' };

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------
//
// IN MEMORY, ON PURPOSE. A generated line is not world state and must never
// become world state: the moment a model's output is written into `events` or
// `messages`, a replay of the same seed stops producing the same database and
// the whole determinism claim goes with it. So the voice layer keeps its own
// bounded map, keyed by the id of the fact it decorates, and the adapter joins
// on that key when it renders. Restart the process and the village loses its
// flourishes and none of its history.

const STORE_MAX = 2000;
const store = new Map<string, VoiceLine>();
const pending = new Map<string, Promise<VoiceLine | null>>();

function remember(line: VoiceLine): VoiceLine {
  if (store.has(line.key)) store.delete(line.key);
  store.set(line.key, line);
  while (store.size > STORE_MAX) {
    const oldest = store.keys().next();
    if (oldest.done) break;
    store.delete(oldest.value);
  }
  return line;
}

/** Whatever is ready for this key. Synchronous, and safe to call anywhere. */
export function voiceLine(key: string): VoiceLine | null {
  return store.get(key) ?? null;
}

/**
 * Bulk lookup for a render pass. An entry whose text is empty is a character
 * who chose to say nothing, which is a real answer and not a missing one - it
 * is left out of the result so a caller can write `lines[key]` without having
 * to distinguish silence from absence.
 */
export function voiceLines(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = store.get(k);
    if (v && v.text) out[k] = v.text;
  }
  return out;
}

export function clearVoiceStore(): void {
  store.clear();
  pending.clear();
}

/**
 * Start producing a line and return at once. THIS is what keeps a model out of
 * the tick path: the caller fires this and carries on, the answer lands in the
 * store some seconds later, and the next observation picks it up. A rejected
 * promise here is swallowed, because a failure to be eloquent is not an error
 * the simulation has any business hearing about.
 */
function begin(key: string, produce: () => Promise<VoiceLine | null>): Promise<VoiceLine | null> {
  const already = pending.get(key);
  if (already) return already;
  const p = produce()
    .then((line) => (line ? remember(line) : null))
    .catch(() => null)
    .finally(() => {
      pending.delete(key);
    });
  pending.set(key, p);
  return p;
}

// ---------------------------------------------------------------------------
// Words for quantities, because the model may never see a number
// ---------------------------------------------------------------------------

function qtyWord(n: number): string {
  if (n <= 0) return 'nothing';
  if (n === 1) return 'a single one';
  if (n <= 3) return 'a couple';
  if (n <= 8) return 'a fair amount';
  return 'a great deal';
}

function stockWord(n: number): string {
  if (n <= 0) return 'none';
  if (n <= 2) return 'a little';
  if (n <= 8) return 'some';
  return 'plenty';
}

function coinWord(n: number): string {
  if (n <= 0) return 'nothing';
  if (n <= 3) return 'a few coins';
  if (n <= 15) return 'a sum that means something';
  return 'a great deal of money';
}

// ---------------------------------------------------------------------------
// 1. A CHARACTER SPEAKING AS THEY ACT
// ---------------------------------------------------------------------------
//
// The highest-value one. `Court(target=Jan)` has already resolved: the world
// decided whether she was receptive, moved the feelings, wrote the memory and
// the causal edge. Only then is Kirr asked what he said while he did it, and
// whatever he says cannot change any of that. The act is the fact; the line is
// the scene.

/** Acts worth a voice, and how the character is understood to have acted. */
const ACT_PHRASE: Record<string, string> = {
  Gifted: 'you have just given them something of yours',
  Courted: 'you have just made it plain that you are drawn to them, and they did not turn away',
  CourtshipRefused: 'you have just made it plain that you are drawn to them, and they turned you down',
  Comforted: 'you have just tried to comfort them',
  Promised: 'you have just given them your word on something',
  Taught: 'you have just spent time teaching them something you know',
  Hired: 'you have just taken them on to work for you',
  HireRefused: 'you have just refused the work they were offered by you',
  Dismissed: 'you have just put them out of work',
  Quit: 'you have just walked out on them',
  WorkRefused: 'you have just refused them work when they asked for it',
  Lent: 'you have just lent them money',
  Repaid: 'you have just paid back what you owed them',
  RepaymentDemanded: 'you have just demanded, in front of people, that they pay you what they owe',
  DebtForgiven: 'you have just written off what they owed you',
  CollateralSeized: 'you have just taken what was pledged against their debt',
  Threatened: 'you have just threatened them',
  Accused: 'you have just accused them in public',
  Assaulted: 'you have just laid hands on them',
  Bribed: 'you have just quietly put money in their hand for something',
  Gossiped: 'you have just repeated to them something you believe about somebody else',
  ReliefDistributed: 'you have just handed out food to whoever needed it',
  WagesPaid: 'you have just paid them their wages',
  WagesMissed: 'you have just failed to pay them their wages',
  Supported: 'you have just backed them publicly for office',
  // No target, so this one never reaches the model: it resolves straight to
  // the deterministic line. A thief has nobody to say it to, and a muttered
  // half-sentence to yourself is worth having anyway.
  Stolen: 'you have just taken something that was not yours, and nobody stopped you',
};

/** Which fallback tone a line takes when no model answers. */
function toneToward(world: World, speaker: Character, listenerId: ID | null): 'warm' | 'plain' | 'cold' {
  if (!listenerId) return 'plain';
  const d = getRelationship(world.db, speaker.id, listenerId).dims;
  if (d.affection > 0.3 || d.desire > 0.4) return 'warm';
  if (d.affection < -0.2 || d.rivalry > 0.4 || d.trust < -0.25) return 'cold';
  return 'plain';
}

const FALLBACK_ACT: Record<string, string> = {
  Gifted: 'gift', Courted: 'court', CourtshipRefused: 'court', Comforted: 'comfort',
  Promised: 'promise', Taught: 'teach', Hired: 'hire', Dismissed: 'dismiss',
  HireRefused: 'refuse', WorkRefused: 'refuse', Lent: 'lend', Threatened: 'threaten',
  Accused: 'accuse', Assaulted: 'assault', Gossiped: 'gossip',
  ReliefDistributed: 'distribute_relief', Stolen: 'steal',
};

export function actVoiceKey(eventId: ID, locale: Locale): string {
  return `act|${eventId}|${locale}`;
}

/** Is this an event a character would plausibly say something over? */
export function actIsVoiceable(ev: WorldEvent): boolean {
  return Boolean(ACT_PHRASE[ev.type]) && Boolean(ev.actorId);
}

/**
 * What this character says as they do it, or nothing at all. The model is told
 * it may decline, and a great many characters should: a line on every single
 * act is as flat as a line on none, and the ones who stay silent are what make
 * the ones who speak land.
 */
export async function voiceAct(
  world: World,
  ev: WorldEvent,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  const key = actVoiceKey(ev.id, locale);
  const existing = store.get(key);
  if (existing) return existing;

  const actor = ev.actorId ? world.character(ev.actorId) : null;
  if (!actor) return null;
  // A person's own words are their own. The world does not put sentences in
  // the mouth of somebody who is sitting at a keyboard, and an external mind
  // has its own voice by construction (ADR-0006).
  if (actor.mind !== 'native') return null;

  const phrase = ACT_PHRASE[ev.type];
  if (!phrase) return null;
  const target = ev.targetId ? world.character(ev.targetId) : null;

  const fallback = (): VoiceLine => {
    const base = FALLBACK_ACT[ev.type];
    const tone = toneToward(world, actor, ev.targetId);
    const text = base
      ? vtVariant(locale, `vc.act.${base}.${tone}`, `${ev.id}|${actor.id}`)
      : '';
    return { key, kind: 'act', text, source: 'fallback', provider: 'none', ms: 0 };
  };

  if (!target) {
    // Relief and the like: aimed at everybody, so there is no dossier to build.
    return remember(fallback());
  }

  const d = buildDossier(world, actor, target, locale);

  // The one detail the act itself carries that the dossier cannot: whether the
  // thing given was made or picked by the giver. A gift you grew is a
  // different sentence from a gift you bought, and the world already knows
  // which it was.
  const detail: string[] = [];
  const p = ev.payload as { good?: string | null; qty?: number; coin?: number; selfMade?: boolean };
  if (ev.type === 'Gifted') {
    if (p.good) {
      detail.push(`what you gave was ${p.good}, ${qtyWord(Number(p.qty ?? 0))} of it`);
      if (p.selfMade) detail.push('and you made or picked it yourself rather than buying it');
    } else if (p.coin) {
      detail.push(`what you gave was money - ${coinWord(Number(p.coin))}`);
    }
  }

  const system = [
    `You are ${d.name}, one inhabitant of a small medieval village.`,
    'You have just DONE something. It is done; it cannot be undone or altered by anything you say.',
    'Say the one thing you say as you do it - a single sentence, in your own voice.',
    'You are not a narrator and not an assistant. Never mention being a model.',
    '',
    'The simulation owns all facts, so:',
    '- never state a number, price, quantity or sum of money',
    '- never claim an event that is not stated below',
    '- never speak or act for anybody else, and never describe your own gestures',
    '- do not announce what you are doing; they can see it. Say what it MEANS to you.',
    '- you are doing THIS ONE THING and nothing else. Do not say you are also',
    '  dismissing them, paying them, leaving, or anything the act did not include.',
    '',
    `If this person would say nothing at all, answer with a single dash: -`,
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the spoken words only.`,
    grammarNote(locale),
    '',
    d.self,
    d.situation,
    d.aboutThem,
    d.memories.length ? `What you remember about them: ${d.memories.join(' ')}` : '',
    d.knows.length ? `What you think you know about people here: ${d.knows.join('; ')}.` : '',
  ].filter(Boolean).join('\n');

  // Whose side of the act this is, spelled out. Without it the model read
  // "you have just taken them on to work for you" and answered as the person
  // being hired - the employer saying "I don't want pity, I want work."
  const user = [
    `You are ${d.name}. ${target.name} is the other person.`,
    `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}. You did it; ${target.name} did not.`,
    ...detail.map((x) => `Also: ${x}.`),
    `What do you, ${d.name}, say as you do it?`,
  ].join(' ');

  const answer = await ask({
    kind: 'voice.act',
    system,
    user,
    prefill: `${d.name}:`,
    urgency,
    maxTokens: 90,
    temperature: 0.9,
    seed: hash32(key),
    cacheKey: key,
  });

  if (!answer) return remember(fallback());
  const text = clean(answer.text);
  // A dash, an empty line, or a refusal to speak is a real answer: this person
  // did it without a word, and the scene is better for it.
  if (!text || /^[-–—.]+$/.test(text)) {
    return remember({ key, kind: 'act', text: '', source: 'model', provider: answer.provider, ms: answer.ms });
  }
  // The model explaining that it cannot play this character is the one output
  // that must never be shown. Take the deterministic line instead.
  if (breaksCharacter(text, 180)) return remember(fallback());
  return remember({ key, kind: 'act', text, source: 'model', provider: answer.provider, ms: answer.ms });
}

// ---------------------------------------------------------------------------
// 2. THE PLACE
// ---------------------------------------------------------------------------

export type PlaceFacts = {
  placeId: ID;
  name: string;
  kind: string;
  phase: string;
  /**
   * Who is standing here, by name.
   *
   * DELIBERATELY NOT PUT IN THE PROMPT. Perception already prints the names
   * (`nar.present`), so a description that lists them again says everything
   * twice - and the first attempt at this proved something worse: handed
   * "Bela Ruskin (the bailiff)" the Czech model returned him as a sheriff, a
   * chieftain and a mayor on three consecutive calls. Offices and names are
   * translated by i18n, which knows the right word, and never by a model
   * guessing at one. The scenery gets a COUNT and nothing else.
   */
  present: string[];
  /** How much company there is, as a phrase. Never a number. */
  company: string;
  ownerName: string | null;
  ownerPresent: boolean;
  /** Goods the keeper of this place actually holds, in words. */
  onCounter: { good: string; word: string }[];
  /** Priced here AND on the keeper's hands: what can genuinely be bought. */
  forSale: string[];
  /** Priced here and not held. The shelf a person walks away from. */
  soldOut: string[];
  busy: boolean;
  crowded: boolean;
  /** True only when the village as a whole is short of bread and grain. */
  villageHungry: boolean;
  harvestedToday: boolean;
  /** Traces of what has happened here, in words a person could notice. */
  happenings: string[];
};

/**
 * What a recent event leaves BEHIND in a room, rather than what it was called.
 *
 * The first version passed the raw event types through - "Recently here:
 * Worked, Moved, Ate" - and the model dutifully wrote them into the prose as a
 * shopping list of verbs. An event type is a schema name; what belongs in a
 * description is the trace it left, and only for the events that leave one.
 * Anything not on this list is dropped, which is why `Moved` and `Arrived` are
 * absent: everybody moves, so movement describes nothing.
 */
const TRACE: Record<string, string> = {
  Worked: 'somebody has been working here',
  WorkedPublic: 'somebody has been working here',
  Gathered: 'somebody has been gathering here',
  Bought: 'goods have changed hands here',
  Sold: 'goods have changed hands here',
  Stolen: 'something has gone missing from here',
  Accused: 'there was a public quarrel here',
  Assaulted: 'there was violence here',
  Threatened: 'there was a public quarrel here',
  Spoke: 'people have been talking here',
  Asked: 'people have been talking here',
  Gossiped: 'people have been talking here',
  Gifted: 'something passed between two people here',
  Courted: 'something passed between two people here',
  Died: 'somebody died here',
  Improved: 'the building has been worked on',
  PublicWorks: 'the building has been worked on',
  Ate: 'somebody has eaten here',
  Rested: 'somebody has been resting here',
  ReliefDistributed: 'food was handed out here',
  OfficeTaken: 'the village settled something here',
};

/**
 * Places where goods on the premises mean the place is in use. A bakery with
 * loaves on the board is working whether or not the baker is standing there;
 * a chapel with a sack in the corner is still an empty chapel.
 */
const WORKING_KINDS = new Set<string>([
  'farm', 'mill', 'bakery', 'smithy', 'mine', 'forest', 'tavern', 'granary', 'cafe',
]);

function companyWord(n: number): string {
  if (n <= 0) return 'nobody at all';
  if (n === 1) return 'one person, alone';
  if (n <= 3) return 'two or three people';
  if (n <= 6) return 'a small group';
  return 'a crowd';
}

/**
 * Facts, and only facts. Every clause below is read out of the world; nothing
 * is inferred, softened or invented, and the model is forbidden below from
 * adding to the list. That is the whole anti-hallucination contract for
 * scenery: if the line says the bakery smells of bread, `onCounter` said so.
 */
export function placeFacts(world: World, placeId: ID): PlaceFacts | null {
  const place = world.place(placeId);
  if (!place) return null;
  const here = world.charactersAt(placeId);
  const time = world.time();
  const owner = place.ownerId ? world.character(place.ownerId) : null;

  const onCounter: { good: string; word: string }[] = [];
  if (owner) {
    for (const [good, qty] of Object.entries(world.inventory(owner.id))) {
      if ((qty ?? 0) > 0) onCounter.push({ good, word: stockWord(Number(qty)) });
    }
  }

  // WHAT IS ACTUALLY BUYABLE, not what has a price written against it.
  //
  // A price row says a good is TRADED here; it says nothing about whether any
  // of it exists. The cafe carries a price for bread and has never held a
  // loaf, and handed "on sale: ale, bread" the model wrote "where grain and
  // bread await sale" - a smell of bread in a room a hundred paces from the
  // nearest one. So the brief gets the intersection: priced here AND on the
  // keeper's hands. The empty half is reported separately, as emptiness.
  const priced = all<{ good: string }>(
    world.db, 'SELECT good FROM prices WHERE place_id = ? ORDER BY good', placeId,
  ).map((r) => r.good);
  const stocked = new Set(onCounter.map((c) => c.good));
  const forSale = priced.filter((g) => stocked.has(g));
  const soldOut = priced.filter((g) => !stocked.has(g));

  // Scarcity is a fact about the VILLAGE, not about one shelf. An empty bakery
  // beside a full granary is a distribution problem and must not be described
  // as a famine.
  const held = (good: Good): number => {
    const r = all<{ s: number | null }>(
      world.db, 'SELECT SUM(qty) AS s FROM inventory WHERE good = ?', good,
    )[0];
    return r?.s ?? 0;
  };
  const mouths = Math.max(1, world.livingCharacters().length);
  const villageHungry = held('bread') + held('grain') + held('flour') < mouths;

  const recentEvents = world.recentEventsAt(placeId, Math.max(0, world.tick - 4));
  const happenings = [...new Set(
    recentEvents.map((e) => TRACE[e.type]).filter((x): x is string => Boolean(x)),
  )].slice(0, 3);

  return {
    placeId,
    name: place.name,
    kind: place.kind,
    phase: time.phase,
    present: here.map((c) => c.name),
    company: companyWord(here.length),
    ownerName: owner ? owner.name : null,
    ownerPresent: Boolean(owner && here.some((c) => c.id === owner.id)),
    onCounter,
    forSale,
    soldOut,
    // "Busy" is not "has stock". A chapel whose priest happens to hold a
    // sack of grain was being described as a room with somebody sitting in
    // it, because the only test was whether any goods existed. Goods speak
    // for a place that makes or sells things; everywhere else, only people do.
    busy: here.length >= 2 || (here.length >= 1 && onCounter.length > 0)
      || (WORKING_KINDS.has(place.kind) && onCounter.length > 0),
    crowded: here.length >= 4,
    villageHungry,
    harvestedToday: recentEvents.some((e) => e.type === 'Harvest'),
    happenings,
  };
}

/**
 * A cache key made of the facts themselves. Thirty inhabitants observing the
 * same bakery at the same hour produce ONE brief and one model call; the key
 * changes the moment the shelf, the hour or the company does. This is the
 * single reason a language model is affordable at tick rate.
 */
function placeSignature(f: PlaceFacts, locale: Locale): string {
  return [
    'place', f.placeId, f.phase, locale, f.company,
    f.ownerPresent ? 'keeper' : '',
    f.onCounter.map((c) => `${c.good}:${c.word}`).sort().join(','),
    f.forSale.join(','), f.soldOut.length ? 'soldout' : '',
    f.crowded ? 'crowd' : '', f.villageHungry ? 'hungry' : '', f.harvestedToday ? 'harvest' : '',
    f.happenings.slice().sort().join(','),
  ].join('|');
}

/** The deterministic floor. Different in every building and at every hour. */
export function placeFallback(f: PlaceFacts, locale: Locale, tick: number): string {
  const state = f.busy ? 'busy' : 'still';
  const parts: string[] = [];
  parts.push(vtVariant(locale, `vc.amb.${f.kind}.${state}`, `${f.placeId}|${Math.floor(tick / 4)}|${state}`));
  parts.push(vt(locale, `vc.amb.phase.${f.phase}`));
  if (f.harvestedToday) parts.push(vt(locale, 'vc.amb.harvest'));
  if (f.crowded) parts.push(vt(locale, 'vc.amb.crowd'));
  if (f.villageHungry) parts.push(vt(locale, 'vc.amb.hungry.village'));
  return parts.filter(Boolean).join(' ');
}

export function placeVoiceKey(f: PlaceFacts, locale: Locale): string {
  return `place|${f.placeId}|${hash32(placeSignature(f, locale)).toString(36)}|${locale}`;
}

/**
 * How the sentence starts.
 *
 * Two jobs at once. The first is the prefill's usual one - any assistant turn
 * at all keeps Qwen out of its reasoning block. The second is variety, and it
 * is the more interesting: measured against the model, a fixed opener made
 * every building in the village begin its description with the same three
 * words, which is the original complaint wearing a new coat. Choosing the
 * opener from the place's own signature means the bakery and the mill are
 * shaped differently before a word of content exists, and the same bakery in
 * the same state opens the same way on a replay.
 *
 * These specific openers were chosen by measurement, not by taste. "Around"
 * and "Kolem" invented a clock time, "Nad" produced nonsense, and a bare name
 * plus a dash ("The Bakery -") made the model write a dictionary entry: "a
 * bakery". What survived the probe is what is here.
 */
const PLACE_OPENERS: Record<Locale, string[]> = {
  en: ['The', 'It is', 'Inside', 'At this hour', 'Here'],
  // Czech is the shorter list because two openers were measured and cut. "Je"
  // led into a doubled verb twice in four calls ("Je stErka je plna obili"),
  // and "Vzduch" into a wrong case ("Vzduch voni pivo" for "pivem"). The three
  // that survive were grammatical every time. An opener that reliably derails
  // a smaller model's grammar is not a stylistic preference to argue about.
  cs: ['V', 'Uvnitř', 'Tady'],
};

export async function voicePlace(
  world: World,
  placeId: ID,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  const f = placeFacts(world, placeId);
  if (!f) return null;
  const key = placeVoiceKey(f, locale);
  const existing = store.get(key);
  if (existing) return existing;

  const fallback = (): VoiceLine => ({
    key, kind: 'place', text: placeFallback(f, locale, world.tick),
    source: 'fallback', provider: 'none', ms: 0,
  });

  // FACTS AS FIELDS, NOT AS SENTENCES.
  //
  // The first version wrote them as prose - "It is a square. The hour is
  // dawn." - and the model simply handed the prose back, in order, as its
  // description. A brief written in sentences invites transcription; a brief
  // written as a form has to be turned into sentences before it can be
  // answered, and turning facts into sentences is the whole job.
  const facts: string[] = [
    `kind: ${f.kind}`,
    `hour: ${f.phase}`,
    `people standing in it: ${f.company}`,
    f.ownerName
      ? `keeper: there is one, and they are ${f.ownerPresent ? 'here' : 'away'}`
      : 'keeper: none, and nobody owns it',
    f.onCounter.length
      ? `goods present: ${f.onCounter.map((c) => `${c.good} (${c.word})`).join(', ')}`
      : 'goods present: NONE. nothing is stored, stacked, cooking or on any shelf',
    f.forSale.length ? `on sale: ${f.forSale.join(', ')}` : 'on sale: nothing',
    f.soldOut.length ? 'note: this place trades, but the shelf for it is bare' : '',
    f.harvestedToday ? 'note: the harvest came in here this morning' : '',
    f.crowded ? 'note: busier than usual' : '',
    f.villageHungry ? 'note: the whole village is short of food' : '',
    ...f.happenings.slice(0, 2).map((h) => `trace: ${h}`),
  ].filter(Boolean);

  const system = [
    'You write the ATMOSPHERE of one place in a small medieval village: light, sound,',
    'smell, warmth or cold, the state of the things in it.',
    '',
    'ONE short sentence. Twenty-five words at the very most. Plain and concrete.',
    '',
    'You are given a closed list of facts about the place. It is the only thing you know.',
    '- Never state a fact that is not on the list. If it is not there, it is not there.',
    '- If goods are NONE, then nothing is on any shelf and nothing can be smelled,',
    '  cooking, stacked or ready. Describe the emptiness instead.',
    '- Never invent a person, a name, an animal, an object, a season, a clock time,',
    '  or a reason for anything.',
    '- NEVER name anybody. Not the keeper, not anyone standing here. They are named',
    '  elsewhere, and naming them twice is worse than not naming them at all.',
    '- Never say HOW MANY of anything there are - not in figures and not in words.',
    '  The phrase you were given for the company is the only one you may use.',
    '- Never state a price or a quantity.',
    '',
    'The facts are given as fields. Do not copy them back. Do not write them out one',
    'after another. Turn them into ONE sentence about what the room is like.',
    'Do not address the reader, do not write "you see".',
    '',
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the sentence only.`,
  ].join('\n');

  const user = `${facts.join('\n')}\n\nOne sentence:`;

  const answer = await ask({
    kind: 'voice.place',
    system,
    user,
    prefill: pickBy(PLACE_OPENERS[locale] ?? PLACE_OPENERS.en, `${key}|opener`),
    keepPrefill: true,
    urgency,
    // Short, because short is where this model's Czech holds up. Every long
    // Czech description that came back had a broken case ending or an invented
    // word somewhere in its second clause.
    maxTokens: 60,
    temperature: 0.8,
    seed: hash32(key),
    cacheKey: key,
  });

  if (!answer) return remember(fallback());
  const text = clean(answer.text);
  if (!text || breaksCharacter(text, 220) || !placeLineIsSound(text, f, facts, locale)) return remember(fallback());
  return remember({ key, kind: 'place', text, source: 'model', provider: answer.provider, ms: answer.ms });
}

/**
 * The three ways a generated description actually went wrong when measured
 * against the model, and the check for each. This runs on every line, and a
 * line that fails any of them is discarded in favour of the deterministic
 * floor - which is always available, always grounded, and never worse than a
 * sentence that contradicts what the player can see.
 */
function placeLineIsSound(text: string, f: PlaceFacts, facts: string[], locale: Locale): boolean {
  // 1. It named somebody. Perception already names them, and a description
  //    that repeats the roll says everything twice - or, in Czech, invents an
  //    office for them ("Bela Ruskin, the sheriff") that the village does not
  //    have.
  if (f.present.some((n) => n && text.includes(n))) return false;
  if (f.ownerName && text.includes(f.ownerName)) return false;

  // 2. It handed the brief back. "It is a square. The hour is dawn. Standing
  //    in it is a crowd." - a real answer from a real call, and the reason the
  //    facts are now written as fields rather than as sentences.
  const lower = text.toLowerCase();
  let echoed = 0;
  for (const fact of facts) {
    const value = fact.slice(fact.indexOf(':') + 1).trim().toLowerCase();
    if (value.length >= 12 && lower.includes(value)) echoed++;
  }
  if (echoed >= 2) return false;

  // 3. It counted. A figure in a description is always wrong, because the
  //    world never told it one - a Czech line came back with "tisice postav",
  //    thousands of figures, in a village of thirty.
  if (/\d/.test(text)) return false;

  // 4. It named a good that is not here. THE central promise of this whole
  //    layer, and the one worth spending a check on: if the line says the
  //    bakery smells of bread, the bakery holds bread. The cafe held ale and
  //    grain and the model wrote "where grain and bread await sale"; there
  //    was no bread within a hundred paces.
  if (mentionsAbsentGood(text, f, locale)) return false;

  return true;
}

/**
 * Strip diacritics and lower-case, so "moukou" and "mouka" share a stem and a
 * Czech case ending cannot smuggle an invented loaf past the check.
 */
function stem(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function mentionsAbsentGood(text: string, f: PlaceFacts, locale: Locale): boolean {
  const here = new Set<string>([...f.onCounter.map((c) => c.good), ...f.forSale]);
  const body = stem(text);
  for (const good of GOODS) {
    if (here.has(good)) continue;
    for (const name of [good, goodName(locale, good)]) {
      const root = stem(name).slice(0, 4);
      // Three letters is not a word, it is a coincidence: the good "ale" would
      // match the Czech conjunction "ale" and the English "pale" on every
      // other line. Short names are simply not checked.
      if (root.length < 4) continue;
      if (new RegExp(`\\b${root}`).test(body)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3. RUMOUR
// ---------------------------------------------------------------------------
//
// The deterministic gossip system decides WHAT is claimed, who claims it, how
// confident they are and how many mouths it has passed through. None of that
// is negotiable here. The model is handed the settled claim and asked only for
// the WORDING at this hop - the hedge, the swagger, the "you did not hear it
// from me" - and is told in as many words that changing who or what is the one
// thing it may not do.

export function rumourVoiceKey(claim: string, hops: number, locale: Locale): string {
  return `rumour|${hash32(claim).toString(36)}|${hops}|${locale}`;
}

export async function voiceRumour(
  world: World,
  speaker: Character,
  listener: Character | null,
  claim: string,
  hops: number,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  const key = rumourVoiceKey(claim, hops, locale);
  const existing = store.get(key);
  if (existing) return existing;

  const shape = hops <= 0 ? 'vc.rumour.fresh' : hops === 1 ? 'vc.rumour.hearsay' : 'vc.rumour.thirdhand';
  const fallback = (): VoiceLine => ({
    key, kind: 'rumour', text: vt(locale, shape, { claim }),
    source: 'fallback', provider: 'none', ms: 0,
  });

  const confidence =
    hops <= 0 ? 'you saw this yourself and you are certain of it'
      : hops === 1 ? 'somebody told you this directly; you half believe it'
        : 'this has gone through several mouths before it reached you and you know it';

  const system = [
    `You are ${speaker.name}, an inhabitant of a small medieval village, repeating something you believe.`,
    'You will be given a claim. THE CLAIM IS FIXED.',
    '- The person it is about must not change. The thing they are said to have done must not change.',
    '- You may hedge it, sharpen it, name that you heard it from somebody, or lower your voice.',
    '- You may not add a second accusation, a number, a date, or a new person.',
    'One sentence. Speak it as you would say it out loud.',
    '',
    `You: ${confidence}.`,
    listener ? `You are telling ${listener.name}.` : '',
    '',
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the spoken words only.`,
    grammarNote(locale),
  ].filter(Boolean).join('\n');

  const answer = await ask({
    kind: 'voice.rumour',
    system,
    user: `The claim, exactly: ${claim}`,
    prefill: `${speaker.name}:`,
    urgency,
    maxTokens: 70,
    temperature: 0.95,
    seed: hash32(key),
    cacheKey: key,
  });

  if (!answer) return remember(fallback());
  const text = clean(answer.text);
  if (!text || breaksCharacter(text, 200)) return remember(fallback());
  return remember({ key, kind: 'rumour', text, source: 'model', provider: answer.provider, ms: answer.ms });
}

// ---------------------------------------------------------------------------
// 4. WHAT IT MEANT TO THE PERSON IT HAPPENED TO
// ---------------------------------------------------------------------------
//
// The meaning layer over `doneToYou`. The world already decided what happened
// and how far it moved them; perception already noticed that it is the third
// time this week. What is missing is the interior - the half-sentence that
// turns a log line into an experience - and that is exactly the part a
// deterministic template cannot write, because it depends on everything at
// once.

export type FeltInput = {
  /** The event that was aimed at this person. */
  eventId: ID;
  type: string;
  /** Already rendered by the caller in the reader's own locale. */
  rendered: string;
  byId: ID | null;
  /** How many times this person has done this to you this week, if repeated. */
  times: number;
};

/** Second-person openers, per language. See the prefill note in `voicePlace`. */
const FELT_OPENERS: Record<Locale, string[]> = {
  en: ['You', 'It', 'Something in you'],
  cs: ['Cítíš', 'Připadá ti', 'Něco v tobě'],
};

export function feltVoiceKey(eventId: ID, selfId: ID, locale: Locale): string {
  return `felt|${eventId}|${selfId}|${locale}`;
}

export async function voiceFelt(
  world: World,
  self: Character,
  input: FeltInput,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  const key = feltVoiceKey(input.eventId, self.id, locale);
  const existing = store.get(key);
  if (existing) return existing;

  const other = input.byId ? world.character(input.byId) : null;
  const d = other ? getRelationship(world.db, self.id, other.id).dims : null;

  const fallback = (): VoiceLine => {
    let fk = 'vc.felt.plain';
    if (input.times >= 3) fk = d && d.trust < 0 ? 'vc.felt.repeated.wary' : 'vc.felt.repeated.warm';
    else if (d && d.familiarity < 0.15) fk = 'vc.felt.stranger';
    else if (d && d.affection > 0.3) fk = 'vc.felt.kind';
    else if (d && d.affection < -0.2) fk = 'vc.felt.cold';
    return { key, kind: 'felt', text: vt(locale, fk), source: 'fallback', provider: 'none', ms: 0 };
  };

  if (!other || !d) return remember(fallback());

  const feeling: string[] = [];
  if (d.familiarity < 0.15) feeling.push('you barely know them');
  else if (d.familiarity > 0.6) feeling.push('you know them well');
  if (d.trust > 0.3) feeling.push('you trust them');
  else if (d.trust < -0.25) feeling.push('you do not trust them');
  if (d.affection > 0.35) feeling.push('you are fond of them');
  else if (d.affection < -0.3) feeling.push('you dislike them');
  if (d.fear > 0.4) feeling.push('they make you wary');
  if (d.obligation > 0.4) feeling.push('you feel you owe them');
  if (d.desire > 0.4) feeling.push('you are drawn to them');

  const system = [
    `You write one short line of ${self.name}'s inner reaction to something that has just been done to them.`,
    'ONE sentence, second person ("you"), plain and unliterary. It is a thought, not a speech.',
    '',
    '- Report only what this person could feel or notice. No facts they were not given.',
    '- Never state a number, a price or a quantity.',
    '- Do not repeat what happened; they already know. Say what it lands as.',
    '- Ambivalence is welcome. So is suspicion, so is being unmoved.',
    '',
    `About the other person: ${feeling.length ? feeling.join(', ') : 'you have no particular feelings about them'}.`,
    input.times >= 3
      ? `This is not the first time: ${other.name} has done this to you ${input.times >= 5 ? 'again and again' : 'several times'} this week.`
      : '',
    '',
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the one line only.`,
    grammarNote(locale),
  ].filter(Boolean).join('\n');

  const answer = await ask({
    kind: 'voice.felt',
    system,
    user: `What happened: ${input.rendered}`,
    // A sentence opener, not a name tag - and one in the reader's own
    // language. An English prefill on a Czech line produced "Youwatch the
    // charm slide into place": the wrong language and the space eaten by the
    // trim, in one go. `keepPrefill` puts the opener back on with its space.
    prefill: pickBy(FELT_OPENERS[locale] ?? FELT_OPENERS.en, key),
    keepPrefill: true,
    urgency,
    maxTokens: 70,
    temperature: 0.85,
    seed: hash32(key),
    cacheKey: key,
  });

  if (!answer) return remember(fallback());
  const text = clean(answer.text);
  if (!text || breaksCharacter(text, 220)) return remember(fallback());
  return remember({ key, kind: 'felt', text, source: 'model', provider: answer.provider, ms: answer.ms });
}

// ---------------------------------------------------------------------------
// 5. A BARGAIN, AFTER THE NUMBERS ARE SETTLED
// ---------------------------------------------------------------------------
//
// The price is the world's. The wage is the world's. What is missing is that
// somebody said something while the coin changed hands. The model is told
// whether the deal was cheap, fair or steep - as a word, derived from the
// reference price the economy already holds - and never the figure.

export type BargainInput = {
  eventId: ID;
  /** 'sale' or 'wage'. */
  sort: 'sale' | 'wage';
  sellerId: ID;
  buyerId: ID | null;
  good: string | null;
  /** Where the settled price sits against the reference. Never the number. */
  standing: 'cheap' | 'fair' | 'steep';
};

export function bargainVoiceKey(eventId: ID, locale: Locale): string {
  return `bargain|${eventId}|${locale}`;
}

export async function voiceBargain(
  world: World,
  input: BargainInput,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  const key = bargainVoiceKey(input.eventId, locale);
  const existing = store.get(key);
  if (existing) return existing;

  const seller = world.character(input.sellerId);
  const buyer = input.buyerId ? world.character(input.buyerId) : null;

  const fallback = (): VoiceLine => {
    const fk =
      input.sort === 'wage'
        ? input.standing === 'cheap' ? 'vc.bargain.wage.low' : 'vc.bargain.wage.fair'
        : input.standing === 'steep' ? 'vc.bargain.seller.steep' : 'vc.bargain.seller.good';
    return { key, kind: 'bargain', text: vt(locale, fk), source: 'fallback', provider: 'none', ms: 0 };
  };

  if (!seller || seller.mind !== 'native') return remember(fallback());

  const what =
    input.sort === 'wage'
      ? `You have just settled what you will pay ${buyer ? buyer.name : 'them'} for a day's work, and the wage is ${input.standing === 'cheap' ? 'less than the work is worth' : input.standing === 'steep' ? 'more than you would like to pay' : 'about what it is worth'}.`
      : `You have just sold ${input.good ?? 'goods'}${buyer ? ` to ${buyer.name}` : ''}, and the price is ${input.standing === 'cheap' ? 'below what such a thing usually fetches' : input.standing === 'steep' ? 'well above what such a thing usually fetches' : 'about the usual'}.`;

  const rel = buyer ? getRelationship(world.db, seller.id, buyer.id).dims : null;
  const system = [
    `You are ${seller.name}, keeping a counter in a small medieval village.`,
    'Say the one thing you say as the deal closes. ONE short sentence.',
    '- Never state a number, a price, a wage or a sum.',
    '- Do not describe your gestures. Do not narrate. Speak.',
    '- Grumbling, defending your price, or apologising for it are all allowed.',
    buyer && rel
      ? `About ${buyer.name}: ${rel.affection > 0.3 ? 'you like them' : rel.affection < -0.2 ? 'you do not much like them' : 'they are a customer, no more'}.`
      : '',
    '',
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the spoken words only.`,
    grammarNote(locale),
  ].filter(Boolean).join('\n');

  const answer = await ask({
    kind: 'voice.bargain',
    system,
    user: what,
    prefill: `${seller.name}:`,
    urgency,
    maxTokens: 60,
    temperature: 0.9,
    seed: hash32(key),
    cacheKey: key,
  });

  if (!answer) return remember(fallback());
  const text = clean(answer.text);
  if (!text || breaksCharacter(text, 180)) return remember(fallback());
  return remember({ key, kind: 'bargain', text, source: 'model', provider: answer.provider, ms: answer.ms });
}

// ---------------------------------------------------------------------------
// ONE DOOR
// ---------------------------------------------------------------------------
//
// Five kinds of voice would otherwise be five decisions at every call site,
// and a call site that has to know which kind an event deserves will get it
// wrong the first time somebody adds an act. `voiceForEvent` takes a committed
// event and works it out: the socially loaded acts get a spoken line, a
// `Gossiped` gets the rumour treatment, a `Sold` gets the bargain. Everything
// else gets nothing, which is most things and is correct.
//
// It never throws and never blocks longer than the model does.

/**
 * How sure the speaker is, turned into how many mouths it has passed through.
 *
 * A proper hop count lives on `Claim`, and `claims` still has no writer, so
 * there is nothing yet to read. Confidence is the honest proxy the gossip
 * system does already record: a thing you saw yourself comes with high
 * confidence, a thing three people repeated to you does not. When `claims`
 * gains a writer this should read `hops` and this function should go.
 */
export function hopsFromConfidence(confidence: number): number {
  if (confidence >= 0.85) return 0;
  if (confidence >= 0.55) return 1;
  return 3;
}

/** The key a committed event's line will be filed under, or null if it has none. */
export function voiceKeyForEvent(ev: WorldEvent, locale: Locale): string | null {
  if (ev.type === 'Gossiped') {
    const claim = t(locale, ev.textKey, ev.textParams);
    const conf = Number((ev.payload as { confidence?: number }).confidence ?? 1);
    return rumourVoiceKey(claim, hopsFromConfidence(conf), locale);
  }
  if (ev.type === 'Sold' || ev.type === 'Bought') return bargainVoiceKey(ev.id, locale);
  if (actIsVoiceable(ev)) return actVoiceKey(ev.id, locale);
  return null;
}

export async function voiceForEvent(
  world: World,
  ev: WorldEvent,
  locale: Locale,
  urgency: Urgency = 'ambient',
): Promise<VoiceLine | null> {
  try {
    if (ev.type === 'Gossiped') {
      const speaker = ev.actorId ? world.character(ev.actorId) : null;
      if (!speaker || speaker.mind !== 'native') return null;
      const listener = ev.targetId ? world.character(ev.targetId) : null;
      const conf = Number((ev.payload as { confidence?: number }).confidence ?? 1);
      // The claim is what the deterministic gossip system already decided and
      // already rendered. The model gets that sentence and may only change how
      // it is said.
      const claim = t(locale, ev.textKey, ev.textParams);
      return await voiceRumour(world, speaker, listener, claim, hopsFromConfidence(conf), locale, urgency);
    }

    if (ev.type === 'Sold' || ev.type === 'Bought') {
      const p = ev.payload as { good?: string; qty?: number; gain?: number; cost?: number };
      const qty = Number(p.qty ?? 0);
      const paid = Number(p.gain ?? p.cost ?? 0);
      if (!p.good || qty <= 0 || paid <= 0) return null;
      const place = ev.placeId ? world.place(ev.placeId) : null;
      // Who is speaking is who keeps the counter, not who walked in.
      const sellerId = ev.type === 'Sold' ? (place?.ownerId ?? ev.targetId ?? ev.actorId) : (place?.ownerId ?? null);
      const buyerId = ev.type === 'Sold' ? ev.actorId : ev.actorId;
      if (!sellerId) return null;
      return await voiceBargain(world, {
        eventId: ev.id,
        sort: 'sale',
        sellerId,
        buyerId: buyerId === sellerId ? null : buyerId,
        good: p.good,
        standing: priceStanding(p.good, paid / qty),
      }, locale, urgency);
    }

    if (actIsVoiceable(ev)) return await voiceAct(world, ev, locale, urgency);
    return null;
  } catch {
    return null;
  }
}

/**
 * Where a settled price sits against what the good is normally worth - as a
 * word, because a word is all the model may ever be handed. The bands match
 * the constitution's price band (0.7-2.0x reference) rather than being picked
 * to sound right: below the band is cheap, above it is steep, inside it is
 * what everybody expects to pay.
 */
export function priceStanding(good: string, unitPrice: number): 'cheap' | 'fair' | 'steep' {
  const reference = REFERENCE_PRICE[good];
  if (!reference || !Number.isFinite(unitPrice)) return 'fair';
  const ratio = unitPrice / reference;
  if (ratio < 0.9) return 'cheap';
  if (ratio > 1.6) return 'steep';
  return 'fair';
}

// ---------------------------------------------------------------------------
// The scheduler
// ---------------------------------------------------------------------------
//
// Called AFTER a tick has committed, from the adapter's catch-up loop. It
// awaits nothing and returns in microseconds: everything it starts lands in
// the store later and is picked up by whoever observes next. If the model is
// down, every one of these resolves to a fallback line just as fast.
//
// The budget is the point. Thirty inhabitants acting every phase is thirty
// candidate lines; almost all of them are `Moved`, `Worked` and `Ate`, which
// nobody says anything over. What is left is filtered by salience and capped,
// so a phase costs a handful of calls rather than a queue.

export type WarmOptions = {
  /** Most model calls to start for acts in one pass. */
  actBudget?: number;
  /** Most place descriptions to start in one pass. */
  placeBudget?: number;
  /** Below this salience an act is not worth a voice. */
  minSalience?: number;
  /**
   * How far back to look. Defaults to the phase just committed. A caller that
   * has just caught up several phases at once - the adapter does exactly this
   * after a laptop wakes - should pass the tick it started from, so the acts
   * it skipped over still get their moment.
   */
  sinceTick?: number;
};

export type WarmReport = { acts: number; places: number; skipped: number };

/**
 * Give the last phase a voice. Fire-and-forget by construction: THIS FUNCTION
 * MUST NEVER BE AWAITED FROM INSIDE `tick()`, and it is written so that
 * awaiting it would be pointless anyway - it starts work and returns.
 */
export function warmVoices(world: World, locale: Locale, opts: WarmOptions = {}): WarmReport {
  const actBudget = opts.actBudget ?? 4;
  const placeBudget = opts.placeBudget ?? 3;
  const minSalience = opts.minSalience ?? 0.2;
  const report: WarmReport = { acts: 0, places: 0, skipped: 0 };

  try {
    // --- acts, most salient first ----------------------------------------
    const rows = all<{ id: string }>(
      world.db,
      `SELECT id FROM events
        WHERE tick >= ? AND actor_id IS NOT NULL AND IFNULL(process, 0) = 0
          AND salience >= ?
        ORDER BY salience DESC, rowid DESC LIMIT 40`,
      Math.max(0, opts.sinceTick ?? world.tick - 1),
      minSalience,
    );
    for (const r of rows) {
      if (report.acts >= actBudget) break;
      const ev = world.event(r.id);
      if (!ev) continue;
      const key = voiceKeyForEvent(ev, locale);
      if (!key) continue;
      if (store.has(key) || pending.has(key)) {
        report.skipped++;
        continue;
      }
      report.acts++;
      void begin(key, () => voiceForEvent(world, ev, locale, 'ambient'));
    }

    // --- places somebody is actually standing in --------------------------
    //
    // An empty building does not need describing to nobody. Ordering by how
    // many people are there spends the budget where it will be read.
    const inhabited = all<{ place_id: string; n: number }>(
      world.db,
      `SELECT place_id, COUNT(*) AS n FROM characters
        WHERE alive = 1 GROUP BY place_id ORDER BY n DESC LIMIT 12`,
    );
    for (const p of inhabited) {
      if (report.places >= placeBudget) break;
      const f = placeFacts(world, p.place_id);
      if (!f) continue;
      const key = placeVoiceKey(f, locale);
      if (store.has(key) || pending.has(key)) {
        report.skipped++;
        continue;
      }
      report.places++;
      void begin(key, () => voicePlace(world, p.place_id, locale, 'ambient'));
    }
  } catch {
    // The voice layer failing must never be visible to the world. It is
    // decoration; a decoration that can stop a tick is a defect.
  }
  return report;
}

/**
 * For the one path where waiting is correct: a player has just acted and is
 * looking at a spinner. Bounded, and it returns the fallback the moment the
 * budget runs out rather than holding the response open.
 */
export async function voiceNow(
  produce: () => Promise<VoiceLine | null>,
  budgetMs = 4_000,
): Promise<VoiceLine | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([produce().catch(() => null), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function voiceStats(): { store: number; pending: number; llm: ReturnType<typeof llmStats> } {
  return { store: store.size, pending: pending.size, llm: llmStats() };
}
