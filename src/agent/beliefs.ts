// WHAT AN AGENT THINKS IS TRUE
//
// The world knows how much bread is on the baker's shelf. An inhabitant only
// knows what they last saw, what somebody told them, and how long ago that was.
//
// This file exists because of a regression worth remembering. Native cognition
// originally read world state directly when building its candidate list, which
// made every intent valid by construction: 1287 intents, 0 refusals, and the
// belief-versus-truth separation - the point of the whole design - was never
// exercised once. Agents that cannot be wrong cannot be surprised, cannot be
// deceived, and cannot be interesting.
//
// So: seeing is believing, memory goes stale, and acting on stale memory gets
// you refused at the counter. A refusal is not a bug. It is the world telling
// an agent that it was wrong.

import { all, one, run } from '../core/db.ts';
import type { Character, Good, ID } from '../core/types.ts';
import { clamp01 } from '../core/util.ts';
import type { World } from '../world/engine.ts';

/** How many phases before a remembered quantity is treated as unreliable. */
const STALE_AFTER = 6;

// HOW A STORY WEARS DOWN AS IT TRAVELS.
//
// Retelling used to be lossless: the hearer copied the speaker's value and
// computed their own credence from trust alone, so a doubtful man repeating a
// rumour left the next person as certain as the witness had been, and a fact
// at the fourth remove was worth exactly as much as having stood there. A
// village in which nothing weakens has no rumour in it, only broadcast.
//
// Three things wear a story down, and each is one term below:
//   - the speaker's own doubt, which the hearer inherits (a multiplier, not a
//     discard: you cannot end up surer than the man telling you);
//   - the hearer's trust in that particular mouth;
//   - the distance from whoever actually saw it, which trust cannot repair -
//     every extra mouth is another chance to have got it slightly wrong.

/**
 * Credence against the speaker: trust 0 -> 0.30, trust 1 -> 0.75, and clamped
 * to nothing at all below trust -0.67 - a man you cannot believe tells you
 * nothing, however sure HE is.
 */
const TRUST_FLOOR = 0.3;
const TRUST_GAIN = 0.45;
/** Cost of each mouth beyond the first-hand telling. */
const HOP_DECAY = 0.8;
/**
 * Where an uncertain claim drifts to. Social propositions are held as 0..1
 * strengths, so the middle is the honestly indeterminate reading of one: not
 * "no" and not "yes" but "something of the sort, apparently".
 */
const INDETERMINATE = 0.5;
/** How much of a claim's sharpness survives being only half believed. */
const SHARPNESS_FLOOR = 0.4;

export type Held = {
  /** Best estimate. */
  value: number;
  /** Half-width of the uncertainty band. 0 means seen just now. */
  error: number;
  confidence: number;
  /** True when the agent has no basis at all and is guessing. */
  guess: boolean;
};

const UNKNOWN: Held = { value: 0, error: 0, confidence: 0, guess: true };

function propId(world: World, kind: 'has_stock' | 'price', placeId: ID, good: Good): ID {
  return world.propositionId(kind, placeId, good);
}

/** Write down what an agent has just seen with their own eyes. */
export function witness(world: World, observerId: ID, placeId: ID, good: Good, qty: number): void {
  const pid = propId(world, 'has_stock', placeId, good);
  run(
    world.db,
    `INSERT INTO beliefs (character_id, proposition_id, value, error, confidence, source, source_character_id, updated_tick)
     VALUES (?, ?, ?, 0, 1, 'witnessed', NULL, ?)
     ON CONFLICT(character_id, proposition_id) DO UPDATE SET
       value = ?, error = 0, confidence = 1, source = 'witnessed', hops = 0, updated_tick = ?`,
    observerId,
    pid,
    qty,
    world.tick,
    qty,
    world.tick,
  );
}

/**
 * Everyone standing in a place can see what is on the shelves. Called once per
 * phase per place, so being somewhere is what keeps your knowledge fresh.
 */
