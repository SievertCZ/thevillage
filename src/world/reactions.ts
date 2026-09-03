// REACTIONS
//
// A player handed somebody bread and nothing appeared to happen. The mechanics
// had run perfectly - a feeling moved, a memory formed, a causal edge was
// written - and none of it reached the person who did it.
//
// Mechanics nobody can see do not exist. This file is the answer: when an act
// lands on somebody, they RESPOND, visibly, in words, in the same phase.
//
// The response is deterministic and composed from things the world already
// knows: how much the act moved them, how they felt about you beforehand, and
// what kind of person they are. It is not a language model - though this is
// precisely the seam where one belongs later, and the shape of the output is
// already what a model would be asked to fill in.
//
// Two rules:
//   - a reaction reports something TRUE about the receiver's state, never a
//     number, and never their private goals;
//   - the receiver's own feelings decide the words, so the same gift from
//     somebody they distrust reads differently.

import { HUNGRY_ENOUGH } from './survival.ts';
import type { Character, ID, LocalizedText, RelDim } from '../core/types.ts';
import type { Relationship } from '../core/types.ts';

export type ReactionInput = {
  actor: Character;
  receiver: Character;
  /** The act that landed. */
  type: string;
  /** How the receiver's feelings moved. */
  delta: Partial<Record<RelDim, number>>;
  /** The receiver's view of the actor, AFTER the change. */
  after: Relationship;
  /** The receiver's view BEFORE, so we can tell when something shifted. */
  beforeImpression: string;
  afterImpression: string;
};

export type Reaction = {
  /** What the receiver does or says, as a localisable line. */
  line: LocalizedText;
  /** A quieter second line when how they see you actually changed. */
  shift: LocalizedText | null;
  /** Strength 0..1, used for salience and for whether it is worth an event. */
  weight: number;
};

const sum = (d: Partial<Record<RelDim, number>>): number =>
  (d.affection ?? 0) + (d.trust ?? 0) + (d.respect ?? 0) + (d.desire ?? 0) - (d.fear ?? 0);

/**
 * Turn an act plus its emotional consequence into something the player can see.
 * Returns null when nothing worth reporting happened - a passing greeting from
 * somebody you already know well should not generate ceremony.
 */
export function reactionTo(input: ReactionInput): Reaction | null {
  const { actor, receiver, type, delta, after } = input;
  const move = sum(delta);
  const warmth = after.dims.affection;
  const trust = after.dims.trust;
  const fear = after.dims.fear;
  const params = { actor: actor.name, receiver: receiver.name };

  // How hard the act landed decides how much ceremony it earns.
  const big = Math.abs(move) > 0.16;
  const notable = Math.abs(move) > 0.05;

  let line: LocalizedText | null = null;

  if (type === 'gift' || type === 'give') {
    // The same threshold the act uses, so the picture and the fact agree: over
    // this line the gift is eaten where it is handed over, and this is the
    // sentence for that. Below it, it goes in the bag and gets a calmer line.
    const starving = (receiver.needs.hunger ?? 0) > HUNGRY_ENOUGH;
    if (starving) line = { key: 'react.giftHungry', params };
    else if (big && warmth > 0.3) line = { key: 'react.giftWarm', params };
    else if (trust < -0.2) line = { key: 'react.giftWary', params };
    else if (big) line = { key: 'react.giftGlad', params };
    else line = { key: 'react.giftPlain', params };
  } else if (type === 'comfort') {
    line = big ? { key: 'react.comfortDeep', params } : { key: 'react.comfortPlain', params };
  } else if (type === 'speak' || type === 'ask_about') {
    if (!notable) return null;
    line = warmth > 0.3 ? { key: 'react.spokeWarm', params } : warmth < -0.2 ? { key: 'react.spokeCold', params } : { key: 'react.spokePlain', params };
  } else if (type === 'threaten') {
    line = fear > 0.5 ? { key: 'react.threatFear', params } : { key: 'react.threatDefiant', params };
  } else if (type === 'court') {
    line = (delta.desire ?? 0) > 0.1 ? { key: 'react.courtWarm', params } : { key: 'react.courtCool', params };
  } else if (type === 'lend') {
    line = { key: 'react.lend', params };
  } else if (type === 'teach') {
    line = { key: 'react.teach', params };
  } else if (type === 'seize_collateral') {
    line = { key: 'react.seized', params };
  } else if (type === 'forgive_debt') {
    line = { key: 'react.forgiven', params };
  } else if (type === 'distribute_relief') {
    line = { key: 'react.relief', params };
  } else if (type === 'accuse') {
    line = { key: 'react.accused', params };
  }

  if (!line) return null;

  // Only mention a change of standing when it genuinely crossed a threshold.
  const shift =
    input.beforeImpression !== input.afterImpression
      ? { key: 'react.shift', params: { receiver: receiver.name, how: input.afterImpression } }
      : null;

  return { line, shift, weight: Math.min(1, Math.abs(move) * 3) };
}

/**
 * The record of what came of something a player did, so it can be shown back to
 * them next time they look. Without this an act vanishes into the tick.
 */
export type Outcome = {
  intentId: ID;
  tick: number;
  type: string;
  accepted: boolean;
  reason: string | null;
  /** What the world recorded happening. */
  text: LocalizedText | null;
  /** How the other person responded, if anyone was on the receiving end. */
  reaction: LocalizedText | null;
  shift: LocalizedText | null;
};
