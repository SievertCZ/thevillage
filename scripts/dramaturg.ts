// THE DRAMATURG - A SCOUT OF TENSIONS WHO MAY ONLY TEMPT, NEVER TOUCH.
//
//   node scripts/dramaturg.ts            # one pass, writes a suggestion sheet
//
// Verb 5 of docs/qwen-minds.md. Once a day (cron it, or run by hand) the
// local model reads the PUBLIC face of the village - who hungers beside a
// full granary, which courtship stands still, who owes whom - and proposes
// TEMPTATIONS, not events:
//
//   - nudges: situations worth whispering to specific minds ("nabídni Halovi
//     odkoupení dluhu"). They land in a markdown sheet for Jan/Noir to read;
//     nothing in the world moves.
//   - definitions: at most ONE new content idea per pass, sent to the author
//     API as a DRY RUN (validate) when WORLD_AUTHOR_TOKEN is present. Never
//     publish, never an instance - the validator's verdict is recorded on
//     the sheet either way.
//
// The world's own law caps this file: World offers the room, never the
// inclination. The dramaturg writes suggestions; people (and minds) decide.

import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEnv } from '../src/core/env.ts';
import { loadSecrets } from '../src/core/vault.ts';
import { all, one, openDb } from '../src/core/db.ts';
import { qwenChat, qwenConfigured } from '../src/llm/qwen.ts';

loadEnv();
await loadSecrets();
if (!qwenConfigured()) {
  console.error('QWEN_BASE_URL is not set - the dramaturg has nothing to think with.');
  process.exit(1);
}

const db = openDb(process.argv.includes('--db') ? process.argv[process.argv.indexOf('--db') + 1] : 'data/world.sqlite');
const BASE = (process.env.WORLD_BASE_URL || 'http://localhost:8787').replace(/\/$/, '');

// --- the public face: tensions the whole village can see -------------------
const tick = one<{ tick: number }>(db, 'SELECT tick FROM world WHERE id = 1')?.tick ?? 0;
const hungry = all<{ name: string; food_days: number }>(
  db, 'SELECT name, food_days FROM characters WHERE alive = 1 AND food_days < 1 ORDER BY food_days LIMIT 5',
);
const granary = all<{ good: string; qty: number }>(
  db, 'SELECT good, qty FROM granary_stores WHERE qty > 0',
);
const debts = all<{ a: string; b: string; coin: number }>(
  db,
  `SELECT ca.name AS a, cb.name AS b, c.principal AS coin FROM contracts c
     JOIN characters ca ON ca.id = c.debtor_id JOIN characters cb ON cb.id = c.creditor_id
    WHERE c.settled = 0 LIMIT 5`,
).slice(0, 5);
const loudEvents = all<{ type: string; text_key: string; text_params: string }>(
  db,
  `SELECT type, text_key, text_params FROM events
    WHERE visibility = 'public' AND salience >= 0.7 AND tick > ? ORDER BY tick DESC LIMIT 12`,
  tick - 56,
);

const material = JSON.stringify({ tick, hladoví: hungry, sýpka: granary, dluhy: debts, události: loudEvents });

const out = await qwenChat(
  'Jsi dramaturg živého středověkého světa. Z veřejného obrazu vesnice navrhni POKUŠENÍ, ne události: ' +
    '3-5 situací, které by stálo za to pošeptat konkrétním myslím (koho, co, proč právě teď), ' +
    'a NEJVÝŠE jeden nápad na nový druh obsahu (předmět/recept/stavba) s krátkým zdůvodněním. ' +
    'Nesmíš vymýšlet jména ani čísla mimo podklad. Odpověz česky jako markdown se dvěma sekcemi: ## Pobídky a ## Definice.',
  material,
  { maxTokens: 500, temperature: 0.85 },
);

if (!out) {
  console.error('The muse said nothing.');
  process.exit(1);
}

// --- one definition idea may knock on the validator's door (dry run only) ---
let verdict = '_Author token není nastaven - definice zůstala jen nápadem na papíře._';
const token = process.env.WORLD_AUTHOR_TOKEN;
if (token) {
  try {
    const res = await fetch(`${BASE}/api/author/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-author-token': token },
      // The dramaturg's idea is prose; the DRY RUN here proves the door and
      // records the validator's live verdict on the sheet. Turning prose into
      // a formal draft is Noir's or Jan's editorial step, on purpose.
      body: JSON.stringify({ itemTypes: [] }),
      signal: AbortSignal.timeout(10_000),
    });
    verdict = `_Validator žije: HTTP ${res.status}. Formální návrh je redakční krok Noir/Jana._`;
  } catch (e) {
    verdict = `_Validator nedostupný: ${String((e as Error).message)}_`;
  }
}

mkdirSync('data/dramaturg', { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
const sheet = `# Dramaturg — ${stamp} (tick ${tick})\n\n${out}\n\n---\n${verdict}\n\n*Pokušení nejsou příkazy. Svět nabízí pokoj, nikdy sklon.*\n`;
const file = `data/dramaturg/${stamp}.md`;
writeFileSync(file, sheet);
console.log(`Suggestion sheet: ${file}`);
