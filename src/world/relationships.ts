// RELATIONSHIPS
//
// Three different things live here, and keeping them apart is the whole point:
//
//   BOND    - a social fact owned by the world. Who is married to whom, who is
//             whose child. Symmetric, one value for every observer.
//   FEELING - owned by the agent. What *I* think of you. Asymmetric, private,
//             and nobody can read it but me.
//   RUNG    - what the two of us have actually DONE, which is neither of the
//             above. It is not stored anywhere: it is read back out of the
//             event log, because the only honest record of what happened is
//             the record of what happened. See THE LADDER, further down.
//
// Two spouses share one bond and may hold opposite feelings about it.
//
// Feelings never move by fiat. They move because something HAPPENED: a gift, a
// refusal, a kindness at the right moment, a lie found out. Every change
// records the event that caused it, so "why doesn't she trust him" is a
// lookup, not a guess.
//
// And nothing in this file ever depicts an intimate act. It computes what
// follows from one - a bond, a regret, a secret, a child, somebody else's
// jealousy, a rumour and then a reputation - which is the part of it the world
// is actually for. Constitution 0.1, section VII.

import type { DB } from '../core/db.ts';
import { all, j, one, pj, run } from '../core/db.ts';
import type {
  Bond,
  BondKind,
  Character,
  Good,
  ID,
  Need,
  Register,
  RelDim,
  Relationship,
} from '../core/types.ts';
import { REL_DIMS } from '../core/types.ts';
import { clamp, clamp01, type Rng } from '../core/util.ts';
import { NEUTRAL, type Sensitivities } from '../core/nature.ts';
import { GESTATION_PHASES } from './birth.ts';

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const ZERO_DIMS: Record<RelDim, number> = {
  trust: 0,
  affection: 0,
  respect: 0,
  fear: 0,
  obligation: 0,
  rivalry: 0,
  desire: 0,
  familiarity: 0,
};

export function getRelationship(db: DB, fromId: ID, toId: ID): Relationship {
  const r = one<{
    from_id: string;
    to_id: string;
    dims: string;
    last_cause: string;
    digest: string;
    interactions: number;
    last_interaction_tick: number;
    updated_tick: number;
  }>(db, 'SELECT * FROM relationships WHERE from_id = ? AND to_id = ?', fromId, toId);
  if (!r) {
    return {
      fromId,
      toId,
      dims: { ...ZERO_DIMS },
      lastCause: {},
      digest: '',
      interactions: 0,
      lastInteractionTick: -1,
      updatedTick: -1,
    };
  }
  return {
    fromId: r.from_id,
    toId: r.to_id,
    dims: { ...ZERO_DIMS, ...pj<Record<RelDim, number>>(r.dims, ZERO_DIMS) },
    lastCause: pj<Partial<Record<RelDim, ID>>>(r.last_cause, {}),
    digest: r.digest,
    interactions: r.interactions,
    lastInteractionTick: r.last_interaction_tick,
    updatedTick: r.updated_tick,
  };
}

export function saveRelationship(db: DB, rel: Relationship): void {
  run(
    db,
    `INSERT INTO relationships
       (from_id, to_id, dims, last_cause, digest, interactions, last_interaction_tick, updated_tick)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(from_id, to_id) DO UPDATE SET
       dims = excluded.dims,
       last_cause = excluded.last_cause,
       digest = excluded.digest,
       interactions = excluded.interactions,
       last_interaction_tick = excluded.last_interaction_tick,
       updated_tick = excluded.updated_tick`,
    rel.fromId,
    rel.toId,
    j(rel.dims),
    j(rel.lastCause),
    rel.digest,
    rel.interactions,
    rel.lastInteractionTick,
    rel.updatedTick,
  );
}

export function relationshipsOf(db: DB, fromId: ID): Relationship[] {
  return all<{ to_id: string }>(db, 'SELECT to_id FROM relationships WHERE from_id = ?', fromId).map(
    (r) => getRelationship(db, fromId, r.to_id),
  );
}

// ---------------------------------------------------------------------------
// Bonds - world truth
// ---------------------------------------------------------------------------

/** Bond kinds where (a,b) and (b,a) mean the same thing. */
const SYMMETRIC: ReadonlySet<BondKind> = new Set<BondKind>([
  'sibling',
  'spouse',
  'betrothed',
  'lover',
  'companion',
  'rival',
  'enemy',
]);

export function getBonds(db: DB, characterId: ID): Bond[] {
  return all<{
    id: string;
    kind: string;
    a_id: string;
    b_id: string;
    strength: number;
    since: number;
    until: number | null;
    public_knowledge: number;
  }>(
    db,
    'SELECT * FROM bonds WHERE (a_id = ? OR b_id = ?) AND until IS NULL ORDER BY since',
    characterId,
    characterId,
  ).map((r) => ({
    id: r.id,
    kind: r.kind as BondKind,
    aId: r.a_id,
    bId: r.b_id,
    strength: r.strength,
    since: r.since,
    until: r.until,
    publicKnowledge: r.public_knowledge === 1,
  }));
}

export function bondBetween(db: DB, aId: ID, bId: ID): Bond | null {
  const r = one<{
    id: string;
    kind: string;
    a_id: string;
    b_id: string;
    strength: number;
    since: number;
    until: number | null;
    public_knowledge: number;
  }>(
    db,
    `SELECT * FROM bonds
      WHERE until IS NULL AND ((a_id = ? AND b_id = ?) OR (a_id = ? AND b_id = ?))
      ORDER BY strength DESC LIMIT 1`,
    aId,
    bId,
    bId,
    aId,
  );
  if (!r) return null;
  return {
    id: r.id,
    kind: r.kind as BondKind,
    aId: r.a_id,
    bId: r.b_id,
    strength: r.strength,
    since: r.since,
    until: r.until,
    publicKnowledge: r.public_knowledge === 1,
  };
}

