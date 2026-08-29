// Accounts live OUTSIDE the world.
//
// An email address is an account fact, never a world fact: no inhabitant can
// ever perceive it, no event carries it, and it never reaches an external mind
// through the adapter. Inside the village a person is only their nick.
// See ADR-0009.

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { one, run, type DB } from '../core/db.ts';

export type Account = { id: string; email: string; locale: string };

const KEYLEN = 64;

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, KEYLEN).toString('hex');
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export type RegisterResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; code: string };

export function register(db: DB, email: string, password: string, locale: string): RegisterResult {
  const normalized = email.trim().toLowerCase();
  if (!validEmail(normalized)) return { ok: false, code: 'bad_email' };
  if (password.length < 8) return { ok: false, code: 'weak_password' };
  if (one<{ id: string }>(db, 'SELECT id FROM accounts WHERE email = ?', normalized)) {
    return { ok: false, code: 'email_taken' };
  }
  const id = `acc_${randomBytes(8).toString('hex')}`;
  const salt = randomBytes(16).toString('hex');
  run(
    db,
    `INSERT INTO accounts (id, email, password_hash, password_salt, locale, created_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))`,
    id,
    normalized,
    hashPassword(password, salt),
    salt,
    locale,
  );
  return { ok: true, account: { id, email: normalized, locale }, token: openSession(db, id) };
}

export type LoginResult = { ok: true; account: Account; token: string } | { ok: false; code: string };

export function login(db: DB, email: string, password: string): LoginResult {
  const normalized = email.trim().toLowerCase();
  const row = one<{ id: string; email: string; password_hash: string; password_salt: string; locale: string }>(
    db,
    'SELECT id, email, password_hash, password_salt, locale FROM accounts WHERE email = ?',
    normalized,
  );
  // Same answer whether the address is unknown or the password is wrong.
  if (!row) return { ok: false, code: 'bad_credentials' };
  const given = Buffer.from(hashPassword(password, row.password_salt), 'hex');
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
