// CAN THIS VILLAGE FEED ITSELF, AND AT WHAT PRICE IN LABOUR.
//
// Three times today a food number was set by eye and three times it was wrong.
// Once it made survival arithmetically impossible - 17.6 sacks a day against 34
// mouths - and a week of symptoms were blamed on everything except the
// multiplication. So the sum lives in a file now, it runs in a second, and it
// prints its own conclusion.
//
// Jan's target: THE VILLAGE SHOULD BE ABLE TO PRODUCE ABOUT 90% OF WHAT IT
// EATS, and the last tenth should be the reason anybody improves anything.
// Comfortably self-sufficient is a world with nothing at stake; unable to feed
// itself is a countdown. Ninety per cent is a village with a problem it can
// actually solve.
//
// Run: node --no-warnings scripts/can-it-feed-itself.ts

import { openDb, one, all } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { RECIPES } from '../src/world/engine.ts';
import { FOOD_DAYS } from '../src/world/wages.ts';
import { YIELD_PER_HECTARE } from '../src/world/seasons.ts';
import { DAYS_PER_YEAR } from '../src/core/types.ts';

const db = openDb(':memory:');
seedVillage(db, 20260827, 'en', { phaseSeconds: 3600, epochMs: 0 });

const souls = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1')?.n ?? 0;
const hectares = all<{ h: number }>(db, "SELECT hectares AS h FROM places WHERE kind = 'farm'")
  .reduce((a, r) => a + r.h, 0);

/** Measured from a real run, not assumed: 824 shifts, 34 people, two game-years. */
const SHIFTS_PER_PERSON_PER_YEAR = 12;

const need = souls * DAYS_PER_YEAR;
const labour = souls * SHIFTS_PER_PERSON_PER_YEAR;

console.log('=== THE VILLAGE ===');
console.log(`  ${souls} souls, ${hectares} hectares`);
console.log(`  eats     ${need} day-meals a year`);
console.log(`  works    ${labour} shifts a year (${SHIFTS_PER_PERSON_PER_YEAR} each, measured)`);

// ---------------------------------------------------------------------------
// What one turn of the bread chain costs and what it gives
// ---------------------------------------------------------------------------
//
// Every link is a shift. A shift at a source gives what the recipe says; a
// shift at a workshop consumes and transforms. The question is how many shifts
// stand behind one loaf, all the way back to the ground.

const out = (kind: string, good: string) => (RECIPES[kind]?.outputs as Record<string, number>)?.[good] ?? 0;
const inp = (kind: string, good: string) => (RECIPES[kind]?.inputs as Record<string, number>)?.[good] ?? 0;

const breadPerBake = out('bakery', 'bread');
const flourPerBake = inp('bakery', 'flour');
const woodPerBake = inp('bakery', 'wood');
const waterPerBake = inp('bakery', 'water');
const flourPerMill = out('mill', 'flour');
const grainPerMill = inp('mill', 'grain');
const grainPerField = out('farm', 'grain');
const woodPerFell = out('forest', 'wood');
const waterPerDraw = out('well', 'water');

// One bake, and everything behind it.
const millShifts = flourPerBake / flourPerMill;
const grainNeeded = millShifts * grainPerMill;
const fieldShifts = grainNeeded / grainPerField;
const woodShifts = woodPerBake / woodPerFell;
const waterShifts = waterPerBake / waterPerDraw;
const shiftsPerBake = 1 + millShifts + fieldShifts + woodShifts + waterShifts;
const mealsPerBake = breadPerBake * (FOOD_DAYS.bread ?? 0);

console.log('\n=== ONE TURN OF THE BREAD CHAIN ===');
console.log(`  field   ${fieldShifts.toFixed(2)} shifts  -> ${grainNeeded.toFixed(1)} grain`);
console.log(`  mill    ${millShifts.toFixed(2)} shifts  -> ${flourPerBake} flour`);
console.log(`  woods   ${woodShifts.toFixed(2)} shifts  -> ${woodPerBake} wood`);
console.log(`  well    ${waterShifts.toFixed(2)} shifts  -> ${waterPerBake} water`);
console.log(`  bakery  1.00 shifts  -> ${breadPerBake} bread`);
console.log(`  ------------------------------------------`);
console.log(`  ${shiftsPerBake.toFixed(2)} shifts for ${mealsPerBake} day-meals`);
console.log(`  = ${(mealsPerBake / shiftsPerBake).toFixed(2)} day-meals a shift`);

// ---------------------------------------------------------------------------
// What that costs the village
// ---------------------------------------------------------------------------

const shiftsForFood = (need / mealsPerBake) * shiftsPerBake;
const shareOfLabour = shiftsForFood / labour;
const grainForFood = (need / mealsPerBake) * grainNeeded;
const grainAvailable = hectares * YIELD_PER_HECTARE;

console.log('\n=== WHAT FEEDING ITSELF COSTS ===');
console.log(`  shifts needed for food   ${shiftsForFood.toFixed(0)} of ${labour}`);
console.log(`  = ${(shareOfLabour * 100).toFixed(0)}% of everything anybody does`);
console.log(`  grain needed             ${grainForFood.toFixed(0)}`);
console.log(`  grain the land gives     ${grainAvailable}  (${(grainAvailable / grainForFood).toFixed(1)}x)`);

// ---------------------------------------------------------------------------
// The verdict
// ---------------------------------------------------------------------------
//
// Two separate things can stop a village eating and they need saying apart:
// there may not be enough GROUND, or there may not be enough HANDS to carry
// what the ground gives all the way to a loaf. Today it has always been hands.

const landCovers = grainAvailable / grainForFood;
const labourCovers = 1 / shareOfLabour;
const covers = Math.min(landCovers, labourCovers);

console.log('\n=== VERDICT ===');
console.log(`  land could cover     ${(landCovers * 100).toFixed(0)}%`);
console.log(`  labour could cover   ${(labourCovers * 100).toFixed(0)}%`);
console.log(`  so the village can cover ${(covers * 100).toFixed(0)}% of what it eats`);

const TARGET = 0.9;
if (covers < TARGET) {
  const binding = landCovers < labourCovers ? 'ground' : 'hands';
  console.log(`\n  SHORT. The binding constraint is ${binding}.`);
  if (binding === 'hands') {
    const want = mealsPerBake / (shiftsPerBake * (need / (labour * TARGET)));
    console.log(`  A shift must yield ${(need / (labour * TARGET)).toFixed(2)} day-meals and yields ${(mealsPerBake / shiftsPerBake).toFixed(2)}.`);
    console.log(`  The chain has to be ${(1 / want).toFixed(2)}x more productive, or there must be more hands.`);
    const bakeFor90 = Math.ceil((need / (labour * TARGET)) * shiftsPerBake / (FOOD_DAYS.bread ?? 1));
    console.log(`  One lever: a bake of ${bakeFor90} loaves instead of ${breadPerBake} reaches it.`);
  } else {
    console.log(`  ${Math.ceil(grainForFood / YIELD_PER_HECTARE)} hectares would reach it, against ${hectares}.`);
  }
} else if (covers > 1.15) {
  console.log(`\n  TOO COMFORTABLE. Nothing is at stake and nobody has a reason to improve anything.`);
} else {
  console.log(`\n  About right: it can feed itself with something to spare, and the last`);
  console.log(`  tenth is the reason anybody clears ground or improves a building.`);
}
