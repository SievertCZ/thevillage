// Domain types for the world.
//
// NOTE: Node runs this via type-stripping, so only "erasable" syntax is
// allowed. No `enum`, `namespace`, decorators or parameter properties.
// We use `as const` objects plus derived union types instead.
//
// PROJECT INVARIANT: World owns reality. Agents own experience.

export type ID = string;

// ---------------------------------------------------------------------------
// Localisation
// ---------------------------------------------------------------------------

export const LOCALES = ['en', 'cs'] as const;
export type Locale = (typeof LOCALES)[number];

/**
 * Nothing in the engine stores rendered prose. Events carry a translation key
 * plus parameters; the presentation layer renders them per locale. Adding a
 * language must never require touching the simulation.
 */
export type LocalizedText = { key: string; params: Record<string, string | number> };

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/**
 * Days in a game year. It lives here rather than in `survival.ts` because it is
 * a fact about the calendar, not about hunger - and because leaving it there
 * made survival -> granary -> seasons -> survival a cycle the moment an estate
 * needed to reach the common store. A constant that everything reads belongs
 * where nothing has to import a system to get it.
 */
export const DAYS_PER_YEAR = 22;

/**
 * The year the world begins in. One run is a century, 1414-1514 (the owner,
 * 2026-09-01): Lipany at tick 1 760 is the first great payoff, not the end.
 * A date on the world is this plus how many years the clock has turned - the
 * whole calendar, in one line beside the constant it depends on.
 */
export const FOUNDING_YEAR_AD = 1414;

export const PHASES = ['dawn', 'noon', 'dusk', 'night'] as const;
export type Phase = (typeof PHASES)[number];

export type WorldTime = {
  tick: number; // global phase counter since world creation
  day: number; // 1-based world day, counted from the founding and never reset
  dayOfYear: number; // 1-based day within the current year
  year: number; // anno Domini
  phase: Phase;
};

// ---------------------------------------------------------------------------
// Goods and economy
// ---------------------------------------------------------------------------

export const GOODS = [
  'grain',
  'flour',
  'bread',
  'wood',
  'ore',
  'iron',
  'tools',
  'ale',
  'flowers',
  'book',
  // Things that decide a fight. A kitchen knife is the great leveller: it does
  // not make its holder stronger, it makes them lethal.
  'knife',
  'armour',
  // WATER AND STONE.
  //
  // Bread was being baked out of flour and firewood alone, which is not how
  // bread works and, more to the point, gave nobody any reason to go anywhere.
  // Water has to be drawn from a well or the stream and CARRIED, so a bakery
  // is now a place that depends on somebody making a journey - and a journey
  // is where people meet each other.
  //
  // Stone is what a building actually rises on. A village that can buy a mill
  // into existence with coin alone has no reason to quarry anything.
  'water',
  'stone',
  // MEAT, AND THE BEAST IT COMES FROM.
  //
  // A second food, but not a second field: `livestock` is a live animal kept in
  // the `livestock` table rather than in a sack, and it is here as a good only
  // so that one can be bought, sold, inherited and stolen like anything else.
  // Meat is three day-meals against bread's two, and dearer per day than bread
  // - which the constitution requires, since bread must stay the cheapest way
  // to stay alive.
  'meat',
  'livestock',
] as const;
export type Good = (typeof GOODS)[number];

/** Coin is money, not a good: it is not stored in the granary. */
export type Coin = number;

export const FACILITY_KINDS = [
  'farm',
  'mill',
  'bakery',
  'smithy',
  'mine',
  'forest',
  'tavern',
  'granary',
  'church',
  'manor',
  'square',
  'cafe',
  'library',
  'park',
  'house',
  // A HOUSE WHERE COMPANY IS PAID FOR.
  //
  // An ordinary business with an owner, staff, prices, running costs and a
  // reputation - and, because people drink there and say things they would not
  // say in the square, the best place in the village to hear something. Its
  // standing is deliberately divided: half the village would not be seen going
  // in, and the other half knows more than the town hall does.
  'brothel',
  // Where the water comes from. Not decoration: without it the bakery does not
  // bake, and somebody has to walk here with a bucket.
  'well',
  'quarry',
  // Grass. It grows for half the year and is worthless the rest of it, which is
  // the entire reason a beast is a store rather than a crop.
  'pasture',
  // A ROOM THE WORLD IS NOT WATCHING.
  //
  // The whole design rests on being somewhere being a PUBLIC fact - you are
  // seen, your work is witnessed, what you do lands in somebody's memory and
  // travels. A retreat is the single exception, and it is an exception about
  // perception only: hunger, coin, ageing and the seasons all still apply. It
  // is bought with real stone somebody quarried, it needs keeping up, and it
  // can be lost. It is not a room outside the world.
  'retreat',
] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];

