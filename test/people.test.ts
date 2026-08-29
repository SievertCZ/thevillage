// YOUR PEOPLE - the panel of faces, and the wall it must never breach.
//
// Run: node --no-warnings --test test/people.test.ts
//
// Each test encodes a claim /api/people makes about itself:
//
//   a spouse appears, named from the asker's side and in the asker's language;
//   family is named by blood and by gender - a son, a mother - never 'bond#3';
//   who pays you and whom you pay both stand in the panel;
//   a body the levy took reads 'at war', never the name of a place;
//   and NOTHING numeric from inside another person ever crosses the line -
//   no coin, no food_days, no needs, no motivation, not once, not ever.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, run, type DB } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { peopleOf } from '../src/adapter/people.ts';
import type { Character } from '../src/core/types.ts';

function freshWorld(): { db: DB; world: World } {
  const db = openDb(':memory:');
  seedVillage(db, 20260829, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return { db, world: new World(db) };
}

function must(world: World, id: string): Character {
  const c = world.character(id);
  assert.ok(c, `seed is missing ${id}`);
  return c as Character;
}

// The seed marries Mara Teln (f) to Dren Coll (m) - bond_00001.
test('a spouse appears with the right tie, in both languages', () => {
  const { world } = freshWorld();
  const dren = must(world, 'ch_dren');
  const mara = must(world, 'ch_mara');

  const en = peopleOf(world, dren, 'en');
  const wife = en.people.find((p) => p.id === mara.id);
  assert.ok(wife, 'the spouse is missing from the panel');
  assert.equal(wife!.tie, 'wife');
  assert.equal(wife!.alive, true);

  const cs = peopleOf(world, dren, 'cs');
  const manzelka = cs.people.find((p) => p.id === mara.id);
  assert.ok(manzelka, 'the spouse is missing from the Czech panel');
  assert.equal(manzelka!.tie, 'manželka');

  // And from the other side of the same bond: a husband.
  const back = peopleOf(world, mara, 'en').people.find((p) => p.id === dren.id);
  assert.ok(back, 'the marriage only shows one way');
  assert.equal(back!.tie, 'husband');
});

// The seed makes Bela Ruskin (f) the parent of Pell Ordo (m) - bond_00003.
test('blood is named by direction and by gender: a son one way, a mother the other', () => {
  const { world } = freshWorld();
  const bela = must(world, 'ch_bela');
  const pell = must(world, 'ch_pell');

  const son = peopleOf(world, bela, 'en').people.find((p) => p.id === pell.id);
  assert.ok(son, 'the child is missing from the parent\'s panel');
  assert.equal(son!.tie, 'son');

  const mother = peopleOf(world, pell, 'cs').people.find((p) => p.id === bela.id);
  assert.ok(mother, 'the parent is missing from the child\'s panel');
  assert.equal(mother!.tie, 'matka');
});

test('who pays you and whom you pay both stand in the panel', () => {
  const { db, world } = freshWorld();
  run(
    db,
    `INSERT INTO employment (id, employer_id, employee_id, place_id, wage, since, until, unpaid_days, skimmed)
     VALUES ('emp_t1', 'ch_bela', 'ch_hale', 'pl_granary', 2, 0, NULL, 0, 0)`,
  );
  const bela = must(world, 'ch_bela');
  const hale = must(world, 'ch_hale');

  const staff = peopleOf(world, bela, 'en').people.find((p) => p.id === hale.id);
  assert.ok(staff, 'the employee is missing from the employer\'s panel');
  assert.equal(staff!.tie, 'employee');

  const boss = peopleOf(world, hale, 'cs').people.find((p) => p.id === bela.id);
  assert.ok(boss, 'the employer is missing from the employee\'s panel');
  assert.equal(boss!.tie, 'zaměstnavatel');
});

// The levy writes place_id = 'away' and busy_with = 'army' (src/world/warfare.ts).
test("a conscript reads 'at war', never the name of a place", () => {
  const { db, world } = freshWorld();
  run(db, "UPDATE characters SET place_id = 'away', busy_with = 'army' WHERE id = 'ch_mara'");
  const dren = must(world, 'ch_dren');

  const en = peopleOf(world, dren, 'en').people.find((p) => p.id === 'ch_mara');
  assert.ok(en, 'the conscripted spouse vanished from the panel');
  assert.equal(en!.whereabouts, 'at war');

  const cs = peopleOf(world, dren, 'cs').people.find((p) => p.id === 'ch_mara');
  assert.equal(cs!.whereabouts, 've válce');

  // 'away' is not a place row; the panel must never have invented one.
  assert.equal(world.place('away'), null);
});

test('a villager standing somewhere public shows the place NAME, and only the name', () => {
  const { world } = freshWorld();
  const dren = must(world, 'ch_dren');
  const mara = must(world, 'ch_mara');
  const there = world.place(mara.placeId);
  assert.ok(there, 'the spouse is standing nowhere');

  const row = peopleOf(world, dren, 'en').people.find((p) => p.id === mara.id);
  assert.equal(row!.whereabouts, there!.name);
});

// THE WALL. The whole payload, serialized, must not carry one internal number
// of another person - not as a key, not as a fragment, not by accident.
test('the payload carries no coin, food_days, needs or motivation from inside anybody', () => {
  const { db, world } = freshWorld();
  // Give the panel every kind of row at once: marriage, blood, work, the levy.
  run(
    db,
    `INSERT INTO employment (id, employer_id, employee_id, place_id, wage, since, until, unpaid_days, skimmed)
     VALUES ('emp_t2', 'ch_dren', 'ch_pell', 'pl_farm_s', 2, 0, NULL, 0, 0)`,
  );
  run(db, "UPDATE characters SET place_id = 'away', busy_with = 'army' WHERE id = 'ch_mara'");

  for (const id of ['ch_dren', 'ch_bela', 'ch_pell']) {
    const me = must(world, id);
    for (const locale of ['en', 'cs'] as const) {
      const s = JSON.stringify(peopleOf(world, me, locale));
      for (const leak of ['coin', 'food_days', 'needs', 'motivation']) {
        assert.ok(!s.includes(leak), `${leak} leaked through /api/people for ${id} (${locale})`);
      }
    }
  }
});

// Every row is exactly the promised shape - a spread of a character row into
// the panel would hand out whatever column anybody adds next.
test('a row is only { id, name, portrait, tie, whereabouts, alive }', () => {
  const { world } = freshWorld();
  const dren = must(world, 'ch_dren');
  const payload = peopleOf(world, dren, 'en');
  assert.ok(payload.people.length > 0, 'the panel is empty in a seeded village');
  for (const p of payload.people) {
    assert.deepEqual(
      Object.keys(p).sort(),
      ['alive', 'id', 'name', 'portrait', 'tie', 'whereabouts'],
    );
    assert.equal(typeof p.name, 'string');
    assert.equal(typeof p.tie, 'string');
    assert.ok(!/^(people|bond|imp)\./.test(p.tie), `a raw key reached the panel: ${p.tie}`);
  }
});
