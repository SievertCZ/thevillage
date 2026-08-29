// WHY THE OVEN WAS COLD, PHASE BY PHASE, COUNTED.
//
// For every phase of the run, ask of the bakery and the mill: was anybody who
// may work there standing in it, and were the inputs in the owner's hands? The
// answer partitions every cold phase into a single cause.
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';
import { recipeOf } from '../src/world/engine.ts';
import { staffAt } from '../src/world/employment.ts';
import type { Good } from '../src/core/types.ts';

const DAYS = Number(process.argv[2] ?? 60);
const SEED = Number(process.argv[3] ?? 20260827);
const db = openDb(':memory:');
seedVillage(db, SEED, 'en', { phaseSeconds: 3600, epochMs: 0 });
const w = new World(db);

const sites = ['pl_bakery', 'pl_mill'];
const tally: Record<string, Record<string, number>> = {};
for (const s of sites) tally[s] = { ownerDead: 0, nobodyThere: 0, noInputs: 0, ready: 0, worked: 0, staffPhases: 0, errands: 0 };

for (let i = 0; i < DAYS * 4; i++) {
  const t = w.tick;
  for (const id of sites) {
    const pl = w.place(id);
    if (!pl) continue;
    const r = recipeOf(w, pl.kind)!;
    const owner = pl.ownerId ? w.character(pl.ownerId) : null;
    const hands = [owner, ...staffAt(db, id).map((e) => w.character(e.employeeId))]
      .filter((c) => c && c.alive);
    const present = hands.filter((c) => c!.placeId === id);
    const store = pl.ownerId ?? '';
    const ok = Object.entries(r.inputs).every(([g, q]) => w.stock(store, g as Good) >= (q ?? 0));
    tally[id].staffPhases += staffAt(db, id).length;
    if (!owner || !owner.alive) tally[id].ownerDead += 1;
    else if (present.length === 0) tally[id].nobodyThere += 1;
    else if (!ok) tally[id].noInputs += 1;
    else tally[id].ready += 1;
  }
  tick(w);
  for (const id of sites) {
    tally[id].worked += one<{ c: number }>(
      db, "SELECT COUNT(*) AS c FROM events WHERE type = 'Worked' AND place_id = ? AND tick = ?", id, t)?.c ?? 0;
  }
}
console.log(`seed ${SEED}, ${DAYS} days = ${DAYS * 4} phases`);
for (const id of sites) console.log(` ${id}: ` + Object.entries(tally[id]).map(([k, v]) => `${k} ${v}`).join('  '));
console.log(' alive ' + (one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')?.c ?? 0));
const missed = all<{ good: string; c: number }>(db, 'SELECT 1 AS good, 1 AS c LIMIT 0');
void missed;
