// CHILDREN, AND WHY A VILLAGE THAT CANNOT HAVE THEM IS NOT A WORLD.
//
// Jan put it plainly: people die and nobody replaces them. Every death was
// therefore permanent, every run ended smaller than it began, and a hundred and
// twenty days of simulation could only ever be a decline. A world without
// birth is not a slow world; it is a closing one.
//
// It also cost the intimate layer most of its meaning. The constitution says
// what follows an intimacy is "a stronger bond, or regret, or something to keep
// quiet, or A CHILD, or jealousy in a third person, or gossip" - and of those
// six, the child was the only one not built. Which left the most consequential
// thing two people can do to each other as a number moving.
//
// ---------------------------------------------------------------------------
// THE TIMESCALE, CHECKED FIRST
// ---------------------------------------------------------------------------
//
//   a game year        22 game days   =  88 phases   =  3.7 real days at brisk
//   nine months        3/4 of that    =  66 phases   =  2.8 real days
//
// So a player who fathers a child on Monday meets it on Thursday. That is fast
// enough to be part of a life somebody is actually living and slow enough that
// it is not a button.
//
// `GESTATION_PHASES` was 360, which is 4.1 game YEARS - an elephant. It had
// never fired, so nobody had noticed.
//
// A child cannot work until about twelve, which is 44 real days away. That is
// the honest shape of the thing and it should not be softened: a child is a
// mouth for a long time before it is a pair of hands, which is exactly why
// having one is a decision and not a reward.

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { Gender, ID } from '../core/types.ts';
import type { Rng } from '../core/util.ts';
import { DAYS_PER_YEAR, MOTIVATIONS } from '../core/types.ts';
import type { Motivation } from '../core/types.ts';
import { PHASES_PER_YEAR } from './seasons.ts';

/** Nine months of a year that is 88 phases long. */
export const GESTATION_PHASES = Math.round(PHASES_PER_YEAR * 0.75);

/** Before this, a child is a mouth. After it, a pair of hands. */
export const WORKING_AGE = 12;

/** Ages between which a woman may conceive. */
export const FERTILE_FROM = 18;
export const FERTILE_TO = 42;

export type Pregnancy = {
  id: string;
  motherId: ID;
  fatherId: ID | null;
  conceivedTick: number;
  dueTick: number;
  /** Whether the village knows. A pregnancy is a fact before it is news. */
  known: boolean;
  bornTick: number | null;
  outcome: string | null;
};

