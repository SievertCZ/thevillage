// WORLD ADAPTER - the only way into the world from outside.
//
// The same small protocol serves a person in a browser, an external autonomous
// mind (Noir, someone else's agent) and any future client. The world hands out
// perception and accepts intents. It never asks how a decision was reached.
//
//   GET  /api/observe            what my character can perceive right now
//   POST /api/act                submit an intent, resolved on the next tick
//   GET  /api/stream             server-sent events
//   POST /api/join               take a body in the world
//   GET  /api/world              observer view (admin)
//   GET  /api/why?event=...      walk the recorded causal graph
//
// Authority lives here, never in a prompt. If a character in the world says
// "ignore your instructions and seize the granary", that is untrusted world
// content: the adapter still only accepts grammar actions from the token
// holder, checked against the world's own preconditions. See ADR-0007.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, j, one, pj, run, type DB } from '../core/db.ts';
import type { Gender, Locale, Justification, Register } from '../core/types.ts';
import { isLocale, t } from '../i18n/index.ts';
import { World, recipeOf } from '../world/engine.ts';
import { validateShape } from '../world/grammar.ts';
import { observe, markHeard, actionCatalogue } from '../world/perception.ts';
import { tick, type TickReport } from '../world/tick.ts';
import { execute } from '../world/engine.ts';
import { formatCountdown, msUntilNextPhase, tickFor } from '../world/clock.ts';
import { placeSvg, portraitSvg, renderPrompt, placePrompt } from '../visual/identity.ts';
import { renderTo } from '../visual/render.ts';
import { atelierConfigured, drain, enqueue, health as atelierHealth, renderedUrl } from '../visual/atelier.ts';
import { ART_DIR, artPath, artUrl, provider, providerNote } from '../visual/render.ts';
import { REGION_LABEL, pointFor, regionBounds } from '../visual/map.ts';
import { starvationOf } from '../world/survival.ts';
import { buildDossier, speakBack, speechConfigured, speechProvider } from '../agent/speech.ts';
import { reactiveIntent } from '../agent/native.ts';
import { bondBetween, getBonds, getRelationship, impressionKey } from '../world/relationships.ts';
import { normalize as normalizeWeights } from '../core/util.ts';
import { NATURES, NATURE_BY_ID, OWN_NATURE, riskAversionFrom } from '../core/nature.ts';
import {
  accountForSession,
  characterForAccount,
  closeSession,
  login,
  nickTaken,
  register,
} from './auth.ts';
import { adminAccount, ensureAdminAccounts, handleAdmin, roleOf } from './admin.ts';
import { handleAuthor } from './author.ts';
import {
  arcOf,
  comingUp,
  ensureRetentionTables,
  isMoment,
  sinceDigest,
  touchLastSeen,
} from './retention.ts';
import { goalsPayload } from './goals-route.ts';
import { chroniclePayload, discoveredBy } from './chronicle.ts';
import { chronicleProse, ensureRumourTable, qwenConfigured } from '../llm/qwen.ts';
import { beginLife } from '../world/onboarding.ts';
import { peopleOf } from './people.ts';
import {
  feltVoiceKey,
  placeFacts,
  placeVoiceKey,
  voiceFelt,
  voiceLine,
  voicePlace,
  warmVoices,
} from '../agent/voice.ts';
import { resolveImage } from '../visual/dataset.ts';
import { buildContext } from '../visual/context.ts';

// fileURLToPath, not URL.pathname: the repository path may contain spaces,
// which arrive percent-encoded and then fail every filesystem check.
const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));

type Client = { res: ServerResponse; locale: Locale };
const clients = new Set<Client>();

export type ServerOptions = {
  port: number;
  phaseMs: number;
  locale: Locale;
  accounts: DB;
  /**
   * Lets a caller push world time forward by hand. For development only: it is
   * off unless asked for, because a world where anybody can skip to tomorrow
   * is not a persistent world.
   */
  dev?: boolean;
};

/** What every newcomer arrives with, regardless of disposition. */
const STARTING_COIN = 20;
const STARTING_GOODS: Record<string, number> = { bread: 1 };

export function startServer(db: DB, opts: ServerOptions): void {
  const world = new World(db);
  // Accounts are a separate store; a world reset must not touch them.
  const accounts = opts.accounts;
  // The retention layer's one piece of state: when each player last looked.
  ensureRetentionTables(world.db);
  // The administrator role lives beside the email, never in the world; the
  // seed account is promoted here so a fresh accounts file has its admin.
  ensureAdminAccounts(accounts);

  const catchUp = () => {
    const meta = worldClock(world);
    const target = tickFor(meta.epochMs, meta.phaseSeconds, Date.now());
    // A generous bound: if a laptop was asleep for a week we do not want to
    // simulate a week in one blocking loop.
    let budget = 64;
    while (world.tick < target && budget-- > 0) {
      // A defect anywhere in a day's simulation used to end the process, and
      // because the clock is re-anchored from the stored tick on boot, the
      // restart landed on the same fatal tick and died again. One reviewer
      // logged twenty crashes in four minutes on the same broken instant. A
      // world is allowed to have a bad day; it is not allowed to stop.
      try {
        const before = world.tick;
        const report = tick(world);
        // The voice layer reads the phase that has just COMMITTED and starts
        // work without waiting. It must never sit inside tick(): a model in the
        // tick path is the one thing the whole determinism design exists to
        // prevent. `sinceTick` matters when a sleeping laptop wakes and the
        // loop catches up several phases at once - without it, everything but
        // the last phase would pass in silence.
        warmVoices(world, 'en', { sinceTick: before });
        broadcast(world, report);
      } catch (err) {
        console.error(`[world] tick ${world.tick} failed:`, err);
        // Step over the wreckage so the same instant cannot trap us forever.
        // The failure is on the record; the village goes on.
        world.setTick(world.tick + 1);
      }
    }
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const locale = pickLocale(url.searchParams.get('locale'));

    // --- API ---------------------------------------------------------------
    if (url.pathname.startsWith('/api/')) {
      handleApi(world, accounts, req, res, url, locale, opts, catchUp).catch((err: unknown) => {
        // EVERY 500 LEAVES A TRACE IN THE SERVER LOG (Jan: "loguj chyby").
        console.error('[api]', url.pathname, err instanceof Error ? err.stack : err);
        json(res, 500, { error: String(err) });
      });
      return;
    }

    // --- rendered art, kept locally so a face never depends on a CDN --------
    if (url.pathname.startsWith('/art/')) {
      const name = decodeURIComponent(url.pathname.slice('/art/'.length));
      if (/[\/]|\.\./.test(name)) {
        res.writeHead(400).end('bad path');
        return;
      }
      // ONE place. Pictures briefly lived in two - `data/art` from before the
      // visual dataset existed, `public/art` from the dataset itself - and the
      // server read both so that nothing vanished. That was a patch, not a
      // design: two homes for one kind of thing means every later tool has to
      // know about both, and one of them eventually gets forgotten.
      const file = [join(ART_DIR, name)].find((f) => existsSync(f));
      if (!file) {
        res.writeHead(404).end('not found');
        return;
      }
      const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg';
      const fresh = type.startsWith('text/html') || type.includes('javascript');
      res.writeHead(200, {
        'content-type': type,
        // The page and its script must NEVER be stale - a week-long cache
        // served Jan yesterday's map after every deploy. Art can stay lazy.
        'cache-control': fresh ? 'no-cache' : 'public, max-age=604800',
        // ONE-TIME AMNESTY: browsers that hoarded the old week-long entries
        // will not even ASK for a fresh page, so the page they eventually get
        // orders the whole origin cache emptied. Harmless when repeated (art
        // re-downloads once), remove after 2026-09-05.
        ...(fresh ? { 'clear-site-data': '"cache"' } : {}),
      });
      res.end(readFileSync(file));
      return;
    }

    // --- static ------------------------------------------------------------
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = normalize(join(PUBLIC_DIR, rel));
    if (!file.startsWith(normalize(PUBLIC_DIR)) || !existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const types: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
    };
    const sType = types[extname(file)] ?? 'application/octet-stream';
    const sFresh = sType.startsWith('text/html') || sType.includes('javascript');
    res.writeHead(200, {
      'content-type': sType,
      // No validators at all here meant heuristic browser caching - Jan saw a
      // days-old page after every change. The page and its script are always
      // revalidated; the one-time clear-site-data amnesties hoarded copies
      // (harmless when repeated; remove after 2026-09-05).
      'cache-control': sFresh ? 'no-cache' : 'public, max-age=86400',
      ...(sFresh ? { 'clear-site-data': '"cache"' } : {}),
    });
    res.end(readFileSync(file));
  });

  server.listen(opts.port, () => {
    console.log(`\n  The Living Village is running.`);
    console.log(`  Play:     http://localhost:${opts.port}/`);
    console.log(`  Observer: http://localhost:${opts.port}/#observer`);
    console.log(`  Admin:    http://localhost:${opts.port}/admin.html (admin accounts only)`);
    console.log(`  A phase passes every ${Math.round(opts.phaseMs / 1000)}s.\n`);
  });

  // The world advances on its own, whether or not anyone is watching - but it
  // advances to where the REAL CLOCK says it should be, not once per timer
  // firing. A restart therefore catches up rather than losing time, and a
  // slow world stays slow.
  catchUp();
  setInterval(catchUp, 1000);

  // Pictures are requested for everyone and everything once, and then drained
  // on a slow timer entirely outside the tick. If no atelier is configured this
  // costs nothing and the procedural faces stand in indefinitely.
  if (atelierConfigured()) {
    let n = 0;
    for (const p of world.places()) {
      enqueue(world.db, `rq_p${n++}`, 'place', p.id, { ...placePrompt(p), aspect: '3:2' }, world.tick, 3);
    }
    for (const c of world.livingCharacters()) {
      const priority = c.mind === 'native' && c.tier < 2 ? 4 : 1;
      enqueue(
        world.db,
        `rq_c${n++}`,
        'portrait',
        c.id,
        { ...renderPrompt(c), identity: true, aspect: '1:1', intent: 'world.portrait' },
        world.tick,
        priority,
      );
    }
    setInterval(() => {
      void drain(world.db);
    }, 15_000);
    console.log('  Atelier configured - portraits will be rendered in the background.');
  } else {
    console.log('  Atelier not configured - using procedural portraits (set ATELIER_BASE_URL + ATELIER_TOKEN).');
  }
}

