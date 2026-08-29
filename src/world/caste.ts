// WHY A MAN WITH FIVE HUNDRED PORTIONS OF MEAT WOULD EVER SELL ANY.
//
// He would not, and that is the whole problem. Hale Dorn ended a run holding
// 1674 day-meals while nineteen people starved around him - not out of malice,
// and not because trade was broken. He simply had no reason to want coin.
// Above staying alive there was nothing worth having, so there was nothing to
// convert his heap into.
//
// Jan's diagnosis, and it is better than mine was: give people a LADDER. Every
// inhabitant sits somewhere on it, everybody can see where, and climbing it
// takes money. Then a full barn stops being safety and starts being capital
// that is doing nothing - and the man sitting on it sells, because selling is
// how he becomes somebody.
//
// ---------------------------------------------------------------------------
// THE TEN, AND WHAT ANCHORS THEM
// ---------------------------------------------------------------------------
//
// Not invented. Each rung is a number of PERSON-YEARS OF SUBSISTENCE the estate
// would carry, which is a unit that survives any later change of prices: bread
// is 1 coin for 2 days, so one person eats about 11 coin of food a game year.
//
//   0  destitute     nothing at all
//   1  day-labourer  under a year          works for the day's bread
//   2  cottager      1 year                a roof, and something in the bag
//   3  smallholder   3 years               survives a bad month
//   4  freeholder    9 years               owns a working building, can employ
//   5  village notable  27 years           an office, several properties
//   6  lesser gentry    81 years           land past the village, tenants
//   7  gentry          243 years           generations of a village
//   8  lord            729 years           owns villages
//   9  king          beyond that
//
// The ladder is checked against the world it sits in: every coin in the village
// together is about a thousand, which is ONE village notable. The richest man
// after sixty days holds 160 - a freeholder. Noir's ten thousand endowment puts
// her at gentry, which is exactly what a stranger buying a seat in a poor parish
// should be. Lord and king are outside this village, and that is deliberate:
// a ladder whose top is reachable is a ladder that stops pulling.
//
// ---------------------------------------------------------------------------
// AND MONEY IS ONLY THE CEILING
// ---------------------------------------------------------------------------
//
// A rich peasant is not gentry, and everyone in a real village knew it. Money
// says how high you COULD stand; what actually puts you there is what Jan named:
//
//   PROPERTY      what you own, and how much of it you have improved
//   COMPANY       how many people above you know you
//
// So `caste = min(what the purse allows, what standing supports + 1)`. One rung
// can be bought outright - a man with money is always slightly above his
// station, and everybody resents it - but no more than one. Beyond that you
// have to own something and be known.
//
// That is the loop, and every arrow in it already exists:
//
//   sell the heap  ->  coin  ->  buy and improve property  ->  be known
//        ^                                                        |
//        +-------- and the next rung needs more of all three ------+

import type { DB } from '../core/db.ts';
import { all, one } from '../core/db.ts';
import type { Character, ID } from '../core/types.ts';

/** What one person's food costs for a game year. The unit everything is in. */
export const YEAR_OF_FOOD = 11;

export type Caste = {
  rank: number;
  key: string;
  /** What the purse alone would allow. */
  ceiling: number;
  /** What property and company support. */
  standing: number;
};

/**
 * The rungs, as the lower bound of each in coin. Multiplying by three each time
 * is what keeps the ladder pulling: every rung is a real step and none of them
 * is a grind.
 */
export const CASTE_FLOOR: number[] = [
  0,                        // destitute
  1,                        // day-labourer
  Math.round(YEAR_OF_FOOD * 0.4),   //   4  cottager
  YEAR_OF_FOOD,                     //  11  smallholder
  YEAR_OF_FOOD * 3,                 //  33  freeholder
  YEAR_OF_FOOD * 9,                 //  99  village notable
  YEAR_OF_FOOD * 27,                // 297  lesser gentry
  YEAR_OF_FOOD * 81,                // 891  gentry
  YEAR_OF_FOOD * 243,               // 2673 lord
  YEAR_OF_FOOD * 729,               // 8019 king
];

