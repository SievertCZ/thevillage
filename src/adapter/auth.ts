// Accounts live OUTSIDE the world.
//
// An email address is an account fact, never a world fact: no inhabitant can
// ever perceive it, no event carries it, and it never reaches an external mind
// through the adapter. Inside the village a person is only their nick.
// See ADR-0009.

import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { one, run, type DB } from '../core/db.ts';

export type Account = { id: string; email: string; locale: string };

const KEYLEN = 64;

/**
 * THE HASH IS SLOW ON PURPOSE, AND THAT USED TO BE THE WORLD'S PROBLEM.
 *
 * scrypt costs about a quarter of a second, which is exactly what makes a
 * stolen accounts file worth little. Run on the request thread it is also a
 * quarter of a second in which nothing else in this process happens: twenty
 * parallel wrong passwords froze the whole server for five seconds - the tick
 * stalled, every observe queued behind it, the broadcast never went out. A
 * password check is not allowed to stop time in the village.
 *
 * The callback form hands the work to libuv's thread pool, so the event loop
 * stays free and a login is slow only for whoever is logging in.
 * `hashPasswordSync` remains for callers that are not serving a request.
 */
function hashPassword(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEYLEN, (err, key) => {
      if (err) reject(err);
      else resolve(key.toString('hex'));
    });
  });
}

