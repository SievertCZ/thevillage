// ACTION GRAMMAR - the shared language of every inhabitant.
//
// The world cannot tell, and must not be able to tell, whether an intent came
// from a person clicking, a native inhabitant's utility function, or half an
// hour of deliberation by an external mind. It accepts the same acts from all
// of them, under the same preconditions.
//
// The set is CLOSED and versioned. Nothing outside it can happen in the world,
// which is also the anti-hallucination backbone: a model does not emit prose,
// it emits an intent from this list, and the world validates and may refuse it.

import type { ID, Visibility } from '../core/types.ts';

export type ParamKind = 'character' | 'place' | 'good' | 'number' | 'text' | 'contract' | 'register';

export type ParamSpec = { name: string; kind: ParamKind; optional?: boolean };

export type ActionDef = {
  type: string;
  /**
   * Phases the act consumes.
   *
   * THE RULE: duration is HOW LONG THE THING ACTUALLY TAKES, never how
   * important it is. A phase is six hours. Working a field, sleeping, sitting
   * and waiting - those are phases. Walking across a village, saying something,
   * handing somebody bread, buying a loaf: those are moments, and charging a
   * phase for them means a player does one thing and then stares at a locked
   * screen until evening.
   *
   * Weight is handled everywhere else instead: salience, standing, what it
   * costs you in coin, and what the other person will remember. A threat is a
   * grave thing that takes four seconds, and the world should model both facts
   * rather than confusing them.
   *
   *   0  a moment      - speech, gifts, a purchase, crossing the square
   *   1  half a day    - a shift of labour, gathering, sleeping, lying in wait
   *   2+ longer still  - teaching, a seizure, distributing stores
   *   4  a whole day   - founding something that outlives you
   */
  duration: number;
  params: ParamSpec[];
  visibility: Visibility;
  /** Input to the deterministic salience calculation. */
  weight: number;
  requiresCoPresence: boolean;
  /** Translation key; the hint text itself lives in the locale files. */
  hintKey: string;
  group: 'physical' | 'economic' | 'social' | 'institutional' | 'creative';
};

const C = (name: string, optional = false): ParamSpec => ({ name, kind: 'character', optional });
const P = (name: string, optional = false): ParamSpec => ({ name, kind: 'place', optional });
const G = (name: string, optional = false): ParamSpec => ({ name, kind: 'good', optional });
const N = (name: string, optional = false): ParamSpec => ({ name, kind: 'number', optional });
const T = (name: string, optional = false): ParamSpec => ({ name, kind: 'text', optional });
const K = (name: string, optional = false): ParamSpec => ({ name, kind: 'contract', optional });
const R = (name: string, optional = true): ParamSpec => ({ name, kind: 'register', optional });

