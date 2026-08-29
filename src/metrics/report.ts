// Metrics harness. Reads a finished run and reports whether the world met its
// falsifiable targets.
//
//   node src/metrics/report.ts --db data/world.sqlite
//   node src/metrics/report.ts --salience 0.5
//
// Nothing here writes. Every number comes from a recorded row; where the world
// never recorded a fact the report says so rather than inferring one. A metric
// that cannot be decided prints INCONCLUSIVE, never a flattering guess.

import { existsSync } from 'node:fs';
import { all, one, openDb, pj } from '../core/db.ts';
import { REL_DIMS } from '../core/types.ts';

const args = process.argv.slice(2);
const value = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DB_PATH = value('db', 'data/world.sqlite');
const SALIENT = Number(value('salience', '0.4'));
const TICKS_PER_DAY = 4;

if (!existsSync(DB_PATH)) {
  console.error(`No database at ${DB_PATH}. Run: node src/run.ts --fresh --days 7`);
  process.exit(1);
}

const db = openDb(DB_PATH);

// --- formatting -------------------------------------------------------------

const f3 = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : 'n/a');
const pct = (x: number): string => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : 'n/a');
const pad = (s: string | number, n: number): string => String(s).padStart(n);
const day = (tick: number): number => Math.floor(tick / TICKS_PER_DAY) + 1;

function section(title: string): void {
  console.log(`\n${title}`);
  console.log('-'.repeat(Math.max(title.length, 76)));
}

type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';
type Check = { name: string; target: string; actual: string; verdict: Verdict; note: string };
const checks: Check[] = [];
const check = (name: string, target: string, actual: string, verdict: Verdict, note = ''): void => {
  checks.push({ name, target, actual, verdict, note });
};

// --- load once, walk in memory ---------------------------------------------

type EvRow = {
  id: string;
  tick: number;
  type: string;
  actor_id: string | null;
  target_id: string | null;
  salience: number;
  process: number;
};

const world = one<{ name: string; tick: number; seed: number; llm_enabled: number }>(
  db,
  'SELECT name, tick, seed, llm_enabled FROM world WHERE id = 1',
);
const worldTick = world ? world.tick : 0;

const characters = all<{ id: string; name: string; mind: string; alive: number }>(
  db,
  'SELECT id, name, mind, alive FROM characters',
);
// "Player-controlled" is a property of the character, not of the act: a human or
// an external mind supplies the cognition. See ADR-0004 / ADR-0006.
const controlled = new Set(
  characters.filter((c) => c.mind === 'human' || c.mind === 'external').map((c) => c.id),
);
const nameOf = new Map<string, string>(characters.map((c) => [c.id, c.name]));

const events = all<EvRow>(
  db,
  'SELECT id, tick, type, actor_id, target_id, salience, process FROM events',
);
const byId = new Map<string, EvRow>(events.map((e) => [e.id, e]));

const parentsOf = new Map<string, { id: string; kind: string }[]>();
for (const e of all<{ child_id: string; parent_id: string; kind: string }>(
  db,
  'SELECT child_id, parent_id, kind FROM causal_edges ORDER BY weight DESC',
)) {
  const list = parentsOf.get(e.child_id);
  if (list) list.push({ id: e.parent_id, kind: e.kind });
  else parentsOf.set(e.child_id, [{ id: e.parent_id, kind: e.kind }]);
}

/** Every recorded ancestor of an event, plus the event itself. Edges only. */
function ancestry(rootId: string): string[] {
  const seen = new Set<string>([rootId]);
  const stack = [rootId];
  const out: string[] = [];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    out.push(id);
    for (const p of parentsOf.get(id) ?? []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      stack.push(p.id);
    }
  }
  return out;
}

const salient = events.filter((e) => e.salience >= SALIENT);

console.log('THE LIVING VILLAGE - metrics');
console.log(`database ${DB_PATH}`);
console.log(
  `world "${world ? world.name : '?'}" seed ${world ? world.seed : '?'}  ` +
    `tick ${worldTick} (day ${day(Math.max(0, worldTick - 1))})  ` +
    `${characters.length} characters, ${events.length} events, ` +
    `${parentsOf.size} events carry a recorded cause`,
);
console.log(`salience threshold ${f3(SALIENT)} -> ${salient.length} salient events`);