function hashPasswordSync(password: string, salt: string): string {
  return scryptSync(password, salt, KEYLEN).toString('hex');
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

// ---------------------------------------------------------------------------
// A FAILED LOGIN IS CHEAP TO ASK FOR AND EXPENSIVE TO ANSWER.
//
// Moving the hash off the request thread stops a password storm from freezing
// the world, but it does not stop it burning the machine, and it does not slow
// a patient guesser down at all. So failures are counted as well - and counted
// twice over, because either half alone leaves the other open: one address
// hammering every account, or every address hammering one account.
//
// THE ANSWER IS DELAY, NEVER REFUSAL, and that is the whole design here.
//
// A refusal keyed on anything a stranger can choose is a weapon handed to that
// stranger. Refuse by account and anybody locks a player out of their own
// village by getting the password wrong on purpose. Refuse by address and, on a
// machine where the world sits behind a proxy that forwards no client address,
// every player shares one bucket and a single guesser shuts out the lot - and
// since the record outlives the lockout, one wrong password a minute would hold
// the whole village at the door indefinitely.
//
// So a much-attacked account or address simply waits: a quarter of a second
// longer per recent failure, up to two seconds. That is enough to crush
// guessing to a crawl and can never turn a correct password into a refusal.
// Only FAILURES count and a success wipes the slate, so typing slowly, or
// getting it wrong twice, costs nothing at all.
//
// What protects the MACHINE is a different thing entirely and lives below in
// `withHash`: a bound on how many passwords are being hashed at once. That
// bound refuses on present load rather than on a key an attacker picks, so it
// clears in seconds and cannot be aimed at anybody.
//
// This is account machinery, not world machinery, so `Date.now` is allowed
// here for the same reason `randomBytes` is (ADR-0009). Nothing on this page
// is ever read by the simulation.
// ---------------------------------------------------------------------------

/** Failures against a key before it starts costing time. */
const SLOW_AFTER = 5;
/** How long a run of failures stays on the record. */
const FAIL_WINDOW_MS = 5 * 60_000;
/** Added per failure past `SLOW_AFTER`, and the ceiling on that. */
const SLOW_STEP_MS = 250;
const SLOW_MAX_MS = 2_000;
/** Hard ceiling on tracked keys, so the map cannot grow without bound. */
const STRIKE_CEILING = 5_000;

type Strikes = { n: number; last: number };
const strikes = new Map<string, Strikes>();

/**
 * Keep the record bounded. Stale entries go first; if that is not enough the
 * oldest go regardless, because a map that can only be pruned by time is not
 * bounded at all - it is bounded by how fast keys arrive.
 */
function sweep(now: number): void {
  if (strikes.size < STRIKE_CEILING) return;
  for (const [k, s] of strikes) {
    if (now - s.last > FAIL_WINDOW_MS) strikes.delete(k);
  }
  if (strikes.size < STRIKE_CEILING) return;
  // Map iteration is insertion-ordered, and every write re-inserts, so the
  // front of the map is the least recently touched.
  const excess = strikes.size - STRIKE_CEILING + 1;
  let dropped = 0;
  for (const k of strikes.keys()) {
    if (dropped++ >= excess) break;
    strikes.delete(k);
  }
}

/** Failures still standing against this key, or nothing once the window has passed. */
function standing(key: string, now: number): Strikes | null {
  const s = strikes.get(key);
  if (!s) return null;
  return now - s.last <= FAIL_WINDOW_MS ? s : null;
}

/**
 * How long this attempt should be held before it is even tried, decided BEFORE
 * the hash. Zero for anybody who has not been failing.
 */
export function loginDelayMs(keys: string[], now: number = Date.now()): number {
  let waitMs = 0;
  for (const k of keys) {
    const s = standing(k, now);
    if (!s || s.n <= SLOW_AFTER) continue;
    waitMs = Math.max(waitMs, Math.min(SLOW_MAX_MS, (s.n - SLOW_AFTER) * SLOW_STEP_MS));
  }
  return waitMs;
}

/** Record a failed attempt against every key it touched. */
export function loginFailed(keys: string[], now: number = Date.now()): void {
  sweep(now);
  for (const k of keys) {
    const s = strikes.get(k);
    // A run that has gone quiet for the whole window starts again from one.
    strikes.delete(k); // re-insert, so the map stays ordered oldest-first
    strikes.set(k, { n: s && now - s.last <= FAIL_WINDOW_MS ? s.n + 1 : 1, last: now });
  }
}

/** Getting it right wipes the slate: the limit is against guessing, not people. */
export function loginSucceeded(keys: string[]): void {
  for (const k of keys) strikes.delete(k);
}

// ---------------------------------------------------------------------------
// HOW MANY PASSWORDS MAY BE HASHED AT ONCE.
//
// Moving scrypt off the request thread hands it to libuv's thread pool, which
// is four threads wide by default. That frees the event loop - the world keeps
// ticking - but an unbounded queue still means a flood of logins owns the pool
// for as long as it likes, and everything else that uses it waits behind them.
//
// So the number in flight is capped, and past a modest queue the door says
// "busy" rather than promising work it will not get to. This refuses on
// CURRENT LOAD, never on who is asking, so it clears in seconds by itself and
// cannot be aimed at a particular account or address.
// ---------------------------------------------------------------------------

const HASH_PARALLEL = 4;
const HASH_QUEUE_MAX = 32;
let hashing = 0;
let queued = 0;
const hashWaiters: (() => void)[] = [];

/** Thrown when the machine is already hashing as much as it means to. */
export class TooBusy extends Error {
  constructor() {
    super('too_busy');
    this.name = 'TooBusy';
  }
}

async function withHash<T>(work: () => Promise<T>): Promise<T> {
  if (hashing >= HASH_PARALLEL) {
    if (queued >= HASH_QUEUE_MAX) throw new TooBusy();
    queued++;
    try {
      await new Promise<void>((resolve) => hashWaiters.push(resolve));
    } finally {
      queued--;
    }
  }
  hashing++;
  try {
    return await work();
  } finally {
    hashing--;
    hashWaiters.shift()?.();
  }
}

export type RegisterResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; code: string };

/** Everything a registration decides before the expensive part. */
function registerCandidate(
  db: DB,
  email: string,
  password: string,
): { normalized: string; salt: string } | { code: string } {
  const normalized = email.trim().toLowerCase();
  if (!validEmail(normalized)) return { code: 'bad_email' };
  if (password.length < 8) return { code: 'weak_password' };
  if (one<{ id: string }>(db, 'SELECT id FROM accounts WHERE email = ?', normalized)) {
    return { code: 'email_taken' };
  }
  return { normalized, salt: randomBytes(16).toString('hex') };
}

