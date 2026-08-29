// THE CHAIN, SECOND PASS: WHY THE WHEEL AND THE OVEN STOOD STILL.
//
// `chain.test.ts` asserts that the links exist. This file asserts that nothing
// SILENTLY DISCONNECTS them again, and every test below is a fossil of a bug
// that was measured in a running world before it was fixed.
//
// The measurement that started it, sixty days on seed 20260827:
//
//   alive 3 of 34, dead of hunger 30, bread 3, grain 243
//   shifts: farm 377  forest 113  well 81  mill 19  cafe 15  BAKERY 4
//
// Four bakery shifts in two game-years, beside two hundred and forty sacks of
// wheat nobody could eat. What follows is what was actually wrong.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World, execute, recipeOf } from '../src/world/engine.ts';
import { runDays, tick } from '../src/world/tick.ts';
import { candidates } from '../src/agent/native.ts';
import { canEat } from '../src/world/survival.ts';
import { createEmployment, employmentOf } from '../src/world/employment.ts';
import { FOOD_DAYS } from '../src/world/wages.ts';
import type { ActionIntent, Good } from '../src/core/types.ts';

const SEEDS = [20260827, 7, 991];

function fresh(seed: number): World {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return new World(db);
}

/** Every act every living mind considered this phase, across the village. */
function everyCandidate(w: World): { who: string; c: ReturnType<typeof candidates>[number] }[] {
  const out: { who: string; c: ReturnType<typeof candidates>[number] }[] = [];
  for (const row of all<{ id: string }>(w.db, 'SELECT id FROM characters WHERE alive = 1')) {
    const self = w.character(row.id);
    if (!self) continue;
    for (const c of candidates(w, self)) out.push({ who: row.id, c });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. The mind and the world must agree about what food is.
// ---------------------------------------------------------------------------
//
// `wages.ts` took grain off the food list and the engine stopped serving it.
// `native.ts` went on believing in it - `FOODS = ['bread','meat','grain']` -
// and the arithmetic that followed killed the village. On the eighth day the
// miller stood in his own mill with three sacks, a hundred and twenty-nine coin
// and a working wheel, proposed `eat grain` at the top of his list, was
// refused, and proposed it again the next phase and the next. A refusal costs
// nothing a mind can feel, so the score never moved. He starved there over
// sixteen phases without trying anything else, and so did every other master in
// the village - which is why the mill and the oven went cold for good.
//
// The same mistake ran through theft: 202 refusals in forty days, every one of
// them "No grain here", from starving people trying to steal chaff.

test('nobody ever proposes to eat, or to steal for food, a thing the world calls inedible', () => {
  const w = fresh(20260827);
  let eats = 0;
  for (let i = 0; i < 40; i += 1) {
    for (const { c } of everyCandidate(w)) {
      if (c.type === 'eat' && c.params.good !== undefined) {
        eats += 1;
        assert.ok(
          canEat(String(c.params.good)),
          `a mind proposed to eat ${c.params.good}, which the world refuses`,
        );
      }
      if (c.type === 'steal' && c.driver === 'need:hunger') {
        assert.ok(
          canEat(String(c.params.good)),
          `a starving mind proposed to steal ${c.params.good}, which it could not have eaten`,
        );
      }
    }
    tick(w);
  }
  assert.ok(eats > 20, 'the test is only worth anything if meals were actually weighed');
});

test('what a mind counts as food is read from the one table, never listed twice', () => {
  // If somebody adds a food to `wages.ts` and not to the mind, or the other way
  // about, this is where it shows - without needing a sixty-day run to notice.
  const w = fresh(7);
  const mara = w.character('ch_mara')!;
  w.addStock(mara.id, 'ale', 3);
  w.addStock(mara.id, 'grain', 9);
  w.saveNeeds(mara.id, { ...mara.needs, hunger: 0.9 });
  const goods = new Set(
    candidates(w, w.character('ch_mara')!)
      .filter((c) => c.type === 'eat')
      .map((c) => String(c.params.good)),
  );
  assert.ok(goods.size > 0, 'a hungry woman holding ale should be thinking about a meal');
  for (const g of goods) assert.ok((FOOD_DAYS[g] ?? 0) > 0, `${g} is not on the food table`);
});

// ---------------------------------------------------------------------------
// 2. Only a field has a harvest.
// ---------------------------------------------------------------------------
//
// "Bring the harvest in" was scored wherever `yieldCap > 0`, which is true of
// the well (cap 30), the woods (14), the quarry and the seam. So through the
// growing season a shift at the WELL carried up to two whole points of harvest
// urgency, rising with the season, on top of everything else. Measured: the
// baker walked to the well for one bucket on the first morning and stood there
// for eleven days drawing a hundred and thirty-nine, because leaving was never
// once worth more than staying, while her oven wanted exactly one.

test('a well is not a harvest, however full it is or however late the season', () => {
  const w = fresh(20260827);
  for (let i = 0; i < 30; i += 1) tick(w); // well into the growing season
  const self = w.character('ch_mara');
  if (!self || !self.alive) return; // a dead baker proves nothing either way
  w.moveCharacter(self.id, 'pl_well');
  w.addStock(self.id, 'water', 60);
  const at = w.character('ch_mara')!;
  const here = w.place(at.placeId);
  assert.ok(here && here.kind === 'well');
  const ranked = candidates(w, at).sort((a, b) => b.score - a.score);
  const top = ranked[0];
  assert.ok(
    !(top.type === 'work' && top.driver !== 'obligation' && !top.driver.startsWith('errand')),
    `a woman at a well with sixty buckets chose to draw a sixty-first (${top.driver}, ${top.score})`,
  );
});

// ---------------------------------------------------------------------------
// 3. A master keeps his own works.
// ---------------------------------------------------------------------------
//
// Two separate ways of losing the only mill in the village, both measured:
//
//  - `willAcceptOffer` weighs the wage, the goodwill and the need, and none of
//    them know that the person being offered two coin a day owns the bakery.
//    The miller took the baker on as a mill hand on the eighth day and the oven
//    never lit again.
//  - The errand machinery read `mine ? [my master's place] : [everything of
//    mine]`, so the day a craftsman took a wage anywhere, his own works fell out
//    of his mind entirely.

test('a man with a trade of his own is not for hire', () => {
  const w = fresh(20260827);
  const orin = w.character('ch_orin')!;
  w.moveCharacter(orin.id, 'pl_mill');
  w.moveCharacter('ch_mara', 'pl_mill');
  w.addCoin(orin.id, 200);
  const intent: ActionIntent = {
    id: 'i_test_hire',
    tick: w.tick,
    actorId: orin.id,
    type: 'hire',
    params: { to: 'ch_mara', wage: 9 },
    justification: { score: 1, driver: 'test', alternatives: [], causeEventIds: [], memoryIds: [] },
  } as unknown as ActionIntent;
  const r = execute(w, intent);
  assert.equal(r.ok, false, 'the miller must not be able to take the baker on as a mill hand');
  assert.equal(r.code, 'has_a_trade');
});

test('taking a wage does not make a man forget the wheel he owns', () => {
  const w = fresh(991);
  const orin = w.character('ch_orin')!;
  // Grain in his hands, so the mill can actually run, and a day's work for
  // somebody else in the north field.
  w.addStock(orin.id, 'grain', 12);
  w.moveCharacter(orin.id, 'pl_farm_n');
  createEmployment(w.db, 'emp_test', 'ch_hale', orin.id, 'pl_farm_n', 2, w.tick);
  assert.ok(employmentOf(w.db, orin.id), 'the arrangement should stand');
  const back = candidates(w, w.character('ch_orin')!).filter(
    (c) => c.type === 'move' && c.params.to === 'pl_mill',
  );
  assert.ok(back.length > 0, "a miller on somebody else's payroll still has a mill to get back to");
});

// ---------------------------------------------------------------------------
// 4. A works short of something it must BUY is not a works with no errand.
// ---------------------------------------------------------------------------
//
// The way home fired only when nothing was missing, and an input with no
// workable source produced no candidate at all - so the two switched each other
// off. Measured: the bakery's flour decayed from 2.00 to 1.96, four hundredths
// under the recipe, and with that the baker had no reason to go home and no
// reason to go anywhere else. She stood at the well from the fifth phase to the
// forty-fourth. Flour is made at one wheel, the wheel is the miller's, and she
// may not put in a shift there: buying stock IS an errand, and it is the errand
// of a trade that depends on another trade.

test('a baker four hundredths short of flour has somewhere to be', () => {
  const w = fresh(20260827);
  const mara = w.character('ch_mara')!;
  w.moveCharacter(mara.id, 'pl_well');
  w.addStock(mara.id, 'water', 8);
  w.addStock(mara.id, 'wood', 4);
  // Four hundredths under the recipe, which is what a day of decay does.
  // (The recipe takes one flour now, so short-of-one is 0.96.)
  w.addStock(mara.id, 'flour', 0.96 - w.stock(mara.id, 'flour'));
  assert.ok(Math.abs(w.stock(mara.id, 'flour') - 0.96) < 0.01);
  w.addCoin(mara.id, 30);
  // The miller has flour on his counter and is standing behind it.
  w.moveCharacter('ch_orin', 'pl_mill');
  w.addStock('ch_orin', 'flour', 10);
  const ranked = candidates(w, w.character('ch_mara')!).sort((a, b) => b.score - a.score);
  const goingForFlour = ranked.findIndex((c) => c.driver === 'errand:buy:flour');
  assert.ok(goingForFlour >= 0, 'the errand should name the thing she is short of');
  const drawingMore = ranked.findIndex((c) => c.type === 'work');
  assert.ok(
    drawingMore < 0 || goingForFlour < drawingMore,
    'going to fetch what the oven wants must beat drawing a ninth bucket',
  );
});

// ---------------------------------------------------------------------------
// 5. Hunger reaches a field through the price of grain, not through eating it.
// ---------------------------------------------------------------------------
//
// `produceFood` read `outputs.bread || outputs.grain`, and grain stopped being
// food - so 227 of 390 shifts in a forty-day run were people gleaning wheat
// under the belief that it was their dinner, in a village where every one of
// them starved holding it. Taking grain off the food list must not take the
// fields off the food CHAIN: a sack is not a meal, it is one step from being
// two, and the step only counts where somebody will pay for it.

test("a field is worth working whether the crop is porridge or the oven's", () => {
  // PORRIDGE IS A MEAL again (wages.ts records the reversal and the graveyard
  // that forced it). What this test protects survives the reversal: a hungry
  // man standing in standing corn reaches for the sickle, not for a bench -
  // whether the sack he lifts is his own dinner or the miller's morning.
  assert.equal(FOOD_DAYS.grain ?? 0, 1, 'a sack of grain keeps a person one day');
  const w = fresh(20260827);
  const hand = all<{ id: string }>(
    w.db,
    "SELECT id FROM characters WHERE alive = 1 AND office = 'none' LIMIT 1",
  )[0];
  const self = w.character(hand.id)!;
  w.moveCharacter(self.id, 'pl_farm_n');
  w.saveNeeds(self.id, { ...self.needs, hunger: 0.85 });
  const shift = candidates(w, w.character(hand.id)!).find((c) => c.type === 'work');
  assert.ok(shift, 'a hungry man standing in standing corn should be able to think about lifting it');
  const idle = candidates(w, w.character(hand.id)!)
    .filter((c) => c.type === 'wait' || c.type === 'rest')
    .reduce((m, c) => Math.max(m, c.score), 0);
  assert.ok(
    shift!.score > idle,
    `lifting the corn scored ${shift!.score} against ${idle} for standing about`,
  );
});

// ---------------------------------------------------------------------------
// 6. And the whole of it, run.
// ---------------------------------------------------------------------------
//
// Floors, not targets. Before this file existed the same measurement over sixty
// days gave four bakery shifts and nineteen at the mill on seed 20260827, and
// all four loaves came out on a single day.

test('the wheel turns and the oven lights, repeatedly, on every seed', () => {
  for (const seed of SEEDS) {
    const w = fresh(seed);
    runDays(w, 30);
    const shifts = (kind: string) =>
      one<{ c: number }>(
        w.db,
        `SELECT COUNT(*) AS c FROM events e JOIN places p ON p.id = e.place_id
          WHERE e.type = 'Worked' AND p.kind = ?`,
        kind,
      )?.c ?? 0;
    const bakeDays = new Set(
      all<{ tick: number }>(
        w.db,
        `SELECT e.tick AS tick FROM events e JOIN places p ON p.id = e.place_id
          WHERE e.type = 'Worked' AND p.kind = 'bakery'`,
      ).map((r) => Math.floor(r.tick / 4)),
    ).size;
    const breadBought = all<{ payload: string }>(
      w.db,
      "SELECT payload FROM events WHERE type = 'Bought'",
    ).filter((r) => {
      try {
        return JSON.parse(r.payload || '{}').good === 'bread';
      } catch {
        return false;
      }
    }).length;

    assert.ok(shifts('mill') >= 12, `seed ${seed}: the wheel turned ${shifts('mill')} times in thirty days`);
    assert.ok(shifts('bakery') >= 4, `seed ${seed}: the oven lit ${shifts('bakery')} times in thirty days`);
    assert.ok(bakeDays >= 3, `seed ${seed}: all the baking happened on ${bakeDays} day(s)`);
    assert.ok(breadBought >= 6, `seed ${seed}: bread was bought ${breadBought} times`);
  }
});

// ---------------------------------------------------------------------------
// 7. The recipes the chain is made of, so a silent edit cannot quietly break it.
// ---------------------------------------------------------------------------

test('grain becomes flour becomes bread, and the content tables say so', () => {
  const w = fresh(7);
  const mill = recipeOf(w, 'mill')!;
  const bakery = recipeOf(w, 'bakery')!;
  assert.equal(mill.inputs.grain, 3);
  assert.equal(mill.outputs.flour, 2);
  // One flour to a baking and TEN loaves out of it - the measured numbers
  // (see RECIPES in engine.ts): under ten, bread sells for less than its
  // inputs and wages cost and no rational baker lights the oven; the old pin
  // of four made bread eat 88% of every shift the village worked.
  assert.equal(bakery.inputs.flour, 1);
  assert.equal(bakery.inputs.water, 1);
  assert.equal(bakery.inputs.wood, 1);
  assert.equal(bakery.outputs.bread, 10);
  // And every input of the loaf leads somewhere a person can actually reach.
  for (const g of Object.keys(bakery.inputs) as Good[]) {
    const madeSomewhere = ['farm', 'mill', 'forest', 'well'].some((k) => {
      const r = recipeOf(w, k);
      return Boolean(r && (r.outputs[g] ?? 0) > 0);
    });
    assert.ok(madeSomewhere, `nothing in the village makes ${g}`);
  }
});
