// THE VILLAGE VOTES WITH ITS RELATIONSHIPS, AND THE SEAT HAS A TERM.
//
// Pinned from Jan's brief (2026-08-29): the choosing of a bailiff is an EVENT
// - a week of public voices, not an instant coin-flip; minds vote for whoever
// they are on good terms with; a player's `support` is a ballot like any
// other; the seat is held four game years and then must be DEFENDED, with the
// incumbent seated straight through the defence week.
//
// Run: node --no-warnings --test test/elections.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import {
  ELECTION_WINDOW_TICKS, TERM_TICKS, castBallot, electionDawn,
  ensureElectionTables, myBallot, openElection,
} from '../src/world/elections.ts';
import { applyFeeling } from '../src/world/relationships.ts';

const J = {
  goalId: null, beliefIds: [], memoryIds: [], score: 1,
  alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
} as const;

function fresh(seed = 5) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  const w = new World(db);
  ensureElectionTables(db);
  // Every seed starts with somebody in office; these tests want the chair
  // empty and the term table silent so the machinery is exercised from zero.
  run(db, "UPDATE characters SET office = 'none'");
  run(db, 'DELETE FROM office_terms');
  return w;
}

function wantsOffice(w: World, id: string): void {
  const r = execute(w, w.makeIntent(id, 'claim_office', { office: 'bailiff' }, J));
  assert.ok(r.ok, `claim refused: ${r.ok ? '' : r.reason}`);
}

test('a vacancy calls a week of voices, it does not seat anybody on the spot', () => {
  const w = fresh();
  while (w.tick < 12 || w.tick % 4 !== 0) w.advanceTick();
  electionDawn(w);
  const el = openElection(w.db, 'bailiff');
  assert.ok(el, 'the call must go out');
  assert.equal(el!.closesTick, w.tick + ELECTION_WINDOW_TICKS, 'one week of voices');
  assert.equal(
    one<{ id: string }>(w.db, "SELECT id FROM characters WHERE office = 'bailiff'"),
    null,
    'nobody is seated by the call itself',
  );
  assert.ok(one(w.db, "SELECT id FROM events WHERE type = 'ElectionCalled'"), 'and the village heard it');
});

test('the count seats the most-voiced candidate, for a four-year term', () => {
  const w = fresh();
  while (w.tick < 12 || w.tick % 4 !== 0) w.advanceTick();
  electionDawn(w);
  const folk = w.livingCharacters().filter((c) => c.mind === 'native');
  const [a, b, ...voters] = folk;
  wantsOffice(w, a.id);
  wantsOffice(w, b.id);
  // Three voices for b, one for a - the village prefers b.
  assert.ok(castBallot(w.db, 'bailiff', voters[0].id, b.id, w.tick));
  assert.ok(castBallot(w.db, 'bailiff', voters[1].id, b.id, w.tick));
  assert.ok(castBallot(w.db, 'bailiff', voters[2].id, b.id, w.tick));
  assert.ok(castBallot(w.db, 'bailiff', voters[3].id, a.id, w.tick));

  while (w.tick < openElection(w.db, 'bailiff')!.closesTick) w.advanceTick();
  electionDawn(w);

  const seated = one<{ id: string }>(w.db, "SELECT id FROM characters WHERE office = 'bailiff'");
  assert.equal(seated?.id, b.id, 'the voices decide');
  const term = one<{ term_ends: number; seated_tick: number }>(
    w.db, "SELECT term_ends, seated_tick FROM office_terms WHERE office = 'bailiff'",
  );
  assert.equal(term!.term_ends - term!.seated_tick, TERM_TICKS, 'four game years, on the record');
});

test('a voice is public, singular, and changeable until the count', () => {
  const w = fresh();
  while (w.tick < 12 || w.tick % 4 !== 0) w.advanceTick();
  electionDawn(w);
  const folk = w.livingCharacters().filter((c) => c.mind === 'native');
  const [a, b, voter] = folk;
  wantsOffice(w, a.id);
  wantsOffice(w, b.id);

  const r = execute(w, w.makeIntent(voter.id, 'support', { who: a.id, office: 'bailiff' }, J));
  assert.ok(r.ok);
  assert.ok(one(w.db, "SELECT id FROM events WHERE type = 'Voted'"), 'during the window, support IS the ballot');
  assert.equal(myBallot(w.db, 'bailiff', voter.id), a.id);

  // A week is long and minds change.
  execute(w, w.makeIntent(voter.id, 'support', { who: b.id, office: 'bailiff' }, J));
  assert.equal(myBallot(w.db, 'bailiff', voter.id), b.id, 'the newer voice replaces the older');
  assert.equal(
    all(w.db, 'SELECT * FROM ballots').length, 1,
    'one voter, one voice, however often they clear their throat',
  );
});

test('the term runs out into a defence, and the incumbent holds the seat through the week', () => {
  const w = fresh();
  while (w.tick < 12 || w.tick % 4 !== 0) w.advanceTick();
  const folk = w.livingCharacters().filter((c) => c.mind === 'native');
  const holder = folk[0];
  run(w.db, "UPDATE characters SET office = 'bailiff' WHERE id = ?", holder.id);
  run(
    w.db,
    'INSERT INTO office_terms (office, holder_id, seated_tick, term_ends) VALUES (?, ?, ?, ?)',
    'bailiff', holder.id, w.tick - 10, w.tick,
  );
  electionDawn(w);
  assert.ok(one(w.db, "SELECT id FROM events WHERE text_key = 'ev.electionDefence'"), 'the defence is called');
  assert.equal(
    one<{ id: string }>(w.db, "SELECT id FROM characters WHERE office = 'bailiff'")?.id,
    holder.id,
    'the chair is never empty during the defence',
  );
});

test('minds vote the way their relationships lean', () => {
  const w = fresh();
  while (w.tick < 12 || w.tick % 4 !== 0) w.advanceTick();
  electionDawn(w);
  const folk = w.livingCharacters().filter((c) => c.mind === 'native');
  const [beloved, stranger, voter] = folk;
  wantsOffice(w, beloved.id);
  wantsOffice(w, stranger.id);
  // The voter trusts and likes one of the two.
  applyFeeling(w.db, voter.id, beloved.id, { trust: 0.8, affection: 0.6, familiarity: 0.7 }, null, w.tick);

  const { candidates } = await_import();
  const ranked = candidates(w, w.character(voter.id)!)
    .filter((c) => c.type === 'support')
    .sort((x, y) => y.score - x.score);
  assert.ok(ranked.length >= 2, 'both runners are on the ballot paper');
  assert.equal(ranked[0].targetId, beloved.id, 'the voice follows the relationship');
});

// node:test + top-level dynamic import juggling: candidates() lives in the
// agent, and importing it statically is fine - this indirection only keeps
// the import near its single use.
import { candidates as candidatesFn } from '../src/agent/native.ts';
function await_import() { return { candidates: candidatesFn }; }