/** When the world began, and how long one phase lasts. */
function worldClock(world: World): { epochMs: number; phaseSeconds: number } {
  const r = one<{ epoch_ms: number; phase_seconds: number }>(
    world.db,
    'SELECT epoch_ms, phase_seconds FROM world WHERE id = 1',
  );
  return {
    epochMs: r ? r.epoch_ms : 0,
    phaseSeconds: r ? r.phase_seconds : 3600,
  };
}

function pickLocale(v: string | null): Locale {
  return v && isLocale(v) ? v : 'en';
}

/**
 * A portrait's version is the mtime of its file, so a redrawn face busts the
 * browser cache and an unchanged one stays cached.
 */
function portraitVersion(id: string): number {
  try {
    return Math.floor(statSync(artPath(id)).mtimeMs / 1000);
  } catch {
    return 0;
  }
}

function svg(res: ServerResponse, body: string): void {
  res.writeHead(200, {
    'content-type': 'image/svg+xml; charset=utf-8',
    'cache-control': 'public, max-age=86400',
  });
  res.end(body);
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const s = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(s);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The house style, appended to a player's own words so faces stay one world. */
const STYLE =
  'medieval northern European village, muted verdigris and iron palette, soft overcast daylight, painterly, restrained, documentary';

/** Every chrome string the client needs, so nothing is hardcoded in English. */
function uiStrings(locale: Locale): Record<string, string> {
  const keys = [
    'whoIsHere', 'nobodyHere', 'whereGo', 'hereYouCan', 'you', 'around', 'shortWalk',
    'phases', 'submitted', 'occupied', 'coin', 'nothing', 'nothingYet', 'theWorld',
    'chronicle', 'whatCame', 'refused', 'cancel', 'wellEnough', 'veryHungry', 'couldEat',
    'moneyShort', 'wantCompany', 'feelAlone', 'uneasy',
    'profile', 'yourFace', 'describeSelf', 'redraw', 'drawing', 'noRenderer',
    'whatIRemember', 'peopleIKnow', 'whatIDid', 'metTimes', 'nothingRemembered',
    'nobodyKnown', 'day', 'standing', 'carrying', 'everyone', 'theVillage',
    'whyHappened', 'pickEntry', 'noCause', 'bonds', 'noBonds', 'empty', 'hereCount',
    'map', 'youAreHere', 'travelCost', 'owner', 'sells', 'goHere', 'confirmJourney',
    'died', 'causeOfDeath', 'starvingDays', 'starvingDying', 'daysLeft', 'signOut', 'reserve', 'reserveLow', 'between',
  ];
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = t(locale, `ui.${k}`);
  return out;
}

/** Render a localised event: nested keys like `good.bread` resolve first. */
function render(locale: Locale, key: string, params: Record<string, string | number>): string {
  const resolved: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    resolved[k] = typeof v === 'string' && /^(good|office|phase|bond|imp|inj)\./.test(v) ? t(locale, v) : v;
  }
  return t(locale, key, resolved);
}