// ---------------------------------------------------------------------------
// M1 LIVENESS - does the world move on its own?
// ---------------------------------------------------------------------------

section('M1 LIVENESS');

const touchedByPlayer = (rootId: string): boolean =>
  ancestry(rootId).some((id) => {
    const e = byId.get(id);
    if (!e) return false;
    return (
      (e.actor_id !== null && controlled.has(e.actor_id)) ||
      (e.target_id !== null && controlled.has(e.target_id))
    );
  });

const autonomous = salient.filter((e) => !touchedByPlayer(e.id));
const autonomousRatio = salient.length > 0 ? autonomous.length / salient.length : NaN;

console.log(
  `autonomous_event_ratio  ${f3(autonomousRatio)}   ` +
    `(${autonomous.length}/${salient.length} salient events with no human- or ` +
    `external-controlled character anywhere in their causal ancestry)`,
);
console.log(
  `  player-controlled characters: ${controlled.size} of ${characters.length}  ` +
    `(minds present: ${[...new Set(characters.map((c) => c.mind))].sort().join(', ')})`,
);

const idleFrom = Math.max(0, worldTick - TICKS_PER_DAY);
const living = characters.filter((c) => c.alive === 1);
const actedLastDay = new Set(
  all<{ actor_id: string }>(
    db,
    'SELECT DISTINCT actor_id FROM intents WHERE accepted = 1 AND tick >= ?',
    idleFrom,
  ).map((r) => r.actor_id),
);
const idle = living.filter((c) => !actedLastDay.has(c.id));
const idleRate = living.length > 0 ? idle.length / living.length : NaN;

console.log(
  `idle_rate               ${f3(idleRate)}   ` +
    `(${idle.length}/${living.length} living characters with no accepted intent ` +
    `in ticks ${idleFrom}..${Math.max(0, worldTick - 1)})`,
);
if (idle.length > 0) {
  const names = idle.map((c) => c.name);
  console.log(`  idle: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ', ...' : ''}`);
}

check(
  'autonomous_event_ratio',
  '>= 0.600',
  f3(autonomousRatio),
  salient.length === 0
    ? 'INCONCLUSIVE'
    : controlled.size === 0
      ? 'INCONCLUSIVE'
      : autonomousRatio >= 0.6
        ? 'PASS'
        : 'FAIL',
  controlled.size === 0
    ? 'no human or external character exists in this world, so the ratio is 1.000 by construction and falsifies nothing'
    : '',
);
check(
  'idle_rate',
  '<= 0.200',
  f3(idleRate),
  living.length === 0 ? 'INCONCLUSIVE' : idleRate <= 0.2 ? 'PASS' : 'FAIL',
);

// ---------------------------------------------------------------------------
// M2 EMERGENCE - did structure appear that nobody seeded?
// ---------------------------------------------------------------------------

section('M2 EMERGENCE');

const newBonds = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM bonds WHERE since > 0')?.n ?? 0;
// contracts and places carry no creation tick in the schema; the founding event
// IS the record, so it is counted, not reconstructed.
const newContracts =
  one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM events WHERE type = 'Lent' AND tick > 0")?.n ?? 0;
const newPlaces =
  one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM events WHERE type = 'InstitutionFounded' AND tick > 0",
  )?.n ?? 0;
const novelStructures = newBonds + newContracts + newPlaces;

console.log(
  `novel_structures        ${pad(novelStructures, 5)}   ` +
    `(bonds ${newBonds} + contracts ${newContracts} + places founded ${newPlaces}, all after tick 0)`,
);

const acts = all<{ type: string; n: number }>(
  db,
  'SELECT type, COUNT(*) AS n FROM intents WHERE accepted = 1 GROUP BY type ORDER BY n DESC',
);
const actTotal = acts.reduce((s, a) => s + a.n, 0);
let entropy = 0;
for (const a of acts) {
  const p = a.n / Math.max(1, actTotal);
  if (p > 0) entropy -= p * Math.log2(p);
}
const entropyMax = acts.length > 1 ? Math.log2(acts.length) : 0;

