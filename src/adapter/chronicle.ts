// THE WEEKLY CHRONICLE - "Kronika obce".
//
// A village keeps a book: once a week somebody with decent handwriting sets
// down what actually happened - who was born, who was buried, who married,
// what the sky did, what the manor took. This file is that book, assembled on
// demand from the PUBLIC event log and nothing else.
//
// THE BELIEF WALL HOLDS. Every row read here carries visibility = 'public',
// enforced in the query itself, and the salience floor below keeps the book
// to the kinds of news a village would genuinely record - never a purse, a
// need, a motive or a private bond. A chronicle is the village's shared
// memory, so it contains only what the village shared.
//
// A WEEK IS 28 TICKS - four phases a day, seven days. Only FINISHED weeks are
// served: the book is written when the week is over, not while it happens,
// which is also what makes it deterministic - the same week of the same world
// renders the same chronicle forever.

import { all, one, pj, run } from '../core/db.ts';
import type { ID, Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { artUrl } from '../visual/render.ts';

/** Four phases a day, seven days: the village week. */
export const WEEK_TICKS = 28;

// ---------------------------------------------------------------------------
// What counts as news - a floor, not a ledger.
//
// Shared by the book (below) and by the away digest (retention.ts imports
// these). This used to be hand-maintained type whitelists, and they rotted
// the way every hand-kept mirror of the engine rots: bonds became
// `Bond:<kind>` and every wedding silently vanished from both surfaces;
// elections, taxes and relief were added to the engine and never listed.
// Measured on a 60-day run the digest delivered 9 % of high-salience events.
//
// So selection is INVERTED: any public event loud enough clears the floor
// unless it is on the short exclusion list of routine hum. The next event
// type someone adds to the engine is recorded by default; a whitelist drops
// the unknown silently, which is the worst failure mode a story surface has.
// ---------------------------------------------------------------------------

/** Below this, a public event is the world's hum, not the village's news. */
export const NEWS_FLOOR = 0.5;

/**
 * The routine hum: public, occasionally loud, never chronicle or news. Kept
 * short on purpose - everything else earns its way in through salience alone.
 * Words (Spoke/Asked/...) are excluded because conversation reaches a player
 * through the voice surfaces, not because it is unimportant.
 */
export const ROUTINE_NEWS = new Set([
  'PriceChanged', 'PriceDrift',
  'Spoke', 'Said', 'Asked', 'Responded', 'Gossiped', 'Reacted',
  'Worked', 'WorkedPublic', 'Rested', 'Ate', 'Waited', 'Moved', 'Arrived',
  'Bought', 'Sold', 'Gathered', 'Stored',
  'KeepPaid', 'KeepSettled',
  // Loud in salience but intimate in nature; the world marks these public for
  // its own bookkeeping. They reach a player through their own surfaces.
  'Conceived', 'PrivateHour',
]);

export const isNews = (type: string, salience: number): boolean =>
  salience >= NEWS_FLOOR && !ROUTINE_NEWS.has(type);

/**
 * One thread, one entry. An announcement and its resolution are the same
 * story, and the resolution is the sentence worth saying: "Bela Ruskin won
 * the bailiff's seat", never three rows about a seat falling vacant. Rank 0
 * is an announcement (the thing is still open), 2 a resolution (settled);
 * unknown types sit at 1, so a thread keeps its loudest known state.
 */
const RESOLUTION_RANK: Record<string, number> = {
  ElectionCalled: 0, LevyCalled: 0, SkyBrooding: 0, TookIll: 0,
  PublicWorksCommissioned: 0, OfficeVacated: 0,
  // A candidacy says more than the bare call, less than the count.
  OfficeClaimed: 1,
  ElectionDecided: 2, ElectionDeserted: 2, OfficeTaken: 2,
  ReturnedFromWar: 2, Recovered: 2, SkyCleared: 2, PublicWorks: 2,
  HarvestFeast: 2, ReliefDistributed: 2,
};
export const resolutionRank = (type: string): number =>
  RESOLUTION_RANK[type] ?? (type.startsWith('Died') ? 2 : 1);

/** The office-election family shares one thread per seat's saga. */
const OFFICE_THREADS = new Set([
  'ElectionCalled', 'ElectionDecided', 'ElectionDeserted',
  'OfficeVacated', 'OfficeTaken', 'OfficeClaimed',
]);

export function threadKeyOf(r: { type: string; payload?: string; text_params?: string }): string | null {
  const p = pj<Record<string, unknown>>(r.payload ?? '{}', {});
  if (OFFICE_THREADS.has(r.type)) {
    // One thread per SEAT, not per election id: the vacancy, the candidacies
    // and the decision are one saga, and the reader is told its latest state.
    const office = typeof p.office === 'string'
      ? p.office
      // Some emitters carry the office only in the text params, as a key
      // ('office.bailiff'); strip the prefix so both spellings share a thread.
      : String(pj<Record<string, unknown>>(r.text_params ?? '{}', {}).office ?? '').replace(/^office\./, '');
    if (office) return `office|${office}`;
    if (typeof p.electionId === 'string') return `el|${p.electionId}`;
  }
  return null;
}

/**
 * Bond events come in two spellings - the engine's `Bond:<kind>` with real
 * name params, and content-authored `Bond` with empty params and the kind in
 * the payload. Both render here from what the event actually holds. Public
 * bonds only - every caller filters on visibility before this.
 */
export function bondText(
  world: World, locale: Locale,
  r: { type: string; actor_id: string | null; target_id: string | null; payload?: string; text_key?: string; text_params?: string },
): string | null {
  if (r.type !== 'Bond' && !r.type.startsWith('Bond:')) return null;
  const params = pj<Record<string, unknown>>(r.text_params ?? '{}', {});
  if (r.text_key && typeof params.actor === 'string' && params.actor !== '') {
    return renderText(locale, r.text_key, params as Record<string, unknown>);
  }
  const kind = r.type.startsWith('Bond:')
    ? r.type.slice('Bond:'.length)
    : String(pj<{ kind?: string }>(r.payload ?? '{}', {}).kind ?? 'companion');
  const a = r.actor_id ? (world.character(r.actor_id)?.name ?? '') : '';
  const b = r.target_id ? (world.character(r.target_id)?.name ?? '') : '';
  return t(locale, `bondNews.${kind}`, { a, b });
}

/** What belongs in the book: anything public that clears the news floor. */
const belongs = (type: string, salience: number): boolean => isNews(type, salience);

const dayOf = (tick: number): number => Math.floor(tick / 4) + 1;

const portraitOf = (id: ID | null): string | null =>
  id ? (artUrl(id) ?? `/api/portrait/${id}.svg?size=96`) : null;

/**
 * Strings the shared dictionaries (src/i18n/index.ts) do not carry yet -
 * measured against a live 60-day world: every distinct events.text_key was
 * rendered in both locales and these came back as raw keys.
 *
 * HANDOFF: these belong in DICTS in src/i18n/index.ts, both locales, and this
 * table deleted - it lives here only because that file is owned by another
 * hand this round. `phrase()` prefers the shared dictionary the moment a key
 * appears there, so the migration is copy, paste, delete.
 */
const EXTRA_STRINGS: Record<string, Record<string, string>> = {
  en: {
    'ev.slaughtered': '{actor} slaughtered a beast: {portions} portions of meat.',
    'ev.tended': '{actor} tended the beasts.',
    'coming.wagesOwed': '{employer} owes you {days} day(s) of wages — about {coin} coin.',
    'coming.wagesYouOwe': 'You owe wages: {worker} has waited {days} day(s).',
    'coming.debtDue': 'You owe {name} {coin} coin. The due day will come.',
    'coming.owedToYou': '{name} owes you {coin} coin.',
    'coming.election': 'The village is choosing its {office}. The voices will be counted.',
    'coming.suspicion': 'You suspect {name}. One day it will want a word.',
    'coming.famine': 'Hunger walks the village: {n} with nothing left to eat, and the granary holds {sacks} sack(s).',
    'coming.famineEmpty': 'Hunger walks the village: {n} with nothing left to eat, and the granary is bare.',
  },
  cs: {
    'ev.slaughtered': '{actor} porazil(a) kus — {portions} porcí masa.',
    'ev.tended': '{actor} se postaral(a) o dobytek.',
    'coming.wagesOwed': '{employer} ti dluží mzdu za {days} dní práce — kolem {coin} mincí.',
    'coming.wagesYouOwe': 'Dlužíš mzdu: {worker} čeká už {days} dní.',
    'coming.debtDue': 'Dlužíš {name} {coin} mincí. Den splatnosti přijde.',
    'coming.owedToYou': '{name} ti dluží {coin} mincí.',
    'coming.election': 'Ves volí: úřad {office} se rozhodne, až se sečtou hlasy.',
    'coming.suspicion': 'Podezíráš {name}. Jednou to bude chtít slovo.',
    'coming.famine': 'Vsí obchází hlad: {n} lidí už nemá co jíst a v sýpce zbývá {sacks} pytlů.',
    'coming.famineEmpty': 'Vsí obchází hlad: {n} lidí už nemá co jíst a sýpka je prázdná.',
  },
};

/** t(), with the local table above as the floor under missing keys. */
export function phrase(locale: Locale, key: string, params: Record<string, string | number>): string {
  const shared = t(locale, key, params);
  if (shared !== key) return shared; // the dictionary knows it - it wins
  const local = EXTRA_STRINGS[locale]?.[key] ?? EXTRA_STRINGS.en[key];
  if (!local) return shared;
  return local.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = params[name];
    return v === undefined ? `{${name}}` : String(v);
  });
}