export const CASTE_KEY: string[] = [
  'caste.destitute',
  'caste.labourer',
  'caste.cottager',
  'caste.smallholder',
  'caste.freeholder',
  'caste.notable',
  'caste.lesserGentry',
  'caste.gentry',
  'caste.lord',
  'caste.king',
];

/** What a purse alone would allow, before anybody asks what you own. */
export function ceilingFromCoin(coin: number): number {
  let rank = 0;
  for (let i = CASTE_FLOOR.length - 1; i >= 0; i -= 1) {
    if (coin >= CASTE_FLOOR[i]) { rank = i; break; }
  }
  return rank;
}

/**
 * WHAT PROPERTY AND COMPANY SUPPORT.
 *
 * Owning is worth something; owning something you have IMPROVED is worth more,
 * because it is the visible proof that the money was not luck. And being known
 * to people above you is the third leg - it is what a village actually means by
 * standing, and it cannot be bought directly at all.
 */
export function standingFor(db: DB, characterId: ID): number {
  const owned = all<{ level: number }>(
    db, 'SELECT level FROM places WHERE owner_id = ?', characterId,
  );
  const improved = owned.filter((p) => p.level >= 3).length;
  const atBest = owned.filter((p) => p.level >= 5).length;

  // How many people ABOVE this person actually know them. Deliberately mutual
  // familiarity rather than a follower count: being known is not the same as
  // knowing about somebody, and only the first is worth anything.
  const above = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM relationships r
       JOIN characters c ON c.id = r.from_id
      WHERE r.to_id = ? AND c.alive = 1
        AND json_extract(r.dims, '$.familiarity') > 0.35
        AND c.coin > (SELECT coin FROM characters WHERE id = ?) * 2`,
    characterId, characterId,
  );

  // THE PEOPLE WHO DEPEND ON YOU.
  //
  // This is the leg that turns a hoard into something worth having. A man ended
  // one run holding 560 portions of meat - 1200 day-meals, a year and a half of
  // eating for the whole village - while nineteen people starved around him,
  // and there was no arithmetic reason for him to part with any of it. Worse,
  // there COULD not be: the heap was worth 1400 coin and the entire village
  // held 495, so no amount of wanting to sell would have found a buyer.
  //
  // Cash was never the answer, because it was never how a village like this
  // worked. What a full barn buys is PEOPLE. Retainers, tenants, men who eat at
  // your table and answer when you call - and that is a thing you can only get
  // by giving the barn away, a day at a time, as wages.
  //
  // So the ladder counts them. Hoarding stops being safety and becomes dead
  // capital; feeding people stops being charity and becomes the only way up.
  // Nothing here obliges anybody to be kind - it obliges them to be a PATRON,
  // and a patron with nobody depending on him is just a man with a barn.
  const dependents = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM employment e
       JOIN characters c ON c.id = e.employee_id
      WHERE e.employer_id = ? AND e.until IS NULL AND c.alive = 1`,
    characterId,
  );
  const kept = Math.min(8, dependents?.n ?? 0);

  const score =
    owned.length * 1.0 +
    improved * 1.5 +
    atBest * 2.5 +
    // Weighted above property on purpose. A man with three buildings and
    // nobody working them is a man with three empty buildings.
    kept * 1.8 +
    Math.min(4, (above?.n ?? 0)) * 0.8;

  // A gentle curve: the first property is worth far more than the fifth.
  if (score <= 0) return 0;
  if (score < 1) return 1;
  if (score < 2.5) return 2;
  if (score < 4) return 3;
  if (score < 6) return 4;
  if (score < 9) return 5;
  if (score < 13) return 6;
  if (score < 18) return 7;
  if (score < 25) return 8;
  return 9;
}

/**
 * Where somebody actually stands.
 *
 * Money is the ceiling and standing is the floor, and a purse can carry you
 * exactly ONE rung above what you own and who knows you - which is the rich
 * peasant everybody resents, and it is as far as money on its own has ever got
 * anybody.
 */
export function casteOf(db: DB, c: Character): Caste {
  const ceiling = ceilingFromCoin(c.coin);
  const standing = standingFor(db, c.id);
  const rank = Math.max(0, Math.min(ceiling, standing + 1));
  return { rank, key: CASTE_KEY[rank], ceiling, standing };
}