console.log(
  `act_variety             ${pad(acts.length, 5)}   ` +
    `distinct accepted action types over ${actTotal} accepted acts`,
);
console.log(
  `  Shannon entropy ${f3(entropy)} bits of ${f3(entropyMax)} possible ` +
    `(${entropyMax > 0 ? pct(entropy / entropyMax) : 'n/a'} of a uniform mix)`,
);
for (const a of acts) {
  const share = a.n / Math.max(1, actTotal);
  console.log(
    `  ${a.type.padEnd(18)} ${pad(a.n, 5)}  ${pad(pct(share), 6)}  ${'#'.repeat(Math.round(share * 40))}`,
  );
}

check('novel_structures', '>= 3', String(novelStructures), novelStructures >= 3 ? 'PASS' : 'FAIL');
check(
  'act_variety',
  'no numeric target',
  `${acts.length} types, H=${f3(entropy)} bits`,
  'INCONCLUSIVE',
  'diagnostic only; a world where everyone only talks piles all mass on one type',
);

// ---------------------------------------------------------------------------
// M3 CONSISTENCY - the world refuses acts built on beliefs that did not hold
// ---------------------------------------------------------------------------

section('M3 CONSISTENCY');

const intentTotal = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM intents')?.n ?? 0;
const intentRejected =
  one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM intents WHERE accepted = 0')?.n ?? 0;
const rejectionRate = intentTotal > 0 ? intentRejected / intentTotal : NaN;

console.log(
  `rejection_rate          ${f3(rejectionRate)}   ` +
    `(${intentRejected} refused of ${intentTotal} intents)`,
);
console.log(
  '  NOTE: a nonzero rejection rate is HEALTHY. A refusal means an agent acted on a belief\n' +
    '  that did not match the world, which is exactly what separating belief from truth is for.\n' +
    '  Only a very high rate signals a broken world, one where agents cannot act at all.\n' +
    '  A rate of exactly 0 is its own smell: the deciding layer is reading world state instead\n' +
    '  of guessing, so the belief/truth gap is never exercised.',
);

console.log('top_rejections');
const topRejections = all<{ reason: string | null; n: number }>(
  db,
  `SELECT reject_reason AS reason, COUNT(*) AS n FROM intents
    WHERE accepted = 0 GROUP BY reject_reason ORDER BY n DESC LIMIT 5`,
);
if (topRejections.length === 0) console.log('  (none recorded)');
for (const r of topRejections) console.log(`  ${pad(r.n, 5)}x  ${r.reason ?? '(no reason recorded)'}`);

check(
  'rejection_rate',
  'reported, not graded',
  f3(rejectionRate),
  'INCONCLUSIVE',
  intentRejected === 0
    ? 'zero refusals: the belief/truth gap was never exercised in this run'
    : 'nonzero is healthy; only a near-1.0 rate would indicate a broken world',
);

// ---------------------------------------------------------------------------
// M4 CAUSALITY - can every significant act be explained from recorded edges?
// ---------------------------------------------------------------------------

section('M4 CAUSALITY');

const salientActs = salient.filter((e) => e.process === 0);
const withParents = salientActs.filter((e) => (parentsOf.get(e.id) ?? []).length > 0);
const coverage = salientActs.length > 0 ? withParents.length / salientActs.length : NaN;
const orphanRate = Number.isFinite(coverage) ? 1 - coverage : NaN;

console.log(
  `causal_coverage         ${f3(coverage)}   ` +
    `(${withParents.length}/${salientActs.length} salient non-process events have >= 1 recorded parent)`,
);
console.log(
  `orphan_rate             ${f3(orphanRate)}   ` +
    `(${salientActs.length - withParents.length} salient acts with no recorded cause)`,
);
console.log(
  `  ${salient.length - salientActs.length} of the ${salient.length} salient events are world ` +
    'processes (process = 1) and are excluded: a harvest has no motive.',
);

// Longest recorded chain, memoised over the DAG. Recorded edges only, never inferred.
const memo = new Map<string, { len: number; via: string | null; kind: string }>();
const onStack = new Set<string>();
function longest(id: string): { len: number; via: string | null; kind: string } {
  const hit = memo.get(id);
  if (hit) return hit;
  if (onStack.has(id)) return { len: 1, via: null, kind: '' };
  onStack.add(id);
  let best: { len: number; via: string | null; kind: string } = { len: 1, via: null, kind: '' };
  for (const p of parentsOf.get(id) ?? []) {
    if (!byId.has(p.id)) continue;
    const sub = longest(p.id);
    if (sub.len + 1 > best.len) best = { len: sub.len + 1, via: p.id, kind: p.kind };
  }
  onStack.delete(id);
  memo.set(id, best);
  return best;
}

