// THE CHAIN, MEASURED.
//
// Every link of grain -> flour -> bread, plus the money that is supposed to
// flow the other way, plus what happens when it does not.
//
// Run: node --no-warnings scripts/chain-probe.ts [days] [seed...]

import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';
import { driverTally } from '../src/agent/native.ts';

const DAYS = Number(process.argv[2] ?? 120);
const SEEDS = process.argv.slice(3).map(Number);
const seeds = SEEDS.length > 0 ? SEEDS : [20260827, 7, 991];

for (const seed of seeds) {
  driverTally.clear();
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  const w = new World(db);
  runDays(w, DAYS);

  const n = (t: string) => one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM events WHERE type = ?', t)?.c ?? 0;
  const alive = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')?.c ?? 0;
  const total = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters')?.c ?? 0;
  const held = (g: string) =>
    Math.round((one<{ s: number | null }>(db, 'SELECT SUM(qty) AS s FROM inventory WHERE good = ?', g)?.s ?? 0) * 10) / 10;

  // Shifts by the kind of place they happened at.
  const shifts = all<{ kind: string; c: number }>(
    db,
    `SELECT p.kind AS kind, COUNT(*) AS c FROM events e JOIN places p ON p.id = e.place_id
      WHERE e.type = 'Worked' GROUP BY p.kind ORDER BY c DESC`,
  );
  // Bread actually made: every bakery shift's output.
  const breadMade = all<{ payload: string }>(
    db,
    `SELECT payload FROM events e JOIN places p ON p.id = e.place_id
      WHERE e.type = 'Worked' AND p.kind = 'bakery'`,
  ).length;

  const coin = Math.round((one<{ s: number | null }>(db, 'SELECT SUM(coin) AS s FROM characters WHERE alive = 1')?.s ?? 0) * 10) / 10;
  const deaths = all<{ death_cause: string; c: number }>(
    db, 'SELECT death_cause, COUNT(*) AS c FROM characters WHERE alive = 0 GROUP BY death_cause',
  );
  const hires = n('Hired');
  const refused = n('HireRefused') + n('WorkRefused');
  const errands = one<{ c: number }>(
    db, "SELECT COUNT(*) AS c FROM events WHERE type = 'Worked' AND text_key = 'ev.fetchedFor'",
  )?.c ?? 0;

  // Money moving legally against money being taken.
  const wagesPaid = n('WagesPaid');
  const wageCoin = Math.round(all<{ payload: string; text_params: string }>(
    db, "SELECT payload, text_params FROM events WHERE type = 'WagesPaid'",
  ).reduce((s, r) => {
    try { return s + (JSON.parse(r.text_params).coin ?? 0); } catch { return s; }
  }, 0) * 10) / 10;
  const buyCoin = Math.round(all<{ payload: string }>(
    db, "SELECT payload FROM events WHERE type = 'Bought'",
  ).reduce((s, r) => { try { return s + (JSON.parse(r.payload || '{}').cost ?? 0); } catch { return s; } }, 0) * 10) / 10;
  const sellCoin = Math.round(all<{ payload: string }>(
    db, "SELECT payload FROM events WHERE type = 'Sold'",
  ).reduce((s, r) => { try { return s + (JSON.parse(r.payload || '{}').gain ?? 0); } catch { return s; } }, 0) * 10) / 10;

  // Why intents were refused - the world telling us where the mind is wrong.
  const rejections = all<{ reason: string; c: number }>(
    db,
    `SELECT reject_reason AS reason, COUNT(*) AS c FROM intents WHERE accepted = 0 AND reject_reason IS NOT NULL
      GROUP BY substr(reject_reason, 1, 24) ORDER BY c DESC LIMIT 6`,
  );
  // What people actually spent their phases on.
  const acts = all<{ type: string; c: number }>(
    db, 'SELECT type, COUNT(*) AS c FROM intents WHERE accepted = 1 GROUP BY type ORDER BY c DESC LIMIT 12',
  );

  const prices = all<{ name: string; good: string; price: number }>(
    db, 'SELECT pl.name AS name, pr.good AS good, pr.price AS price FROM prices pr JOIN places pl ON pl.id = pr.place_id ORDER BY pr.good',
  );

  console.log(`\n=== seed ${seed}, ${DAYS} days ===`);
  console.log(` alive ${alive}/${total}  coin ${coin}  deaths ${deaths.map((d) => `${d.death_cause} ${d.c}`).join(' ') || 'none'}`);
  console.log(` goods: grain ${held('grain')} flour ${held('flour')} BREAD ${held('bread')} wood ${held('wood')} water ${held('water')} ale ${held('ale')}`);
  console.log(` shifts: ${shifts.map((s) => `${s.kind} ${s.c}`).join('  ')}`);
  console.log(` BAKERY SHIFTS ${breadMade}   errands ${errands}`);
  const beasts = all<{ died_tick: number | null; death_cause: string | null; grown: number }>(
    db, 'SELECT died_tick, death_cause, grown FROM livestock',
  );
  console.log(` herd: ${beasts.length} head, alive ${beasts.filter((b) => b.died_tick === null).length}, ` +
    `neglect ${beasts.filter((b) => b.death_cause === 'neglect').length}, killed ${beasts.filter((b) => b.death_cause === 'slaughtered').length}` +
    `  tended ${n('Tended')}  meat ${held('meat')}`);
  console.log(` hires ${hires} (refused ${refused})  wagesPaid ${wagesPaid} = ${wageCoin} coin`);
  console.log(` trade: bought ${n('Bought')} (${buyCoin}c)  sold ${n('Sold')} (${sellCoin}c)  stolen ${n('Stolen')}  assault ${n('Assaulted')}`);
  const legal = wageCoin + buyCoin + sellCoin;
  console.log(` LEGAL FLOW ${Math.round(legal * 10) / 10} coin  vs  thefts ${n('Stolen')}`);
  console.log(` acts: ${acts.map((a) => `${a.type} ${a.c}`).join('  ')}`);
  console.log(' drivers: ' + [...driverTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
    .map(([k, v]) => `${k} ${v}`).join('  '));
  driverTally.clear();
  console.log(` refusals: ${rejections.map((r) => `"${r.reason.slice(0, 40)}" x${r.c}`).join(' | ')}`);
  console.log(` prices: ${prices.map((p) => `${p.name.split(' ').pop()}/${p.good} ${p.price}`).join('  ')}`);
}