export function createBond(
  db: DB,
  id: ID,
  kind: BondKind,
  aId: ID,
  bId: ID,
  tick: number,
  opts: { strength?: number; publicKnowledge?: boolean } = {},
): Bond {
  const bond: Bond = {
    id,
    kind,
    aId,
    bId,
    strength: opts.strength ?? 0.5,
    since: tick,
    until: null,
    publicKnowledge: opts.publicKnowledge ?? true,
  };
  run(
    db,
    `INSERT INTO bonds (id, kind, a_id, b_id, strength, since, until, public_knowledge)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    bond.id,
    bond.kind,
    bond.aId,
    bond.bId,
    bond.strength,
    bond.since,
    bond.publicKnowledge ? 1 : 0,
  );
  return bond;
}

export function endBond(db: DB, bondId: ID, tick: number): void {
  run(db, 'UPDATE bonds SET until = ? WHERE id = ?', tick, bondId);
}

/** Does `kind` treat (a,b) as identical to (b,a)? */
export function isSymmetricBond(kind: BondKind): boolean {
  return SYMMETRIC.has(kind);
}

// ---------------------------------------------------------------------------
// Gifts: meaning is not price
// ---------------------------------------------------------------------------

/**
 * What a thing MEANS when given. This is deliberately not proportional to
 * market value. Flowers are nearly worthless and say a great deal; coin is
 * valuable and says almost nothing except "we are square now".
 *
 *  affection - warmth toward the giver
 *  desire    - romantic reading of the gesture
 *  respect   - "they think well of me"
 *  obligation- "I owe them"
 *  utility   - does it actually solve a need (scaled by the need at the time)
 */
export const GIFT_MEANING: Record<
  string,
  { affection: number; desire: number; respect: number; obligation: number; utility: Need | null }
> = {
  flowers: { affection: 0.16, desire: 0.14, respect: 0.02, obligation: 0.01, utility: null },
  book: { affection: 0.1, desire: 0.04, respect: 0.14, obligation: 0.03, utility: null },
  bread: { affection: 0.09, desire: 0.0, respect: 0.02, obligation: 0.08, utility: 'hunger' },
  grain: { affection: 0.06, desire: 0.0, respect: 0.01, obligation: 0.07, utility: 'hunger' },
  flour: { affection: 0.06, desire: 0.0, respect: 0.02, obligation: 0.07, utility: 'hunger' },
  ale: { affection: 0.1, desire: 0.03, respect: 0.01, obligation: 0.03, utility: 'belonging' },
  tools: { affection: 0.04, desire: 0.0, respect: 0.09, obligation: 0.1, utility: null },
  iron: { affection: 0.02, desire: 0.0, respect: 0.05, obligation: 0.09, utility: null },
  wood: { affection: 0.03, desire: 0.0, respect: 0.01, obligation: 0.06, utility: null },
  ore: { affection: 0.02, desire: 0.0, respect: 0.01, obligation: 0.05, utility: null },
  coin: { affection: 0.03, desire: 0.0, respect: 0.02, obligation: 0.18, utility: 'coin' },
};

// ---------------------------------------------------------------------------
// Stimuli - the only way feelings ever change
// ---------------------------------------------------------------------------

export type Stimulus =
  | { kind: 'greet'; register: Register }
  | { kind: 'converse'; register: Register }
  | { kind: 'gift'; good: Good | 'coin'; qty: number; selfMade: boolean; costShare: number }
  | { kind: 'comfort' }
  | { kind: 'teach' }
  | { kind: 'publicSupport' }
  | { kind: 'refuse' }
  | { kind: 'threaten' }
  | { kind: 'lieDiscovered' }
  | { kind: 'promiseKept' }
  | { kind: 'promiseBroken' }
  | { kind: 'seized'; severity: number }
  | { kind: 'debtForgiven'; amount: number }
  | { kind: 'falseAccusation' }
  | { kind: 'trueAccusation' }
  | { kind: 'court' }
  | { kind: 'courtAccepted' }
  | { kind: 'courtRefused' }
  | { kind: 'sharedWork' }
  | { kind: 'sawWrongdoing' }
  // --- the intimacy ladder, and what a third person makes of it -----------
  | { kind: 'rung'; rung: Rung; attraction: number }
  | { kind: 'rungRefused'; rung: Rung; pressed: number }
  | { kind: 'refusedThem'; rung: Rung; pressed: number }
  /** Seeing two people you had no claim on. Mostly this is only news. */
  | { kind: 'sawIntimacy'; claim: number }
  /** Finding out that somebody you were bonded to did that with somebody else. */
  | { kind: 'betrayed'; weight: number }
  /** And what you come to feel about the person they did it with. */
  | { kind: 'supplanted'; weight: number };

const REGISTER_WEIGHT: Record<Register, { affection: number; respect: number; fear: number }> = {
  rude: { affection: -0.07, respect: -0.03, fear: 0.03 },
  plain: { affection: 0.005, respect: 0.0, fear: 0 },
  polite: { affection: 0.03, respect: 0.03, fear: -0.01 },
  warm: { affection: 0.055, respect: 0.015, fear: -0.02 },
  intimate: { affection: 0.07, respect: 0.0, fear: -0.03 },
};

/**
 * `resentment` is not a stored dimension - `rivalry` is - but three call sites
 * write it, and every one of them was being silently discarded because
 * `applyFeeling` iterates `REL_DIMS`. It is accepted here and folded into
 * rivalry (and a little affection) rather than thrown away, because a feeling
 * that vanishes is worse than one under the wrong name.
 */
export type FeelingDelta = Partial<Record<RelDim, number>> & { resentment?: number };

/** Fold the aliases into real dimensions. Pure; the caller keeps their object. */
export function normalizeDelta(delta: FeelingDelta): Partial<Record<RelDim, number>> {
  const out: Partial<Record<RelDim, number>> = {};
  for (const dim of REL_DIMS) {
    const v = delta[dim];
    if (v !== undefined) out[dim] = v;
  }
  const r = delta.resentment;
  if (r !== undefined && r !== 0) {
    out.rivalry = (out.rivalry ?? 0) + r;
    out.affection = (out.affection ?? 0) - r * 0.5;
  }
  return out;
}

/**
 * Turn something that happened into a change of feeling, from the point of
 * view of the RECEIVER. Deterministic - the same stimulus in the same state
 * always yields the same delta, which is what makes the world replayable.
 */
export function feelingDelta(
  stimulus: Stimulus,
  receiver: Character,
  rel: Relationship,
): FeelingDelta {
  const fam = rel.dims.familiarity;
  // A gesture from someone you barely know lands differently than from a friend.
  const famScale = 0.55 + 0.45 * fam;

  switch (stimulus.kind) {
    case 'greet':
    case 'converse': {
      const w = REGISTER_WEIGHT[stimulus.register];
      // Diminishing returns: the tenth pleasant chat moves less than the first.
      //
      // But it must diminish toward a FLOOR, not toward nothing. This was
      // `1 / (1 + interactions * 0.12)`, which asymptotes to zero, and against
      // a daily decay of 0.016 that put the equilibrium affection between two
      // villagers who talk every day at about 0.05 - on a scale where 0.45 is
      // "someone dear to you". Measured over ninety days: not one pair in the
      // village ever passed 0.06, so no courtship could climb past a flirt, and
      // it looked like a threshold problem when it was an arithmetic one.
      //
      // A fifth of the original rate, held forever, is the honest reading:
      // being known does not stop an ordinary kindness from landing, it only
      // stops it from being remarkable.
      const novelty = 0.2 + 0.8 / (1 + rel.interactions * 0.12);
      return {
        affection: w.affection * novelty,
        respect: w.respect * novelty,
        fear: w.fear,
        familiarity: 0.06 * novelty,
      };
    }

    case 'gift': {
      const m = GIFT_MEANING[stimulus.good] ?? {
        affection: 0.03,
        desire: 0,
        respect: 0.01,
        obligation: 0.05,
        utility: null,
      };
      // Three multipliers, and they are the interesting part of the system.
      //  effort  - picking flowers yourself says more than buying them
      //  cost    - a gift that hurt the giver counts more
      //  need    - bread to the starving is worth more than bread to the full
      const effort = stimulus.selfMade ? 1.5 : 1;
      const cost = 1 + clamp(stimulus.costShare, 0, 1) * 1.2;
      const need = m.utility ? 1 + clamp01(receiver.needs[m.utility] ?? 0) * 2.2 : 1;
      const scale = Math.min(3.2, effort * cost * need) * Math.min(2.5, Math.sqrt(stimulus.qty));
      return {
        affection: m.affection * scale * famScale,
        desire: m.desire * scale * famScale,
        respect: m.respect * scale,
        obligation: m.obligation * scale,
        trust: 0.02 * scale,
        familiarity: 0.04,
      };
    }

    case 'comfort': {
      // Standing by someone in distress is the single strongest trust builder.
      const distress = Math.max(
        receiver.needs.belonging ?? 0,
        receiver.needs.safety ?? 0,
        receiver.needs.hunger ?? 0,
      );
      const scale = 1 + clamp01(distress) * 2;
      return {
        trust: 0.09 * scale,
        affection: 0.08 * scale,
        familiarity: 0.05,
      };
    }

    case 'teach':
      return { respect: 0.12, trust: 0.05, affection: 0.04, obligation: 0.06, familiarity: 0.07 };

    case 'publicSupport':
      return { trust: 0.06, respect: 0.05, obligation: 0.09, affection: 0.04 };

    case 'refuse':
      return { affection: -0.05 * famScale, trust: -0.02, familiarity: 0.02 };

    case 'threaten':
      return { fear: 0.22, affection: -0.16, trust: -0.12, respect: -0.04, familiarity: 0.03 };

    case 'lieDiscovered':
      // Being lied to is close to unrecoverable; that is what makes truth worth something.
      return { trust: -0.42, affection: -0.14, respect: -0.1, rivalry: 0.08 };

    case 'promiseKept':
      return { trust: 0.14, respect: 0.06, affection: 0.04 };

    case 'promiseBroken':
      return { trust: -0.3, affection: -0.1, respect: -0.08 };

    case 'seized':
      return {
        trust: -0.2 * stimulus.severity,
        affection: -0.25 * stimulus.severity,
        fear: 0.18 * stimulus.severity,
        rivalry: 0.2 * stimulus.severity,
      };

    case 'debtForgiven':
      return { trust: 0.16, affection: 0.2, respect: 0.08, obligation: 0.24 };

    case 'falseAccusation':
      return { trust: -0.22, affection: -0.2, rivalry: 0.26, respect: -0.05 };

    case 'trueAccusation':
      return { fear: 0.14, rivalry: 0.16, affection: -0.12 };

    case 'court':
      // Being courted moves desire only if there is ground for it already.
      return {
        desire: 0.05 + rel.dims.affection * 0.12,
        affection: rel.dims.affection > 0 ? 0.04 : -0.03,
        familiarity: 0.04,
      };

    case 'courtAccepted':
      return { desire: 0.2, affection: 0.15, trust: 0.08 };

    case 'courtRefused':
      return { desire: -0.15, affection: -0.05, rivalry: 0.03 };

    case 'sharedWork':
      return { familiarity: 0.05, trust: 0.02, respect: 0.02 };

    case 'sawWrongdoing':
      return { trust: -0.25, respect: -0.12, fear: 0.06 };

    // A rung of the ladder, from the point of view of one of the two people on
    // it. The size of the move is not a property of the rung: it is a property
    // of how much this person was actually drawn to the other, which is itself
    // derived from everything that happened up to now.
    case 'rung': {
      const a = clamp01(stimulus.attraction);
      const e = RUNG_EFFECT[stimulus.rung];
      if (!e) return {};
      return {
        desire: e.desire * (0.5 + a),
        affection: e.affection * (0.6 + a * 0.8),
        trust: e.trust,
        familiarity: e.familiarity,
      };
    }

    // Being turned down. It costs, and it costs more the second time, which is
    // the whole reason a rung cannot be brute-forced by asking often enough.
    case 'rungRefused': {
      const press = 1 + clamp(stimulus.pressed, 0, 3) * 0.6;
      return {
        desire: -0.14 * press,
        affection: -0.05 * press,
        respect: -0.02 * press,
        familiarity: 0.02,
      };
    }

    // And what it costs the person who did the refusing. Saying no to someone
    // once is nothing; saying no to someone who will not stop asking is how a
    // suitor becomes a nuisance.
    case 'refusedThem': {
      const press = clamp(stimulus.pressed, 0, 3);
      return {
        affection: -0.03 - press * 0.07,
        rivalry: press * 0.08,
        fear: press * 0.04,
        familiarity: 0.02,
      };
    }

    case 'sawIntimacy': {
      // With no claim of your own this is gossip and nothing more.
      const claim = clamp01(stimulus.claim);
      if (claim < 0.15) return { familiarity: 0.02 };
      return { familiarity: 0.02, respect: -0.04 * claim };
    }

    case 'betrayed': {
      const w = clamp01(stimulus.weight);
      return {
        trust: -0.38 * w,
        affection: -0.3 * w,
        respect: -0.12 * w,
        rivalry: 0.14 * w,
        desire: -0.18 * w,
      };
    }

    case 'supplanted': {
      const w = clamp01(stimulus.weight);
      return { rivalry: 0.34 * w, affection: -0.22 * w, respect: -0.06 * w };
    }

    default:
      return {};
  }
}

/** Dimensions kept in 0..1 rather than -1..1. */
const UNIPOLAR: ReadonlySet<RelDim> = new Set<RelDim>(['familiarity', 'desire', 'fear']);

/**
 * Apply a delta and record which event caused each change. Bonds add inertia:
 * it takes more to shift how you feel about your spouse than about a stranger.
 */
export function applyFeeling(
  db: DB,
  fromId: ID,
  toId: ID,
  delta: FeelingDelta,
  causeEventId: ID | null,
  tick: number,
  bondStrength = 0,
  /**
   * Whether the two of them were in a room together. Nearly always they were,
   * which is why this defaults to true. Hearing ABOUT somebody is the
   * exception: it moves how you feel about a man you may never have met, and
   * counting it as an encounter would tell the rest of the world you had met
   * him - the first-meeting memory would never be written, your first real
   * conversation with him would arrive stale, and the screen would report
   * three meetings that never happened.
   */
  met = true,
): Relationship {
  const rel = getRelationship(db, fromId, toId);
  const inertia = 1 - clamp(bondStrength, 0, 0.6) * 0.5;
  const norm = normalizeDelta(delta);
  for (const dim of REL_DIMS) {
    const d = norm[dim];
    if (d === undefined || d === 0) continue;
    const lo = UNIPOLAR.has(dim) ? 0 : -1;
    const before = rel.dims[dim];
    // Approaching an extreme gets progressively harder.
    const headroom = d > 0 ? 1 - Math.abs(before) * 0.6 : 1 - Math.abs(before) * 0.3;
    rel.dims[dim] = clamp(before + d * inertia * Math.max(0.25, headroom), lo, 1);
    if (causeEventId && Math.abs(d) >= 0.05) rel.lastCause[dim] = causeEventId;
  }
  if (met) {
    rel.interactions += 1;
    rel.lastInteractionTick = tick;
  }
  rel.updatedTick = tick;
  rel.digest = buildDigest(rel);
  saveRelationship(db, rel);
  return rel;
}

/**
 * How fast each feeling forgets itself when nothing happens.
 *
 * These are not one number because they are not one kind of thing. Wanting
 * somebody is the most volatile feeling in the set - an infatuation that is
 * not fed dies in a fortnight. Liking somebody outlasts it. Trust, once given,
 * is slow to leak away. And familiarity barely moves at all: you forget how
 * you felt about a person long before you forget who they are.
 */
const DECAY_RATE: Record<RelDim, number> = {
  desire: 0.032,
  fear: 0.022,
  rivalry: 0.016,
  affection: 0.016,
  respect: 0.012,
  trust: 0.011,
  obligation: 0.008,
  familiarity: 0.004,
};

/** How much a bond resists change, 0..1. */
const BOND_WEIGHT: Record<BondKind, number> = {
  spouse: 1,
  parent: 0.95,
  betrothed: 0.85,
  sibling: 0.8,
  lover: 0.65,
  companion: 0.5,
  mentor: 0.4,
  patron: 0.35,
  rival: 0.4,
  enemy: 0.45,
};

/** A bond has to be lived in before it holds. Roughly a month of world days. */
export const BOND_MATURITY_PHASES = 120;

/**
 * INERTIA. A tie that has lasted resists being moved, and that is the whole
 * difference between a marriage and an infatuation. Three things go into it:
 * what kind of tie it is, how strong it was made, and - the part that was
 * missing - HOW LONG IT HAS LASTED. A bond struck three days ago has the
 * feelings of three days ago behind it. One that has held for a season has a
 * season behind it.
 */
export function bondResilience(bond: Bond | null, tick: number): number {
  if (!bond || bond.until !== null) return 0;
  const kind = BOND_WEIGHT[bond.kind] ?? 0.4;
  const age = Math.max(0, tick - bond.since);
  const maturity = 0.35 + 0.65 * clamp01(age / BOND_MATURITY_PHASES);
  return clamp01(kind * clamp01(bond.strength) * maturity);
}

/**
 * What a bond is worth as inertia inside `applyFeeling`, for a person of a
 * given disposition. Somebody who commits hard is harder to shift once
 * committed - and equally, harder to talk out of a bad one.
 */
export function inertiaFor(bond: Bond | null, sens: Sensitivities, tick: number): number {
  const commit = 0.3 + (sens.commitmentStrength ?? 0.5) * 0.5;
  return Math.min(0.6, bondResilience(bond, tick) * commit * 2);
}

/** Every live bond in the world, indexed both ways. One query, not N. */
function bondIndex(db: DB): Map<string, Bond> {
  const rows = all<{
    id: string;
    kind: string;
    a_id: string;
    b_id: string;
    strength: number;
    since: number;
    public_knowledge: number;
  }>(db, 'SELECT * FROM bonds WHERE until IS NULL ORDER BY strength');
  const out = new Map<string, Bond>();
  for (const r of rows) {
    const b: Bond = {
      id: r.id,
      kind: r.kind as BondKind,
      aId: r.a_id,
      bId: r.b_id,
      strength: r.strength,
      since: r.since,
      until: null,
      publicKnowledge: r.public_knowledge === 1,
    };
    // Ordered ascending by strength, so the strongest tie wins the key.
    out.set(`${b.aId}|${b.bId}`, b);
    out.set(`${b.bId}|${b.aId}`, b);
  }
  return out;
}

/**
 * How much a rung already climbed holds a feeling up on its own. Deliberately
 * weaker than a bond: a courtship is not a marriage, and it can still die of
 * neglect - only more slowly than an acquaintance does.
 */
export function rungAnchor(reached: Rung): number {
  return [0, 0.3, 0.45, 0.6, 0.7][rungOrder(reached)] ?? 0;
}

/**
 * The highest rung every pair in the world has reached, in one query rather
 * than one per relationship row. `decayFeelings` walks hundreds of rows a pass
 * and cannot afford to scan the event log for each of them.
 */
function rungIndex(db: DB): Map<string, Rung> {
  const rows = all<{ actor_id: string | null; target_id: string | null; type: string }>(
    db,
    `SELECT actor_id, target_id, type FROM events
      WHERE type IN ('Flirted', 'Courted', 'Kissed', 'Intimacy', 'LayWith')
        AND actor_id IS NOT NULL AND target_id IS NOT NULL`,
  );
  const out = new Map<string, Rung>();
  for (const r of rows) {
    const rung = EVENT_TYPE_RUNG[r.type];
    if (!rung || !r.actor_id || !r.target_id) continue;
    for (const key of [`${r.actor_id}|${r.target_id}`, `${r.target_id}|${r.actor_id}`]) {
      const prev = out.get(key) ?? 'none';
      if (rungOrder(rung) > rungOrder(prev)) out.set(key, rung);
    }
  }
  return out;
}

/**
 * Feelings drift toward neutral when nothing happens - but not all of them at
 * the same speed, and not at the same speed for everybody.
 *
 * A three-day infatuation with nothing holding it up is mostly gone in a
 * fortnight of silence. A marriage of a season is still a marriage after the
 * same fortnight, because the bond itself carries the feeling when nothing is
 * happening to feed it. That asymmetry is the difference between love that
 * lasts and love that was only ever a mood.
 */
export function decayFeelings(db: DB, tick: number, everyPhases = 4): void {
  if (tick % everyPhases !== 0) return;
  const rows = all<{ from_id: string; to_id: string }>(
    db,
    'SELECT from_id, to_id FROM relationships WHERE last_interaction_tick < ?',
    tick - 8,
  );
  if (rows.length === 0) return;
  const bonds = bondIndex(db);
  const rungs = rungIndex(db);
  for (const r of rows) {
    const rel = getRelationship(db, r.from_id, r.to_id);
    // A bond holds a feeling up. So does a rung, even where no bond has been
    // written yet: two people in the middle of a courtship do not forget each
    // other at the rate of two people who have never spoken. Without this a
    // flirtation earned on Tuesday is gone before they next meet, and a
    // 150-day village produced twenty flirtations and not one kiss.
    const hold = Math.max(
      bondResilience(bonds.get(`${r.from_id}|${r.to_id}`) ?? null, tick),
      rungAnchor(rungs.get(`${r.from_id}|${r.to_id}`) ?? 'none'),
    );
    // A mature, strong bond decays at a seventh of the bare rate.
    const slow = 1 - 0.85 * hold;
    for (const dim of REL_DIMS) {
      rel.dims[dim] = rel.dims[dim] * (1 - DECAY_RATE[dim] * slow);
    }
    rel.updatedTick = tick;
    saveRelationship(db, rel);
  }
}

// ---------------------------------------------------------------------------
// Subjective impression - what an agent may be told about someone
// ---------------------------------------------------------------------------

/**
 * Perception never exposes numbers about other people. This maps a private
 * feeling vector to one honest phrase.
 */
export function impressionKey(rel: Relationship, bond: BondKind | null, rung: Rung = 'none'): string {
  if (bond === 'spouse' || bond === 'lover' || bond === 'betrothed') return 'imp.beloved';
  const d = rel.dims;
  if (d.familiarity < 0.08) return 'imp.stranger';
  if (d.familiarity < 0.22) return 'imp.knownBySight';
  // Where the two of you have got to is a fact about you both, and it colours
  // how you see them before any of the general phrases below get a turn.
  if (rung === 'intimacy') return 'imp.intimate';
  if (rung === 'kiss') return 'imp.kissed';
  if (rung === 'court' && d.affection > 0.15) return 'imp.courting';
  if (rung === 'flirt' && d.desire > 0.15) return 'imp.flirtation';
  if (d.desire > 0.45 && d.affection > 0.3) return 'imp.beloved';
  if (d.affection > 0.45) return 'imp.dear';
  if (d.rivalry > 0.4) return 'imp.rival';
  if (d.trust < -0.3) return 'imp.distrusted';
  if (d.affection < -0.3) return 'imp.resented';
  if (d.fear > 0.4) return 'imp.feared';
  if (d.trust > 0.35) return 'imp.trusted';
  return 'imp.acquaintance';
}

function buildDigest(rel: Relationship): string {
  const d = rel.dims;
  const parts: string[] = [];
  const note = (label: string, v: number, hi: string, lo: string) => {
    if (v > 0.35) parts.push(hi);
    else if (v < -0.3) parts.push(lo);
  };
  note('trust', d.trust, 'trusts them', 'does not trust them');
  note('affection', d.affection, 'is fond of them', 'dislikes them');
  note('respect', d.respect, 'respects them', 'thinks little of them');
  if (d.fear > 0.4) parts.push('is afraid of them');
  if (d.desire > 0.4) parts.push('is drawn to them');
  if (d.obligation > 0.4) parts.push('feels indebted to them');
  if (d.rivalry > 0.4) parts.push('sees them as a rival');
  if (parts.length === 0) parts.push(d.familiarity > 0.3 ? 'knows them' : 'barely knows them');
  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// Intimacy progression
// ---------------------------------------------------------------------------

export type BondProgression = {
  next: BondKind;
  /** Both sides must clear these thresholds for the bond to form. */
  requires: { dim: RelDim; min: number }[];
  /** Minimum phases the previous stage must have lasted. */
  minPhases: number;
};

/**
 * Intimacy is a ladder, and every rung is gated by feelings that can only be
 * earned through events. Nobody marries a stranger because a die came up six.
 */
export const INTIMACY_LADDER: Record<string, BondProgression> = {
  none: {
    next: 'companion',
    requires: [
      { dim: 'familiarity', min: 0.4 },
      { dim: 'affection', min: 0.3 },
      { dim: 'trust', min: 0.15 },
    ],
    minPhases: 0,
  },
  companion: {
    next: 'lover',
    requires: [
      { dim: 'familiarity', min: 0.55 },
      { dim: 'desire', min: 0.4 },
      { dim: 'affection', min: 0.45 },
      { dim: 'trust', min: 0.25 },
    ],
    minPhases: 12,
  },
  lover: {
    next: 'betrothed',
    requires: [
      { dim: 'familiarity', min: 0.7 },
      { dim: 'desire', min: 0.55 },
      { dim: 'affection', min: 0.6 },
      { dim: 'trust', min: 0.45 },
    ],
    minPhases: 20,
  },
  betrothed: {
    next: 'spouse',
    requires: [
      { dim: 'affection', min: 0.55 },
      { dim: 'trust', min: 0.5 },
    ],
    minPhases: 16,
  },
};

/**
 * PREFERENCE, and nothing else. Whether these two people could ever read each
 * other that way. It is a gate, not a matchmaker and not a score: everything
 * that decides whether anything actually happens lives in `attraction`.
 */
export function romanticallyCompatible(a: Character, b: Character): boolean {
  return a.attractedTo.includes(b.gender) && b.attractedTo.includes(a.gender);
}

/**
 * How far up the acted ladder a pair must already have climbed before a bond
 * of this kind is allowed to form. A bond is the world's record of what two
 * people are to each other; it must never run ahead of what they have done.
 *
 * `companion` asks for nothing, because friendship is not on that ladder.
 */
export const BOND_REQUIRES_RUNG: Record<string, Rung> = {
  companion: 'none',
  lover: 'court',
  betrothed: 'court',
  spouse: 'kiss',
};

/**
 * Check whether two characters have earned the next rung. Requires BOTH sides
 * to clear the thresholds - one-sided infatuation never advances a bond, it
 * just sits there, which is the correct and more interesting outcome.
 */
export function checkProgression(
  db: DB,
  a: Character,
  b: Character,
  tick: number,
): { advance: BondKind; from: BondKind | null; causes: ID[] } | null {
  const bond = bondBetween(db, a.id, b.id);
  const stage = bond && ['companion', 'lover', 'betrothed'].includes(bond.kind) ? bond.kind : 'none';
  const rule = INTIMACY_LADDER[stage];
  if (!rule) return null;
  if (bond && tick - bond.since < rule.minPhases) return null;
  // Kin never advance to romance.
  if (bond && ['parent', 'sibling'].includes(bond.kind)) return null;
  // Preference, and two adults. Cheap, absolute, and so they go first.
  if (rule.next !== 'companion') {
    if (!romanticallyCompatible(a, b)) return null;
    if (!isAdult(a) || !isAdult(b)) return null;
  }

  const ra = getRelationship(db, a.id, b.id);
  const rb = getRelationship(db, b.id, a.id);
  for (const req of rule.requires) {
    if (ra.dims[req.dim] < req.min) return null;
    if (rb.dims[req.dim] < req.min) return null;
  }

  // A romantic bond is the world writing down what these two are to each other,
  // and it may not run ahead of what they have actually done, nor ahead of what
  // either of them is actually drawn to.
  //
  // These two checks are LAST on purpose: `rungState` scans the event log for
  // the pair, and this function is called from `react()` after every social act
  // in the world. Putting it behind the feeling thresholds means it runs for
  // the handful of pairs who are nearly there, not for every greeting.
  if (rule.next !== 'companion') {
    const need = BOND_REQUIRES_RUNG[rule.next] ?? 'none';
    if (rungOrder(rungState(db, a.id, b.id).reached) < rungOrder(need)) return null;
    if (attraction(db, a, b).value < 0.3) return null;
    if (attraction(db, b, a).value < 0.3) return null;
  }
  // The events that built the qualifying feelings become the causal parents,
  // so "why did they marry" walks back to the flowers.
  const causes = new Set<ID>();
  for (const req of rule.requires) {
    const ca = ra.lastCause[req.dim];
    const cb = rb.lastCause[req.dim];
    if (ca) causes.add(ca);
    if (cb) causes.add(cb);
  }
  return { advance: rule.next, from: bond ? bond.kind : null, causes: [...causes].slice(0, 5) };
}

/**
 * BLOOD, not household.
 *
 * A spouse was on this list, and `nextRung` blocks kin - so a married couple
 * was refused every rung of the ladder with "They are kin." No wife could be
 * kissed, no wife could conceive, and the only people anybody could reach were
 * people they were not married to. The world was driving husbands to infidelity
 * by arithmetic.
 *
 * Marriage is the one bond that must NOT bar intimacy. It is the bond that
 * assumes it.
 */
export function kinOf(db: DB, characterId: ID): ID[] {
  return getBonds(db, characterId)
    .filter((b) => b.kind === 'parent' || b.kind === 'sibling')
    .map((b) => (b.aId === characterId ? b.bId : b.aId));
}

/**
 * Who a person's estate may pass to, which is a wider circle than blood: a
 * spouse inherits first of all. Kept separate BECAUSE they are different
 * questions, and answering them with one list is what caused the above.
 */
export function heirsOf(db: DB, characterId: ID): ID[] {
  return getBonds(db, characterId)
    .filter((b) => b.kind === 'parent' || b.kind === 'sibling' || b.kind === 'spouse')
    .map((b) => (b.aId === characterId ? b.bId : b.aId));
}

// ===========================================================================
// THE LADDER
//
//   flirt -> court -> kiss -> intimacy
//
// Four rules, and none of them is negotiable:
//
//   TWO ADULTS.        A rung is refused between anybody else, always, and no
//                      feeling, bond, coin or office can reach past it.
//   BOTH WILLING.      Checked at the moment, from feelings that were earned
//                      through things that actually happened.
//   NO RUNG SKIPPED.   You cannot arrive at the fourth without the third.
//   NEVER FOR A MIND   The world offers a human or an external mind exactly the
//   THAT BROUGHT ITS   same room as everybody else. Whether they walk into it
//   OWN.               is their decision, and the world waits rather than
//                      answering on their behalf. See `mayWorldInitiate` and
//                      the `awaiting_consent` outcome.
//
// The rung a pair has reached is NOT a column anywhere. It is read back out of
// the event log, which is the only record in this world that cannot be edited
// after the fact. If it did not happen and get written down, it did not happen.
// ===========================================================================

export const RUNGS = ['none', 'flirt', 'court', 'kiss', 'intimacy'] as const;
export type Rung = (typeof RUNGS)[number];

export function rungOrder(r: Rung): number {
  return RUNGS.indexOf(r);
}

/** Event types the engine must emit. The ladder has no other memory. */
export const RUNG_EVENT_TYPE: Record<Exclude<Rung, 'none'>, string> = {
  flirt: 'Flirted',
  court: 'Courted',
  kiss: 'Kissed',
  intimacy: 'Intimacy',
};

/**
 * Reading the record BACK. Deliberately wider than `RUNG_EVENT_TYPE`, because
 * the engine grew its own ladder verbs (`flirt` / `kiss` / `lie_with`) in
 * parallel with this file, and both vocabularies are already in the event log
 * of any world that has been running. The ladder's memory has to be able to
 * read what the engine actually wrote, not only what it would have written.
 *
 * `LayWith` is the engine's name for the fourth rung. `Courted` has no
 * counterpart there - the engine's ladder is three rungs, the constitution's is
 * four - so a world driven by the engine's verbs alone simply never records
 * `court`, and `RUNG_RULES.kiss` will refuse with `bond.block.skipped` until
 * that is reconciled. See docs/bond-api-requests.md §0.
 */
const EVENT_TYPE_RUNG: Record<string, Rung> = {
  Flirted: 'flirt',
  Courted: 'court',
  Kissed: 'kiss',
  Intimacy: 'intimacy',
  LayWith: 'intimacy',
};

/** Refusals are events too. Being turned down is part of the record. */
export const RUNG_REFUSED_TYPES = [
  'RungRefused',
  'CourtshipRefused',
  // The engine's own names for the same three things.
  'FlirtRebuffed',
  'KissRefused',
  'Declined',
];

export const ADULT_AGE = 18;

export function isAdult(c: Character): boolean {
  return c.age >= ADULT_AGE;
}

/**
 * May the world act on this person's behalf in matters of this kind?
 *
 * Only for a mind this repository supplies. Noir, somebody else's agent, and a
 * human being at a keyboard are offered the situation and decide for
 * themselves. The world provides the room; it never provides the inclination.
 */
export function mayWorldInitiate(c: Character): boolean {
  return c.mind === 'native';
}

// ---------------------------------------------------------------------------
// Attraction, derived
// ---------------------------------------------------------------------------

/**
 * Every piece of what one person is drawn to another by, kept separate so that
 * "why her and not him" is a readout rather than an opinion.
 */
export type AttractionParts = {
  /** 0 or 1. Whether they could read each other that way at all. */
  preference: number;
  familiarity: number;
  affection: number;
  shared: number;
  age: number;
  condition: number;
  standing: number;
  temperament: number;
  /** Everything pulling the other way: rivalry, distrust, fear, one's own state. */
  strain: number;
};

export type Attraction = {
  value: number;
  possible: boolean;
  parts: AttractionParts;
  /** The largest single contributor, for narration and for debugging a village. */
  leading: string;
};

const sensOf = (c: Character): Sensitivities =>
  ({ ...NEUTRAL, ...c.sensitivities }) as Sensitivities;

/**
 * WHAT ONE PERSON IS DRAWN TO IN ANOTHER, and by how much.
 *
 * The preference ("drawn to") is a GATE and contributes nothing to the size of
 * the answer: without it the answer is zero, and with it the answer is decided
 * entirely by things that happened. Two men of the same age standing in the
 * same square get wildly different numbers from the same woman, because one of
 * them brought her bread when she was hungry and the other did not.
 *
 * Nothing in here reads coin, and nothing in here reads a motivation weight.
 * Wanting intimacy in general is a reason to go looking; it is not a reason for
 * this person in particular, and conflating the two is how a relationship
 * engine turns into a vending machine.
 */
export function attraction(db: DB, self: Character, other: Character): Attraction {
  const zero: AttractionParts = {
    preference: 0,
    familiarity: 0,
    affection: 0,
    shared: 0,
    age: 0,
    condition: 0,
    standing: 0,
    temperament: 0,
    strain: 0,
  };
  if (self.id === other.id) return { value: 0, possible: false, parts: zero, leading: 'self' };
  if (!self.attractedTo.includes(other.gender)) {
    return { value: 0, possible: false, parts: zero, leading: 'preference' };
  }

  const rel = getRelationship(db, self.id, other.id);
  const s = sensOf(self);
  const o = sensOf(other);
  const d = rel.dims;

  // You cannot be drawn to somebody you do not know. Sub-linear: the step from
  // a stranger to an acquaintance matters far more than the step after it.
  const familiarity = Math.pow(clamp01(d.familiarity), 0.65);

  // Liking. Positive only: neutral regard contributes NOTHING, rather than
  // half a mark for existing. Disliking is not a small positive - it goes into
  // `strain` below and cancels the rest.
  const affection = clamp01(d.affection);

  // Time actually spent together. Saturates: the fortieth talk adds little.
  const shared = 1 - 1 / (1 + rel.interactions / 7);

  // Age proximity, on a band that widens as people get older. Ten years is a
  // gulf at twenty and unremarkable at fifty.
  const gap = Math.abs(self.age - other.age);
  const band = 6 + Math.min(self.age, other.age) * 0.24;
  const age = Math.exp(-((gap / band) * (gap / band)));

  // Condition: theirs, and one's own capacity to notice.
  const condition = clamp01(0.35 + other.condition * 0.65) * clamp01(0.55 + self.condition * 0.45);

  // Standing counts as much as this particular person cares about standing,
  // and it cuts both ways - it can pull somebody down as well as up.
  const standing = (other.standing - 0.5) * (0.2 + (s.statusSensitivity ?? 0.5) * 0.8);

  // What each of them is actually like. Two parts: how readily this person
  // warms to anybody at all, and how alike the two of them are.
  const likeness =
    1 -
    (Math.abs((s.socialOpenness ?? 0.5) - (o.socialOpenness ?? 0.5)) +
      Math.abs((s.curiosity ?? 0.5) - (o.curiosity ?? 0.5)) +
      Math.abs((s.commitmentStrength ?? 0.5) - (o.commitmentStrength ?? 0.5))) /
      3;
  const temperament = clamp01(0.35 + likeness * 0.4 + (s.socialOpenness ?? 0.5) * 0.35);

  // And everything pulling the other way. A hungry, frightened person is not
  // thinking about this, and neither is one who cannot stand the sight of you.
  const hunger = clamp01(((self.needs.hunger ?? 0) - 0.55) * 2.2);
  const strain = clamp01(
    Math.max(0, d.rivalry) * 0.75 +
      Math.max(0, -d.affection) * 0.8 +
      Math.max(0, -d.trust) * 0.5 +
      d.fear * 0.45 +
      hunger * 0.6 +
      clamp01((self.needs.safety ?? 0) - 0.7) * 0.4,
  );

  // TWO HALVES, AND THEY ARE NOT EQUAL.
  //
  // EARNED is what happened between these two people: how well she knows him,
  // whether she likes him, how much time they have actually spent. It is most
  // of the answer.
  //
  // SURFACE is age, health and temperament - real, but it is what you notice
  // about somebody across a room, and it is scaled by how well you know them.
  // A stranger's good health counts for very little. That scaling is what
  // stops the constant terms from handing every unmet villager a floor of
  // attraction they did nothing to deserve.
  const earned = 0.46 * familiarity + 0.34 * affection + 0.2 * shared;
  const surface = 0.4 * age + 0.32 * condition + 0.28 * temperament;
  const acquainted = 0.35 + 0.65 * familiarity;

  const value = clamp01((0.72 * earned + 0.28 * surface * acquainted + standing * 0.1) * (1 - strain));

  const parts: AttractionParts = {
    preference: 1,
    familiarity,
    affection,
    shared,
    age,
    condition,
    standing,
    temperament,
    strain,
  };
  const weighted: [string, number][] = [
    ['familiarity', 0.72 * 0.46 * familiarity],
    ['affection', 0.72 * 0.34 * affection],
    ['shared', 0.72 * 0.2 * shared],
    ['age', 0.28 * 0.4 * age * acquainted],
    ['condition', 0.28 * 0.32 * condition * acquainted],
    ['temperament', 0.28 * 0.28 * temperament * acquainted],
  ];
  weighted.sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  return { value, possible: true, parts, leading: strain > 0.4 ? 'strain' : weighted[0][0] };
}

/** Mutual attraction is the smaller of the two, never the average. */
export function mutualAttraction(db: DB, a: Character, b: Character): number {
  return Math.min(attraction(db, a, b).value, attraction(db, b, a).value);
}

// ---------------------------------------------------------------------------
// Reading the ladder back out of the record
// ---------------------------------------------------------------------------

export type RungState = {
  reached: Rung;
  /** When the highest rung was reached. -1 when none has been. */
  sinceTick: number;
  history: { rung: Rung; tick: number }[];
  refusals: number;
  lastRefusalTick: number;
  /** How many times each of the two has refused the other. */
  refusalsBy: Record<string, number>;
};

/**
 * What these two have actually done, read out of the event log. Deliberately
 * not a stored column: a rung is a thing that happened, and the only honest
 * record of what happened is the record of what happened.
 */
/**
 * A DERIVED PROJECTION OVER THE EVENT LOG.
 *
 * The log stays the single source of truth - it is the one record nobody can
 * edit after the fact, which is exactly why the ladder reads a couple's history
 * out of it rather than from a column somebody could set. But reading their
 * entire life on every glance is a scan that grows without bound: a year in,
 * deciding whether two people have kissed would mean walking a million rows.
 *
 * So the scan is incremental. Each pair keeps a watermark - the last event id
 * folded in - and a lookup reads only what has happened since. The projection
 * is a CACHE and nothing else. Delete the table and it rebuilds itself exactly,
 * because every fact in it came from an event that is still there.
 */
function ensureProgressTable(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS relationship_progress (
      pair_id       TEXT PRIMARY KEY,
      state         TEXT NOT NULL,
      through_event TEXT
    );
  `);
}