let deepest: EvRow | null = null;
let deepestLen = 0;
for (const e of salient) {
  const l = longest(e.id).len;
  if (l > deepestLen) {
    deepestLen = l;
    deepest = e;
  }
}

console.log(
  `deepest_causal_chain    ${pad(deepestLen, 5)}   events, walking upward from salient events`,
);
if (deepest && deepestLen > 1) {
  const chain: { ev: EvRow; kind: string }[] = [];
  let cur: string | null = deepest.id;
  while (cur) {
    const e = byId.get(cur);
    if (!e) break;
    const node = longest(cur);
    chain.push({ ev: e, kind: node.via ? node.kind : '' });
    cur = node.via;
  }
  const HEAD = 8;
  const TAIL = 4;
  const elided = chain.length - HEAD - TAIL;
  chain.forEach((link, i) => {
    if (elided > 0 && i === HEAD) console.log(`  .. ${elided} link(s) elided ..`);
    if (elided > 0 && i >= HEAD && i < HEAD + elided) return;
    const actor = link.ev.actor_id ? (nameOf.get(link.ev.actor_id) ?? link.ev.actor_id) : '-';
    console.log(
      `  ${i === 0 ? '  ' : '<-'} ${link.ev.id.padEnd(10)} ${link.ev.type.padEnd(20)} ` +
        `d${day(link.ev.tick)} sal ${f3(link.ev.salience)}  ${actor.padEnd(12)}` +
        `${link.kind ? ` [${link.kind}]` : ''}`.trimEnd(),
    );
  });
  const composition = new Map<string, number>();
  for (const link of chain) composition.set(link.ev.type, (composition.get(link.ev.type) ?? 0) + 1);
  console.log(
    `  chain composition: ${[...composition.entries()].map(([t, n]) => `${t} x${n}`).join(', ')}`,
  );
  if (composition.size === 1) {
    console.log(
      '  A chain of one repeated type is a real chain, not a rich one: each act was motivated by\n' +
        '  the memory of the previous act of the same kind. Depth here measures persistence, not plot.',
    );
  }
} else {
  console.log('  (no chain longer than a single event was recorded)');
}

check(
  'causal_coverage',
  '>= 0.950 (aspirational)',
  f3(coverage),
  salientActs.length === 0 ? 'INCONCLUSIVE' : coverage >= 0.95 ? 'PASS' : 'FAIL',
);

// ---------------------------------------------------------------------------
// M5 COST - the ablation baseline
// ---------------------------------------------------------------------------

section('M5 COST');

const llmEnabled = world ? world.llm_enabled === 1 : false;
console.log(`world.llm_enabled       ${pad(llmEnabled ? 1 : 0, 5)}`);
console.log(`llm_calls               ${pad(0, 5)}`);
console.log(
  '  No language model is wired into the decision path. Every act in this run came from the\n' +
    '  deterministic utility engine, so the run is reproducible from (seed, intents) alone and\n' +
    '  the inference cost of the whole run is exactly zero. This is the ABLATION BASELINE: a\n' +
    '  future run with an LLM in the loop has to beat these numbers to justify what it costs.',
);
if (llmEnabled) {
  console.log(
    '  WARNING: llm_enabled = 1, but no call counter exists in the schema. This report cannot\n' +
      '  verify the zero, and says so rather than asserting it.',
  );
}

// ---------------------------------------------------------------------------
// M6 RELATIONSHIPS - the 8 dimensions, and what the world made of them
// ---------------------------------------------------------------------------

section('M6 RELATIONSHIPS');

const relRows = all<{ dims: string }>(db, 'SELECT dims FROM relationships');
const dimStats = new Map<string, { min: number; max: number; sum: number }>();
let familiar = 0;
let affectionate = 0;
for (const r of relRows) {
  const d = pj<Record<string, number>>(r.dims, {});
  for (const dim of REL_DIMS) {
    const v = d[dim] ?? 0;
    const s = dimStats.get(dim);
    if (s) {
      s.min = Math.min(s.min, v);
      s.max = Math.max(s.max, v);
      s.sum += v;
    } else {
      dimStats.set(dim, { min: v, max: v, sum: v });
    }
  }
  if ((d.familiarity ?? 0) > 0.3) familiar++;
  if ((d.affection ?? 0) > 0.4) affectionate++;
}

