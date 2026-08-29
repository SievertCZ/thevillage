// QWEN-SOULS - VILLAGERS WHOSE DECISIONS COME FROM THE LOCAL MODEL.
//
//   node scripts/qwen-souls.ts                # default three souls
//   node scripts/qwen-souls.ts --interval 45  # seconds between decisions
//
// Verb 4 of docs/qwen-minds.md. Each soul walks in through the SAME door as
// Noir and every human player: /api/join with mind:'external', then the
// observe -> decide -> act loop over plain HTTP. The world validates every
// act exactly as it would a player's - a soul cannot cheat, cannot see
// through the belief wall, cannot touch truth. It can only WANT things,
// which is the entire point: a miser who fears storms, a widow who talks
// too much, a young tough who cannot let an insult lie.
//
// The world stays deterministic: external minds are inputs to it, like
// players are. This process can die at any moment and the village goes on.
//
// Persona cards + session tokens persist in data/souls.json so a restart
// resumes the same bodies instead of birthing a new trio every time.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnv } from '../src/core/env.ts';
import { qwenChat, qwenConfigured } from '../src/llm/qwen.ts';

loadEnv();

const args = process.argv.slice(2);
const value = (n: string, fallback: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = (process.env.WORLD_BASE_URL || `http://localhost:${value('port', '8787')}`).replace(/\/$/, '');
const INTERVAL_MS = Number(value('interval', '45')) * 1000;
const SOULS_FILE = 'data/souls.json';

if (!qwenConfigured()) {
  console.error('QWEN_BASE_URL is not set - souls have no mind to think with.');
  process.exit(1);
}

type Soul = { name: string; gender: string; card: string; token?: string; characterId?: string };

const DEFAULT_SOULS: Soul[] = [
  {
    name: 'Vendel', gender: 'm',
    card: 'Lakomý starší mlynářský pacholek. Šetří každou minci, bojí se bouřky a rychtáře. Pracuje tvrdě, půjčuje nerad, uraženě si pamatuje každou křivdu. Mluví úsečně.',
  },
  {
    name: 'Bohdana', gender: 'f',
    card: 'Vdova, co mluví za celou náves. Vřelá, zvědavá, roznáší, co slyší, a přikrášluje. Pomůže hladovému, ale chce za to vděk. Hledá společnost, možná i lásku.',
  },
  {
    name: 'Ctirad', gender: 'm',
    card: 'Mladý horkokrevný nádeník. Urážku nenechá ležet, po pivu je statečnější než střízlivý. Sní o vlastní dílně, nemá na ni. Věrný kamarádům, nebezpečný nepřátelům.',
  },
];

function loadSouls(): Soul[] {
  if (existsSync(SOULS_FILE)) return JSON.parse(readFileSync(SOULS_FILE, 'utf8'));
  return DEFAULT_SOULS;
}
function saveSouls(souls: Soul[]): void {
  mkdirSync('data', { recursive: true });
  writeFileSync(SOULS_FILE, JSON.stringify(souls, null, 2));
}

async function api(path: string, body?: unknown, token?: string): Promise<Record<string, unknown>> {
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { 'x-world-token': token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function embody(soul: Soul): Promise<boolean> {
  if (soul.token) {
    const me = await api('/api/me', undefined, soul.token);
    if (me && !me.error) return true;
    soul.token = undefined;
  }
  const joined = await api('/api/join', { name: soul.name, gender: soul.gender, mind: 'external', locale: 'cs' });
  if (typeof joined.token !== 'string') {
    console.error(`  ${soul.name}: join refused -`, joined.error ?? joined);
    return false;
  }
  soul.token = joined.token;
  soul.characterId = String(joined.characterId ?? '');
  console.log(`  ${soul.name} vstoupil(a) do vesnice.`);
  return true;
}

/** One decision: what the soul sees -> one JSON act, validated by the world. */
async function live(soul: Soul): Promise<void> {
  if (!soul.token && !(await embody(soul))) return;
  const o = await api('/api/observe?locale=cs', undefined, soul.token);
  if (o.error) { soul.token = undefined; return; }

  const acts = (o.available as { type: string; params: string[] }[] | undefined) ?? [];
  const summary = {
    misto: (o.place as { name?: string })?.name,
    lide: ((o.present as { id: string; name: string; marks?: string[] }[]) ?? [])
      .map((p) => ({ id: p.id, jmeno: p.name, stopy: p.marks })),
    dění: ((o.events as { text?: { key?: string } }[]) ?? []).slice(-6),
    tobě: o.toward,
    slyšíš: o.heard,
    útok: o.underAttack ?? null,
    já: { potřeby: (o.self as { needs?: unknown })?.needs, batoh: (o.self as { inventory?: unknown })?.inventory },
  };

  const out = await qwenChat(
    `Jsi ${soul.name}, obyvatel(ka) středověké české vesnice. ${soul.card}\n` +
      'Rozhodni JEDEN čin z nabídky. Odpověz POUZE JSON objektem {"type": "...", "params": {...}} ' +
      'kde type je z dovolených akcí a params jen jejich parametry (id postav/míst přesně z pozorování). ' +
      'Pokud mluvíš (speak), dej params.text jednu českou větu v duchu své povahy. Žádný jiný text kolem.',
    `Dovolené akce: ${JSON.stringify(acts)}\nPozorování: ${JSON.stringify(summary)}`,
    { maxTokens: 160, temperature: 0.9 },
  );
  if (!out) return;

  let act: { type?: string; params?: Record<string, unknown> };
  try {
    act = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
  } catch { return; }
  if (!act.type || !acts.some((a) => a.type === act.type)) return;

  const res = await api('/api/act', { type: act.type, params: act.params ?? {}, locale: 'cs' }, soul.token);
  const line = res.error ? `✗ ${res.error}` : '✓';
  console.log(`  ${soul.name}: ${act.type} ${line}`);
}

const souls = loadSouls();
console.log(`Qwen-souls: ${souls.map((s) => s.name).join(', ')} @ ${BASE}, každých ${INTERVAL_MS / 1000}s.`);
(async () => {
  for (const s of souls) await embody(s);
  saveSouls(souls);
  setInterval(async () => {
    for (const s of souls) {
      await live(s).catch(() => {});
    }
    saveSouls(souls);
  }, INTERVAL_MS);
})();
