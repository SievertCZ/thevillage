// THE WEEKLY CHRONICLE - "Kronika obce".
//
// A village keeps a book: once a week somebody with decent handwriting sets
// down what actually happened - who was born, who was buried, who married,
// what the sky did, what the manor took. This file is that book, assembled on
// demand from the PUBLIC event log and nothing else.
//
// THE BELIEF WALL HOLDS. Every row read here carries visibility = 'public',
// enforced in the query itself, and the whitelist below keeps the book to the
// kinds of news a village would genuinely record - never a purse, a need, a
// motive or a private bond. A chronicle is the village's shared memory, so it
// contains only what the village shared.
//
// A WEEK IS 28 TICKS - four phases a day, seven days. Only FINISHED weeks are
// served: the book is written when the week is over, not while it happens,
// which is also what makes it deterministic - the same week of the same world
// renders the same chronicle forever.

import { all, pj } from '../core/db.ts';
import type { ID, Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { artUrl } from '../visual/render.ts';

/** Four phases a day, seven days: the village week. */
export const WEEK_TICKS = 28;

/**
 * What belongs in the book. Births, deaths (any spelling - see below),
 * marriages and public bonds, accusations, the feast, the sky's violence, the
 * levy and the men it took and returned, and the economy's public landmarks.
 */
const CHRONICLE_TYPES = new Set([
  'Born', 'BornOutsideMarriage', 'Stillbirth',
  'Bond',
  'Accused',
  'HarvestFeast', 'Sown', 'FieldsShut',
  'Hailstorm', 'Murrain',
  'LevyCalled', 'Conscripted', 'ReturnedFromWar', 'WarNews',
  'PublicWorks', 'PublicWorksCommissioned', 'EstateShared', 'EstateSold',
  'InstitutionFounded', 'Improved', 'TaxLevied', 'OfficeTaken', 'OfficeClaimed',
]);

/** Every kind of death belongs in a chronicle, however the engine spells it. */
const belongs = (type: string): boolean => CHRONICLE_TYPES.has(type) || type.startsWith('Died');

const dayOf = (tick: number): number => Math.floor(tick / 4) + 1;

const portraitOf = (id: ID | null): string | null =>
  id ? (artUrl(id) ?? `/api/portrait/${id}.svg?size=96`) : null;

/** Same nested-key resolution the adapter uses everywhere else. */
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

export type ChronicleEntry = {
  day: number;
  text: string;
  portrait: string | null;
  type: string;
  salience: number;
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
  // later edit can forget, it is the shape of the read.
  const rows = all<{
    id: string; tick: number; type: string; actor_id: string | null; target_id: string | null;
    text_key: string; text_params: string; payload: string; salience: number;
  }>(
    world.db,
    `SELECT id, tick, type, actor_id, target_id, text_key, text_params, payload, salience
       FROM events
      WHERE tick >= ? AND tick <= ? AND visibility = 'public'
      ORDER BY tick ASC, rowid ASC`,
    fromTick, toTick,
  ).filter((r) => belongs(r.type));

  const entries: (ChronicleEntry & { id: string; tick: number })[] = rows.map((r) => {
    // Bond events carry empty name params on purpose; the book writes the
    // names back in from what the event actually holds. Public bonds only -
    // the private ones never left the query above.
    let text: string;
    if (r.type === 'Bond') {
      const kind = String(pj<{ kind?: string }>(r.payload, {}).kind ?? 'companion');
      const a = r.actor_id ? (world.character(r.actor_id)?.name ?? '') : '';
      const b = r.target_id ? (world.character(r.target_id)?.name ?? '') : '';
      text = t(locale, `bondNews.${kind}`, { a, b });
    } else {
      text = renderText(locale, r.text_key || `ev.${r.type}`, pj<Record<string, unknown>>(r.text_params, {}));
    }
    const pl = (r as { place_id?: string | null }).place_id
      ? world.place((r as { place_id: string }).place_id)
      : null;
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
  // highest salience wins, an earlier event beats a later one at equal weight,
  // and the event id settles anything left. No rng, no clock.
  const head = [...known].sort(
    (a, b) => b.salience - a.salience || a.tick - b.tick || a.id.localeCompare(b.id),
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
