// NATURE - an initial condition, not a destiny.
//
// What a player picks on the way in is NOT a class, a profession or a role.
// It is a disposition: a handful of sensitivities that decide how strongly
// this person registers what happens to them.
//
//   IDENTITY IS EARNED THROUGH BEHAVIOUR
//   not
//   IDENTITY IS SELECTED DURING REGISTRATION
//
// You do not begin as a merchant. You become one by trading, keeping contracts
// and building a name for it, and the world starts calling you that because of
// what you did. Nothing in this file may shortcut that.
//
// Two rules keep this honest:
//
//  1. Sensitivities point INWARD. They govern how *your own* feelings move,
//     never how other people read you. A disposition that made everyone like
//     you more would be a buff wearing a personality as a costume. How others
//     see you comes from what you actually do.
//
//  2. Every disposition costs something. Opening quickly means being hurt
//     more. Committing hard means finding it difficult to walk away from
//     something bad. There is no strictly better card on the table.
//
// Sensitivities are an initial condition and are expected to drift with
// experience. Nothing here is permanent.

export const SENSITIVITIES = [
  'socialOpenness',
  'trustSensitivity',
  'lossAversion',
  'commitmentStrength',
  'statusSensitivity',
  'riskTolerance',
  'curiosity',
] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

/** All values 0..1, where 0.5 is unremarkable. */
export type Sensitivities = Record<Sensitivity, number>;

export const NEUTRAL: Sensitivities = {
  socialOpenness: 0.5,
  trustSensitivity: 0.5,
  lossAversion: 0.5,
  commitmentStrength: 0.5,
  statusSensitivity: 0.5,
  riskTolerance: 0.5,
  curiosity: 0.5,
};

/**
 * Which sensitivities do real mechanical work for a HUMAN player, and which
 * only matter for a mind this repository thinks for.
 *
 * A human decides for themselves, so anything that exists purely to score
 * candidate actions does nothing for them. Being straight about that is the
 * point: we are not inventing mechanics so the registration screen has six
 * cards on it.
 *
 *  - socialOpenness, trustSensitivity, lossAversion, commitmentStrength and
 *    statusSensitivity DO apply to a human. The world still moves their
 *    feelings for them - a gift, a betrayal, a debt forgiven - and those
 *    feelings gate what the world tells them about people and whether bonds
 *    can form at all.
 *  - riskTolerance and curiosity are NATIVE-ONLY. They feed utility scoring.
 *    For a human they are flavour text, and are marked as such in the UI
 *    rather than quietly pretending to matter.
 */
export const HUMAN_EFFECTIVE: Sensitivity[] = [
  'socialOpenness',
  'trustSensitivity',
  'lossAversion',
  'commitmentStrength',
  'statusSensitivity',
];

export const NATIVE_ONLY: Sensitivity[] = ['riskTolerance', 'curiosity'];

export type Nature = {
  id: string;
  /** Translation keys; the wording lives in the locale files. */
  nameKey: string;
  blurbKey: string;
  sensitivities: Sensitivities;
  /**
   * A slight tilt on starting motivation weights. Deliberately small - enough
   * to give a native inhabitant a leaning, never enough to decide a life.
   */
  motivationTilt: Record<string, number>;
};

