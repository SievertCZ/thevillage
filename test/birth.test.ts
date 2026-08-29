// A VILLAGE THAT CANNOT REPLACE ANYBODY IS CLOSING, NOT RUNNING.
//
// Every death used to be permanent. A hundred and twenty days of simulation
// could only ever end smaller than it began, and the most consequential thing
// two people can do to each other resolved as a number moving.
//
// These tests pin the timescale and the costs, because both are the design and
// both have already been wrong once: `GESTATION_PHASES` was 360, which is 4.1
// game years - an elephant - and it had never fired, so nobody had noticed.
//
// Run: node --no-warnings --test test/birth.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { one, openDb, run } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';
import {
  FERTILE_FROM,
  FERTILE_TO,
  GESTATION_PHASES,
  WORKING_AGE,
  birthOutcome,
  canWork,
  childAppetite,
  childrenOf,
  conceive,
  couldConceive,
  howFarAlong,
  isPregnant,
  showing,
  surnameFor,
} from '../src/world/birth.ts';
import { PHASES_PER_YEAR } from '../src/world/seasons.ts';
import { makeRng } from '../src/core/util.ts';

function village(seed = 11) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

function couple(w: World) {
  const her = w.livingCharacters().find((c) => c.gender === 'f' && c.age >= 22 && c.age <= 34);
  const him = w.livingCharacters().find((c) => c.gender === 'm' && c.age >= 22);
  assert.ok(her && him);
  return { her, him };
}

// ---------------------------------------------------------------------------
// The timescale
// ---------------------------------------------------------------------------

test('a pregnancy is nine months of this world, not of some other one', () => {
  const share = GESTATION_PHASES / PHASES_PER_YEAR;
  assert.ok(
    share > 0.6 && share < 0.9,
    `gestation is ${share.toFixed(2)} of a year; nine months is three quarters. ` +
      'It was once 4.1 game years, which is an elephant, and it never fired',
  );
});

test('a child is a mouth long before it is a pair of hands', () => {
  assert.equal(canWork(0), false);
  assert.equal(canWork(WORKING_AGE - 1), false);
  assert.equal(canWork(WORKING_AGE), true);
  assert.ok(childAppetite(0) > 0, 'a baby eats from the first day');
  assert.ok(
    childAppetite(0) < childAppetite(WORKING_AGE - 1),
    'and a boy of ten eats nearly like a man - a family is a real cost, not a bonus',
  );
});

// ---------------------------------------------------------------------------
// Who may, and who may not
// ---------------------------------------------------------------------------

test('only a living adult woman inside the fertile years, and not already carrying', () => {
  const { db, world: w } = village();
  const { her, him } = couple(w);

  assert.equal(couldConceive(db, her), true);
  assert.equal(couldConceive(db, him), false, 'not a man');
  assert.equal(
    couldConceive(db, { ...her, age: FERTILE_FROM - 1 }),
    false,
    'nobody under eighteen, here as everywhere else in this world',
  );
  assert.equal(couldConceive(db, { ...her, age: FERTILE_TO + 5 }), false);
  assert.equal(couldConceive(db, { ...her, alive: false }), false);

  conceive(db, her.id, him.id, 0, w.rng, 1);
  assert.equal(couldConceive(db, her), false, 'and not twice at once');
});

test('it shows before it is announced', () => {
  const { db, world: w } = village();
  const { her, him } = couple(w);
  const p = conceive(db, her.id, him.id, 0, w.rng, 1);
  assert.ok(p);
  if (!p) return;

  assert.equal(showing(p, 4), false, 'nobody can see it in the first month');
  assert.equal(showing(p, GESTATION_PHASES - 4), true, 'and everybody can see it by the last');
  assert.equal(p.known, false, 'being SEEN and having SAID are different facts');
  assert.ok(howFarAlong(p, GESTATION_PHASES) >= 1);
});

// ---------------------------------------------------------------------------
// The birth
// ---------------------------------------------------------------------------

