// STARTING THE WORLD OVER, WITHOUT TAKING ANYBODY'S ACCOUNT WITH IT.
//
// A world reset used to mean `rm data/world.sqlite*`, and the first time that
// happened it deleted Jan's login along with the village. Accounts live in
// their own database for exactly that reason, and this script exists so the
// distinction is written down rather than remembered:
//
//   data/world.sqlite      the village. Reset destroys it, and that is the point.
//   data/accounts.sqlite   who may log in. NEVER TOUCHED, by anything, ever.
//
// It also takes a dated backup first. Not because a reset is reversible - the
// characters are gone and their memories with them - but because "I meant the
// other database" is a thing that happens to everybody once.
//
// Run: node --no-warnings scripts/restart-prod.ts [--seed 20260827] [--yes]

import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { FOOD_DAYS } from '../src/world/wages.ts';
import { YIELD_PER_HECTARE } from '../src/world/seasons.ts';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

const WORLD = arg('db', 'data/world.sqlite');
const ACCOUNTS = 'data/accounts.sqlite';
const seed = Number(arg('seed', '20260827'));

if (!flag('yes')) {
  console.log('This destroys the village and everybody in it. Add --yes when you mean it.');
  console.log(`  world:    ${WORLD}   (will be replaced)`);
  console.log(`  accounts: ${ACCOUNTS}   (will not be touched)`);
  process.exit(1);
}

// --- back up first ---------------------------------------------------------
if (existsSync(WORLD)) {
  mkdirSync('data/backups', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const to = `data/backups/world-${stamp}.sqlite`;
  copyFileSync(WORLD, to);
  console.log(`backed up to ${to}`);
}

for (const suffix of ['', '-wal', '-shm']) {
  const f = `${WORLD}${suffix}`;
  if (existsSync(f)) rmSync(f);
}

// --- and start again -------------------------------------------------------
const db = openDb(WORLD);
seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: Date.now() });
const world = new World(db);

console.log(`\nday 1, seed ${seed}`);

// ---------------------------------------------------------------------------
// A NEW WORLD SHOULD BE ABLE TO SAY WHETHER IT CAN FEED ITSELF
// ---------------------------------------------------------------------------
//
// The land yield was once set by eye at 17.6 sacks a day against 34 mouths -
// the village could not have survived if every soul reaped every hour, and a
// week of symptoms were blamed on everything except the multiplication. So the
// arithmetic is checked out loud, at the start, where it is cheap to read.

const souls = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1')?.n ?? 0;
const DAYS_PER_GAME_YEAR = 22;
const eaten = souls * DAYS_PER_GAME_YEAR;
const hectares = all<{ h: number }>(db, "SELECT hectares AS h FROM places WHERE kind = 'farm'")
  .reduce((a, r) => a + r.h, 0);
const grown = hectares * YIELD_PER_HECTARE;

console.log(`\n  ${souls} souls, ${hectares} hectares`);
console.log(`  a year's eating   ${eaten} day-meals`);
console.log(`  a year's harvest  ${grown} sacks`);
console.log(`  ratio             ${(grown / eaten).toFixed(2)}x`);
if (grown < eaten) {
  console.log(`  -> one hectare short, on purpose: nobody starves in a good year and`);
  console.log(`     nobody survives a bad one, so clearing the eighth is somebody's problem`);
}

console.log(`\n  a person can eat: ${Object.keys(FOOD_DAYS).join(', ')}`);
console.log('  grain is not on that list. It is for bread and for beasts, so the');
console.log('  mill and the oven are load-bearing rather than decorative.');

const places = world.places();
const stranded = places.filter((p) => world.exits(p.id).length === 0);
console.log(`\n  ${places.length} places, ${stranded.length} with no road`);
for (const s of stranded) console.log(`    unreachable: ${s.name}`);

const noOwner = places.filter(
  (p) => p.ownerId && !one<{ id: string }>(db, 'SELECT id FROM characters WHERE id = ?', p.ownerId),
);
for (const p of noOwner) console.log(`    ${p.name} is owned by somebody who does not exist`);

console.log(`\naccounts untouched at ${ACCOUNTS} - log in as you were.`);