export function witnessPlace(world: World, placeId: ID): void {
  const place = world.place(placeId);
  if (!place || !place.ownerId) return;
  const goods = all<{ good: string }>(
    world.db,
    'SELECT good FROM prices WHERE place_id = ?',
    placeId,
  );
  const present = world.charactersAt(placeId);
  if (present.length === 0 || goods.length === 0) return;
  for (const g of goods) {
    const qty = world.stock(place.ownerId, g.good as Good);
    for (const c of present) witness(world, c.id, placeId, g.good as Good, qty);
  }
}

/**
 * What this agent believes is on the shelf. Fresh if they are standing there,
 * decayed toward uncertainty otherwise, and an honest "no idea" if they have
 * never been.
 */
export function believedStock(world: World, self: Character, placeId: ID, good: Good): Held {
  // Standing in the room beats remembering the room.
  if (self.placeId === placeId) {
    const place = world.place(placeId);
    const qty = place && place.ownerId ? world.stock(place.ownerId, good) : 0;
    witness(world, self.id, placeId, good, qty);
    return { value: qty, error: 0, confidence: 1, guess: false };
  }

  const pid = propId(world, 'has_stock', placeId, good);
  const row = one<{ value: number; updated_tick: number; confidence: number }>(
    world.db,
    'SELECT value, updated_tick, confidence FROM beliefs WHERE character_id = ? AND proposition_id = ?',
    self.id,
    pid,
  );
  if (!row) return UNKNOWN;

  const age = world.tick - row.updated_tick;
  // Confidence bleeds away with time; the error band widens.
  const confidence = clamp01(row.confidence * Math.max(0, 1 - age / (STALE_AFTER * 2)));
  const error = Math.min(8, age * 0.6);
  return { value: row.value, error, confidence, guess: confidence < 0.15 };
}

/**
 * The number an agent will actually plan against. Deliberately optimistic
 * within the error band: hope is what sends people to a shop that has just
 * sold out, and that walk is the story.
 */
export function plannedStock(world: World, self: Character, placeId: ID, good: Good): number {
  const held = believedStock(world, self, placeId, good);
  if (held.guess) {
    // Never been, nobody said. Assume a shop probably has some of its own wares.
    return 1;
  }
  return held.value + held.error * 0.5;
}

/** Hearing about a place from somebody who was there. Second-hand, and weaker. */
export function toldAbout(
  world: World,
  listenerId: ID,
  speakerId: ID,
  placeId: ID,
  good: Good,
  value: number,
  speakerTrust: number,
): void {
  const pid = propId(world, 'has_stock', placeId, good);
  const existing = one<{ confidence: number }>(
    world.db,
    'SELECT confidence FROM beliefs WHERE character_id = ? AND proposition_id = ?',
    listenerId,
    pid,
  );
  const credence = clamp01(0.25 + speakerTrust * 0.5);
  // Do not overwrite something seen with one's own eyes on stronger evidence.
  if (existing && existing.confidence > credence) return;
  run(
    world.db,
    `INSERT INTO beliefs (character_id, proposition_id, value, error, confidence, source, source_character_id, hops, updated_tick)
     VALUES (?, ?, ?, 2, ?, 'told', ?, 1, ?)
     ON CONFLICT(character_id, proposition_id) DO UPDATE SET
       value = ?, error = 2, confidence = ?, source = 'told', source_character_id = ?, hops = 1, updated_tick = ?`,
    listenerId,
    pid,
    value,
    credence,
    speakerId,
    world.tick,
    value,
    credence,
    speakerId,
    world.tick,
  );
}

/** How wrong is this agent, right now, about everything they think they know? */
export function delusion(world: World, characterId: ID): { checked: number; meanError: number } {
  const rows = all<{ proposition_id: string; value: number }>(
    world.db,
    'SELECT proposition_id, value FROM beliefs WHERE character_id = ?',
    characterId,
  );
  let total = 0;
  let checked = 0;
  for (const r of rows) {
    const p = one<{ kind: string; subject: string; object: string | null }>(
      world.db,
      'SELECT kind, subject, object FROM propositions WHERE id = ?',
      r.proposition_id,
    );
    if (!p || p.kind !== 'has_stock' || !p.object) continue;
    const place = world.place(p.subject);
    if (!place || !place.ownerId) continue;
    total += Math.abs(world.stock(place.ownerId, p.object as Good) - r.value);
    checked++;
  }
  return { checked, meanError: checked > 0 ? total / checked : 0 };
}

