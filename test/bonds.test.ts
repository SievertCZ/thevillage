// BONDS - the ladder, attraction, jealousy, and love that lasts.
//
// Run: node --no-warnings --test test/bonds.test.ts
//
// These are not unit tests of arithmetic. Each one encodes a claim the world
// makes about itself, in the form that would catch it if it stopped being true:
//
//   a rung cannot be skipped, bought, or forced by asking often enough;
//   attraction is derived from what happened, not declared by a preference;
//   a refusal costs the person who asked, and costs more the second time;
//   jealousy fires where somebody has a claim and nowhere else;
//   a marriage of a season and a three-day infatuation do not decay alike;
//   the world never answers an intimate question for a mind that brought its own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, j, run, type DB } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute } from '../src/world/engine.ts';
import { makeRng } from '../src/core/util.ts';
import type { Character, ID, RelDim } from '../src/core/types.ts';
import {
  ADULT_AGE,
  applyFeeling,
  attemptRung,
  attraction,
  bondResilience,
  createBond,
  decayFeelings,
  getRelationship,
  intimacyConsequences,
  jealousy,
  mayWorldInitiate,
  nextRung,
  normalizeDelta,
  rungState,
  whoWouldCare,
  willingness,
  type RungEvent,
} from '../src/world/relationships.ts';
import { BOND_CS, BOND_EN, BOND_KEYS } from '../src/i18n/bond-strings.ts';

// ---------------------------------------------------------------------------
// A village, and the small amount of scaffolding the tests need
// ---------------------------------------------------------------------------

