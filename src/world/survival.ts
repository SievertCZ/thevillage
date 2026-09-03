// STARVATION
//
// The first irreversible thing in the world. Everything else can be undone,
// repaid, forgiven or lived down; this cannot, so it is written plainly and it
// is never a surprise.
//
// A person carries a FOOD RESERVE measured in days. It falls by one every
// morning, and eating puts days back into it:
//
//   a loaf of bread   +3 days      grain / flour  +1.5 days
//   a jug of ale      +0.5 days    anything else  +1 day
//
//   reserve  >   0   fed. There is food in you.
//   reserve <= -5    desperate. You will take what you need and fight for it,
//                    and both of those can go badly for you.
//   reserve <= -7    you die of it.
//
// Days rather than a reset, because a reserve is something a person can be
// told: "you have four days in you" is playable, and "you last ate on Tuesday"
// is arithmetic homework. It also means one loaf is not as good as a full
// larder, which is the whole reason to keep one - and the reason a granary is
// worth controlling.
//
// Two things this deliberately does NOT do. It does not make the desperate
// invincible, and it does not make them harmless. A starving man is dangerous
// because he has stopped counting the cost, not because hunger made him
// strong; on the contrary, he is weaker than the man he attacks.

import { all, one, run, type DB } from '../core/db.ts';
import type { Character, ID } from '../core/types.ts';
import { clamp01, type Rng } from '../core/util.ts';
import { FOOD_DAYS } from './wages.ts';
import { intoCommonStore } from './granary.ts';
import { DAYS_PER_YEAR } from '../core/types.ts';

/** Phases in a world day. */
const DAY = 4;

/** How far below empty a person can go before it kills them. */
export const DAYS_TO_DEATH = 7;

/** How far below empty the ordinary ways stop being enough. */
export const DAYS_TO_DESPERATION = 5;

/** The most food anybody can carry inside them. */
export const MAX_RESERVE = 7;

/**
 * Hungry enough that food put in the hand never reaches the bag.
 *
 * One number, read both by the act (`gift`, which now feeds them) and by the
 * sentence an onlooker is given for it (`react.giftHungry`, "takes it quickly
 * and eats"). They were two numbers in two files, and the sentence was the only
 * one of the pair that ever happened.
 */
export const HUNGRY_ENOUGH = 0.55;

/** What a day of eating is worth, by what was eaten. */
/**
 * What eating something is worth, in days.
 *
 * There were two of these - this one and `FOOD_DAYS` in wages.ts - and they
 * disagreed: bread was 3 here and 2 there, ale 0.5 here and 1 there. Prices are
 * anchored to the wages table, so every price in the world was calibrated
 * against numbers the survival system did not use. One table, and it is the one
 * the anchor is measured against.
 */
export const FOOD_VALUE: Record<string, number> = FOOD_DAYS;

export type Starvation = {
  /** Days of food in them. Negative counts days since it ran out. */
  reserve: number;
  /** Whole days since the reserve emptied. Zero while they are fed. */
  days: number;
  /** 0 at a full stomach, 1 at the end. */
  severity: number;
  desperate: boolean;
  dying: boolean;
  /** Days left before it kills them. */
  daysLeft: number;
};

export function starvationOf(db: DB, characterId: ID, tick: number): Starvation {
  void tick;
  const r = one<{ food_days: number }>(
    db,
    'SELECT food_days FROM characters WHERE id = ?',
    characterId,
  );
  return reserveToStarvation(r ? r.food_days : MAX_RESERVE);
}

export function reserveToStarvation(reserve: number): Starvation {
  return {
    reserve: Math.round(reserve * 10) / 10,
    days: reserve >= 0 ? 0 : Math.floor(-reserve),
    severity: clamp01(-reserve / DAYS_TO_DEATH),
    desperate: reserve <= -DAYS_TO_DESPERATION,
    dying: reserve <= -DAYS_TO_DEATH,
    daysLeft: Math.max(0, Math.ceil(reserve + DAYS_TO_DEATH)),
  };
}