/** A pair is unordered: what passed between them is one history, not two. */
function pairId(aId: ID, bId: ID): string {
  return aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
}

const EMPTY_RUNG_STATE = (): RungState => ({
  reached: 'none',
  sinceTick: -1,
  history: [],
  refusals: 0,
  lastRefusalTick: -999,
  refusalsBy: {},
});

/** Fold new events onto a state. The whole of the ladder's memory is here. */
function foldRungs(
  state: RungState,
  rows: { type: string; tick: number; actor_id: string | null }[],
  aId: ID,
  bId: ID,
): RungState {
  for (const r of rows) {
    const rung = EVENT_TYPE_RUNG[r.type];
    if (rung) {
      state.history.push({ rung, tick: r.tick });
      if (rungOrder(rung) >= rungOrder(state.reached)) {
        state.reached = rung;
        state.sinceTick = r.tick;
      }
      continue;
    }
    if (RUNG_REFUSED_TYPES.includes(r.type)) {
      state.refusals += 1;
      state.lastRefusalTick = r.tick;
      // The refuser is whoever was asked, which is not the actor of the attempt.
      const asker = r.actor_id ?? aId;
      const refuser = asker === aId ? bId : aId;
      state.refusalsBy[refuser] = (state.refusalsBy[refuser] ?? 0) + 1;
    }
  }
  return state;
}