/**
 * WHAT THE NEXT RUNG WOULD COST, and it is the whole point of the file: a
 * number the decision layer can read, so that a man sitting on a heap he cannot
 * eat has an arithmetic reason to sell it.
 *
 * Returns what is missing, which may be coin, may be property, and may be both.
 * A man who is already rich enough and simply owns nothing is told that, and
 * selling will not help him - which is also true and worth being told.
 */
export function whatTheNextRungNeeds(
  db: DB,
  c: Character,
): { rank: number; coinShort: number; needsProperty: boolean; reachable: boolean } {
  const here = casteOf(db, c);
  const next = Math.min(CASTE_FLOOR.length - 1, here.rank + 1);
  if (next === here.rank) {
    return { rank: here.rank, coinShort: 0, needsProperty: false, reachable: false };
  }
  const coinShort = Math.max(0, CASTE_FLOOR[next] - c.coin);
  // Standing has to support the rung below the one being claimed.
  const needsProperty = here.standing + 1 < next;
  return { rank: next, coinShort, needsProperty, reachable: true };
}

/**
 * HOW BADLY SOMEBODY WANTS TO RISE, 0 to 1.
 *
 * This is what the decision layer multiplies a sale by. It is deliberately
 * strongest for people who are ALMOST at the next rung - a man four coin short
 * of being a cottager will sell his coat, and a man who needs eight hundred
 * will not bother - because that is how ambition actually behaves, and because
 * a flat drive would just make everybody sell everything.
 *
 * It is scaled by what they want out of life. Somebody with no interest in
 * standing walks past all of this, which is the same rule the intimate layer
 * runs on: the world offers the room, never the inclination.
 */
export function urgeToRise(db: DB, c: Character): number {
  const need = whatTheNextRungNeeds(db, c);
  if (!need.reachable) return 0;
  const wants = (c.motivation?.STATUS ?? 0) + (c.motivation?.WEALTH ?? 0) * 0.6;
  if (wants <= 0) return 0;

  // Nearness. Four coin short is a fever; eight hundred short is a daydream.
  const floor = CASTE_FLOOR[need.rank];
  const previous = CASTE_FLOOR[Math.max(0, need.rank - 1)];
  const span = Math.max(1, floor - previous);
  const progress = Math.max(0, Math.min(1, 1 - need.coinShort / span));

  // Needing standing as well as coin does not stop somebody wanting it - but
  // coin is the part selling can actually fix, so it counts for less.
  const blocked = need.needsProperty ? 0.6 : 1;
  return Math.round(Math.min(1, wants * progress * blocked) * 100) / 100;
}

/**
 * HOW BADLY SOMEBODY WANTS PEOPLE, 0 to 1.
 *
 * The other half of the same ambition, and the half that a heap can actually
 * satisfy. Somebody blocked on standing rather than coin cannot buy their way
 * up - but they can take somebody on, and pay them out of the barn.
 *
 * It is strongest exactly where the problem is: a man with far more goods than
 * the village has money, whose ladder is stuck on standing. That is Hale, and
 * this is the number that makes him hire.
 */
export function urgeToKeepPeople(db: DB, c: Character, goodsWorth: number): number {
  const need = whatTheNextRungNeeds(db, c);
  if (!need.reachable || !need.needsProperty) return 0;
  const wants = (c.motivation?.STATUS ?? 0) + (c.motivation?.POWER ?? 0) * 0.8;
  if (wants <= 0) return 0;

  // Goods he cannot eat and cannot sell, measured against what he could pay a
  // man for a year. A barn worth a hundred wages is a barn arguing for itself.
  const yearsOfWages = goodsWorth / (YEAR_OF_FOOD * 2);
  const idle = Math.max(0, Math.min(1, yearsOfWages / 6));
  return Math.round(Math.min(1, wants * (0.3 + idle)) * 100) / 100;
}

/** Everybody, by rung. What the world looks like from above. */
export function casteCensus(db: DB): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of all<{ id: string; coin: number }>(
    db, 'SELECT id, coin FROM characters WHERE alive = 1',
  )) {
    const rank = ceilingFromCoin(r.coin);
    const key = CASTE_KEY[Math.max(0, Math.min(CASTE_KEY.length - 1, rank))];
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