export function ensureBirthTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pregnancies (
      id             TEXT PRIMARY KEY,
      mother_id      TEXT NOT NULL,
      -- Null when she will not say, which is itself a fact about the village.
      father_id      TEXT,
      conceived_tick INTEGER NOT NULL,
      due_tick       INTEGER NOT NULL,
      known          INTEGER NOT NULL DEFAULT 0,
      born_tick      INTEGER,
      outcome        TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_preg_mother ON pregnancies(mother_id, born_tick);
    CREATE INDEX IF NOT EXISTS idx_preg_due ON pregnancies(due_tick, born_tick);
  `);
}

const hydrate = (r: {
  id: string; mother_id: string; father_id: string | null; conceived_tick: number;
  due_tick: number; known: number; born_tick: number | null; outcome: string | null;
}): Pregnancy => ({
  id: r.id,
  motherId: r.mother_id,
  fatherId: r.father_id,
  conceivedTick: r.conceived_tick,
  dueTick: r.due_tick,
  known: r.known === 1,
  bornTick: r.born_tick,
  outcome: r.outcome,
});

export function pregnancyOf(db: DB, motherId: ID): Pregnancy | null {
  ensureBirthTables(db);
  const r = one<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM pregnancies WHERE mother_id = ? AND born_tick IS NULL', motherId,
  );
  return r ? hydrate(r) : null;
}

export function isPregnant(db: DB, motherId: ID): boolean {
  return pregnancyOf(db, motherId) !== null;
}

/**
 * Whether this could begin at all. Deliberately narrow and checked against the
 * world rather than against a flag: she must be a living adult woman inside the
 * fertile years and not already carrying.
 */
export function couldConceive(
  db: DB,
  mother: { id: ID; gender: Gender; age: number; alive: boolean },
): boolean {
  return (
    mother.alive &&
    mother.gender === 'f' &&
    mother.age >= FERTILE_FROM &&
    mother.age <= FERTILE_TO &&
    !isPregnant(db, mother.id)
  );
}

/**
 * Begin one.
 *
 * The chance is per intimacy and deliberately modest. It is NOT a reward for
 * repetition and it is not a certainty: a couple who want a child may go a
 * season without one, and two people who did not want one may be very
 * surprised. Both of those are the point.
 */
export function conceive(
  db: DB,
  motherId: ID,
  fatherId: ID | null,
  tick: number,
  rng: Rng,
  chance = 0.22,
): Pregnancy | null {
  ensureBirthTables(db);
  if (!rng.chance(chance)) return null;
  const id = `preg_${motherId}_${tick}`;
  const due = tick + GESTATION_PHASES;
  run(
    db,
    `INSERT OR IGNORE INTO pregnancies (id, mother_id, father_id, conceived_tick, due_tick, known)
     VALUES (?, ?, ?, ?, ?, 0)`,
    id, motherId, fatherId, tick, due,
  );
  return pregnancyOf(db, motherId);
}

/**
 * How far along, 0 to 1. What perception reads to decide whether it shows -
 * because a pregnancy becomes visible before it is announced, and being seen
 * is not the same as having said.
 */
export function howFarAlong(p: Pregnancy, tick: number): number {
  const span = Math.max(1, p.dueTick - p.conceivedTick);
  return Math.max(0, Math.min(1, (tick - p.conceivedTick) / span));
}

/** It shows from about the fifth month, whatever anybody has been told. */
export function showing(p: Pregnancy, tick: number): boolean {
  return howFarAlong(p, tick) > 0.5;
}

/**
 * Whoever is due. The caller does the actual birth, because bringing a person
 * into the world means writing a character, and that belongs to the engine.
 */
export function due(db: DB, tick: number): Pregnancy[] {
  ensureBirthTables(db);
  return all<Parameters<typeof hydrate>[0]>(
    db, 'SELECT * FROM pregnancies WHERE born_tick IS NULL AND due_tick <= ?', tick,
  ).map(hydrate);
}

export function recordBirth(db: DB, pregnancyId: string, tick: number, outcome: string): void {
  run(
    db, 'UPDATE pregnancies SET born_tick = ?, outcome = ? WHERE id = ?', tick, outcome, pregnancyId,
  );
}

/**
 * HOW A BIRTH GOES.
 *
 * Not a coin flip on a life. The risk is real, because in a village with no
 * physician it was, and because a birth that cannot go wrong is a birth that
 * costs nothing - but it is weighted by the things that actually mattered:
 * how well fed she is, what condition she is in, and her age.
 *
 * The numbers are set so that the ordinary case is a healthy child and a living
 * mother, and the bad case is uncommon enough to be a tragedy rather than a
 * mechanic.
 */
export function birthOutcome(
  mother: { age: number; condition: number; foodDays: number },
  rng: Rng,
): { child: boolean; motherLives: boolean; why: string } {
  const strength =
    Math.max(0, Math.min(1, mother.condition)) * 0.5 +
    Math.max(0, Math.min(1, (mother.foodDays + 2) / 8)) * 0.35 +
    (mother.age >= 20 && mother.age <= 34 ? 0.15 : 0.05);

  // A hard birth is far likelier when she is worn out or has been going hungry.
  const hard = 0.14 * (1.6 - strength);
  if (!rng.chance(hard)) return { child: true, motherLives: true, why: 'birth.well' };

  // It went badly. Which way is decided separately, so that "the child did not
  // live" and "she did not live" are different griefs and not one event.
  if (rng.chance(0.6)) return { child: false, motherLives: true, why: 'birth.stillborn' };
  return { child: true, motherLives: false, why: 'birth.motherLost' };
}

/**
 * A name for somebody who has just arrived. Drawn from the same well the seed
 * uses, so a child does not read as a different species from its parents.
 */
const GIVEN_F = ['Ana', 'Bess', 'Cass', 'Dell', 'Elin', 'Fenn', 'Gwen', 'Hana', 'Isa', 'Juna', 'Kest', 'Lira', 'Mira', 'Nessa', 'Orla', 'Pia', 'Rina', 'Sela', 'Tova', 'Vess'];
const GIVEN_M = ['Aldo', 'Bram', 'Corin', 'Dov', 'Eryk', 'Finn', 'Garth', 'Hale', 'Ivo', 'Joss', 'Kell', 'Loy', 'Mads', 'Nol', 'Orin', 'Pell', 'Rask', 'Sten', 'Tam', 'Vurn'];

export function nameChild(db: DB, gender: Gender, surname: string, rng: Rng): string {
  const pool = gender === 'f' ? GIVEN_F : GIVEN_M;
  // Not the name of somebody already living. A village of two Miras is
  // realistic and unreadable, and this is a game before it is a census.
  const taken = new Set(
    all<{ name: string }>(db, 'SELECT name FROM characters WHERE alive = 1').map((r) => r.name.split(' ')[0]),
  );
  const free = pool.filter((n) => !taken.has(n));
  const list = free.length > 0 ? free : pool;
  return `${list[rng.int(list.length)]} ${surname}`;
}

/** A child takes its father's family name where there is one, else its mother's. */
export function surnameFor(fatherName: string | null, motherName: string): string {
  const from = fatherName ?? motherName;
  const parts = from.trim().split(' ');
  return parts.length > 1 ? parts[parts.length - 1] : from;
}

/**
 * WHAT A CHILD COSTS AND WHEN IT STOPS COSTING.
 *
 * Children eat. Not as much as an adult, but every day, from the first, and for
 * about twelve years before they can lift anything. That is the whole economics
 * of a family and it should never be smoothed away: a child is a mouth long
 * before it is a pair of hands, which is why having one is a decision.
 */
export function childAppetite(age: number): number {
  if (age >= WORKING_AGE) return 1;
  // A baby eats little; a boy of ten eats nearly like a man.
  return Math.max(0.35, Math.min(1, 0.35 + (age / WORKING_AGE) * 0.65));
}

export function canWork(age: number): boolean {
  return age >= WORKING_AGE;
}

/** Everybody's children, living. What a parent is actually working for. */
export function childrenOf(db: DB, parentId: ID): { id: ID; name: string; age: number }[] {
  return all<{ id: string; name: string; age_years: number }>(
    db,
    `SELECT c.id, c.name, c.age_years FROM characters c
       JOIN bonds b ON b.b_id = c.id
      WHERE b.a_id = ? AND b.kind = 'parent' AND c.alive = 1
      ORDER BY c.age_years DESC`,
    parentId,
  ).map((r) => ({ id: r.id, name: r.name, age: Math.floor(r.age_years) }));
}

/** How many years of a game year one day of ageing is. Kept here for the tests. */
export const YEARS_PER_DAY = 1 / DAYS_PER_YEAR;

// ---------------------------------------------------------------------------
// Putting a person into the world
// ---------------------------------------------------------------------------

/**
 * A CHILD IS A REAL INHABITANT FROM ITS FIRST DAY.
 *
 * Not a counter on a parent, not a token that matures into a villager. It has a
 * name, a place, parents, a nature of its own, an empty purse and an appetite -
 * and from the first morning it is somebody the rest of the village can see,
 * speak to, feed, or fail to feed.
 *
 * The one thing it cannot do is work, for about twelve years. That is the whole
 * economics of a family and it is not softened anywhere: a child is a mouth
 * long before it is a pair of hands.
 *
 * Its nature is drawn rather than inherited. Two warm parents may raise a
 * watchful child, which is true of people and keeps a nature what the world
 * says it is - an initial condition, never a destiny.
 */
export function bearChild(
  db: DB,
  args: {
    id: string;
    name: string;
    gender: Gender;
    attractedTo: Gender[];
    placeId: ID;
    motherId: ID;
    fatherId: ID | null;
    natureId: string;
    sensitivities: string;
    motivation: string;
    needs: string;
    tick: number;
  },
): ID | null {
  const exists = one<{ id: string }>(db, 'SELECT id FROM characters WHERE id = ?', args.id);
  if (exists) return null;
  run(
    db,
    `INSERT INTO characters
       (id, name, account_id, mind, tier, nature, sensitivities, gender, attracted_to, house_id, age,
        alive, place_id, coin, office, motivation, needs, risk_aversion, busy_until_tick, busy_with,
        intent_quota, standing, visual_identity_id, controller_token, steward_mode, age_years,
        food_days, condition)
     VALUES (?, ?, NULL, 'native', 3, ?, ?, ?, ?, NULL, 0,
        1, ?, 0, 'none', ?, ?, 0.5, 0, NULL,
        12, 0.5, NULL, NULL, 0, 0,
        2, 0.5)`,
    args.id,
    args.name,
    args.natureId,
    args.sensitivities,
    args.gender,
    JSON.stringify(args.attractedTo),
    args.placeId,
    args.motivation,
    args.needs,
  );
  return args.id;
}

/**
 * WHOM A CHILD WILL ONE DAY BE DRAWN TO.
 *
 * Written at birth, like a nature: an initial condition, not a destiny, and
 * not inherited. It has to be written SOMEWHERE, because `bearChild` used to
 * store `'[]'` and nothing ever wrote the column again - so every child born
 * in the village was `bond.block.notDrawn` to everybody for life, and a third
 * generation was impossible by construction. The mix is roughly the seed's.
 */
export function drawAttraction(gender: Gender, rng: Rng): Gender[] {
  const other: Gender = gender === 'm' ? 'f' : 'm';
  const roll = rng.next();
  if (roll < 0.86) return [other];
  if (roll < 0.95) return [other, gender];
  return [gender];
}

/**
 * What a newborn wants. The first version of this wrote two keys that are not
 * motivations at all (`BELONGING`, `SECURITY`), so the next generation had no
 * drives the decision layer could read. A child keeps itself alive and close
 * to its kin, and carries one further leaning drawn at random - the seed's
 * adults each have a shape of their own, and so should theirs.
 */
export function newbornMotivation(rng: Rng): Partial<Record<Motivation, number>> {
  const out: Partial<Record<Motivation, number>> = { SURVIVAL: 0.35, KIN: 0.3, STATUS: 0.15 };
  const leaning = rng.pick(MOTIVATIONS);
  out[leaning] = (out[leaning] ?? 0) + 0.2;
  return out;
}

/**
 * The living children these parents already have - so a newborn can be given
 * its brothers and sisters. `kinOf` reads bonds and nothing else; without a
 * sibling bond two children of one mother are strangers to the ladder, and
 * `heirOf` cannot find them either.
 */
export function siblingsOf(db: DB, motherId: ID, fatherId: ID | null, except: ID): ID[] {
  const rows = all<{ id: string }>(
    db,
    `SELECT DISTINCT c.id FROM bonds b JOIN characters c ON c.id = b.b_id
      WHERE b.kind = 'parent' AND b.until IS NULL AND c.alive = 1 AND c.id != ?
        AND (b.a_id = ? OR (? IS NOT NULL AND b.a_id = ?))`,
    except, motherId, fatherId, fatherId,
  );
  return rows.map((r) => r.id);
}

/** Take somebody out of the world, with a cause on the record. */
export function endLife(db: DB, characterId: ID, cause: string, tick: number): void {
  run(
    db,
    'UPDATE characters SET alive = 0, died_tick = ?, death_cause = ? WHERE id = ? AND alive = 1',
    tick, cause, characterId,
  );
}

// ---------------------------------------------------------------------------
// A CHILD BORN OUTSIDE A MARRIAGE
// ---------------------------------------------------------------------------
//
// A woman who sells company can conceive too - less often than a wife, and the
// reason is not biology. It is that somebody whose living depends on not being
// pregnant takes care not to be, and a wife lying with her husband is not
// trying to avoid anything. The number differs because the CIRCUMSTANCES
// differ, which is the only kind of difference this world is allowed to have.
//
// What follows is where it gets interesting, and it is not about shame.
//
//   the child is born, and it is nobody's fault but it is somebody's child
//   the village finds out, or does not
//   the father's standing falls - for NEGLECT, not for the act
//   he may buy it back: a little every month, or a settlement at once
//
// And the two ways of buying it back are deliberately not equivalent:
//
//   settlement        100 coin, once, and he is done
//   maintenance       5 coin a month, which passes 100 inside two years
//                     and does not stop for twelve
//
// A rich man pays less and is finished. A poor man pays more and is never
// finished. That is not an imbalance to be corrected - it is the whole point,
// and it is the truest thing in this file: the same guilt at a different price
// depending on what you had when you incurred it.

/** A month of a year that is 88 phases long. */
export const MONTH_PHASES = Math.round(PHASES_PER_YEAR / 12);

/** What a settlement costs: about a third of a year of a labourer's life. */
export const SETTLEMENT_COIN = 100;

/** And what it costs to go on owing instead. */
export const MAINTENANCE_COIN = 5;

/** How far standing falls when a village learns a man has a child he ignores. */
export const NEGLECT_STANDING = -0.25;

/**
 * How likely a conception is, by the circumstances of it. Not a moral scale -
 * a practical one. Somebody whose living depends on not conceiving takes care;
 * a wife lying with her husband is not trying to avoid anything.
 */
export function conceptionChance(context: 'married' | 'bonded' | 'casual' | 'paid'): number {
  switch (context) {
    case 'married': return 0.22;
    case 'bonded': return 0.16;
    case 'casual': return 0.12;
    case 'paid': return 0.05;
    default: return 0.12;
  }
}

export type Support = {
  id: string;
  fatherId: ID;
  motherId: ID;
  childId: ID | null;
  /** Whether the village knows whose it is. A secret costs nothing until it is not one. */
  acknowledged: boolean;
  settled: boolean;
  paidTotal: number;
  lastPaidTick: number;
  missedMonths: number;
  openedTick: number;
};

export function ensureSupportTable(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS child_support (
      id             TEXT PRIMARY KEY,
      father_id      TEXT NOT NULL,
      mother_id      TEXT NOT NULL,
      child_id       TEXT,
      acknowledged   INTEGER NOT NULL DEFAULT 0,
      settled        INTEGER NOT NULL DEFAULT 0,
      paid_total     REAL NOT NULL DEFAULT 0,
      last_paid_tick INTEGER NOT NULL DEFAULT 0,
      missed_months  INTEGER NOT NULL DEFAULT 0,
      opened_tick    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_father ON child_support(father_id, settled);
  `);
}