export type Place = {
  id: ID;
  /** Place names are proper nouns and are NOT translated. */
  name: string;
  kind: FacilityKind;
  /** Which settlement it belongs to. Travel is free within one. */
  region: string;
  ownerId: ID | null;
  /** Share of output the owner takes from other people's labour (0..1). */
  toll: number;
  workSlots: number;
  /** How far it has been improved. Output scales with it. */
  level: number;
};

export type Route = { from: ID; to: ID; phases: number };

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const MINDS = ['native', 'human', 'external'] as const;
/**
 * Who supplies this inhabitant's cognition. ALWAYS publicly visible (ADR-0004).
 *
 *  native   - cognition supplied by this repository (utility engine + optional LLM)
 *  human    - cognition supplied by a person through a browser client
 *  external - cognition supplied by a foreign system (Noir/ATLAS, someone
 *             else's agent). The world does not know or care HOW it decided.
 *             It only receives an intent. See ADR-0006.
 *
 * Note the deliberate split from `nature`: `mind` is WHO DECIDES, `nature` is
 * an initial disposition. They were briefly the same word, which was a bad
 * idea - see ADR-0011.
 */
export type Mind = (typeof MINDS)[number];

export const TIERS = [0, 1, 2, 3] as const;
export type Tier = (typeof TIERS)[number];

export const MOTIVATIONS = [
  'SURVIVAL',
  'WEALTH',
  'POWER',
  'KIN',
  'STATUS',
  'FAITH',
  'VENGEANCE',
  'LEGACY',
  'INTIMACY',
] as const;
export type Motivation = (typeof MOTIVATIONS)[number];

export const NEEDS = ['hunger', 'coin', 'safety', 'standing', 'belonging', 'intimacy'] as const;
export type Need = (typeof NEEDS)[number];

export const OFFICES = ['bailiff', 'priest', 'miller', 'baker', 'none'] as const;
export type Office = (typeof OFFICES)[number];

export const GENDERS = ['f', 'm', 'x'] as const;
export type Gender = (typeof GENDERS)[number];

export type Character = {
  id: ID;
  /** Personal names are proper nouns and are NOT translated. */
  name: string;
  mind: Mind;
  tier: Tier;
  /** Account that controls this character, if any. Never exposed in-world. */
  accountId: ID | null;
  /**
   * Initial disposition, not a role. `own` means the mind brought its own
   * psychology and the world does not model it. See `src/core/nature.ts`.
   */
  nature: string;
  /** How strongly this person registers what happens to them. Drifts. */
  sensitivities: Record<string, number>;
  gender: Gender;
  /** Which genders this character can form romantic bonds with. */
  attractedTo: Gender[];
  houseId: ID | null;
  age: number;
  /** Physical condition 0..1: built by work, capped by age. */
  condition: number;
  /** Days of food in them. Negative counts days since it ran out; -7 kills. */
  foodDays: number;
  alive: boolean;
  diedTick: number | null;
  deathCause: string | null;
  placeId: ID;
  coin: Coin;
  office: Office;
  /** Motivation weights, normalised to sum 1. */
  motivation: Record<Motivation, number>;
  /** Current need deficits: 0 = satisfied, 1 = critical. */
  needs: Record<Need, number>;
  riskAversion: number; // 0..1
  /**
   * Attention is NOT an abstract cap on thinking. It is a consequence of
   * physics: every act has a duration, travel costs phases, characters sleep
   * and nobody is in two places at once. `busyUntilTick` is the only real
   * limit. See ADR-0003.
   */
  busyUntilTick: number;
  busyWith: string | null;
  /**
   * Soft rate limit EXCLUSIVELY against protocol abuse by an external client
   * (a loop firing a thousand intents a second). Not a game mechanic; native
   * inhabitants are constrained by time, not by this.
   */
  intentQuota: number;
  /** Public reputation 0..1, slow to heal. */
  standing: number;
  visualIdentityId: ID | null;
  controllerToken: string | null;
  /** When a human is offline their estate acts on standing orders. */
  stewardMode: boolean;
};

export type House = { id: ID; name: string; headId: ID | null; coin: Coin };

export type Inventory = { ownerId: ID; good: Good; qty: number };

// ---------------------------------------------------------------------------
// Relationships: the objective bond vs the subjective feeling
// ---------------------------------------------------------------------------

/**
 * A BOND is a social fact owned by the world: who is married to whom, who is
 * whose child. It is symmetric, public (mostly) and the same for every
 * observer.
 *
 * A FEELING is owned by the agent: what *I* think of you. It is asymmetric and
 * nobody else can read it. Two spouses share a bond and may hold completely
 * opposite feelings about it.
 */
