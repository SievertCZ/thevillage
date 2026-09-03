// THE CHAIN.
//
// Jan's rule, and the only one this file is for:
//
//   "ZAKLADNI PRAVIDLO: vsechno ovlivnuje neco a to neco ovlivnuje zase neco.
//    Malo vody -> neni chleba -> je hladomor -> jsou kradeze. Mlynar nema vodu
//    -> dava vice penez za noseni vody. Mlynar ma hodne vody -> noseni je
//    levne. Ale clovek co ma hlad jde nosit vodu, aby mel penize na chleba.
//    Vzdy akce a reakce."
//
// Every test below asserts a LINK, not a level. It is not that bread is baked
// forty times; it is that bread is baked at all, that it is baked by somebody
// whose living depends on it, that the wage a man is offered for carrying water
// moves when the need for water moves, and that when the chain runs, theft
// falls out of the model rather than being suppressed by a penalty.
//
// Where a test asserts a number it is a floor or a direction, never a target,
// because a target is exactly the kind of thing that gets tuned to and stops
// meaning anything.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { all, one, openDb, run } from '../src/core/db.ts';
import type { DB } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute, recipeOf } from '../src/world/engine.ts';
import { runDays, tick } from '../src/world/tick.ts';
import { candidates } from '../src/agent/native.ts';
import { createEmployment } from '../src/world/employment.ts';
import { ensureGranaryTables } from '../src/world/granary.ts';
import { applyFeeling } from '../src/world/relationships.ts';

const SEEDS = [20260827, 7, 991];

function fresh(seed: number): World {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return new World(db);
}

/**
 * Forty-four days is two game-years, and it takes the better part of a minute.
 * Every assertion below that is about the SHAPE of a run reads the same three
 * worlds rather than building its own - fifteen runs took a quarter of an hour
 * and told us nothing that three do not.
 */
const runs = new Map<number, World>();
function lived(seed: number, days = 44): World {
  const key = seed * 1000 + days;
  let w = runs.get(key);
  if (!w) {
    w = fresh(seed);
    runDays(w, days);
    runs.set(key, w);
  }
  return w;
}

const count = (db: DB, type: string): number =>
  one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM events WHERE type = ?', type)?.c ?? 0;

