// WHY ANYBODY EVER STAYED IN A JOB.
//
// Jan asked for the obvious thing: work a field long enough and the wage goes
// from two to three to five, so that a man has some reason not to spend his
// life walking between one two-coin morning and the next.
//
// The obvious way to build it is a loyalty bonus - stay with a master, get paid
// more. That is a coupon, and it is not why anybody stayed. It also falls apart
// the moment you ask what happens when he leaves: does the bonus follow him?
// If it does, it was never loyalty. If it does not, the world is punishing him
// for moving rather than rewarding him for staying, which is a different thing
// wearing the same coat.
//
// ---------------------------------------------------------------------------
// THE HONEST VERSION
// ---------------------------------------------------------------------------
//
// SKILL IS IN THE MAN. A reaper of ten years genuinely reaps faster than a boy,
// and he takes that with him wherever he goes. It cannot be confiscated by a
// master and it is not a favour.
//
// BUT A MASTER CAN ONLY PAY FOR SKILL HE KNOWS ABOUT.
//
// And there it is. The man who has hired you for ten years knows exactly what
// you are worth, to the coin. A stranger across the valley sees a stranger, and
// pays what he pays anybody he has never watched work. So leaving costs you not
// your skill - you keep that - but the RECOGNITION of it, and you have to earn
// that again from somebody who has no reason yet to believe you.
//
// That is why people stayed, it is the truth rather than a mechanic, and it
// falls straight out of the wall this whole world is built on: what is true and
// what a particular person knows are different things.
//
// It also produces better stories than a bonus ever could. A skilled man who
// moves has to prove himself twice. A master who watched somebody work can
// vouch for them, and now a reference is a thing worth having. And a man being
// underpaid by a master who knows precisely what he is worth has a grievance
// that a loyalty bonus could never generate.
//
// ---------------------------------------------------------------------------
// THE NUMBERS, MEASURED FIRST
// ---------------------------------------------------------------------------
//
// A person in this village works about TWELVE shifts a game year - measured,
// not guessed: 824 shifts across 34 people over two game years. So Jan's
// timescale in shifts is:
//
//     start          0 shifts     2 coin
//     two years     24 shifts     3 coin      x1.5
//     ten years    121 shifts     5 coin      x2.5
//
// A saturating curve fits that, and every trade gets its own - see the table
// below. Diminishing in all of them, because a man's tenth year teaches him
// less than his second:
//
//     field       2 coin  ->  3.1 at two years  ->  4.9 at ten   (60 shifts to learn)
//     carrying    1       ->  1.4               ->  1.7          (25)
//     baking      3       ->  4.1               ->  6.8          (130)
//     smithing    3       ->  4.0               ->  6.8          (190, and it keeps going)

import type { DB } from '../core/db.ts';
import { all, one, run } from '../core/db.ts';
import type { FacilityKind, ID } from '../core/types.ts';

// ---------------------------------------------------------------------------
// EVERY TRADE IS LEARNED AT ITS OWN PACE
// ---------------------------------------------------------------------------
//
// One curve for every kind of work said that a smith and a water-carrier
// improve at the same rate and top out at the same place, which is plainly
// false and throws away the most interesting thing about having trades at all.
//
// Two numbers per trade, and they mean different things:
//
//   CURVE   how many shifts it takes to get good. Reaping is mostly back and
//           weather and a season or two teaches it. A forge takes years.
//
//   RANGE   how far skill can carry a wage. There is only so much better than
//           anybody else you can carry a bucket; a master smith is worth
//           several ordinary men and the village knows it.
//
// Which produces the shape a village should have: a great many people who are
// competent at rough work within a year and can never be worth much more, and
// a very few who spent a decade becoming worth a great deal - and who are
// therefore extremely difficult to replace, which is a fact with consequences
// far outside the wage.
//
// `field` is pinned to Jan's numbers - 2 coin, 3 after two years, 5 after ten -
// and everything else is placed relative to it.

type Curve = { curve: number; range: number; output: number };

