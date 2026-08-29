// WHAT THE BAKER ACTUALLY DOES ALL DAY.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';

const DAYS = Number(process.argv[2] ?? 30);
const SEED = Number(process.argv[3] ?? 20260827);
const WHO = process.argv[4] ?? 'ch_mara';

const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
runDays(w, DAYS);

const c = one<{ name: string; coin: number; alive: number; place_id: string }>(
  db, 'SELECT name, coin, alive, place_id FROM characters WHERE id = ?', WHO,
);
console.log(`${WHO} ${c?.name} alive=${c?.alive} coin=${c?.coin} at=${c?.place_id}`);
console.log('holds:', all<{ good: string; qty: number }>(db, 'SELECT good, qty FROM inventory WHERE owner_id = ?', WHO).map((r) => `${r.good} ${r.qty}`).join(' '));
console.log('acts:', all<{ type: string; accepted: number; c: number }>(
  db, 'SELECT type, accepted, COUNT(*) AS c FROM intents WHERE actor_id = ? GROUP BY type, accepted ORDER BY c DESC', WHO,
).map((r) => `${r.type}${r.accepted ? '' : '(X)'} ${r.c}`).join('  '));
console.log('where:', all<{ place_id: string; c: number }>(
  db, "SELECT place_id, COUNT(*) AS c FROM events WHERE actor_id = ? AND place_id IS NOT NULL GROUP BY place_id ORDER BY c DESC", WHO,
).map((r) => `${r.place_id} ${r.c}`).join('  '));
console.log('refused:', all<{ reject_reason: string; c: number }>(
  db, 'SELECT reject_reason, COUNT(*) AS c FROM intents WHERE actor_id = ? AND accepted = 0 GROUP BY reject_reason ORDER BY c DESC LIMIT 6', WHO,
).map((r) => `"${r.reject_reason}" x${r.c}`).join(' | '));
// The alternatives it weighed, last 40 decisions.
const recent = all<{ tick: number; type: string; justification: string; accepted: number }>(
  db, 'SELECT tick, type, justification, accepted FROM intents WHERE actor_id = ? ORDER BY tick DESC LIMIT 20', WHO,
);
for (const r of recent.reverse()) {
  let j: { score?: number; alternatives?: { type: string; score: number }[] } = {};
  try { j = JSON.parse(r.justification); } catch { /* */ }
  console.log(`  t${r.tick} ${r.accepted ? ' ' : 'X'} ${r.type} ${j.score} | ` +
    (j.alternatives ?? []).map((a) => `${a.type} ${a.score}`).join(', '));
}