/** Same nested-key resolution the adapter uses everywhere else. */
function renderText(locale: Locale, key: string, params: Record<string, unknown>): string {
  const resolved: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    resolved[k] =
      typeof v === 'string' && /^(good|office|phase|bond|imp|inj)\./.test(v)
        ? t(locale, v)
        : (v as string | number);
  }
  return phrase(locale, key, resolved);
}

export type ChronicleEntry = {
  day: number;
  text: string;
  portrait: string | null;
  type: string;
  salience: number;
  placeId: string | null;
  placeName: string | null;
};

export type Chronicle = {
  week: number;
  /** First and last day the week covers, in world days. */
  from: number;
  to: number;
  title: string;
  headline: string | null;
  headlineType: string | null;
  entries: ChronicleEntry[];
  empty: string | null;
};

/** The latest FINISHED week, or 0 when the world has not lived one yet. */
export function latestWeek(world: World): number {
  return Math.floor(world.tick / WEEK_TICKS);
}

/**
 * One finished week, written out. Returns null for a week that has not
 * finished yet or never began - the book has no page for it.
 */
/** What one villager has personally touched: the places their feet have
 * stood in, and the people they have actually dealt with. The chronicle is
 * the village's book, but each reader only finds the pages of their OWN
 * world in it - discovery, not disclosure (Jan, 2026-08-29). */