export const NATURES: Nature[] = [
  {
    id: 'warm',
    nameKey: 'nat.warm',
    blurbKey: 'nat.warm.blurb',
    sensitivities: {
      socialOpenness: 0.85,
      trustSensitivity: 0.75,
      lossAversion: 0.7,
      commitmentStrength: 0.55,
      statusSensitivity: 0.4,
      riskTolerance: 0.55,
      curiosity: 0.55,
    },
    motivationTilt: { KIN: 0.06, INTIMACY: 0.06 },
  },
  {
    id: 'guarded',
    nameKey: 'nat.guarded',
    blurbKey: 'nat.guarded.blurb',
    sensitivities: {
      socialOpenness: 0.25,
      trustSensitivity: 0.4,
      lossAversion: 0.55,
      commitmentStrength: 0.7,
      statusSensitivity: 0.45,
      riskTolerance: 0.35,
      curiosity: 0.45,
    },
    motivationTilt: { SURVIVAL: 0.06, LEGACY: 0.04 },
  },
  {
    id: 'ambitious',
    nameKey: 'nat.ambitious',
    blurbKey: 'nat.ambitious.blurb',
    sensitivities: {
      socialOpenness: 0.55,
      trustSensitivity: 0.5,
      lossAversion: 0.6,
      commitmentStrength: 0.4,
      statusSensitivity: 0.85,
      riskTolerance: 0.7,
      curiosity: 0.6,
    },
    motivationTilt: { STATUS: 0.07, POWER: 0.05 },
  },
  {
    id: 'devoted',
    nameKey: 'nat.devoted',
    blurbKey: 'nat.devoted.blurb',
    sensitivities: {
      socialOpenness: 0.6,
      trustSensitivity: 0.6,
      lossAversion: 0.55,
      commitmentStrength: 0.9,
      statusSensitivity: 0.35,
      riskTolerance: 0.4,
      curiosity: 0.4,
    },
    motivationTilt: { KIN: 0.07, FAITH: 0.05 },
  },
  {
    id: 'pragmatic',
    nameKey: 'nat.pragmatic',
    blurbKey: 'nat.pragmatic.blurb',
    sensitivities: {
      socialOpenness: 0.45,
      trustSensitivity: 0.45,
      lossAversion: 0.45,
      commitmentStrength: 0.35,
      statusSensitivity: 0.55,
      riskTolerance: 0.6,
      curiosity: 0.5,
    },
    motivationTilt: { WEALTH: 0.06, SURVIVAL: 0.04 },
  },
  {
    id: 'watchful',
    nameKey: 'nat.watchful',
    blurbKey: 'nat.watchful.blurb',
    sensitivities: {
      socialOpenness: 0.35,
      trustSensitivity: 0.35,
      lossAversion: 0.65,
      commitmentStrength: 0.5,
      statusSensitivity: 0.5,
      riskTolerance: 0.45,
      curiosity: 0.75,
    },
    motivationTilt: { LEGACY: 0.05, SURVIVAL: 0.04 },
  },
];

/**
 * The disposition of a mind that brought its own. An external inhabitant -
 * Noir, somebody else's agent - already has an identity, a memory and a
 * personality of its own. Assigning it "warm" would flatten all of that into
 * a card from our registration screen.
 *
 * The world gives it a body and a profile. It keeps its own psychology.
 * Sensitivities are neutral because the world is not modelling this mind; it
 * is only holding the parts a body needs.
 */
export const OWN_NATURE: Nature = {
  id: 'own',
  nameKey: 'nat.own',
  blurbKey: 'nat.own.blurb',
  sensitivities: { ...NEUTRAL },
  motivationTilt: {},
};

export const NATURE_BY_ID = new Map<string, Nature>(
  [...NATURES, OWN_NATURE].map((n) => [n.id, n]),
);

export function natureOrNull(id: string | null | undefined): Nature | null {
  if (!id) return null;
  return NATURE_BY_ID.get(id) ?? null;
}

/**
 * Scale a feeling change by the sensitivities of the person doing the feeling.
 * Applied to the OWNER of the relationship row, never to whoever acted - see
 * the header. Loss aversion applies only to changes for the worse, which is
 * what makes an open nature genuinely costly rather than free upside.
 */
export function sensitivityScale(s: Sensitivities, dim: string, delta: number): number {
  let k = 1;
  switch (dim) {
    case 'familiarity':
      k = 0.5 + s.socialOpenness;
      break;
    case 'trust':
      k = 0.5 + s.trustSensitivity;
      break;
    case 'obligation':
      k = 0.5 + s.commitmentStrength;
      break;
    case 'respect':
      k = 0.5 + s.statusSensitivity;
      break;
    case 'affection':
    case 'desire':
      k = 0.6 + s.socialOpenness * 0.8;
      break;
    default:
      k = 1;
  }
  // What hurts, hurts more for some people than others.
  if (delta < 0) k *= 0.7 + s.lossAversion * 0.6;
  return k;
}

/** Native cognition turns this into how boldly a character will act. */
export function riskAversionFrom(s: Sensitivities): number {
  return Math.max(0.05, Math.min(0.95, 1 - s.riskTolerance));
}

/** A bond resists change in proportion to how strongly its holder commits. */
export function bondInertiaFrom(s: Sensitivities): number {
  return 0.3 + s.commitmentStrength * 0.5;
}