function freshWorld() {
  const db = openDb(':memory:');
  seedVillage(db, 20260827, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

/**
 * Stands in for `world.emit`. The engine will pass the real one; what matters
 * here is that a rung event is WRITTEN, because the ladder reads its own state
 * back out of the event log and nowhere else.
 */
function emitter(db: DB, tick: () => number) {
  let n = 0;
  const emitted: RungEvent[] = [];
  const emit = (ev: RungEvent): ID => {
    const id = `tev_${String(++n).padStart(5, '0')}`;
    run(
      db,
      `INSERT INTO events (id, tick, type, place_id, actor_id, target_id, payload, visibility, salience, process, text_key, text_params)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      tick(),
      ev.type,
      ev.placeId,
      ev.actorId,
      ev.targetId,
      j(ev.payload),
      ev.visibility,
      ev.salience,
      ev.textKey,
      j(ev.textParams),
    );
    emitted.push(ev);
    return id;
  };
  return { emit, emitted };
}

/** Put a feeling in place directly, standing in for the history that earned it. */
function feel(db: DB, from: ID, to: ID, dims: Partial<Record<RelDim, number>>, interactions = 20) {
  run(
    db,
    `INSERT INTO relationships (from_id, to_id, dims, last_cause, digest, interactions, last_interaction_tick, updated_tick)
     VALUES (?, ?, ?, '{}', '', ?, 0, 0)
     ON CONFLICT(from_id, to_id) DO UPDATE SET dims = excluded.dims, interactions = excluded.interactions`,
    from,
    to,
    j({
      trust: 0, affection: 0, respect: 0, fear: 0,
      obligation: 0, rivalry: 0, desire: 0, familiarity: 0,
      ...dims,
    }),
    interactions,
  );
}

/** Warm both directions to the same place, which most tests want. */
function mutual(db: DB, a: ID, b: ID, dims: Partial<Record<RelDim, number>>, interactions = 20) {
  feel(db, a, b, dims, interactions);
  feel(db, b, a, dims, interactions);
}

function setChar(db: DB, id: ID, cols: Record<string, string | number>) {
  for (const [k, v] of Object.entries(cols)) {
    run(db, `UPDATE characters SET ${k} = ? WHERE id = ?`, v, id);
  }
}

const READY = { familiarity: 0.7, affection: 0.65, desire: 0.6, trust: 0.5 };

/** Walk a pair all the way up the ladder, phase by phase, and report each step. */
function climb(
  db: DB,
  world: World,
  aId: ID,
  bId: ID,
  startTick = 0,
): { rung: string; outcome: string; reason: string; tick: number }[] {
  let tick = startTick;
  const { emit } = emitter(db, () => tick);
  const log: { rung: string; outcome: string; reason: string; tick: number }[] = [];
  for (const rung of ['flirt', 'court', 'kiss', 'intimacy'] as const) {
    const a = world.character(aId);
    const b = world.character(bId);
    assert.ok(a && b);
    if (!a || !b) break;
    const r = attemptRung(db, a, b, rung, tick, { emit, rng: makeRng(7), witnesses: [] });
    log.push({ rung, outcome: r.outcome, reason: r.reasonKey, tick });
    if (r.outcome !== 'advanced') break;
    tick += 5;
  }
  return log;
}

// ===========================================================================
// ATTRACTION IS DERIVED, NEVER DECLARED
// ===========================================================================

test('a preference alone produces almost no attraction', () => {
  const { db, world } = freshWorld();
  const pell = world.character('ch_pell');
  const sela = world.character('ch_sela');
  assert.ok(pell && sela);
  if (!pell || !sela) return;

  // They can read each other that way - and have never met.
  feel(db, pell.id, sela.id, {}, 0);
  const bare = attraction(db, pell, sela);
  assert.equal(bare.possible, true, 'the preference is there');
  assert.ok(bare.value < 0.2, `a preference on its own must be nearly nothing, got ${bare.value.toFixed(3)}`);
});

test('the same preference gives different answers about different people', () => {
  const { db, world } = freshWorld();
  const maya = world.character('ch_maya');
  assert.ok(maya);
  if (!maya) return;

  // Two men Maya could read the same way. One of them she knows and likes.
  feel(db, maya.id, 'ch_pell', { familiarity: 0.7, affection: 0.55 }, 30);
  feel(db, maya.id, 'ch_dren', { familiarity: 0.05, affection: 0 }, 1);

  const toPell = attraction(db, maya, world.character('ch_pell') as Character);
  const toDren = attraction(db, maya, world.character('ch_dren') as Character);

  assert.ok(
    toPell.value > toDren.value * 2.5,
    `preference must not be doing the work: Pell ${toPell.value.toFixed(3)} vs Dren ${toDren.value.toFixed(3)}`,
  );
  assert.equal(toPell.leading, 'familiarity');
});

test('every input actually moves attraction, and none of them is coin', () => {
  const { db, world } = freshWorld();
  const base = () => {
    feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.5, affection: 0.3 }, 12);
    setChar(db, 'ch_pell', { condition: 0.5, standing: 0.5, age_years: 29 });
    setChar(db, 'ch_maya', { condition: 0.6, needs: j({ hunger: 0.2, safety: 0.1 }) });
    const m = world.character('ch_maya');
    const p = world.character('ch_pell');
    assert.ok(m && p);
    return attraction(db, m as Character, p as Character).value;
  };
  const before = base();

  // Condition.
  setChar(db, 'ch_pell', { condition: 0.95 });
  const better = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character).value;
  assert.ok(better > before, 'condition must count');

  // Age distance.
  setChar(db, 'ch_pell', { condition: 0.5, age_years: 63 });
  const older = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character).value;
  assert.ok(older < before, 'age distance must count');

  // Coin must not.
  setChar(db, 'ch_pell', { age_years: 29, coin: 5000 });
  const rich = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character).value;
  assert.equal(
    rich.toFixed(6),
    before.toFixed(6),
    'attraction read a purse; nothing in this world may be bought that way',
  );
});

test('rivalry, distrust and hunger pull attraction down', () => {
  const { db, world } = freshWorld();
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.7, affection: 0.5 }, 25);
  const calm = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character);

  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.7, affection: 0.5, rivalry: 0.6, trust: -0.4 }, 25);
  const strained = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character);
  assert.ok(strained.value < calm.value * 0.6, 'a rival you distrust is not attractive');
  assert.equal(strained.leading, 'strain');

  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.7, affection: 0.5 }, 25);
  setChar(db, 'ch_maya', { needs: j({ hunger: 0.95, safety: 0.2 }) });
  const starving = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character);
  assert.ok(starving.value < calm.value * 0.75, 'a starving person is thinking about bread');
});

// ===========================================================================
// THE LADDER
// ===========================================================================

test('a rung cannot be skipped', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  let tick = 0;
  const { emit } = emitter(db, () => tick);
  const maya = world.character('ch_maya') as Character;
  const pell = world.character('ch_pell') as Character;

  // Everything they feel is far past what any rung asks for.
  for (const rung of ['court', 'kiss', 'intimacy'] as const) {
    const r = attemptRung(db, maya, pell, rung, tick, { emit });
    assert.equal(r.outcome, 'blocked', `${rung} was reachable from nothing`);
    assert.equal(r.reasonKey, 'bond.block.skipped');
  }
  // The first rung, and only the first, is available.
  assert.equal(attemptRung(db, maya, pell, 'flirt', tick, { emit }).outcome, 'advanced');
  // And now the third still is not.
  tick = 10;
  assert.equal(attemptRung(db, maya, pell, 'kiss', tick, { emit }).reasonKey, 'bond.block.skipped');
});

test('the ladder can be climbed, one rung at a time, and only in order', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  const log = climb(db, world, 'ch_maya', 'ch_pell');
  assert.deepEqual(
    log.map((l) => `${l.rung}:${l.outcome}`),
    ['flirt:advanced', 'court:advanced', 'kiss:advanced', 'intimacy:advanced'],
  );
  const state = rungState(db, 'ch_maya', 'ch_pell');
  assert.equal(state.reached, 'intimacy');
  assert.deepEqual(state.history.map((h) => h.rung), ['flirt', 'court', 'kiss', 'intimacy']);
});

test('a rung is refused between anybody who is not two adults, whatever they feel', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', { familiarity: 1, affection: 1, desire: 1, trust: 1 }, 90);
  setChar(db, 'ch_pell', { age_years: ADULT_AGE - 1 });
  let tick = 0;
  const { emit } = emitter(db, () => tick);
  const r = attemptRung(
    db,
    world.character('ch_maya') as Character,
    world.character('ch_pell') as Character,
    'flirt',
    tick,
    { emit },
  );
  assert.equal(r.outcome, 'blocked');
  assert.equal(r.reasonKey, 'bond.block.notAdult');
  assert.equal(r.eventId, null, 'a blocked rung must leave no trace in the record');
});

test('kin are refused before any feeling is consulted', () => {
  const { db, world } = freshWorld();
  // Hale and Sela are seeded siblings, and fond of each other.
  mutual(db, 'ch_hale', 'ch_sela', { familiarity: 1, affection: 1, desire: 1, trust: 1 }, 90);
  const { emit } = emitter(db, () => 0);
  const r = attemptRung(
    db,
    world.character('ch_hale') as Character,
    world.character('ch_sela') as Character,
    'flirt',
    0,
    { emit },
  );
  assert.equal(r.reasonKey, 'bond.block.kin');
});

test('a rung cannot be bought, and fear does not stand in for willingness', () => {
  const { db, world } = freshWorld();
  const maya = () => world.character('ch_maya') as Character;
  const pell = () => world.character('ch_pell') as Character;

  feel(db, 'ch_pell', 'ch_maya', { familiarity: 0.5, affection: 0.2, desire: 0.2 }, 20);
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.5, affection: 0.2, desire: 0.2 }, 20);
  const plain = willingness(db, maya(), pell(), 'court', 0).value;

  // A fortune in his purse, and everything she is owed.
  setChar(db, 'ch_pell', { coin: 100000, standing: 1 });
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.5, affection: 0.2, desire: 0.2, obligation: 1 }, 20);
  const bought = willingness(db, maya(), pell(), 'court', 0).value;
  assert.ok(
    bought <= plain + 0.02,
    `obligation and a purse raised willingness ${plain.toFixed(3)} -> ${bought.toFixed(3)}`,
  );

  // And terror of him lowers it, which is the only direction fear may move.
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.5, affection: 0.2, desire: 0.2, fear: 0.9 }, 20);
  const afraid = willingness(db, maya(), pell(), 'court', 0);
  assert.ok(afraid.value < plain, 'fear must never raise willingness');
  assert.equal(afraid.willing, false);
  assert.equal(afraid.reasonKey, 'bond.refuse.afraid');
});

test('one-sided longing never advances a rung', () => {
  const { db, world } = freshWorld();
  // He is besotted. She has barely noticed him.
  feel(db, 'ch_pell', 'ch_maya', { familiarity: 0.9, affection: 0.9, desire: 0.9, trust: 0.8 }, 60);
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.2, affection: 0, desire: 0 }, 4);
  const { emit } = emitter(db, () => 0);
  const r = attemptRung(
    db,
    world.character('ch_pell') as Character,
    world.character('ch_maya') as Character,
    'flirt',
    0,
    { emit },
  );
  assert.equal(r.outcome, 'refused');
  assert.equal(r.refusedBy, 'ch_maya');
});

// ===========================================================================
// A REFUSAL COSTS, AND PRESSING COSTS MORE
// ===========================================================================

test('a refusal costs the person who asked, and the second one costs more', () => {
  const { db, world } = freshWorld();
  feel(db, 'ch_pell', 'ch_maya', { familiarity: 0.8, affection: 0.7, desire: 0.7, trust: 0.5 }, 40);
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.18, affection: 0, desire: 0 }, 4);
  let tick = 0;
  const { emit } = emitter(db, () => tick);
  const pell = () => world.character('ch_pell') as Character;
  const maya = () => world.character('ch_maya') as Character;

  const before = getRelationship(db, 'ch_pell', 'ch_maya').dims.desire;
  const first = attemptRung(db, pell(), maya(), 'flirt', tick, { emit });
  assert.equal(first.outcome, 'refused');
  const afterFirst = getRelationship(db, 'ch_pell', 'ch_maya').dims.desire;
  assert.ok(afterFirst < before, 'being turned down must cost the suitor something');

  // He asks again. This time it costs her patience as well as his hope.
  tick = 2;
  const herBefore = getRelationship(db, 'ch_maya', 'ch_pell').dims;
  const second = attemptRung(db, pell(), maya(), 'flirt', tick, { emit });
  assert.equal(second.outcome, 'refused');
  const herAfter = getRelationship(db, 'ch_maya', 'ch_pell').dims;
  assert.ok(
    herAfter.affection < herBefore.affection,
    'a suitor who will not take no for an answer must cost himself her regard',
  );
  assert.ok(herAfter.rivalry > herBefore.rivalry, 'and she should begin to resent him');

  const afterSecond = getRelationship(db, 'ch_pell', 'ch_maya').dims.desire;
  assert.ok(
    before - afterFirst < afterFirst - afterSecond,
    'the second refusal must cut deeper than the first',
  );
});

test('asking again lowers the willingness it was trying to raise', () => {
  const { db, world } = freshWorld();
  // She is not far off yes, and he is about to make sure she never gets there.
  feel(db, 'ch_pell', 'ch_maya', { familiarity: 0.8, affection: 0.7, desire: 0.7, trust: 0.5 }, 40);
  feel(db, 'ch_maya', 'ch_pell', { familiarity: 0.2, affection: 0.02, desire: 0 }, 6);
  let tick = 0;
  const { emit } = emitter(db, () => tick);
  const pell = () => world.character('ch_pell') as Character;
  const maya = () => world.character('ch_maya') as Character;

  const w0 = willingness(db, maya(), pell(), 'flirt', tick).value;
  for (let i = 0; i < 3; i++) {
    attemptRung(db, pell(), maya(), 'flirt', tick, { emit });
    tick += 2;
  }
  const w1 = willingness(db, maya(), pell(), 'flirt', tick);
  assert.ok(w1.value < w0, `pressing must not raise willingness: ${w0.toFixed(3)} -> ${w1.value.toFixed(3)}`);
  assert.equal(w1.parts.pressed > 0, true, 'the refusals must be remembered');
  // And the record says why, in a form the village could repeat.
  const refusals = rungState(db, 'ch_pell', 'ch_maya');
  assert.equal(refusals.refusals, 3);
  assert.equal(refusals.refusalsBy['ch_maya'], 3);
});

// ===========================================================================
// WHAT FOLLOWS - CONSEQUENCES, NOT DEPICTION
// ===========================================================================

test('two free people who trust each other get a bond, and nothing else', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  climb(db, world, 'ch_maya', 'ch_pell');

  const out = intimacyConsequences(
    db,
    world.character('ch_maya') as Character,
    world.character('ch_pell') as Character,
    30,
    { emit: emitter(db, () => 30).emit, witnesses: [], rng: makeRng(3) },
  );
  const kinds = out.map((c) => c.kind).sort();
  assert.ok(!kinds.includes('infidelity'), 'nobody was betrayed');
  assert.ok(!kinds.includes('jealousy'), 'nobody had a claim');
  assert.ok(!kinds.includes('regret'), `there was nothing to regret, got ${kinds.join(',')}`);
  assert.ok(
    kinds.includes('bond') || kinds.includes('bondStrengthened'),
    `two free and fond people should end up bonded, got ${kinds.join(',')}`,
  );
});

test('a married man gets regret, a secret, a betrayal and a reputation instead', () => {
  const { db, world } = freshWorld();
  // Dren is seeded married to Mara, and still fond of her.
  mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.7, trust: 0.7 }, 80);
  mutual(db, 'ch_dren', 'ch_maya', READY, 40);

  const out = intimacyConsequences(
    db,
    world.character('ch_dren') as Character,
    world.character('ch_maya') as Character,
    40,
    // The innkeeper was standing there.
    { emit: emitter(db, () => 40).emit, witnesses: ['ch_tovin', 'ch_mara'], rng: makeRng(11) },
  );
  const kinds = new Set(out.map((c) => c.kind));
  assert.ok(kinds.has('regret'), 'he should regret it');
  assert.ok(kinds.has('secret'), 'it should be something to keep quiet');
  assert.ok(kinds.has('infidelity'), 'his wife was betrayed');
  assert.ok(kinds.has('jealousy'), 'and she saw');
  assert.ok(kinds.has('reputation'), 'and it was seen');
  assert.ok(!kinds.has('bond'), 'a betrayal does not get rewarded with a bond');

  const secret = out.find((c) => c.kind === 'secret');
  assert.ok(secret && secret.kind === 'secret');
  if (secret && secret.kind === 'secret') {
    assert.ok(secret.holders.includes('ch_tovin'), 'a secret is only as safe as who saw it');
  }
});

test('what follows is decided by who saw', () => {
  const seenBy = (witnesses: string[]): Set<string> => {
    const { db, world } = freshWorld();
    mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.7, trust: 0.7 }, 80);
    mutual(db, 'ch_dren', 'ch_maya', READY, 40);
    const out = intimacyConsequences(
      db,
      world.character('ch_dren') as Character,
      world.character('ch_maya') as Character,
      40,
      { emit: emitter(db, () => 40).emit, witnesses, rng: makeRng(11) },
    );
    return new Set(out.map((c) => c.kind));
  };
  const alone = seenBy([]);
  const watched = seenBy(['ch_tovin', 'ch_mara']);

  // The betrayal happened either way. Being caught is a different thing.
  assert.ok(alone.has('infidelity') && watched.has('infidelity'));
  assert.ok(!alone.has('reputation'), 'nobody saw, so nothing was said');
  assert.ok(watched.has('reputation'), 'they saw, so it costs him');
  assert.ok(!alone.has('jealousy'), 'his wife does not yet know');
  assert.ok(watched.has('jealousy'), 'his wife was standing there');
});

test('an unknown betrayal is recorded as unknown, not as forgotten', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.7, trust: 0.7 }, 80);
  mutual(db, 'ch_dren', 'ch_maya', READY, 40);
  const before = getRelationship(db, 'ch_mara', 'ch_dren').dims.trust;
  const out = intimacyConsequences(
    db,
    world.character('ch_dren') as Character,
    world.character('ch_maya') as Character,
    40,
    { emit: emitter(db, () => 40).emit, witnesses: [], rng: makeRng(11) },
  );
  const inf = out.find((c) => c.kind === 'infidelity');
  assert.ok(inf && inf.kind === 'infidelity' && inf.known === false);
  assert.equal(
    getRelationship(db, 'ch_mara', 'ch_dren').dims.trust,
    before,
    'a wife who does not know must not lose trust; the world knows, she does not',
  );
});

// ===========================================================================
// JEALOUSY - FIRES WHERE THERE IS A CLAIM AND NOWHERE ELSE
// ===========================================================================

test('jealousy fires for a spouse and not for a passer-by', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.7, trust: 0.7 }, 80);
  // A bystander who knows Dren perfectly well and has no claim on him at all.
  feel(db, 'ch_rike', 'ch_dren', { familiarity: 0.8, affection: 0.4, trust: 0.5 }, 40);

  assert.ok(jealousy(db, 'ch_mara', 'ch_dren', 'ch_maya', 40), 'his wife has a claim');
  assert.equal(jealousy(db, 'ch_rike', 'ch_dren', 'ch_maya', 40), null, 'a friend does not');
  assert.equal(jealousy(db, 'ch_nessa', 'ch_dren', 'ch_maya', 40), null, 'a stranger certainly does not');
});

test('longing counts as a claim, but only once it is real', () => {
  const { db, world } = freshWorld();
  // Sela wants Pell and has for a long time. Nobody has said anything.
  feel(db, 'ch_sela', 'ch_pell', { familiarity: 0.6, affection: 0.5, desire: 0.55 }, 30);
  // Ona has spoken to him twice and thinks he is pleasant.
  feel(db, 'ch_m01', 'ch_pell', { familiarity: 0.2, affection: 0.2, desire: 0.1 }, 3);

  const cares = whoWouldCare(db, 'ch_pell', 'ch_maya', 40).map((c) => c.id);
  assert.ok(cares.includes('ch_sela'), 'real, earned longing is a claim');
  assert.ok(!cares.includes('ch_m01'), 'a pleasant impression is not');

  const claim = jealousy(db, 'ch_sela', 'ch_pell', 'ch_maya', 40);
  assert.ok(claim && claim.via === 'longing');
});

test('jealousy hurts one person and turns into rivalry toward the other', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.7, trust: 0.7 }, 80);
  mutual(db, 'ch_dren', 'ch_maya', READY, 40);
  feel(db, 'ch_mara', 'ch_maya', { familiarity: 0.5, affection: 0.2 }, 20);

  const towardHusband = { ...getRelationship(db, 'ch_mara', 'ch_dren').dims };
  const towardHer = { ...getRelationship(db, 'ch_mara', 'ch_maya').dims };

  intimacyConsequences(
    db,
    world.character('ch_dren') as Character,
    world.character('ch_maya') as Character,
    40,
    { emit: emitter(db, () => 40).emit, witnesses: ['ch_mara'], rng: makeRng(5) },
  );

  const husbandNow = getRelationship(db, 'ch_mara', 'ch_dren').dims;
  const herNow = getRelationship(db, 'ch_mara', 'ch_maya').dims;

  assert.ok(husbandNow.trust < towardHusband.trust, 'the trust goes');
  assert.ok(husbandNow.affection < towardHusband.affection, 'and so does the warmth');
  assert.ok(herNow.rivalry > towardHer.rivalry, 'the rivalry lands on the other woman');
  assert.ok(
    herNow.rivalry - towardHer.rivalry > husbandNow.rivalry - towardHusband.rivalry,
    'and lands harder on her than on him',
  );
});

test('a commitment is a brake on the ladder, not a wall', () => {
  const { db, world } = freshWorld();
  const dren = () => world.character('ch_dren') as Character;
  const maya = () => world.character('ch_maya') as Character;
  mutual(db, 'ch_dren', 'ch_maya', READY, 40);

  // Still in love with his wife: he will not.
  mutual(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: 0.8, trust: 0.8 }, 80);
  const devoted = willingness(db, dren(), maya(), 'kiss', 200);
  assert.equal(devoted.willing, false);
  assert.equal(devoted.reasonKey, 'bond.refuse.committed');

  // The marriage has gone cold. The brake is still there and it is lighter.
  feel(db, 'ch_dren', 'ch_mara', { familiarity: 0.9, affection: -0.3, trust: -0.2 }, 80);
  const cold = willingness(db, dren(), maya(), 'kiss', 200);
  assert.ok(cold.value > devoted.value, 'a dead marriage must brake less than a live one');
  assert.ok(cold.parts.commitment > 0, 'but it must still brake - infidelity should cost');
});

// ===========================================================================
// LOVE THAT DECAYS AND LOVE THAT LASTS
// ===========================================================================

test('a long marriage and a three-day infatuation do not fade alike', () => {
  const { db } = freshWorld();
  const hot = { familiarity: 0.6, affection: 0.7, desire: 0.8, trust: 0.5 };

  // Two pairs, identical feelings. One has a marriage of a season behind it;
  // the other met on Tuesday and has nothing holding it up but the mood.
  mutual(db, 'ch_mara', 'ch_dren', hot, 40); // seeded spouses since tick 0
  mutual(db, 'ch_maya', 'ch_pell', hot, 40);

  // Nothing at all happens to either pair for eighty phases - twenty days.
  for (let t = 240; t < 560; t += 4) decayFeelings(db, t);

  const marriage = getRelationship(db, 'ch_mara', 'ch_dren').dims;
  const fling = getRelationship(db, 'ch_maya', 'ch_pell').dims;

  assert.ok(
    marriage.affection > fling.affection * 1.8,
    `a season of marriage must outlast a fling: ${marriage.affection.toFixed(3)} vs ${fling.affection.toFixed(3)}`,
  );
  assert.ok(marriage.desire > fling.desire * 1.8, 'and so must the wanting');

  // Wanting is the most volatile thing in the set, in both of them.
  assert.ok(
    fling.desire / 0.8 < fling.affection / 0.7,
    'desire must fade faster than affection when nothing feeds it',
  );
  // And nobody forgets who anybody is. Familiarity must be the last to go.
  assert.ok(
    fling.familiarity / 0.6 > (fling.affection / 0.7) * 2,
    `familiarity must far outlast feeling: kept ${(fling.familiarity / 0.6).toFixed(2)} of it against ${(fling.affection / 0.7).toFixed(2)}`,
  );
});

test('inertia comes from how long a bond has lasted, not only how strong it is', () => {
  const { db } = freshWorld();
  const young = { id: 'b1', kind: 'spouse' as const, aId: 'a', bId: 'b', strength: 0.9, since: 300, until: null, publicKnowledge: true };
  const old = { ...young, id: 'b2', since: 0 };
  assert.ok(bondResilience(old, 320) > bondResilience(young, 320) * 2);
  // An ended bond holds nothing at all.
  assert.equal(bondResilience({ ...old, until: 310 }, 320), 0);
});

test('a bond slows drift but does not soften a betrayal', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_mara', 'ch_dren', { familiarity: 0.9, affection: 0.8, trust: 0.8 }, 80);
  mutual(db, 'ch_dren', 'ch_maya', READY, 40);
  const before = getRelationship(db, 'ch_mara', 'ch_dren').dims.trust;
  intimacyConsequences(
    db,
    world.character('ch_dren') as Character,
    world.character('ch_maya') as Character,
    300,
    { emit: emitter(db, () => 300).emit, witnesses: ['ch_mara'], rng: makeRng(2) },
  );
  const after = getRelationship(db, 'ch_mara', 'ch_dren').dims.trust;
  assert.ok(before - after > 0.15, `a long marriage must not absorb this: ${before} -> ${after}`);
});

// ===========================================================================
// THE WORLD NEVER ANSWERS FOR A MIND THAT BROUGHT ITS OWN
// ===========================================================================

test('the world computes no willingness for a human or an external mind', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  setChar(db, 'ch_maya', { mind: 'external' });
  const maya = world.character('ch_maya') as Character;
  const pell = world.character('ch_pell') as Character;

  assert.equal(mayWorldInitiate(maya), false);
  const w = willingness(db, maya, pell, 'flirt', 0);
  assert.equal(w.decided, false, 'the world must not decide this');
  assert.equal(w.willing, false);
  assert.equal(w.value, 0, 'and must not even compute a number');
  assert.equal(w.reasonKey, 'bond.consent.theirs');
});

test('a rung involving a mind that brought its own waits for an answer', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  setChar(db, 'ch_maya', { mind: 'human' });
  const { emit, emitted } = emitter(db, () => 0);
  const pell = () => world.character('ch_pell') as Character;
  const maya = () => world.character('ch_maya') as Character;

  const waiting = attemptRung(db, pell(), maya(), 'flirt', 0, { emit });
  assert.equal(waiting.outcome, 'awaiting_consent');
  assert.equal(waiting.awaitingFrom, 'ch_maya');
  assert.equal(emitted.length, 0, 'nothing happened, so nothing was written');

  // Her own answer, and only her own answer, moves it.
  const no = attemptRung(db, pell(), maya(), 'flirt', 0, { emit, consent: { ch_maya: false } });
  assert.equal(no.outcome, 'refused');
  assert.equal(no.refusedBy, 'ch_maya');

  const yes = attemptRung(db, pell(), maya(), 'flirt', 2, { emit, consent: { ch_maya: true } });
  assert.equal(yes.outcome, 'advanced');
});

test('the room offered to an external mind is the same room', () => {
  const { db, world } = freshWorld();
  mutual(db, 'ch_maya', 'ch_pell', READY, 40);
  const native = nextRung(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character, 0);
  setChar(db, 'ch_maya', { mind: 'external' });
  const external = nextRung(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character, 0);

  assert.equal(external.offered, native.offered, 'the same situation is offered to everybody');
  assert.equal(native.worldMayAct, true);
  assert.equal(external.worldMayAct, false, 'but the world may not act on it for them');
});

// ===========================================================================
// HOUSEKEEPING THAT STILL EARNS ITS PLACE
// ===========================================================================

test('a feeling written under the wrong name is folded in, not thrown away', () => {
  // Three call sites in the engine write `resentment`, which is not a stored
  // dimension, and every one of them was being silently discarded.
  const { db } = freshWorld();
  const folded = normalizeDelta({ resentment: 0.2, familiarity: 0.05 });
  assert.equal(folded.rivalry, 0.2);
  assert.ok((folded.affection ?? 0) < 0);
  assert.ok(!('resentment' in folded));

  const before = getRelationship(db, 'ch_maya', 'ch_pell').dims.rivalry;
  applyFeeling(db, 'ch_maya', 'ch_pell', { resentment: 0.3 }, null, 0);
  assert.ok(getRelationship(db, 'ch_maya', 'ch_pell').dims.rivalry > before);
});

test('every new string exists in both languages', () => {
  const missing: string[] = [];
  for (const k of BOND_KEYS) if (!(k in BOND_CS)) missing.push(k);
  assert.deepEqual(missing, [], 'Czech is missing keys');
  for (const k of Object.keys(BOND_CS)) if (!(k in BOND_EN)) missing.push(k);
  assert.deepEqual(missing, [], 'English is missing keys');
});

test('no string in the world describes the act', () => {
  // The constitution: the world provides the room, never the depiction. This is
  // the guard that keeps a well-meaning later edit from crossing that line.
  const banned = /\b(naked|nahá|nahý|breast|thigh|moan|thrust|undress|svlék|prsa|stehn)/i;
  for (const dict of [BOND_EN, BOND_CS]) {
    for (const [k, v] of Object.entries(dict)) {
      assert.ok(!banned.test(v), `${k} depicts rather than reports: "${v}"`);
    }
  }
});

// ===========================================================================
// AND THE WHOLE THING, END TO END, IN A LIVE VILLAGE
// ===========================================================================

test('a courtship built out of real events reaches a bond, and the causes survive', () => {
  const { db, world } = freshWorld();
  // Nothing here is set by hand except the fact that they know each other:
  // everything else is earned through the engine's own gift handling.
  const justification = {
    goalId: null, beliefIds: [], memoryIds: [], score: 1,
    alternatives: [], decidedBy: 'utility' as const,
    externalReasonRefs: null, causeEventIds: [],
  };
  run(db, 'UPDATE characters SET place_id = ? WHERE id IN (?, ?)', 'pl_park', 'ch_maya', 'ch_pell');
  run(db, 'INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)', 'ch_pell', 'flowers', 12);
  run(db, 'INSERT OR REPLACE INTO self_made (owner_id, good, qty) VALUES (?, ?, ?)', 'ch_pell', 'flowers', 12);
  run(db, 'INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)', 'ch_maya', 'flowers', 12);
  run(db, 'INSERT OR REPLACE INTO self_made (owner_id, good, qty) VALUES (?, ?, ?)', 'ch_maya', 'flowers', 12);

  for (let i = 0; i < 8; i++) {
    for (const [from, to] of [['ch_pell', 'ch_maya'], ['ch_maya', 'ch_pell']] as const) {
      execute(world, {
        id: `it_${i}_${from}`, actorId: from, type: 'gift',
        params: { to, good: 'flowers', qty: 1 }, justification, tick: 0,
      });
      execute(world, {
        id: `is_${i}_${from}`, actorId: from, type: 'speak',
        params: { to, register: 'warm' }, justification, tick: 0,
      });
    }
  }

  const her = getRelationship(db, 'ch_maya', 'ch_pell').dims;
  const him = getRelationship(db, 'ch_pell', 'ch_maya').dims;
  assert.ok(her.affection > 0.2 && him.affection > 0.2, 'eight bunches of flowers each should count for something');

  const drawn = attraction(db, world.character('ch_maya') as Character, world.character('ch_pell') as Character);
  assert.ok(drawn.value > 0.25, `attraction should have been earned: ${drawn.value.toFixed(3)}`);

  const log = climb(db, world, 'ch_pell', 'ch_maya');
  assert.equal(log[0].outcome, 'advanced', 'a flirtation should be within reach after that');
  // Whatever it reached, it reached in order and left a record of every step.
  const state = rungState(db, 'ch_pell', 'ch_maya');
  const order = state.history.map((h) => h.rung);
  assert.deepEqual(order, order.slice().sort((x, y) => ['flirt', 'court', 'kiss', 'intimacy'].indexOf(x) - ['flirt', 'court', 'kiss', 'intimacy'].indexOf(y)));
});

// ===========================================================================
// THE ENGINE GREW ITS OWN LADDER IN PARALLEL, AND BOTH ARE IN THE RECORD
// ===========================================================================

test('the ladder reads the event names the engine actually writes', () => {
  // engine.ts has `flirt` / `kiss` / `lie_with` handlers emitting Flirted,
  // Kissed, LayWith, FlirtRebuffed, KissRefused and Declined. Any world that
  // has been running already has those rows, and the ladder's whole memory is
  // the event log - so it has to be able to read them.
  const { db } = freshWorld();
  const { emit } = emitter(db, () => 0);
  emit({
    type: 'Flirted', placeId: 'pl_square', actorId: 'ch_maya', targetId: 'ch_pell',
    visibility: 'local', salience: 0.3, textKey: 'ev.flirted', textParams: {}, payload: {},
  });
  assert.equal(rungState(db, 'ch_maya', 'ch_pell').reached, 'flirt');

  emit({
    type: 'Kissed', placeId: 'pl_square', actorId: 'ch_pell', targetId: 'ch_maya',
    visibility: 'local', salience: 0.7, textKey: 'ev.kissed', textParams: {}, payload: {},
  });
  assert.equal(rungState(db, 'ch_maya', 'ch_pell').reached, 'kiss', 'read in either direction');

  emit({
    type: 'LayWith', placeId: 'pl_square', actorId: 'ch_maya', targetId: 'ch_pell',
    visibility: 'private', salience: 0.9, textKey: 'ev.layWith', textParams: {}, payload: {},
  });
  assert.equal(rungState(db, 'ch_maya', 'ch_pell').reached, 'intimacy');

  // And its three names for a refusal all count as refusals, so somebody who
  // will not take no for an answer is still charged for it.
  for (const type of ['FlirtRebuffed', 'KissRefused', 'Declined']) {
    emit({
      type, placeId: 'pl_square', actorId: 'ch_pell', targetId: 'ch_maya',
      visibility: 'local', salience: 0.4, textKey: 'ev.x', textParams: {}, payload: {},
    });
  }
  const st = rungState(db, 'ch_maya', 'ch_pell');
  assert.equal(st.refusals, 3);
  assert.equal(st.refusalsBy['ch_maya'], 3, 'the refuser is whoever was asked');
});