/**
 * A meal puts days back, whoever the bread belonged to. Capped, because nobody
 * can eat a week ahead - which is what makes a larder worth keeping.
 */
export function ate(db: DB, characterId: ID, what: string, tick: number): number {
  void tick;
  // `?? 1` MADE EVERYTHING FOOD.
  //
  // Taking grain off the list did nothing at all while this line was here: an
  // unlisted good simply fell through to a day's nourishment, so raw wheat was
  // still a meal - 312 of 351 meals in a game year - and so, verifiably, were
  // wood, stone, iron and a book.
  //
  // Which meant the change that was supposed to make the mill and the oven
  // load-bearing never took effect, and every measurement taken since was of a
  // world where nobody needed either of them.
  //
  // A good that is not food is not food. Zero, and `canEat` refuses it before
  // anybody gets here.
  const worth = FOOD_VALUE[what] ?? 0;
  if (worth <= 0) return 0;
  const r = one<{ food_days: number }>(db, 'SELECT food_days FROM characters WHERE id = ?', characterId);
  const before = r ? r.food_days : 0;
  const after = Math.min(MAX_RESERVE, before + worth);
  run(db, 'UPDATE characters SET food_days = ? WHERE id = ?', after, characterId);
  return Math.round((after - before) * 10) / 10;
}

/** One day of living costs one day of reserve. Called at dawn, for everybody. */
export function burnADay(db: DB): void {
  run(db, 'UPDATE characters SET food_days = food_days - 1 WHERE alive = 1');
}

/** Everyone who has run out of time. Checked once a day, at dawn. */
export function theStarving(db: DB, tick: number): { id: ID; name: string; days: number }[] {
  void tick;
  return all<{ id: string; name: string; food_days: number }>(
    db,
    'SELECT id, name, food_days FROM characters WHERE alive = 1 AND food_days <= ?',
    -DAYS_TO_DEATH,
  ).map((c) => ({ id: c.id, name: c.name, days: Math.floor(-c.food_days) }));
}

/** What a dead person left, and to whom. */
export type Bequest = { heirId: ID | null; heirName: string; coin: number; goods: number; places: number };

/**
 * Who gets it. The order is the one Jan set: the wife, then the lover, then a
 * child, then a sibling - and if there is nobody at all, THE PARISH.
 *
 * Not the bailiff. That is a real distinction and it was wrong here: the office
 * used to inherit personally, which made holding it the fastest way to become
 * the richest man in the village, and turned every heirless death into a
 * private windfall for whoever happened to be in the chair. The estate goes to
 * the common store, and the bailiff DECIDES what becomes of it - shared out
 * among the hungry, or sold to widen the granary. Administering something is
 * not owning it, and the difference is most of what an office means.
 *
 * Only living heirs count. In a famine the obvious heir is often dead too, and
 * the estate walks down the list until it finds somebody breathing.
 */
export function heirOf(db: DB, characterId: ID): { id: ID; name: string } | null {
  const byBond = (kinds: string[], side: 'either' | 'child') => {
    const list = kinds.map(() => '?').join(',');
    const sql = side === 'child'
      // A parent bond runs a -> b, so the deceased's children are the b side.
      ? `SELECT c.id, c.name FROM bonds bo JOIN characters c ON c.id = bo.b_id
          WHERE bo.kind = 'parent' AND bo.a_id = ? AND bo.until IS NULL AND c.alive = 1
          ORDER BY bo.strength DESC LIMIT 1`
      : `SELECT c.id, c.name FROM bonds bo
          JOIN characters c ON c.id = CASE WHEN bo.a_id = ? THEN bo.b_id ELSE bo.a_id END
          WHERE bo.kind IN (${list}) AND (bo.a_id = ? OR bo.b_id = ?)
            AND bo.until IS NULL AND c.alive = 1 AND c.id != ?
          ORDER BY bo.strength DESC LIMIT 1`;
    return side === 'child'
      ? one<{ id: string; name: string }>(db, sql, characterId)
      : one<{ id: string; name: string }>(db, sql, characterId, ...kinds, characterId, characterId, characterId);
  };

  return byBond(['spouse'], 'either')
    ?? byBond(['lover', 'betrothed'], 'either')
    ?? byBond([], 'child')
    ?? byBond(['sibling'], 'either');
}