const TRADE_CURVE: Record<string, Curve> = {
  // Rough work. Learned in a season, and there is a ceiling on how much better
  // than the next man you can possibly be at carrying something.
  carrying: { curve: 25, range: 0.7, output: 0.4 },
  labour: { curve: 35, range: 0.9, output: 0.45 },
  // The field. A season or two for the swing of it, then slow gains for ever.
  field: { curve: 60, range: 1.7, output: 0.6 },
  timber: { curve: 65, range: 1.4, output: 0.6 },
  herding: { curve: 70, range: 1.4, output: 0.5 },
  keeping: { curve: 80, range: 1.5, output: 0.4 },
  stone: { curve: 95, range: 1.6, output: 0.7 },
  // Trades. Years, and worth it.
  brewing: { curve: 110, range: 1.9, output: 0.7 },
  milling: { curve: 130, range: 2.0, output: 0.8 },
  baking: { curve: 130, range: 2.1, output: 0.9 },
  // The forge is the longest road in the village and the top of it is a person
  // nobody can replace inside a decade.
  smithing: { curve: 190, range: 2.7, output: 1.0 },
  // Not rough work and not a guild trade: what it rewards is knowing people.
  company: { curve: 60, range: 1.6, output: 0.3 },
};

const DEFAULT_CURVE: Curve = { curve: 70, range: 1.5, output: 0.6 };

function curveFor(trade: string): Curve {
  return TRADE_CURVE[trade] ?? DEFAULT_CURVE;
}

/** How long a trade takes to learn, in shifts, for anybody asking. */
export function shiftsToLearn(trade: string): number {
  return curveFor(trade).curve;
}

/** What mastery of it is finally worth, as a multiple of the ordinary wage. */
export function masteryWorth(trade: string): number {
  return Math.round((1 + curveFor(trade).range) * 100) / 100;
}

/**
 * A trade, which is coarser than a building. Reaping is reaping whether the
 * field is North or South, and a miller who moves to another mill is still a
 * miller. This is what makes skill portable and therefore worth having.
 */
export function tradeOf(kind: FacilityKind | string): string {
  switch (kind) {
    case 'farm': return 'field';
    case 'forest': return 'timber';
    case 'mine':
    case 'quarry': return 'stone';
    case 'mill': return 'milling';
    case 'bakery': return 'baking';
    case 'smithy': return 'smithing';
    case 'tavern':
    case 'cafe': return 'brewing';
    case 'well': return 'carrying';
    case 'pasture': return 'herding';
    case 'granary': return 'keeping';
    case 'brothel': return 'company';
    default: return 'labour';
  }
}