const hydrateSupport = (r: {
  id: string; father_id: string; mother_id: string; child_id: string | null;
  acknowledged: number; settled: number; paid_total: number; last_paid_tick: number;
  missed_months: number; opened_tick: number;
}): Support => ({
  id: r.id,
  fatherId: r.father_id,
  motherId: r.mother_id,
  childId: r.child_id,
  acknowledged: r.acknowledged === 1,
  settled: r.settled === 1,
  paidTotal: r.paid_total,
  lastPaidTick: r.last_paid_tick,
  missedMonths: r.missed_months,
  openedTick: r.opened_tick,
});

/** Open an obligation. A child born outside a marriage has a father regardless. */
export function openSupport(
  db: DB,
  fatherId: ID,
  motherId: ID,
  childId: ID | null,
  tick: number,
  acknowledged: boolean,
): Support | null {
  ensureSupportTable(db);
  const id = `sup_${childId ?? motherId}_${tick}`;
  run(
    db,
    `INSERT OR IGNORE INTO child_support
       (id, father_id, mother_id, child_id, acknowledged, settled, paid_total, last_paid_tick, missed_months, opened_tick)
     VALUES (?, ?, ?, ?, ?, 0, 0, ?, 0, ?)`,
    id, fatherId, motherId, childId, acknowledged ? 1 : 0, tick, tick,
  );
  const r = one<Parameters<typeof hydrateSupport>[0]>(db, 'SELECT * FROM child_support WHERE id = ?', id);
  return r ? hydrateSupport(r) : null;
}