console.log(`${relRows.length} relationship rows (asymmetric: A's view of B is a row of its own)`);
console.log(`  ${'dim'.padEnd(13)} ${pad('min', 8)} ${pad('mean', 8)} ${pad('max', 8)}`);
for (const dim of REL_DIMS) {
  const s = dimStats.get(dim);
  if (!s) {
    console.log(`  ${dim.padEnd(13)} ${pad('-', 8)} ${pad('-', 8)} ${pad('-', 8)}`);
    continue;
  }
  console.log(
    `  ${dim.padEnd(13)} ${pad(f3(s.min), 8)} ${pad(f3(s.sum / relRows.length), 8)} ${pad(f3(s.max), 8)}`,
  );
}
console.log(
  `familiarity > 0.3       ${pad(familiar, 5)}   (${pct(familiar / Math.max(1, relRows.length))} of rows)`,
);
console.log(
  `affection   > 0.4       ${pad(affectionate, 5)}   (${pct(affectionate / Math.max(1, relRows.length))} of rows)`,
);

console.log('bond transitions (bonds created after tick 0, by kind)');
const transitions = all<{ kind: string; n: number }>(
  db,
  'SELECT kind, COUNT(*) AS n FROM bonds WHERE since > 0 GROUP BY kind ORDER BY n DESC',
);
if (transitions.length === 0) console.log('  (none - every bond in this world is a seeded one)');
for (const tr of transitions) console.log(`  ${tr.kind.padEnd(12)} ${pad(tr.n, 5)}`);
const seededBonds = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM bonds WHERE since = 0')?.n ?? 0;
console.log(`  (${seededBonds} bonds seeded at tick 0, not counted above)`);

// ---------------------------------------------------------------------------
// M7 ECONOMY - does anything actually change hands for money?
// ---------------------------------------------------------------------------
//
// Grain moving by gift and by relief distribution is not an economy. This
// section exists to say, in numbers, whether trade happens at all, who holds
// the stock and the coin, what prices did over the run, and whether the market
// town that was added to give trade a reason is ever visited.

section('M7 ECONOMY');

// --- acts and events -------------------------------------------------------

const TRADE_ACTS = ['buy', 'sell', 'set_price'];
const WATCHED_EVENTS = ['Bought', 'Sold', 'Hoarded', 'PriceChanged'];

const actCount = new Map<string, { ok: number; refused: number }>();
for (const r of all<{ type: string; accepted: number; n: number }>(
  db,
  'SELECT type, accepted, COUNT(*) AS n FROM intents GROUP BY type, accepted',
)) {
  const e = actCount.get(r.type) ?? { ok: 0, refused: 0 };
  if (r.accepted === 1) e.ok += r.n;
  else e.refused += r.n;
  actCount.set(r.type, e);
}
const evCount = new Map<string, number>(
  all<{ type: string; n: number }>(db, 'SELECT type, COUNT(*) AS n FROM events GROUP BY type').map(
    (r) => [r.type, r.n],
  ),
);

console.log('trade acts (intents) and the events they produced');
console.log(
  `  ${'act'.padEnd(12)} ${pad('accepted', 9)} ${pad('refused', 8)}   ${'event'.padEnd(14)} ${pad('emitted', 8)}`,
);
for (const a of TRADE_ACTS) {
  const c = actCount.get(a) ?? { ok: 0, refused: 0 };
  const evName = a === 'buy' ? 'Bought' : a === 'sell' ? 'Sold' : 'PriceChanged';
  console.log(
    `  ${a.padEnd(12)} ${pad(c.ok, 9)} ${pad(c.refused, 8)}   ${evName.padEnd(14)} ${pad(evCount.get(evName) ?? 0, 8)}`,
  );
}
for (const e of WATCHED_EVENTS) {
  if (!evCount.has(e)) {
    console.log(`  event ${e.padEnd(12)} 0 rows - never emitted anywhere in this run`);
  }
}
const tradeOk = TRADE_ACTS.reduce((s, a) => s + (actCount.get(a)?.ok ?? 0), 0);
const allOk = [...actCount.values()].reduce((s, c) => s + c.ok, 0);
console.log(
  `trade_share             ${f3(tradeOk / Math.max(1, allOk))}   ` +
    `(${tradeOk} of ${allOk} accepted acts are buy/sell/set_price)`,
);

