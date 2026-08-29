// THE CHAIN IN ONE LINE PER SEED. Small enough to run after every change.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';

const DAYS = Number(process.argv[2] ?? 60);
const seeds = process.argv.slice(3).map(Number);
const SEEDS = seeds.length > 0 ? seeds : [20260827, 7, 991, 4242, 13];
let aliveT = 0, totalT = 0, bakeT = 0, millT = 0, boughtBreadT = 0;
for (const seed of SEEDS) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  try { runDays(new World(db), DAYS); } catch (e) { console.log(`seed ${seed} CRASHED: ${(e as Error).message}`); continue; }
  const c = (q: string, ...a: unknown[]) => one<{ c: number }>(db, q, ...a)?.c ?? 0;
  const alive = c('SELECT COUNT(*) AS c FROM characters WHERE alive = 1');
  const total = c('SELECT COUNT(*) AS c FROM characters');
  const shifts = (k: string) => c(
    `SELECT COUNT(*) AS c FROM events e JOIN places p ON p.id = e.place_id WHERE e.type = 'Worked' AND p.kind = ?`, k);
  const bake = shifts('bakery'), mill = shifts('mill');
  const breadBought = all<{ payload: string }>(db, "SELECT payload FROM events WHERE type = 'Bought'")
    .filter((r) => { try { return JSON.parse(r.payload || '{}').good === 'bread'; } catch { return false; } }).length;
  const held = (g: string) => Math.round((one<{ s: number | null }>(
    db, 'SELECT SUM(qty) AS s FROM inventory WHERE good = ?', g)?.s ?? 0) * 10) / 10;
  const bakeDays = new Set(all<{ tick: number }>(db,
    `SELECT e.tick AS tick FROM events e JOIN places p ON p.id = e.place_id WHERE e.type='Worked' AND p.kind='bakery'`)
    .map((r) => Math.floor(r.tick / 4))).size;
  aliveT += alive; totalT += total; bakeT += bake; millT += mill; boughtBreadT += breadBought;
  console.log(`seed ${String(seed).padStart(9)}  alive ${String(alive).padStart(2)}/${total}  ` +
    `bakery ${String(bake).padStart(3)} on ${String(bakeDays).padStart(2)} days  mill ${String(mill).padStart(3)}  ` +
    `breadBought ${String(breadBought).padStart(3)}  bread ${held('bread')} flour ${held('flour')} grain ${held('grain')}`);
}
console.log(`TOTAL alive ${aliveT}/${totalT}  bakery ${bakeT}  mill ${millT}  breadBought ${boughtBreadT}`);
