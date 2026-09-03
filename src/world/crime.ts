// WHAT A CRIME LEAVES BEHIND
//
// For a hundred and fifty days theft was free. One villager stole thirty
// times, was never accused, was never fined, and finished with an exactly
// average reputation. Of course it became the dominant strategy: it was the
// only way of getting anything that had no downside at all.
//
// The obvious fix - catch every thief - is worse than the disease. If stealing
// is always detected it stops being a decision and becomes suicide, and a
// world where nobody would ever consider it is no more interesting than one
// where everybody does. So the mechanic is split in two, and the two halves
// are independent:
//
//   THE TRACE IS CERTAIN.   Every theft is recorded. The world knows what went,
//                           from whom, where, when, and by whose hand. That
//                           record never lies and never fades.
//
//   THE LINK IS NOT.        Whether anybody can tie that trace to the person
//                           who left it depends on where it happened, when, who
//                           was standing about, and how hard somebody looks
//                           afterwards.
//
// Which leaves room for the whole chain in between:
//
//   evidence -> suspicion -> investigation -> accusation -> proof -> penalty
//
// A theft may be solved within the hour, or three weeks later, or never. That
// uncertainty is the entire point: it is what makes stealing a gamble rather
// than either a wage or a death sentence.
//
// The second principle is that the money is the smaller half of the penalty. A
// fine is paid once. Being known as a thief follows a person into every hiring,
// every loan, every courtship and every election, because the people who saw it
// remember individually and act on it themselves. The parish takes your coin;
// the baker simply never employs you again, and that is worse.

import { all, one, run, type DB } from '../core/db.ts';
import type { ID } from '../core/types.ts';
import { clamp01 } from '../core/util.ts';
import { REFERENCE_PRICE } from './wages.ts';

// ---------------------------------------------------------------------------
// How much a scene gives away
// ---------------------------------------------------------------------------

/**
 * Different thefts leave different traces, and the difference is physical
 * rather than moral. Lifting a purse in a crowded square is very hard to pin on
 * anybody; a broken chest is still broken in the morning.
 *
 *   a purse in a crowd      0.15   many hands, and nobody sure whose
 *   common ground           0.25   who is to say the sack was ever counted
 *   a house at night        0.40   somebody may have heard the door
 *   a shop counter by day   0.70   the owner is standing right there
 *   a forced chest          0.85   the damage tells the story without you
 *
 * Crowds cut both ways and the code says so: another pair of eyes is another
 * chance of being seen, but a press of bodies is also cover.
 */
export function evidenceLeft(
  placeKind: string,
  phase: string,
  peoplePresent: number,
  forced: boolean,
): number {
  const byPlace: Record<string, number> = {
    square: 0.15, park: 0.18, road: 0.2,
    farm: 0.25, forest: 0.22, mine: 0.3,
    house: 0.4, manor: 0.45,
    tavern: 0.35, cafe: 0.35, church: 0.5, library: 0.5,
    bakery: 0.7, mill: 0.65, granary: 0.6, smithy: 0.65, market: 0.7,
  };
  let e = byPlace[placeKind] ?? 0.4;

  // Night hides a great deal. Morning light is unforgiving.
  if (phase === 'night') e *= 0.55;
  else if (phase === 'morning') e *= 1.1;

  // A few onlookers are witnesses. A crowd is cover.
  if (peoplePresent >= 6) e *= 0.7;
  else e *= 1 + Math.min(3, peoplePresent) * 0.12;

  // You cannot un-break a lock.
  if (forced) e = Math.max(e, 0.85);

  return clamp01(Math.round(e * 100) / 100);
}

// ---------------------------------------------------------------------------
// The record the world keeps
// ---------------------------------------------------------------------------

export type Crime = {
  id: string;
  culpritId: ID;
  victimId: ID | null;
  placeId: ID | null;
  good: string;
  qty: number;
  value: number;
  tick: number;
  evidence: number;
  solvedTick: number | null;
};

/**
 * The world's own account of what happened, written whether or not a soul
 * noticed. Everything downstream - suspicion, investigation, proof - is people
 * trying to reconstruct this row, and they may well get it wrong.
 */