export function openSupportsOf(db: DB, fatherId: ID): Support[] {
  ensureSupportTable(db);
  return all<Parameters<typeof hydrateSupport>[0]>(
    db, 'SELECT * FROM child_support WHERE father_id = ? AND settled = 0', fatherId,
  ).map(hydrateSupport);
}

/** Somebody said it out loud. Until now it cost him nothing. */
export function acknowledge(db: DB, supportId: string): void {
  run(db, 'UPDATE child_support SET acknowledged = 1 WHERE id = ?', supportId);
}

/** What is owed this month, and whether he is behind. */
export function supportDue(db: DB, tick: number): Support[] {
  ensureSupportTable(db);
  return all<Parameters<typeof hydrateSupport>[0]>(
    db,
    `SELECT * FROM child_support
      WHERE settled = 0 AND acknowledged = 1 AND ? - last_paid_tick >= ?`,
    tick, MONTH_PHASES,
  ).map(hydrateSupport);
}

/**
 * A month's keep, handed over. Moves no coin itself - the engine does that,
 * because coin only ever moves in one place.
 */
export function recordMaintenance(db: DB, supportId: string, amount: number, tick: number): void {
  run(
    db,
    `UPDATE child_support
        SET paid_total = paid_total + ?, last_paid_tick = ?, missed_months = 0
      WHERE id = ?`,
    amount, tick, supportId,
  );
}

