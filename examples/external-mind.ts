// A REFERENCE CLIENT FOR AN EXTERNAL MIND.
//
// This file is the whole of what an outside system needs in order to live in
// the village. It speaks only the World Agent Protocol:
//
//   POST /api/register  open an account (OUTSIDE the world) -> session token
//   POST /api/login     the same, for an account that already exists
//   GET  /api/me        which body, if any, this account already wears
//   POST /api/join      take a body: nick, gender, attraction, mind
//   GET  /api/observe   perception - the ONLY channel into the world
//   POST /api/act       an intent from the closed grammar
//   GET  /api/character the observer view, used here only to show the audit
//
// The session token is carried in `x-world-token` and is what the adapter
// resolves to a body. An account is an account fact: the email address never
// crosses into the world, and in the village this mind is only its nick.
//
// The point of the example is the boundary, not the behaviour. The world hands
// out perception and accepts intents; it never asks how the decision was made
// and it never stores this client's memory. What this process remembers lives
// in a local JSON file that the server has never seen. What the world records
// about the reasoning is a set of OPAQUE POINTERS (`externalReasonRefs`) back
// into this mind's own store - never the content. See ADR-0006.
//
//   node --no-warnings examples/external-mind.ts \
//     --server http://localhost:8787 --email mind@example.com \
//     --password hunter2hunter2 --nick Noir --turns 8 --locale en
//
// Node 23 type-stripping: erasable syntax only. No enum, no namespace, no
// decorators, no parameter properties.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// ---------------------------------------------------------------------------
// CLI - same shape as src/run.ts
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(`--${name}`);
const value = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const SERVER = value('server', 'http://localhost:8787').replace(/\/+$/, '');
const EMAIL = value('email', 'external-mind@example.com');
const PASSWORD = value('password', 'a-long-enough-passphrase');
const NICK = value('nick', 'Noir');
const TURNS = Math.max(1, Number(value('turns', '8')));
const LOCALE = value('locale', 'en') === 'cs' ? 'cs' : 'en';
const GENDER = value('gender', 'x');

const MEMORY_PATH = value('memory', 'data/external-mind-memory.json');
const VERBOSE = flag('verbose');

// ---------------------------------------------------------------------------
// Shapes we receive. Deliberately narrow: only what this client reads.
// ---------------------------------------------------------------------------

type Present = {
  id: string;
  name: string;
  mind: string;
  office: string;
  impressionText: string | null;
  bondText: string | null;
};

type Observation = {
  tick: number;
  time: { tick: number; day: number; phase: string };
  characterId: string;
  narrationText: string[];
  place: { id: string; name: string; kind: string };
  /** `presentText` is `present` with the impression and bond keys rendered. */
  presentText: Present[];
  exits: { placeId: string; name: string; phases: number }[];
  availableText: { type: string; params: string[]; hint: string }[];
  heard: { fromName: string; text: string; register: string }[];
  eventsText: { id: string; type: string; rendered: string }[];
  self: {
    coin: number;
    needs: Record<string, number>;
    inventory: Record<string, number>;
    standing: number;
    busyUntilTick: number;
  };
};

type Decision = {
  type: string;
  params: Record<string, string | number>;
  /** Why, in this mind's own words. The world never sees this string. */
  note: string;
};

// ---------------------------------------------------------------------------
// THIS MIND'S OWN MEMORY.
//
// It lives here, on this side of the wall, in a plain file. The world holds no
// copy of it and cannot read it. Everything below is "agents own experience".
// ---------------------------------------------------------------------------

type MetRecord = {
  id: string;
  name: string;
  firstSeenTick: number;
  encounters: number;
  greeted: boolean;
  giftsGiven: number;
};

type Episode = {
  ref: string;
  tick: number;
  place: string;
  action: string;
  note: string;
};

type MindMemory = {
  nick: string;
  characterId: string | null;
  episodeCount: number;
  met: Record<string, MetRecord>;
  visited: string[];
  episodes: Episode[];
};

