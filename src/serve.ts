// Entry point for the playable world.
//
//   npm start
//   node src/serve.ts --port 8787 --phase 8 --locale cs --fresh

import { existsSync, rmSync } from 'node:fs';
import { loadEnv } from './core/env.ts';
import { loadSecrets } from './core/vault.ts';
import { one, openDb, openAccountsDb } from './core/db.ts';
import { isLocale } from './i18n/index.ts';
import type { Locale } from './core/types.ts';
import { seedVillage, SEED_DEFAULT } from './seed/village.ts';
import { DEFAULT_PACE, PACES, paceSeconds } from './world/clock.ts';
import { startServer } from './adapter/server.ts';
import { breatheIntoSpeech, qwenConfigured, spinARumour } from './llm/qwen.ts';

loadEnv();
await loadSecrets();

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const value = (n: string, fallback: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DB_PATH = value('db', 'data/world.sqlite');
const PORT = Number(value('port', '8787'));
/**
 * WHICH INTERFACE THE WORLD ANSWERS ON.
 *
 * Loopback, unless somebody asks for more in so many words. The process used
 * to bind 0.0.0.0, so a laptop on a café network served the entire village -
 * perception, the causal log, the event stream - to everyone else on that
 * network, and every defect in the adapter was a remote one. Nothing about the
 * normal way of playing needs that: the browser is on this machine, and the
 * Herd proxy in front of http://thevillage.test/ speaks to 127.0.0.1.
 *
 * `--public` opens it to every interface and `--host <addr>` names one in
 * particular (and wins, being the more specific of the two); both say so on the
 * way up, because a world reachable from the network should never be a thing
 * you find out by accident. Note `0.0.0.0` is IPv4 only - `--host ::` is the
 * way to answer on both families.
 */
const HOST = value('host', flag('public') ? '0.0.0.0' : '127.0.0.1');
/**
 * Believe `x-forwarded-for`. Only meaningful with a reverse proxy in front
 * (Herd's nginx sets it), and off by default because without one the header is
 * just something the caller typed - and the rate limiter would then be counting
 * a number the attacker chooses. See `sourceOf` in the adapter.
 */
const TRUST_PROXY = flag('trust-proxy');
/**
 * How fast the world runs. `--pace real|brisk|fast|demo`, or a raw number of
 * real seconds per phase. Four phases make a world day.
 *
 * The default is deliberately unhurried. This is a game of five-minute visits,
 * not a screensaver: at eight seconds a phase you cannot finish reading a
 * scene before it changes.
 */
const PHASE_SECONDS = paceSeconds(value('pace', value('phase', DEFAULT_PACE)));
const localeArg = value('locale', 'en');
const LOCALE: Locale = isLocale(localeArg) ? localeArg : 'en';

if (flag('fresh')) {
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
}

// The world may be wiped and reseeded freely; accounts live elsewhere and are
// never touched by --fresh.
const accounts = openAccountsDb(value('accounts', 'data/accounts.sqlite'));
const db = openDb(DB_PATH);
if (!one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM characters')?.n) {
  seedVillage(db, Number(value('seed', String(SEED_DEFAULT))), LOCALE, {
    phaseSeconds: PHASE_SECONDS,
    epochMs: Date.now(),
  });
  console.log('Seeded "The Living Village".');
} else {
  // Re-pacing an existing world: keep its position in time, move the anchor.
  const w = one<{ tick: number }>(db, 'SELECT tick FROM world WHERE id = 1');
  db.prepare('UPDATE world SET phase_seconds = ?, epoch_ms = ? WHERE id = 1').run(
    PHASE_SECONDS,
    Date.now() - (w ? w.tick : 0) * PHASE_SECONDS * 1000,
  );
}

const pace = PACES.find((p) => p.phaseSeconds === PHASE_SECONDS);
const day = (PHASE_SECONDS * 4) / 3600;
console.log(
  `  Pace: one phase every ${PHASE_SECONDS}s - a world day takes ${day.toFixed(1)}h of real time.` +
    (pace ? `\n  ${pace.note}` : ''),
);

// THE MUSE'S OWN CLOCK. Qwen decorates speech and spins rumours OFF the world
// tick, on wall-clock intervals, so a slow GPU can never stall a phase. Both
// verbs write only presentation-layer rows (messages.text, rumours); the
// deterministic core never sees them. No QWEN_BASE_URL = no timers at all.
if (qwenConfigured()) {
  console.log('  Qwen: the village has a tongue (speech + rumours).');
  setInterval(() => { breatheIntoSpeech(db, LOCALE).catch(() => {}); }, 20_000);
  setInterval(() => { spinARumour(db, LOCALE).catch(() => {}); }, 60_000);
}

startServer(db, {
  port: PORT,
  host: HOST,
  trustProxy: TRUST_PROXY,
  phaseMs: PHASE_SECONDS * 1000,
  locale: LOCALE,
  accounts,
  // --dev adds a button that pushes world time forward by hand. Waiting an
  // hour for the next phase while testing is not patience, it is a stopped
  // afternoon.
  dev: flag('dev'),
});