/** He found the whole sum. It is over, and the village will say so. */
export function recordSettlement(db: DB, supportId: string, amount: number, tick: number): void {
  run(
    db,
    `UPDATE child_support
        SET settled = 1, paid_total = paid_total + ?, last_paid_tick = ?, missed_months = 0
      WHERE id = ?`,
    amount, tick, supportId,
  );
}

/** Another month gone by with nothing handed over. */
export function recordMissed(db: DB, supportId: string): void {
  run(db, 'UPDATE child_support SET missed_months = missed_months + 1 WHERE id = ?', supportId);
}

/**
 * WHAT NEGLECT DOES TO A MAN'S NAME.
 *
 * Note what this is measured on: not the act, not the woman, not the child.
 * It is measured on MONTHS UNPAID. A man who provides for his child loses
 * nothing here however it was conceived, and a man who walks away loses more
 * every month he keeps walking. The village is judging what he does, which is
 * the only thing a village is entitled to judge.
 */
export function standingCostOf(s: Support): number {
  if (s.settled) return 0;
  if (!s.acknowledged) return 0;
  return Math.max(-0.6, NEGLECT_STANDING * Math.min(1, 0.4 + s.missedMonths * 0.2));
}

/** What he would have to find to be done with it. */
export function settlementFor(s: Support): number {
  // Whatever he has already handed over comes off it. A man who has paid for a
  // year does not start from nothing.
  return Math.max(0, Math.round((SETTLEMENT_COIN - s.paidTotal) * 10) / 10);
}

