// Headless runner. Advances the world N days and prints what happened.
//
//   node src/run.ts --fresh --days 7
//   node src/run.ts --days 3 --locale cs
//   node src/run.ts --fresh --seed 12345 --quiet

import { existsSync, rmSync } from 'node:fs';
import { all, one, openDb } from './core/db.ts';
import { isLocale, t } from './i18n/index.ts';
import type { Locale } from './core/types.ts';
import { World } from './world/engine.ts';
import { runDays } from './world/tick.ts';
import { SEED_DEFAULT, seedVillage } from './seed/village.ts';

const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(`--${name}`);
const value = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DB_PATH = value('db', 'data/world.sqlite');
const DAYS = Number(value('days', '7'));
const SEED = Number(value('seed', String(SEED_DEFAULT)));
const localeArg = value('locale', 'en');
const LOCALE: Locale = isLocale(localeArg) ? localeArg : 'en';
const QUIET = flag('quiet');

if (flag('fresh')) {
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
}

const db = openDb(DB_PATH);
const isNew = !one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters')?.n;
if (isNew) {
  seedVillage(db, SEED, LOCALE);
  console.log(`Seeded "The Living Village" (seed ${SEED}).`);
}

const world = new World(db);
const startTick = world.tick;
console.log(`Running ${DAYS} day(s) from tick ${startTick}...\n`);

let totalAccepted = 0;
let totalRejected = 0;

runDays(world, DAYS, (r) => {
  totalAccepted += r.accepted;
  totalRejected += r.rejected;
  if (!QUIET) {
    console.log(
      `day ${String(r.day).padStart(2)} ${r.phase.padEnd(5)}  ` +
        `acts ${String(r.accepted).padStart(3)}  refused ${String(r.rejected).padStart(3)}  ` +
        `events ${String(r.events).padStart(3)}`,
    );
  }
});

// --- what actually happened -------------------------------------------------

const render = (key: string, params: string): string => {
  const p = JSON.parse(params || '{}') as Record<string, string | number>;
  // Nested keys (good.bread, office.bailiff) resolve first.
  const resolved: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(p)) {
    resolved[k] = typeof v === 'string' && /^(good|office|phase|inj)\./.test(v) ? t(LOCALE, v) : v;
  }
  return t(LOCALE, key, resolved);
};

console.log('\n--- most significant events ---');
for (const e of all<{ id: string; tick: number; text_key: string; text_params: string; salience: number }>(
  db,
  'SELECT id, tick, text_key, text_params, salience FROM events WHERE tick >= ? ORDER BY salience DESC, tick ASC LIMIT 18',
  startTick,
)) {
  const day = Math.floor(e.tick / 4) + 1;
  console.log(`  [d${day} ${e.salience.toFixed(2)}] ${render(e.text_key, e.text_params)}`);
}

console.log('\n--- bonds formed ---');
const bonds = all<{ kind: string; a: string; b: string; since: number }>(
  db,
  `SELECT b.kind, ca.name AS a, cb.name AS b, b.since FROM bonds b
     JOIN characters ca ON ca.id = b.a_id JOIN characters cb ON cb.id = b.b_id
    WHERE b.since > ? AND b.until IS NULL ORDER BY b.since`,
  startTick,
);
if (bonds.length === 0) console.log('  (none yet)');
for (const b of bonds) {
  console.log(`  d${Math.floor(b.since / 4) + 1}  ${b.a} + ${b.b} -> ${t(LOCALE, `bond.${b.kind}`)}`);
}

console.log('\n--- strongest feelings ---');
for (const r of all<{ a: string; b: string; digest: string; dims: string }>(
  db,
  `SELECT ca.name AS a, cb.name AS b, r.digest, r.dims FROM relationships r
     JOIN characters ca ON ca.id = r.from_id JOIN characters cb ON cb.id = r.to_id
    WHERE r.digest != '' AND r.interactions > 2
    ORDER BY r.interactions DESC LIMIT 10`,
)) {
  console.log(`  ${r.a} -> ${r.b}: ${r.digest}`);
}

console.log('\n--- refusals (agents acting on beliefs that did not hold) ---');
for (const r of all<{ reason: string; n: number }>(
  db,
  `SELECT reject_reason AS reason, COUNT(*) AS n FROM intents
    WHERE accepted = 0 AND tick >= ? GROUP BY reject_reason ORDER BY n DESC LIMIT 6`,
  startTick,
)) {
  console.log(`  ${String(r.n).padStart(3)}x  ${r.reason}`);
}

const acceptRate = totalAccepted / Math.max(1, totalAccepted + totalRejected);
console.log(
  `\n${totalAccepted} acts, ${totalRejected} refused (${(acceptRate * 100).toFixed(0)}% accepted). ` +
    `World is at tick ${world.tick}, day ${world.time().day}.`,
);
console.log(`Database: ${DB_PATH}`);