/**
 * Moving a dead person's estate to the living. Every coin has to land
 * somewhere: if there is no heir and no bailiff, it goes to the common purse
 * rather than out of the world, because the constitution's first law does not
 * make an exception for funerals.
 */
export function bequeath(db: DB, characterId: ID): Bequest {
  const purse = one<{ coin: number }>(db, 'SELECT coin FROM characters WHERE id = ?', characterId);
  const coin = Math.round((purse?.coin ?? 0) * 10) / 10;
  const goods = all<{ good: string; qty: number }>(
    db, 'SELECT good, qty FROM inventory WHERE owner_id = ? AND qty > 0', characterId,
  );
  const heir = heirOf(db, characterId);
  // LAND PASSES TOO. Coin and sacks were inherited and the mill, the field
  // and the bakery were not: measured at year twelve, seven of nine owned
  // places belonged to the dead, and by the end of a century all of them
  // would. With no heir a place falls vacant, for whoever claims it.
  const places = all<{ id: string }>(db, 'SELECT id FROM places WHERE owner_id = ?', characterId);

  if (coin > 0) run(db, 'UPDATE characters SET coin = 0 WHERE id = ?', characterId);
  if (heir) {
    if (coin > 0) run(db, 'UPDATE characters SET coin = coin + ? WHERE id = ?', coin, heir.id);
    if (places.length > 0) run(db, 'UPDATE places SET owner_id = ? WHERE owner_id = ?', heir.id, characterId);
    for (const g of goods) {
      run(db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ? AND good = ?', characterId, g.good);
      run(
        db,
        `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)
           ON CONFLICT(owner_id, good) DO UPDATE SET qty = qty + excluded.qty`,
        heir.id, g.good, g.qty,
      );
    }
  } else {
    // NOTHING MAY BE LEFT IN A CORPSE.
    //
    // The coin branch was right and the goods branch did not exist: with no
    // heir the money went to the common purse and everything the dead man
    // OWNED simply stayed in his inventory, for ever. Nothing ever read it
    // again. It was not in the world and it was not out of it.
    //
    // Measured at 120 days: 696 of the village's 776 sacks were held by three
    // dead men - ninety per cent of the food, buried. Every "grain in the
    // village" figure this project has produced was counting the contents of
    // graves, and the village did not starve beside its own harvest so much as
    // starve because a third of it was buried with the first landowner to die,
    // and then his neighbour's with him, and so the world ran down.
    //
    // With no heir the estate goes to the parish - which is what the
    // constitution already says about the coin, applied to the sacks.
    if (coin > 0) run(db, 'UPDATE world SET treasury = treasury + ? WHERE id = 1', coin);
    if (places.length > 0) run(db, 'UPDATE places SET owner_id = NULL WHERE owner_id = ?', characterId);
    // Into the COMMON STORE, which is `granary_stores` and nowhere else.
    //
    // This briefly wrote to `inventory` under an owner called 'parish', while
    // winter relief read `granary_stores` under an owner called 'parish'. Both
    // were correct, both said the same word, and neither could see the other -
    // so sixty-five sacks of a dead man's grain lay where nothing could reach
    // them while the village starved down to one person. Two stores with the
    // same name is worse than no store at all.
    const granary = one<{ id: string }>(db, "SELECT id FROM places WHERE kind = 'granary' LIMIT 1");
    for (const g of goods) {
      run(db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ? AND good = ?', characterId, g.good);
      if (granary) {
        intoCommonStore(db, granary.id, g.good as Good, g.qty, 0);
      } else {
        // No granary standing. It goes to the bailiff to hold, because the
        // alternative is that it stops existing.
        const keeper = one<{ id: string }>(
          db, "SELECT id FROM characters WHERE office = 'bailiff' AND alive = 1",
        );
        if (keeper) {
          run(
            db,
            `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)
               ON CONFLICT(owner_id, good) DO UPDATE SET qty = qty + excluded.qty`,
            keeper.id, g.good, g.qty,
          );
        }
      }
    }
  }

  return { heirId: heir?.id ?? null, heirName: heir?.name ?? '', coin, goods: goods.length, places: places.length };
}

/**
 * The end of somebody, recorded so it can be read afterwards. Returns whatever
 * was inherited, so the caller can say so out loud.
 */
export function die(db: DB, characterId: ID, tick: number, cause: string): Bequest | null {
  run(
    db,
    'UPDATE characters SET alive = 0, died_tick = ?, death_cause = ? WHERE id = ?',
    tick,
    cause,
    characterId,
  );
  // Everything they held goes to somebody, and it must happen BEFORE the bonds
  // are closed - the bonds are how we know who.
  const left = bequeath(db, characterId);
  run(db, 'UPDATE employment SET until = ? WHERE until IS NULL AND (employee_id = ? OR employer_id = ?)', tick, characterId, characterId);
  run(db, 'UPDATE bonds SET until = ? WHERE until IS NULL AND (a_id = ? OR b_id = ?)', tick, characterId, characterId);
  return left;
}

export type Death = { characterId: ID; tick: number; cause: string };

export function deathOf(db: DB, characterId: ID): Death | null {
  const r = one<{ died_tick: number | null; death_cause: string | null }>(
    db,
    'SELECT died_tick, death_cause FROM characters WHERE id = ?',
    characterId,
  );
  if (!r || r.died_tick === null || !r.death_cause) return null;
  return { characterId, tick: r.died_tick, cause: r.death_cause };
}

// ---------------------------------------------------------------------------
// Violence
// ---------------------------------------------------------------------------

export type Fight = {
  /** Did the attacker get what they came for? */
  attackerWon: boolean;
  attackerDied: boolean;
  defenderDied: boolean;
  /** Did the defender put up a fight at all? */
  resisted: boolean;
  /** For the observer: what actually decided it. */
  attackerPower: number;
  defenderPower: number;
};

// ---------------------------------------------------------------------------
// How strong somebody is in a fight
// ---------------------------------------------------------------------------
//
// Not a coin toss. A fight is decided by build, age, condition, trade and above
// all by what is in your hand, and each of those is a weight rather than a
// verdict: any one of them can be overturned by the others. A miller has no
// answer to a soldier in armour. A woman with a kitchen knife absolutely has an
// answer to a man without one - not because the knife makes her stronger, but
// because it makes her lethal, and those are different things.

/** Physical frame. An average, and the smallest of the factors below. */
const FRAME: Record<string, number> = { m: 1.0, f: 0.84, x: 0.92 };

/**
 * Strength over a life: little as a child, most of it between twenty-five and
 * forty, and going again from sixty.
 */
export function ageFactor(age: number): number {
  if (age < 14) return 0.42;
  if (age < 18) return 0.72;
  if (age < 25) return 0.94;
  if (age < 40) return 1.0;
  if (age < 50) return 0.93;
  if (age < 60) return 0.82;
  if (age < 70) return 0.64;
  return 0.46;
}

/** A trade that is carried in the arms. The mill and the forge build people. */
const TRADE: Record<string, number> = {
  miller: 0.16,
  baker: 0.08,
  bailiff: 0.06,
  priest: -0.06,
  none: 0,
};

/**
 * What you are holding. A weapon adds something to your chances and a great
 * deal to what happens if you win; armour mostly keeps you alive.
 */
export type Arms = { power: number; lethality: number; guarded: number };

export function armsOf(carrying: Partial<Record<string, number>>): Arms {
  // Multipliers, not bonuses. Equipment in a fight of this kind is not a small
  // edge added to a man's strength - it changes the kind of fight it is. A
  // labourer with a chisel against a man in mail is not slightly behind.
  let power = 1;
  let lethality = 1;
  let guarded = 1;
  if ((carrying.knife ?? 0) > 0) {
    power *= 1.25;
    lethality *= 3.4;
  } else if ((carrying.tools ?? 0) > 0) {
    // An axe or a chisel is not a weapon, but it will do.
    power *= 1.12;
    lethality *= 2.1;
  }
  if ((carrying.armour ?? 0) > 0) {
    power *= 1.6;
    guarded *= 0.25;
  }
  return { power, lethality, guarded };
}

/**
 * Everything that decides what somebody can do in a fight. Condition is the
 * part they earned: it is built by work and worn down by idleness, and age
 * decides how high it can go.
 */
export function combatPower(
  who: Character,
  starving: Starvation,
  arms: Arms,
  helpers: number,
): number {
  const frame = FRAME[who.gender] ?? 0.92;
  const age = ageFactor(who.age);
  const condition = 0.72 + clamp01(who.condition ?? 0.5) * 0.55;
  const trade = 1 + (TRADE[who.office] ?? 0);
  // Hunger takes the legs out of a person long before it kills them.
  const hunger = 1 - starving.severity * 0.5;
  const nerve = 1 + (1 - who.riskAversion) * 0.12;
  const hands = 1 + Math.min(0.45, helpers * 0.15);
  return frame * age * condition * trade * hunger * nerve * arms.power * hands;
}

/**
 * How an attack goes. Both sides may win, both may die, and the odds come from
 * who these two people actually are rather than from a fixed chance.
 */
export function resolveFight(
  rng: Rng,
  attacker: Character,
  defender: Character,
  attackerStarving: Starvation,
  defenderStarving: Starvation,
  bystanders: number,
  attackerCarrying: Partial<Record<string, number>> = {},
  defenderCarrying: Partial<Record<string, number>> = {},
): Fight {
  const aArms = armsOf(attackerCarrying);
  const dArms = armsOf(defenderCarrying);
  const attackerPower = combatPower(attacker, attackerStarving, aArms, 0);
  // Bystanders side with whoever is being set upon.
  const defenderPower = combatPower(defender, defenderStarving, dArms, bystanders);

  // Whether to resist is a decision, and people can see roughly who they are
  // dealing with. A ratio rather than a share, because it is the size of the
  // mismatch that decides: a man in armour does not hand over his purse to a
  // starving miller, and a frail woman is right not to fight a strong man for
  // a loaf.
  const edge = Math.log2(defenderPower / Math.max(0.01, attackerPower));
  const resisted =
    rng.next() < clamp01(0.3 + (1 - defender.riskAversion) * 0.35 + edge * 0.55);

  if (!resisted) {
    return {
      attackerWon: true, attackerDied: false, defenderDied: false, resisted: false,
      attackerPower, defenderPower,
    };
  }

  // Squared, so a real mismatch decides the thing. A straight ratio made a
  // miller with a chisel a coin toss against a man in armour, which is not how
  // that goes.
  const a2 = attackerPower * attackerPower;
  const d2 = defenderPower * defenderPower;
  const attackerWon = rng.next() < clamp01(a2 / (a2 + d2));

  // Losing a fight is usually a beating. It is a killing when the winner had
  // something sharp, and much less often when the loser was wearing armour.
  const baseLethality = 0.05;
  const attackerDied =
    !attackerWon && rng.next() < clamp01(baseLethality * dArms.lethality * aArms.guarded);
  const defenderDied =
    attackerWon && rng.next() < clamp01(baseLethality * aArms.lethality * dArms.guarded);

  return { attackerWon, attackerDied, defenderDied, resisted: true, attackerPower, defenderPower };
}

/**
 * How badly this person needs to do something about it. Feeds the scoring in
 * native cognition; at zero they behave normally, at one they are out of
 * options and know it.
 */
export function desperation(s: Starvation): number {
  if (!s.desperate) return 0;
  return clamp01((s.days - DAYS_TO_DESPERATION + 1) / (DAYS_TO_DEATH - DAYS_TO_DESPERATION + 1));
}

// ---------------------------------------------------------------------------
// Condition
// ---------------------------------------------------------------------------

/**
 * Condition is the one part of a person's strength they build themselves. A
 * shift of real work raises it, idleness and hunger wear it down, and age sets
 * the ceiling it can reach.
 */
export function conditionCeiling(age: number): number {
  return clamp01(ageFactor(age));
}

export function workedAShift(db: DB, who: Character, tick: number): void {
  const ceiling = conditionCeiling(who.age);
  const next = Math.min(ceiling, (who.condition ?? 0.5) + 0.035);
  run(db, 'UPDATE characters SET condition = ? WHERE id = ?', next, who.id);
  void tick;
}

/** Called once a day: bodies that are not used, and are not fed, decline. */
export function conditionDrift(db: DB, tick: number): void {
  void tick;
  const rows = all<{ id: string; age_years: number; condition: number; food_days: number }>(
    db,
    'SELECT id, age_years, condition, food_days FROM characters WHERE alive = 1',
  );
  for (const r of rows) {
    const days = Math.max(0, Math.floor(-r.food_days));
    const hungerLoss = days >= 2 ? 0.03 * (days - 1) : 0;
    const idleLoss = 0.012;
    const next = clamp01(Math.min(conditionCeiling(r.age_years), r.condition - idleLoss - hungerLoss));
    run(db, 'UPDATE characters SET condition = ? WHERE id = ?', next, r.id);
  }
}

// ---------------------------------------------------------------------------
// Growing old
// ---------------------------------------------------------------------------
//
// One real year is a hundred years of a life here. At the world's default pace
// that works out at roughly twenty-two world days to the year, and it is
// written as world days rather than as real seconds on purpose: aging should
// not stop because somebody slowed the clock down, or race because they sped it
// up. The lifetimes are a property of the world, not of the server.

// Moved to core/types.ts to break a cycle; re-exported so nothing else moves.
export { DAYS_PER_YEAR };

/** Ages everybody by one day. Returns whoever died of it. */
export function ageEveryone(db: DB, tick: number, rng: Rng): { id: ID; name: string; age: number }[] {
  const perDay = 1 / DAYS_PER_YEAR;
  run(db, 'UPDATE characters SET age_years = age_years + ? WHERE alive = 1', perDay);

  const dead: { id: ID; name: string; age: number }[] = [];
  for (const c of all<{ id: string; name: string; age_years: number }>(
    db,
    'SELECT id, name, age_years FROM characters WHERE alive = 1 AND age_years > 62',
  )) {
    // The chance of not seeing another day climbs steeply after seventy. Nobody
    // has a fixed span; some hold on into their nineties and some do not.
    const over = c.age_years - 62;
    const daily = Math.min(0.06, (over * over) / 26_000);
    if (rng.next() < daily) {
      die(db, c.id, tick, 'age');
      dead.push({ id: c.id, name: c.name, age: Math.floor(c.age_years) });
    }
  }
  return dead;
}

/**
 * Whether this is a meal at all. The one place that answers the question, so
 * that the affordance list, the decision layer and the engine cannot disagree
 * about it - which is exactly how "grain is not food" came to be true in one
 * file and false in another.
 */
export function canEat(what: string): boolean {
  return (FOOD_VALUE[what] ?? 0) > 0;
}