export function recordTheft(
  db: DB,
  id: string,
  culpritId: ID,
  victimId: ID | null,
  placeId: ID | null,
  good: string,
  qty: number,
  tick: number,
  evidence: number,
): Crime {
  const value = Math.round(qty * (REFERENCE_PRICE[good] ?? 1) * 10) / 10;
  run(
    db,
    `INSERT INTO crimes (id, kind, culprit_id, victim_id, place_id, good, qty, value, tick, evidence)
     VALUES (?, 'theft', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, culpritId, victimId, placeId, good, qty, value, tick, evidence,
  );
  return { id, culpritId, victimId, placeId, good, qty, value, tick, evidence, solvedTick: null };
}

/**
 * A suspicion is one person's private belief that another took something. It is
 * NOT knowledge: it can be wrong, it can be held by somebody who saw nothing
 * but heard a rumour, and it is what a hiring or a loan actually gets decided
 * on.
 */
export function suspect(
  db: DB,
  holderId: ID,
  suspectId: ID,
  crimeId: string,
  weight: number,
  tick: number,
): void {
  run(
    db,
    `INSERT INTO suspicions (holder_id, suspect_id, crime_id, weight, since) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(holder_id, crime_id) DO UPDATE SET weight = MIN(1.0, weight + excluded.weight)`,
    holderId, suspectId, crimeId, clamp01(weight), tick,
  );
}

/** How strongly one particular person distrusts another over stolen goods. */
export function suspicionAgainst(db: DB, holderId: ID, suspectId: ID): number {
  const r = one<{ s: number | null }>(
    db,
    'SELECT SUM(weight) AS s FROM suspicions WHERE holder_id = ? AND suspect_id = ?',
    holderId, suspectId,
  );
  return clamp01(r?.s ?? 0);
}

/**
 * How much each kind of thing said about a man counts against him when there
 * is a wage or a loan in it. `unfaithful` is not on the list - a man's
 * marriage is not his employer's business - and neither is `owes`, because
 * being in debt is the reason to want the work rather than a reason to be
 * refused it.
 */
const DISREPUTE: Record<string, number | undefined> = {
  stole: 1,
  took_bribe: 0.9,
  skimmed: 0.8,
  lied_to: 0.55,
};

/**
 * WHAT ONE MAN HAS AGAINST ANOTHER, AND HOW MUCH OF IT HE ACTUALLY CREDITS.
 *
 * `suspicionAgainst` above has computed half of this since this file was
 * written, and its own comment says it "is what a hiring or a loan actually
 * gets decided on" - and nothing outside this file had ever called it. That
 * half is his own: he was standing there when the granary went light and he
 * has had his ideas ever since. It is not evidence and it may be wrong.
 *
 * The other half is what he has been TOLD. Only HIS OWN rows are read - the
 * `beliefs` table keyed by him, never `truth` (I-1) - and each one enters
 * multiplied by his own credence in it and by nothing else, so a thing
 * believed at 0.036 counts for 0.036 of what a thing seen counts for and no
 * confidence is ever rounded up (ADR-0016, invariant 3).
 *
 * Asked about ONE man rather than handed whatever is at the front of his mind:
 * a well-informed gossip whose ten strongest beliefs concern people in another
 * parish must not thereby forgive the one standing in front of him.
 *
 * The VALUE is read before any of it is treated as a charge. A `stole`
 * proposition can name the man who was ROBBED, at value 0 - the owner counting
 * his stores short and not knowing whose hand it was - and without this every
 * victim in the parish would be turned away from every door in it.
 */
export function disreputeOf(
  db: DB,
  holderId: ID,
  suspectId: ID,
): { weight: number; beliefIds: ID[] } {
  const beliefIds: ID[] = [];
  let weight = suspicionAgainst(db, holderId, suspectId);
  const held = all<{ id: string; kind: string; value: number; confidence: number }>(
    db,
    `SELECT p.id, p.kind, b.value, b.confidence
       FROM beliefs b JOIN propositions p ON p.id = b.proposition_id
      WHERE b.character_id = ? AND p.subject = ?
        AND p.kind IN ('stole','skimmed','took_bribe','lied_to') AND b.value > 0.5`,
    holderId,
    suspectId,
  );
  for (const k of held) {
    const severity = DISREPUTE[k.kind];
    if (severity === undefined) continue;
    weight += severity * clamp01(k.confidence);
    beliefIds.push(k.id);
  }
  return { weight: clamp01(weight), beliefIds };
}

/**
 * How many separate people hold something against them. This is the number that
 * actually ruins a life - not a reputation score, but the fact that the baker,
 * the miller and the bailiff each independently decided you are not to be
 * trusted, and each of them acts on it without consulting the others.
 */
export function notoriety(db: DB, suspectId: ID): number {
  const r = one<{ n: number }>(
    db, 'SELECT COUNT(DISTINCT holder_id) AS n FROM suspicions WHERE suspect_id = ?', suspectId,
  );
  return r?.n ?? 0;
}

/** Crimes actually proven against them, which is a far shorter list. */
export function convictions(db: DB, culpritId: ID): { count: number; value: number } {
  const r = one<{ n: number; v: number | null }>(
    db,
    'SELECT COUNT(*) AS n, SUM(value) AS v FROM crimes WHERE culprit_id = ? AND solved_tick IS NOT NULL',
    culpritId,
  );
  return { count: r?.n ?? 0, value: Math.round((r?.v ?? 0) * 10) / 10 };
}

/** Everything still open against them that somebody could yet prove. */
export function unsolvedBy(db: DB, culpritId: ID): Crime[] {
  return all<{
    id: string; culprit_id: string; victim_id: string | null; place_id: string | null;
    good: string; qty: number; value: number; tick: number; evidence: number; solved_tick: number | null;
  }>(
    db,
    'SELECT * FROM crimes WHERE culprit_id = ? AND solved_tick IS NULL ORDER BY tick DESC',
    culpritId,
  ).map((r) => ({
    id: r.id, culpritId: r.culprit_id, victimId: r.victim_id, placeId: r.place_id,
    good: r.good, qty: r.qty, value: r.value, tick: r.tick,
    evidence: r.evidence, solvedTick: r.solved_tick,
  }));
}

/** The open theft somebody is most likely to be made to answer for. */
export function strongestCaseAgainst(db: DB, culpritId: ID): Crime | null {
  const open = unsolvedBy(db, culpritId);
  if (open.length === 0) return null;
  return open.reduce((best, c) => (c.evidence > best.evidence ? c : best));
}

// ---------------------------------------------------------------------------
// What it costs when it is proven
// ---------------------------------------------------------------------------

export type Penalty = {
  fine: number;
  multiple: number;
  confiscate: number;
  sentence: 'shamed' | 'labour' | 'exile';
  standing: number;
};

/**
 * The penalty is graduated by record rather than by the size of the theft,
 * because that is what makes a first offence survivable and a career fatal.
 *
 *   first     twice what was taken, and everybody hears about it
 *   second    three times, and a share of whatever else you own
 *   third     five times, confiscation, and a spell of forced labour
 *   fourth    everything portable, and out of the parish
 *
 * A fine only reaches as far as a purse goes. What follows a person past their
 * last coin is the sentence and the memory, which is rather the point.
 */
export function penaltyFor(priors: number, value: number): Penalty {
  const v = Math.max(0.5, value);
  if (priors === 0) {
    return { fine: Math.round(v * 2 * 10) / 10, multiple: 2, confiscate: 0, sentence: 'shamed', standing: -0.25 };
  }
  if (priors === 1) {
    return { fine: Math.round(v * 3 * 10) / 10, multiple: 3, confiscate: 0.15, sentence: 'shamed', standing: -0.35 };
  }
  if (priors === 2) {
    return { fine: Math.round(v * 5 * 10) / 10, multiple: 5, confiscate: 0.3, sentence: 'labour', standing: -0.5 };
  }
  return { fine: Math.round(v * 5 * 10) / 10, multiple: 5, confiscate: 0.6, sentence: 'exile', standing: -0.7 };
}

/**
 * Whether a charge can be made to stick. Three things have to line up: the
 * scene must have given something away, the accuser must genuinely hold the
 * suspicion, and somebody must have looked. A bailiff looking counts for a
 * great deal, which is the practical reason to have one.
 */
export function proofStrength(db: DB, crime: Crime, accuserId: ID, accuserIsBailiff: boolean): number {
  const held = suspicionAgainst(db, accuserId, crime.culpritId);
  const others = notoriety(db, crime.culpritId);
  // A dozen quiet suspicions across a village amount to evidence on their own.
  const weightOfTalk = Math.min(0.3, others * 0.06);
  return clamp01(crime.evidence * 0.55 + held * 0.3 + weightOfTalk + (accuserIsBailiff ? 0.15 : 0));
}

/** Mark it solved, so it counts against them for the rest of their life. */
export function markSolved(db: DB, crimeId: string, tick: number): void {
  run(db, 'UPDATE crimes SET solved_tick = ? WHERE id = ? AND solved_tick IS NULL', tick, crimeId);
}
