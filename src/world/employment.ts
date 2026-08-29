// EMPLOYMENT
//
// The rule this file exists to enforce:
//
//   A building without people is worth almost nothing.
//
// You can own the best mill in the village. If nobody will work for you, the
// mill stands idle. An employee is not a `+5 worker`; they are an inhabitant
// with a memory, a family, their own goals and an opinion about you. They
// decide whether to take the job, how well to do it, whether to skim from the
// till, and whether to walk out when somebody else offers more.
//
// This is where the material and the social ladders are welded together. A
// player with land and no friends cannot staff it. A player with no land and
// many friends can get things done anyway.

import { all, one, run, type DB } from '../core/db.ts';
import type { Character, Good, ID } from '../core/types.ts';
import { clamp, clamp01 } from '../core/util.ts';
import { getRelationship } from './relationships.ts';

export type Employment = {
  id: ID;
  employerId: ID;
  employeeId: ID;
  placeId: ID;
  wage: number;
  since: number;
  until: number | null;
  unpaidDays: number;
  /** Cumulative amount skimmed. Visible to the observer, not to the employer. */
  skimmed: number;
};

type Row = {
  id: string;
  employer_id: string;
  employee_id: string;
  place_id: string;
  wage: number;
  since: number;
  until: number | null;
  unpaid_days: number;
  skimmed: number;
};

const map = (r: Row): Employment => ({
  id: r.id,
  employerId: r.employer_id,
  employeeId: r.employee_id,
  placeId: r.place_id,
  wage: r.wage,
  since: r.since,
  until: r.until,
  unpaidDays: r.unpaid_days,
  skimmed: r.skimmed,
});

export function employmentOf(db: DB, employeeId: ID): Employment | null {
  const r = one<Row>(
    db,
    'SELECT * FROM employment WHERE employee_id = ? AND until IS NULL LIMIT 1',
    employeeId,
  );
  return r ? map(r) : null;
}

export function staffOf(db: DB, employerId: ID): Employment[] {
  return all<Row>(
    db,
    'SELECT * FROM employment WHERE employer_id = ? AND until IS NULL ORDER BY since',
    employerId,
  ).map(map);
}

export function staffAt(db: DB, placeId: ID): Employment[] {
  return all<Row>(
    db,
    'SELECT * FROM employment WHERE place_id = ? AND until IS NULL',
    placeId,
  ).map(map);
}

export function isEmployedAt(db: DB, characterId: ID, placeId: ID): boolean {
  return Boolean(
    one<{ id: string }>(
      db,
      'SELECT id FROM employment WHERE employee_id = ? AND place_id = ? AND until IS NULL',
      characterId,
      placeId,
    ),
  );
}

export function createEmployment(
  db: DB,
  id: ID,
  employerId: ID,
  employeeId: ID,
  placeId: ID,
  wage: number,
  tick: number,
): Employment {
  run(
    db,
    `INSERT INTO employment (id, employer_id, employee_id, place_id, wage, since, until, unpaid_days, skimmed)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 0)`,
    id,
    employerId,
    employeeId,
    placeId,
    wage,
    tick,
  );
  return { id, employerId, employeeId, placeId, wage, since: tick, until: null, unpaidDays: 0, skimmed: 0 };
}

export function endEmployment(db: DB, id: ID, tick: number): void {
  run(db, 'UPDATE employment SET until = ? WHERE id = ?', tick, id);
}

// ---------------------------------------------------------------------------
// Loyalty
// ---------------------------------------------------------------------------

/**
 * How much this employee is willing to give their employer. Derived entirely
 * from the feelings they already hold - there is no separate loyalty stat to
 * tune, so every point of it was earned or lost through something that
 * actually happened.
 *
 * Fear is included, but deliberately weakly and with a sting: a frightened
 * employee stays and steals. See `skimChance`.
 */
export function loyalty(db: DB, employeeId: ID, employerId: ID): number {
  const r = getRelationship(db, employeeId, employerId).dims;
  const earned = r.affection * 0.34 + r.trust * 0.3 + r.obligation * 0.2 + r.respect * 0.16;
  const coerced = r.fear * 0.12;
  const corrosive = r.rivalry * 0.4;
  return clamp(earned + coerced - corrosive, -1, 1);
}

/**
 * Would this person take the job? Familiarity matters as much as money: people
 * do not go to work for a stranger on the strength of the wage alone, and they
 * will refuse a good wage from someone they dislike.
 */
export function willAcceptOffer(
  db: DB,
  employee: Character,
  employerId: ID,
  wage: number,
  currentWage: number | null,
): { accept: boolean; reason: string } {
  const rel = getRelationship(db, employee.id, employerId).dims;
  const l = loyalty(db, employee.id, employerId);

  if (rel.familiarity < 0.12 && wage < 4) {
    return { accept: false, reason: 'does_not_know_you' };
  }
  if (l < -0.35) return { accept: false, reason: 'dislikes_you' };

  // Need makes people say yes to things they would otherwise refuse.
  const need = clamp01((employee.needs.coin ?? 0) * 0.6 + (employee.needs.hunger ?? 0) * 0.4);
  // Goodwill is worth roughly three coin of wage.
  const effective = wage + l * 3 + need * 4;
  const bar = currentWage !== null ? currentWage + 1.5 : 2.5;
  if (effective < bar) return { accept: false, reason: currentWage !== null ? 'already_employed_better' : 'wage_too_low' };
  return { accept: true, reason: 'accepted' };
}

/**
 * How much of a shift's output actually materialises. A resentful employee
 * does the minimum; a devoted one does more than they are paid for.
 */
export function effortMultiplier(l: number): number {
  return clamp(0.55 + l * 0.65, 0.35, 1.3);
}