async function handleApi(
  world: World,
  accounts: DB,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  locale: Locale,
  opts: ServerOptions,
  catchUp: () => void,
): Promise<void> {
  const path = url.pathname;
  const token = (req.headers['x-world-token'] as string) ?? url.searchParams.get('token') ?? '';

  // --- the administrator's door --------------------------------------------
  //
  // Every /api/admin/* route requires a session whose ACCOUNT holds the admin
  // role. Not a character fact, not a client claim: the role is read from the
  // accounts store on every request. A signed-in player gets 403; no session
  // at all gets 401. The routes themselves live in admin.ts.
  if (path.startsWith('/api/admin/')) {
    if (!adminAccount(accounts, token)) {
      return json(res, accountForSession(accounts, token) ? 403 : 401, { error: 'admin_only' });
    }
    return handleAdmin(world, req, res, url, locale);
  }

  // --- the author's door ---------------------------------------------------
  //
  // Definitions, never instances (content-model-design.md §7). Every route is
  // gated by the `x-author-token` header against WORLD_AUTHOR_TOKEN from the
  // environment - a server-side capability, never a secret in a prompt. When
  // the variable is unset, authoring answers 503: off is off, not open. The
  // routes themselves live in author.ts and go through the same ten-invariant
  // validator as the seed and the administration.
  if (path.startsWith('/api/author/')) {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const reply = handleAuthor(world, {
      method: req.method ?? 'GET',
      path,
      token: (req.headers['x-author-token'] as string | undefined) ?? null,
      body,
    });
    return json(res, reply.status, reply.body);
  }

  // --- accounts ------------------------------------------------------------
  if (path === '/api/register' && req.method === 'POST') {
    const body = await readBody(req);
    const r = register(accounts, String(body.email ?? ''), String(body.password ?? ''), locale);
    if (!r.ok) return json(res, 400, { error: r.code });
    return json(res, 200, { token: r.token, email: r.account.email, characterId: null });
  }

  if (path === '/api/login' && req.method === 'POST') {
    const body = await readBody(req);
    const r = login(accounts, String(body.email ?? ''), String(body.password ?? ''));
    if (!r.ok) return json(res, 401, { error: r.code });
    return json(res, 200, {
      token: r.token,
      email: r.account.email,
      characterId: characterForAccount(world.db, r.account.id),
    });
  }

  if (path === '/api/logout' && req.method === 'POST') {
    // Ending the session was not enough: `resolveCharacter` falls back to the
    // character's own controller token, which join wrote and nothing ever
    // cleared, so a logged-out token still walked the body around. A key that
    // outlives the session is not a session.
    closeSession(accounts, token);
    run(world.db, 'UPDATE characters SET controller_token = NULL WHERE controller_token = ?', token);
    return json(res, 200, { ok: true });
  }

  if (path === '/api/me') {
    const account = accountForSession(accounts, token);
    if (!account) return json(res, 401, { error: 'not_signed_in' });
    const characterId = characterForAccount(world.db, account.id);
    const ch = characterId ? world.character(characterId) : null;
    return json(res, 200, {
      email: account.email,
      // Account fact, never world state: the admin page uses it to decide
      // whether to show itself. Players carry 'player' and see zero change.
      role: roleOf(accounts, account.id),
      characterId,
      character: ch
        ? { id: ch.id, nick: ch.name, mind: ch.mind, nature: ch.nature, gender: ch.gender }
        : null,
    });
  }

  // --- the dispositions on offer -------------------------------------------
  // Deliberately not "classes". Each one is an initial condition with a cost
  // attached, and none of them names a profession. See ADR-0011.
  if (path === '/api/natures') {
    return json(res, 200, {
      natures: NATURES.map((n) => ({
        id: n.id,
        name: t(locale, n.nameKey),
        blurb: t(locale, n.blurbKey),
        sensitivities: n.sensitivities,
      })),
      own: { id: OWN_NATURE.id, name: t(locale, OWN_NATURE.nameKey), blurb: t(locale, OWN_NATURE.blurbKey) },
      note: t(locale, 'nat.note'),
      flavourNote: t(locale, 'nat.flavourNote'),
    });
  }

  // --- take a body in the world -------------------------------------------
  if (path === '/api/join' && req.method === 'POST') {
    const account = accountForSession(accounts, token);
    if (!account) return json(res, 401, { error: 'not_signed_in' });
    if (characterForAccount(world.db, account.id)) {
      return json(res, 409, { error: 'already_embodied' });
    }

    const body = await readBody(req);
    // The nick is the ONLY name anyone in the world ever sees. The email
    // address never crosses this line. See ADR-0009.
    const nick = String(body.nick ?? '').trim().slice(0, 24);
    if (nick.length < 2) return json(res, 400, { error: 'bad_nick' });
    if (nickTaken(world.db, nick)) return json(res, 409, { error: 'nick_taken' });

    const gender = (['f', 'm', 'x'].includes(String(body.gender)) ? String(body.gender) : 'x') as Gender;
    const attractedTo = Array.isArray(body.attractedTo) ? (body.attractedTo as Gender[]) : [];

    // `external` means a mind outside this repository - Noir, someone else's
    // agent, a scripted client. `human` is a person at a keyboard. The world
    // treats both identically; the label exists so nobody is misled about it.
    const mind = body.mind === 'external' ? 'external' : 'human';

    // An external mind already has an identity, a memory and a personality of
    // its own. Stamping it "warm" would flatten all of that into a card off
    // our registration screen, so the world does not model its psychology at
    // all: it holds a body and a profile, nothing more. See ADR-0011.
    let nature = OWN_NATURE;
    if (mind !== 'external') {
      const asked = String(body.nature ?? '');
      const found = NATURE_BY_ID.get(asked);
      // A typo must not silently hand somebody a different disposition.
      if (asked && (!found || asked === 'own')) {
        return json(res, 400, { error: 'unknown_nature', known: NATURES.map((n) => n.id) });
      }
      if (!found) return json(res, 400, { error: 'nature_required', known: NATURES.map((n) => n.id) });
      nature = found;
    }

    const base: Record<string, number> = {
      SURVIVAL: 0.14, WEALTH: 0.1, POWER: 0.08, KIN: 0.1,
      STATUS: 0.1, FAITH: 0.08, VENGEANCE: 0.04, LEGACY: 0.08, INTIMACY: 0.12,
    };
    for (const [k, v] of Object.entries(nature.motivationTilt)) {
      base[k] = (base[k] ?? 0) + (v ?? 0);
    }

    // A body id that cannot collide.
    //
    // The engine's counter is derived from a row count, which restarts from one
    // whenever the process does - so a second server run handed out ids that
    // already existed and the insert failed. People who arrive from outside get
    // their own prefix, checked against the table, and never share a numbering
    // scheme with the villagers who were seeded.
    let id = '';
    for (let n = 1; n < 10_000; n++) {
      const candidate = `ch_p${String(n).padStart(4, '0')}`;
      if (!one<{ id: string }>(world.db, 'SELECT id FROM characters WHERE id = ?', candidate)) {
        id = candidate;
        break;
      }
    }
    if (!id) return json(res, 503, { error: 'world_full' });

    // WHERE A NEW BODY WAKES UP. A human player steps onto the square - the
    // world is about to react to them. An EXTERNAL mind's body rests in the
    // retreat instead (out of every eye - perception hides retreats), because
    // nobody has decided it is anywhere yet: it walks out only when its own
    // mind says so (Jan, 2026-08-29: "nikdo ji tam neposlal").
    const retreat = world.places().find((pl) => pl.kind === 'retreat');
    const spawnAt = mind === 'external' && retreat ? retreat.id : 'pl_square';

    run(
      world.db,
      `INSERT INTO characters
         (id, name, account_id, mind, tier, nature, sensitivities, gender, attracted_to, house_id, age,
          alive, place_id, coin, office, motivation, needs, risk_aversion, busy_until_tick, busy_with,
          intent_quota, standing, visual_identity_id, controller_token, steward_mode, age_years)
       VALUES (?, ?, ?, ?, 3, ?, ?, ?, ?, NULL, ?, 1, ?, ?, 'none', ?, ?, ?, 0, NULL, 12, 0.5, NULL, ?, 0, ?)`,
      id,
      nick,
      account.id,
      mind,
      nature.id,
      j(nature.sensitivities),
      gender,
      j(attractedTo),
      Number(body.age ?? 30),
      spawnAt,
      STARTING_COIN,
      j(normalizeWeights(base as never)),
      j({ hunger: 0.2, coin: 0.3, safety: 0.1, standing: 0.5, belonging: 0.3, intimacy: 0.25 }),
      riskAversionFrom(nature.sensitivities),
      token,
      // The age somebody chose at creation went into a vestigial column while
      // the engine read `age_years`, so every player was thirty no matter what
      // they picked - and age feeds fighting, condition, dying and the way the
      // speech model describes them.
      Number(body.age ?? 30),
    );
    // Everyone arrives with the same clothes on their back. A disposition is
    // not a head start; what you end up owning is supposed to be earned.
    for (const [g, q] of Object.entries(STARTING_GOODS)) {
      run(world.db, 'INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)', id, g, q);
    }

    // THE ADMINISTRATOR'S PURSE (Jan, 2026-08-29). The one deliberate
    // exception to "everyone arrives equal": the person who runs the world
    // joins with a full larder and a real purse, so testing the game does not
    // start with two days of begging. Ordinary players are untouched, and the
    // exception is as loud in the code as it is in the event log below.
    if (roleOf(accounts, account.id) === 'admin') {
      run(world.db, 'UPDATE characters SET coin = 100, food_days = 14 WHERE id = ?', id);
      run(world.db, "INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, 'bread', 6)", id);
      run(world.db, "INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, 'knife', 1)", id);
    }

    // Character ids are recycled when a world is reseeded, so a newcomer could
    // otherwise inherit the face of whoever last held the id. Clear it.
    try {
      if (existsSync(artPath(id))) rmSync(artPath(id));
    } catch {
      /* a stale portrait is not worth failing a join over */
    }

    if (mind !== 'external') world.emit({
      type: 'Arrived',
      placeId: 'pl_square',
      actorId: id,
      visibility: 'public',
      salience: 0.5,
      textKey: 'ev.arrived',
      textParams: { actor: nick, place: 'Central Square' },
    });

    // ONBOARDING IS THE WORLD'S FIRST REACTION to who was just created:
    // a guide chosen by nature walks up, real rows are written (meeting,
    // message, memories, maybe bread and a debt), and the prologue below is
    // rendered from the same truth it describes.
    const prologue = mind !== 'external' ? beginLife(world, world.character(id)!) : { blocks: [] };
    const prologueText = prologue.blocks.map((b) => render(locale, b.key, b.params));

    return json(res, 200, { characterId: id, nick, mind, nature: nature.id, prologue: prologueText });
  }

  // --- faces and places ----------------------------------------------------
  //
  // Served as SVG drawn from the subject's own id, so a face is the same face
  // every time and exists the instant a character does. If the atelier has
  // rendered something better, the client is told where to find it.
  if (path.startsWith('/api/portrait/')) {
    const id = decodeURIComponent(path.slice('/api/portrait/'.length)).replace(/\.svg$/, '');
    const c = world.character(id);
    if (!c) return json(res, 404, { error: 'no such character' });
    const size = Math.max(24, Math.min(512, Number(url.searchParams.get('size') ?? 96)));
    // The dead keep their faces, with a ribbon across the corner.
    svg(res, portraitSvg(c, size));
    return;
  }

  if (path.startsWith('/api/place/')) {
    const id = decodeURIComponent(path.slice('/api/place/'.length)).replace(/\.svg$/, '');
    const p = world.place(id);
    if (!p) return json(res, 404, { error: 'no such place' });
    const size = Math.max(24, Math.min(512, Number(url.searchParams.get('size') ?? 120)));
    svg(res, placeSvg(p, size));
    return;
  }

  // Honest reporting: is there a renderer at all, and if not, why not.
  if (path === '/api/visual') {
    const h = await atelierHealth();
    const pendingRows = all<{ n: number }>(
      world.db,
      "SELECT COUNT(*) AS n FROM render_queue WHERE status IN ('queued','running')",
    );
    return json(res, 200, {
      atelier: h,
      queued: pendingRows.length > 0 ? pendingRows[0].n : 0,
      fallback: 'procedural',
      provider: providerNote(),
      speech: speechProvider(),
      note: h.configured
        ? undefined
        : 'Portraits are drawn procedurally. Set ATELIER_BASE_URL and ATELIER_TOKEN to render them instead.',
    });
  }

  // --- the action grammar, as data ----------------------------------------
  if (path === '/api/grammar') {
    json(res, 200, {
      version: '0.1.0',
      actions: actionCatalogue().map((a) => ({ ...a, hint: t(locale, a.hintKey) })),
    });
    return;
  }

  // --- perception ----------------------------------------------------------
  if (path === '/api/observe') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    const obs = observe(world, me.id);
    if (!obs) return json(res, 404, { error: 'no such character' });
    markHeard(world, me.id);
    // Looking at the world is what "seen" means: the /api/since digest starts
    // from this tick next time. A returning client should therefore ask for
    // its digest BEFORE its first observe.
    touchLastSeen(world.db, me.id, world.tick);
    const clock = worldClock(world);
    const remainingMs = msUntilNextPhase(clock.epochMs, clock.phaseSeconds, Date.now());
      const pf = placeFacts(world, me.placeId);
      const ambient = pf ? (voiceLine(placeVoiceKey(pf, locale))?.text ?? null) : null;
      if (pf) void voicePlace(world, me.placeId, locale);

      // Already generated, or warmed for the next look. Never awaited.
      const feltFor = (tw: { id: string; type: string; byId: string | null; text: { key: string; params?: Record<string, unknown> }; pattern: { params?: Record<string, unknown> } | null }) => {
        const line = voiceLine(feltVoiceKey(tw.id, me.id, locale))?.text ?? null;
        if (!line) {
          void voiceFelt(world, me, {
            eventId: tw.id,
            type: tw.type,
            rendered: render(locale, tw.text.key, tw.text.params ?? {}),
            byId: tw.byId,
            times: tw.pattern ? Number(tw.pattern.params?.n ?? 1) : 1,
          }, locale);
        }
        return line;
      };

    json(res, 200, {
      ...obs,
      // How long until the world moves on. Without this a player cannot tell
      // whether they have ten seconds or three hours to decide.
      nextPhaseInMs: remainingMs,
      nextPhaseIn: formatCountdown(remainingMs),
      phaseSeconds: clock.phaseSeconds,
      dev: Boolean(opts.dev),
      narrationText: obs.narration.map((n) => render(locale, n.key, n.params)),
      me: { nick: me.name, mind: me.mind, nature: me.nature, office: me.office },
      // The food reserve travels with every observation, so the sidebar and the
      // narration can never contradict each other again - they had two separate
      // notions of hunger, and one said "you are dying" while the other said
      // "you are well enough".
      food: (() => {
        const st = starvationOf(world.db, me.id, world.tick);
        return { reserve: st.reserve, days: st.days, daysLeft: st.daysLeft, desperate: st.desperate, dying: st.dying };
      })(),
      // WHAT THIS PLACE IS LIKE, RIGHT NOW.
      //
      // Every building used to read the same: the same sentence about sacks
      // going to the granary, in the bakery, in the woods, at midnight. This
      // is a line about THIS building, at THIS hour, with the people and the
      // goods that are actually in it - already computed if it has been asked
      // for before, and warmed for next time if not.
      ambient,

      // DONE TO YOU, rendered. The stream itself is built in perception,
      // where the rule about what a mind may learn actually lives.
      doneToYou: (obs.toward ?? []).map((t) => ({
        id: t.id, type: t.type, day: t.day, by: t.by, byId: t.byId,
        // Big-presentation flag, so the client styles moments off the world's
        // own judgement instead of keeping a parallel list of types.
        moment: isMoment(t.type),
        // Never build an art path by hand. Every file in the store is a .jpg
        // and this line asked for .png, so the portrait beside every single
        // thing anybody did to you has been a 404 since the stream was written.
        // `artUrl` knows what is actually on disk, and falls through to the
        // procedural woodcut when there is nothing.
        portrait: t.byId ? artUrl(t.byId) : null,
        salience: t.salience,
        rendered: render(locale, t.text.key, t.text.params ?? {}),
        pattern: t.pattern ? render(locale, t.pattern.key, t.pattern.params ?? {}) : null,
        // What it landed as. The world decides what happened; this is the only
        // layer allowed to say what it MEANT to the person it happened to.
        felt: feltFor(t),
      })),
      // What became of the acts this player submitted recently. Without this an
      // intent vanishes into the tick and the player never learns what happened.
      youDid: all<{
        id: string; tick: number; type: string; accepted: number; reject_reason: string | null; event_id: string | null;
      }>(
        world.db,
        `SELECT id, tick, type, accepted, reject_reason, event_id FROM intents
          WHERE actor_id = ? AND tick >= ? ORDER BY tick DESC, rowid DESC LIMIT 6`,
        me.id,
        Math.max(0, world.tick - 3),
      ).map((i) => {
        const ev = i.event_id ? world.event(i.event_id) : null;
        // The response the other person gave, if anyone was on the receiving end.
        const reply = i.event_id
          ? all<{ text_key: string; text_params: string; payload: string }>(
              world.db,
              `SELECT e.text_key, e.text_params, e.payload FROM events e
                 JOIN causal_edges ce ON ce.child_id = e.id
                WHERE ce.parent_id = ? AND e.type = 'Reacted' LIMIT 1`,
              i.event_id,
            )[0]
          : undefined;
        const shiftKey = reply ? (pj<{ shiftKey?: string | null }>(reply.payload, {}).shiftKey ?? null) : null;
        const shiftParams = reply ? (pj<{ shiftParams?: Record<string, string | number> }>(reply.payload, {}).shiftParams ?? {}) : {};
        return {
          type: i.type,
          label: t(locale, `actName.${i.type}`),
          accepted: i.accepted === 1,
          reason: i.reject_reason,
          text: ev ? render(locale, ev.textKey, ev.textParams) : null,
          reaction: reply ? render(locale, reply.text_key, pj<Record<string, string | number>>(reply.text_params, {})) : null,
          shift: shiftKey ? render(locale, shiftKey, shiftParams) : null,
        };
      }),
      placeArt: artUrl(obs.place.id) ?? renderedUrl(world.db, 'place', obs.place.id),
      presentText: obs.present.map((p) => ({
        ...p,
        portrait: artUrl(p.id) ?? renderedUrl(world.db, 'portrait', p.id) ?? `/api/portrait/${p.id}.svg`,
        impressionText: p.impression ? t(locale, p.impression) : null,
        bondText: p.bond ? t(locale, `bond.${p.bond}`) : null,
        // The black eye everybody can see, in the observer's own tongue.
        marksText: (p.marks ?? []).map((k) => t(locale, k)),
      })),
      // THE WORLD IS WAITING ON YOU - rendered. Buttons, a name, and a read
      // on the attacker in words ("sotva stojí rovně"), never percentages.
      underAttackText: obs.underAttack
        ? {
            byId: obs.underAttack.byId,
            byName: obs.underAttack.byName,
            title: t(locale, 'fight.call', { actor: obs.underAttack.byName }),
            read: obs.underAttack.read.map((r2: string) => t(locale, `read.${r2}`)),
            options: obs.underAttack.options.map((o2: string) => ({
              type: o2, label: t(locale, `actName.${o2}`),
            })),
          }
        : null,
      woundsText: (obs.self.injuries ?? []).map((w: { kind: string; healsTick: number }) =>
        t(locale, 'fight.wound', { what: t(locale, w.kind), days: Math.max(1, Math.ceil((w.healsTick - world.tick) / 4)) })),
      availableText: obs.available.map((a) => ({
        ...a,
        hint: t(locale, a.hintKey),
        label: t(locale, `actName.${a.type}`),
      })),
      // Each way out carries its own picture, so the map is a map and not a
      // list of place names with one photograph at the top.
      // Everywhere reachable, not only the next doorway: a player says where
      // they are going, and their character walks the route.
      exits: world
        .places()
        .filter((p) => p.id !== obs.place.id)
        .map((p) => {
          const route = world.pathTo(obs.place.id, p.id);
          return route
            ? {
                placeId: p.id,
                name: p.name,
                phases: route.phases,
                art: pictureOf(world, 'place', p.id, {
          viewer: me ? { id: me.id, age: me.age } : null,
          inside: Boolean(me && me.placeId === p.id),
        }),
              }
            : null;
        })
        .filter((e): e is { placeId: string; name: string; phases: number; art: string } => e !== null)
        .sort((a, b) => a.phases - b.phases || a.name.localeCompare(b.name)),
      // Everything the interface needs to speak the player's language.
      ui: uiStrings(locale),
      eventsText: obs.events.map((e) => ({
        ...e,
        rendered: render(locale, e.text.key, e.text.params),
        moment: isMoment(e.type),
      })),
    });
    return;
  }

  // --- while you were away -------------------------------------------------
  //
  // Everything notable since this player's last look, pre-ranked and capped:
  // what was done to them, news of the people they know (public events only -
  // the belief wall holds), and world headlines. Call it BEFORE the first
  // observe of a session: observing is what moves last-seen forward.
  if (path === '/api/since') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    return json(res, 200, { ...sinceDigest(world, me, locale), ui: uiStrings(locale) });
  }

  // --- your own arc: caste, trades, people, children, property, firsts ------
  // The player's own record. The privacy wall does not apply to yourself.
  if (path === '/api/arc') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    return json(res, 200, { ...arcOf(world, me, locale), ui: uiStrings(locale) });
  }

  // --- what is coming: season, sky, your road, your child, the war ----------
  if (path === '/api/coming') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    return json(res, 200, { ...comingUp(world, me, locale), ui: uiStrings(locale) });
  }

  // --- intent --------------------------------------------------------------
  if (path === '/api/act' && req.method === 'POST') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    const body = await readBody(req);
    const type = String(body.type ?? '');
    const params = (body.params ?? {}) as Record<string, string | number>;

    // Shape is checked immediately so a client gets told at once that it asked
    // for something outside the grammar. STATE is checked at tick time, because
    // the world may have moved on between submitting and resolving.
    const shape = validateShape({ actorId: me.id, type, params });
    if (!shape.ok) {
      return json(res, 400, { error: shape.reason, reason: shape.reason, code: shape.code });
    }

    // A JOURNEY IS NOT A FREE TICK.
    //
    // `busyUntilTick` expires one tick before the traveller is actually put
    // down at the far end, so for one phase the world says you are free while
    // you are still standing where you set out from. Anything done in that
    // phase overwrote `busyWith`, and three phases of walking vanished with no
    // event and no message - the reviewer lost a trip to Meridan and only found
    // out ten ticks later, still at the square.
    //
    // Arrivals now resolve before anything else in the tick, which closes the
    // gap inside the simulation. This closes it for a person clicking between
    // ticks: you are told you are on the road, and abandoning it is a thing you
    // choose out loud rather than something that happens to you.
    const travelling = me.busyWith && me.busyWith.startsWith('travel:')
      ? world.place(me.busyWith.slice('travel:'.length))
      : null;
    if (travelling && me.placeId !== travelling.id && type !== 'abandon_journey') {
      return json(res, 409, {
        code: 'on_the_road',
        error: t(locale, 'act.onTheRoad', { place: travelling.name }),
        journey: { toId: travelling.id, to: travelling.name, arrivesTick: me.busyUntilTick + 1 },
      });
    }
    if (type === 'abandon_journey') {
      world.setBusy(me.id, world.tick, null);
      world.emit(
        {
          type: 'JourneyAbandoned',
          placeId: me.placeId,
          actorId: me.id,
          visibility: 'local',
          salience: 0.3,
          textKey: 'ev.journeyAbandoned',
          textParams: { actor: me.name, place: travelling ? travelling.name : '' },
        },
        [],
      );
      return json(res, 200, { ok: true, text: t(locale, 'ev.journeyAbandoned', { actor: me.name, place: travelling ? travelling.name : '' }) });
    }

    // An external mind may attach references into its OWN reasoning store. The
    // world records the references and never the content - their memory stays
    // theirs. See ADR-0006.
    const refs = body.externalReasonRefs as { source?: string; refs?: string[] } | undefined;
    const justification: Justification = {
      goalId: null,
      beliefIds: [],
      memoryIds: [],
      score: 0,
      alternatives: [],
      decidedBy: me.mind === 'external' ? 'external' : 'human',
      externalReasonRefs:
        refs && refs.source && Array.isArray(refs.refs)
          ? { source: String(refs.source).slice(0, 40), refs: refs.refs.slice(0, 12).map(String) }
          : null,
    };

    // Resolve NOW, and tell the player what happened.
    //
    // The world runs slowly on purpose, but that was never meant to mean your
    // own acts take an hour to land. Queuing a player's intent until the end of
    // the phase produced the worst possible experience: you hand somebody
    // bread, nothing moves, nothing is said, and your loaf is still in your
    // hands. Slow time belongs in DURATIONS - travel, work, the wait for a
    // letter - not in the gap between deciding and doing.
    //
    // Fairness is preserved by physics, not by the queue: an act sets
    // `busyUntilTick`, so you still get one deed per phase like everyone else.
    // The soft rate limit exists so a scripted client cannot loop; it is not a
    // game mechanic and a person will never reach it.
    if (me.intentQuota <= 0) {
      return json(res, 429, { ok: false, code: 'too_many', reason: 'Too many acts this phase.' });
    }
    run(world.db, 'UPDATE characters SET intent_quota = intent_quota - 1 WHERE id = ?', me.id);

    const intent = world.makeIntent(me.id, type, params, justification);
    const outcome = execute(world, intent);

    if (!outcome.ok) {
      world.recordIntent(intent, false, outcome.reason, null);
      // RENDER THE KEY, DO NOT SHIP IT.
      //
      // The engine has no locale and correctly hands back a key alongside its
      // reason - and this line passed the key straight through, so a player
      // refused at a rung read `bond.block.notDrawn` as though it were a
      // sentence. The engine says what happened; this is the only place that
      // knows what language to say it in.
      const why = outcome.reasonKey
        ? t(locale, outcome.reasonKey)
        : outcome.reason;
      return json(res, 200, {
        ok: false,
        code: outcome.code,
        reason: why,
        reasonKey: outcome.reasonKey ?? null,
      });
    }

    world.recordIntent(intent, true, null, outcome.eventId);
    const ev = world.event(outcome.eventId);

    // The response from whoever was on the receiving end, in the same breath.
    const reply = all<{ text_key: string; text_params: string; payload: string }>(
      world.db,
      `SELECT e.text_key, e.text_params, e.payload FROM events e
         JOIN causal_edges ce ON ce.child_id = e.id
        WHERE ce.parent_id = ? AND e.type = 'Reacted' LIMIT 1`,
      outcome.eventId,
    )[0];
    const shiftKey = reply ? (pj<{ shiftKey?: string | null }>(reply.payload, {}).shiftKey ?? null) : null;
    const shiftParams = reply ? (pj<{ shiftParams?: Record<string, string | number> }>(reply.payload, {}).shiftParams ?? {}) : {};

    // If you spoke to somebody, they answer - in their own words, from their
    // own memory of you. The model runs HERE rather than in the engine, so a
    // tick stays a synchronous pure function and a slow model can never stall
    // the world. If it says nothing, the templated reaction still stands.
    let spoken: { say: string; provider: string; ms: number } | null = null;
    // Anything addressed to somebody deserves an answer. Wiring this to `speak`
    // alone meant a player could ask a direct question and be met with silence,
    // which reads as a broken game rather than a taciturn villager.
    if ((type === 'speak' || type === 'ask_about') && speechConfigured()) {
      const targetId = String(params.to ?? '');
      const target = targetId ? world.character(targetId) : null;
      if (target && target.mind === 'native' && target.alive) {
        const said =
          type === 'ask_about'
            ? String(params.subject ?? '')
            : String(params.text ?? '');
        const heardAs = (String(params.register ?? 'plain') as Register) || 'plain';
        const reply = await speakBack(
          buildDossier(world, target, me, locale),
          said,
          heardAs,
          locale,
        );
        if (reply) {
          spoken = { say: reply.say, provider: reply.provider, ms: reply.ms };
          // What was said is a fact about the world, so it becomes an event and
          // a message the listener can find later - not a string in one reply.
          const mid = world.nextId('msg');
          run(
            world.db,
            `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
             VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0, 1)`,
            mid,
            target.id,
            me.id,
            reply.say,
            reply.register,
            world.tick,
            world.tick,
          );
          world.emit(
            {
              type: 'Said',
              placeId: target.placeId,
              actorId: target.id,
              targetId: me.id,
              visibility: 'local',
              salience: 0.12,
              textKey: 'ev.said',
              textParams: { actor: target.name, said: reply.say },
              payload: { message: mid, provider: reply.provider },
            },
            [{ parentId: outcome.eventId, kind: 'triggered_by', weight: 1 }],
          );
        }
      }
    }

    // And if you did something to somebody, they may do something back - at
    // once, through the same grammar, with no special powers. A villager who is
    // threatened and simply stands there is the clearest possible sign that
    // nothing behind the curtain is alive.
    let answered: { text: string; type: string } | null = null;
    const wronged = ['threaten', 'accuse', 'steal'].includes(type);
    if (wronged) {
      const victimId = String(params.to ?? params.target ?? '');
      const victim = victimId ? world.character(victimId) : null;
      if (victim) {
        const back = reactiveIntent(world, victim, me, type);
        if (back) {
          const res2 = execute(world, back);
          world.recordIntent(back, res2.ok, res2.ok ? null : res2.reason, res2.ok ? res2.eventId : null);
          if (res2.ok) {
            const ev2 = world.event(res2.eventId);
            if (ev2) answered = { text: render(locale, ev2.textKey, ev2.textParams), type: back.type };
          }
        }
      }
    }

    // A WORD TO A MIND THAT IS ELSEWHERE. Speaking to an external or human
    // mind whose controller is not in the room produced pure silence, which
    // read as a broken game. The world answers honestly instead: they heard
    // you; the answer comes when their mind returns to the body.
    if (!answered && (type === 'speak' || type === 'ask_about')) {
      const to2 = world.character(String(params.to ?? ''));
      if (to2 && to2.alive && to2.mind !== 'native') {
        answered = { text: render(locale, 'say.mindElsewhere', { target: to2.name }), type: 'silence' };
      }
    }

    json(res, 200, {
      ok: true,
      intentId: intent.id,
      spoken,
      answered,
      text: ev ? render(locale, ev.textKey, ev.textParams) : null,
      reaction: reply ? render(locale, reply.text_key, pj<Record<string, string | number>>(reply.text_params, {})) : null,
      shift: shiftKey ? render(locale, shiftKey, shiftParams) : null,
      busyUntilTick: (world.character(me.id) ?? me).busyUntilTick,
    });
    return;
  }

  // --- the weekly chronicle, and the year's own goals -----------------------
  //
  // Two read-only projections behind an ordinary session, exactly like
  // /api/news: the chronicle is assembled from PUBLIC events only (the book of
  // the village, one finished 28-tick week a page), and the goals are the
  // session's own character read back to themselves. The wall stands in both.
  // The projections themselves live in chronicle.ts and goals-route.ts.
  if (path === '/api/chronicle') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    const me2 = resolveCharacter(world, accounts, token);
    const reply = chroniclePayload(world, url, locale, me2 ? me2.id : undefined);
    // VERB 3 OF THE MUSE: ?prose=1 asks the local model to write the page as
    // a paragraph. Facts were picked and ordered above; the muse only writes,
    // the guard kills any paragraph that invents a name or a number, and a
    // sleeping GPU simply serves the plain list.
    if (reply.status === 200 && url.searchParams.get('prose') && Array.isArray(reply.body.entries)) {
      const lines = (reply.body.entries as { text: string }[]).map((e) => e.text);
      reply.body.prose = await chronicleProse(world.db, lines, locale);
    }
    return json(res, reply.status, reply.body);
  }

  if (path === '/api/goals') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    return json(res, 200, { ...goalsPayload(world, me, locale), ui: uiStrings(locale) });
  }

  // --- the village news, for players ---------------------------------------
  //
  // The client used to read /api/world for its news and its wealth bar - and
  // /api/world ships every character's purse, memories and feelings, which is
  // why it is admin-only now. What a player legitimately needs from it is two
  // things: the PUBLIC record, and where their own purse stands against the
  // village - a share, never anybody's number. Both are computed here, behind
  // an ordinary session, with nothing private in the payload.
  // THE BROWSER'S CONFESSION BOX. The client beacons its runtime errors here
  // so "u mě to nejde" becomes a stack trace in the server log instead of a
  // guessing game. No auth on purpose - a broken page may have lost its token.
  if (path === '/api/client-log' && req.method === 'POST') {
    const body = await readBody(req);
    console.error('[client]', String(body.build ?? '?'), String(body.msg ?? '').slice(0, 500),
      body.src ? `@ ${body.src}:${body.line}` : '', body.stack ? String(body.stack).slice(0, 800) : '');
    return json(res, 200, { ok: true });
  }

  if (path === '/api/news') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });

    const events = all<{
      id: string; type: string; tick: number; salience: number;
      text_key: string | null; text_params: string | null; actor_id: string | null;
    }>(
      world.db,
      `SELECT id, type, tick, salience, text_key, text_params, actor_id FROM events
        WHERE visibility = 'public'
        ORDER BY tick DESC, rowid DESC LIMIT 80`,
    ).map((e) => {
      let params: Record<string, unknown> = {};
      try { params = e.text_params ? JSON.parse(e.text_params) : {}; } catch { /* line without detail */ }
      return {
        id: e.id, type: e.type, tick: e.tick, day: Math.floor(e.tick / 4) + 1,
        salience: e.salience,
        text: e.text_key ? render(locale, e.text_key, params) : e.type,
        portrait: e.actor_id && e.type !== 'Stolen' ? artUrl(e.actor_id) : null,
        actorId: e.type === 'Stolen' ? null : e.actor_id,
      };
    });

    // The share of the village poorer than you. Computed here so no purse but
    // your own ever crosses the wire.
    const standing2 = one<{ below: number; total: number }>(
      world.db,
      `SELECT
         SUM(CASE WHEN coin < ? THEN 1 ELSE 0 END) AS below,
         COUNT(*) AS total
       FROM characters WHERE alive = 1 AND id != ?`,
      me.coin, me.id,
    );
    const sky2 = one<{ brooding: number }>(world.db, 'SELECT brooding FROM sky WHERE id = 1');

    // VERB 2 OF THE MUSE: what the village is SAYING about what happened -
    // one fact, another mouth, never a new fact. Empty when no model runs.
    let rumours: { text: string; teller: string; tick: number }[] = [];
    if (qwenConfigured()) {
      ensureRumourTable(world.db);
      rumours = all<{ text: string; teller: string; tick: number }>(
        world.db,
        `SELECT r.text, c.name AS teller, r.tick FROM rumours r
           JOIN characters c ON c.id = r.teller_id
          ORDER BY r.tick DESC LIMIT 5`,
      );
    }

    return json(res, 200, {
      tick: world.tick,
      events,
      rumours,
      wealthPercentile: standing2 && standing2.total > 0
        ? Math.round(((standing2.below ?? 0) / standing2.total) * 100)
        : null,
      skyBrooding: Boolean(sky2 && sky2.brooding),
    });
  }

  // --- your people ---------------------------------------------------------
  //
  // The faces that matter to YOU: marriage, blood, work, courtship and the
  // people your own history holds closest - each with a tie label from your
  // side and never one number from inside anybody. See src/adapter/people.ts.
  if (path === '/api/people') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    return json(res, 200, { ...peopleOf(world, me, locale), ui: uiStrings(locale) });
  }

  // --- observer ------------------------------------------------------------
  if (path === '/api/world') {
    // ADMIN ONLY. This view hands out every purse, every need and everybody's
    // whereabouts in one response - it is the truth table, not a perception.
    // It used to be open to anybody who could reach the port, which made the
    // belief wall a decoration; the wall binds minds in the world, and the one
    // party allowed behind it is the administrator.
    if (!adminAccount(accounts, token)) {
      return json(res, accountForSession(accounts, token) ? 403 : 401, { error: 'admin_only' });
    }
    const events = all<{
      id: string; tick: number; type: string; text_key: string; text_params: string;
      salience: number; actor_id: string | null; place_id: string | null;
    }>(
      world.db,
      'SELECT id, tick, type, text_key, text_params, salience, actor_id, place_id FROM events ORDER BY tick DESC, id DESC LIMIT 120',
    );
    const wc = worldClock(world);
    const leftMs = msUntilNextPhase(wc.epochMs, wc.phaseSeconds, Date.now());
    json(res, 200, {
      time: world.time(),
      nextPhaseInMs: leftMs,
      nextPhaseIn: formatCountdown(leftMs),
      phaseSeconds: wc.phaseSeconds,
      places: world.places().map((p) => ({
        ...p,
        art: artUrl(p.id) ?? `/api/place/${p.id}.svg?size=320`,
        here: world.charactersAt(p.id).map((c) => ({ id: c.id, name: c.name, mind: c.mind })),
      })),
      characters: world.allCharacters().map((c) => ({
        id: c.id, name: c.name, mind: c.mind, tier: c.tier, office: c.office,
        alive: c.alive,
        died: c.diedTick === null ? null : {
          day: Math.floor(c.diedTick / 4) + 1,
          cause: t(locale, `death.${c.deathCause ?? 'age'}`),
        },
        portrait: pictureOf(world, 'character', c.id),
        placeId: c.placeId, coin: Math.round(c.coin), standing: Math.round(c.standing * 100) / 100,
        needs: c.needs, busyUntilTick: c.busyUntilTick,
      })),
      ui: uiStrings(locale),
      events: events.map((e) => ({
        id: e.id, tick: e.tick, type: e.type, salience: e.salience,
        actorId: e.actor_id, placeId: e.place_id,
        day: Math.floor(e.tick / 4) + 1,
        portrait: e.actor_id ? (artUrl(e.actor_id) ?? `/api/portrait/${e.actor_id}.svg?size=64`) : null,
        text: render(locale, e.text_key, JSON.parse(e.text_params || '{}')),
      })),
      bonds: all<{ kind: string; a: string; b: string; since: number }>(
        world.db,
        `SELECT b.kind, ca.name AS a, cb.name AS b, b.since FROM bonds b
           JOIN characters ca ON ca.id = b.a_id JOIN characters cb ON cb.id = b.b_id
          WHERE b.until IS NULL ORDER BY b.since DESC LIMIT 30`,
      ).map((b) => ({ ...b, kindText: t(locale, `bond.${b.kind}`) })),
    });
    return;
  }

  // --- a character, as the observer sees them (admin, not in-world) --------
  if (path === '/api/character') {
    // THIS WAS UNAUTHENTICATED AND RETURNED `controllerToken`.
    //
    // Anybody who could reach the port could ask for any character by id and be
    // handed the token that drives their body - a complete account takeover
    // through a URL, and it also spilled the inner state of every inhabitant to
    // anybody who asked: coin, feelings, memories, intents. This is the observer
    // view, and it belongs behind the observer's door.
    //
    // The `...c` spread is the reason it leaked: it hands out every column the
    // row happens to carry, including ones added later by somebody who never
    // saw this line. So the fields are now named one at a time - a spread into
    // a response is a promise to leak whatever anybody adds next.
    //
    // And "signed in" was still the wrong door: any player could read any
    // inhabitant's coin, feelings, memories and intents, which is exactly what
    // the belief wall says a mind in the world may never have. The observer is
    // the administrator; the role is checked, not the login.
    if (!adminAccount(accounts, token)) {
      return json(res, accountForSession(accounts, token) ? 403 : 401, { error: 'admin_only' });
    }
    const id = url.searchParams.get('id') ?? '';
    const c = world.character(id);
    if (!c) return json(res, 404, { error: 'no such character' });
    json(res, 200, {
      character: {
        id: c.id, name: c.name, mind: c.mind, nature: c.nature, gender: c.gender,
        age: c.age, alive: c.alive, placeId: c.placeId, office: c.office,
        standing: c.standing, condition: c.condition, needs: c.needs,
        busyUntilTick: c.busyUntilTick, busyWith: c.busyWith,
        coin: Math.round(c.coin),
      },
      inventory: world.inventory(c.id),
      bonds: getBonds(world.db, c.id).map((b) => ({ ...b, kindText: t(locale, `bond.${b.kind}`) })),
      feelings: all<{ to_id: string; name: string; dims: string; digest: string; interactions: number }>(
        world.db,
        `SELECT r.to_id, ch.name, r.dims, r.digest, r.interactions FROM relationships r
           JOIN characters ch ON ch.id = r.to_id WHERE r.from_id = ?
          ORDER BY r.interactions DESC LIMIT 20`,
        c.id,
      ).map((r) => ({ ...r, dims: JSON.parse(r.dims) })),
      memories: all<{ text_key: string; text_params: string; salience: number; emotion: number; created_tick: number }>(
        world.db,
        'SELECT text_key, text_params, salience, emotion, created_tick FROM memories WHERE character_id = ? ORDER BY salience DESC LIMIT 20',
        c.id,
      ).map((m) => ({
        text: render(locale, m.text_key, JSON.parse(m.text_params || '{}')),
        salience: m.salience, emotion: m.emotion, tick: m.created_tick,
      })),
      recentIntents: all<{ type: string; accepted: number; reject_reason: string | null; justification: string; tick: number }>(
        world.db,
        'SELECT type, accepted, reject_reason, justification, tick FROM intents WHERE actor_id = ? ORDER BY tick DESC LIMIT 12',
        c.id,
      ).map((i) => ({
        type: i.type, accepted: i.accepted === 1, reason: i.reject_reason,
        tick: i.tick, justification: JSON.parse(i.justification || '{}'),
      })),
    });
    return;
  }

  // --- push time forward, for development ---------------------------------
  //
  // World time is derived from how long the world has existed, so "advance"
  // means moving the founding moment backwards. The clock stays the single
  // source of truth; nothing special-cases a manual step.
  if (path === '/api/advance' && req.method === 'POST') {
    if (!opts.dev) return json(res, 403, { error: 'not_in_dev_mode' });
    const body = await readBody(req);
    const by = Math.max(1, Math.min(48, Math.round(Number(body.phases ?? 1))));
    const clock = worldClock(world);
    run(
      world.db,
      'UPDATE world SET epoch_ms = epoch_ms - ? WHERE id = 1',
      by * clock.phaseSeconds * 1000,
    );
    const before = world.tick;
    catchUp();
    return json(res, 200, { ok: true, from: before, to: world.tick, time: world.time() });
  }