const worked = (db: DB, kind: string): number =>
  one<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM events e JOIN places p ON p.id = e.place_id
      WHERE e.type = 'Worked' AND p.kind = ?`,
    kind,
  )?.c ?? 0;

const coinIn = (db: DB, type: string, field: string): number =>
  all<{ text_params: string; payload: string }>(
    db,
    'SELECT text_params, payload FROM events WHERE type = ?',
    type,
  ).reduce((s, r) => {
    for (const src of [r.payload, r.text_params]) {
      try {
        const v = JSON.parse(src || '{}')[field];
        if (typeof v === 'number') return s + v;
      } catch {
        /* an unreadable payload contributes nothing */
      }
    }
    return s;
  }, 0);

// ---------------------------------------------------------------------------
// 1. The loaf exists
// ---------------------------------------------------------------------------

test('bread is baked, and it is baked more than once, on every seed', () => {
  for (const seed of SEEDS) {
    const w = lived(seed);
    const shifts = worked(w.db, 'bakery');
    // Before this work the answer was three in forty-four days on the best
    // seed and none at all on the others - not "rarely", but "the three inputs
    // of a loaf have never once been in the same room".
    assert.ok(
      shifts >= 6,
      `seed ${seed}: the oven was lit ${shifts} times in 44 days; the bread chain is not running`,
    );
  }
});

test('the loaf can be bought, and somebody buys one', () => {
  let bought = 0;
  for (const seed of SEEDS) {
    const w = lived(seed);
    bought += all<{ payload: string }>(
      w.db,
      "SELECT payload FROM events WHERE type = 'Bought'",
    ).filter((r) => {
      try {
        return JSON.parse(r.payload || '{}').good === 'bread';
      } catch {
        return false;
      }
    }).length;
  }
  assert.ok(bought > 0, 'not one loaf changed hands for coin across three seeds');
});

// ---------------------------------------------------------------------------
// 2. Action and reaction: the wage answers the need
// ---------------------------------------------------------------------------

test("a miller with no water offers more for a shift than one whose yard is full", () => {
  // The same two people, the same building, the same day. The only thing that
  // differs is what is standing in the yard.
  const offerWith = (water: number, grain: number): number => {
    const w = fresh(20260827);
    const mill = w.places().find((p) => p.kind === 'mill')!;
    const master = w.character(mill.ownerId!)!;
    const hand = w.livingCharacters().find((c) => c.id !== master.id && c.mind === 'native')!;
    // Put both of them in the mill, and set the yard.
    w.moveCharacter(master.id, mill.id);
    w.moveCharacter(hand.id, mill.id);
    run(w.db, "UPDATE inventory SET qty = 0 WHERE owner_id = ?", master.id);
    for (const [g, q] of Object.entries({ water, grain })) {
      if (q > 0) w.addStock(master.id, g as never, q);
    }
    const fresher = w.character(master.id)!;
    const hire = candidates(w, fresher)
      .filter((c) => c.type === 'hire' && c.params.to === hand.id)
      .sort((a, b) => b.score - a.score)[0];
    return hire ? Number(hire.params.wage) : 0;
  };

  const bare = offerWith(0, 0);
  const full = offerWith(30, 30);
  assert.ok(bare > 0, 'a master with an idle wheel offered nobody anything at all');
  assert.ok(full > 0, 'a master with a full yard would not take anybody on at any price');
  assert.ok(
    bare > full,
    `the wage did not answer the need: empty yard offered ${bare}, full yard offered ${full}`,
  );
});

test('and the SAME asymmetry holds when the shift is asked for rather than offered', () => {
  // `seek_work` used to pay a flat three whatever the state of the works. A
  // constant is exactly what this world may not have where a consequence will
  // do, and it is the number a man reads when he decides whether to get up.
  const wageOffered = (short: boolean): number => {
    const w = fresh(20260827);
    const mill = w.places().find((p) => p.kind === 'mill')!;
    const master = w.character(mill.ownerId!)!;
    const hand = w.livingCharacters().find((c) => c.id !== master.id && c.mind === 'native')!;
    w.moveCharacter(master.id, mill.id);
    w.moveCharacter(hand.id, mill.id);
    run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', master.id);
    if (!short) w.addStock(master.id, 'grain', 40);
    // He can afford either answer and he has met the man before, so neither the
    // purse nor acquaintance is what differs - only the state of the wheel.
    run(w.db, 'UPDATE characters SET coin = 60, busy_until_tick = 0 WHERE id = ?', master.id);
    run(w.db, 'UPDATE characters SET busy_until_tick = 0 WHERE id = ?', hand.id);
    applyFeeling(
      w.db,
      master.id,
      hand.id,
      { familiarity: 0.4, trust: 0.3, affection: 0.2 },
      null,
      w.tick,
    );
    const res = execute(
      w,
      w.makeIntent(hand.id, 'seek_work', { from: master.id }, {
        goalId: null, beliefIds: [], memoryIds: [], score: 1,
        alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
      }),
    );
    if (!res.ok) return 0;
    const hired = one<{ wage: number }>(
      w.db, 'SELECT wage FROM employment WHERE employee_id = ? AND until IS NULL', hand.id,
    );
    return hired ? hired.wage : 0;
  };
  const shortHanded = wageOffered(true);
  const stocked = wageOffered(false);
  assert.ok(shortHanded > 0 && stocked > 0, 'nobody was taken on in either case');
  assert.ok(
    shortHanded > stocked,
    `asking for work paid a constant: short ${shortHanded}, stocked ${stocked}`,
  );
});

// ---------------------------------------------------------------------------
// 3. Jan's loop, end to end: a hungry man carries water and eats for it
// ---------------------------------------------------------------------------

test('an employee fetches what his master is short of, and it lands in the master store', () => {
  const w = fresh(20260827);
  const bakery = w.places().find((p) => p.kind === 'bakery')!;
  const well = w.places().find((p) => p.kind === 'well')!;
  const baker = w.character(bakery.ownerId!)!;
  const hand = w.livingCharacters().find((c) => c.id !== baker.id && c.mind === 'native')!;

  run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', baker.id);
  w.addStock(baker.id, 'flour', 8);
  w.addStock(baker.id, 'wood', 4);
  createEmployment(w.db, w.nextId('emp'), baker.id, hand.id, bakery.id, 3, w.tick);
  w.moveCharacter(hand.id, well.id);

  const before = w.stock(baker.id, 'water');
  const res = execute(
    w,
    w.makeIntent(hand.id, 'work', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(res.ok, `the errand shift was refused: ${res.ok ? '' : res.reason}`);
  assert.ok(
    w.stock(baker.id, 'water') > before,
    'a hired hand drew water at the well and kept it; the wage buys the output, wherever the work happens',
  );
});

test('a hungry man with no land scores carrying water above standing about', () => {
  const w = fresh(20260827);
  const bakery = w.places().find((p) => p.kind === 'bakery')!;
  const well = w.places().find((p) => p.kind === 'well')!;
  const baker = w.character(bakery.ownerId!)!;
  const hand = w.livingCharacters().find(
    (c) => c.id !== baker.id && c.mind === 'native' && !w.places().some((p) => p.ownerId === c.id),
  )!;
  createEmployment(w.db, w.nextId('emp'), baker.id, hand.id, bakery.id, 4, w.tick);
  run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', baker.id);
  w.addStock(baker.id, 'flour', 8);
  w.addStock(baker.id, 'wood', 4);
  // Hungry, but not yet counting the days: what stops an errand is running out
  // of food, not having an appetite.
  run(w.db, "UPDATE characters SET needs = json_set(needs, '$.hunger', 0.7), food_days = 2 WHERE id = ?", hand.id);
  w.moveCharacter(hand.id, well.id);

  const ranked = candidates(w, w.character(hand.id)!).sort((a, b) => b.score - a.score);
  const draw = ranked.find((c) => c.type === 'work');
  const chat = ranked.find((c) => c.type === 'speak');
  assert.ok(draw, 'standing at the well, drawing water was not even on the list');
  assert.ok(
    !chat || draw!.score > chat.score,
    `the errand lost to conversation at the well: work ${draw!.score}, speak ${chat?.score}`,
  );
  // And the way back is part of the errand, not a matter of general wanderlust.
  const home = ranked.find((c) => c.type === 'move' && c.params.to === bakery.id);
  assert.ok(home, 'there was no reason to carry the water anywhere');
});

// ---------------------------------------------------------------------------
// 4. Prices answer scarcity in both directions
// ---------------------------------------------------------------------------

test('an owner whose shelf will not move lowers his price; a bare shelf raises it', () => {
  const decide = (stock: number, sellRecently: boolean): 'up' | 'down' | 'none' => {
    const w = fresh(20260827);
    const mill = w.places().find((p) => p.kind === 'mill')!;
    const master = w.character(mill.ownerId!)!;
    w.moveCharacter(master.id, mill.id);
    run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', master.id);
    w.addStock(master.id, 'flour', stock);
    // No clock to move: the seed writes `last_change_tick = -99`, so the
    // one-move-a-day cooldown is not in the way on the first morning. Running
    // the world first only gave the miller six phases in which to wander off.
    if (sellRecently) {
      w.emit({
        type: 'Bought', placeId: mill.id, actorId: master.id, visibility: 'local',
        salience: 0.1, textKey: 'ev.bought', textParams: {}, payload: { good: 'flour', qty: 1 },
      });
    }
    const now = w.price(mill.id, 'flour') ?? 0;
    const moves = candidates(w, w.character(master.id)!)
      .filter((c) => c.type === 'set_price' && c.params.good === 'flour')
      .sort((a, b) => b.score - a.score);
    if (moves.length === 0) return 'none';
    return Number(moves[0].params.price) > now ? 'up' : 'down';
  };
  assert.equal(decide(0, false), 'up', 'a bare shelf did not make the owner reach for the price');
  assert.equal(
    decide(40, false),
    'down',
    'forty sacks nobody wants did not make the owner reach for the price - it only ever went up',
  );
});

test('the price a good actually reaches stays inside the constitution', () => {
  for (const seed of SEEDS) {
    const w = lived(seed);
    const rows = all<{ good: string; price: number; place: string }>(
      w.db,
      `SELECT pr.good, pr.price, pl.name AS place FROM prices pr JOIN places pl ON pl.id = pr.place_id
        WHERE pl.region = 'village'`,
    );
    for (const r of rows) {
      if (r.good !== 'bread') continue;
      // 0.7-2.0x normally, 4x only in a real village-wide scarcity, which the
      // drift is allowed to open and nothing else is.
      assert.ok(
        r.price <= 4.001 && r.price >= 0.69,
        `seed ${seed}: bread reached ${r.price} at ${r.place}; the constitution's band is 0.7-4`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 5. Theft falls out of the model