function emptyMemory(): MindMemory {
  return { nick: NICK, characterId: null, episodeCount: 0, met: {}, visited: [], episodes: [] };
}

function loadMemory(path: string): MindMemory {
  if (!existsSync(path)) return emptyMemory();
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<MindMemory>;
    return { ...emptyMemory(), ...raw };
  } catch {
    console.log(`  (local memory at ${path} was unreadable; starting fresh)`);
    return emptyMemory();
  }
}

function saveMemory(path: string, memory: MindMemory): void {
  const dir = dirname(path);
  if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(path, `${JSON.stringify(memory, null, 2)}\n`, 'utf8');
}

/** Mint a pointer into this mind's own store. The world stores the pointer only. */
function newEpisodeRef(memory: MindMemory): string {
  memory.episodeCount += 1;
  return `episode:local-${String(memory.episodeCount).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// ############################################################################
// #                                                                          #
// #   THE SEAM.                                                              #
// #                                                                          #
// #   Everything above and below this function is protocol plumbing. THIS is  #
// #   the only place where cognition happens, and it is deliberately stupid.  #
// #                                                                          #
// #   Replace the body with whatever actually thinks:                         #
// #     - Noir's own cognition, reached over its own API;                      #
// #     - another agent framework's planner;                                   #
// #     - a single LLM call given `observation` and this mind's memory;         #
// #     - a human being asked what to do next.                                 #
// #                                                                          #
// #   The world neither knows nor cares what happens in here. It cannot tell   #
// #   the difference between the rules below and half an hour of deliberation. #
// #   It only requires that the result is one act from the closed grammar, and #
// #   it will still refuse that act if the world's own preconditions do not     #
// #   hold. Authority stays with the world; reasoning stays with the mind.      #
// #                                                                          #
// #   The one hard rule: whatever thinks in here must NOT be handed the        #
// #   world's internals, because it is never given any. `observation` is the   #
// #   entire input. There is no database row about anyone else in it.          #
// #                                                                          #
// ############################################################################
// ---------------------------------------------------------------------------

function decide(observation: Observation, memory: MindMemory): Decision {
  const can = (type: string): boolean => observation.availableText.some((a) => a.type === type);
  const flowers = observation.self.inventory.flowers ?? 0;

  // 1. Someone here I do not know yet -> greet them politely.
  const stranger = observation.presentText.find((p) => !memory.met[p.id]);
  if (stranger && can('speak')) {
    return {
      type: 'speak',
      params: {
        to: stranger.id,
        text: LOCALE === 'cs' ? `Dobry den. Jmenuji se ${memory.nick}.` : `Good day. I am ${memory.nick}.`,
        register: 'polite',
      },
      note: `first sight of ${stranger.name}; introduce myself`,
    };
  }

  // 2. Standing in the park -> pick flowers, until I have a few to give away.
  if (observation.place.kind === 'park' && flowers < 3 && can('gather')) {
    return { type: 'gather', params: {}, note: 'flowers grow here and cost nothing but a phase' };
  }

  // 3. Holding flowers, and someone here I have met before and not yet given
  //    anything to -> give them one.
  const acquaintance = observation.presentText.find((p) => {
    const known = memory.met[p.id];
    return known && known.giftsGiven === 0;
  });
  if (flowers > 0 && acquaintance && can('gift')) {
    return {
      type: 'gift',
      params: { to: acquaintance.id, good: 'flowers', qty: 1 },
      note: `met ${acquaintance.name} ${memory.met[acquaintance.id].encounters}x before; flowers read as affection`,
    };
  }

  // 4. Somewhere I have not been -> go and look.
  if (can('move')) {
    const unseen = observation.exits.find((e) => !memory.visited.includes(e.placeId));
    if (unseen) {
      return { type: 'move', params: { to: unseen.placeId }, note: `never been to ${unseen.name}` };
    }
  }

  // 5. Nothing worth doing. Waiting is an act like any other.
  return { type: 'wait', params: {}, note: 'nothing here asks for anything' };
}

// ---------------------------------------------------------------------------
// Protocol plumbing
// ---------------------------------------------------------------------------

type ApiResult = { status: number; body: Record<string, unknown> };

async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiResult> {
  const url = `${SERVER}${path}${path.includes('?') ? '&' : '?'}locale=${LOCALE}`;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  // One token does both jobs: the adapter resolves it to an account, and the
  // account to the body that account is currently wearing.
  if (opts.token) headers['x-world-token'] = opts.token;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (err) {
    throw new Error(`cannot reach ${SERVER} - is the server running? (${String(err)})`);
  }
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { error: text.slice(0, 200) };
  }
  return { status: res.status, body };
}

/** Print a server refusal in the same words the server used. */
function reportFailure(what: string, r: ApiResult): void {
  const code = typeof r.body.code === 'string' ? ` [${r.body.code}]` : '';
  const reason = typeof r.body.error === 'string' ? r.body.error : JSON.stringify(r.body);
  const label =
    r.status === 401 ? '401 not authenticated' :
    r.status === 400 ? '400 refused' :
    r.status === 409 ? '409 conflict' :
    r.status === 404 ? '404 no such thing' :
    String(r.status);
  console.log(`  ! ${what}: ${label}${code} - ${reason}`);
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until the world has advanced past `tick`. There is no "what tick is it"
 * endpoint, so we read the observer view, which is public and read-only, rather
 * than re-observing - observing marks what we were told as heard.
 */
async function waitForTick(after: number, timeoutMs = 60_000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await api('GET', '/api/world');
    const time = (r.body.time ?? {}) as { tick?: number };
    if (typeof time.tick === 'number' && time.tick > after) return time.tick;
    await sleep(1000);
  }
  throw new Error(`the world did not advance past tick ${after} within ${timeoutMs}ms`);
}

// --- account, outside the world --------------------------------------------

/** Register, or log in if this address already has an account. */
async function authenticate(): Promise<string> {
  const reg = await api('POST', '/api/register', {
    body: { email: EMAIL, password: PASSWORD, locale: LOCALE },
  });
  if (reg.status === 200) {
    console.log(`  registered ${EMAIL}`);
    return String(reg.body.token ?? '');
  }
  if (reg.status === 404) {
    // A build that does not expose accounts at all. Say so plainly rather than
    // pretending; /api/join will then refuse us and we stop.
    throw new Error('this server exposes no /api/register - cannot obtain a session');
  }
  // The only refusal we can recover from is "you already exist".
  if (reg.body.error !== 'email_taken') reportFailure('register', reg);

  const login = await api('POST', '/api/login', { body: { email: EMAIL, password: PASSWORD } });
  if (login.status !== 200) {
    reportFailure('login', login);
    throw new Error('could not obtain a session');
  }
  console.log(`  logged in as ${EMAIL}`);
  return String(login.body.token ?? '');
}

// --- taking a body ----------------------------------------------------------

type Body = { characterId: string; nick: string };

async function embody(session: string): Promise<Body> {
  const r = await api('POST', '/api/join', {
    token: session,
    body: {
      // The nick is the only name the village will ever know.
      nick: NICK,
      gender: GENDER,
      attractedTo: ['f', 'm'],
      age: 29,
      // Never hidden. Everyone in the village can see that this inhabitant's
      // cognition comes from somewhere else. ADR-0004.
      mind: 'external',
    },
  });

  if (r.status === 200) {
    console.log(`  joined as ${String(r.body.nick)} (${String(r.body.characterId)}), ` +
      `mind=${String(r.body.mind)}, nature=${String(r.body.nature)}`);
    return { characterId: String(r.body.characterId), nick: String(r.body.nick) };
  }

  // One account, one body. On a second run we simply pick up the body we have.
  if (r.status === 409 && r.body.error === 'already_embodied') {
    const me = await api('GET', '/api/me', { token: session });
    if (me.status === 200 && me.body.characterId) {
      const ch = (me.body.character ?? {}) as { nick?: string; nature?: string };
      console.log(`  already embodied: resuming ${ch.nick ?? '?'} (${String(me.body.characterId)})`);
      return { characterId: String(me.body.characterId), nick: String(ch.nick ?? NICK) };
    }
  }

  reportFailure('join', r);
  throw new Error('could not take a body in the world');
}

// --- printing perception ----------------------------------------------------

function printObservation(obs: Observation, memory: MindMemory): void {
  const t = obs.time;
  console.log(`\n  --- day ${t.day} ${t.phase} (tick ${obs.tick}) - ${obs.place.name} ---`);
  for (const line of obs.narrationText) console.log(`  ${line}`);

  if (obs.presentText.length === 0) {
    console.log('  present: nobody');
  } else {
    console.log('  present:');
    for (const p of obs.presentText) {
      const known = memory.met[p.id];
      const tags = [
        p.mind,
        p.office !== 'none' ? p.office : null,
        p.impressionText,
        p.bondText,
        known ? `in my memory (${known.encounters}x)` : 'not in my memory',
      ].filter(Boolean);
      console.log(`    - ${p.name}  [${tags.join(' | ')}]`);
    }
  }

  // Native inhabitants often speak without words; only print what was said.
  for (const h of obs.heard.filter((x) => x.text)) {
    console.log(`  heard from ${h.fromName} (${h.register}): "${h.text}"`);
  }

  const inv = Object.entries(obs.self.inventory)
    .filter(([, q]) => Number(q) > 0)
    .map(([g, q]) => `${g} x${q}`)
    .join(', ');
  console.log(`  self: ${obs.self.coin} coin${inv ? `, carrying ${inv}` : ', empty-handed'}`);

  if (VERBOSE) {
    console.log(`  may: ${obs.availableText.map((a) => a.type).join(', ')}`);
    for (const e of obs.eventsText.slice(-3)) console.log(`  seen: ${e.rendered}`);
  }
}

// --- recording, on this side of the wall -----------------------------------

function remember(memory: MindMemory, obs: Observation, decision: Decision, ref: string): void {
  if (!memory.visited.includes(obs.place.id)) memory.visited.push(obs.place.id);
  for (const p of obs.presentText) {
    const rec = memory.met[p.id];
    if (rec) {
      rec.encounters += 1;
    } else {
      memory.met[p.id] = {
        id: p.id,
        name: p.name,
        firstSeenTick: obs.tick,
        encounters: 1,
        greeted: false,
        giftsGiven: 0,
      };
    }
  }
  const target = typeof decision.params.to === 'string' ? memory.met[decision.params.to] : undefined;
  if (target && decision.type === 'speak') target.greeted = true;
  if (target && (decision.type === 'gift' || decision.type === 'give')) target.giftsGiven += 1;

  memory.episodes.push({
    ref,
    tick: obs.tick,
    place: obs.place.name,
    action: decision.type,
    note: decision.note,
  });
}

/**
 * Ask the world what it recorded about our last act. This is the observer view,
 * not perception - a real inhabitant cannot see this. It is here only to show
 * that the world kept the POINTERS we sent and nothing else.
 */
async function auditLastIntent(characterId: string): Promise<void> {
  const r = await api('GET', `/api/character?id=${encodeURIComponent(characterId)}`);
  if (r.status !== 200) return;
  const intents = (r.body.recentIntents ?? []) as {
    type: string;
    accepted: boolean;
    reason: string | null;
    justification: { decidedBy?: string; externalReasonRefs?: { source: string; refs: string[] } | null };
  }[];
  const last = intents[0];
  if (!last) return;
  const verdict = last.accepted ? 'accepted' : `refused (${last.reason ?? 'no reason given'})`;
  const refs = last.justification.externalReasonRefs;
  const kept = refs ? `${refs.source} -> ${refs.refs.join(', ')}` : 'none';
  console.log(`  world says: ${last.type} ${verdict}; decidedBy=${last.justification.decidedBy ?? '?'}`);
  console.log(`  world kept: ${kept}   (pointers only - it never saw what they point at)`);
}

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log(`\n  An external mind approaches "${SERVER}".`);
  const memory = loadMemory(MEMORY_PATH);
  if (memory.episodes.length > 0) {
    console.log(`  local memory: ${memory.episodes.length} episode(s), ${Object.keys(memory.met).length} face(s) known`);
  }

  const session = await authenticate();
  const body = await embody(session);
  memory.characterId = body.characterId;
  memory.nick = body.nick;
  saveMemory(MEMORY_PATH, memory);

  let acted = 0;
  let refused = 0;

  for (let turn = 1; turn <= TURNS; turn++) {
    const o = await api('GET', '/api/observe', { token: session });
    if (o.status !== 200) {
      reportFailure('observe', o);
      break;
    }
    const obs = o.body as unknown as Observation;
    printObservation(obs, memory);

    // Physics, not a thinking cap: travel and long acts occupy a body.
    if (obs.self.busyUntilTick > obs.tick) {
      console.log(`  busy until tick ${obs.self.busyUntilTick}; nothing to submit`);
      await waitForTick(obs.tick);
      continue;
    }

    const decision = decide(obs, memory);
    console.log(`  decide -> ${decision.type} ${JSON.stringify(decision.params)}`);
    console.log(`  because: ${decision.note}   (this sentence never leaves this process)`);

    // One or two pointers into this mind's own episode store. The world will
    // record exactly these strings and nothing about what they mean.
    const refs = [newEpisodeRef(memory)];
    if (obs.presentText.length > 0) refs.push(newEpisodeRef(memory));

    const a = await api('POST', '/api/act', {
      token: session,
      body: {
        type: decision.type,
        params: decision.params,
        externalReasonRefs: { source: 'example-mind', refs },
      },
    });

    if (a.status === 202) {
      acted += 1;
      console.log(`  act queued as ${String(a.body.intentId)}, resolves at tick ${String(a.body.resolvesAtTick)}`);
      remember(memory, obs, decision, refs[0]);
      saveMemory(MEMORY_PATH, memory);
    } else {
      refused += 1;
      reportFailure('act', a);
      if (a.status === 401) break;
    }

    const now = await waitForTick(obs.tick);
    if (a.status === 202) await auditLastIntent(body.characterId);
    if (VERBOSE) console.log(`  the world is now at tick ${now}`);
  }

  // --- what this mind carries away -----------------------------------------
  console.log('\n  --- what I remember (my file, not the world\'s database) ---');
  const faces = Object.values(memory.met);
  if (faces.length === 0) {
    console.log('  nobody yet');
  } else {
    for (const f of faces) {
      const bits = [`seen ${f.encounters}x since tick ${f.firstSeenTick}`];
      if (f.greeted) bits.push('greeted');
      if (f.giftsGiven > 0) bits.push(`gave ${f.giftsGiven} gift(s)`);
      console.log(`  ${f.name}: ${bits.join(', ')}`);
    }
  }
  console.log(`  places I have stood in: ${memory.visited.join(', ') || 'none'}`);
  console.log(`  episodes: ${memory.episodes.length}`);
  for (const e of memory.episodes.slice(-5)) {
    console.log(`    ${e.ref}  t${e.tick} ${e.place}: ${e.action} - ${e.note}`);
  }
  console.log(`\n  ${acted} act(s) submitted, ${refused} refused. Memory in ${MEMORY_PATH}.`);
  console.log('  The world holds the pointers. It has never read the file.\n');

  saveMemory(MEMORY_PATH, memory);
}

main().catch((err: unknown) => {
  console.error(`\n  external mind stopped: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