// --- goods: how much exists, and who has it --------------------------------

console.log('\ngoods in the world (inventory rows with qty > 0)');
console.log(
  `  ${'good'.padEnd(9)} ${pad('total', 9)} ${pad('holders', 8)} ${pad('richest', 9)} ` +
    `${pad('share', 7)} ${pad('rest', 9)}  top holder`,
);
const invRows = all<{ owner_id: string; good: string; qty: number }>(
  db,
  'SELECT owner_id, good, qty FROM inventory WHERE qty > 0 ORDER BY good, qty DESC',
);
const byGood = new Map<string, { owner: string; qty: number }[]>();
for (const r of invRows) {
  const list = byGood.get(r.good);
  if (list) list.push({ owner: r.owner_id, qty: r.qty });
  else byGood.set(r.good, [{ owner: r.owner_id, qty: r.qty }]);
}
const goodTotal = (holders: { qty: number }[]): number => holders.reduce((s, h) => s + h.qty, 0);
for (const [good, holders] of [...byGood.entries()].sort(
  (a, b) => goodTotal(b[1]) - goodTotal(a[1]),
)) {
  const total = goodTotal(holders);
  const top = holders[0];
  const who = nameOf.get(top.owner) ?? top.owner;
  console.log(
    `  ${good.padEnd(9)} ${pad(f3(total), 9)} ${pad(holders.length, 8)} ${pad(f3(top.qty), 9)} ` +
      `${pad(pct(top.qty / Math.max(1e-9, total)), 7)} ${pad(f3(total - top.qty), 9)}  ${who}`,
  );
}
if (byGood.size === 0) console.log('  (no inventory recorded)');

// --- coin ------------------------------------------------------------------

const purses = all<{ id: string; name: string; coin: number }>(
  db,
  'SELECT id, name, coin FROM characters WHERE alive = 1 ORDER BY coin DESC',
);
const coinTotal = purses.reduce((s, p) => s + p.coin, 0);
const top3 = purses.slice(0, 3);
const top3Coin = top3.reduce((s, p) => s + p.coin, 0);
console.log(
  `\ncoin_total              ${pad(f3(coinTotal), 9)}   across ${purses.length} living characters ` +
    `(mean ${f3(coinTotal / Math.max(1, purses.length))})`,
);
console.log(
  `coin_top3_share         ${pad(pct(top3Coin / Math.max(1e-9, coinTotal)), 9)}   ` +
    top3.map((p) => `${p.name} ${f3(p.coin)}`).join(', '),
);
const broke = purses.filter((p) => p.coin < 8).length;
console.log(
  `  ${broke} of ${purses.length} hold less than 8 coin, which is the threshold below which\n` +
    '  driftNeeds raises the coin need instead of letting it decay.',
);

// --- price history ---------------------------------------------------------
//
// The prices table keeps only the current value and the seeded reference, so
// the path between them is reconstructed from the events that recorded each
// move. setPrice never rewrites `reference`, so reference IS the opening price.

