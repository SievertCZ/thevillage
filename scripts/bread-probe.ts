// WHERE THE BREAD GOES, AND WHO PAYS FOR IT.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';

const DAYS = Number(process.argv[2] ?? 40);
const SEED = Number(process.argv[3] ?? 20260827);
const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
runDays(w, DAYS);

const rows = all<{ type: string; payload: string; text_params: string; actor_id: string; target_id: string | null }>(
  db, "SELECT type, payload, text_params, actor_id, target_id FROM events WHERE type IN ('Bought','Sold')",
);
const tally: Record<string, number> = {};
for (const r of rows) {
  let g = '?';
  try { g = JSON.parse(r.payload || '{}').good ?? '?'; } catch { /* */ }
  tally[`${r.type} ${g}`] = (tally[`${r.type} ${g}`] ?? 0) + 1;
}
console.log('trades:', Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  '));

for (const who of ['ch_mara', 'ch_orin', 'ch_hale', 'ch_dren', 'ch_tovin']) {
  const c = one<{ name: string; coin: number; alive: number; office: string }>(
    db, 'SELECT name, coin, alive, office FROM characters WHERE id = ?', who,
  );
  const inv = all<{ good: string; qty: number }>(db, 'SELECT good, qty FROM inventory WHERE owner_id = ? AND qty > 0.05', who);
  const acts = all<{ type: string; c: number }>(
    db, 'SELECT type, COUNT(*) AS c FROM intents WHERE actor_id = ? AND accepted = 1 GROUP BY type ORDER BY c DESC LIMIT 6', who,
  );
  console.log(`${c?.name} (${c?.office}) alive=${c?.alive} coin=${Math.round(c?.coin ?? 0)} ` +
    `[${inv.map((r) => `${r.good}${Math.round(r.qty * 10) / 10}`).join(',')}] :: ` +
    acts.map((a) => `${a.type} ${a.c}`).join(' '));
}
// Who ever ate a loaf they did not make.
const eaten = all<{ payload: string }>(db, "SELECT payload FROM events WHERE type = 'Ate'");
const byGood: Record<string, number> = {};
for (const e of eaten) { try { const g = JSON.parse(e.payload || '{}').good ?? '?'; byGood[g] = (byGood[g] ?? 0) + 1; } catch { /* */ } }
console.log('meals:', Object.entries(byGood).map(([k, v]) => `${k} ${v}`).join('  '));
