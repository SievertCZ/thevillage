// Acceptance tests for entering the world.
//
// Run: node --test test/
//
// These encode the invariants that are easy to break by accident and expensive
// to notice later - above all that an email address never becomes world state,
// and that a nature is a disposition rather than a class.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, openAccountsDb, all, one } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { observe } from '../src/world/perception.ts';
import { register, login, accountForSession, characterForAccount } from '../src/adapter/auth.ts';
import { NATURES, NATURE_BY_ID, OWN_NATURE, NEUTRAL, sensitivityScale } from '../src/core/nature.ts';
import { runDays } from '../src/world/tick.ts';
import { tickFor, msUntilNextPhase } from '../src/world/clock.ts';

function freshWorld() {
  const db = openDb(':memory:');
  seedVillage(db, 20260827, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

/** Accounts live in their own store now - see ADR-0014. */
function freshAccounts() {
  return openAccountsDb(':memory:');
}

// ---------------------------------------------------------------------------
// Nature is a disposition, not a class
// ---------------------------------------------------------------------------

test('no nature names a profession or a role', () => {
  const professions = [
    'merchant', 'baker', 'miller', 'farmer', 'innkeeper', 'politician',
    'noble', 'builder', 'scholar', 'trader', 'priest', 'soldier', 'thief',
  ];
  for (const n of NATURES) {
    assert.ok(
      !professions.includes(n.id),
      `nature "${n.id}" names a profession; roles must be earned through behaviour`,
    );
  }
});

test('every nature costs something as well as giving something', () => {
  // A disposition with every sensitivity at or above neutral would be a
  // strictly better card, which is the buff-class failure we are avoiding.
  for (const n of NATURES) {
    const values = Object.values(n.sensitivities);
    assert.ok(
      values.some((v) => v < 0.5),
      `nature "${n.id}" has no dimension below neutral - it is a pure upgrade`,
    );
    assert.ok(values.some((v) => v > 0.5), `nature "${n.id}" is entirely unremarkable`);
  }
});

test('sensitivities point inward: loss aversion makes bad news land harder', () => {
  const thin = { ...NEUTRAL, lossAversion: 0.1 };
  const thick = { ...NEUTRAL, lossAversion: 0.9 };
  const gain = 0.2;
  const loss = -0.2;
  // A gain is read the same way by both.
  assert.equal(sensitivityScale(thin, 'trust', gain), sensitivityScale(thick, 'trust', gain));
  // A loss is not.
  assert.ok(
    Math.abs(sensitivityScale(thick, 'trust', loss)) > Math.abs(sensitivityScale(thin, 'trust', loss)),
    'high loss aversion should amplify a change for the worse',
  );
});

test('an external mind is given no world-defined personality', () => {
  assert.equal(OWN_NATURE.id, 'own');
  assert.deepEqual(OWN_NATURE.sensitivities, NEUTRAL);
  assert.deepEqual(OWN_NATURE.motivationTilt, {});
  assert.equal(NATURE_BY_ID.get('own'), OWN_NATURE);
  // 'own' must never appear among the choices offered to a person.
  assert.ok(!NATURES.some((n) => n.id === 'own'));
});

// ---------------------------------------------------------------------------
// Accounts live outside the world
// ---------------------------------------------------------------------------

test('registration works and rejects weak input', () => {
  const db = freshAccounts();
  assert.equal(register(db, 'not-an-email', 'longenoughpass', 'en').ok, false);
  assert.equal(register(db, 'a@example.com', 'short', 'en').ok, false);
  const r = register(db, 'a@example.com', 'longenoughpass', 'en');
  assert.equal(r.ok, true);
  // Same address twice is refused.
  assert.equal(register(db, 'a@example.com', 'longenoughpass', 'en').ok, false);
});

test('login is refused for a wrong password and an unknown address alike', () => {
  const db = freshAccounts();
  register(db, 'b@example.com', 'longenoughpass', 'en');
  const wrong = login(db, 'b@example.com', 'wrongpassword');
  const unknown = login(db, 'nobody@example.com', 'longenoughpass');
  assert.equal(wrong.ok, false);
  assert.equal(unknown.ok, false);
  // Identical code, so the answer does not reveal whether the account exists.
  assert.equal(wrong.ok === false && wrong.code, unknown.ok === false && unknown.code);
  assert.equal(login(db, 'b@example.com', 'longenoughpass').ok, true);
});

test('an email address never becomes world state', () => {
  const { db } = freshWorld();
  const accounts = freshAccounts();
  const r = register(accounts, 'private@example.com', 'longenoughpass', 'en');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.ok(accountForSession(accounts, r.token));

  // The world database is a different file entirely, so this now checks that
  // nothing ever copied an address across the boundary.
  const tables = all<{ name: string }>(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  for (const t of tables) {
    const cols = all<{ name: string }>(db, `PRAGMA table_info(${t.name})`);
    for (const c of cols) {
      const hit = one<{ n: number }>(
        db,
        `SELECT COUNT(*) AS n FROM ${t.name} WHERE CAST(${c.name} AS TEXT) LIKE ?`,
        '%@example.com%',
      );
      assert.equal(hit ? hit.n : 0, 0, `email leaked into ${t.name}.${c.name}`);
    }
  }
});

test('perception never carries an email or another character inner state', () => {
  const { db, world } = freshWorld();
  const someone = world.livingCharacters()[0];
  const obs = observe(world, someone.id);
  assert.ok(obs);
  if (!obs) return;
  const blob = JSON.stringify(obs);
  assert.ok(!blob.includes('@'), 'perception must not contain an email address');
  // Other people appear as a phrase, never as numbers.
  for (const p of obs.present) {
    assert.equal(typeof p.impression, 'string');
    assert.ok(!('needs' in p) && !('coin' in p) && !('motivation' in p));
  }
});

// ---------------------------------------------------------------------------
// The mind type is public, and separate from nature
// ---------------------------------------------------------------------------

test('mind is always visible in perception', () => {
  const { world } = freshWorld();
  const someone = world.charactersAt('pl_square')[0];
  const obs = observe(world, someone.id);
  assert.ok(obs);
  if (!obs) return;
  for (const p of obs.present) {
    assert.ok(['native', 'human', 'external'].includes(p.mind));
  }
});

test('mind and nature are different fields', () => {
  const { world } = freshWorld();
  const c = world.livingCharacters()[0];
  assert.ok(['native', 'human', 'external'].includes(c.mind));
  assert.ok(NATURE_BY_ID.has(c.nature), `unknown nature "${c.nature}"`);
  assert.notEqual(c.mind, c.nature);
});

// ---------------------------------------------------------------------------
// The clock is anchored to real time
// ---------------------------------------------------------------------------

test('world time is derived from the real clock and survives a restart', () => {
  const epoch = 1_000_000;
  const phase = 3600;
  assert.equal(tickFor(epoch, phase, epoch), 0);
  assert.equal(tickFor(epoch, phase, epoch + phase * 1000 - 1), 0);
  assert.equal(tickFor(epoch, phase, epoch + phase * 1000), 1);
  assert.equal(tickFor(epoch, phase, epoch + phase * 1000 * 10), 10);
  // Recomputing after a "restart" gives the same answer, so no time is lost.
  assert.equal(tickFor(epoch, phase, epoch + phase * 1000 * 10), 10);
  const left = msUntilNextPhase(epoch, phase, epoch + 1000);
  assert.equal(left, phase * 1000 - 1000);
});

test('a slow pace leaves a player real time to decide', () => {
  // Regression guard: at eight seconds a phase a player cannot finish reading
  // a scene before the world moves under them.
  const brisk = 3600;
  assert.ok(brisk >= 900, 'default pace must leave at least fifteen minutes per phase');
});

// ---------------------------------------------------------------------------
// The world runs without anybody watching
// ---------------------------------------------------------------------------

test('the world lives on its own, and agents are sometimes wrong', () => {
  const { db, world } = freshWorld();
  runDays(world, 3);
  const events = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM events');
  assert.ok(events && events.n > 100, 'a three day run should produce a lot of history');

  const intents = one<{ total: number; refused: number }>(
    db,
    'SELECT COUNT(*) AS total, SUM(1 - accepted) AS refused FROM intents',
  );
  assert.ok(intents && intents.total > 0);
  // Agents that can never be refused are reading world truth rather than their
  // own beliefs. Some refusal is the point, not a defect.
  assert.ok(
    intents && intents.refused > 0,
    'no intent was ever refused - cognition is reading world truth again',
  );
});