// ---------------------------------------------------------------------------
// Beliefs about people, not just about shelves
// ---------------------------------------------------------------------------
//
// "Hale works for Orin" started life as a row in a table that was simply true,
// which put it outside the world's own rule: World owns reality, agents own
// experience. A fact nobody can doubt, mishear, forget or lie about is not a
// social fact at all - it is scenery.
//
// So the world still knows who works for whom. Everybody else only knows what
// they saw, or what somebody told them, and how much they trusted the telling.

import type { PropositionKind } from '../core/types.ts';

export type Known = {
  propositionId: ID;
  kind: PropositionKind;
  subject: ID;
  object: string | null;
  value: number;
  confidence: number;
  source: string;
  sourceCharacterId: ID | null;
  /** Mouths between this belief and the person who saw the thing. 0 = you did. */
  hops: number;
  updatedTick: number;
};

/** Record what somebody saw with their own eyes. Certainty, until it decays. */
export function sawThat(
  world: World,
  observerId: ID,
  kind: PropositionKind,
  subject: ID,
  object: string | null,
  value: number,
): void {
  const pid = world.propositionId(kind, subject, object);
  run(
    world.db,
    `INSERT INTO beliefs (character_id, proposition_id, value, error, confidence, source, source_character_id, hops, updated_tick)
     VALUES (?, ?, ?, 0, 1, 'witnessed', NULL, 0, ?)
     ON CONFLICT(character_id, proposition_id) DO UPDATE SET
       value = ?, error = 0, confidence = 1, source = 'witnessed', source_character_id = NULL, hops = 0, updated_tick = ?`,
    observerId,
    pid,
    value,
    world.tick,
    value,
    world.tick,
  );
}

/**
 * What a hearing is worth: the speaker's own certainty, tempered by how far
 * this listener trusts that particular mouth, and worn down by how far the
 * story already is from anyone who saw it. `hops` is the HEARER'S resulting
 * distance, so a first-hand telling is 1.
 */
function credenceOf(
  speakerConfidence: number,
  trustInSpeaker: number,
  hops: number,
): number {
  const trustTerm = clamp01(TRUST_FLOOR + TRUST_GAIN * trustInSpeaker);
  // The first telling is free; every mouth after the witness costs.
  const distance = HOP_DECAY ** Math.max(0, hops - 1);
  return clamp01(clamp01(speakerConfidence) * trustTerm * distance);
}

/**
 * What a half-believed claim becomes. A thing seen is a sharp 1; a thing
 * "apparently" true is not the same row, so it is stored as a blunter one.
 *
 * This is the whole of the distortion, and the line is drawn here deliberately:
 * the DATA widens, the SENTENCE does not. "Josef saw them" becoming "Vaclav has
 * something going with Anna" becoming "he is cheating on his wife, apparently"
 * is wording, and wording is the model's business downstream of this row
 * (ADR-0016, I-2). An engine that rewrote the proposition would be authoring a
 * fact nobody asserted. So the proposition stays exactly what was claimed and
 * only the strength attached to it softens.
 */
function widened(value: number, credence: number): number {
  // Quantities (a shelf count) are not strengths and must not be pulled to 0.5.
  if (value < 0 || value > 1) return value;
  const sharpness = SHARPNESS_FLOOR + (1 - SHARPNESS_FLOOR) * clamp01(credence);
  return INDETERMINATE + (value - INDETERMINATE) * sharpness;
}

/**
 * Being told something. Weaker than seeing it, weaker again for every mouth it
 * has already passed through, and weighted by how far the listener trusts the
 * speaker - which is why a rumour from someone you distrust can leave you
 * knowing less than before.
 *
 * The speaker's own confidence used to be discarded here, which meant a man who
 * half believed a thing could make a stranger certain of it. It is now the
 * ceiling on what the hearer can end up holding.
 */
