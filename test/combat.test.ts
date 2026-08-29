// THE ESCALATION LADDER, PINNED.
//
// Jan's brief made four promises that are cheap to break silently, so they
// are tests: fists do not kill in one exchange; the initiator of a brawl is
// immutable however the fight turns; a silent player defaults to covering
// up, never to counter-attacking; and capacity is the LIFE - a fed young
// farmhand outfights a starved, wounded, drunk elder, every derivation.
//
// Run: node --no-warnings --test test/combat.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, run } from '../src/core/db.ts';
import { openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import {
  combatCapacity, drank, ensureCombatTables, exchange, injuryWorkPenalty,
  pendingCall, combatUpkeep, woundSomebody, sizeUp,
} from '../src/world/combat.ts';

const J = {
  goalId: null, beliefIds: [], memoryIds: [], score: 1,
  alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
} as const;

function fresh(seed = 20260829) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  const w = new World(db);
  ensureCombatTables(db);
  return w;
}

test('capacity is the life: fed and young beats starved, wounded and drunk', () => {
  const w = fresh();
  const [a, b] = w.livingCharacters();
  run(w.db, 'UPDATE characters SET food_days = 9, age = 25 WHERE id = ?', a.id);
  run(w.db, 'UPDATE characters SET food_days = 0.3, age = 55 WHERE id = ?', b.id);
  woundSomebody(w, b.id, 'broken_rib', null);
  drank(w.db, b.id, w.tick); drank(w.db, b.id, w.tick); drank(w.db, b.id, w.tick);

  const fit = combatCapacity(w, w.character(a.id)!);
  const wreck = combatCapacity(w, w.character(b.id)!);
  assert.ok(
    fit.value > wreck.value * 1.5,
    `the evening's state must dominate: fit ${fit.value.toFixed(2)} vs wreck ${wreck.value.toFixed(2)}`,
  );
  // And what the other man can SEE is words, not numbers.
  const read = sizeUp(w, w.character(b.id)!);
  assert.ok(read.includes('starved') && read.includes('hurt') && read.includes('drunk'), read.join(','));
  // A broken rib also costs a working day its worth.
  assert.ok(injuryWorkPenalty(w.db, b.id) >= 0.4);
});

test('fists do not kill in one exchange - only steel can', () => {
  const w = fresh();
  const [a, b] = w.livingCharacters();
  for (let i = 0; i < 400; i += 1) {
    const res = exchange(w, w.character(a.id)!, w.character(b.id)!, { steel: false, defenderCovering: false });
    assert.equal(res.fatal, false, 'a bare-knuckle exchange turned fatal');
    if (res.injury) assert.notEqual(res.injury.kind, 'stab_wound');
  }
});

test('the initiator is immutable, however the fight turns', () => {
  const w = fresh();
  const chars = w.livingCharacters().filter((c) => c.mind === 'native');
  const [pell, hale] = chars;
  w.moveCharacter(pell.id, hale.placeId);

  const shove = execute(w, w.makeIntent(pell.id, 'shove', { to: hale.id }, J));
  assert.ok(shove.ok, `shove refused: ${shove.ok ? '' : shove.reason}`);
  const brawl = one<{ id: string; initiator: string; escalation: number }>(
    w.db, 'SELECT id, initiator, escalation FROM brawls WHERE ended_tick IS NULL',
  );
  assert.ok(brawl, 'a shove opens a brawl');
  assert.equal(brawl!.initiator, pell.id);

  // Hale answers with a blow. The record must still say Pell started it.
  const back = execute(w, w.makeIntent(hale.id, 'strike', { to: pell.id }, J));
  assert.ok(back.ok, `strike back refused: ${back.ok ? '' : back.reason}`);
  const after = one<{ initiator: string; escalation: number }>(
    w.db, 'SELECT initiator, escalation FROM brawls WHERE id = ?', brawl!.id,
  );
  assert.equal(after!.initiator, pell.id, '"Hale napadl Jana a Jan se bránil" must never blur');
  assert.equal(after!.escalation, 3, 'blows raise the ladder');
});

test('a silent player defaults to covering up - never to a counter-attack', () => {
  const w = fresh();
  const chars = w.livingCharacters().filter((c) => c.mind === 'native');
  const [aggressor, victim] = chars;
  run(w.db, "UPDATE characters SET mind = 'human' WHERE id = ?", victim.id);
  w.moveCharacter(aggressor.id, victim.placeId);

  const res = execute(w, w.makeIntent(aggressor.id, 'strike', { to: victim.id }, J));
  assert.ok(res.ok);
  const call = pendingCall(w.db, victim.id);
  if (call) {
    // The world waits two phases, then assumes the safe default.
    w.advanceTick(); w.advanceTick(); w.advanceTick();
    combatUpkeep(w);
    assert.equal(pendingCall(w.db, victim.id), null, 'the call must age out');
    const stance = one<{ stance: string }>(
      w.db, 'SELECT stance FROM brawlers WHERE character_id = ?', victim.id,
    );
    assert.equal(stance!.stance, 'defend');
  }
  // Whatever happened, the victim never swung.
  const swung = all(
    w.db, "SELECT id FROM events WHERE type = 'Struck' AND actor_id = ?", victim.id,
  );
  assert.equal(swung.length, 0, 'the world attacked on a silent player\'s behalf');
});

test('yielding ends it, and the record holds who gave way', () => {
  const w = fresh();
  const chars = w.livingCharacters().filter((c) => c.mind === 'native');
  const [a, b] = chars;
  w.moveCharacter(a.id, b.placeId);
  assert.ok(execute(w, w.makeIntent(a.id, 'shove', { to: b.id }, J)).ok);
  const yielded = execute(w, w.makeIntent(b.id, 'yield', {}, J));
  assert.ok(yielded.ok, `yield refused: ${yielded.ok ? '' : yielded.reason}`);
  const brawl = one<{ ended_tick: number | null; outcome: string | null }>(
    w.db, 'SELECT ended_tick, outcome FROM brawls ORDER BY started_tick DESC LIMIT 1',
  );
  assert.ok(brawl!.ended_tick !== null, 'one side empty = the fight is over');
  assert.ok(one(w.db, "SELECT id FROM events WHERE type = 'Yielded'"), 'and the village saw who gave way');
});