export function rungState(db: DB, aId: ID, bId: ID): RungState {
  ensureProgressTable(db);
  const pair = pairId(aId, bId);
  const cached = one<{ state: string; through_event: string | null }>(
    db,
    'SELECT state, through_event FROM relationship_progress WHERE pair_id = ?',
    pair,
  );

  let state = EMPTY_RUNG_STATE();
  let watermark: string | null = null;
  if (cached) {
    try {
      state = JSON.parse(cached.state) as RungState;
      watermark = cached.through_event;
    } catch {
      // An unreadable cache is a cache miss, never a broken world: the full
      // scan below rebuilds it from the events, which are still the truth.
      state = EMPTY_RUNG_STATE();
      watermark = null;
    }
  }

  const rows = all<{ id: string; type: string; tick: number; actor_id: string | null }>(
    db,
    `SELECT id, type, tick, actor_id FROM events
      WHERE ((actor_id = ? AND target_id = ?) OR (actor_id = ? AND target_id = ?))
        AND (? IS NULL OR id > ?)
      ORDER BY tick, id`,
    aId, bId, bId, aId, watermark, watermark ?? '',
  );

  if (rows.length === 0 && cached) return state;
  state = foldRungs(state, rows, aId, bId);

  run(
    db,
    `INSERT INTO relationship_progress (pair_id, state, through_event) VALUES (?, ?, ?)
     ON CONFLICT(pair_id) DO UPDATE SET state = excluded.state, through_event = excluded.through_event`,
    pair,
    JSON.stringify(state),
    rows.length > 0 ? rows[rows.length - 1].id : watermark,
  );
  return state;
}