export function discoveredBy(world: World, readerId: string): { places: Set<string>; people: Set<string> } {
  const places = new Set(
    all<{ p: string }>(
      world.db,
      `SELECT DISTINCT place_id AS p FROM events WHERE actor_id = ? AND place_id IS NOT NULL`,
      readerId,
    ).map((r) => r.p),
  );
  const me = world.character(readerId);
  if (me) places.add(me.placeId);
  const people = new Set(
    all<{ o: string }>(
      world.db,
      `SELECT to_id AS o FROM relationships
        WHERE from_id = ? AND (CAST(json_extract(dims, '$.familiarity') AS REAL) > 0.02 OR interactions > 0)
       UNION SELECT from_id FROM relationships
        WHERE to_id = ? AND (CAST(json_extract(dims, '$.familiarity') AS REAL) > 0.02 OR interactions > 0)`,
      readerId, readerId,
    ).map((r) => r.o),
  );
  people.add(readerId);
  return { places, people };
}

export function chronicleOf(world: World, week: number, locale: Locale, readerId?: string): Chronicle | null {
  if (!Number.isInteger(week) || week < 1 || week > latestWeek(world)) return null;
  const fromTick = (week - 1) * WEEK_TICKS;
  const toTick = week * WEEK_TICKS - 1;

  // PUBLIC ONLY, in the query itself - the wall is not a filter step that a
  // later edit can forget, it is the shape of the read. `place_id` rides
  // along because the reader's own-world filter below stands on it; it was
  // missing from this SELECT once, and place-discovery silently never matched.
  let rows = all<{
    id: string; tick: number; type: string; actor_id: string | null; target_id: string | null;
    place_id: string | null; text_key: string; text_params: string; payload: string; salience: number;
  }>(
    world.db,
    `SELECT id, tick, type, actor_id, target_id, place_id, text_key, text_params, payload, salience
       FROM events
      WHERE tick >= ? AND tick <= ? AND visibility = 'public'
      ORDER BY tick ASC, rowid ASC`,
    fromTick, toTick,
  ).filter((r) => belongs(r.type, r.salience));

  // ONE THREAD, ONE ENTRY. The book says "Bela Ruskin won the bailiff's
  // seat", not three rows about a seat falling vacant: events of one thread
  // (an election's call, desertion and decision) collapse to the single most
  // resolved row, latest state winning among equals.
  const heldByThread = new Map<string, typeof rows[number]>();
  const loose: typeof rows = [];
  for (const r of rows) {
    const k = threadKeyOf(r);
    if (!k) { loose.push(r); continue; }
    const held = heldByThread.get(k);
    // Ascending scan: a later row replaces an earlier one unless it is
    // strictly LESS resolved (a new call after a decided election).
    if (!held || resolutionRank(r.type) >= resolutionRank(held.type)) heldByThread.set(k, r);
  }
  rows = [...loose, ...heldByThread.values()].sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));

  // THE PAGE IS WRITTEN ONCE. The first time a finished week is rendered its
  // event ids are set down in the `chronicle` table, and from then on the page
  // is read back from the book - the same week of the same world renders the
  // same chronicle forever, even if the selection above learns new judgement.
  const pageId = `week_${week}`;
  try {
    const written = one<{ event_ids: string }>(
      world.db, "SELECT event_ids FROM chronicle WHERE id = ? AND scope = 'village'", pageId,
    );
    if (written) {
      const keep = new Set(pj<string[]>(written.event_ids, []));
      if (keep.size > 0) rows = rows.filter((r) => keep.has(r.id));
    } else {
      run(
        world.db,
        `INSERT OR IGNORE INTO chronicle (id, day, scope, text_key, body, event_ids, artwork)
         VALUES (?, ?, 'village', 'chron.week', ?, ?, NULL)`,
        pageId, dayOf(toTick),
        JSON.stringify({ week, from: dayOf(fromTick), to: dayOf(toTick) }),
        JSON.stringify(rows.map((r) => r.id)),
      );
    }
  } catch { /* a read-only world still gets its page, just not a written one */ }

  const entries: (ChronicleEntry & { id: string; tick: number; placeId: string | null; placeName: string | null })[] = rows.map((r) => {
    // Bond events carry empty name params on purpose; the book writes the
    // names back in from what the event actually holds. Public bonds only -
    // the private ones never left the query above.
    const text = bondText(world, locale, r)
      ?? renderText(locale, r.text_key || `ev.${r.type}`, pj<Record<string, unknown>>(r.text_params, {}));
    const pl = r.place_id ? world.place(r.place_id) : null;
    return {
      id: r.id,
      tick: r.tick,
      day: dayOf(r.tick),
      type: r.type,
      salience: r.salience,
      portrait: portraitOf(r.actor_id),
      placeId: pl ? pl.id : null,
      placeName: pl ? pl.name : null,
      text,
    };
  });

  // THE READER'S OWN WORLD ONLY. An entry stands in YOUR copy of the book if
  // it happened somewhere you have stood, or to somebody you have dealt with,
  // or to you. Everything else is still true - you just have not found it yet.
  let known = entries;
  if (readerId) {
    const d = discoveredBy(world, readerId);
    known = entries.filter((e) => {
      const r = rows.find((x) => x.id === e.id);
      if (!r) return false;
      // A thing with no place and no face is village weather - the frost, the
      // election call, the war's rumble. Nobody has to discover the sky.
      if (!e.placeId && !r.actor_id) return true;
      if (r.actor_id === readerId || r.target_id === readerId) return true;
      if (e.placeId && d.places.has(e.placeId)) return true;
      if (r.actor_id && d.people.has(r.actor_id)) return true;
      if (r.target_id && d.people.has(r.target_id)) return true;
      return false;
    });
  }

  // THE HEADLINE IS THE LOUDEST THING THAT HAPPENED, chosen deterministically:
  // highest salience wins, a RESOLUTION beats an announcement at equal weight
  // (the week's talk is "Bela won the seat", not "a seat fell vacant"), an
  // earlier event beats a later one after that, and the event id settles
  // anything left. No rng, no clock.
  const head = [...known].sort(
    (a, b) => b.salience - a.salience
      || resolutionRank(b.type) - resolutionRank(a.type)
      || a.tick - b.tick
      || a.id.localeCompare(b.id),
  )[0] ?? null;

  return {
    week,
    from: dayOf(fromTick),
    to: dayOf(toTick),
    title: t(locale, 'chron.week', { n: week }),
    headline: head ? head.text : null,
    headlineType: head ? head.type : null,
    entries: known.map(({ id: _id, tick: _tick, ...e }) => e),
    empty: known.length === 0 ? t(locale, 'chron.empty') : null,
  };
}

/**
 * The whole route: GET /api/chronicle lists the finished weeks, and
 * GET /api/chronicle?week=N opens one page of the book. Auth happened in
 * server.ts; a chronicle is the same book for every villager.
 */
export function chroniclePayload(
  world: World,
  url: URL,
  locale: Locale,
  readerId?: string,
): { status: number; body: Record<string, unknown> } {
  const latest = latestWeek(world);
  const raw = url.searchParams.get('week');

  if (raw === null) {
    // List mode: what the book contains, and where it currently ends.
    const weeks = Array.from({ length: latest }, (_v, i) => i + 1);
    return {
      status: 200,
      body: {
        title: t(locale, 'chron.title'),
        weeks,
        latest: latest > 0 ? latest : null,
        empty: latest === 0 ? t(locale, 'chron.noWeeks') : null,
      },
    };
  }

  const week = Number(raw);
  const page = chronicleOf(world, week, locale, readerId);
  if (!page) return { status: 404, body: { error: 'no_such_week', latest: latest > 0 ? latest : null } };
  return { status: 200, body: { ...page, latest, chronicleTitle: t(locale, 'chron.title') } };
}