export function heardThat(
  world: World,
  listenerId: ID,
  speakerId: ID,
  propositionId: ID,
  value: number,
  trustInSpeaker: number,
  speakerConfidence = 1,
  speakerHops = 0,
): boolean {
  const hops = Math.max(0, Math.round(speakerHops)) + 1;
  const credence = credenceOf(speakerConfidence, trustInSpeaker, hops);
  const heardValue = widened(value, credence);
  // The further from the witness, the wider the band around whatever is held.
  const error = Math.min(0.6, 0.2 + 0.15 * (hops - 1));
  // Nothing credited is nothing believed. The telling still HAPPENED - the
  // claims row records it, with who said it and to whom - but a man you do not
  // believe at all does not get to leave a proposition in your head that the
  // rest of the world will later read as yours.
  if (credence <= 0) return false;
  const existing = one<{ confidence: number }>(
    world.db,
    'SELECT confidence FROM beliefs WHERE character_id = ? AND proposition_id = ?',
    listenerId,
    propositionId,
  );
  // Hearsay never overwrites something you saw yourself.
  if (existing && existing.confidence >= credence) return false;
  run(
    world.db,
    `INSERT INTO beliefs (character_id, proposition_id, value, error, confidence, source, source_character_id, hops, updated_tick)
     VALUES (?, ?, ?, ?, ?, 'told', ?, ?, ?)
     ON CONFLICT(character_id, proposition_id) DO UPDATE SET
       value = ?, error = ?, confidence = ?, source = 'told', source_character_id = ?, hops = ?, updated_tick = ?`,
    listenerId,
    propositionId,
    heardValue,
    error,
    credence,
    speakerId,
    hops,
    world.tick,
    heardValue,
    error,
    credence,
    speakerId,
    hops,
    world.tick,
  );
  return true;
}

/** What this character holds about a single proposition, if anything. */
export function whatTheyThink(world: World, characterId: ID, propositionId: ID): Known | null {
  const r = one<{
    value: number; confidence: number; source: string; source_character_id: string | null; hops: number; updated_tick: number;
  }>(
    world.db,
    'SELECT value, confidence, source, source_character_id, hops, updated_tick FROM beliefs WHERE character_id = ? AND proposition_id = ?',
    characterId,
    propositionId,
  );
  if (!r) return null;
  const p = one<{ kind: string; subject: string; object: string | null }>(
    world.db,
    'SELECT kind, subject, object FROM propositions WHERE id = ?',
    propositionId,
  );
  if (!p) return null;
  return {
    propositionId,
    kind: p.kind as PropositionKind,
    subject: p.subject,
    object: p.object,
    value: r.value,
    confidence: r.confidence,
    source: r.source,
    sourceCharacterId: r.source_character_id,
    hops: r.hops,
    updatedTick: r.updated_tick,
  };
}

/**
 * Everything this character believes about other people, ready to be told,
 * doubted or acted upon. Deliberately excludes shelf stock, which is noise in
 * a conversation.
 */
/**
 * `unfaithful` belongs on this list and was the one kind left off it - so the
 * thing a village most wants to pass around could reach no conversation and no
 * rumour, however many people had stood there and seen it.
 */
export function socialKnowledge(world: World, characterId: ID, limit = 12): Known[] {
  return all<{ proposition_id: string }>(
    world.db,
    `SELECT b.proposition_id FROM beliefs b
       JOIN propositions p ON p.id = b.proposition_id
      WHERE b.character_id = ? AND p.kind IN ('works_for','stole','skimmed','owes','took_bribe','courting','lied_to','unfaithful')
      ORDER BY b.confidence DESC, b.updated_tick DESC LIMIT ?`,
    characterId,
    limit,
  )
    .map((r) => whatTheyThink(world, characterId, r.proposition_id))
    .filter((k): k is Known => k !== null);
}
