// TRADE PROBE - why does nobody trade?
//
//   node --no-warnings src/metrics/probe.ts --db data/probe.sqlite --days 10
//
// The metrics report reads a finished world. This reads the DECISION instead:
// it runs its own simulation and, at every tick, asks `candidates()` what each
// character could have done and what each option scored. That is the only way
// to tell a behaviour the world REFUSED from a behaviour that was never
// proposed, and the two have completely different fixes.
//
// Nothing here is imported by the world. It writes only to its own database.

import { existsSync, rmSync } from 'node:fs';
import { all, one, openDb } from '../core/db.ts';
import type { Character, Good } from '../core/types.ts';
import { candidates } from '../agent/native.ts';
import { World } from '../world/engine.ts';
import { tick } from '../world/tick.ts';
import { SEED_DEFAULT, seedVillage } from '../seed/village.ts';

const args = process.argv.slice(2);
const value = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DB_PATH = value('db', 'data/probe.sqlite');
const DAYS = Number(value('days', '10'));
const SEED = Number(value('seed', String(SEED_DEFAULT)));
const TOWN = 'pl_town';

for (const suffix of ['', '-wal', '-shm']) {
  const p = `${DB_PATH}${suffix}`;
  if (existsSync(p)) rmSync(p);
}
const db = openDb(DB_PATH);
seedVillage(db, SEED, 'en');
const world = new World(db);

const f3 = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : 'n/a');
const pad = (s: string | number, n: number): string => String(s).padStart(n);
const pctOf = (a: number, b: number): string => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : 'n/a');

// --- counters ---------------------------------------------------------------

let samples = 0; // (character, tick) pairs observed

const gate = {
  hungerOver30: 0,
  coinNeedOver30: 0,
  holds2Plus: 0,
  // the exact conjunctions the buy / sell candidates require
  buyGateOpen: 0, // hunger>0.3 AND food priced here AND coin >= price AND believed stock >= 1
  sellGateOpen: 0, // holds 2+ of a good priced here AND coinNeed > 0.3
  sellHalfStock: 0, // holds 2+ of a good priced HERE, coin need ignored
  sellHalfNeed: 0, // coinNeed > 0.3, stock ignored
  surplusUnpriced: 0, // holds 2+ of something, but nothing they hold is priced where they stand
};

// how often each act type was OFFERED at all, and how often it WON
const offered = new Map<string, number>();
const won = new Map<string, number>();
const bestScore = new Map<string, number>();

// move-to-town specifically
let townOffered = 0;
let townWon = 0;
let townBestScore = -Infinity;
const townGap: number[] = []; // winner score minus town score, when town was on the table

// what beat buy / sell when those were on the table
const beatBuy = new Map<string, number>();
const beatSell = new Map<string, number>();

// coin-need trajectory: how many characters have coinNeed > 0.3 each tick
const coinNeedByTick: number[] = [];

const bump = (m: Map<string, number>, k: string): void => m.set(k, (m.get(k) ?? 0) + 1);

// --- the run ----------------------------------------------------------------

const priceKeys = new Set<string>(
  all<{ place_id: string; good: string }>(db, 'SELECT place_id, good FROM prices').map(
    (r) => `${r.place_id}|${r.good}`,
  ),
);

function sample(): void {
  let needyThisTick = 0;
  for (const c of world.livingCharacters()) {
    if (c.mind !== 'native') continue;
    if (c.busyUntilTick > world.tick) continue;
    samples++;

    const self = c as Character;
    const hunger = self.needs.hunger ?? 0;
    const coinNeed = self.needs.coin ?? 0;
    if (hunger > 0.3) gate.hungerOver30++;
    if (coinNeed > 0.3) {
      gate.coinNeedOver30++;
      needyThisTick++;
    }

    const inv = world.inventory(self.id);
    const surplus = Object.entries(inv).filter(([, q]) => (q ?? 0) >= 2);
    if (surplus.length > 0) gate.holds2Plus++;
    const sellableHere = surplus.filter(([g]) => priceKeys.has(`${self.placeId}|${g}`));
    if (surplus.length > 0 && sellableHere.length === 0) gate.surplusUnpriced++;
    if (sellableHere.length > 0) gate.sellHalfStock++;
    if (coinNeed > 0.3) gate.sellHalfNeed++;
    if (sellableHere.length > 0 && coinNeed > 0.3) gate.sellGateOpen++;

    for (const food of ['bread', 'grain'] as Good[]) {
      const p = world.price(self.placeId, food);
      if (p !== null && hunger > 0.3 && self.coin >= p) {
        gate.buyGateOpen++;
        break;
      }
    }

    // What the mind actually produced, ranked exactly as decide() ranks it.
    const ranked = candidates(world, self).sort((a, b) => b.score - a.score);
    if (ranked.length === 0) continue;
    const winner = ranked[0];
    const seen = new Set<string>();
    for (const r of ranked) {
      if (!seen.has(r.type)) {
        bump(offered, r.type);
        seen.add(r.type);
      }
      const b = bestScore.get(r.type);
      if (b === undefined || r.score > b) bestScore.set(r.type, r.score);
    }
    bump(won, winner.type);

    const townMove = ranked.find((r) => r.type === 'move' && r.params.to === TOWN);
    if (townMove) {
      townOffered++;
      townBestScore = Math.max(townBestScore, townMove.score);
      townGap.push(winner.score - townMove.score);
      if (winner === townMove) townWon++;
    }

    const buyCand = ranked.find((r) => r.type === 'buy');
    if (buyCand && winner.type !== 'buy') bump(beatBuy, winner.type);
    const sellCand = ranked.find((r) => r.type === 'sell');
    if (sellCand && winner.type !== 'sell') bump(beatSell, winner.type);
  }
  coinNeedByTick.push(needyThisTick);
}