test('a child arrives, with two parents and a name of its own', () => {
  // Not every birth produces a child - about one in eleven goes badly even for
  // a fed, rested mother, and that is deliberate. So this walks seeds until it
  // finds a live birth and then checks what a live birth must be. The odds
  // themselves are held down separately, below.
  const { db, w, her, him } = (() => {
    for (const seed of [11, 3, 5, 7, 13, 17, 23]) {
      const v = village(seed);
      const c = couple(v.world);
      conceive(v.db, c.her.id, c.him.id, v.world.tick, v.world.rng, 1);
      for (let i = 0; i < GESTATION_PHASES + 4; i += 1) {
        run(v.db, 'UPDATE characters SET food_days = 5 WHERE alive = 1');
        tick(v.world);
      }
      const p = one<{ outcome: string }>(
        v.db, 'SELECT outcome FROM pregnancies WHERE mother_id = ?', c.her.id,
      );
      if (p?.outcome === 'birth.well') return { db: v.db, w: v.world, her: c.her, him: c.him };
    }
    throw new Error('seven seeds and not one live birth - the odds are wrong');
  })();

  const kids = childrenOf(db, her.id);
  assert.equal(kids.length, 1);
  assert.deepEqual(
    childrenOf(db, him.id).map((k) => k.id),
    kids.map((k) => k.id),
    'both parents are bound to the same child, or inheritance and grief go to the wrong people',
  );

  const child = w.character(kids[0].id);
  assert.ok(child);
  if (!child) return;
  assert.equal(child.alive, true);
  assert.equal(child.mind, 'native');
  assert.ok(child.age < 1);
  assert.equal(child.coin, 0, 'nobody is born with money');
  // Where she was AT THE MOMENT, which is what the event records - not where
  // she is now, because she has had two and a half weeks to walk away from it
  // and a newborn does not follow her about.
  const born = one<{ place_id: string }>(
    db, "SELECT place_id FROM events WHERE type = 'Born' AND target_id = ?", child.id,
  );
  assert.ok(born, 'a birth is an event, and the event says where');
  assert.equal(
    child.placeId,
    born?.place_id,
    'nobody is born somewhere their mother was not standing',
  );
});

test('a child takes its father family name, or its mother when there is none', () => {
  assert.equal(surnameFor('Dren Coll', 'Elara Finn'), 'Coll');
  assert.equal(surnameFor(null, 'Elara Finn'), 'Finn');
});

test('a birth can go wrong, and the two ways it goes wrong are different griefs', () => {
  const rng = makeRng(4);
  let stillborn = 0;
  let motherLost = 0;
  let well = 0;
  // A woman who is worn out and has been going hungry.
  // Two thousand, not four hundred: at the smaller sample the two bad ends
  // are close enough that noise alone flips which is commoner.
  for (let i = 0; i < 2000; i += 1) {
    const o = birthOutcome({ age: 41, condition: 0.15, foodDays: -1 }, rng);
    if (!o.child) stillborn += 1;
    else if (!o.motherLives) motherLost += 1;
    else well += 1;
  }
  assert.ok(well > 0, 'the ordinary case must remain a healthy child and a living mother');
  assert.ok(stillborn > 0 && motherLost > 0, 'both bad ends must be reachable');
  assert.ok(
    stillborn > motherLost,
    'losing the child must be commoner than losing the mother; the rarer one is the tragedy',
  );

  // And the same woman, fed and in good condition, should fare better.
  let hardWhenWell = 0;
  for (let i = 0; i < 2000; i += 1) {
    const o = birthOutcome({ age: 26, condition: 0.9, foodDays: 5 }, rng);
    if (!o.child || !o.motherLives) hardWhenWell += 1;
  }
  assert.ok(
    hardWhenWell < stillborn + motherLost,
    'being fed and rested has to matter, or hunger is decoration',
  );
});

test('a mother who dies before her time leaves no child behind her', () => {
  const { db, world: w } = village();
  const { her, him } = couple(w);
  conceive(db, her.id, him.id, w.tick, w.rng, 1);
  run(db, "UPDATE characters SET alive = 0, death_cause = 'hunger' WHERE id = ?", her.id);

  const before = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters')?.c ?? 0;
  for (let i = 0; i < GESTATION_PHASES + 4; i += 1) tick(w);
  assert.equal(
    one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters')?.c ?? 0,
    before,
    'a pregnancy whose mother starved does not deliver anyway',
  );
  assert.equal(isPregnant(db, her.id), false, 'and it is closed rather than left hanging for ever');
});
