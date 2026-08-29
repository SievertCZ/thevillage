// CHAIN 2 - WHY THE WHEEL AND THE OVEN STAND STILL.
//
// Follows one person phase by phase and prints, for every phase, the top
// candidates their own mind produced with the driver that made each one - so a
// choice can be read as an argument rather than guessed at from the outcome.
//
// Run: node --no-warnings scripts/chain2-trace.ts [days] [seed] [who] [topN]
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';
import { candidates } from '../src/agent/native.ts';

const DAYS = Number(process.argv[2] ?? 15);
const SEED = Number(process.argv[3] ?? 20260827);
const WHO = process.argv[4] ?? 'ch_mara';
const TOP = Number(process.argv[5] ?? 5);

const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
const inv = () =>
  all<{ good: string; qty: number }>(db, 'SELECT good, qty FROM inventory WHERE owner_id = ? AND qty > 0.05', WHO)
    .map((r) => `${r.good}${Math.round(r.qty * 100) / 100}`).join(",");

for (let i = 0; i < DAYS * 4; i++) {
  const t = w.tick;
  const self = w.character(WHO);
  if (!self || !self.alive) { console.log('GONE'); break; }
  let line = '';
  try {
    const cs = candidates(w, self).sort((a, b) => b.score - a.score).slice(0, TOP);
    line = cs.map((c) =>
      `${c.type}${c.params.to ? '>' + String(c.params.to).replace('pl_', '') : ''}` +
      `${c.params.good ? ':' + c.params.good : ''} ${Math.round(c.score * 100) / 100}(${c.driver})`).join('  ');
  } catch (e) { line = 'ERR ' + (e as Error).message; }
  const fd = one<{ food_days: number }>(db, 'SELECT food_days FROM characters WHERE id = ?', WHO);
  console.log(`t${String(t).padStart(3)} @${(self.placeId ?? '?').replace('pl_', '').padEnd(9)} c${String(Math.round(self.coin)).padStart(3)} fd${Math.round((fd?.food_days ?? 0) * 10) / 10} [${inv()}]`);
  console.log(`      ${line}`);
  tick(w);
}
