// A CENTURY, OFFLINE, WITH THE NUMBERS THAT SAY WHETHER THE VILLAGE LIVED.
//
// The acceptance test for the historical layer is not "population stays near
// three hundred" but "population is emergent and capable of long-run
// recovery". This runs a fresh world for N years and prints, per year, the
// figures that decide it: alive, born, dead by cause, conceptions, kisses,
// and the cost of a tick. It stops early when everybody is dead, because a
// tick with nobody in it measures nothing.
//
//   node --no-warnings scripts/century.ts --years 30 --seed 777
//   node --no-warnings scripts/century.ts --years 100 --seed 777 --db data/century.sqlite --csv out.csv

import { appendFileSync, existsSync, rmSync } from 'node:fs';
import { all, one, openDb } from '../src/core/db.ts';
import { World } from '../src/world/engine.ts';
import { tick } from '../src/world/tick.ts';
import { PHASES_PER_YEAR } from '../src/world/seasons.ts';
import { SEED_DEFAULT, seedVillage } from '../src/seed/village.ts';

const args = process.argv.slice(2);
const value = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const YEARS = Number(value('years', '30'));
const SEED = Number(value('seed', String(SEED_DEFAULT)));
const DB_PATH = value('db', `data/century-${SEED}.sqlite`);
const CSV = value('csv', '');

for (const suffix of ['', '-wal', '-shm']) {
  if (existsSync(DB_PATH + suffix)) rmSync(DB_PATH + suffix);
}
const db = openDb(DB_PATH);
seedVillage(db, SEED, 'en');
const world = new World(db);

const count = (sql: string, ...params: unknown[]): number =>
  one<{ n: number }>(db, sql, ...(params as never[]))?.n ?? 0;
const events = (type: string, from: number, to: number): number =>
  count('SELECT COUNT(*) AS n FROM events WHERE type = ? AND tick > ? AND tick <= ?', type, from, to);

const header = 'year,tick,alive,under18,fertile_women,born,conceived,kissed,laywith,dead_hunger,dead_illness,dead_age,dead_childbirth,dead_other,ms_per_tick';
console.log(header);
if (CSV) appendFileSync(CSV, header + '\n');

const t0 = Date.now();
for (let year = 1; year <= YEARS; year++) {
  const from = world.tick;
  const target = from + PHASES_PER_YEAR;
  const s = Date.now();
  while (world.tick < target) tick(world);
  const ms = (Date.now() - s) / PHASES_PER_YEAR;
  const to = world.tick;

  const alive = count('SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
  const under18 = count('SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND age < 18');
  const fertile = count("SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND gender = 'f' AND age >= 18 AND age <= 45");
  const dead = (cause: string) =>
    count('SELECT COUNT(*) AS n FROM characters WHERE alive = 0 AND death_cause = ? AND died_tick > ? AND died_tick <= ?', cause, from, to);
  const deadOther = count(
    "SELECT COUNT(*) AS n FROM characters WHERE alive = 0 AND died_tick > ? AND died_tick <= ? AND death_cause NOT IN ('hunger','illness','age','childbirth')",
    from, to,
  );
  const row = [
    year, to, alive, under18, fertile,
    events('Born', from, to), events('Conceived', from, to), events('Kissed', from, to),
    events('LayWith', from, to) + events('Intimacy', from, to),
    dead('hunger'), dead('illness'), dead('age'), dead('childbirth'), deadOther,
    ms.toFixed(0),
  ].join(',');
  console.log(row);
  if (CSV) appendFileSync(CSV, row + '\n');
  if (alive === 0) {
    console.log(`# everybody is dead in year ${year}; stopping`);
    break;
  }
}

const ages = all<{ age: number }>(db, 'SELECT age FROM characters WHERE alive = 1 ORDER BY age');
const pyramid = [0, 12, 18, 30, 45, 60, 200].slice(0, -1).map((lo, i, arr) => {
  const hi = [12, 18, 30, 45, 60, 200][i];
  return `${lo}-${hi === 200 ? '' : hi}:${ages.filter((a) => a.age >= lo && a.age < hi).length}`;
});
console.log(`# survivors by age ${pyramid.join(' ')}`);
console.log(`# wall ${((Date.now() - t0) / 1000).toFixed(0)}s, db ${DB_PATH}`);
