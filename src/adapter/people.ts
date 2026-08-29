// YOUR PEOPLE - the faces that matter to this character, and nothing inside them.
//
// A read-only projection for the client's "Tvoji lidé" panel: spouse and
// betrothed, courtships, blood, who you work for and who works for you, whose
// wing you are under, and the handful of people your own history says you are
// closest to. Every row is built strictly from the requesting character's OWN
// side of things - their bonds, their relationship rows, their employment.
//
// THE BELIEF WALL HOLDS. A row carries a name, a face, a localized tie label
// FROM YOUR SIDE, whether they are alive, and where they are ONLY when the
// world would let you see it: a public place by name, 'at war' for a body the
// levy took (place_id = 'away'), and nothing at all for somebody withdrawn to
// a retreat. Never a coin, a need, a hunger or a motivation - not one number
// from inside another person crosses this line.
//
// Never an LLM call in here: this answers in milliseconds, every time.

import { all, type DB } from '../core/db.ts';
import type { Character, ID, Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { artUrl } from '../visual/render.ts';
import { employmentOf, staffOf } from '../world/employment.ts';
import {
  getRelationship,
  impressionKey,
  rungOrder,
  rungState,
} from '../world/relationships.ts';
import { retreatAt } from '../world/retreat.ts';

export type PersonRow = {
  id: ID;
  name: string;
  /** The rendered face - a file when the atelier drew one, a woodcut when not. */
  portrait: string;
  /** Localized tie label from the requesting character's side: 'wife', 'son', 'employer', 'courting'. */
  tie: string;
  /** Public place NAME, the localized 'at war' when the levy has them, else null. */
  whereabouts: string | null;
  alive: boolean;
};

const portraitOf = (id: ID): string => artUrl(id) ?? `/api/portrait/${id}.svg?size=88`;

/** How many rows the panel carries. A panel of forty faces is a census. */
const CAP = 16;

/** How many top-affinity candidates are even considered for the tail. */
const AFFINITY_LOOK = 12;

/**
 * WHERE THEY ARE, AS FAR AS YOU MAY KNOW.
 *
 * Death shows on the row itself, so the dead get no whereabouts. A body at
 * place_id 'away' with the army is publicly 'at war' - the whole village knows
 * who the levy took. A retreat is the one place built to hide its occupant
 * (see src/world/retreat.ts), so it yields nothing. Everywhere else is a place
 * with a public name, and the name is all you get.
 */
function whereaboutsOf(world: World, other: Character, locale: Locale): string | null {
  if (!other.alive) return null;
  if (other.placeId === 'away') return t(locale, 'people.atWar');
  const place = world.place(other.placeId);
  if (!place) return null;
  try {
    if (retreatAt(world.db, place.id)) return null;
  } catch {
    /* a world too young to have retreats hides nobody */
  }
  return place.name;
}

/** The gendered word for a family tie, falling back to the neutral one. */
function gendered(locale: Locale, other: Character, f: string, m: string, x: string): string {
  return t(locale, other.gender === 'f' ? f : other.gender === 'm' ? m : x);
}

export function peopleOf(world: World, me: Character, locale: Locale): {
  title: string;
  people: PersonRow[];
} {
  const db: DB = world.db;
  // rank -> row, first-come-wins per person: a wife who also works for you is
  // shown as your wife, because that is the tie that would make you look up.
  const rows = new Map<ID, { rank: number; row: PersonRow }>();

  const add = (rank: number, other: Character | null, tie: string): void => {
    if (!other || other.id === me.id) return;
    if (rows.has(other.id)) return;
    rows.set(other.id, {
      rank,
      row: {
        id: other.id,
        name: other.name,
        portrait: portraitOf(other.id),
        tie,
        whereabouts: whereaboutsOf(world, other, locale),
        alive: other.alive,
      },
    });
  };

  // --- bonds: marriage, blood, patronage, the rest --------------------------
  // Your OWN bonds, private ones included - a secret is still yours to know.
  const bonds = all<{ kind: string; a_id: string; b_id: string }>(
    db,
    'SELECT kind, a_id, b_id FROM bonds WHERE until IS NULL AND (a_id = ? OR b_id = ?) ORDER BY since',
    me.id, me.id,
  );

  for (const b of bonds) {
    const otherId = b.a_id === me.id ? b.b_id : b.a_id;
    const other = world.character(otherId);
    if (!other) continue;
    switch (b.kind) {
      case 'spouse':
        add(0, other, gendered(locale, other, 'people.wife', 'people.husband', 'bond.spouse'));
        break;
      case 'betrothed':
        add(0, other, t(locale, 'bond.betrothed'));
        break;
      case 'lover':
        add(1, other, t(locale, 'bond.lover'));
        break;
      case 'parent':
        // `a_id` is the senior side (src/core/types.ts): a is parent of b.
        if (b.a_id === me.id) add(2, other, gendered(locale, other, 'people.daughter', 'people.son', 'people.child'));
        else add(2, other, gendered(locale, other, 'people.mother', 'people.father', 'people.parent'));
        break;
      case 'patron':
        if (b.a_id === me.id) add(5, other, t(locale, 'people.dependent'));
        else add(5, other, t(locale, 'bond.patron'));
        break;
      default:
        // sibling, companion, mentor, rival, enemy - the dictionary names them.
        add(6, other, t(locale, `bond.${b.kind}`));
    }
  }

  // --- work: who pays you, and whom you pay ---------------------------------
  const job = employmentOf(db, me.id);
  if (job) add(4, world.character(job.employerId), t(locale, 'people.employer'));
  for (const e of staffOf(db, me.id)) {
    add(4, world.character(e.employeeId), t(locale, 'people.employee'));
  }

  // --- courtship and closeness: read from YOUR history ----------------------
  // Candidates come from your own relationship rows, most-met first. The rung
  // a pair has reached is shared history - you lived every step of it - so a
  // courtship at 'court' or beyond is named as one. Everybody else in the tail
  // gets your own impression of them, which is a word, never a number.
  const closest = all<{ to_id: string }>(
    db,
    `SELECT to_id FROM relationships WHERE from_id = ? AND interactions > 0
      ORDER BY interactions DESC LIMIT ?`,
    me.id, AFFINITY_LOOK,
  );
  for (const r of closest) {
    if (rows.has(r.to_id)) continue;
    const other = world.character(r.to_id);
    if (!other) continue;
    const rung = rungState(db, me.id, other.id).reached;
    if (rungOrder(rung) >= rungOrder('court')) {
      add(3, other, t(locale, 'people.courting'));
    } else {
      const rel = getRelationship(db, me.id, other.id);
      add(7, other, t(locale, impressionKey(rel, null, rung)));
    }
  }

  const people = [...rows.values()]
    .sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
    .slice(0, CAP)
    .map((e) => e.row);

  return { title: t(locale, 'people.title'), people };
}
