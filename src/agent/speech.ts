// SPEECH
//
// Where a language model belongs, and nowhere else:
//
//   Determinism decides what is possible and what happened.
//   The model decides what it MEANS to this person, and how they answer.
//
// It never sees world truth. It is handed a dossier assembled from ONE
// character's own memories, their own feelings and their own beliefs, and it
// answers as that person. It cannot move a coin, change a price or put anybody
// anywhere: it returns words. Everything that changes the world still goes
// through the action grammar and the validator.
//
// LOCAL FIRST. The village talks through Qwen on the workstation; the cloud is
// an escalation, not the default (ADR-045 in ATLAS). A village of thirty people
// having conversations is exactly the workload you do not want to meter.
//
// One hard-won detail: Qwen3.6 is a reasoning model, and asked politely for
// JSON it will spend its entire budget thinking and return an empty string -
// 2359 reasoning tokens and 37 seconds for one line of dialogue. Seeding the
// assistant turn with the character's name skips deliberation entirely: 0
// reasoning tokens, 1.6 seconds, and a better answer. Hence no JSON here, and
// hence the prefill.
//
// The transport - budget, cache, backpressure, breaker, the prefill itself -
// moved to `llm.ts` when the model stopped being used in one place and started
// being used in five (`voice.ts`). This file keeps what it was always about:
// what one character knows, and how they answer when spoken to.

import { all } from '../core/db.ts';
import type { Character, Locale, Register } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { bondBetween, getRelationship } from '../world/relationships.ts';
import { socialKnowledge } from './beliefs.ts';
import { ask, hash32, llmConfigured, llmProvider, type Provider } from './llm.ts';

export type Dossier = {
  name: string;
  self: string;
  situation: string;
  aboutThem: string;
  memories: string[];
  /** What this character thinks they know about other people. May be wrong. */
  knows: string[];
  /**
   * The last few things actually said between these two, oldest first. Without
   * it every exchange restarted from nothing and a conversation could not be
   * had - the villager greeted you afresh on the fourth question.
   */
  exchange: string[];
};

export type { Provider };

/** Local if it answers, cloud if it does not, silence if neither. */
export function speechProvider(): Provider {
  return llmProvider();
}

export function speechConfigured(): boolean {
  return llmConfigured();
}

const LANGUAGE: Record<Locale, string> = { en: 'English', cs: 'Czech' };

function genderWord(g: string): string {
  return g === 'f' ? 'woman' : g === 'm' ? 'man' : 'person';
}

/**
 * The one instruction a gendered language needs and English does not. Kept as
 * a function so every prompt in this layer says it the same way, and so
 * adding a third locale is one line rather than a search.
 */
export function grammarNote(locale: Locale): string {
  return locale === 'cs'
    ? 'Czech inflects for gender: use the forms that match YOUR OWN gender when you speak of yourself, and the listener\'s when you speak to them.'
    : '';
}

// ---------------------------------------------------------------------------
// What the character knows
// ---------------------------------------------------------------------------

/**
 * Everything this person has to go on, and nothing else. Assembled from their
 * own rows. No numbers reach the model: it is told that money is tight, never
 * that they hold eleven coin, because a model that has seen a number will say
 * the number and the simulation is the only thing allowed to do that.
 */
