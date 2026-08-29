import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';
const DAYS = Number(process.argv[2] ?? 30);
const SEED = Number(process.argv[3] ?? 20260827);
const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
runDays(new World(db), DAYS);
for (const site of ['pl_bakery', 'pl_mill']) {
  const emp = all<{ employee_id: string; since: number; until: number | null; wage: number }>(
    db, 'SELECT employee_id, since, until, wage FROM employment WHERE place_id = ?', site);
  console.log(`${site}: ${emp.length} arrangements`);
  for (const e of emp.slice(0, 6)) {
    const acts = all<{ type: string; accepted: number; c: number }>(db,
      'SELECT type, accepted, COUNT(*) AS c FROM intents WHERE actor_id = ? AND tick >= ? AND tick <= ? GROUP BY type, accepted ORDER BY c DESC LIMIT 6',
      e.employee_id, e.since, e.until ?? 99999);
    const where = all<{ place_id: string; c: number }>(db,
      "SELECT place_id, COUNT(*) AS c FROM events WHERE actor_id = ? AND type='Worked' AND tick >= ? AND tick <= ? GROUP BY place_id",
      e.employee_id, e.since, e.until ?? 99999);
    const nm = one<{ name: string }>(db, 'SELECT name FROM characters WHERE id = ?', e.employee_id);
    console.log(`  ${nm?.name} t${e.since}-${e.until ?? '..'} w${e.wage}  acts: ` +
      acts.map((a) => `${a.type}${a.accepted ? '' : '(X)'} ${a.c}`).join(' ') +
      '  worked: ' + where.map((x) => `${x.place_id} ${x.c}`).join(' '));
  }
}
