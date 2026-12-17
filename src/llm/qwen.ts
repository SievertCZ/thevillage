// QWEN - THE VILLAGE'S TONGUE, NEVER ITS HANDS.
//
// The law (docs/qwen-minds.md): World owns reality. The local model is allowed
// four verbs - to CLOTHE facts in words, to RETELL them with a teller's bias,
// to PROPOSE, and to PLAY a mind through the same external door Noir uses. It
// is never allowed to decide what physically happened, and nothing in this
// file may touch world.rng, the tick, or any truth table.
//
// Everything here degrades to silence: no QWEN_BASE_URL, a timeout, a bad
// answer - the world keeps speaking in its template sentences and nobody
// notices a missing muse. The GPU sleeping must never stop the village.
//
// Endpoint: any OpenAI-compatible /v1/chat/completions (Ollama, LM Studio,
// vLLM). Env: QWEN_BASE_URL, QWEN_MODEL (default qwen2.5), QWEN_TIMEOUT_MS.

import { all, one, run, type DB } from '../core/db.ts';

export function qwenConfigured(): boolean {
  return Boolean(process.env.QWEN_BASE_URL);
}

export async function qwenChat(
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string | null> {
  if (!qwenConfigured()) return null;
  const base = String(process.env.QWEN_BASE_URL).replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.QWEN_MODEL || 'qwen2.5',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        max_tokens: opts.maxTokens ?? 120,
        temperature: opts.temperature ?? 0.8,
        stream: false,
      }),
      signal: AbortSignal.timeout(Number(process.env.QWEN_TIMEOUT_MS || 8000)),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = j.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null; // silence, by design
  }
}

/**
 * The fact guard. A muse may decorate; it may not invent people. If the text
 * names any character who was not in the material, the whole line is refused
 * and the template stands. Numbers are cheap to hallucinate too, so a line
 * with digits the material never contained is refused the same way.
 */