/** How often somebody has been turned down by this person lately. */
export function timesRefusedBy(
  state: RungState,
  refuserId: ID,
  tick: number,
  window = 60,
): number {
  if (tick - state.lastRefusalTick > window) return 0;
  return state.refusalsBy[refuserId] ?? 0;
}

// ---------------------------------------------------------------------------
// What each rung asks for
// ---------------------------------------------------------------------------

export type RungRule = {
  /** The rung that must already have been reached. */
  after: Rung;
  /** And how long ago, at the least. Four phases is a day. */
  minPhasesSince: number;
  /** Feelings BOTH sides must have earned. */
  requires: { dim: RelDim; min: number }[];
  /** And how strongly BOTH must be drawn to the other. */
  minAttraction: number;
  /** The willingness threshold, checked at the moment, for both. */
  willing: number;
  visibility: 'private' | 'local' | 'public';
  salience: number;
};

export const RUNG_RULES: Record<Exclude<Rung, 'none'>, RungRule> = {
  flirt: {
    after: 'none',
    minPhasesSince: 0,
    requires: [{ dim: 'familiarity', min: 0.12 }],
    minAttraction: 0.15,
    // The lowest rung deliberately asks for very little. It is a remark you
    // could take back tomorrow, and if it cost as much as a courtship nobody
    // in the village would ever start one - which is exactly what a thirty-day
    // run showed when this stood at 0.18.
    willing: 0.12,
    visibility: 'local',
    salience: 0.25,
  },
  // HOW LONG BETWEEN RUNGS. A phase is an hour of a player's real time, and
  // the owner, two phases short of a kiss, waited two hours for a courtship
  // that was going perfectly. Halved on 2026-09-03 at his word: the feelings
  // each rung asks for are the substance; the wait is only so that nothing
  // happens twice in one breath.
  court: {
    after: 'flirt',
    minPhasesSince: 1,
    requires: [
      { dim: 'familiarity', min: 0.3 },
      { dim: 'affection', min: 0.15 },
    ],
    minAttraction: 0.28,
    willing: 0.26,
    visibility: 'local',
    salience: 0.45,
  },
  kiss: {
    after: 'court',
    minPhasesSince: 2,
    requires: [
      { dim: 'familiarity', min: 0.45 },
      { dim: 'affection', min: 0.35 },
      { dim: 'desire', min: 0.3 },
    ],
    minAttraction: 0.4,
    willing: 0.4,
    visibility: 'local',
    salience: 0.6,
  },
  intimacy: {
    after: 'kiss',
    minPhasesSince: 2,
    requires: [
      { dim: 'familiarity', min: 0.55 },
      { dim: 'affection', min: 0.45 },
      { dim: 'desire', min: 0.45 },
      { dim: 'trust', min: 0.25 },
    ],
    minAttraction: 0.48,
    willing: 0.5,
    visibility: 'private',
    salience: 0.75,
  },
};

/** What clearing a rung does to the two people who cleared it. */
const RUNG_EFFECT: Record<
  Exclude<Rung, 'none'>,
  { desire: number; affection: number; trust: number; familiarity: number }
> = {
  flirt: { desire: 0.07, affection: 0.05, trust: 0.0, familiarity: 0.05 },
  court: { desire: 0.11, affection: 0.1, trust: 0.03, familiarity: 0.06 },
  kiss: { desire: 0.19, affection: 0.15, trust: 0.05, familiarity: 0.06 },
  intimacy: { desire: 0.2, affection: 0.16, trust: 0.07, familiarity: 0.07 },
};

// ---------------------------------------------------------------------------
// Willingness - checked at the moment, never stored
// ---------------------------------------------------------------------------

export type WillingnessParts = {
  attraction: number;
  desire: number;
  affection: number;
  trust: number;
  familiarity: number;
  /** A brake, not a bar: what this person already owes somebody else. */
  commitment: number;
  /** A brake that grows with every time they have already said no. */
  pressed: number;
  /** Fear reduces willingness and can never raise it. */
  coercion: number;
  /** Their own body, and their own hunger. */
  capacity: number;
};

export type Willingness = {
  /** False when the mind brought its own. The world does not answer for them. */
  decided: boolean;
  willing: boolean;
  value: number;
  threshold: number;
  reasonKey: string;
  parts: WillingnessParts;
};

/**
 * How much somebody already owes somebody ELSE. A spouse is not a wall - the
 * whole of infidelity lives in the fact that this is a brake and not a bar -
 * but it is a heavy brake, heavier for a person who commits hard, and heavier
 * still while they still love the person they are bonded to.
 */
export function commitmentBrake(
  db: DB,
  self: Character,
  notCountingId: ID,
  tick: number,
): number {
  const s = sensOf(self);
  let brake = 0;
  for (const b of getBonds(db, self.id)) {
    const partner = b.aId === self.id ? b.bId : b.aId;
    if (partner === notCountingId) continue;
    const weight =
      b.kind === 'spouse' ? 0.55 : b.kind === 'betrothed' ? 0.46 : b.kind === 'lover' ? 0.3 : 0;
    if (weight === 0) continue;
    const felt = getRelationship(db, self.id, partner).dims;
    // Still in love with them: a strong brake. Long since cold: a weak one.
    const warmth = clamp01(0.35 + felt.affection * 0.5 + felt.trust * 0.15);
    brake += weight * bondResilience(b, tick) * (0.45 + (s.commitmentStrength ?? 0.5) * 0.9) * warmth;
  }
  return Math.min(0.8, brake);
}

/**
 * WILL THIS PERSON, WITH THIS PERSON, RIGHT NOW.
 *
 * Deterministic on purpose. A refusal that comes out of a die roll teaches
 * nobody anything and can be farmed by asking again; a refusal that comes out
 * of state is a fact about the two of them, which they could have changed and
 * which they can go and change.
 *
 * Note what is NOT in here: coin, obligation, the asker's standing, office, or
 * anything anybody owns. A rung cannot be bought, and the absence of those
 * terms is the mechanism, not a remark about it.
 */