// ---------------------------------------------------------------------------
// WHO ACTUALLY FEEDS THE CHILD
// ---------------------------------------------------------------------------
//
// The obligation model above was too coarse, and Jan caught it: a child by a
// wife, a child by a lover and a child by a woman who was paid are three
// different situations, and what separates them is not shame. It is WHOSE
// LARDER THE CHILD EATS FROM.
//
//   WIFE      the child is in a household. Two people already pool everything
//             they have, and the child eats from the same store as its parents.
//             There is no obligation to open, because the marriage IS the
//             obligation, discharged daily and without anybody counting.
//
//   LOVER     no household. They are attached and may share what they have, but
//             there is no common store and no promise that there will be one.
//             So an obligation opens - and the village judges it far more
//             gently, because everyone can see he did not walk away.
//
//   PAID      no household, no attachment, and no reason anyone would assume he
//             would provide. The obligation is the whole of it, and neglect of
//             it is the whole of what he is judged for.
//
// A household is therefore the real unit, not the couple. It is what makes a
// family different from two people who are fond of each other: the difference
// is a shared larder, and children are the reason it matters.

export type Household = {
  /** Everyone who pools what they have. */
  members: ID[];
  /** The adults. Children eat from the store; they do not fill it. */
  providers: ID[];
  /** Everybody too young to work, who eats regardless. */
  dependents: ID[];
};