export function buildDossier(
  world: World,
  speaker: Character,
  listener: Character,
  locale: Locale,
): Dossier {
  const rel = getRelationship(world.db, speaker.id, listener.id);
  const bond = bondBetween(world.db, speaker.id, listener.id);
  const place = world.place(speaker.placeId);

  const memories = all<{ text_key: string; text_params: string }>(
    world.db,
    `SELECT text_key, text_params FROM memories
      WHERE character_id = ? AND faded = 0 AND subject_ids LIKE ?
      ORDER BY salience DESC LIMIT 5`,
    speaker.id,
    `%${listener.id}%`,
  ).map((m) => {
    let params: Record<string, string | number> = {};
    try {
      params = JSON.parse(m.text_params || '{}');
    } catch {
      /* a malformed memory is simply not recalled */
    }
    return t(locale, m.text_key, params);
  });

  const pressing: string[] = [];
  if ((speaker.needs.hunger ?? 0) > 0.6) pressing.push('you are hungry and it is on your mind');
  if ((speaker.needs.coin ?? 0) > 0.5) pressing.push('money is tight');
  if ((speaker.needs.belonging ?? 0) > 0.6) pressing.push('you have been lonely');
  if ((speaker.needs.safety ?? 0) > 0.5) pressing.push('you feel uneasy');

  const d = rel.dims;
  const feeling: string[] = [];
  if (d.familiarity < 0.15) feeling.push('you barely know them');
  else if (d.familiarity > 0.6) feeling.push('you know them well');
  if (d.trust > 0.3) feeling.push('you trust them');
  else if (d.trust < -0.25) feeling.push('you do not trust them');
  if (d.affection > 0.35) feeling.push('you are fond of them');
  else if (d.affection < -0.3) feeling.push('you dislike them');
  if (d.fear > 0.4) feeling.push('they make you wary');
  if (d.obligation > 0.4) feeling.push('you feel you owe them');
  if (d.rivalry > 0.4) feeling.push('you think of them as a rival');
  if (d.desire > 0.4) feeling.push('you are drawn to them');
  if (bond && bond.publicKnowledge) feeling.push(`they are your ${bond.kind}`);

  const work =
    speaker.office !== 'none'
      ? `You hold the office of ${speaker.office}.`
      : place && place.ownerId === speaker.id
        ? `You keep ${place.name}.`
        : '';

  return {
    name: speaker.name,
    self: [
      // Gender is here for one concrete reason, and it is not decoration.
      // Czech inflects the past tense and the predicate adjective by the
      // speaker's gender, and without this line Maya Fenn said "mam rad" -
      // the masculine form - while courting somebody. The world has always
      // known she is a woman; the model was simply never told.
      `You are ${speaker.name}, a ${genderWord(speaker.gender)} of ${speaker.age}, and you live in this village.`,
      work,
      `Your disposition: ${speaker.nature}.`,
      pressing.length ? `Right now: ${pressing.join('; ')}.` : 'Nothing much presses on you.',
    ].filter(Boolean).join(' '),
    situation: place
      ? `You are at ${place.name}. ${
          world.charactersAt(speaker.placeId).length > 3 ? 'It is busy.' : 'It is quiet.'
        }`
      : '',
    aboutThem: feeling.length
      ? `About ${listener.name}: ${feeling.join(', ')}.`
      : `You have no particular feelings about ${listener.name}.`,
    memories,
    // WHAT HAS ALREADY BEEN SAID between these two. A villager who greets you
    // identically on the fourth question is not taciturn, they are amnesiac -
    // and it was the clearest single reason a conversation went nowhere.
    // Messages are a record of what was said, not of what is true, so reading
    // them here breaks nothing: this is the speaker's own half of the exchange
    // plus what they were told to their face.
    exchange: all<{ from_id: string; text: string }>(
      world.db,
      `SELECT from_id, text FROM messages
        WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
          AND text != '' AND sent_tick >= ?
        ORDER BY sent_tick DESC, rowid DESC LIMIT 6`,
      speaker.id, listener.id, listener.id, speaker.id,
      Math.max(0, world.tick - 8),
    )
      .reverse()
      .map((m) => `${m.from_id === speaker.id ? 'you' : listener.name}: ${m.text}`),
    // Believed, not known. If Maya has it wrong she will say the wrong thing,
    // and that is the point: the model speaks from her head, not the database.
    knows: socialKnowledge(world, speaker.id, 6)
      .filter((k) => k.value > 0.5)
      .map((k) => {
        const who = world.character(k.subject);
        const other = k.object ? world.character(k.object) : null;
        const hedge = k.confidence > 0.8 ? '' : 'you have heard that ';
        if (k.kind === 'works_for' && who && other) return `${hedge}${who.name} works for ${other.name}`;
        if (k.kind === 'skimmed' && who) return `${hedge}${who.name} has been taking more than their share`;
        if (k.kind === 'stole' && who) return `${hedge}${who.name} once took something that was not theirs`;
        if (k.kind === 'owes' && who && other) return `${hedge}${who.name} owes ${other.name} money`;
        return '';
      })
      .filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Saying something back
// ---------------------------------------------------------------------------

export type Utterance = { say: string; register: Register; provider: Provider; ms: number };

/**
 * Ask the character what they say. Returns null if no model answers, and the
 * caller falls back to the templated reaction - the world must stay playable
 * with every model switched off.
 */
export async function speakBack(
  dossier: Dossier,
  said: string,
  heardAs: Register,
  locale: Locale,
): Promise<Utterance | null> {
  const provider = speechProvider();
  if (provider === 'none') return null;

  const system = [
    `You are ${dossier.name}, one inhabitant of a small medieval village.`,
    'Answer as that person, in their own voice, in one or two sentences.',
    'You are not a narrator and not an assistant. Never mention being a model.',
    '',
    'The simulation owns all facts, so:',
    '- never state a number, price, quantity or sum of money; be vague if pressed',
    '- never claim an event that is not among your memories below',
    '- never speak or act for anybody else',
    'You may deflect, refuse, be short, hide something, or lie, if that is who you are.',
    '',
    `Write in ${LANGUAGE[locale] ?? 'English'}. Output the spoken words only - no quotes, no name, no explanation.`,
    grammarNote(locale),
    '',
    dossier.self,
    dossier.situation,
    dossier.aboutThem,
    dossier.memories.length
      ? `What you remember about them: ${dossier.memories.join(' ')}`
      : 'You remember nothing in particular about them.',
    dossier.knows.length ? `What you think you know about people here: ${dossier.knows.join('; ')}.` : '',
    dossier.exchange.length
      ? `What has already passed between you just now, oldest first:\n${dossier.exchange.join('\n')}\nDo not greet them again and do not repeat yourself.`
      : '',
  ].filter(Boolean).join('\n');

  const user = `They say to you (${heardAs}): "${said || '...'}"`;

  // Somebody is watching a spinner, so this is the one call in the whole
  // system allowed to queue for a slot. Not cached: the same question asked
  // twice should not give back the same sentence word for word.
  const answer = await ask({
    kind: 'speech.reply',
    system,
    user,
    prefill: `${dossier.name}:`,
    urgency: 'now',
    maxTokens: 160,
    temperature: 0.85,
    seed: hash32(`${dossier.name}|${said}|${dossier.exchange.length}`),
  });

  if (!answer) return null;
  const reply = clean(answer.text);
  // Better silence, and the templated reaction the caller already has, than a
  // villager who suddenly explains that she is a language model.
  if (!reply || breaksCharacter(reply)) return null;
  return {
    say: reply,
    register: registerOf(reply, heardAs),
    provider: answer.provider,
    ms: answer.ms,
  };
}

/**
 * Strip anything that is not speech: a leaked name, surrounding quotes, stage
 * directions, and any thinking the model let slip.
 */
export function clean(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  s = s.replace(/^[A-ZÁ-Ž][\wÁ-Žá-ž' -]{0,24}:\s*/, '');
  s = s.replace(/^["'„»]+|["'“«]+$/g, '').trim();
  s = s.replace(/\*[^*]*\*/g, '').replace(/\s+/g, ' ').trim();
  return s.slice(0, 320);
}

/**
 * THE ASSISTANT BREAKING CHARACTER.
 *
 * Measured, not imagined. Asked to speak as somebody refusing a man work, the
 * model once answered:
 *
 *   "I cannot fulfill this request as it requires me to contradict the
 *    established facts of my character and situation..."
 *
 * - and without this check that paragraph would have been printed to a player
 * as a villager's line, in quotation marks, in the middle of a scene. It is
 * the single worst failure this layer can have: not a dull line, not a wrong
 * line, but the curtain coming down.
 *
 * Two signals, and either is enough. The first is the vocabulary an assistant
 * uses and a villager never does. The second is shape: these lines are all
 * asked for as one or two sentences, and a paragraph is already an answer to
 * a different question.
 */
const BREAKS_CHARACTER =
  /\b(as an ai|language model|i cannot fulfil|i cannot fulfill|i can't fulfil|i can't fulfill|i am unable to|i'm unable to|as an assistant|this request|the user|my (character|instructions|guidelines)|established facts|role[- ]?play|jako (jazykov|umel|umě)|nemohu splnit|nemohu vyhovet|nemohu vyhovět|tento pozadavek|tento požadavek|jako asistent)\b/i;

/**
 * Is this a villager speaking, or the model talking about being a model?
 * Returns true for anything that must never reach a player.
 */
export function breaksCharacter(text: string, maxChars = 260): boolean {
  if (!text) return false;
  if (BREAKS_CHARACTER.test(text)) return true;
  // A spoken line asked for as one sentence and returned as a paragraph is
  // almost always the model explaining itself.
  return text.length > maxChars && /\.\s+\S/.test(text.slice(0, maxChars));
}

/**
 * How it was said. Derived from the words rather than asked for, because
 * demanding structured output is what sent the model into its thinking loop.
 */
export function registerOf(text: string, fallback: Register): Register {
  const s = text.toLowerCase();
  if (/[!]{1,}$|zmiz|nech mě|jdi pryč|get out|leave me/.test(s)) return 'rude';
  if (/miluji|miluju|drah|lásk|beloved|my love/.test(s)) return 'intimate';
  if (/děkuj|prosím|rád|ráda|thank|please|glad/.test(s)) return 'warm';
  return fallback === 'rude' ? 'plain' : fallback;
}