const ticks = DAYS * 4;
for (let i = 0; i < ticks; i++) {
  sample();
  tick(world);
}

// --- what it found ----------------------------------------------------------

const line = (): void => console.log('-'.repeat(76));

console.log('TRADE PROBE');
console.log(`database ${DB_PATH}  seed ${SEED}  ${ticks} ticks (${DAYS} days)`);
console.log(`${samples} (character, tick) decision points sampled`);
console.log(
  'Needs are sampled at the top of each tick, one driftNeeds call before the decision\n' +
    'that tick makes. Magnitudes are unaffected; a single value may sit one step behind.',
);

console.log('\nGATES - how often was each precondition in the candidate code true?');
line();
const g = (label: string, n: number): void =>
  console.log(`  ${label.padEnd(56)} ${pad(n, 6)}  ${pad(pctOf(n, samples), 7)}`);
g('hunger > 0.3 (buy requires)', gate.hungerOver30);
g('coin need > 0.3 (sell requires)', gate.coinNeedOver30);
g('holds 2+ of some good (sell requires)', gate.holds2Plus);
g('  ... of which nothing held is priced where they stand', gate.surplusUnpriced);
g('holds 2+ of a good PRICED HERE (sell, stock half)', gate.sellHalfStock);
g('BOTH halves of the sell gate open', gate.sellGateOpen);
g('BUY gate open (hungry, food priced here, coin >= price)', gate.buyGateOpen);

console.log('\nOFFERED vs WON - was the act proposed, and did it ever win?');
line();
console.log(`  ${'act'.padEnd(20)} ${pad('offered', 8)} ${pad('won', 7)} ${pad('win rate', 9)} ${pad('best score', 11)}`);
const acts = [...new Set([...offered.keys(), ...won.keys()])].sort(
  (a, b) => (offered.get(b) ?? 0) - (offered.get(a) ?? 0),
);
for (const a of acts) {
  const o = offered.get(a) ?? 0;
  const w = won.get(a) ?? 0;
  console.log(
    `  ${a.padEnd(20)} ${pad(o, 8)} ${pad(w, 7)} ${pad(pctOf(w, o), 9)} ${pad(f3(bestScore.get(a) ?? NaN), 11)}`,
  );
}

console.log('\nTHE MARKET TOWN');
line();
console.log(`  move -> ${TOWN} offered as a candidate   ${pad(townOffered, 7)}  ${pctOf(townOffered, samples)} of decisions`);
console.log(`  move -> ${TOWN} won the decision          ${pad(townWon, 7)}`);
console.log(`  best score it ever reached                ${pad(f3(townBestScore), 7)}`);
if (townGap.length > 0) {
  const sorted = [...townGap].sort((a, b) => a - b);
  const mean = townGap.reduce((s, x) => s + x, 0) / townGap.length;
  console.log(
    `  winner beat it by: min ${f3(sorted[0])}  median ${f3(sorted[Math.floor(sorted.length / 2)])}  ` +
      `mean ${f3(mean)}  max ${f3(sorted[sorted.length - 1])}`,
  );
  console.log(
    '  A gap that never closes means no amount of patience sends anyone there. The fix has to\n' +
      '  be in the score, not in the run length.',
  );
}

console.log('\nWHAT BEAT TRADE, when trade was on the table');
line();
const dump = (label: string, m: Map<string, number>): void => {
  const total = [...m.values()].reduce((s, x) => s + x, 0);
  console.log(`  ${label} (${total} decisions where it was offered and lost)`);
  if (total === 0) {
    console.log('    (never offered, or never lost)');
    return;
  }
  for (const [k, v] of [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    console.log(`    ${k.padEnd(18)} ${pad(v, 6)}  ${pad(pctOf(v, total), 7)}`);
  }
};
dump('buy lost to', beatBuy);
dump('sell lost to', beatSell);

console.log('\nCOIN NEED over the run (characters with coin need > 0.3, per tick)');
line();
const w = 60;
const maxNeedy = Math.max(1, ...coinNeedByTick);
coinNeedByTick.forEach((n, i) => {
  if (i % 2 !== 0) return;
  console.log(
    `  t${pad(i, 3)} d${pad(Math.floor(i / 4) + 1, 2)}  ${pad(n, 3)}  ` +
      '#'.repeat(Math.round((n / maxNeedy) * w)),
  );
});
const finalPurse = all<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND coin < 8');
console.log(
  `  driftNeeds raises the coin need only while coin < 8, and lowers it by 0.05 a phase\n` +
    `  otherwise. At the end ${finalPurse.length > 0 ? finalPurse[0].n : 0} of ` +
    `${one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1')?.n ?? 0} ` +
    'characters are below that line.',
);

db.close();
for (const suffix of ['', '-wal', '-shm']) {
  const p = `${DB_PATH}${suffix}`;
  if (existsSync(p)) rmSync(p);
}
console.log(`\n(probe database ${DB_PATH} removed)`);
