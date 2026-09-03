// ESTATE: improving things, and paying for it
//
// The loop this closes:
//
//   tax → treasury → a better bakery → more bread → work there pays more
//     → people can buy more → standing rises → you can build more
//
// It is also the coin sink the economy has been missing. Nothing took money out
// of the world, so everybody drifted above the threshold where they cared about
// it, and a farmer with a hundred and seventy sacks of grain had no reason to
// sell any of them. A tax nobody enjoys is what makes the rest of the economy
// mean something.
//
// Two rules keep it from becoming a slider:
//
//  1. Improving anything needs MATERIALS AND HANDS, not just coin. You cannot
//     buy a better mill into existence; somebody has to build it, which means
//     somebody has to be willing to work for you.
//  2. Taxing is a public act with a public cost. Levy gently and people grumble;
//     levy hard and they remember it, and the office is not held for life.

import { all, one, run, type DB } from '../core/db.ts';
import type { Good, ID } from '../core/types.ts';
import { clamp01 } from '../core/util.ts';

/** How far a building can be pushed. Five is a considerable thing in a village. */
export const MAX_LEVEL = 5;

/**
 * What a level of improvement costs. It rises steeply: the first shed is
 * cheap, and the fifth is the work of a season.
 */
export function improvementCost(level: number): { coin: number; wood: number; tools: number; phases: number } {
  const next = Math.min(MAX_LEVEL, level + 1);
  // The curve used to be 40 x level squared, which made the very first rung
  // cost 160 coin - about a fifth of every coin in the village. A bailiff who
  // took it destroyed a fifth of the money supply in one afternoon, and there
  // was no cheaper thing he could have done instead. A parish needs a ladder
  // with a bottom rung on it: a granary he can widen for thirty, a mill he can
  // improve for sixty, and a school that really is the work of years.
  const LADDER = [0, 0, 30, 60, 100, 150];
  return {
    coin: LADDER[next] ?? 40 * next * next,
    wood: 4 * next,
    tools: Math.max(0, next - 1),
    phases: 2 + next,
  };
}

/**
 * What a building at this level produces, as a multiple of its base recipe.
 * Deliberately less than linear: doubling the mill does not double the flour,
 * because the grain still has to come from somewhere.
 */
export function outputMultiplier(level: number): number {
  return 1 + (level - 1) * 0.55;
}

/**
 * WHAT A BETTER WORKSHOP DOES TO WHAT IT CONSUMES.
 *
 * A level used to raise OUTPUT and nothing else - so improving the bakery meant
 * more loaves for proportionally more flour, wood and water, and since water is
 * the thing nobody wants to carry, improving it made the bottleneck WORSE. Jan
 * asked the obvious question: why would anybody bother? There was no answer,
 * because there was no gain.
 *
 * A good oven holds its heat. A good mill spills less. A better workshop is one
 * that wastes less of what goes into it, and that is the whole reason anybody
 * ever rebuilt one.
 *
 *   level 1   1.00   what a rough shed does
 *   level 2   0.88
 *   level 3   0.78
 *   level 4   0.70
 *   level 5   0.64
 *
 * Combined with `outputMultiplier`, a level-3 bakery turns 1.56 flour into 7.7
 * loaves where a level-1 turned 2 into 7 - nearly twice the bread per sack, and
 * it needs less water carried to it, not more.
 *
 * It never reaches zero. No building makes bread out of nothing.
 */
export function inputMultiplier(level: number): number {
  return Math.max(0.5, Math.round(Math.pow(0.88, Math.max(0, level - 1)) * 100) / 100);
}

/** A field at this level yields this much more grain each morning. */
export function yieldMultiplier(level: number): number {
  return 1 + (level - 1) * 0.7;
}

export function levelOf(db: DB, placeId: ID): number {
  const r = one<{ level: number }>(db, 'SELECT level FROM places WHERE id = ?', placeId);
  return r ? Math.max(1, r.level) : 1;
}

export function raiseLevel(db: DB, placeId: ID): number {
  const next = Math.min(MAX_LEVEL, levelOf(db, placeId) + 1);
  run(db, 'UPDATE places SET level = ? WHERE id = ?', next, placeId);
  return next;
}

// ---------------------------------------------------------------------------
// The treasury
// ---------------------------------------------------------------------------
//
// Public money is kept apart from the bailiff's own purse on purpose. A bailiff
// who cannot tell the two apart is a story the village should be able to tell
// about him, and it cannot if the code has already merged them.

export function treasury(db: DB): number {
  const r = one<{ treasury: number }>(db, 'SELECT treasury FROM world WHERE id = 1');
  return r ? r.treasury : 0;
}

export function addToTreasury(db: DB, amount: number): void {
  run(db, 'UPDATE world SET treasury = MAX(0, treasury + ?) WHERE id = 1', amount);
}

/** When the last levy was, so a bailiff cannot tax the village twice a morning. */
export function lastLevyTick(db: DB): number {
  const r = one<{ last_levy_tick: number }>(db, 'SELECT last_levy_tick FROM world WHERE id = 1');
  return r ? r.last_levy_tick : -999;
}

export function markLevy(db: DB, tick: number): void {
  run(db, 'UPDATE world SET last_levy_tick = ? WHERE id = 1', tick);
}

