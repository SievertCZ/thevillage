// HOW MANY DAYS OF FOOD THE VILLAGE STARTS WITH, AND HOW FAST IT BURNS THEM.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { FOOD_DAYS } from '../src/world/wages.ts';
const db = openDb(':memory:');
seedVillage(db, 20260827, 'en', { phaseSeconds: 3600, epochMs: 0 });
const souls = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')!.c;
const reserve = one<{ s: number }>(db, 'SELECT SUM(food_days) AS s FROM characters WHERE alive = 1')!.s;
let inStock = 0;
for (const r of all<{ good: string; qty: number }>(db, 'SELECT good, SUM(qty) AS qty FROM inventory GROUP BY good')) {
  inStock += (FOOD_DAYS[r.good] ?? 0) * r.qty;
}
console.log(`souls ${souls}  reserve in bodies ${Math.round(reserve)} days  food in bags ${Math.round(inStock)} days`);
console.log(`burn ${souls}/day  =>  ${Math.round((reserve + inStock) / souls * 10) / 10} days before the village must be feeding itself`);
console.log(`sixty days needs ${souls * 60} food-days: ${Math.ceil(souls * 60 / 8)} bakery shifts, or ${Math.ceil(souls * 60 / 2)} cafe shifts`);
console.log(`bakery capacity: 2 slots x 4 phases x 60 days = 480 shifts; cafe the same`);