/**
 * The chance a shift quietly loses some output. Rises with resentment and with
 * every day the wage has gone unpaid. Nobody tells the employer.
 */
export function skimChance(l: number, unpaidDays: number): number {
  return clamp01(Math.max(0, 0.22 - l * 0.3) + unpaidDays * 0.12);
}

/** Has this person had enough? */
export function wantsToQuit(db: DB, e: Employment, employee: Character): boolean {
  const l = loyalty(db, e.employeeId, e.employerId);
  if (e.unpaidDays >= 3) return true;
  if (l < -0.3) return true;
  // The desperate put up with a great deal.
  const desperate = (employee.needs.hunger ?? 0) > 0.7 || (employee.needs.coin ?? 0) > 0.75;
  if (l < -0.12 && !desperate) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Daily settlement
// ---------------------------------------------------------------------------

export type WageOutcome = {
  employment: Employment;
  paid: boolean;
  amount: number;
};

/**
 * Wages fall due once a game day. An employer who cannot or will not pay does
 * not simply see a red number - the person standing in their mill remembers it.
 */
export function settleWages(db: DB, tick: number, employerId?: ID): WageOutcome[] {
  const out: WageOutcome[] = [];
  const rows = employerId
    ? all<Row>(db, 'SELECT * FROM employment WHERE until IS NULL AND employer_id = ? ORDER BY since', employerId)
    : all<Row>(db, 'SELECT * FROM employment WHERE until IS NULL');
  for (const r of rows) {
    const e = map(r);
    const employer = one<{ coin: number }>(db, 'SELECT coin FROM characters WHERE id = ?', e.employerId);
    if (!employer) continue;
    if (employer.coin >= e.wage) {
      run(db, 'UPDATE characters SET coin = coin - ? WHERE id = ?', e.wage, e.employerId);
      run(db, 'UPDATE characters SET coin = coin + ? WHERE id = ?', e.wage, e.employeeId);
      run(db, 'UPDATE employment SET unpaid_days = 0 WHERE id = ?', e.id);
      out.push({ employment: e, paid: true, amount: e.wage });
    } else {
      run(db, 'UPDATE employment SET unpaid_days = unpaid_days + 1 WHERE id = ?', e.id);
      out.push({ employment: { ...e, unpaidDays: e.unpaidDays + 1 }, paid: false, amount: e.wage });
    }
  }
  return out;
}

export function recordSkim(db: DB, employmentId: ID, amount: number): void {
  run(db, 'UPDATE employment SET skimmed = skimmed + ? WHERE id = ?', amount, employmentId);
}

/**
 * A place run by its owner alone is a one-person operation. Every hired hand
 * beyond that is capacity the owner could never reach on their own - which is
 * the whole reason to be the sort of person others will work for.
 */
export function staffingLevel(db: DB, placeId: ID, ownerPresent: boolean): number {
  return staffAt(db, placeId).length + (ownerPresent ? 1 : 0);
}

/** Wages currently promised per day. Useful for the observer and for the UI. */
export function wageBill(db: DB, employerId: ID): number {
  const r = one<{ s: number | null }>(
    db,
    'SELECT SUM(wage) AS s FROM employment WHERE employer_id = ? AND until IS NULL',
    employerId,
  );
  return r && r.s ? r.s : 0;
}

// ---------------------------------------------------------------------------
// When wages fall due
// ---------------------------------------------------------------------------

/** Phases in a game day. Wages are a daily matter. */
const DAY = 4;

/**
 * When this employer last settled up, read off the event log rather than kept
 * in a column: the ledger is already append-only and already the thing anyone
 * would audit. Returns null if they have never paid anybody.
 */
export function lastSettlementTick(db: DB, employerId: ID): number | null {
  const r = one<{ tick: number }>(
    db,
    `SELECT MAX(tick) AS tick FROM events
      WHERE actor_id = ? AND type IN ('WagesPaid', 'WagesMissed')`,
    employerId,
  );
  return r && r.tick !== null ? r.tick : null;
}

/**
 * Does this employer owe a wage round? True once a day per employer, and only
 * if somebody actually works for them. An employer who has never paid at all
 * owes from the moment their first hire has stood a full day in the place.
 */
export function wagesDue(db: DB, employerId: ID, tick: number): boolean {
  const staff = staffOf(db, employerId);
  if (staff.length === 0) return false;
  const last = lastSettlementTick(db, employerId);
  if (last === null) return staff.some((e) => tick - e.since >= DAY);
  return tick - last >= DAY;
}

export type EmploymentDay = {
  wages: WageOutcome[];
  /** People who have had enough. They are not fired here - walking out is an act. */
  restless: Employment[];
};

/**
 * ONE CALL FOR THE TICK.
 *
 * `src/world/tick.ts` is owned elsewhere, so employment cannot yet insert
 * itself into the daily cycle. When it can, this is the whole of it: call it
 * once a game day (dawn is the natural place, alongside the harvest), emit an
 * event per outcome, and leave the quitting to the people who want to quit.
 * Until then wages are settled only when an employer chooses to pay, which
 * means an idle employer simply never pays - see the note in the handler.
 */
export function employmentDay(db: DB, tick: number): EmploymentDay {
  const wages = settleWages(db, tick);
  const restless: Employment[] = [];
  for (const w of wages) {
    const employee = one<{ needs: string; coin: number }>(
      db,
      'SELECT needs, coin FROM characters WHERE id = ?',
      w.employment.employeeId,
    );
    if (!employee) continue;
    const asCharacter = {
      id: w.employment.employeeId,
      needs: JSON.parse(employee.needs || '{}'),
    } as Character;
    if (wantsToQuit(db, w.employment, asCharacter)) restless.push(w.employment);
  }
  return { wages, restless };
}