console.log('\nprice history per place and good (open = seeded reference, close = current)');
type PriceRow = { place_id: string; good: string; price: number; reference: number };
const priceNow = all<PriceRow>(
  db,
  'SELECT place_id, good, price, reference FROM prices ORDER BY place_id, good',
);
const moves = new Map<string, number[]>();
for (const e of all<{ place_id: string | null; payload: string; text_params: string }>(
  db,
  "SELECT place_id, payload, text_params FROM events WHERE type IN ('PriceChanged','PriceDrift') ORDER BY tick",
)) {
  const p = pj<{ good?: string; to?: number }>(e.payload, {});
  const tp = pj<{ good?: string; price?: number }>(e.text_params, {});
  const good = String(p.good ?? tp.good ?? '').replace(/^good\./, '');
  const to = typeof p.to === 'number' ? p.to : typeof tp.price === 'number' ? tp.price : null;
  if (!e.place_id || good === '' || to === null) continue;
  const key = `${e.place_id}|${good}`;
  const list = moves.get(key);
  if (list) list.push(to);
  else moves.set(key, [to]);
}
console.log(
  `  ${'place'.padEnd(12)} ${'good'.padEnd(8)} ${pad('open', 7)} ${pad('close', 7)} ${pad('min', 7)} ` +
    `${pad('max', 7)} ${pad('moves', 6)}`,
);
let frozen = 0;
for (const r of priceNow) {
  const seen = moves.get(`${r.place_id}|${r.good}`) ?? [];
  const series = [r.reference, ...seen, r.price];
  if (seen.length === 0) frozen++;
  console.log(
    `  ${r.place_id.padEnd(12)} ${r.good.padEnd(8)} ${pad(f3(r.reference), 7)} ${pad(f3(r.price), 7)} ` +
      `${pad(f3(Math.min(...series)), 7)} ${pad(f3(Math.max(...series)), 7)} ${pad(seen.length, 6)}`,
  );
}
console.log(
  `  ${frozen} of ${priceNow.length} price rows never moved. A good at a place with no owner cannot:\n` +
    '  PriceDrift skips ownerless places and set_price requires being the owner, so those prices\n' +
    '  are pinned to the seed for the whole run.',
);

// --- the market town -------------------------------------------------------

const TOWN = 'pl_town';
const town = one<{ name: string; kind: string; region: string; owner_id: string | null }>(
  db,
  'SELECT name, kind, region, owner_id FROM places WHERE id = ?',
  TOWN,
);
if (!town) {
  console.log(`\n${TOWN} does not exist in this world.`);
} else {
  const arrivals = all<{ actor_id: string | null }>(
    db,
    "SELECT actor_id FROM events WHERE type = 'Moved' AND place_id = ?",
    TOWN,
  );
  const visitors = new Set(arrivals.map((a) => a.actor_id).filter((a): a is string => a !== null));
  const tradesThere = all<{ actor_id: string | null; type: string }>(
    db,
    "SELECT actor_id, type FROM events WHERE place_id = ? AND type IN ('Bought','Sold')",
    TOWN,
  );
  const traders = new Set(tradesThere.map((x) => x.actor_id).filter((x): x is string => x !== null));
  const proposed =
    one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM intents WHERE type = 'move' AND params LIKE ?",
      `%${TOWN}%`,
    )?.n ?? 0;

  console.log(`\n${town.name} (${TOWN}, kind ${town.kind}, region ${town.region}, owner ${town.owner_id ?? 'none'})`);
  console.log(`  characters who ever arrived   ${pad(visitors.size, 5)}   (${arrivals.length} arrivals in total)`);
  console.log(`  characters who traded there   ${pad(traders.size, 5)}   (${tradesThere.length} buys and sells)`);
  console.log(`  move intents naming it        ${pad(proposed, 5)}`);
  if (visitors.size === 0) {
    console.log(
      '  Nobody went. Better prices in a place nobody reaches are not a market, they are scenery.',
    );
  }
  check(
    'town_visited',
    '>= 1 character',
    String(visitors.size),
    visitors.size >= 1 ? 'PASS' : 'FAIL',
    visitors.size === 0
      ? 'the town was added to give trade a reason and was never once entered'
      : '',
  );
  check('town_traded', '>= 1 character', String(traders.size), traders.size >= 1 ? 'PASS' : 'FAIL');
}

// --- who could trade, standing where they stand ----------------------------
//
// A snapshot at the final tick, not a history: the schema keeps only current
// needs and current position. It still shows whether the gates in the buy and
// sell candidates can be open at all.