export const BOND_KINDS = [
  'parent', // a is parent of b
  'sibling',
  'spouse',
  'betrothed',
  'lover',
  'companion', // close platonic tie
  'mentor', // a mentors b
  'patron', // a is patron of b
  'rival',
  'enemy',
] as const;
export type BondKind = (typeof BOND_KINDS)[number];

export type Bond = {
  id: ID;
  kind: BondKind;
  /** For asymmetric kinds (parent, mentor, patron) `aId` is the senior side. */
  aId: ID;
  bId: ID;
  /** How strong/formal the tie is, 0..1. */
  strength: number;
  since: number;
  until: number | null;
  /** Is the bond publicly known? A secret affair is a bond nobody has observed. */
  publicKnowledge: boolean;
};

export const REL_DIMS = [
  'trust', // will they keep their word
  'affection', // do I like them
  'respect', // do I rate their competence and standing
  'fear', // can they hurt me
  'obligation', // do I owe them
  'rivalry', // are we competing
  'desire', // romantic pull
  'familiarity', // how well do I know them at all
] as const;
export type RelDim = (typeof REL_DIMS)[number];

/**
 * Asymmetric by construction: there is no relationship(A,B), only A's view of B
 * and B's view of A. `familiarity` gates intimacy - you cannot confide in,
 * court or marry someone you barely know.
 */
export type Relationship = {
  fromId: ID;
  toId: ID;
  dims: Record<RelDim, number>; // trust..rivalry in -1..1, familiarity/desire in 0..1
  /** Which event last moved each dimension - answers "why don't they trust me". */
  lastCause: Partial<Record<RelDim, ID>>;
  /** Rolling summary read by an optional LLM instead of raw numbers. */
  digest: string;
  interactions: number;
  lastInteractionTick: number;
  updatedTick: number;
};

/** Social register of an utterance. Politeness is a real input, not flavour. */
export const REGISTERS = ['rude', 'plain', 'polite', 'warm', 'intimate'] as const;
export type Register = (typeof REGISTERS)[number];

// ---------------------------------------------------------------------------
// Truth vs belief
// ---------------------------------------------------------------------------

export const PROPOSITION_KINDS = [
  'owns',
  'has_stock',
  'price',
  'located',
  'stole',
  'killed',
  'lied_to',
  'owes',
  'allied',
  'hostile',
  'wants_office',
  'starving',
  'took_bribe',
  'courting', // a is courting b
  'unfaithful',
  // Who works for whom. A social fact like any other: it can be witnessed,
  // repeated, misremembered and lied about, rather than only being true.
  'works_for',
  // Somebody quietly taking a share of what they produced for another.
  'skimmed',
] as const;
export type PropositionKind = (typeof PROPOSITION_KINDS)[number];

export type Proposition = {
  id: ID;
  kind: PropositionKind;
  subject: ID;
  object: string | null;
};

export const BELIEF_SOURCES = ['witnessed', 'told', 'inferred', 'rumor', 'seeded'] as const;
export type BeliefSource = (typeof BELIEF_SOURCES)[number];

/**
 * Numeric beliefs are held as a RANGE, never an exact figure. Observation and
 * enquiry narrow the range - that is what makes information a resource.
 */
export type Belief = {
  characterId: ID;
  propositionId: ID;
  value: number;
  error: number;
  confidence: number;
  source: BeliefSource;
  sourceCharacterId: ID | null;
  /** Mouths between this belief and whoever saw the thing. 0 = you did. */
  hops: number;
  updatedTick: number;
};

/** A statement travelling through the world. May be true or false. */
export type Claim = {
  id: ID;
  propositionId: ID;
  value: number;
  assertedBy: ID;
  /** Who the speaker had it from. Null when they saw it themselves. */
  heardFrom: ID | null;
  /** How sure the speaker was as they said it - not how sure the hearer became. */
  confidence: number;
  /** True when the speaker asserts something they do not themselves believe. */
  deceptive: boolean;
  hops: number;
  createdTick: number;
};

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

