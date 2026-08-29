// THE ELECTION - A WEEK OF VOICES, NOT AN INSTANT COIN-FLIP.
//
// Jan's brief (2026-08-29): the choosing of a bailiff must be an EVENT the
// whole village lives through, players included. Minds vote the way villages
// always voted - by voice, in public, for the man they are on good terms
// with (or afraid of). A player votes with the same `support` act. The seat
// is held for a TERM - four game years - and then it must be DEFENDED in a
// fresh election, incumbent against whoever dares stand.
//
//   vacancy or term's end
//        │
//   ElectionCalled ─── one week (28 ticks) of claim_office + support ───┐
//        │                                                             │
//   candidates stand (claim_office), voices land (support, public)     │
//        │                                                             │
//   ElectionDecided: most voices wins; ties go to standing.  ──────────┘
//   No candidates? ElectionDeserted, and the village feels the empty chair
//   for another week before the call goes out again.
//
// The old instant `electOffices` path stays only as the counting arm; the
// WINDOW is what turns an office into politics. World owns the calendar and
// the count; who anyone votes for is entirely the mind's affair.

import { all, one, run, type DB } from '../core/db.ts';
import type { ID } from '../core/types.ts';
import type { World } from './engine.ts';

/** One week of world time: the voices are heard from call to count. */
export const ELECTION_WINDOW_TICKS = 28;

/** Four game years - 88 days - and then the seat must be defended. */
export const TERM_TICKS = 4 * 22 * 4;