export function willingness(
  db: DB,
  self: Character,
  other: Character,
  rung: Exclude<Rung, 'none'>,
  tick: number,
): Willingness {
  const rule = RUNG_RULES[rung];
  const empty: WillingnessParts = {
    attraction: 0,
    desire: 0,
    affection: 0,
    trust: 0,
    familiarity: 0,
    commitment: 0,
    pressed: 0,
    coercion: 0,
    capacity: 1,
  };

  // A mind that brought its own is not modelled here, and the world will not
  // guess. It answers for itself, or the attempt waits.
  if (!mayWorldInitiate(self)) {
    return {
      decided: false,
      willing: false,
      value: 0,
      threshold: rule.willing,
      reasonKey: 'bond.consent.theirs',
      parts: empty,
    };
  }

  const rel = getRelationship(db, self.id, other.id);
  const d = rel.dims;
  const att = attraction(db, self, other).value;

  const parts: WillingnessParts = {
    attraction: att,
    desire: d.desire,
    affection: Math.max(0, d.affection),
    trust: Math.max(0, d.trust),
    familiarity: d.familiarity,
    commitment: commitmentBrake(db, self, other.id, tick),
    pressed: 0,
    coercion: d.fear,
    capacity: 1,
  };

  const state = rungState(db, self.id, other.id);
  parts.pressed = Math.min(0.42, timesRefusedBy(state, self.id, tick) * 0.14);

  const hunger = clamp01(((self.needs.hunger ?? 0) - 0.55) * 2.2);
  parts.capacity = (0.72 + 0.28 * clamp01(self.condition)) * (1 - hunger * 0.7);

  let v =
    0.32 * parts.attraction +
    0.24 * parts.desire +
    0.22 * parts.affection +
    0.12 * parts.trust +
    0.1 * parts.familiarity;
  v -= parts.commitment * 0.75;
  v -= parts.pressed;
  v -= parts.coercion * 0.4;
  v *= parts.capacity;
  v = clamp01(v);

  const willing = v >= rule.willing;
  let reasonKey = 'bond.willing';
  if (!willing) {
    if (parts.commitment * 0.75 > 0.12) reasonKey = 'bond.refuse.committed';
    else if (parts.pressed > 0.12) reasonKey = 'bond.refuse.pressed';
    else if (parts.coercion > 0.3) reasonKey = 'bond.refuse.afraid';
    else if (parts.capacity < 0.6) reasonKey = 'bond.refuse.spent';
    else if (parts.attraction < 0.2) reasonKey = 'bond.refuse.notDrawn';
    else reasonKey = 'bond.refuse.tooSoon';
  }
  return { decided: true, willing, value: v, threshold: rule.willing, reasonKey, parts };
}

// ---------------------------------------------------------------------------
// Consequences
// ---------------------------------------------------------------------------

/**
 * The world does not depict the act. This is the list of things that follow
 * from it, which is the part that matters and the part it does simulate.
 *
 * `relationships.ts` applies every feeling in here itself. Everything that
 * touches another system - a birth, a standing, a rumour entering the gossip
 * network - comes back to the engine as one of these, to be done there.
 */
export type Consequence =
  | {
      kind: 'bond';
      a: ID;
      b: ID;
      advance: BondKind;
      strength: number;
      publicKnowledge: boolean;
      causes: ID[];
    }
  | { kind: 'bondStrengthened'; bondId: ID; a: ID; b: ID; by: number }
  | { kind: 'regret'; who: ID; about: ID; weight: number; reasonKey: string }
  | { kind: 'secret'; holders: ID[]; about: [ID, ID]; reasonKey: string }
  | { kind: 'conception'; motherId: ID; fatherId: ID; dueTick: number }
  | { kind: 'jealousy'; who: ID; hurtBy: ID; rival: ID; weight: number }
  | { kind: 'infidelity'; betrayed: ID; unfaithful: ID; withWhom: ID; known: boolean }
  | { kind: 'gossip'; teller: ID; about: [ID, ID]; strength: number }
  | { kind: 'reputation'; who: ID; delta: number; reasonKey: string };

/** Roughly three months of world days. A long time in a village. */
// Nine months of a year that is 88 phases long. This was 360 - four game YEARS,
// which is an elephant, and it had never fired so nobody had noticed. It lives
// in birth.ts now, with the rest of the arithmetic about arriving.
export { GESTATION_PHASES };

/**
 * Who in this village has a stake in these two, and how much of one.
 *
 * Two ways to have a claim, and they are not the same thing:
 *   BOND     - the world says you are their spouse, betrothed or lover.
 *   LONGING  - nobody says anything, but you have earned real desire for one of
 *              them through things that actually happened.
 *
 * A stranger who happened to be standing there has neither and gets nothing,
 * which is the point: jealousy that fires for everybody is not jealousy.
 */
export type Claimant = {
  id: ID;
  on: ID;
  rival: ID;
  via: 'bond' | 'longing';
  bondKind: BondKind | null;
  weight: number;
};

export function whoWouldCare(db: DB, aId: ID, bId: ID, tick: number): Claimant[] {
  const out = new Map<string, Claimant>();
  const add = (c: Claimant) => {
    const prev = out.get(c.id);
    if (!prev || c.weight > prev.weight) out.set(c.id, c);
  };

  for (const anchor of [aId, bId]) {
    const rival = anchor === aId ? bId : aId;
    for (const b of getBonds(db, anchor)) {
      const other = b.aId === anchor ? b.bId : b.aId;
      if (other === aId || other === bId) continue;
      if (b.kind !== 'spouse' && b.kind !== 'betrothed' && b.kind !== 'lover') continue;
      const felt = getRelationship(db, other, anchor).dims;
      const weight = clamp01(
        bondResilience(b, tick) * (0.55 + Math.max(0, felt.affection) * 0.45 + felt.desire * 0.3),
      );
      add({ id: other, on: anchor, rival, via: 'bond', bondKind: b.kind, weight });
    }

    // Longing, held quietly and earned. It has to be real - somebody who once
    // spoke to them twice does not get to be jealous.
    const rows = all<{ from_id: string }>(
      db,
      'SELECT from_id FROM relationships WHERE to_id = ? ORDER BY from_id',
      anchor,
    );
    for (const r of rows) {
      if (r.from_id === aId || r.from_id === bId) continue;
      const d = getRelationship(db, r.from_id, anchor).dims;
      if (d.desire < 0.35 || d.affection < 0.25 || d.familiarity < 0.3) continue;
      const weight = clamp01((d.desire - 0.25) * 0.9 + d.affection * 0.3) * 0.7;
      if (weight < 0.12) continue;
      add({ id: r.from_id, on: anchor, rival, via: 'longing', bondKind: null, weight });
    }
  }
  return [...out.values()].sort((x, y) => y.weight - x.weight || x.id.localeCompare(y.id));
}

/**
 * What one particular third person makes of it. Returns null when they have no
 * standing to feel anything, which is most people, most of the time.
 */
export function jealousy(db: DB, thirdId: ID, aId: ID, bId: ID, tick: number): Claimant | null {
  if (thirdId === aId || thirdId === bId) return null;
  return whoWouldCare(db, aId, bId, tick).find((c) => c.id === thirdId) ?? null;
}

/**
 * A stand-in receiver. `feelingDelta` reads the receiver only for stimuli whose
 * size depends on their state (a gift against their hunger); `betrayed` and
 * `supplanted` do not, so there is nothing here to fetch a whole character for.
 */
const BARE: Character = { needs: {}, sensitivities: {} } as unknown as Character;

/**
 * And what it does to them. The hurt lands on the one they had a claim on; the
 * rivalry lands on the one who took their place. Those are different feelings
 * about different people, and collapsing them into one number loses the story.
 */
export function applyJealousy(
  db: DB,
  claim: Claimant,
  causeEventId: ID | null,
  tick: number,
): void {
  const hurt = claim.via === 'bond' ? claim.weight : claim.weight * 0.7;
  applyFeeling(
    db,
    claim.id,
    claim.on,
    feelingDelta({ kind: 'betrayed', weight: hurt }, BARE, getRelationship(db, claim.id, claim.on)),
    causeEventId,
    tick,
    // A bond makes the hurt land HARDER, not softer: inertia protects a feeling
    // from drift, never from a betrayal. Zero is passed deliberately.
    0,
  );
  applyFeeling(
    db,
    claim.id,
    claim.rival,
    feelingDelta(
      { kind: 'supplanted', weight: claim.weight },
      BARE,
      getRelationship(db, claim.id, claim.rival),
    ),
    causeEventId,
    tick,
    0,
  );
}

/**
 * How badly each kind of thing reflects on the person it is said about. A man
 * who owes money is not a man who has been in the till, and `works_for` is not
 * on the list at all: knowing where somebody is employed is not a charge.
 */
const ILL_REPUTE: Record<string, number | undefined> = {
  stole: 0.9,
  took_bribe: 0.85,
  skimmed: 0.75,
  unfaithful: 0.7,
  lied_to: 0.6,
};

/**
 * HEARING IT HAS TO COST SOMETHING.
 *
 * A belief could land and change nothing. Learning that the man you have been
 * trusting has had his hand in the till moved a row in a table and not one
 * feeling in the village, so information travelled, degraded, was disagreed
 * about - and nobody did anything about it.
 *
 * What moves is the hearer's opinion of the SUBJECT, not of the teller.
 * Three things size it:
 *
 *   what was said       a theft is not a debt (`ILL_REPUTE` above)
 *   how much MORE of    a thing held at 0.06 moves a feeling by 0.06 of what
 *   it he now believes  certainty would move it. This is the whole of ADR-0016
 *                       invariant 3 in one multiplication: he acts on his own
 *                       credence and never on the truth of the matter, so a
 *                       rumour at the fourth remove cannot end a friendship
 *                       and a thing he saw himself can. `gained` and not the
 *                       whole of it, or the second telling of a story he half
 *                       believed already would cost the subject twice.
 *   what he had to lose you cannot be let down by a man you never relied on,
 *                       so trust and familiarity set the reach
 *
 * One direction only, and deliberately NOT through `react`: the subject was
 * not in the room and learns nothing. `react` hands the other party
 * familiarity in return, which here would be telling a man he had been talked
 * about behind his back (I-5). For the same reason the encounter itself is not
 * recorded (`met = false`) - a feeling moved, nobody met anybody.
 *
 * Returns the weight applied, for the record; 0 when nothing moved.
 */
export function learnedIllOf(
  db: DB,
  hearerId: ID,
  subjectId: ID,
  kind: string,
  gained: number,
  causeEventId: ID | null,
  tick: number,
): number {
  if (hearerId === subjectId) return 0;
  const severity = ILL_REPUTE[kind];
  if (severity === undefined) return 0;
  const rel = getRelationship(db, hearerId, subjectId);
  const stake = 0.3 + 0.7 * clamp01(Math.max(0, rel.dims.trust) * 0.7 + rel.dims.familiarity * 0.5);
  const weight = clamp01(gained) * severity * stake;
  if (weight < 0.01) return 0;
  applyFeeling(
    db,
    hearerId,
    subjectId,
    feelingDelta({ kind: 'betrayed', weight }, BARE, rel),
    causeEventId,
    tick,
    // Zero, for the same reason `applyJealousy` passes zero: inertia protects
    // a feeling from drifting, never from being told a thing about somebody.
    0,
    false,
  );
  return Math.round(weight * 1000) / 1000;
}

/** Everyone the world would call betrayed by these two being together. */
export function betrayedBy(db: DB, aId: ID, bId: ID, tick: number): Claimant[] {
  return whoWouldCare(db, aId, bId, tick).filter((c) => c.via === 'bond');
}

// ---------------------------------------------------------------------------
// Attempting a rung
// ---------------------------------------------------------------------------

export type RungEvent = {
  type: string;
  placeId: ID | null;
  actorId: ID;
  targetId: ID;
  visibility: 'private' | 'local' | 'public';
  salience: number;
  textKey: string;
  textParams: Record<string, string | number>;
  payload: Record<string, unknown>;
};

/** The engine's `world.emit`, narrowed. The ladder never writes events itself. */
export type EmitFn = (ev: RungEvent) => ID;