export const MEMORY_KINDS = [
  'EVENT',
  'RELATIONSHIP',
  'KNOWLEDGE',
  'PROMISE',
  'TRAUMA',
  'DEBT',
  'SECRET',
  'RUMOR',
  'BELIEF',
  'INHERITED',
  'AFFECTION',
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export type Memory = {
  id: ID;
  characterId: ID;
  kind: MemoryKind;
  subjectIds: ID[];
  /** Stored as a translation key + params, never as rendered prose. */
  textKey: string;
  textParams: Record<string, string | number>;
  salience: number;
  emotion: number; // -1..1
  certainty: number;
  source: BeliefSource;
  eventId: ID | null;
  createdTick: number;
  /** Memories are never deleted, only faded. See ADR-0005. */
  faded: boolean;
};

// ---------------------------------------------------------------------------
// Goals and plans
// ---------------------------------------------------------------------------

export type Goal = {
  id: ID;
  characterId: ID;
  motivation: Motivation;
  kind: string;
  targetId: ID | null;
  urgency: number;
  secrecy: number;
  status: 'active' | 'achieved' | 'abandoned' | 'blocked';
  createdTick: number;
};

// ---------------------------------------------------------------------------
// Actions and events
// ---------------------------------------------------------------------------

/** An intent is PROPOSED by a mind; the world validates it and may refuse. */
export type ActionIntent = {
  id: ID;
  actorId: ID;
  type: string;
  params: Record<string, string | number>;
  justification: Justification;
  tick: number;
};

/**
 * Why the act happened. Written AT THE MOMENT of decision, never reconstructed
 * afterwards - otherwise a language model invents the causal chain.
 *
 * For native inhabitants the world holds direct references to their goals,
 * beliefs and memories (same database). For external beings the world does NOT
 * copy their memory - it holds opaque references into their own system. Audit
 * can then join both perspectives without merging the two memories. ADR-0006.
 */
export type Justification = {
  goalId: ID | null;
  beliefIds: string[];
  memoryIds: ID[];
  score: number;
  alternatives: { type: string; score: number }[];
  decidedBy: 'utility' | 'llm' | 'human' | 'external';
  externalReasonRefs: { source: string; refs: string[] } | null;
  /**
   * Events this act is a direct response to - a hunger pang, a price rise, a
   * harvest. Without these, need-driven acts have no causal parent at all and
   * "why did this happen" can only answer for socially-motivated acts.
   */
  causeEventIds: string[];
};

export const VISIBILITY = ['private', 'local', 'public', 'institutional'] as const;
export type Visibility = (typeof VISIBILITY)[number];

export type WorldEvent = {
  id: ID;
  tick: number;
  type: string;
  placeId: ID | null;
  actorId: ID | null;
  targetId: ID | null;
  payload: Record<string, unknown>;
  visibility: Visibility;
  /** Computed deterministically, never set by a language model. */
  salience: number;
  /** True = a process of the world (harvest, price, death by age). */
  process: boolean;
  textKey: string;
  textParams: Record<string, string | number>;
};

export const CAUSAL_EDGES = [
  'motivated_by',
  'enabled_by',
  'triggered_by',
  'informed_by',
  'obliged_by',
  'prevented_by',
] as const;
export type CausalEdgeKind = (typeof CAUSAL_EDGES)[number];

export type CausalEdge = { childId: ID; parentId: ID; kind: CausalEdgeKind; weight: number };

export type Contract = {
  id: ID;
  kind: 'loan' | 'lease' | 'tribute';
  creditorId: ID;
  debtorId: ID;
  principal: number;
  dueTick: number;
  collateralPlaceId: ID | null;
  status: 'active' | 'repaid' | 'defaulted' | 'seized' | 'forgiven';
};

// ---------------------------------------------------------------------------
// Perception - the only thing an agent ever receives about the world
// ---------------------------------------------------------------------------

export type Observation = {
  tick: number;
  time: WorldTime;
  characterId: ID;
  /** The scene in words. Never the internal state of other characters. */
  narration: LocalizedText[];
  place: { id: ID; name: string; kind: FacilityKind };
  present: {
    id: ID;
    name: string;
    mind: Mind;
    office: Office;
    /** Only what this observer subjectively knows, never raw numbers. */
    impression: string | null;
    bond: BondKind | null;
  }[];
  exits: { placeId: ID; name: string; phases: number }[];
  /** What can be done right now. The server is the authority, not the prompt. */
  /**
   * What can be done right now. A verb that is CLOSED is still listed, with the
   * reason it is closed - because a list that silently omits things teaches a
   * player that the world is arbitrary. The server is the authority on both.
   */
  available: {
    type: string;
    params: string[];
    hintKey: string;
    /** Phases it costs. A game prices an act before it is chosen, not after. */
    duration: number;
    blocked?: boolean;
    blockedReasonKey?: string;
  }[];
  heard: { fromId: ID; fromName: string; text: string; register: Register; claimId: ID | null }[];
  events: { id: ID; type: string; text: LocalizedText; actorId: ID | null }[];
  self: {
    coin: Coin;
    needs: Record<Need, number>;
    inventory: Partial<Record<Good, number>>;
    standing: number;
    busyUntilTick: number;
  };
};

export type VisualIdentity = {
  id: ID;
  characterId: ID;
  revision: number;
  seed: number;
  prompt: string;
  negativePrompt: string;
  ageBand: string;
  permanentFeatures: string[];
  clothingStyle: string;
  anchorImages: string[];
  embedding: number[] | null;
  workflowVersion: string;
  status: 'pending' | 'ready' | 'failed';
  createdTick: number;
};
