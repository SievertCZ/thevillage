// WHO IS HOLDING THE FOOD WHEN PEOPLE START DYING.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';
import { seasonAt } from '../src/world/seasons.ts';

const DAYS = Number(process.argv[2] ?? 40);
const SEED = Number(process.argv[3] ?? 20260827);
const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
for (let d = 0; d < DAYS; d++) {
  for (let i = 0; i < 4; i++) tick(w);
  if (d % 4 !== 0) continue;
  const alive = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')?.c ?? 0;
  const rows = all<{ owner_id: string; s: number }>(
    db,
    `SELECT i.owner_id, SUM(i.qty) AS s FROM inventory i JOIN characters c ON c.id = i.owner_id
      WHERE i.good IN ('grain','bread','meat','flour') AND c.alive = 1 GROUP BY i.owner_id ORDER BY s DESC`,
  );
  const total = rows.reduce((a, r) => a + r.s, 0);
  const top = rows.slice(0, 3).reduce((a, r) => a + r.s, 0);
  const withNone = alive - rows.filter((r) => r.s >= 1).length;
  const coinRows = all<{ coin: number }>(db, 'SELECT coin FROM characters WHERE alive = 1 ORDER BY coin DESC');
  const brokeish = coinRows.filter((r) => r.coin < 2).length;
  const shelves = all<{ name: string; good: string; qty: number }>(
    db,
    `SELECT pl.name, pr.good, IFNULL((SELECT qty FROM inventory WHERE owner_id = pl.owner_id AND good = pr.good), 0) AS qty
       FROM prices pr JOIN places pl ON pl.id = pr.place_id
      WHERE pl.owner_id IS NOT NULL AND pr.good IN ('grain','bread','meat')`,
  );
  console.log(
    `day ${String(d).padStart(3)} ${seasonAt(w.tick).padEnd(7)} alive ${String(alive).padStart(2)}  ` +
    `food ${Math.round(total)} (top3 ${Math.round(top)})  with-none ${withNone}  purse<2 ${brokeish}  ` +
    'shelves ' + shelves.map((r) => `${r.name.split(' ').pop()}/${r.good}:${Math.round(r.qty)}`).join(' '),
  );
}