const gateChars = all<{ id: string; place_id: string; coin: number; needs: string }>(
  db,
  'SELECT id, place_id, coin, needs FROM characters WHERE alive = 1',
);
const priceAt = new Map<string, number>(priceNow.map((r) => [`${r.place_id}|${r.good}`, r.price]));
const heldBy = new Map<string, { good: string; qty: number }[]>();
for (const r of invRows) {
  const list = heldBy.get(r.owner_id);
  if (list) list.push({ good: r.good, qty: r.qty });
  else heldBy.set(r.owner_id, [{ good: r.good, qty: r.qty }]);
}
let hungryEnough = 0;
let coinNeedy = 0;
let couldBuyHere = 0;
let couldSellHere = 0;
let holdsSurplus = 0;
let surplusUnpriced = 0;
for (const c of gateChars) {
  const n = pj<Record<string, number>>(c.needs, {});
  const hunger = n.hunger ?? 0;
  const coinNeed = n.coin ?? 0;
  if (hunger > 0.3) hungryEnough++;
  if (coinNeed > 0.3) coinNeedy++;
  for (const food of ['bread', 'grain']) {
    const p = priceAt.get(`${c.place_id}|${food}`);
    if (p !== undefined && hunger > 0.3 && c.coin >= p) {
      couldBuyHere++;
      break;
    }
  }
  const surplus = (heldBy.get(c.id) ?? []).filter((h) => h.qty >= 2);
  const sellable = surplus.filter((h) => priceAt.has(`${c.place_id}|${h.good}`));
  if (surplus.length > 0) holdsSurplus++;
  if (surplus.length > 0 && sellable.length === 0) surplusUnpriced++;
  if (sellable.length > 0 && coinNeed > 0.3) couldSellHere++;
}
console.log('\ntrade gates at the final tick (snapshot, not a history)');
console.log(`  hunger > 0.3 (the buy gate)                     ${pad(hungryEnough, 5)} of ${gateChars.length}`);
console.log(`  coin need > 0.3 (the sell gate)                 ${pad(coinNeedy, 5)} of ${gateChars.length}`);
console.log(`  holds 2+ of some good                           ${pad(holdsSurplus, 5)} of ${gateChars.length}`);
console.log(`  holds a surplus that is priced NOWHERE they`);
console.log(`    are standing                                  ${pad(surplusUnpriced, 5)} of ${gateChars.length}`);
console.log(`  hungry, standing where food is priced, and`);
console.log(`    holding the price in coin                     ${pad(couldBuyHere, 5)} of ${gateChars.length}`);
console.log(`  surplus priced where they stand AND coin`);
console.log(`    need > 0.3 (both halves of the sell gate)     ${pad(couldSellHere, 5)} of ${gateChars.length}`);

check(
  'trade_share',
  'no numeric target',
  f3(tradeOk / Math.max(1, allOk)),
  'INCONCLUSIVE',
  'diagnostic; a world where goods move only by gift and relief has no economy to speak of',
);

// --- every refusal, by reason ----------------------------------------------
//
// M3 shows the top five. Here the tail matters: a behaviour that never happens
// usually has a refusal sitting under it, and a behaviour with NO refusals at
// all was never proposed in the first place - which points at scoring, not
// at the rules.

console.log('\nrefused intents by reason (full list)');
const allRejections = all<{ type: string; reason: string | null; n: number }>(
  db,
  `SELECT type, reject_reason AS reason, COUNT(*) AS n FROM intents
    WHERE accepted = 0 GROUP BY type, reject_reason ORDER BY n DESC`,
);
if (allRejections.length === 0) console.log('  (none recorded)');
for (const r of allRejections) {
  console.log(`  ${pad(r.n, 5)}x  ${r.type.padEnd(14)} ${r.reason ?? '(no reason recorded)'}`);
}
const neverRefused = TRADE_ACTS.filter((a) => (actCount.get(a)?.refused ?? 0) === 0);
if (neverRefused.length > 0) {
  console.log(
    `  never refused once: ${neverRefused.join(', ')}. Where such an act is also rare, the world is\n` +
      '  not blocking it - it is never being proposed, so the cause is in scoring, not in the rules.',
  );
}

// ---------------------------------------------------------------------------
// FALSIFICATION
// ---------------------------------------------------------------------------

section('FALSIFICATION');

for (const c of checks) {
  console.log(
    `  ${c.verdict.padEnd(13)} ${c.name.padEnd(23)} target ${c.target.padEnd(23)} actual ${c.actual}`,
  );
  if (c.note) console.log(`  ${' '.repeat(13)} ^ ${c.note}`);
}

const passed = checks.filter((c) => c.verdict === 'PASS').length;
const failed = checks.filter((c) => c.verdict === 'FAIL').length;
const unknown = checks.filter((c) => c.verdict === 'INCONCLUSIVE').length;
console.log(
  `\n  ${passed} PASS  ${failed} FAIL  ${unknown} INCONCLUSIVE  of ${checks.length} criteria`,
);
if (failed > 0) {
  console.log('  A FAIL is a result, not a fault in the measurement. The targets do not move.');
}

db.close();