export function guardedLine(
  text: string | null,
  material: string,
  forbiddenNames: string[],
): string | null {
  if (!text) return null;
  const line = text.replace(/^["'„“]+|["'„“]+$/g, '').trim();
  if (!line || line.length > 400) return null;
  for (const name of forbiddenNames) {
    if (name && !material.includes(name) && line.includes(name)) return null;
  }
  for (const num of line.match(/\d+/g) ?? []) {
    if (!material.includes(num)) return null;
  }
  return line;
}

/** Every living name NOT in this scene - the guard's blacklist. */
function namesOutside(db: DB, insideIds: string[]): string[] {
  const marks = insideIds.map(() => '?').join(',') || "''";
  return all<{ name: string }>(
    db, `SELECT name FROM characters WHERE alive = 1 AND id NOT IN (${marks})`, ...insideIds,
  ).map((r) => r.name);
}

// ---------------------------------------------------------------------------
// Verb 1: the tongue - undelivered speech gets a voice
// ---------------------------------------------------------------------------

/**
 * Rewrites template speech into one sentence in the speaker's own mouth,
 * BEFORE the listener reads it. The decision to speak, to whom, and in what
 * register was the world's; only the wording is the muse's. Misses the window?
 * The template stands, and that is fine.
 */
export async function breatheIntoSpeech(db: DB, locale: string): Promise<number> {
  if (!qwenConfigured()) return 0;
  const rows = all<{
    id: string; from_id: string; to_id: string; text: string; register: string;
    speaker: string; nature: string; listener: string;
  }>(
    db,
    `SELECT m.id, m.from_id, m.to_id, m.text, m.register,
            s.name AS speaker, s.nature, l.name AS listener
       FROM messages m
       JOIN characters s ON s.id = m.from_id
       JOIN characters l ON l.id = m.to_id
      WHERE m.delivered = 0 AND m.spoken = 0 AND LENGTH(m.text) > 0
      ORDER BY m.sent_tick DESC LIMIT 3`,
  );
  let done = 0;
  for (const m of rows) {
    const rel = one<{ dims: string }>(
      db, 'SELECT dims FROM relationships WHERE from_id = ? AND to_id = ?', m.from_id, m.to_id,
    );
    const memories = all<{ text_key: string }>(
      db, 'SELECT text_key FROM memories WHERE character_id = ? ORDER BY created_tick DESC LIMIT 3', m.from_id,
    ).map((r) => r.text_key).join(', ');
    const material = `${m.speaker} (${m.nature}) říká ${m.listener}: "${m.text}" [tón: ${m.register}; vztah: ${rel?.dims ?? '{}'}; nedávné vzpomínky: ${memories}]`;
    const out = await qwenChat(
      locale === 'cs'
        ? 'Jsi hlas vesničana ve středověké české vesnici. Přepiš zadanou repliku do JEDNÉ přirozené české věty v ústech mluvčího. Zachovej smysl a tón. Žádná jména ani fakta navíc. Odpověz jen tou větou.'
        : 'You are the voice of a villager in a small medieval village. Rewrite the given line into ONE natural sentence in the speaker\'s own mouth. Keep the meaning and tone. No new names or facts. Answer with the sentence only.',
      material,
      { maxTokens: 80, temperature: 0.9 },
    );
    const line = guardedLine(out, material, namesOutside(db, [m.from_id, m.to_id]));
    if (line && line !== m.text) {
      run(db, 'UPDATE messages SET text = ? WHERE id = ? AND delivered = 0', line, m.id);
      done += 1;
    }
    // Spoken or not, do not chew the same row every pass.
    run(db, 'UPDATE messages SET spoken = 1 WHERE id = ?', m.id);
  }
  return done;
}

// ---------------------------------------------------------------------------
// Verb 2: the retelling - one fact, another mouth
// ---------------------------------------------------------------------------

export function ensureRumourTable(db: DB): void {
  db.exec(`CREATE TABLE IF NOT EXISTS rumours (
    id        TEXT PRIMARY KEY,
    event_id  TEXT NOT NULL UNIQUE,
    teller_id TEXT NOT NULL,
    text      TEXT NOT NULL,
    tick      INTEGER NOT NULL
  )`);
}

/**
 * Takes the loudest recent public event that has no retelling yet, hands it
 * to a witness with a disposition, and stores how THAT person tells it. The
 * rumour is a belief-layer artifact: it can be unfair, it cannot add facts.
 */
export async function spinARumour(db: DB, locale: string): Promise<boolean> {
  if (!qwenConfigured()) return false;
  ensureRumourTable(db);
  const tick = one<{ tick: number }>(db, 'SELECT tick FROM world WHERE id = 1')?.tick ?? 0;
  const ev = one<{ id: string; type: string; place_id: string; actor_id: string; text_key: string; text_params: string; tick: number }>(
    db,
    `SELECT e.id, e.type, e.place_id, e.actor_id, e.text_key, e.text_params, e.tick
       FROM events e LEFT JOIN rumours r ON r.event_id = e.id
      WHERE e.visibility = 'public' AND e.salience >= 0.6 AND e.tick > ? AND r.id IS NULL
      ORDER BY e.salience DESC, e.tick DESC LIMIT 1`,
    tick - 16,
  );
  if (!ev) return false;
  // The teller: somebody standing there who is not the actor. Deterministic
  // pick (lowest id) - the LLM layer never touches world.rng.
  const teller = one<{ id: string; name: string; nature: string }>(
    db,
    `SELECT id, name, nature FROM characters
      WHERE alive = 1 AND place_id = ? AND id != COALESCE(?, '')
      ORDER BY id LIMIT 1`,
    ev.place_id, ev.actor_id,
  );
  if (!teller) return false;
  const material = `Událost: [${ev.type}] klíč=${ev.text_key} údaje=${ev.text_params}. Vypravěč: ${teller.name}, povaha ${teller.nature}.`;
  const out = await qwenChat(
    locale === 'cs'
      ? 'Jsi vesnický drbna/vypravěč. Převyprávěj událost JEDNOU českou větou tak, jak by ji podle své povahy vyprávěl vypravěč - smí přibarvit tón, NESMÍ přidat žádné jméno, číslo ani fakt. Začni třeba „Prý". Odpověz jen tou větou.'
      : 'You are a village gossip. Retell the event in ONE sentence with the teller\'s bias. No new names, numbers or facts. Answer with the sentence only.',
    material,
    { maxTokens: 80, temperature: 0.95 },
  );
  const line = guardedLine(out, material, namesOutside(db, [teller.id, ev.actor_id].filter(Boolean) as string[]));
  if (!line) return false;
  run(
    db, 'INSERT OR IGNORE INTO rumours (id, event_id, teller_id, text, tick) VALUES (?, ?, ?, ?, ?)',
    `rum_${ev.id}`, ev.id, teller.id, line, tick,
  );
  return true;
}

// ---------------------------------------------------------------------------
// Verb 3: the chronicler - facts in, a paragraph out
// ---------------------------------------------------------------------------

/**
 * A written paragraph over pre-selected, pre-rendered facts. The server picks
 * and orders the entries; the muse only writes. Any name or number the
 * material does not contain kills the paragraph and the plain list stands.
 */
export async function chronicleProse(
  db: DB, entries: string[], locale: string,
): Promise<string | null> {
  if (!qwenConfigured() || entries.length === 0) return null;
  const material = entries.join('\n');
  const out = await qwenChat(
    locale === 'cs'
      ? 'Jsi písmák vedoucí kroniku středověké vesnice. Z uvedených záznamů napiš JEDEN souvislý odstavec (3-6 vět) česky, věcně a s tichou účastí. Nesmíš přidat žádné jméno, číslo ani událost, která v záznamech není.'
      : 'You keep a medieval village chronicle. Write ONE paragraph (3-6 sentences) from the entries. Add no name, number or event the entries do not contain.',
    material,
    { maxTokens: 260, temperature: 0.7 },
  );
  return guardedLine(out, material, namesOutside(db, []));
}