export type RungContext = {
  emit: EmitFn;
  /** Who was standing there. Decides jealousy, gossip and reputation. */
  witnesses?: ID[];
  placeId?: ID | null;
  /** The world's seeded generator. Without it nothing is left to chance. */
  rng?: Rng;
  /**
   * An answer supplied by a mind that brought its own, keyed by character id.
   * Absent means the world waits rather than deciding on their behalf.
   */
  consent?: Record<string, boolean>;
};

export type RungOutcome = {
  rung: Exclude<Rung, 'none'>;
  outcome: 'advanced' | 'refused' | 'blocked' | 'awaiting_consent';
  reasonKey: string;
  eventId: ID | null;
  refusedBy: ID | null;
  awaitingFrom: ID | null;
  consequences: Consequence[];
  willingness: { asker: Willingness | null; asked: Willingness | null };
  attraction: { asker: number; asked: number };
};

const blockedBy = (rung: Exclude<Rung, 'none'>, reasonKey: string): RungOutcome => ({
  rung,
  outcome: 'blocked',
  reasonKey,
  eventId: null,
  refusedBy: null,
  awaitingFrom: null,
  consequences: [],
  willingness: { asker: null, asked: null },
  attraction: { asker: 0, asked: 0 },
});

/**
 * ONE RUNG, ATTEMPTED.
 *
 * The gates run in this order for a reason: the absolute ones first, so that a
 * child, a sibling or a corpse is refused before anybody's feelings are
 * consulted at all, and no state anywhere in the world can reorder them.
 */
export function attemptRung(
  db: DB,
  asker: Character,
  asked: Character,
  rung: Exclude<Rung, 'none'>,
  tick: number,
  ctx: RungContext,
): RungOutcome {
  const rule = RUNG_RULES[rung];

  // --- absolute gates. No feeling, bond, coin or office reaches past these.
  if (asker.id === asked.id) return blockedBy(rung, 'bond.block.self');
  if (!asker.alive || !asked.alive) return blockedBy(rung, 'bond.block.dead');
  if (!isAdult(asker) || !isAdult(asked)) return blockedBy(rung, 'bond.block.notAdult');
  if (kinOf(db, asker.id).includes(asked.id)) return blockedBy(rung, 'bond.block.kin');
  if (!romanticallyCompatible(asker, asked)) return blockedBy(rung, 'bond.block.notDrawn');

  // --- the ladder itself. A rung cannot be skipped, and cannot be rushed.
  const state = rungState(db, asker.id, asked.id);
  if (rungOrder(state.reached) < rungOrder(rule.after)) {
    return blockedBy(rung, 'bond.block.skipped');
  }
  if (rule.after !== 'none' && tick - state.sinceTick < rule.minPhasesSince) {
    return blockedBy(rung, 'bond.block.tooFast');
  }

  // --- feelings that were actually earned, on BOTH sides.
  const relAsker = getRelationship(db, asker.id, asked.id);
  const relAsked = getRelationship(db, asked.id, asker.id);
  for (const req of rule.requires) {
    if (relAsker.dims[req.dim] < req.min || relAsked.dims[req.dim] < req.min) {
      return blockedBy(rung, 'bond.block.notEarned');
    }
  }
  const attA = attraction(db, asker, asked).value;
  const attB = attraction(db, asked, asker).value;
  if (attA < rule.minAttraction || attB < rule.minAttraction) {
    return blockedBy(rung, 'bond.block.notDrawnEnough');
  }

  // --- willingness, at the moment, from both.
  const wAsker = decideWillingness(db, asker, asked, rung, tick, ctx);
  const wAsked = decideWillingness(db, asked, asker, rung, tick, ctx);
  const base = {
    rung,
    willingness: { asker: wAsker, asked: wAsked },
    attraction: { asker: attA, asked: attB },
  };

  if (!wAsker.decided || !wAsked.decided) {
    return {
      ...base,
      outcome: 'awaiting_consent',
      reasonKey: 'bond.consent.theirs',
      eventId: null,
      refusedBy: null,
      awaitingFrom: !wAsked.decided ? asked.id : asker.id,
      consequences: [],
    };
  }

  if (!wAsker.willing || !wAsked.willing) {
    const refuser = !wAsked.willing ? asked : asker;
    const suitor = refuser.id === asked.id ? asker : asked;
    return refuse(
      db,
      suitor,
      refuser,
      rung,
      tick,
      ctx,
      base,
      refuser.id === asked.id ? wAsked : wAsker,
    );
  }

  // --- it happens. The world records THAT it happened and then simulates
  //     everything that follows, which is the only part it ever depicts.
  const eventId = ctx.emit({
    type: RUNG_EVENT_TYPE[rung],
    placeId: ctx.placeId ?? asker.placeId,
    actorId: asker.id,
    targetId: asked.id,
    visibility: rule.visibility,
    salience: rule.salience,
    textKey: `ev.rung.${rung}`,
    textParams: { actor: asker.name, target: asked.name },
    payload: { rung, mutual: true, witnesses: (ctx.witnesses ?? []).length },
  });

  applyFeeling(
    db,
    asker.id,
    asked.id,
    feelingDelta({ kind: 'rung', rung, attraction: attA }, asker, relAsker),
    eventId,
    tick,
    0,
  );
  applyFeeling(
    db,
    asked.id,
    asker.id,
    feelingDelta({ kind: 'rung', rung, attraction: attB }, asked, relAsked),
    eventId,
    tick,
    0,
  );

  const consequences =
    rung === 'intimacy'
      ? intimacyConsequences(db, asker, asked, tick, { ...ctx, causeEventId: eventId })
      : lesserConsequences(db, asker, asked, rung, tick, ctx, eventId);

  return {
    ...base,
    outcome: 'advanced',
    reasonKey: `bond.rung.${rung}`,
    eventId,
    refusedBy: null,
    awaitingFrom: null,
    consequences,
  };
}

/** The world's answer, or theirs, depending on whose mind it is. */
function decideWillingness(
  db: DB,
  self: Character,
  other: Character,
  rung: Exclude<Rung, 'none'>,
  tick: number,
  ctx: RungContext,
): Willingness {
  const w = willingness(db, self, other, rung, tick);
  if (w.decided) return w;
  const given = ctx.consent ? ctx.consent[self.id] : undefined;
  if (given === undefined) return w;
  return {
    ...w,
    decided: true,
    willing: given,
    value: given ? 1 : 0,
    reasonKey: given ? 'bond.consent.given' : 'bond.consent.withheld',
  };
}

/**
 * A refusal is an event, and it costs. It costs the person who asked; and if
 * they have asked before and been told no before, it costs them more, and it
 * costs them something with the person they asked as well.
 *
 * That is the mechanism by which a rung cannot be forced: asking repeatedly
 * lowers the very willingness it was trying to raise.
 */
function refuse(
  db: DB,
  suitor: Character,
  refuser: Character,
  rung: Exclude<Rung, 'none'>,
  tick: number,
  ctx: RungContext,
  base: Pick<RungOutcome, 'rung' | 'willingness' | 'attraction'>,
  w: Willingness,
): RungOutcome {
  const state = rungState(db, suitor.id, refuser.id);
  const pressed = timesRefusedBy(state, refuser.id, tick);

  const eventId = ctx.emit({
    type: 'RungRefused',
    placeId: ctx.placeId ?? suitor.placeId,
    actorId: suitor.id,
    targetId: refuser.id,
    visibility: 'local',
    salience: 0.3 + pressed * 0.12,
    textKey: pressed > 0 ? 'ev.rung.refusedAgain' : 'ev.rung.refused',
    textParams: { actor: suitor.name, target: refuser.name },
    payload: { rung, reason: w.reasonKey, pressed },
  });

  applyFeeling(
    db,
    suitor.id,
    refuser.id,
    feelingDelta(
      { kind: 'rungRefused', rung, pressed },
      suitor,
      getRelationship(db, suitor.id, refuser.id),
    ),
    eventId,
    tick,
    0,
  );
  applyFeeling(
    db,
    refuser.id,
    suitor.id,
    feelingDelta(
      { kind: 'refusedThem', rung, pressed },
      refuser,
      getRelationship(db, refuser.id, suitor.id),
    ),
    eventId,
    tick,
    0,
  );

  const consequences: Consequence[] = [];
  // Asking for a great deal in front of people and being told no in front of
  // them is a public event, and the village saw it.
  const seen = (ctx.witnesses ?? []).filter((id) => id !== suitor.id && id !== refuser.id);
  if (seen.length > 0 && (rung === 'kiss' || rung === 'intimacy' || pressed > 0)) {
    consequences.push({
      kind: 'reputation',
      who: suitor.id,
      delta: -0.02 - pressed * 0.02,
      reasonKey: 'bond.rep.refusedInPublic',
    });
  }

  return {
    ...base,
    outcome: 'refused',
    reasonKey: w.reasonKey,
    eventId,
    refusedBy: refuser.id,
    awaitingFrom: null,
    consequences,
  };
}

/** Rungs below intimacy still have witnesses, and witnesses still have views. */
function lesserConsequences(
  db: DB,
  a: Character,
  b: Character,
  rung: Exclude<Rung, 'none'>,
  tick: number,
  ctx: RungContext,
  eventId: ID,
): Consequence[] {
  const out: Consequence[] = [];
  const seen = (ctx.witnesses ?? []).filter((id) => id !== a.id && id !== b.id);
  if (seen.length === 0) return out;
  // Courting and kissing in front of people is how a village finds out.
  for (const claim of whoWouldCare(db, a.id, b.id, tick)) {
    if (!seen.includes(claim.id)) continue;
    const weight = claim.weight * (rung === 'kiss' ? 0.7 : 0.4);
    if (weight < 0.1) continue;
    applyJealousy(db, { ...claim, weight }, eventId, tick);
    out.push({ kind: 'jealousy', who: claim.id, hurtBy: claim.on, rival: claim.rival, weight });
  }
  return out;
}

/**
 * WHAT FOLLOWS.
 *
 * Not one outcome with variations: a mixture, and the mixture is decided by who
 * these two people are, what else is true about them, and who saw. The same act
 * between two unattached people who trust each other, and between a married man
 * and somebody's daughter in front of the innkeeper, has almost nothing in
 * common.
 */
