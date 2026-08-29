// A DAY-BY-DAY TRACE OF ONE PERSON. What they did, where, and what they held.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';

const DAYS = Number(process.argv[2] ?? 20);
const SEED = Number(process.argv[3] ?? 20260827);
const WHO = process.argv[4] ?? 'ch_mara';

const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);
const inv = () =>
  all<{ good: string; qty: number }>(db, 'SELECT good, qty FROM inventory WHERE owner_id = ? AND qty > 0', WHO)
    .map((r) => `${r.good}${Math.round(r.qty * 10) / 10}`).join(',');

for (let i = 0; i < DAYS * 4; i++) {
  const before = w.tick;
  tick(w);
  const it = one<{ type: string; params: string; accepted: number; reject_reason: string | null }>(
    db, 'SELECT type, params, accepted, reject_reason FROM intents WHERE actor_id = ? AND tick = ?', WHO, before,
  );
  const c = one<{ place_id: string; coin: number; needs: string; alive: number }>(
    db, 'SELECT place_id, coin, needs, alive FROM characters WHERE id = ?', WHO,
  );
  if (!c) break;
  const h = Math.round((JSON.parse(c.needs).hunger ?? 0) * 100) / 100;
  console.log(
    `t${String(before).padStart(3)} @${(c.place_id ?? '?').padEnd(10)} c${String(Math.round(c.coin)).padStart(3)} h${h} [${inv()}]` +
    (it ? ` -> ${it.accepted ? '' : 'X '}${it.type} ${it.params}${it.reject_reason ? ' :: ' + it.reject_reason : ''}` : ' -> (busy)'),
  );
  if (!c.alive) { console.log('DEAD'); break; }
}
