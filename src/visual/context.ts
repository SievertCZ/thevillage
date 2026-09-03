// THE MOMENT, AS FACTS
//
// `showWhen` predicates are written against a flat bag of facts. This file is
// the only place that knows how to fill that bag from the world, so a predicate
// author has one vocabulary and the world has one place to extend it.
//
// Everything read here is read; nothing is written. The visual layer never
// changes what is true, it only asks.

import { one, type DB } from '../core/db.ts';
import type { Character, Place } from '../core/types.ts';
import { ADULT_AGE, bondBetween, rungState } from '../world/relationships.ts';
import type { ImageContext } from './dataset.ts';

// ---------------------------------------------------------------------------
// Bands
//
// A band is the unit in which "risen" is measured. It has to be coarse: a
// picture that changes when a purse gains two coin is a flicker, not a story.
// ---------------------------------------------------------------------------

export const STANDING_BANDS = ['outcast', 'plain', 'respected', 'eminent'] as const;
export const WEALTH_BANDS = ['destitute', 'poor', 'comfortable', 'rich'] as const;

export function standingBandIndex(standing: number): number {
  if (standing < 0.25) return 0;
  if (standing < 0.55) return 1;
  if (standing < 0.8) return 2;
  return 3;
}

export function wealthBandIndex(coin: number): number {
  if (coin < 10) return 0;
  if (coin < 40) return 1;
  if (coin < 120) return 2;
  return 3;
}

export function standingBand(standing: number): string {
  return STANDING_BANDS[standingBandIndex(standing)];
}

export function wealthBand(coin: number): string {
  return WEALTH_BANDS[wealthBandIndex(coin)];
}

// ---------------------------------------------------------------------------
// Facts about a subject
// ---------------------------------------------------------------------------

export function characterFacts(c: Character): Record<string, unknown> {
  return {
    id: c.id,
    name: c.name,
    age: c.age,
    adult: c.age >= ADULT_AGE,
    gender: c.gender,
    office: c.office ?? 'none',
    hasOffice: Boolean(c.office && c.office !== 'none'),
    alive: c.alive,
    standing: c.standing,
    standingBand: standingBand(c.standing),
    standingBandIndex: standingBandIndex(c.standing),
    coin: c.coin,
    wealthBand: wealthBand(c.coin),
    wealthBandIndex: wealthBandIndex(c.coin),
    condition: c.condition,
    placeId: c.placeId,
    mind: c.mind,
  };
}

export function placeFacts(p: Place): Record<string, unknown> {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    level: p.level,
    region: p.region,
    ownerId: p.ownerId,
    owned: Boolean(p.ownerId),
    toll: p.toll,
    workSlots: p.workSlots,
  };
}

// ---------------------------------------------------------------------------
// The context
// ---------------------------------------------------------------------------

export type ContextInput = {
  subject: { kind: 'place'; place: Place } | { kind: 'character'; character: Character } | { kind: 'item'; item: string };
  viewer?: Character | null;
  inside?: boolean;
  tick?: number;
  day?: number;
  phase?: string;
  season?: string;
  event?: { type?: string; id?: string } | null;
  flags?: string[];
};

/**
 * Build the bag of facts for one look at one subject.
 *
 * The two facts that matter most are the ones an image cannot be shown without:
 * `rung`, which is read out of the event log rather than out of a flag - the
 * ladder has no memory except what actually happened - and `viewerAdult`.
 */
export function buildContext(db: DB, input: ContextInput): ImageContext {
  const ctx: ImageContext = {
    viewerId: input.viewer ? input.viewer.id : null,
    viewerAdult: input.viewer ? input.viewer.age >= ADULT_AGE : false,
    inside: input.inside ?? false,
    tick: input.tick,
    day: input.day,
    phase: input.phase,
    season: input.season,
    event: input.event ?? null,
    flags: input.flags ?? [],
    bond: null,
    rung: 'none',
  };

  if (input.subject.kind === 'place') {
    ctx.place = placeFacts(input.subject.place);
  } else if (input.subject.kind === 'item') {
    ctx.item = { id: input.subject.item, good: input.subject.item };
  } else {
    const c = input.subject.character;
    ctx.character = characterFacts(c);
    if (input.viewer && input.viewer.id !== c.id) {
      const b = bondBetween(db, input.viewer.id, c.id);
      ctx.bond = b ? b.kind : null;
      ctx.rung = rungState(db, input.viewer.id, c.id).reached;
    }
  }
  return ctx;
}