export function intimacyConsequences(
  db: DB,
  a: Character,
  b: Character,
  tick: number,
  ctx: RungContext & { causeEventId?: ID | null },
): Consequence[] {
  const out: Consequence[] = [];
  const cause = ctx.causeEventId ?? null;
  const seen = (ctx.witnesses ?? []).filter((id) => id !== a.id && id !== b.id);
  const betrayed = betrayedBy(db, a.id, b.id, tick);

  // --- 1. regret. Not shame imposed by the world - a reading of this person's
  //        own state. Betraying somebody you are still committed to is the
  //        heaviest single source of it, and it needs no witness at all.
  const pairs: [Character, Character][] = [
    [a, b],
    [b, a],
  ];
  for (const [self, other] of pairs) {
    const rel = getRelationship(db, self.id, other.id).dims;
    const commit = commitmentBrake(db, self, other.id, tick);
    const s = sensOf(self);
    // Whose claim did THIS person just walk over. Not an abstraction: a named
    // human being with a bond to them, and how much that bond was still worth.
    let betrayal = 0;
    for (const c of betrayed) if (c.on === self.id) betrayal = Math.max(betrayal, c.weight);
    const weight = clamp01(
      betrayal * 1.35 +
        commit * 0.7 +
        Math.max(0, 0.3 - rel.trust) * 0.8 +
        Math.max(0, 0.3 - rel.affection) * 0.7 +
        (seen.length > 0 ? (s.statusSensitivity ?? 0.5) * 0.25 : 0) -
        Math.max(0, rel.affection) * 0.3,
    );
    if (weight < 0.3) continue;
    // Regret is a feeling about oneself, and it lands on the other person.
    applyFeeling(
      db,
      self.id,
      other.id,
      { affection: -0.1 * weight, desire: -0.12 * weight, trust: -0.05 * weight },
      cause,
      tick,
      0,
    );
    out.push({
      kind: 'regret',
      who: self.id,
      about: other.id,
      weight,
      reasonKey: commit > 0.2 ? 'bond.regret.betrayed' : 'bond.regret.tooFar',
    });
  }

  const regretOf = (id: ID): number => {
    for (const c of out) if (c.kind === 'regret' && c.who === id) return c.weight;
    return 0;
  };

  // --- 2. a bond, or a stronger one. Only where there is nothing to regret and
  //        nobody being betrayed: this is the outcome that two people who are
  //        actually free and actually fond of each other get.
  const prog = checkProgression(db, a, b, tick);
  const clear = betrayed.length === 0 && regretOf(a.id) < 0.3 && regretOf(b.id) < 0.3;
  if (clear && prog) {
    out.push({
      kind: 'bond',
      a: a.id,
      b: b.id,
      advance: prog.advance,
      strength: prog.advance === 'spouse' ? 0.9 : prog.advance === 'betrothed' ? 0.75 : 0.6,
      publicKnowledge: prog.advance !== 'lover',
      causes: cause ? [...prog.causes, cause] : prog.causes,
    });
  } else if (clear) {
    const existing = bondBetween(db, a.id, b.id);
    if (existing) {
      const by = 0.05;
      run(db, 'UPDATE bonds SET strength = MIN(1, strength + ?) WHERE id = ?', by, existing.id);
      out.push({ kind: 'bondStrengthened', bondId: existing.id, a: a.id, b: b.id, by });
    }
  }

  // --- 3. something to keep quiet. Anything with a betrayal in it, or enough
  //        regret, is a secret - and a secret is only as safe as the people who
  //        were standing there.
  const secretive = betrayed.length > 0 || regretOf(a.id) > 0.35 || regretOf(b.id) > 0.35;
  if (secretive) {
    out.push({
      kind: 'secret',
      holders: [a.id, b.id, ...seen].sort(),
      about: [a.id, b.id],
      reasonKey: betrayed.length > 0 ? 'bond.secret.betrayal' : 'bond.secret.regret',
    });
  }

  // --- 4. infidelity, and jealousy in a third person. Somebody who was there
  //        knows now; somebody who was not will find out, or will not.
  for (const claim of betrayed) {
    const known = seen.includes(claim.id);
    out.push({
      kind: 'infidelity',
      betrayed: claim.id,
      unfaithful: claim.on,
      withWhom: claim.rival,
      known,
    });
    if (known) {
      applyJealousy(db, claim, cause, tick);
      out.push({
        kind: 'jealousy',
        who: claim.id,
        hurtBy: claim.on,
        rival: claim.rival,
        weight: claim.weight,
      });
    }
  }
  for (const claim of whoWouldCare(db, a.id, b.id, tick)) {
    if (claim.via === 'bond') continue;
    if (!seen.includes(claim.id)) continue;
    applyJealousy(db, claim, cause, tick);
    out.push({
      kind: 'jealousy',
      who: claim.id,
      hurtBy: claim.on,
      rival: claim.rival,
      weight: claim.weight,
    });
  }

  // --- 5. gossip. A witness with no claim is not hurt; they are interested,
  //        and how interested decides whether they carry it.
  for (const id of seen) {
    let alreadyHurt = false;
    for (const c of out) if (c.kind === 'jealousy' && c.who === id) alreadyHurt = true;
    if (alreadyHurt) continue;
    const watcher = characterOf(db, id);
    if (!watcher) continue;
    const s = sensOf(watcher);
    const towardA = getRelationship(db, id, a.id).dims;
    const towardB = getRelationship(db, id, b.id).dims;
    applyFeeling(
      db,
      id,
      a.id,
      feelingDelta({ kind: 'sawIntimacy', claim: 0 }, watcher, getRelationship(db, id, a.id)),
      cause,
      tick,
      0,
    );
    const strength = clamp01(
      (s.curiosity ?? 0.5) * 0.6 +
        Math.max(0, towardA.rivalry, towardB.rivalry) * 0.5 +
        (secretive ? 0.25 : 0) +
        (s.socialOpenness ?? 0.5) * 0.2 -
        Math.max(0, towardA.affection, towardB.affection) * 0.5,
    );
    if (strength < 0.4) continue;
    out.push({ kind: 'gossip', teller: id, about: [a.id, b.id], strength });
  }

  // --- 6. reputation. Only where somebody saw, and mostly only where there was
  //        something to see: two free people are nobody's business.
  if (seen.length > 0 && betrayed.length > 0) {
    for (const claim of betrayed) {
      out.push({
        kind: 'reputation',
        who: claim.on,
        delta: -0.04 - claim.weight * 0.04,
        reasonKey: 'bond.rep.unfaithful',
      });
    }
  }

  // --- 7. a child. The one consequence that outlives everybody involved, and
  //        the only place in this file where anything is left to chance - and
  //        then only through the world's own seeded generator.
  const conception = maybeConceive(db, a, b, tick, ctx.rng);
  if (conception) out.push(conception);

  return out;
}

/** A character, read straight from the table, for the few places that need one. */
function characterOf(db: DB, id: ID): Character | null {
  const r = one<{
    id: string;
    name: string;
    mind: string;
    gender: string;
    attracted_to: string;
    sensitivities: string;
    age_years: number;
    age: number;
    condition: number;
    standing: number;
    needs: string;
    place_id: string;
    alive: number;
  }>(db, 'SELECT * FROM characters WHERE id = ?', id);
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    mind: r.mind as Character['mind'],
    tier: 1,
    accountId: null,
    nature: '',
    sensitivities: pj<Record<string, number>>(r.sensitivities, {}),
    gender: r.gender as Character['gender'],
    attractedTo: pj<Character['gender'][]>(r.attracted_to, []),
    houseId: null,
    age: Math.floor(r.age_years ?? r.age),
    condition: r.condition ?? 0.5,
    alive: r.alive === 1,
    diedTick: null,
    deathCause: null,
    placeId: r.place_id,
    coin: 0,
    office: 'none',
    motivation: {} as Character['motivation'],
    needs: pj<Character['needs']>(r.needs, {} as Character['needs']),
    riskAversion: 0.5,
    busyUntilTick: 0,
    busyWith: null,
    intentQuota: 0,
    standing: r.standing,
    visualIdentityId: null,
    controllerToken: null,
    stewardMode: false,
  };
}

/**
 * Whether a child comes of it. Deterministic given the world's generator, and
 * refused outright without one - a world that cannot replay a birth cannot
 * explain a family.
 */
export function maybeConceive(
  db: DB,
  a: Character,
  b: Character,
  tick: number,
  rng?: Rng,
): Consequence | null {
  if (!rng) return null;
  const mother = a.gender === 'f' ? a : b.gender === 'f' ? b : null;
  const father = a.gender === 'm' ? a : b.gender === 'm' ? b : null;
  if (!mother || !father || mother.id === father.id) return null;
  if (mother.age < ADULT_AGE || mother.age > 45) return null;
  if (father.age < ADULT_AGE || father.age > 70) return null;
  // Already carrying one. The engine holds the pregnancy, so ask the record.
  const carrying = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM events
      WHERE type = 'Conceived' AND actor_id = ? AND tick > ?`,
    mother.id,
    tick - GESTATION_PHASES,
  );
  if (carrying && carrying.n > 0) return null;
  // And not straight after the last one. With the top rung repeating, a couple
  // rolls for a child every other phase; without this they would have one a
  // year, every year, which is not a village but a warren. A gestation's
  // length again, which puts births roughly two world-years apart.
  const recent = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM events
      WHERE type = 'Born' AND actor_id = ? AND tick > ?`,
    mother.id,
    tick - GESTATION_PHASES,
  );
  if (recent && recent.n > 0) return null;

  const youth = clamp01(1 - Math.max(0, mother.age - 32) / 16);
  const health = clamp01(0.4 + (mother.condition + father.condition) * 0.35);
  const fed = clamp01(1 - (mother.needs.hunger ?? 0));
  const p = 0.16 * youth * health * fed;
  if (!rng.chance(p)) return null;
  return {
    kind: 'conception',
    motherId: mother.id,
    fatherId: father.id,
    dueTick: tick + GESTATION_PHASES,
  };
}

// ---------------------------------------------------------------------------
// What the world may offer, and to whom
// ---------------------------------------------------------------------------

/**
 * The rung these two could attempt next, and whether the world is allowed to
 * put it in front of them on its own initiative.
 *
 * `offered` is the same for everybody - a human, an external mind and a native
 * are shown the identical room. `worldMayAct` goes false the moment either side
 * brought its own cognition, and that is the whole of the external-mind rule
 * expressed as one boolean.
 */
export function nextRung(
  db: DB,
  a: Character,
  b: Character,
  tick: number,
): {
  offered: Exclude<Rung, 'none'> | null;
  /**
   * The rung this was ABOUT, offered or not.
   *
   * Without it a refusal is anonymous, and the only thing a caller could do
   * with one was drop it - which is what perception did. A player two phases
   * short of a kiss was shown no kiss, no reason, and nothing but `flirt`,
   * the one rung offered unconditionally; so a courtship that was going
   * perfectly read as one that had stalled. The block is not the problem.
   * Saying nothing about it is.
   */
  considered: Exclude<Rung, 'none'> | null;
  reasonKey: string;
  worldMayAct: boolean;
} {
  const worldMayAct = mayWorldInitiate(a) && mayWorldInitiate(b);
  if (!isAdult(a) || !isAdult(b)) {
    return { offered: null, considered: null, reasonKey: 'bond.block.notAdult', worldMayAct: false };
  }
  if (a.id === b.id || kinOf(db, a.id).includes(b.id)) {
    return { offered: null, considered: null, reasonKey: 'bond.block.kin', worldMayAct: false };
  }
  if (!romanticallyCompatible(a, b)) {
    return { offered: null, considered: null, reasonKey: 'bond.block.notDrawn', worldMayAct: false };
  }
  const state = rungState(db, a.id, b.id);
  // THE TOP RUNG REPEATS. Two people who have been intimate are not finished
  // with each other; they are a couple. Returning `bond.block.top` here gave
  // every pair in the world exactly one night, ever - measured at 0.11
  // children per couple per lifetime against the 2.1 a village needs to
  // replace itself - and in ten runs on five seeds nobody was ever born.
  const idx = Math.min(rungOrder(state.reached) + 1, RUNGS.length - 1);
  const next = RUNGS[idx] as Exclude<Rung, 'none'>;
  const rule = RUNG_RULES[next];
  if (rule.after !== 'none' && tick - state.sinceTick < rule.minPhasesSince) {
    return { offered: null, considered: next, reasonKey: 'bond.block.tooFast', worldMayAct };
  }
  return { offered: next, considered: next, reasonKey: `bond.offer.${next}`, worldMayAct };
}
