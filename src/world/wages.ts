// WHAT THINGS ARE WORTH
//
// Until now a wage was whatever an employer typed. Natives offered four coin to
// a stranger and three to an acquaintance, and neither number meant anything:
// the mill paid the same as the bakery, a day's harvest paid the same as a day
// at the forge, and none of it was calibrated against the price of a loaf. Work
// produced GOODS and employment produced COIN and the two systems never met.
//
// This file is the single table the whole economy is measured against. Every
// number below is in coin per shift, and every one of them is set relative to
// the price of bread, because that is the only price that matters to somebody
// deciding whether to get up in the morning.
//
// The anchor:
//
//   bread            1 coin, and it is 2 days of food
//   ale              2 coin, and it is 1 day
//   a day in a field 2 coin
//
// So a day of the poorest work buys two loaves, which is four days of eating.
// A villager who works can live; a villager who cannot find work cannot. That
// margin is deliberately narrow - widen it and nobody needs anybody, narrow it
// and the village starves - and it is the first number to reach for when the
// economy misbehaves.
//
// The ladder above the field is what makes a life worth improving:
//
//   field hand          2      what anybody can get
//   carting to the mill 2
//   milling             3
//   baking              3      a trade, and it shows
//   smith               3
//   innkeeper           4      plus whatever is left on the table
//   bailiff             5 a WEEK, from the common purse, not from a master
//
// Nobody is paid for gleaning their own land or common ground: there you are
// paid in what you lift, which is the older and harder bargain.

import type { FacilityKind } from '../core/types.ts';

/** Coin for one shift of hired work, by the kind of place it is. */
export const SHIFT_WAGE: Partial<Record<FacilityKind, number>> = {
  farm: 2,
  forest: 2,
  mine: 2,
  well: 1,
  quarry: 2,
  pasture: 2,
  granary: 2,
  mill: 3,
  bakery: 3,
  smithy: 3,
  tavern: 4,
  cafe: 4,
  library: 2,
  church: 2,
  manor: 3,
  house: 2,
  // Company is skilled work and it is priced like it. What any particular
  // person charges is their own affair; this is only what the trade fetches.
  brothel: 4,
  square: 2,
  park: 2,
};

/** What a master would normally offer for a shift here. */
export function customaryWage(kind: FacilityKind): number {
  return SHIFT_WAGE[kind] ?? 2;
}

/**
 * A house where people drink leaves something on the table. Small, uncertain,
 * and the reason an innkeeper's day is better than a baker's.
 */
export function tipsFor(kind: FacilityKind, patrons: number): number {
  if (kind !== 'tavern' && kind !== 'cafe') return 0;
  return Math.min(2, Math.round(patrons * 0.25 * 10) / 10);
}

// ---------------------------------------------------------------------------
// Offices
// ---------------------------------------------------------------------------

/**
 * An office is paid from the common purse rather than by a master, which is
 * exactly what makes it an office. If the treasury cannot cover it, it goes
 * unpaid - and an unpaid bailiff is a story worth being able to tell.
 */
export const OFFICE_STIPEND: Record<string, number> = {
  bailiff: 5,
  priest: 2,
  none: 0,
};

/**
 * A stipend is per WEEK, not per day. Five a day would cost the parish
 * thirty-five a week against fifteen in dues, and no village of thirty
 * households carries a full-time official on a household levy. The sum was
 * checked before the number was chosen; `duesCover` keeps it honest.
 */
export const STIPEND_INTERVAL_DAYS = 7;

/**
 * What every household puts into the common purse, per week. Deliberately a
 * flat sum rather than a share: everybody feels it the same, and the poorest
 * feel it most, which is what makes taxation political rather than arithmetic.
 */
export const WEEKLY_DUES = 0.5;

/** Days between collections. */
export const DUES_INTERVAL_DAYS = 7;

/**
 * Whether the common purse can carry its offices:
 *
 *   30 households x 0.5 coin a week  =  15.0 in
 *   a bailiff at 5 coin a week       =   5.0 out
 *
 * It covers, with room for the watch and poor relief when those are built. If
 * anybody changes one of these numbers without the other, `test/economy.test.ts`
 * fails and says so.
 */
export function duesCover(households: number, office: string): { weeklyIn: number; weeklyOut: number; covered: boolean } {
  const weeklyIn = households * WEEKLY_DUES;
  const weeklyOut = OFFICE_STIPEND[office] ?? 0;
  return { weeklyIn, weeklyOut, covered: weeklyIn >= weeklyOut };
}