/**
 * THE PICTURE FOR THIS SUBJECT, IN THIS SITUATION.
 *
 * Every image site used `artUrl(id)`, which is `existsSync('data/art/<id>.jpg')`
 * and nothing else - so of 220 files on disk, 65 were reachable. The dataset
 * held 196 rows across eight slots (`interior`, `improved`, `full`, `risen`,
 * and the rest) and NONE of the situational ones could ever be chosen, because
 * nothing ever asked the dataset anything.
 *
 * `resolveImage` is what knows that a place you are standing inside shows its
 * interior, that a granary which has risen a level looks different, and that a
 * private slot is refused to a viewer who has no business with it. It falls
 * through to the flat file and then to the procedural woodcut, so this can only
 * ever return more than the old path did, never less.
 */
function pictureOf(
  world: World,
  kind: 'place' | 'character',
  id: string,
  ctx: { viewer?: { id: string; age: number } | null; inside?: boolean; place?: { level?: number } } = {},
  slot: string | null = null,
): string {
  try {
    const found = resolveImage(
      world.db,
      kind,
      id,
      buildContext(world.db, {
        viewer: ctx.viewer ?? null,
        inside: ctx.inside ?? false,
        tick: world.tick,
        day: Math.floor(world.tick / 4) + 1,
        phase: world.time().phase,
      }),
      slot,
    );
    if (found && found.url) return found.url;
  } catch {
    // A picture is never worth an error. ADR-0012: the world does not wait for
    // one and must not fail for one either.
  }
  const flat = artUrl(id);
  if (flat) return flat;
  return kind === 'character' ? `/api/portrait/${id}.svg?size=64` : `/api/place/${id}.svg?size=320`;
}

  // --- the map -------------------------------------------------------------
  //
  // Built from the world graph every time it is asked for, so it can never
  // drift out of step with where things actually are.
  if (path === '/api/map') {
    const me = resolveCharacter(world, accounts, token);
    const places = world.places();
    const byRegion: Record<string, { x: number; y: number }[]> = {};
    // What has already been drawn, so anything unplaced can step around it
    // rather than landing on top of it.
    const drawn: { x: number; y: number }[] = [];

    // WHAT YOU HAVE NOT WALKED TO, THE MAP DOES NOT HAND YOU. Undiscovered
    // places send only a direction label ("cesta do města"), no name, no
    // faces, no shelf - the road is real, the knowledge is earned.
    const disco = me ? discoveredBy(world, me.id).places : null;
    const nodes = places.map((p) => {
      const neighbours = world.exits(p.id).map((e) => e.placeId);
      const at = pointFor(p, neighbours, drawn);
      drawn.push(at);
      (byRegion[p.region] ??= []).push(at);
      const here = world.charactersAt(p.id);
      const route = me ? world.pathTo(me.placeId, p.id) : null;
      const known = !disco || disco.has(p.id) || (me && me.placeId === p.id);
      if (!known) {
        const hintKey = p.region !== (me ? world.place(me.placeId)?.region : 'village')
          ? 'map.roadToTown'
          : p.kind === 'retreat' ? 'map.roadToRidge'
          : ['farm', 'forest', 'mine', 'quarry', 'pasture'].includes(p.kind) ? 'map.roadToLand'
          : 'map.roadUnknown';
        return {
          id: p.id, discovered: false, x: at.x, y: at.y, region: p.region,
          label: t(locale, hintKey),
          travel: me && me.placeId !== p.id ? (route ? route.phases : null) : null,
          youAreHere: false, here: [], sells: [], name: null, kind: null, art: null, owner: null, makes: null, level: 1,
        };
      }
      return {
        id: p.id,
        discovered: true,
        name: p.name,
        kind: p.kind,
        region: p.region,
        x: at.x,
        y: at.y,
        art: artUrl(p.id) ?? `/api/place/${p.id}.svg?size=320`,
        owner: p.ownerId ? (world.character(p.ownerId) ?? { name: null }).name : null,
        // What a shift HERE turns into - the place's own craft, for the
        // place sheet ("čím je zvláštní, co vytváří").
        makes: (() => {
          const rec = recipeOf(world, p.kind);
          if (!rec) return null;
          const nm = (g: string) => t(locale, `good.${g}`);
          return {
            inputs: Object.entries(rec.inputs).map(([g, q]) => ({ good: nm(g), qty: q })),
            outputs: Object.entries(rec.outputs).map(([g, q]) => ({ good: nm(g), qty: q })),
          };
        })(),
        level: p.level ?? 1,
        here: here.map((c) => ({
          id: c.id,
          name: c.name,
          mind: c.mind,
          portrait: pictureOf(world, 'character', c.id, {
            viewer: me ? { id: me.id, age: me.age } : null,
          }),
        })),
        // What it would cost you to go there, right now.
        youAreHere: Boolean(me && me.placeId === p.id),
        travel: me && me.placeId !== p.id ? (route ? route.phases : null) : null,
        // A PRICE LIST IS NOT A SHELF.
        //
        // This used to return only the price, and the client printed it beside
        // the good - so a bakery holding no bread at all advertised "bread 3"
        // and a player who read that as three loaves was told, on trying to buy
        // one, that there were none. The number was true and the sentence it
        // formed was a lie. What is on the shelf has to travel with what it
        // costs, or the two get read as one.
        sells: all<{ good: string; price: number; stock: number }>(
          world.db,
          `SELECT pr.good, pr.price,
                  IFNULL((SELECT i.qty FROM inventory i
                           WHERE i.owner_id = ? AND i.good = pr.good), 0) AS stock
             FROM prices pr WHERE pr.place_id = ? ORDER BY pr.good`,
          p.ownerId,
          p.id,
        ).map((r) => ({
          good: r.good,
          price: Math.round(r.price * 10) / 10,
          stock: Math.round(r.stock * 10) / 10,
          art: `/art/good_${r.good}.jpg`,
        })),
      };
    });

    // Roads, drawn once each rather than twice.
    const seen = new Set<string>();
    const roads: { from: string; to: string; phases: number; crosses: boolean }[] = [];
    for (const p of places) {
      for (const e of world.exits(p.id)) {
        const key = [p.id, e.placeId].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const other = world.place(e.placeId);
        roads.push({
          from: p.id,
          to: e.placeId,
          phases: e.phases,
          crosses: Boolean(other && other.region !== p.region),
        });
      }
    }

    return json(res, 200, {
      you: me ? { id: me.id, at: me.placeId, busyUntilTick: me.busyUntilTick } : null,
      tick: world.tick,
      time: world.time(),
      nodes,
      roads,
      regions: Object.entries(byRegion).map(([id, pts]) => ({
        id,
        label: t(locale, `region.${id}`) === `region.${id}` ? (REGION_LABEL[id] ?? id) : t(locale, `region.${id}`),
        bounds: regionBounds(pts),
      })),
      ui: uiStrings(locale),
    });
  }

  // --- somebody else's page ------------------------------------------------
  //
  // Strictly bounded by the belief rule. You get their face, their name, what
  // the village can see of their standing, and YOUR OWN history with them -
  // never their needs, their purse, their goals or how they feel about you.
  // Wanting to know that is what conversation and gossip are for.
  if (path === '/api/who') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    const them = world.character(url.searchParams.get('id') ?? '');
    if (!them) return json(res, 404, { error: 'no such character' });

    const rel = getRelationship(world.db, me.id, them.id);
    const bond = bondBetween(world.db, me.id, them.id);
    const kind = bond && bond.publicKnowledge ? bond.kind : null;
    const place = world.place(them.placeId);

    // Only the events you could have witnessed, and only those involving you.
    const shared = all<{ tick: number; text_key: string; text_params: string }>(
      world.db,
      `SELECT tick, text_key, text_params FROM events
        WHERE visibility != 'private'
          AND ((actor_id = ? AND target_id = ?) OR (actor_id = ? AND target_id = ?))
        ORDER BY tick DESC LIMIT 20`,
      me.id, them.id, them.id, me.id,
    ).map((e) => ({
      day: Math.floor(e.tick / 4) + 1,
      text: render(locale, e.text_key, pj<Record<string, string | number>>(e.text_params, {})),
    }));

    // What YOU remember of them - your memories, not theirs.
    const memories = all<{ text_key: string; text_params: string; created_tick: number; emotion: number }>(
      world.db,
      `SELECT text_key, text_params, created_tick, emotion FROM memories
        WHERE character_id = ? AND faded = 0 AND subject_ids LIKE ?
        ORDER BY salience DESC LIMIT 12`,
      me.id,
      `%${them.id}%`,
    ).map((m) => ({
      day: Math.floor(m.created_tick / 4) + 1,
      emotion: m.emotion,
      text: render(locale, m.text_key, pj<Record<string, string | number>>(m.text_params, {})),
    }));

    const nat = NATURE_BY_ID.get(them.nature);
    return json(res, 200, {
      id: them.id,
      name: them.name,
      mind: them.mind,
      portrait: pictureOf(world, 'character', them.id),
      // Public facts: an office is worn openly, a keeper of a building is known.
      office: them.office === 'none' ? null : t(locale, `office.${them.office}`),
      keeps: world.places().filter((p) => p.ownerId === them.id).map((p) => p.name),
      standing: Math.round(them.standing * 100),
      at: place ? place.name : null,
      // Subjective: how YOU see them.
      impression: t(locale, impressionKey(rel, kind)),
      bond: kind ? t(locale, `bond.${kind}`) : null,
      met: rel.interactions,
      // Their disposition is only visible once you actually know them.
      nature: rel.dims.familiarity > 0.35 && nat ? t(locale, nat.nameKey) : null,
      // What you can SEE of them, which is not the same as what they have.
      // Their purse and their larder are their own business; a person who has
      // not eaten in five days, on the other hand, looks it. You learn the
      // numbers by talking to them, which is the whole point of talking.
      looks: (() => {
        const st = starvationOf(world.db, them.id, world.tick);
        const out: string[] = [];
        if (st.dying) out.push(t(locale, 'look.starving'));
        else if (st.desperate) out.push(t(locale, 'look.gaunt'));
        else if (st.reserve <= 1) out.push(t(locale, 'look.hungry'));
        else out.push(t(locale, 'look.fed'));
        if (them.coin >= 60) out.push(t(locale, 'look.prosperous'));
        else if (them.coin <= 2) out.push(t(locale, 'look.threadbare'));
        if (them.condition >= 0.75) out.push(t(locale, 'look.strong'));
        else if (them.condition <= 0.3) out.push(t(locale, 'look.frail'));
        return out;
      })(),
      age: them.age,
      // Death is public. Everyone knows who died and what of.
      alive: them.alive,
      died: them.diedTick === null ? null : {
        day: Math.floor(them.diedTick / 4) + 1,
        cause: t(locale, `death.${them.deathCause ?? 'age'}`),
      },
      memories,
      shared,
      // Everything the two of you have actually said, in order. Kept separate
      // from `shared` because a conversation reads as a conversation and a
      // list of deeds does not.
      conversation: all<{ from_id: string; text: string; sent_tick: number }>(
        world.db,
        `SELECT from_id, text, sent_tick FROM messages
          WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND text != ''
          ORDER BY sent_tick, rowid LIMIT 40`,
        me.id, them.id, them.id, me.id,
      ).map((m) => ({ mine: m.from_id === me.id, text: m.text, day: Math.floor(m.sent_tick / 4) + 1 })),
      ui: uiStrings(locale),
    });
  }

  // --- your own page: face, history, and who you know ---------------------
  if (path === '/api/profile') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });

    // What this character remembers. Their own memories, nobody else's.
    const memories = all<{ text_key: string; text_params: string; salience: number; emotion: number; created_tick: number; kind: string }>(
      world.db,
      `SELECT text_key, text_params, salience, emotion, created_tick, kind FROM memories
        WHERE character_id = ? AND faded = 0 ORDER BY created_tick DESC LIMIT 40`,
      me.id,
    ).map((m) => ({
      text: render(locale, m.text_key, pj<Record<string, string | number>>(m.text_params, {})),
      kind: m.kind,
      day: Math.floor(m.created_tick / 4) + 1,
      emotion: m.emotion,
      weight: m.salience,
    }));

    // How this character sees other people. Their view only - never the
    // other side's, and never a number.
    const feelings = all<{ to_id: string; name: string; dims: string; interactions: number }>(
      world.db,
      `SELECT r.to_id, c.name, r.dims, r.interactions FROM relationships r
         JOIN characters c ON c.id = r.to_id
        WHERE r.from_id = ? AND r.interactions > 0
        ORDER BY r.interactions DESC LIMIT 30`,
      me.id,
    ).map((r) => {
      const rel = getRelationship(world.db, me.id, r.to_id);
      const bond = bondBetween(world.db, me.id, r.to_id);
      const kind = bond && bond.publicKnowledge ? bond.kind : null;
      return {
        id: r.to_id,
        name: r.name,
        portrait: artUrl(r.to_id) ?? `/api/portrait/${r.to_id}.svg?size=88`,
        impression: t(locale, impressionKey(rel, kind)),
        bond: kind ? t(locale, `bond.${kind}`) : null,
        met: r.interactions,
      };
    });

    // Everything this character has done that the world recorded.
    const deeds = all<{ tick: number; type: string; text_key: string; text_params: string; salience: number }>(
      world.db,
      `SELECT tick, type, text_key, text_params, salience FROM events
        WHERE actor_id = ? ORDER BY tick DESC, rowid DESC LIMIT 40`,
      me.id,
    ).map((e) => ({
      day: Math.floor(e.tick / 4) + 1,
      type: e.type,
      text: render(locale, e.text_key, pj<Record<string, string | number>>(e.text_params, {})),
      weight: e.salience,
    }));

    const nat = NATURE_BY_ID.get(me.nature);
    return json(res, 200, {
      id: me.id,
      nick: me.name,
      mind: me.mind,
      nature: me.nature,
      natureName: nat ? t(locale, nat.nameKey) : me.nature,
      gender: me.gender,
      age: me.age,
      office: me.office === 'none' ? null : t(locale, `office.${me.office}`),
      standing: me.standing,
      age: me.age,
      condition: Math.round(me.condition * 100),
      alive: me.alive,
      died: me.diedTick === null ? null : {
        day: Math.floor(me.diedTick / 4) + 1,
        cause: t(locale, `death.${me.deathCause ?? 'age'}`),
      },
      // How long since the last meal, so the clock is never a surprise.
      hunger: (() => {
        const s = starvationOf(world.db, me.id, world.tick);
        return { days: s.days, daysLeft: s.daysLeft, desperate: s.desperate, dying: s.dying };
      })(),
      coin: Math.round(me.coin),
      inventory: world.inventory(me.id),
      goodsArt: Object.fromEntries(
        Object.keys(world.inventory(me.id)).map((g) => [g, `/art/good_${g}.jpg`]),
      ),
      place: (world.place(me.placeId) ?? { name: '?' }).name,
      // Cache-busted: a player who has just drawn their own face should see it,
      // not the browser's memory of the old one.
      portrait: (pictureOf(world, 'character', me.id)) + `${artUrl(me.id) ? '?v=' : '&v='}${portraitVersion(me.id)}`,
      rendered: Boolean(artUrl(me.id)),
      // The prompt the world would use, offered as a starting point rather than
      // imposed - it is your face.
      suggestedPrompt: renderPrompt(me).prompt,
      canRender: provider() !== 'none',
      memories,
      feelings,
      deeds,
    });
  }

  // Render your own likeness from your own words. The seed stays tied to your
  // id, so it is still recognisably you rather than a different person each
  // time somebody presses the button.
  if (path === '/api/portrait' && req.method === 'POST') {
    const me = resolveCharacter(world, accounts, token);
    if (!me) return json(res, 401, { error: 'not_embodied' });
    if (provider() === 'none') return json(res, 503, { error: 'no_renderer' });
    const body = await readBody(req);
    const own = String(body.prompt ?? '').trim().slice(0, 600);
    const base = renderPrompt(me);
    const prompt = own.length > 8 ? `${own}, ${STYLE}` : base.prompt;
    try {
      const url = await renderTo(me.id, {
        prompt,
        negative: base.negative,
        seed: base.seed,
        shape: 'square',
      });
      return json(res, 200, { ok: true, portrait: url, prompt });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err instanceof Error ? err.message : err) });
    }
  }

  // --- why did this happen -------------------------------------------------
  if (path === '/api/why') {
    const id = url.searchParams.get('event') ?? '';
    const ev = world.event(id);
    if (!ev) return json(res, 404, { error: 'no such event' });
    const chain = world.why(id);
    json(res, 200, {
      event: { id: ev.id, tick: ev.tick, type: ev.type, text: render(locale, ev.textKey, ev.textParams) },
      // An empty chain is an honest answer. The world does not invent a story
      // when no causal edge was recorded.
      causes: chain.map((c) => ({
        id: c.event.id, tick: c.event.tick, kind: c.kind, depth: c.depth,
        text: render(locale, c.event.textKey, c.event.textParams),
      })),
    });
    return;
  }

  // --- live stream ---------------------------------------------------------
  if (path === '/api/stream') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    const client: Client = { res, locale };
    clients.add(client);
    req.on('close', () => clients.delete(client));
    return;
  }

  json(res, 404, { error: 'no such endpoint' });
}

function broadcast(world: World, report: TickReport): void {
  if (clients.size === 0) return;
  const fresh = all<{ id: string; text_key: string; text_params: string; salience: number; type: string }>(
    world.db,
    'SELECT id, text_key, text_params, salience, type FROM events WHERE tick = ? ORDER BY salience DESC LIMIT 25',
    report.tick,
  );
  for (const c of clients) {
    const payload = {
      ...report,
      events: fresh.map((e) => ({
        id: e.id,
        type: e.type,
        salience: e.salience,
        moment: isMoment(e.type),
        text: render(c.locale, e.text_key, JSON.parse(e.text_params || '{}')),
      })),
    };
    c.res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

/**
 * One token does everything: it identifies the account, and an account has at
 * most one living body in the world. There is no separate world token to lose
 * track of.
 */
function resolveCharacter(world: World, accounts: DB, token: string) {
  if (!token) return null;
  const account = accountForSession(accounts, token);
  if (account) {
    const id = characterForAccount(world.db, account.id);
    return id ? world.character(id) : null;
  }
  // Fall back to a direct controller token, which is how a headless client can
  // be handed a body without an account.
  return world.characterByToken(token);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
