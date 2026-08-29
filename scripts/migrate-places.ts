// BRINGING A LIVE WORLD UP TO DATE WITHOUT KILLING IT.
//
// A running world was seeded before the well, the quarry, the common, the
// Lantern House, the Ridge and Hollowell House existed. So it had no water -
// and with no water the bakery can never bake, which is why a player on day
// nine was starving in front of a shop with `bread 3 coin, none left` written
// on the door. The map could not draw those places either, for the good reason
// that they were not there.
//
// The wrong fix is to reseed. That throws away everybody's nine days - their
// memories, what they know about each other, who owes whom - to add four
// buildings. A world you have to destroy to update is not persistent.
//
// So: add what is missing, touch nothing that exists. Places and routes only.
// No character is created, moved, fed or altered.
//
// Run: node --no-warnings scripts/migrate-places.ts [--db data/world.sqlite]

import { all, one, openDb, run } from '../src/core/db.ts';
import { PLACE_SEEDS, ROUTE_SEEDS } from '../src/seed/village.ts';
import { seedPurposes } from '../src/world/purposes.ts';
import { seedContentFromConstants } from '../src/content/from-constants.ts';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const path = arg('db', 'data/world.sqlite');
const db = openDb(path);
const tick = one<{ tick: number }>(db, 'SELECT tick FROM world WHERE id = 1')?.tick ?? 0;

console.log(`world: ${path}, day ${Math.floor(tick / 4) + 1}`);

let addedPlaces = 0;
for (const p of PLACE_SEEDS) {
  const exists = one<{ id: string }>(db, 'SELECT id FROM places WHERE id = ?', p.id);
  if (exists) continue;
  run(
    db,
    `INSERT INTO places (id, name, kind, region, owner_id, toll, work_slots, hectares, yield_pool, yield_regen, yield_cap, level)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    p.id,
    p.name,
    p.kind,
    p.region ?? 'village',
    p.owner ?? null,
    p.toll ?? 0,
    p.slots ?? 1,
    p.hectares ?? 0,
    p.hectares ? p.hectares * 100 : (p.yield ? p.yield.cap : 0),
    p.yield ? p.yield.regen : 0,
    p.hectares ? p.hectares * 100 : (p.yield ? p.yield.cap : 0),
  );
  console.log(`  + ${p.name} (${p.kind})`);
  addedPlaces += 1;
}

// Routes both ways, as the seed does - a road you can only walk down is a cliff.
let addedRoutes = 0;
for (const [a, b, phases] of ROUTE_SEEDS) {
  for (const [from, to] of [[a, b], [b, a]]) {
    const here = one<{ from_id: string }>(
      db, 'SELECT from_id FROM routes WHERE from_id = ? AND to_id = ?', from, to,
    );
    if (here) continue;
    // Never write a road to a place that is not there.
    if (!one<{ id: string }>(db, 'SELECT id FROM places WHERE id = ?', to)) continue;
    if (!one<{ id: string }>(db, 'SELECT id FROM places WHERE id = ?', from)) continue;
    run(db, 'INSERT INTO routes (from_id, to_id, phases) VALUES (?, ?, ?)', from, to, phases);
    addedRoutes += 1;
  }
}

// The purpose graph and the content tables are both idempotent by construction,
// so a world that has them keeps them and a world that never had them gets them.
seedPurposes(db);
seedContentFromConstants(db);

console.log(`\n${addedPlaces} places added, ${addedRoutes} roads.`);
const stranded = all<{ id: string; name: string }>(
  db,
  `SELECT p.id, p.name FROM places p
    WHERE NOT EXISTS (SELECT 1 FROM routes r WHERE r.from_id = p.id)`,
);
if (stranded.length > 0) {
  console.log(`\nWARNING - nowhere leads to these, so nobody can ever go:`);
  for (const s of stranded) console.log(`  ${s.name}`);
}

console.log('\nnothing about any character was touched.');