export const ACTIONS: ActionDef[] = [
  // physical
  // Duration 0 here because the cost of a journey is a property of the ROUTE,
  // not of the verb. The handler charges `phases - 1`, so crossing the village
  // is a walk and a journey to the next valley is not.
  { type: 'move', duration: 0, params: [P('to')], visibility: 'local', weight: 0.02, requiresCoPresence: false, hintKey: 'act.move', group: 'physical' },
  { type: 'wait', duration: 1, params: [], visibility: 'private', weight: 0.01, requiresCoPresence: false, hintKey: 'act.wait', group: 'physical' },
  { type: 'rest', duration: 1, params: [], visibility: 'private', weight: 0.01, requiresCoPresence: false, hintKey: 'act.rest', group: 'physical' },
  // Buying comfort: end a rest early for coin. The coin is real and goes to
  // whoever keeps the roof (or the parish when nobody does) - a sink, not a
  // cheat: the effect was already paid for, this buys back the TIME.
  { type: 'hasten', duration: 0, params: [], visibility: 'private', weight: 0.05, requiresCoPresence: false, hintKey: 'act.hasten', group: 'physical' },
  { type: 'eat', duration: 0, params: [G('good', true)], visibility: 'private', weight: 0.02, requiresCoPresence: false, hintKey: 'act.eat', group: 'physical' },
  { type: 'work', duration: 1, params: [], visibility: 'local', weight: 0.05, requiresCoPresence: false, hintKey: 'act.work', group: 'physical' },
  { type: 'gather', duration: 1, params: [], visibility: 'local', weight: 0.04, requiresCoPresence: false, hintKey: 'act.gather', group: 'physical' },
  // A shift with the herd. Not a variant of `work`: a beast is not a facility
  // with a recipe, it is a life that has to be watered whether or not anybody
  // feels like producing anything today.
  { type: 'tend', duration: 1, params: [], visibility: 'local', weight: 0.2, requiresCoPresence: false, hintKey: 'act.tend', group: 'physical' },
  // Public on purpose. Killing a beast is the largest thing most households do
  // in a year and the whole village hears about it.
  { type: 'slaughter', duration: 1, params: [T('beast')], visibility: 'public', weight: 0.5, requiresCoPresence: false, hintKey: 'act.slaughter', group: 'physical' },

  // economic
  { type: 'buy', duration: 0, params: [G('good'), N('qty')], visibility: 'local', weight: 0.08, requiresCoPresence: false, hintKey: 'act.buy', group: 'economic' },
  { type: 'sell', duration: 0, params: [G('good'), N('qty')], visibility: 'local', weight: 0.08, requiresCoPresence: false, hintKey: 'act.sell', group: 'economic' },
  { type: 'give', duration: 0, params: [C('to'), G('good', true), N('qty', true), N('coin', true)], visibility: 'local', weight: 0.3, requiresCoPresence: true, hintKey: 'act.give', group: 'economic' },
  { type: 'gift', duration: 0, params: [C('to'), G('good', true), N('qty', true), N('coin', true)], visibility: 'local', weight: 0.35, requiresCoPresence: true, hintKey: 'act.gift', group: 'social' },
  { type: 'steal', duration: 1, params: [G('good'), N('qty')], visibility: 'private', weight: 0.55, requiresCoPresence: false, hintKey: 'act.steal', group: 'economic' },
  { type: 'set_price', duration: 0, params: [G('good'), N('price')], visibility: 'public', weight: 0.35, requiresCoPresence: false, hintKey: 'act.set_price', group: 'economic' },
  { type: 'lend', duration: 0, params: [C('to'), N('coin'), N('days', true)], visibility: 'local', weight: 0.45, requiresCoPresence: true, hintKey: 'act.lend', group: 'economic' },
  { type: 'repay', duration: 0, params: [K('contract')], visibility: 'local', weight: 0.3, requiresCoPresence: false, hintKey: 'act.repay', group: 'economic' },
  { type: 'demand_repayment', duration: 0, params: [K('contract')], visibility: 'local', weight: 0.4, requiresCoPresence: true, hintKey: 'act.demand_repayment', group: 'economic' },
  { type: 'seize_collateral', duration: 2, params: [K('contract')], visibility: 'public', weight: 0.85, requiresCoPresence: false, hintKey: 'act.seize_collateral', group: 'economic' },
  { type: 'forgive_debt', duration: 0, params: [K('contract')], visibility: 'public', weight: 0.6, requiresCoPresence: false, hintKey: 'act.forgive_debt', group: 'economic' },

  // employment. All moments: the offer, the walkout and the dismissal are said
  // in a breath - what takes half a day is the SHIFT that follows, and that is
  // `work`. Paying out is counting coin into hands, not an afternoon's labour.
  { type: 'hire', duration: 0, params: [C('to'), N('wage')], visibility: 'local', weight: 0.45, requiresCoPresence: true, hintKey: 'act.hire', group: 'economic' },
  { type: 'dismiss', duration: 0, params: [C('to')], visibility: 'local', weight: 0.5, requiresCoPresence: false, hintKey: 'act.dismiss', group: 'economic' },
  { type: 'quit', duration: 0, params: [], visibility: 'local', weight: 0.45, requiresCoPresence: false, hintKey: 'act.quit', group: 'economic' },
  { type: 'pay_wages', duration: 0, params: [], visibility: 'local', weight: 0.25, requiresCoPresence: false, hintKey: 'act.pay_wages', group: 'economic' },

  // social
  { type: 'speak', duration: 0, params: [C('to'), T('text', true), R('register')], visibility: 'local', weight: 0.15, requiresCoPresence: true, hintKey: 'act.speak', group: 'social' },
  { type: 'ask_about', duration: 0, params: [C('to'), T('subject')], visibility: 'local', weight: 0.12, requiresCoPresence: true, hintKey: 'act.ask_about', group: 'social' },
  // Answering something that was done to you. The one verb in the grammar
  // whose main effect is on the SPEAKER's own feelings, and it exists because
  // without it a relationship could only ever move one way: villagers could
  // come to adore a player who had no way of coming to feel anything back, so
  // the bond ladder was mathematically unreachable by a human being.
  { type: 'respond', duration: 0, params: [C('to'), T('stance'), T('text', true)], visibility: 'local', weight: 0.2, requiresCoPresence: true, hintKey: 'act.respond', group: 'social' },
  { type: 'comfort', duration: 0, params: [C('to')], visibility: 'local', weight: 0.2, requiresCoPresence: true, hintKey: 'act.comfort', group: 'social' },
  // THE LADDER.
  //
  // flirt -> court -> kiss -> intimacy. Every rung needs two adults and the
  // willingness of BOTH, checked at the moment, out of feelings that were
  // earned by things that actually happened. A rung cannot be bought, skipped,
  // or forced by a score, and the world never assigns any of it to a mind that
  // brought its own - it offers the room and never the inclination.
  // Providing for a child born outside a marriage. Two verbs because they are
  // two different lives: a little every month for twelve years, or the whole
  // sum at once and done with it. The rich take the second and the poor cannot,
  // which is the point rather than an imbalance.
  // WHAT THE PARISH DOES WITH WHAT THE DEAD LEFT.
  //
  // A man with no family leaves his estate to the common purse, and then
  // somebody has to decide what it is for. One verb, because it is one
  // decision - and the two answers to it are the whole of village politics.
  // The parish buying grain off a hoarder in a hungry year, at a price he
  // would not have accepted from anybody else. See the handler.
  { type: 'requisition', duration: 1, params: [C('from'), T('good')], visibility: 'public', weight: 0.8, requiresCoPresence: true, hintKey: 'act.requisition', group: 'office' },
  // PUTTING SOMETHING BY, AND TAKING IT BACK.
  //
  // The granary was designed whole - capacity, a fee in kind, a tithe, spoilage,
  // a ledger, and the rule that the keeper has no title to what is under his
  // roof - and then had no verbs, so `granary_stores` sat at zero rows for a
  // hundred and twenty days while winter relief distributed nothing and a
  // village starved beside a building built for exactly this.
  //
  // Duration zero: putting a sack down is a moment. The WORK is `work`.
  { type: 'store', duration: 0, params: [G('good'), N('qty')], visibility: 'local', weight: 0.15, requiresCoPresence: false, hintKey: 'act.store', group: 'economic' },
  { type: 'withdraw', duration: 0, params: [G('good'), N('qty')], visibility: 'local', weight: 0.15, requiresCoPresence: false, hintKey: 'act.withdraw', group: 'economic' },
  { type: 'dispose_estate', duration: 1, params: [T('how')], visibility: 'public', weight: 0.7, requiresCoPresence: false, hintKey: 'act.dispose_estate', group: 'office' },
  { type: 'provide', duration: 0, params: [C('to')], visibility: 'public', weight: 0.4, requiresCoPresence: true, hintKey: 'act.provide', group: 'social' },
  { type: 'settle_keep', duration: 0, params: [C('to')], visibility: 'public', weight: 0.7, requiresCoPresence: true, hintKey: 'act.settle_keep', group: 'social' },
  { type: 'flirt', duration: 0, params: [C('to')], visibility: 'local', weight: 0.3, requiresCoPresence: true, hintKey: 'act.flirt', group: 'social' },
  { type: 'kiss', duration: 0, params: [C('to')], visibility: 'local', weight: 0.6, requiresCoPresence: true, hintKey: 'act.kiss', group: 'social' },
  // The private rung. The world does not depict it; it simulates what follows,
  // which is the part that matters - a bond, or regret, or something to keep
  // quiet, or a child, or somebody else's jealousy, or gossip and then
  // reputation.
  // Duration zero, deliberately. The world does not depict the night, so it
  // must not charge half a day for it either - and while it did, being turned
  // down cost a man his afternoon, which made a refusal a punishment rather
  // than an answer.
  { type: 'lie_with', duration: 0, params: [C('to')], visibility: 'private', weight: 0.85, requiresCoPresence: true, hintKey: 'act.lie_with', group: 'social' },
  // Company, asked for and paid for. The provider is a full inhabitant and may
  // refuse, name a different price, or in time stop treating it as trade.
  { type: 'proposition', duration: 0, params: [C('to'), N('coin')], visibility: 'private', weight: 0.55, requiresCoPresence: true, hintKey: 'act.proposition', group: 'social' },
  { type: 'court', duration: 0, params: [C('to')], visibility: 'local', weight: 0.5, requiresCoPresence: true, hintKey: 'act.court', group: 'social' },
  { type: 'promise', duration: 0, params: [C('to'), T('what')], visibility: 'local', weight: 0.35, requiresCoPresence: true, hintKey: 'act.promise', group: 'social' },
  // Violence. Deliberately its own verb rather than a variant of threatening:
  // it can end with bread, a beating, or a body, and none of those is certain.
  { type: 'assault', duration: 1, params: [C('to')], visibility: 'public', weight: 0.9, requiresCoPresence: true, hintKey: 'act.assault', group: 'social' },
  // THE ESCALATION LADDER (src/world/combat.ts). `assault` above stays the
  // desperate robbery; these are pride, jealousy and ale, one rung at a time.
  { type: 'shove', duration: 0, params: [C('to')], visibility: 'public', weight: 0.55, requiresCoPresence: true, hintKey: 'act.shove', group: 'social' },
  { type: 'strike', duration: 0, params: [C('to')], visibility: 'public', weight: 0.8, requiresCoPresence: true, hintKey: 'act.strike', group: 'social' },
  { type: 'draw_weapon', duration: 0, params: [], visibility: 'public', weight: 0.95, requiresCoPresence: false, hintKey: 'act.draw_weapon', group: 'social' },
  { type: 'fight_back', duration: 0, params: [C('to', true)], visibility: 'public', weight: 0.7, requiresCoPresence: false, hintKey: 'act.fight_back', group: 'social' },
  { type: 'defend', duration: 0, params: [], visibility: 'local', weight: 0.1, requiresCoPresence: false, hintKey: 'act.defend', group: 'social' },
  { type: 'flee_fight', duration: 0, params: [], visibility: 'public', weight: 0.3, requiresCoPresence: false, hintKey: 'act.flee_fight', group: 'social' },
  { type: 'yield', duration: 0, params: [], visibility: 'public', weight: 0.35, requiresCoPresence: false, hintKey: 'act.yield', group: 'social' },
  { type: 'intervene', duration: 0, params: [C('protect', true)], visibility: 'public', weight: 0.6, requiresCoPresence: false, hintKey: 'act.intervene', group: 'social' },
  { type: 'threaten', duration: 0, params: [C('to'), T('about', true)], visibility: 'local', weight: 0.6, requiresCoPresence: true, hintKey: 'act.threaten', group: 'social' },
  { type: 'accuse', duration: 0, params: [C('target'), T('crime')], visibility: 'public', weight: 0.75, requiresCoPresence: false, hintKey: 'act.accuse', group: 'social' },
  { type: 'bribe', duration: 0, params: [C('to'), N('coin'), T('about', true)], visibility: 'private', weight: 0.8, requiresCoPresence: true, hintKey: 'act.bribe', group: 'social' },
  // Passing on what you believe. The accuracy of it is not guaranteed, which
  // is the entire point: this is how a private observation becomes something
  // the village thinks it knows.
  { type: 'gossip', duration: 0, params: [C('to'), T('about')], visibility: 'local', weight: 0.28, requiresCoPresence: true, hintKey: 'act.gossip', group: 'social' },
  // The other half of the labour market. Without it, a hungry person can only
  // wait to be noticed by somebody who happens to own a building.
  { type: 'seek_work', duration: 0, params: [C('from', true)], visibility: 'local', weight: 0.35, requiresCoPresence: false, hintKey: 'act.seek_work', group: 'economic' },
  { type: 'teach', duration: 2, params: [C('to'), T('subject')], visibility: 'local', weight: 0.45, requiresCoPresence: true, hintKey: 'act.teach', group: 'social' },

  // A building is improved with coin, materials and days of somebody's labour.
  // You cannot buy a better mill into existence.
  { type: 'improve', duration: 3, params: [], visibility: 'public', weight: 0.8, requiresCoPresence: false, hintKey: 'act.improve', group: 'creative' },
  // Public money, publicly taken. Gently and they grumble; hard and they
  // remember, and the office is not held for life.
  { type: 'levy_tax', duration: 0, params: [N('rate')], visibility: 'public', weight: 0.85, requiresCoPresence: false, hintKey: 'act.levy_tax', group: 'institutional' },
  // Spending it again, on something everybody uses.
  { type: 'public_works', duration: 0, params: [P('place')], visibility: 'public', weight: 0.85, requiresCoPresence: false, hintKey: 'act.public_works', group: 'institutional' },

  // institutional
  { type: 'claim_office', duration: 0, params: [T('office')], visibility: 'public', weight: 0.7, requiresCoPresence: false, hintKey: 'act.claim_office', group: 'institutional' },
  { type: 'support', duration: 0, params: [C('who'), T('office')], visibility: 'public', weight: 0.4, requiresCoPresence: false, hintKey: 'act.support', group: 'institutional' },
  { type: 'distribute_relief', duration: 2, params: [G('good'), N('qty')], visibility: 'public', weight: 0.8, requiresCoPresence: false, hintKey: 'act.distribute_relief', group: 'institutional' },

  // creative
  { type: 'found', duration: 4, params: [T('name'), T('kind'), N('coin'), N('phases', true)], visibility: 'public', weight: 0.95, requiresCoPresence: false, hintKey: 'act.found', group: 'creative' },
  { type: 'donate', duration: 0, params: [P('to'), N('coin')], visibility: 'public', weight: 0.5, requiresCoPresence: false, hintKey: 'act.donate', group: 'creative' },
];