function registerCommit(
  db: DB,
  normalized: string,
  salt: string,
  hash: string,
  locale: string,
): RegisterResult {
  const id = `acc_${randomBytes(8).toString('hex')}`;
  try {
    run(
      db,
      `INSERT INTO accounts (id, email, password_hash, password_salt, locale, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      id,
      normalized,
      hash,
      salt,
      locale,
    );
  } catch {
    // THE CHECK AND THE INSERT ARE NO LONGER ADJACENT. `registerAsync` awaits a
    // hash between them, and two registrations of the same address raced
    // through the gap: the first inserted, the second hit the UNIQUE index and
    // threw a raw SQL error out of the route as a 500. The database is the
    // authority on whether the address is taken; the answer it gives is the
    // answer the caller already understands.
    return { ok: false, code: 'email_taken' };
  }
  return { ok: true, account: { id, email: normalized, locale }, token: openSession(db, id) };
}

/** Synchronous registration. Not for a request thread - see `registerAsync`. */
export function register(db: DB, email: string, password: string, locale: string): RegisterResult {
  const c = registerCandidate(db, email, password);
  if ('code' in c) return { ok: false, code: c.code };
  return registerCommit(db, c.normalized, c.salt, hashPasswordSync(password, c.salt), locale);
}

/** What the adapter calls: the same work, with the hash off the event loop. */
export async function registerAsync(
  db: DB,
  email: string,
  password: string,
  locale: string,
): Promise<RegisterResult> {
  const c = registerCandidate(db, email, password);
  if ('code' in c) return { ok: false, code: c.code };
  const hash = await withHash(() => hashPassword(password, c.salt));
  return registerCommit(db, c.normalized, c.salt, hash, locale);
}

export type LoginResult = { ok: true; account: Account; token: string } | { ok: false; code: string };

type AccountRow = {
  id: string;
  email: string;
  password_hash: string;
  password_salt: string;
  locale: string;
};

function loginCandidate(db: DB, email: string): AccountRow | null {
  return one<AccountRow>(
    db,
    'SELECT id, email, password_hash, password_salt, locale FROM accounts WHERE email = ?',
    email.trim().toLowerCase(),
  );
}

function loginFinish(db: DB, row: AccountRow, givenHex: string): LoginResult {
  const given = Buffer.from(givenHex, 'hex');
  const stored = Buffer.from(row.password_hash, 'hex');
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
    return { ok: false, code: 'bad_credentials' };
  }
  return {
    ok: true,
    account: { id: row.id, email: row.email, locale: row.locale },
    token: openSession(db, row.id),
  };
}

/** Synchronous login. Not for a request thread - see `loginAsync`. */
export function login(db: DB, email: string, password: string): LoginResult {
  const row = loginCandidate(db, email);
  // Same answer whether the address is unknown or the password is wrong.
  if (!row) return { ok: false, code: 'bad_credentials' };
  return loginFinish(db, row, hashPasswordSync(password, row.password_salt));
}

/** What the adapter calls: the same work, with the hash off the event loop. */
export async function loginAsync(db: DB, email: string, password: string): Promise<LoginResult> {
  const row = loginCandidate(db, email);
  // Same answer whether the address is unknown or the password is wrong - and
  // the same COST, or the difference in timing tells a stranger which
  // addresses have accounts. An unknown address pays for a decoy hash.
  if (!row) {
    await withHash(() => hashPassword(password, 'no-such-account'));
    return { ok: false, code: 'bad_credentials' };
  }
  const hash = await withHash(() => hashPassword(password, row.password_salt));
  return loginFinish(db, row, hash);
}

export function openSession(db: DB, accountId: string): string {
  const token = `ses_${randomBytes(24).toString('hex')}`;
  run(
    db,
    "INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, datetime('now'))",
    token,
    accountId,
  );
  return token;
}

export function accountForSession(db: DB, token: string): Account | null {
  if (!token) return null;
  const row = one<{ id: string; email: string; locale: string }>(
    db,
    `SELECT a.id, a.email, a.locale FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token = ?`,
    token,
  );
  return row ? { id: row.id, email: row.email, locale: row.locale } : null;
}

export function closeSession(db: DB, token: string): void {
  run(db, 'DELETE FROM sessions WHERE token = ?', token);
}

/** The character this account is playing, if it has taken a body yet. */
export function characterForAccount(db: DB, accountId: string): string | null {
  const row = one<{ id: string }>(
    db,
    'SELECT id FROM characters WHERE account_id = ? AND alive = 1 ORDER BY rowid DESC LIMIT 1',
    accountId,
  );
  return row ? row.id : null;
}

export function nickTaken(db: DB, nick: string): boolean {
  return Boolean(
    one<{ id: string }>(db, 'SELECT id FROM characters WHERE name = ? COLLATE NOCASE', nick),
  );
}
