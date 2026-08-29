// WHO DIED, WHEN, AND WHO WAS HOLDING THE FOOD.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';
import { seasonAt, PHASES_PER_YEAR } from '../src/world/seasons.ts';

const DAYS = Number(process.argv[2] ?? 120);
const SEED = Number(process.argv[3] ?? 20260827);
const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
runDays(w, DAYS);

const dead = all<{ name: string; died_tick: number; death_cause: string }>(
  db, 'SELECT name, died_tick, death_cause FROM characters WHERE alive = 0 ORDER BY died_tick',
);
let inWinter = 0;
for (const d of dead) if (seasonAt(d.died_tick) === 'winter') inWinter += 1;
console.log(`seed ${SEED}: ${dead.length} dead, ${inWinter} of them in a winter (year is ${PHASES_PER_YEAR} phases)`);

const holders = all<{ name: string; alive: number; s: number }>(
  db,
  `SELECT c.name, c.alive, SUM(i.qty) AS s FROM inventory i JOIN characters c ON c.id = i.owner_id
    WHERE i.good IN ('grain','bread','meat','flour') GROUP BY i.owner_id HAVING s > 1 ORDER BY s DESC LIMIT 6`,
);
const total = holders.reduce((a, r) => a + r.s, 0);
console.log('food held: ' + holders.map((r) => `${r.name}${r.alive ? '' : '(dead)'} ${Math.round(r.s)}`).join('  ') + `  = ${Math.round(total)}`);
const owners = all<{ name: string }>(
  db, 'SELECT DISTINCT c.name FROM places p JOIN characters c ON c.id = p.owner_id WHERE c.alive = 1',
);
console.log('surviving owners of anything: ' + owners.map((o) => o.name).join(', '));
