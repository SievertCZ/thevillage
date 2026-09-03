// A VILLAGE THAT CAN OUTLIVE ITS FOUNDERS.
//
// Ten runs on five seeds, and nobody was ever born: every child was written
// with no attraction, a couple was allowed one night in a lifetime, and the
// mill passed to nobody when the miller died. These pin the four things a
// century needs and did not have.
//
// Run: node --no-warnings --test test/generations.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import { bearChild, drawAttraction, newbornMotivation, siblingsOf } from '../src/world/birth.ts';
import { die } from '../src/world/survival.ts';
import { attemptRung, createBond, kinOf, nextRung, type RungEvent } from '../src/world/relationships.ts';
import { MOTIVATIONS, type Character, type ID, type RelDim } from '../src/core/types.ts';
import { makeRng } from '../src/core/util.ts';
import { j } from '../src/core/db.ts';

function village(seed = 11) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

function act(w: World, actor: ID, type: string, params: Record<string, unknown>) {
  return execute(
    w,
    w.makeIntent(actor, type, params, {
      goalId: null, beliefIds: [], causeEventIds: [], memoryIds: [],
      score: 1, alternatives: [], decidedBy: 'utility', externalReasonRefs: null,
    }),
  );
}

function feel(db: ReturnType<typeof openDb>, from: ID, to: ID, dims: Partial<Record<RelDim, number>>) {
  run(
    db,
    `INSERT INTO relationships (from_id, to_id, dims, last_cause, digest, interactions, last_interaction_tick, updated_tick)
     VALUES (?, ?, ?, '{}', '', 20, 0, 0)
     ON CONFLICT(from_id, to_id) DO UPDATE SET dims = excluded.dims, interactions = excluded.interactions`,
    from, to,
    j({ trust: 0, affection: 0, respect: 0, fear: 0, obligation: 0, rivalry: 0, desire: 0, familiarity: 0, ...dims }),
  );
}

