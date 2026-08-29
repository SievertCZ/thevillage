// RETENTION - the return experience, the personal arc, and anticipation.
//
// Three read-only projections over the world, built for a client that wants to
// welcome a player back ("while you were away"), show them their own story so
// far, and give them something to look forward to. Nothing here mutates the
// world except one side table: `player_last_seen`, which remembers the tick a
// player last observed at, so the digest knows where "away" began.
//
// THE BELIEF WALL HOLDS EVERYWHERE IN THIS FILE. The digest only reports
// public events, and only about people the player actually knows (their OWN
// relationship row, familiarity above a threshold). The arc is the player's
// own record - their caste, their trades, their children, their history - and
// the privacy wall does not apply to yourself. The anticipation feed reads
// world-public state (season, sky, war) plus the player's own private clocks
// (their journey, their pregnancy), never anybody else's.
//
// Never an LLM call in here: every one of these answers in milliseconds.

import type { DB } from '../core/db.ts';
import { all, one, run, pj } from '../core/db.ts';
import type { Character, ID, Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { towardYou } from '../world/perception.ts';
import { casteOf, whatTheNextRungNeeds, CASTE_FLOOR, CASTE_KEY } from '../world/caste.ts';
import { callingOf, tradesOf } from '../world/skill.ts';
import { bondBetween, getRelationship, impressionKey, rungState } from '../world/relationships.ts';
import { childrenOf, pregnancyOf, showing } from '../world/birth.ts';
import { PHASES_PER_YEAR, seasonAt, phasesUntilGrowing } from '../world/seasons.ts';
import { warIntensity } from '../world/warfare.ts';
import { artUrl } from '../visual/render.ts';

// ---------------------------------------------------------------------------
// Last seen
// ---------------------------------------------------------------------------

/**
 * A side table rather than a column on `characters`: the characters schema
 * belongs to the core, and when a player was last LOOKING is a fact about the
 * session layer, not about the person in the world.
 */
export function ensureRetentionTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS player_last_seen (
      character_id   TEXT PRIMARY KEY,
      last_seen_tick INTEGER NOT NULL,
      seen_at_ms     INTEGER NOT NULL DEFAULT 0
    );
  `);
}

export function lastSeenOf(db: DB, characterId: ID): number | null {
  ensureRetentionTables(db);
  const r = one<{ last_seen_tick: number }>(
    db, 'SELECT last_seen_tick FROM player_last_seen WHERE character_id = ?', characterId,
  );
  return r ? r.last_seen_tick : null;
}

/** Called from /api/observe: looking at the world is what "seen" means. */
export function touchLastSeen(db: DB, characterId: ID, tick: number): void {
  ensureRetentionTables(db);
  run(
    db,
    `INSERT INTO player_last_seen (character_id, last_seen_tick, seen_at_ms) VALUES (?, ?, ?)
     ON CONFLICT(character_id) DO UPDATE SET last_seen_tick = excluded.last_seen_tick,
                                             seen_at_ms = excluded.seen_at_ms`,
    characterId, tick, Date.now(),
  );
}

// ---------------------------------------------------------------------------
// Moments
// ---------------------------------------------------------------------------

/**
 * Event types that deserve big presentation. The client styles on this flag
 * rather than keeping its own list, so the two can never drift apart.
 */
const MOMENT_TYPES = new Set([
  'Born', 'BornOutsideMarriage', 'Stillbirth',
  'Married', 'Bond',
  'Hailstorm', 'LevyCalled', 'Conscripted', 'ReturnedFromWar',
  'Slaughtered', 'EstateShared', 'PublicWorks',
]);

export function isMoment(type: string): boolean {
  // Every kind of death is a moment, however the engine spells it.
  return MOMENT_TYPES.has(type) || type.startsWith('Died');
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** How well you must know somebody before their news is your news. */
const KNOWN_FAMILIARITY = 0.2;

/** With no recorded last-seen, the digest looks back one week, never forever. */
const DEFAULT_LOOKBACK = 28;

const dayOf = (tick: number): number => Math.floor(tick / 4) + 1;

const portraitOf = (id: ID | null): string | null =>
  id ? (artUrl(id) ?? `/api/portrait/${id}.svg?size=96`) : null;

/**
 * Same nested-key resolution the adapter uses for events: params that are
 * themselves keys (`good.bread`, `office.bailiff`) render first.
 */
function renderText(locale: Locale, key: string, params: Record<string, unknown>): string {
  const resolved: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    resolved[k] =
      typeof v === 'string' && /^(good|office|phase|bond|imp|inj)\./.test(v)
        ? t(locale, v)
        : (v as string | number);
  }
  return t(locale, key, resolved);
}

// ---------------------------------------------------------------------------
// GET /api/since - the away digest
// ---------------------------------------------------------------------------

export type DigestItem = {
  kind: 'toYou' | 'people' | 'world';
  id: string;
  type: string;
  day: number;
  salience: number;
  moment: boolean;
  /** Portrait of whoever the item is about, or null for pure world news. */
  portrait: string | null;
  text: string;
  byId?: ID | null;
  by?: string;
  /** How many near-identical rows this line stands for (toYou only). */
  times?: number;
  /** "That is the third time this week", when there is a pattern. */
  pattern?: string | null;
};

/** Public news about people. Only these types are ever reported second-hand. */
const PEOPLE_NEWS = new Set([
  'Born', 'BornOutsideMarriage', 'Stillbirth',
  'Died', 'DiedOfIllness',
  'Bond', 'Married',
  'Conscripted', 'ReturnedFromWar',
  'TookIll', 'Recovered',
  'Slaughtered', 'Inherited',
]);

/** World headlines: no person needed, everybody hears them. */
const WORLD_NEWS = new Set([
  'WarNews', 'LevyCalled', 'Hailstorm', 'Murrain',
  'SkyBrooding', 'SkyCleared', 'FieldsShut', 'Sown',
  'PublicWorks', 'EstateShared',
]);

const CAP_TO_YOU = 12;
const CAP_PEOPLE = 10;
const CAP_WORLD = 6;
const CAP_TOTAL = 24;

export function sinceDigest(world: World, me: Character, locale: Locale): {
  sinceTick: number;
  sinceDay: number;
  firstVisit: boolean;
  awayPhases: number;
  awayDays: number;
  now: { tick: number; day: number; phase: string };
  title: string;
  empty: string | null;
  counts: { toYou: number; people: number; world: number };
  items: DigestItem[];
} {
  const db = world.db;
  const last = lastSeenOf(db, me.id);
  const since = last ?? Math.max(0, world.tick - DEFAULT_LOOKBACK);

  // --- (a) done TO you, through the one machinery that owns that judgement --
  //
  // One line per person per kind of act. The stream itself repeats - six
  // flowers are six rows - but the repetition is already NAMED on the newest
  // row ("the third time this week"), so the digest keeps that one and lets
  // the copies go. A digest that says the same sentence four times is a log.
  const collapsed = new Map<string, DigestItem & { times: number }>();
  for (const tw of towardYou(world, me, since)) {
    // A theft is anonymous ON PURPOSE - the event says "someone", and whether
    // the victim ever learns the hand behind it is a separate question the
    // world answers elsewhere. A portrait here would answer it for free.
    const anonymous = tw.type === 'Stolen';
    const text = renderText(locale, tw.text.key, tw.text.params ?? {});
    const key = anonymous ? `anon|${tw.type}|${text}` : `${tw.byId}|${tw.type}`;
    const already = collapsed.get(key);
    if (already) {
      // Newest first in the source, so the kept line is the freshest; the
      // copies only raise the count.
      already.times += 1;
      continue;
    }
    collapsed.set(key, {
      kind: 'toYou',
      id: tw.id,
      type: tw.type,
      day: tw.day,
      salience: tw.salience,
      moment: isMoment(tw.type),
      portrait: anonymous ? null : portraitOf(tw.byId),
      text,
      byId: anonymous ? null : tw.byId,
      by: anonymous ? '' : tw.by,
      times: 1,
      pattern: tw.pattern
        ? renderText(locale, tw.pattern.key, tw.pattern.params ?? {})
        : null,
    });
  }
  const toYou: DigestItem[] = [...collapsed.values()].slice(0, CAP_TO_YOU);

  // --- (b) news about people you know --------------------------------------
  //
  // "Know" is YOUR OWN relationship row: familiarity above the threshold. The
  // wall holds because only PUBLIC events are read - a private bond, a secret
  // pregnancy, somebody's purse, never cross this line.
  const known = new Set<string>(
    all<{ to_id: string; dims: string }>(
      db,
      'SELECT to_id, dims FROM relationships WHERE from_id = ? AND interactions > 0',
      me.id,
    )
      .filter((r) => (pj<Record<string, number>>(r.dims, {}).familiarity ?? 0) > KNOWN_FAMILIARITY)
      .map((r) => r.to_id),
  );

  const peopleRows = all<{
    id: string; tick: number; type: string; actor_id: string | null; target_id: string | null;
    text_key: string; text_params: string; payload: string; salience: number;
  }>(
    db,
    `SELECT id, tick, type, actor_id, target_id, text_key, text_params, payload, salience
       FROM events
      WHERE tick >= ? AND visibility = 'public'
      ORDER BY tick DESC, rowid DESC LIMIT 400`,
    since,
  ).filter(
    (r) =>
      PEOPLE_NEWS.has(r.type) &&
      r.actor_id !== me.id &&
      r.target_id !== me.id &&
      ((r.actor_id && known.has(r.actor_id)) || (r.target_id && known.has(r.target_id))),
  );

  const people: DigestItem[] = peopleRows.slice(0, CAP_PEOPLE).map((r) => {
    const params = pj<Record<string, unknown>>(r.text_params, {});
    // Bond events are emitted with empty name params and a key the dictionaries
    // do not carry, so they are rendered here from what the event actually
    // holds: who, and what kind of bond. Public bonds only - already filtered.
    let text: string;
    if (r.type === 'Bond') {
      const kind = String(pj<{ kind?: string }>(r.payload, {}).kind ?? 'companion');
      const a = r.actor_id ? (world.character(r.actor_id)?.name ?? '') : '';
      const b = r.target_id ? (world.character(r.target_id)?.name ?? '') : '';
      text = t(locale, `bondNews.${kind}`, { a, b });
    } else {
      text = renderText(locale, r.text_key || `ev.${r.type}`, params);
    }
    const whoId = r.actor_id && known.has(r.actor_id) ? r.actor_id : r.target_id;
    return {
      kind: 'people',
      id: r.id,
      type: r.type,
      day: dayOf(r.tick),
      salience: r.salience,
      moment: isMoment(r.type),
      portrait: portraitOf(whoId ?? null),
      byId: r.actor_id,
      by: r.actor_id ? (world.character(r.actor_id)?.name ?? '') : '',
      text,
    };
  });

  // --- (c) world headlines --------------------------------------------------
  // One per type, the most recent: three WarNews in a fortnight is one
  // headline, not three lines of log.
  const seenType = new Set<string>();
  const headlines: DigestItem[] = [];
  const headlineRows = all<{
    id: string; tick: number; type: string; text_key: string; text_params: string; salience: number;
  }>(
    db,
    `SELECT id, tick, type, text_key, text_params, salience FROM events
      WHERE tick >= ? AND visibility = 'public'
      ORDER BY tick DESC, rowid DESC LIMIT 400`,
    since,
  );
  for (const r of headlineRows) {
    if (!WORLD_NEWS.has(r.type) || seenType.has(r.type)) continue;
    seenType.add(r.type);
    headlines.push({
      kind: 'world',
      id: r.id,
      type: r.type,
      day: dayOf(r.tick),
      salience: r.salience,
      moment: isMoment(r.type),
      portrait: null,
      text: renderText(locale, r.text_key || `ev.${r.type}`, pj<Record<string, unknown>>(r.text_params, {})),
    });
    if (headlines.length >= CAP_WORLD) break;
  }

  // --- rank and cap ---------------------------------------------------------
  // A digest of two hundred rows is a log. What was done TO you outranks news
  // about others at equal salience; world colour comes last.
  const score = (i: DigestItem): number =>
    i.salience + (i.kind === 'toYou' ? 0.15 : i.kind === 'world' ? -0.05 : 0);
  const items = [...toYou, ...people, ...headlines]
    .sort((a, b) => score(b) - score(a) || b.day - a.day)
    .slice(0, CAP_TOTAL);

  const awayPhases = Math.max(0, world.tick - since);
  return {
    sinceTick: since,
    sinceDay: dayOf(since),
    firstVisit: last === null,
    awayPhases,
    awayDays: Math.floor(awayPhases / 4),
    now: world.time(),
    title: t(locale, 'since.title'),
    empty: items.length === 0 ? t(locale, 'since.empty') : null,
    counts: { toYou: toYou.length, people: people.length, world: headlines.length },
    items,
  };
}

// ---------------------------------------------------------------------------
// GET /api/arc - the player's own story so far
// ---------------------------------------------------------------------------

/** The event types that mark a "first", in the order a life tends to take. */
const FIRSTS: { key: string; types: string[] }[] = [
  { key: 'first.shift', types: ['Worked'] },
  { key: 'first.harvest', types: ['Gathered'] },
  { key: 'first.sale', types: ['Sold'] },
  { key: 'first.hire', types: ['Hired'] },
  { key: 'first.kiss', types: ['Kissed'] },
  { key: 'first.married', types: [] }, // read from bonds, below
  { key: 'first.child', types: [] }, // read from bonds, below
];

export function arcOf(world: World, me: Character, locale: Locale): Record<string, unknown> {
  const db = world.db;

  // --- caste: where you stand and what the next rung wants ------------------
  const caste = casteOf(db, me);
  const next = whatTheNextRungNeeds(db, me);
  const floorHere = CASTE_FLOOR[caste.rank] ?? 0;
  const floorNext = CASTE_FLOOR[Math.min(next.rank, CASTE_FLOOR.length - 1)] ?? floorHere;
  const span = Math.max(1, floorNext - floorHere);
  const progress = next.reachable
    ? Math.max(0, Math.min(1, (me.coin - floorHere) / span))
    : 1;

  // --- trades: what your hands have learned ---------------------------------
  const trades = tradesOf(db, me.id).map((tr) => ({
    trade: tr.trade,
    name: t(locale, `trade.${tr.trade}`),
    shifts: tr.shifts,
    skill: Math.round(tr.skill * 100) / 100,
  }));
  const calling = callingOf(db, me.id);

  // --- the people who matter: top relationships with the rung reached -------
  const relationships = all<{ to_id: string; name: string; interactions: number }>(
    db,
    `SELECT r.to_id, c.name, r.interactions FROM relationships r
       JOIN characters c ON c.id = r.to_id
      WHERE r.from_id = ? AND r.interactions > 0
      ORDER BY r.interactions DESC LIMIT 8`,
    me.id,
  ).map((r) => {
    const rel = getRelationship(db, me.id, r.to_id);
    const bond = bondBetween(db, me.id, r.to_id);
    const kind = bond && bond.publicKnowledge ? bond.kind : null;
    // The rung is OUR shared history - the player lived every step of it.
    const rung = rungState(db, me.id, r.to_id).reached;
    return {
      id: r.to_id,
      name: r.name,
      portrait: portraitOf(r.to_id),
      met: r.interactions,
      impression: t(locale, impressionKey(rel, kind, rung)),
      bond: kind ? t(locale, `bond.${kind}`) : null,
      bondKind: kind,
      rung,
    };
  });

  // --- children -------------------------------------------------------------
  const children = childrenOf(db, me.id).map((c) => ({
    ...c,
    portrait: portraitOf(c.id),
  }));

  // --- property, with levels ------------------------------------------------
  const property = all<{ id: string; name: string; kind: string; level: number; hectares: number }>(
    db,
    'SELECT id, name, kind, level, hectares FROM places WHERE owner_id = ? ORDER BY level DESC, name',
    me.id,
  ).map((p) => ({
    id: p.id, name: p.name, kind: p.kind, level: p.level,
    hectares: Math.round(p.hectares * 10) / 10,
    art: artUrl(p.id) ?? `/api/place/${p.id}.svg?size=160`,
  }));

  // --- firsts: the days a life turned --------------------------------------
  const firsts: { key: string; day: number; text: string }[] = [];
  for (const f of FIRSTS) {
    let tick: number | null = null;
    if (f.key === 'first.married') {
      const r = one<{ since: number }>(
        db,
        `SELECT MIN(since) AS since FROM bonds
          WHERE kind = 'spouse' AND (a_id = ? OR b_id = ?)`,
        me.id, me.id,
      );
      tick = r && r.since !== null ? r.since : null;
    } else if (f.key === 'first.child') {
      const r = one<{ since: number }>(
        db,
        "SELECT MIN(since) AS since FROM bonds WHERE kind = 'parent' AND a_id = ?",
        me.id,
      );
      tick = r && r.since !== null ? r.since : null;
    } else {
      const placeholders = f.types.map(() => '?').join(',');
      const r = one<{ tick: number }>(
        db,
        `SELECT MIN(tick) AS tick FROM events
          WHERE type IN (${placeholders}) AND (actor_id = ? OR target_id = ?)`,
        ...f.types, me.id, me.id,
      );
      tick = r && r.tick !== null ? r.tick : null;
    }
    if (tick === null) continue;
    const day = dayOf(tick);
    firsts.push({ key: f.key, day, text: t(locale, f.key, { day }) });
  }
  firsts.sort((a, b) => a.day - b.day);

  return {
    id: me.id,
    nick: me.name,
    day: world.time().day,
    title: t(locale, 'arc.title'),
    caste: {
      rank: caste.rank,
      key: caste.key,
      name: t(locale, caste.key),
      standing: caste.standing,
      ceiling: caste.ceiling,
      progress: Math.round(progress * 100) / 100,
      next: next.reachable
        ? {
            rank: next.rank,
            key: CASTE_KEY[next.rank],
            name: t(locale, CASTE_KEY[next.rank]),
            coinShort: Math.round(next.coinShort),
            needsProperty: next.needsProperty,
            text: next.needsProperty
              ? t(locale, 'arc.nextRungProperty', { next: t(locale, CASTE_KEY[next.rank]) })
              : t(locale, 'arc.nextRung', {
                  next: t(locale, CASTE_KEY[next.rank]),
                  coin: Math.round(next.coinShort),
                }),
          }
        : { text: t(locale, 'arc.atTop') },
    },
    trades,
    calling: calling
      ? {
          trade: calling.trade,
          name: t(locale, `trade.${calling.trade}`),
          skill: Math.round(calling.skill * 100) / 100,
          text: t(locale, 'arc.calling', { trade: t(locale, `trade.${calling.trade}`) }),
        }
      : { text: t(locale, 'arc.noCalling') },
    relationships,
    children,
    property,
    firsts,
  };
}

// ---------------------------------------------------------------------------
// GET /api/coming - anticipation
// ---------------------------------------------------------------------------

export type ComingItem = {
  key: string;
  params: Record<string, string | number>;
  /** When it lands, or null for a state with no fixed hour. */
  atTick: number | null;
  day: number | null;
  text: string;
};

export function comingUp(world: World, me: Character, locale: Locale): {
  now: { tick: number; day: number; phase: string };
  season: { season: string; phasesUntilTurn: number; turnsAtTick: number };
  title: string;
  items: ComingItem[];
} {
  const db = world.db;
  const tick = world.tick;
  const items: ComingItem[] = [];

  const push = (key: string, params: Record<string, string | number>, atTick: number | null) => {
    items.push({
      key,
      params,
      atTick,
      day: atTick === null ? null : dayOf(atTick),
      text: t(locale, key, params),
    });
  };

  // --- the season, and when it turns ---------------------------------------
  const season = seasonAt(tick);
  const half = PHASES_PER_YEAR / 2;
  const into = ((tick % PHASES_PER_YEAR) + PHASES_PER_YEAR) % PHASES_PER_YEAR;
  const phasesUntilTurn = season === 'growing' ? half - into : phasesUntilGrowing(tick);
  const turnsAtTick = tick + phasesUntilTurn;
  push(
    season === 'growing' ? 'coming.winterComes' : 'coming.springComes',
    { phases: phasesUntilTurn },
    turnsAtTick,
  );

  // --- the sky --------------------------------------------------------------
  // The table belongs to the shocks module and may not exist in a young world.
  try {
    const sky = one<{ brooding: number }>(db, 'SELECT brooding FROM sky WHERE id = 1');
    if (sky && sky.brooding > 0) push('coming.skyBrooding', {}, null);
  } catch {
    /* no sky table, no forecast */
  }

  // --- your own road --------------------------------------------------------
  if (me.busyWith && me.busyWith.startsWith('travel:') && me.busyUntilTick >= tick) {
    const dest = world.place(me.busyWith.slice('travel:'.length));
    if (dest) {
      // Arrivals resolve at the top of the tick after busyUntilTick.
      push('coming.travel', { place: dest.name }, me.busyUntilTick + 1);
    }
  }

  // --- a child on the way: your own, or your spouse's -----------------------
  // Your own pregnancy is yours to know. A spouse's is included only when the
  // world would let you know it: it is public, it is showing, or the child is
  // yours. Nobody else's pregnancy ever appears here.
  const own = pregnancyOf(db, me.id);
  if (own) push('coming.childDue', {}, own.dueTick);
  const partners = all<{ a_id: string; b_id: string }>(
    db,
    `SELECT a_id, b_id FROM bonds
      WHERE kind IN ('spouse', 'betrothed') AND until IS NULL AND (a_id = ? OR b_id = ?)`,
    me.id, me.id,
  );
  for (const b of partners) {
    const otherId = b.a_id === me.id ? b.b_id : b.a_id;
    if (otherId === me.id) continue;
    const p = pregnancyOf(db, otherId);
    if (p && (p.known || showing(p, tick) || p.fatherId === me.id)) {
      const other = world.character(otherId);
      push('coming.childDueSpouse', { other: other ? other.name : '' }, p.dueTick);
    }
  }

  // --- the war beyond the hills ---------------------------------------------
  const war = warIntensity(db);
  if (war > 0.05) push('coming.war', { pct: Math.round(war * 100) }, null);
  // If the levy took YOU, when you come home is the only date that matters.
  const conscript = one<{ returns_tick: number | null }>(
    db, 'SELECT returns_tick FROM conscripts WHERE character_id = ?', me.id,
  );
  if (conscript) push('coming.return', {}, conscript.returns_tick ?? null);

  // --- work in progress where you stand -------------------------------------
  const commissions = all<{
    id: string; place_id: string; target_level: number;
    labour_need: number; labour_done: number; wage: number;
  }>(
    db,
    'SELECT id, place_id, target_level, labour_need, labour_done, wage FROM commissions WHERE place_id = ? AND closed_tick IS NULL',
    me.placeId,
  );
  for (const c of commissions) {
    const place = world.place(c.place_id);
    push(
      'coming.commission',
      {
        place: place ? place.name : c.place_id,
        left: Math.max(0, c.labour_need - c.labour_done),
        wage: Math.round(c.wage * 10) / 10,
      },
      null,
    );
  }

  // Soonest first; the undated states close the list.
  items.sort((a, b) => (a.atTick ?? Infinity) - (b.atTick ?? Infinity));

  return {
    now: world.time(),
    season: { season, phasesUntilTurn, turnsAtTick },
    title: t(locale, 'coming.title'),
    items,
  };
}