// ---------------------------------------------------------------------------
// Prices
// ---------------------------------------------------------------------------

/**
 * What things cost when nothing has gone wrong. Scarcity moves them, an owner
 * may set his own, but these are the numbers the wage table is balanced
 * against, and they are what a fresh world is seeded with.
 */
/**
 * SOLVED BACKWARDS FROM THE ANCHOR, NOT CHOSEN.
 *
 * These were set by feel and the result was that the bread chain cost 9.33 coin
 * in wages and produced 7 coin of bread - every baking lost 2.33, milling lost
 * 2.40 a shift, and drawing water lost 0.40. Nobody baked because BAKING WAS A
 * LOSING BUSINESS, and no amount of improving the oven could change that.
 *
 * Bread stays at 1 coin for 2 days of food - that is the constitution's anchor
 * and nothing here is allowed to move it. Everything else is solved backwards
 * so each trade covers its own wage:
 *
 *   field    3 grain  >= wage 2   ->  grain 0.70
 *   mill     2 flour - 3 grain >= 3  ->  flour 2.60
 *   well     3 water  >= wage 1   ->  water 0.35
 *   bakery   inputs 6.55 + wage 3 ->  needs 10 loaves a baking
 *
 * A sack of flour costing more than a loaf is not strange: two sacks become ten
 * loaves. `scripts/can-it-feed-itself.ts` recomputes the whole thing.
 */
export const REFERENCE_PRICE: Record<string, number> = {
  bread: 1,
  grain: 0.7,
  flour: 2.6,
  ale: 2,
  wood: 1,
  ore: 1.5,
  iron: 3,
  tools: 6,
  flowers: 0.5,
  // Water is nearly free and still has to be fetched, which is exactly the
  // point: the cost of water is a journey, not a price.
  water: 0.35,
  stone: 1.5,
  // Three day-meals a portion at 2.5 coin is 0.83 a day fed, against bread's
  // 0.50. Dearer than bread and cheaper than ale, which is where meat belongs:
  // real food, and a small luxury. A whole beast at fifty portions is worth
  // 125 coin - about an eighth of every coin in the village, which is exactly
  // what livestock was to a peasant: the capital.
  meat: 2.5,
  livestock: 90,
  book: 8,
  knife: 4,
  armour: 25,
};

/**
 * Days of food per unit. Kept beside the prices on purpose: whether a loaf is
 * worth its coin is the single most important sum in the game, and it should be
 * possible to check it by reading one file.
 *
 *   bread   1 coin → 2 days   =  0.5 coin a day
 *   ale     2 coin → 1 day    =  2.0 coin a day, and you drink it for other reasons
 *   grain   0.6 coin → 1 day  =  0.6 coin a day, if you can stomach it raw
 */
export const FOOD_DAYS: Record<string, number> = {
  // WHAT A PERSON CAN ACTUALLY LIVE ON - and the one reversal on this list.
  //
  // Grain was food, then it was NOT food (the argument: with raw wheat edible
  // the mill and the oven were decorative), and the world answered that
  // argument with a graveyard: villages starved to death BESIDE FULL
  // GRANARIES - 34 of 34 in the winter test, 27 of 34 on the live seed -
  // because the oven's two shifts a day could never feed the parish and there
  // was no floor under the failure.
  //
  // So: PORRIDGE IS A MEAL. A sack of raw grain keeps a person one day, the
  // way it kept every real village alive between bakings. The oven still
  // multiplies - three grain become ten loaves worth twenty day-meals - so
  // baking is wealth, milling is load-bearing, and hunger is pressure that
  // pushes people TOWARD the chain instead of into the ground. Flour stays
  // off the list: an ingredient, not a meal.
  grain: 1,
  bread: 2,
  meat: 3,
  ale: 1,
};

/** Coin per day of food. The cheapest way to stay alive should be legible. */
export function costPerDayFed(good: string): number {
  const days = FOOD_DAYS[good];
  const price = REFERENCE_PRICE[good];
  if (!days || !price) return Infinity;
  return Math.round((price / days) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Lending
// ---------------------------------------------------------------------------

/**
 * Borrowed money comes back with something on top. Without interest a loan is
 * a gift with paperwork, and there is no reason for anybody to prefer being a
 * creditor to being a friend.
 */
export const INTEREST_PER_WEEK = 0.1;

export function amountDue(principal: number, daysHeld: number): number {
  const weeks = Math.max(0, daysHeld) / 7;
  return Math.round(principal * (1 + INTEREST_PER_WEEK * weeks) * 10) / 10;
}