function emitter(db: ReturnType<typeof openDb>, tickOf: () => number) {
  let n = 0;
  const emit = (ev: RungEvent): ID => {
    const id = `gev_${String(++n).padStart(5, '0')}`;
    run(
      db,
      `INSERT INTO events (id, tick, type, place_id, actor_id, target_id, payload, visibility, salience, process, text_key, text_params)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id, tickOf(), ev.type, ev.placeId, ev.actorId, ev.targetId, j(ev.payload), ev.visibility, ev.salience, ev.textKey, j(ev.textParams),
    );
    return id;
  };
  return emit;
}

// ---------------------------------------------------------------------------
// Birth
// ---------------------------------------------------------------------------

test('a child is born with somebody it will one day be drawn to, and with drives the mind can read', () => {
  const rng = makeRng(5);
  for (let i = 0; i < 200; i += 1) {
    const drawn = drawAttraction(i % 2 ? 'm' : 'f', rng);
    assert.ok(drawn.length >= 1, 'an empty attraction was the whole reason there was never a third generation');
  }
  const mot = newbornMotivation(rng);
  for (const k of Object.keys(mot)) {
    assert.ok((MOTIVATIONS as readonly string[]).includes(k), `${k} is not a motivation the decision layer knows`);
  }
});

test('a second child finds its brother or sister already there, and a village-born child is drawn to somebody', () => {
  // `bearChild` directly, not a gestation: the tick wiring around it is
  // exercised by the birth tests, and eleven minutes of simulation is not the
  // price of checking two writes.
  const { db, world: w } = village();
  const her = w.livingCharacters().find((c) => c.gender === 'f' && c.age >= 22 && c.age <= 30) as Character;
  const him = w.livingCharacters().find((c) => c.gender === 'm' && c.age >= 22) as Character;
  const child = (n: number, gender: 'm' | 'f') =>
    bearChild(db, {
      id: `ch_test_${n}`, name: `Child ${n}`, gender,
      attractedTo: drawAttraction(gender, w.rng),
      placeId: her.placeId, motherId: her.id, fatherId: him.id,
      natureId: 'warm', sensitivities: '{}',
      motivation: JSON.stringify(newbornMotivation(w.rng)), needs: '{}', tick: w.tick,
    }) as ID;
  const first = child(1, 'f');
  createBond(db, `b_${first}_m`, 'parent', her.id, first, w.tick, {});
  createBond(db, `b_${first}_f`, 'parent', him.id, first, w.tick, {});

  assert.deepEqual(siblingsOf(db, her.id, him.id, 'ch_test_2'), [first]);
  assert.deepEqual(siblingsOf(db, her.id, null, first), [], 'nobody is their own sibling');

  const second = child(2, 'm');
  createBond(db, `b_${second}_m`, 'parent', her.id, second, w.tick, {});
  for (const sib of siblingsOf(db, her.id, him.id, second)) {
    createBond(db, `b_${second}_s_${sib}`, 'sibling', sib, second, w.tick, {});
  }
  assert.ok(kinOf(db, second).includes(first), 'no sibling bond: in twenty years these two could court each other');
  assert.ok(kinOf(db, first).includes(second));
  assert.ok((w.character(first) as Character).attractedTo.length >= 1, 'a village-born child is drawn to nobody, for life');
});

// ---------------------------------------------------------------------------
// The top of the ladder
// ---------------------------------------------------------------------------

test('a couple who have been intimate are offered intimacy again, not the top of a ladder', () => {
  const db = openDb(':memory:');
  seedVillage(db, 20260827, 'en', { phaseSeconds: 3600, epochMs: 0 });
  const world = new World(db);
  const READY = { familiarity: 0.7, affection: 0.65, desire: 0.6, trust: 0.5 };
  feel(db, 'ch_maya', 'ch_pell', READY);
  feel(db, 'ch_pell', 'ch_maya', READY);
  let t = 0;
  const emit = emitter(db, () => t);
  const pair = () => [world.character('ch_maya') as Character, world.character('ch_pell') as Character] as const;

  for (const rung of ['flirt', 'court', 'kiss', 'intimacy'] as const) {
    const [a, b] = pair();
    const r = attemptRung(db, a, b, rung, t, { emit });
    assert.equal(r.outcome, 'advanced', `${rung}: ${r.reasonKey}`);
    t += 2;
  }
  const [a, b] = pair();
  // Straight after: waiting, and the wait is named.
  const soon = nextRung(db, a, b, t - 1);
  assert.equal(soon.considered, 'intimacy');
  assert.equal(soon.reasonKey, 'bond.block.tooFast');
  // A little later: offered again. This is the line that was `bond.block.top`
  // and gave every couple in the world one night, ever.
  const later = nextRung(db, a, b, t);
  assert.equal(later.offered, 'intimacy', later.reasonKey);
  assert.equal(attemptRung(db, a, b, 'intimacy', t, { emit }).outcome, 'advanced');
});

// ---------------------------------------------------------------------------
// What the dead leave
// ---------------------------------------------------------------------------

test('the mill passes to the widow, and a place with no heir falls vacant rather than to a corpse', () => {
  const { db, world: w } = village();
  const mill = one<{ owner_id: string }>(db, "SELECT owner_id FROM places WHERE id = 'pl_mill'");
  assert.ok(mill?.owner_id);
  const miller = mill.owner_id;
  run(db, 'DELETE FROM bonds WHERE a_id = ? OR b_id = ?', miller, miller);
  const widow = w.livingCharacters().find((c) => c.id !== miller && c.gender === 'f') as Character;
  createBond(db, 'b_mill', 'spouse', miller, widow.id, 0, {});

  const left = die(db, miller, 10, 'illness');
  assert.equal(left?.heirId, widow.id);
  assert.equal(left?.places, 1);
  assert.equal(one<{ owner_id: string }>(db, "SELECT owner_id FROM places WHERE id = 'pl_mill'")?.owner_id, widow.id);

  // And now she dies with nobody.
  run(db, 'DELETE FROM bonds WHERE a_id = ? OR b_id = ?', widow.id, widow.id);
  die(db, widow.id, 20, 'illness');
  assert.equal(one<{ owner_id: string | null }>(db, "SELECT owner_id FROM places WHERE id = 'pl_mill'")?.owner_id, null);
  assert.equal(
    all<{ id: string }>(db, 'SELECT p.id FROM places p JOIN characters c ON c.id = p.owner_id WHERE c.alive = 0').length,
    0,
    'no place is held by the dead',
  );
});

// ---------------------------------------------------------------------------
// Meat
// ---------------------------------------------------------------------------

test('meat has a price, so a farmer can sell it and a hungry man can buy it', () => {
  const { db, world: w } = village();
  const cafe = w.place('pl_cafe');
  assert.ok(cafe && cafe.ownerId);
  assert.ok(w.price('pl_cafe', 'meat') !== null, 'no price row: a thousand portions sat unsellable while the village starved');
  const farmer = 'ch_hale';
  run(db, "UPDATE characters SET place_id = 'pl_cafe' WHERE id = ?", farmer);
  run(db, 'UPDATE characters SET coin = 50 WHERE id = ?', cafe.ownerId);
  w.addStock(farmer, 'meat', 5);
  const sold = act(w, farmer, 'sell', { good: 'meat', qty: 2 });
  assert.equal(sold.ok, true, JSON.stringify(sold));
  assert.equal(w.stock(farmer, 'meat'), 3);
  assert.equal(w.stock(cafe.ownerId as ID, 'meat'), 2);
});