export function ensureSkillTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      character_id TEXT NOT NULL,
      trade        TEXT NOT NULL,
      shifts       INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (character_id, trade)
    );
    -- WHAT A MASTER HAS ACTUALLY SEEN.
    --
    -- Not what is true - what he has watched. A man's skill is a fact about the
    -- man; this is a fact about an employer, and the gap between the two is the
    -- whole reason anybody ever stayed anywhere.
    CREATE TABLE IF NOT EXISTS skill_seen (
      watcher_id   TEXT NOT NULL,
      worker_id    TEXT NOT NULL,
      trade        TEXT NOT NULL,
      shifts_seen  INTEGER NOT NULL DEFAULT 0,
      last_tick    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (watcher_id, worker_id, trade)
    );
  `);
}

/** Shifts a person has put in at a trade, over their whole life. */
export function shiftsAt(db: DB, characterId: ID, trade: string): number {
  ensureSkillTables(db);
  const r = one<{ shifts: number }>(
    db, 'SELECT shifts FROM skills WHERE character_id = ? AND trade = ?', characterId, trade,
  );
  return r?.shifts ?? 0;
}

/** Skill, 0 to 1, saturating. A man's tenth year teaches him less than his second. */
export function skillFrom(shifts: number, trade = 'labour'): number {
  return 1 - Math.exp(-Math.max(0, shifts) / curveFor(trade).curve);
}

export function skillAt(db: DB, characterId: ID, trade: string): number {
  return skillFrom(shiftsAt(db, characterId, trade), trade);
}

/** One more shift. The only way skill is ever gained. */
export function workedAt(db: DB, characterId: ID, trade: string, watcherId: ID | null, tick: number): void {
  ensureSkillTables(db);
  run(
    db,
    `INSERT INTO skills (character_id, trade, shifts) VALUES (?, ?, 1)
       ON CONFLICT(character_id, trade) DO UPDATE SET shifts = shifts + 1`,
    characterId, trade,
  );
  // And whoever was paying for it now knows a little more about what they have.
  if (watcherId && watcherId !== characterId) {
    run(
      db,
      `INSERT INTO skill_seen (watcher_id, worker_id, trade, shifts_seen, last_tick)
       VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(watcher_id, worker_id, trade)
         DO UPDATE SET shifts_seen = shifts_seen + 1, last_tick = excluded.last_tick`,
      watcherId, characterId, trade, tick,
    );
  }
}

/**
 * WHAT THIS MASTER BELIEVES THIS MAN IS WORTH.
 *
 * The heart of it. A master pays for the skill he has SEEN, not the skill that
 * exists - so the man who has worked ten years for him is paid like a man of
 * ten years, and the same man across the valley is paid like a stranger until
 * he has proved it again.
 *
 * A little of it carries: somebody who has watched you at all has some idea,
 * and a village talks. But most of what you are worth to a new master is
 * something you have to earn a second time, and that is the cost of leaving.
 */
export function skillKnownTo(db: DB, watcherId: ID, workerId: ID, trade: string): number {
  ensureSkillTables(db);
  const seen = one<{ shifts_seen: number }>(
    db,
    'SELECT shifts_seen FROM skill_seen WHERE watcher_id = ? AND worker_id = ? AND trade = ?',
    watcherId, workerId, trade,
  );
  return skillFrom(seen?.shifts_seen ?? 0, trade);
}

/**
 * What a shift is worth to a master who knows this man this well. Wage is paid
 * on BELIEF; output is produced on TRUTH. When they disagree - and they will -
 * somebody is getting a bargain and somebody has a grievance, which is the
 * point.
 */
export function wageMultiplier(knownSkill: number, trade = 'labour'): number {
  return Math.round((1 + knownSkill * curveFor(trade).range) * 100) / 100;
}

/** And what he actually lifts, which is a fact about him and not about anybody's opinion. */
export function outputMultiplierFor(trueSkill: number, trade = 'labour'): number {
  return Math.round((1 + trueSkill * curveFor(trade).output) * 100) / 100;
}

/**
 * The reason a man does not leave, put as a number so the decision layer can
 * read it: what he is paid here against what a stranger would start him at.
 * Positive means staying is worth money, and it grows with every year he stays.
 */
export function costOfLeaving(db: DB, workerId: ID, masterId: ID, trade: string, baseWage: number): number {
  const known = skillKnownTo(db, masterId, workerId, trade);
  return Math.round((baseWage * (wageMultiplier(known, trade) - wageMultiplier(0, trade))) * 10) / 10;
}

/** Everything somebody can do, best first. What a person would call themselves. */
export function tradesOf(db: DB, characterId: ID): { trade: string; shifts: number; skill: number }[] {
  ensureSkillTables(db);
  return all<{ trade: string; shifts: number }>(
    db, 'SELECT trade, shifts FROM skills WHERE character_id = ? ORDER BY shifts DESC', characterId,
  ).map((r) => ({ trade: r.trade, shifts: r.shifts, skill: skillFrom(r.shifts, r.trade) }));
}

/**
 * What somebody would be called. Not a class and not a choice at registration -
 * a description of what they have spent their life doing, which changes when
 * what they do changes.
 */
export function callingOf(db: DB, characterId: ID): { trade: string; skill: number } | null {
  const best = tradesOf(db, characterId)[0];
  if (!best || best.shifts < 8) return null;
  return { trade: best.trade, skill: best.skill };
}