export function ensureElectionTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS elections (
      id          TEXT PRIMARY KEY,
      office      TEXT NOT NULL,
      reason      TEXT NOT NULL,            -- 'vacancy' | 'term_end'
      opened_tick INTEGER NOT NULL,
      closes_tick INTEGER NOT NULL,
      decided     INTEGER NOT NULL DEFAULT 0,
      winner_id   TEXT
    );
    -- One voice per voter per election. Public, changeable until the count:
    -- a village vote was never a secret ballot, and neither is this one.
    CREATE TABLE IF NOT EXISTS ballots (
      election_id TEXT NOT NULL,
      voter_id    TEXT NOT NULL,
      candidate_id TEXT NOT NULL,
      tick        INTEGER NOT NULL,
      PRIMARY KEY (election_id, voter_id)
    );
    -- When was the seat taken, so the term has an end the world can see.
    CREATE TABLE IF NOT EXISTS office_terms (
      office      TEXT PRIMARY KEY,
      holder_id   TEXT NOT NULL,
      seated_tick INTEGER NOT NULL,
      term_ends   INTEGER NOT NULL
    );
  `);
}

export function openElection(db: DB, office: string): { id: ID; closesTick: number } | null {
  const r = one<{ id: ID; closes_tick: number }>(
    db, 'SELECT id, closes_tick FROM elections WHERE office = ? AND decided = 0', office,
  );
  return r ? { id: r.id, closesTick: r.closes_tick } : null;
}

/** Who has put themselves forward for the open election. */
export function candidatesFor(db: DB, office: string): { id: ID; name: string; standing: number }[] {
  return all<{ id: ID; name: string; standing: number }>(
    db,
    `SELECT c.id, c.name, c.standing FROM characters c
       JOIN propositions p ON p.subject = c.id
       JOIN truth t ON t.proposition_id = p.id
      WHERE c.alive = 1 AND p.kind = 'wants_office' AND p.object = ? AND t.value > 0.5
      ORDER BY c.standing DESC, c.coin DESC`,
    office,
  );
}

/** A voice, landed. Returns false when there is no open election to speak in. */
export function castBallot(db: DB, office: string, voterId: ID, candidateId: ID, tick: number): boolean {
  ensureElectionTables(db);
  const el = openElection(db, office);
  if (!el || tick > el.closesTick) return false;
  run(
    db,
    `INSERT INTO ballots (election_id, voter_id, candidate_id, tick) VALUES (?, ?, ?, ?)
     ON CONFLICT(election_id, voter_id) DO UPDATE SET candidate_id = ?, tick = ?`,
    el.id, voterId, candidateId, tick, candidateId, tick,
  );
  return true;
}

export function myBallot(db: DB, office: string, voterId: ID): ID | null {
  const el = openElection(db, office);
  if (!el) return null;
  return one<{ candidate_id: ID }>(
    db, 'SELECT candidate_id FROM ballots WHERE election_id = ? AND voter_id = ?', el.id, voterId,
  )?.candidate_id ?? null;
}

/**
 * The weekly heartbeat of village politics. Called every dawn:
 *   - a vacant seat (or an expired term) with no open election CALLS one,
 *   - an election past its closing tick is COUNTED and the seat filled.
 */
export function electionDawn(world: World, offices: string[] = ['bailiff']): void {
  ensureElectionTables(world.db);
  const db = world.db;

  for (const office of offices) {
    const holder = one<{ id: ID; name: string }>(
      db, 'SELECT id, name FROM characters WHERE office = ? AND alive = 1', office,
    );
    const term = one<{ term_ends: number; holder_id: ID }>(
      db, 'SELECT term_ends, holder_id FROM office_terms WHERE office = ?', office,
    );
    const open = openElection(db, office);

    // 1. The term runs out in public, not in a table. The incumbent stays
    //    seated THROUGH the defence week - the village never goes without a
    //    bailiff just because the calendar turned.
    if (holder && term && world.tick >= term.term_ends && !open) {
      call(world, office, 'term_end');
      continue;
    }

    // 2. An empty chair calls for voices.
    if (!holder && !open) {
      // Not on the world's very first morning - let people meet each other.
      if (world.tick < 8) continue;
      call(world, office, 'vacancy');
      continue;
    }

    // 3. The count.
    if (open && world.tick >= open.closesTick) {
      settle(world, office, open.id);
    }
  }
}

function call(world: World, office: string, reason: string): void {
  const id = `el_${office}_${world.tick}`;
  run(
    world.db,
    'INSERT INTO elections (id, office, reason, opened_tick, closes_tick) VALUES (?, ?, ?, ?, ?)',
    id, office, reason, world.tick, world.tick + ELECTION_WINDOW_TICKS,
  );
  world.emit({
    type: 'ElectionCalled',
    placeId: null,
    visibility: 'public',
    salience: 1,
    textKey: reason === 'term_end' ? 'ev.electionDefence' : 'ev.electionCalled',
    textParams: { office: `office.${office}`, days: Math.round(ELECTION_WINDOW_TICKS / 4) },
    payload: { electionId: id, office, reason },
  });
}

function settle(world: World, office: string, electionId: ID): void {
  const db = world.db;
  const tally = all<{ candidate_id: ID; n: number }>(
    db,
    `SELECT b.candidate_id, COUNT(*) AS n FROM ballots b
       JOIN characters c ON c.id = b.candidate_id AND c.alive = 1
      WHERE b.election_id = ? GROUP BY b.candidate_id ORDER BY n DESC`,
    electionId,
  );
  const standing = candidatesFor(db, office);

  // Voices first; among the voiceless, having stood at all; ties by standing.
  const ranked: { id: ID; voices: number }[] = tally.length
    ? tally.map((t) => ({ id: t.candidate_id, voices: t.n }))
    : standing.map((c) => ({ id: c.id, voices: 0 }));

  run(db, 'UPDATE elections SET decided = 1 WHERE id = ?', electionId);

  if (ranked.length === 0) {
    world.emit({
      type: 'ElectionDeserted', placeId: null, visibility: 'public', salience: 0.8,
      textKey: 'ev.electionDeserted', textParams: { office: `office.${office}` },
      payload: { electionId, office },
    });
    return;
  }

  const winner = world.character(ranked[0].id);
  if (!winner) return;
  const voices = ranked[0].voices;
  const total = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM ballots WHERE election_id = ?', electionId)?.n ?? 0;

  // The old holder steps down only now - the defence either confirmed or
  // replaced them, and the chair was never empty in between.
  run(db, "UPDATE characters SET office = 'none' WHERE office = ? AND id != ?", office, winner.id);
  run(db, 'UPDATE characters SET office = ? WHERE id = ?', office, winner.id);
  run(
    db,
    `INSERT INTO office_terms (office, holder_id, seated_tick, term_ends) VALUES (?, ?, ?, ?)
     ON CONFLICT(office) DO UPDATE SET holder_id = ?, seated_tick = ?, term_ends = ?`,
    office, winner.id, world.tick, world.tick + TERM_TICKS,
    winner.id, world.tick, world.tick + TERM_TICKS,
  );
  run(db, 'UPDATE elections SET winner_id = ? WHERE id = ?', winner.id, electionId);
  // Wanting it is settled for everybody until the next call.
  run(
    db,
    `UPDATE truth SET value = 0 WHERE proposition_id IN
       (SELECT id FROM propositions WHERE kind = 'wants_office' AND object = ?)`,
    office,
  );
  world.addStanding(winner.id, 0.15);
  world.emit({
    type: 'ElectionDecided', placeId: null, visibility: 'public', salience: 1,
    textKey: voices > 0 ? 'ev.electedByVoice' : 'ev.electedUnopposed',
    textParams: { actor: winner.name, office: `office.${office}`, votes: voices, of: total },
    payload: { electionId, office, voices, total, years: 4 },
  });
}