/** A levy may not be raised more often than this. */
// Half a game year between levies. The first constant was 8 ticks - TWO
// DAYS - and Jan did the arithmetic every player would: "za chvíli nebudu
// mít nic". A levy is an event a village argues about, not a subscription.
export const LEVY_COOLDOWN = 176;

export type Levied = { characterId: ID; name: string; paid: number; couldNotPay: boolean };

/**
 * Take a share of what everyone holds. A rate is a fraction of a person's purse,
 * so it falls hardest on nobody in particular and is felt by everybody - which
 * is the point of a tax and the reason it is resented.
 */
export function levy(db: DB, rate: number, exempt: ID[]): Levied[] {
  const share = clamp01(rate);
  const out: Levied[] = [];
  for (const c of all<{ id: string; name: string; coin: number }>(
    db,
    'SELECT id, name, coin FROM characters WHERE alive = 1',
  )) {
    if (exempt.includes(c.id)) continue;
    const due = Math.round(c.coin * share * 10) / 10;
    // Below a shilling nobody is worth the trouble of collecting from.
    if (due < 0.5) {
      out.push({ characterId: c.id, name: c.name, paid: 0, couldNotPay: c.coin < 1 });
      continue;
    }
    run(db, 'UPDATE characters SET coin = MAX(0, coin - ?) WHERE id = ?', due, c.id);
    addToTreasury(db, due);
    out.push({ characterId: c.id, name: c.name, paid: due, couldNotPay: false });
  }
  return out;
}

/**
 * How hard a levy felt. Used to decide how much it costs the man who ordered
 * it - a tenth is grumbling, a third is remembered for years.
 */
export function levyBite(rate: number): number {
  return clamp01(rate * 2.6);
}

// ---------------------------------------------------------------------------
// Filling an office
// ---------------------------------------------------------------------------
//
// `claim_office` records that somebody WANTS an office - it writes the
// proposition `wants_office` and says so in public. Nothing anywhere turned
// that want into the office itself, so the bailiff's term lapsed on the second
// day and the village went the remaining twenty-three days with no bailiff, no
// levy, no treasury and no public works. Every coin ever minted stayed in
// circulation, nobody's purse ever emptied, and so nobody ever needed money.
// That is the whole reason the market was dead.
//
// This settles a vacancy the way a village does: whoever has put themselves
// forward and is best regarded takes it. Standing decides, because standing is
// what the village has already said about them; a claim is the price of entry,
// not the qualification. If nobody has asked, the office stays empty - an
// office nobody wants should stay vacant and be felt to be vacant.

export type Election = { office: string; winnerId: ID; name: string; contenders: number };

/**
 * Settle every vacant office among those who have claimed it. Returns what
 * changed, so the caller can announce it.
 *
 * Call this once a day, after `claim_office` intents for the day have resolved.
 */
export function electOffices(db: DB, offices: string[] = ['bailiff']): Election[] {
  const out: Election[] = [];
  for (const office of offices) {
    const held = one<{ id: string }>(
      db,
      'SELECT id FROM characters WHERE office = ? AND alive = 1',
      office,
    );
    if (held) continue;
    // Anyone alive, holding no other office, who has said they want this one.
    const contenders = all<{ id: string; name: string; standing: number }>(
      db,
      `SELECT c.id, c.name, c.standing FROM characters c
         JOIN propositions p ON p.subject = c.id
         JOIN truth t ON t.proposition_id = p.id
        WHERE c.alive = 1 AND c.office = 'none'
          AND p.kind = 'wants_office' AND p.object = ? AND t.value > 0.5
        ORDER BY c.standing DESC, c.coin DESC`,
      office,
    );
    if (contenders.length === 0) continue;
    const winner = contenders[0];
    run(db, 'UPDATE characters SET office = ? WHERE id = ?', office, winner.id);
    // The contest is over; wanting it is no longer a live claim for anybody.
    for (const c of contenders) {
      run(
        db,
        `UPDATE truth SET value = 0 WHERE proposition_id IN
           (SELECT id FROM propositions WHERE kind = 'wants_office' AND subject = ? AND object = ?)`,
        c.id,
        office,
      );
    }
    out.push({ office, winnerId: winner.id, name: winner.name, contenders: contenders.length });
  }
  return out;
}

/** Public works a bailiff might pay for out of the treasury. */
export function publicPlaces(db: DB): { id: ID; name: string; kind: string; level: number }[] {
  return all<{ id: string; name: string; kind: string; level: number }>(
    db,
    "SELECT id, name, kind, level FROM places WHERE kind IN ('granary','square','church','library','park') ORDER BY level",
  );
}

/** Whether these stores can pay for the next step up. */
export function canAfford(
  have: { coin: number; wood: number; tools: number },
  cost: { coin: number; wood: number; tools: number },
): boolean {
  return have.coin >= cost.coin && have.wood >= cost.wood && have.tools >= cost.tools;
}

export function materialsOf(db: DB, ownerId: ID): { wood: number; tools: number } {
  const g = (good: Good): number => {
    const r = one<{ qty: number }>(
      db,
      'SELECT qty FROM inventory WHERE owner_id = ? AND good = ?',
      ownerId,
      good,
    );
    return r ? r.qty : 0;
  };
  return { wood: g('wood'), tools: g('tools') };
}