// ---------------------------------------------------------------------------

test('legal money moves far more than stolen goods, on every seed', () => {
  for (const seed of SEEDS) {
    const w = lived(seed);
    const wages = coinIn(w.db, 'WagesPaid', 'coin');
    const bought = coinIn(w.db, 'Bought', 'cost');
    const sold = coinIn(w.db, 'Sold', 'gain');
    const legal = wages + bought + sold;
    const thefts = count(w.db, 'Stolen');
    assert.ok(
      legal > thefts * 4,
      `seed ${seed}: ${Math.round(legal)} coin moved legally against ${thefts} thefts; ` +
        'money is still mostly moving by being taken',
    );
  }
});

test('theft is rare because people can eat, not because it was made expensive', () => {
  // 186 thefts in 44 days was the world saying nobody could eat. The assertion
  // that matters is the pair: few thefts AND most of the village alive. Either
  // alone is easy - a village of corpses steals nothing.
  //
  // READ EVERY SEED BEFORE JUDGING ANY OF THEM. Asserting seed by seed let the
  // first bad seed hide the other two, and worse: the SURVIVAL half of the
  // pair - the half that says WHY theft is rare - short-circuited away and had
  // never once run on seeds 7 or 991. Both numbers below are the ones this
  // test has always carried; nothing here is a looser bar than it was. What is
  // new is that a failure now shows all six figures at once, because 'theft is
  // rare because people can eat' is a claim about the RELATION between the two
  // columns and cannot be read off either one alone.
  const reading = SEEDS.map((seed) => {
    const w = lived(seed);
    const alive = one<{ c: number }>(w.db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')!.c;
    const total = one<{ c: number }>(w.db, 'SELECT COUNT(*) AS c FROM characters')!.c;
    return { seed, thefts: count(w.db, 'Stolen'), alive, total, living: alive / total };
  });
  const table = reading
    .map((r) => `seed ${r.seed}: ${r.thefts} thefts, ${r.alive} of ${r.total} alive (${r.living.toFixed(2)})`)
    .join('; ');

  assert.deepEqual(
    reading.filter((r) => r.thefts >= 60).map((r) => r.seed),
    [],
    `forty-four days should not be sixty thefts. ${table}`,
  );
  assert.deepEqual(
    reading.filter((r) => r.living <= 0.55).map((r) => r.seed),
    [],
    `a quiet village of corpses is not a working chain. ${table}`,
  );
});

// ---------------------------------------------------------------------------
// 6. A craftsman becomes an employer because he has to
// ---------------------------------------------------------------------------

test('somebody is taken on, and the record says which works needed the hands', () => {
  let hires = 0;
  const kinds = new Set<string>();
  for (const seed of SEEDS) {
    const w = lived(seed);
    for (const e of all<{ place_id: string }>(
      w.db, "SELECT place_id FROM events WHERE type = 'Hired' AND place_id IS NOT NULL",
    )) {
      hires += 1;
      const p = w.place(e.place_id);
      if (p) kinds.add(p.kind);
    }
  }
  assert.ok(hires >= 6, `only ${hires} arrangements were made across three seeds in 44 days each`);
  assert.ok(kinds.size > 0, 'nobody was hired anywhere');
});

// ---------------------------------------------------------------------------
// 7. Nothing comes from nowhere
// ---------------------------------------------------------------------------

test('a shift never makes something out of nothing where the ground can run out', () => {
  const w = fresh(20260827);
  const forest = w.places().find((p) => p.kind === 'forest')!;
  const hand = w.livingCharacters().find((c) => c.mind === 'native')!;
  w.moveCharacter(hand.id, forest.id);
  run(w.db, 'UPDATE places SET yield_pool = 0 WHERE id = ?', forest.id);
  const before = w.stock(hand.id, 'wood');
  for (const verb of ['work', 'gather']) {
    const res = execute(
      w,
      w.makeIntent(hand.id, verb, {}, {
        goalId: null, beliefIds: [], memoryIds: [], score: 1,
        alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
      }),
    );
    assert.equal(res.ok, false, `${verb} produced wood from ground that had none left`);
  }
  assert.equal(w.stock(hand.id, 'wood'), before);
});

test('the recipe the engine runs is the one the content tables hold', () => {
  const w = fresh(20260827);
  for (const kind of ['bakery', 'mill', 'farm', 'well', 'forest']) {
    const r = recipeOf(w, kind);
    assert.ok(r, `${kind} has no recipe at all`);
  }
  // The link the whole brief is about: the loaf costs flour, wood AND water,
  // and every one of the three has to be in the same store on the same morning.
  const bakery = recipeOf(w, 'bakery')!;
  assert.deepEqual(Object.keys(bakery.inputs).sort(), ['flour', 'water', 'wood']);
});

// ---------------------------------------------------------------------------
// 8. The herd is the standing demand for water
// ---------------------------------------------------------------------------

test('a beast is watered out of somebody real purse of water, and it can be killed for meat', () => {
  const w = fresh(20260827);
  const pasture = w.places().find((p) => p.kind === 'pasture')!;
  const beast = one<{ id: string; owner_id: string }>(
    w.db, 'SELECT id, owner_id FROM livestock WHERE place_id = ? AND died_tick IS NULL', pasture.id,
  )!;
  const owner = w.character(beast.owner_id)!;
  w.moveCharacter(owner.id, pasture.id);
  run(w.db, 'UPDATE characters SET busy_until_tick = 0 WHERE id = ?', owner.id);
  run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', owner.id);

  const dry = execute(
    w,
    w.makeIntent(owner.id, 'tend', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.equal(dry.ok, false, 'the herd was watered out of an empty bucket');

  w.addStock(owner.id, 'water', 10);
  const wet = execute(
    w,
    w.makeIntent(owner.id, 'tend', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(wet.ok, 'the herd could not be watered with water in hand');
  assert.ok(w.stock(owner.id, 'water') < 10, 'watering the herd consumed no water');

  // Grown, and then killed. The meat is real and it is the owner's. Tending
  // took him a phase, as a shift does, so the clock has to move before he can
  // do anything else.
  run(w.db, 'UPDATE livestock SET grown = 40, condition = 1 WHERE id = ?', beast.id);
  run(w.db, 'UPDATE characters SET busy_until_tick = 0 WHERE id = ?', owner.id);
  const kill = execute(
    w,
    w.makeIntent(owner.id, 'slaughter', { beast: beast.id }, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(kill.ok, `a grown beast could not be slaughtered by its owner: ${kill.ok ? '' : kill.reason}`);
  assert.ok(w.stock(owner.id, 'meat') > 0, 'the beast died and no meat came of it');
});

test("nobody may slaughter another man's beast", () => {
  const w = fresh(20260827);
  const pasture = w.places().find((p) => p.kind === 'pasture')!;
  const beast = one<{ id: string; owner_id: string }>(
    w.db, 'SELECT id, owner_id FROM livestock WHERE place_id = ? AND died_tick IS NULL', pasture.id,
  )!;
  const other = w.livingCharacters().find((c) => c.id !== beast.owner_id)!;
  w.moveCharacter(other.id, pasture.id);
  const res = execute(
    w,
    w.makeIntent(other.id, 'slaughter', { beast: beast.id }, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.equal(res.ok, false, 'killing somebody else beast is theft, and it went through as slaughter');
});

// ---------------------------------------------------------------------------
// 9. Where the grain is, somebody can be paid out of it
// ---------------------------------------------------------------------------

test('a master with a full barn and an empty purse pays the shift in kind', () => {
  const w = fresh(20260827);
  const farm = w.places().find((p) => p.kind === 'farm')!;
  const master = w.character(farm.ownerId!)!;
  const hand = w.livingCharacters().find((c) => c.id !== master.id && c.mind === 'native')!;
  createEmployment(w.db, w.nextId('emp'), master.id, hand.id, farm.id, 2, w.tick);
  w.moveCharacter(master.id, farm.id);
  w.moveCharacter(hand.id, farm.id);
  run(w.db, 'UPDATE characters SET coin = 0 WHERE id = ?', master.id);
  run(w.db, 'UPDATE places SET yield_pool = 200, yield_cap = 200 WHERE id = ?', farm.id);
  run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', hand.id);

  const res = execute(
    w,
    w.makeIntent(hand.id, 'work', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(res.ok, 'the shift itself was refused');
  assert.ok(
    w.stock(hand.id, 'grain') > 0,
    'the man worked the field all day, handed over everything he lifted, and went home with nothing; ' +
      'the grain and the hunger were in the same field and never met',
  );
});

test('and no coin is invented to do it', () => {
  const w = fresh(20260827);
  const purse = () =>
    one<{ s: number }>(w.db, 'SELECT IFNULL(SUM(coin), 0) AS s FROM characters')!.s;
  const farm = w.places().find((p) => p.kind === 'farm')!;
  const master = w.character(farm.ownerId!)!;
  const hand = w.livingCharacters().find((c) => c.id !== master.id && c.mind === 'native')!;
  createEmployment(w.db, w.nextId('emp'), master.id, hand.id, farm.id, 2, w.tick);
  w.moveCharacter(master.id, farm.id);
  w.moveCharacter(hand.id, farm.id);
  run(w.db, 'UPDATE characters SET coin = 0 WHERE id = ?', master.id);
  run(w.db, 'UPDATE places SET yield_pool = 200, yield_cap = 200 WHERE id = ?', farm.id);
  const before = purse();
  execute(
    w,
    w.makeIntent(hand.id, 'work', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.equal(Math.round(purse() * 100), Math.round(before * 100), 'a wage in kind minted coin');
});

// ---------------------------------------------------------------------------
// 10. The building the parish pays for is a building, not a workshop
// ---------------------------------------------------------------------------

test('a commissioned shift is workable at a place that manufactures nothing', () => {
  const w = fresh(20260827);
  const church = w.places().find((p) => p.kind === 'church')!;
  const hand = w.livingCharacters().find((c) => c.mind === 'native')!;
  w.moveCharacter(hand.id, church.id);
  run(
    w.db,
    `INSERT INTO commissions (id, place_id, fund, labour_need, labour_done, wage, materials, target_level, opened_tick, closed_tick)
     VALUES ('com_test', ?, 20, 6, 0, 2, '{}', 2, ?, NULL)`,
    church.id,
    w.tick,
  );
  const before = w.character(hand.id)!.coin;
  const res = execute(
    w,
    w.makeIntent(hand.id, 'work', {}, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(
    res.ok,
    'the recipe test stood above the commission block, so the one mechanism that puts tax money ' +
      'back into ordinary purses could not fire at the sort of building it exists to improve',
  );
  assert.ok(w.character(hand.id)!.coin > before, 'parish work paid nothing');
});

// ---------------------------------------------------------------------------
// 11. A granary is full of other people's grain
// ---------------------------------------------------------------------------

test('what is stored in a granary can be stolen from it', () => {
  const w = fresh(20260827);
  const granary = w.places().find((p) => p.kind === 'granary')!;
  const depositor = w.livingCharacters().find((c) => c.id !== granary.ownerId)!;
  const thief = w.livingCharacters().find(
    (c) => c.id !== granary.ownerId && c.id !== depositor.id,
  )!;
  ensureGranaryTables(w.db);
  // Somebody's winter, in the store, and the keeper holding none of his own.
  run(w.db, 'UPDATE inventory SET qty = 0 WHERE owner_id = ?', granary.ownerId);
  run(
    w.db,
    `INSERT INTO granary_stores (place_id, owner_id, good, qty, since)
     VALUES (?, ?, 'grain', 60, 0)
     ON CONFLICT(place_id, owner_id, good) DO UPDATE SET qty = 60`,
    granary.id,
    depositor.id,
  );
  w.moveCharacter(thief.id, granary.id);
  const before = w.stock(thief.id, 'grain');
  const res = execute(
    w,
    w.makeIntent(thief.id, 'steal', { good: 'grain', qty: 1 }, {
      goalId: null, beliefIds: [], memoryIds: [], score: 1,
      alternatives: [], decidedBy: 'utility', externalReasonRefs: null, causeEventIds: [],
    }),
  );
  assert.ok(
    res.ok,
    'a hungry man stood in front of sixty sacks and was told there was no grain here, ' +
      'because the theft read the keeper\'s own pockets instead of the store',
  );
  assert.ok(w.stock(thief.id, 'grain') > before, 'the theft succeeded and moved nothing');
});