/**
 * The people whose stores are effectively one. Spouses and the betrothed pool;
 * their children under working age eat from that pool. A lover does NOT pool,
 * however deep the attachment - which is exactly the difference the obligation
 * model needs, and it is a difference about property rather than about feeling.
 */
export function householdOf(db: DB, characterId: ID): Household {
  const partners = all<{ a_id: string; b_id: string }>(
    db,
    `SELECT a_id, b_id FROM bonds
      WHERE kind IN ('spouse', 'betrothed') AND until IS NULL
        AND (a_id = ? OR b_id = ?)`,
    characterId, characterId,
  );
  const providers = new Set<ID>([characterId]);
  for (const p of partners) providers.add(p.a_id === characterId ? p.b_id : p.a_id);

  const dependents: ID[] = [];
  for (const parent of providers) {
    for (const child of childrenOf(db, parent)) {
      if (!canWork(child.age) && !providers.has(child.id)) dependents.push(child.id);
    }
  }
  return {
    members: [...providers, ...dependents],
    providers: [...providers],
    dependents: [...new Set(dependents)],
  };
}

/** Whether these two keep one larder. The whole question, in one line. */
export function shareAHousehold(db: DB, a: ID, b: ID): boolean {
  return householdOf(db, a).providers.includes(b);
}

export type ChildContext = 'household' | 'lover' | 'paid' | 'stranger';

/**
 * What kind of situation this child was born into. Read off the bond that
 * actually exists between the parents, never asserted.
 */
export function contextOfChild(
  db: DB,
  motherId: ID,
  fatherId: ID | null,
  wasPaid: boolean,
): ChildContext {
  if (!fatherId) return 'stranger';
  if (shareAHousehold(db, motherId, fatherId)) return 'household';
  if (wasPaid) return 'paid';
  const attached = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM bonds
      WHERE kind IN ('lover', 'companion') AND until IS NULL
        AND ((a_id = ? AND b_id = ?) OR (a_id = ? AND b_id = ?))`,
    motherId, fatherId, fatherId, motherId,
  );
  return attached && attached.n > 0 ? 'lover' : 'stranger';
}

/**
 * How hard the village takes it, by situation. Applied as a MULTIPLIER on the
 * neglect cost, so that in every case what is judged is still what he does
 * about it - the situation only decides how loudly.
 *
 * A man who fathered a child on a woman he was courting and then provides for
 * it barely registers. The same man who pays nothing is talked about either
 * way, and more so when nobody expected anything of him to begin with.
 */
export function judgementOf(context: ChildContext): number {
  switch (context) {
    case 'household': return 0;      // there is nothing to judge; they share a larder
    case 'lover': return 0.5;        // attached, and everyone can see he did not walk away
    case 'paid': return 1;
    case 'stranger': return 1.15;    // nobody even knew, which is its own kind of news
    default: return 1;
  }
}

/**
 * WHAT THE CHILD EATS FROM.
 *
 * Returns whose stores may feed this child, in the order they should be drawn
 * on. A child of a household eats from the household. A child outside one eats
 * from its mother, and from whatever its father hands over - which is why the
 * obligation exists at all and why neglecting it is not an abstraction.
 */
export function keptBy(db: DB, childId: ID): ID[] {
  const parents = all<{ a_id: string }>(
    db,
    "SELECT a_id FROM bonds WHERE kind = 'parent' AND b_id = ? AND until IS NULL",
    childId,
  ).map((r) => r.a_id);
  if (parents.length === 0) return [];
  const house = householdOf(db, parents[0]);
  // The household first, then any other parent who is not in it.
  const outside = parents.filter((p) => !house.providers.includes(p));
  return [...house.providers, ...outside];
}