export const ACTION_BY_TYPE: Map<string, ActionDef> = new Map(ACTIONS.map((a) => [a.type, a]));

export function getAction(type: string): ActionDef | null {
  return ACTION_BY_TYPE.get(type) ?? null;
}

/** Changing this set changes the rules of the world. */
export const GRAMMAR_VERSION = '0.1.0';

export type IntentInput = { actorId: ID; type: string; params: Record<string, string | number> };

export type Validation =
  | { ok: true; def: ActionDef }
  | { ok: false; reason: string; code: string };

/** Shape validation only. State checks ("am I there, can I afford it") are the engine's job. */
export function validateShape(input: IntentInput): Validation {
  const d = getAction(input.type);
  if (!d) return { ok: false, code: 'unknown_action', reason: `Unknown action "${input.type}".` };
  for (const p of d.params) {
    const v = input.params[p.name];
    if (v === undefined || v === null || v === '') {
      if (p.optional) continue;
      return { ok: false, code: 'missing_param', reason: `Missing parameter "${p.name}".` };
    }
    if (p.kind === 'number' && typeof v !== 'number' && Number.isNaN(Number(v))) {
      return { ok: false, code: 'bad_param', reason: `Parameter "${p.name}" must be a number.` };
    }
  }
  return { ok: true, def: d };
}
