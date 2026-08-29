// LIFE GOALS - "this year I want..."
//
// A GOAL IS A READING, NEVER A ROW. Nothing here is stored: every call derives
// a small set of personal ambitions from what is already true about a person -
// their motivation weights, their pantry, their bonds, their purse, their
// public record - and hands them back with a progress bar. Delete this file
// and the world loses nothing, because the world never knew about it; the
// player loses a mirror.
//
// THE WALL DOES NOT APPLY TO YOURSELF. These goals are computed for the one
// character the session owns, from that character's own state. Nobody else's
// coin, hunger or feelings are read on the way - the only look at other people
// is the PUBLIC event log and this player's own side of the bond table.
//
// DETERMINISM: no rng, no wall clock. The same world state always yields the
// same goals in the same order, because ranking ties break on the goal id.

import type { DB } from '../core/db.ts';
import { all, one } from '../core/db.ts';
import type { Character } from '../core/types.ts';
import { clamp01 } from '../core/util.ts';
import { ADULT_AGE, RUNGS, rungOrder, type Rung } from './relationships.ts';
import { starvationOf } from './survival.ts';

export type LifeGoal = {
  id: string;
  textKey: string;
  params: Record<string, string | number>;
  /** 0..1, where 1 means the year already gave them what they wanted. */
  progress: number;
  done: boolean;
};

/**
 * A pantry that would carry a person through the worst of a winter. Fourteen
 * days is deliberately more than the seed's nine: a goal that starts finished
 * is not a goal.
 */
const PANTRY_TARGET = 14;

/**
 * What founding a place of your own costs. Mirrors FOUND_COST in the engine's
 * found-institution act - the cheapest way in this world to become somebody
 * who owns a roof, and therefore the honest savings milestone.
 */
const WORKSHOP_COST = 80;

/** A public deed only counts toward a name when the village actually noticed. */
const DEED_SALIENCE = 0.5;
const DEED_LOOKBACK = 28;
const DEED_TARGET = 5;

/** The courting events, spelled the way the engine spells them. Mirrors the
 *  ladder in relationships.ts (EVENT_TYPE_RUNG), which is not exported. */
const RUNG_EVENTS: Record<string, Rung> = {
  Flirted: 'flirt',
  Courted: 'court',
  Kissed: 'kiss',
  Intimacy: 'intimacy',
  LayWith: 'intimacy',
};

const w = (me: Character, k: string): number => (me.motivation as Record<string, number>)[k] ?? 0;

/**
 * The 2-3 things this person would say they want this year, derived from what
 * is REALLY true of them and ranked by how much of their motivation points at
 * each. Called per request; never cached, never stored.
 */
export function lifeGoalsOf(db: DB, me: Character, tick: number): LifeGoal[] {
  const candidates: { goal: LifeGoal; score: number }[] = [];

  // --- survive the winter: the pantry, in days ------------------------------
  // Everybody eats, so the goal exists for everybody - but it only climbs the
  // ranking when the reserve is thin or survival is what drives them.
  {
    const st = starvationOf(db, me.id, tick);
    const progress = clamp01(st.reserve / PANTRY_TARGET);
    candidates.push({
      score: 0.2 + w(me, 'SURVIVAL') + (1 - progress),
      goal: {
        id: 'survive-the-winter',
        textKey: 'goal.surviveWinter',
        params: { days: Math.max(0, Math.round(st.reserve)), target: PANTRY_TARGET },
        progress: round2(progress),
        done: progress >= 1,
      },
    });
  }

  // --- find a spouse: the ladder, read from your own history ----------------
  // Only for an unmarried adult who is drawn to anybody at all. A married
  // character never receives this goal - the year already answered it.
  const married = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM bonds
      WHERE kind = 'spouse' AND until IS NULL AND (a_id = ? OR b_id = ?)`,
    me.id, me.id,
  );
  if ((married?.n ?? 0) === 0 && me.age >= ADULT_AGE && me.attractedTo.length > 0) {
    const betrothed = one<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM bonds
        WHERE kind = 'betrothed' AND until IS NULL AND (a_id = ? OR b_id = ?)`,
      me.id, me.id,
    );
    // The highest rung reached with ANYONE, straight from the event log - the
    // same record rungState reads, folded across every partner at once.
    let best: Rung = 'none';
    const rows = all<{ type: string }>(
      db,
      `SELECT type FROM events
        WHERE type IN ('Flirted', 'Courted', 'Kissed', 'Intimacy', 'LayWith')
          AND (actor_id = ? OR target_id = ?)`,
      me.id, me.id,
    );
    for (const r of rows) {
      const rung = RUNG_EVENTS[r.type];
      if (rung && rungOrder(rung) > rungOrder(best)) best = rung;
    }
    // A betrothal is the last step but one; the ladder below maps each rung
    // onto the walk toward it. Marriage itself removes the goal entirely.
    const progress = (betrothed?.n ?? 0) > 0 ? 0.9 : (rungOrder(best) / RUNGS.length) * 0.8;
    candidates.push({
      score: 0.15 + w(me, 'INTIMACY') + 0.5 * (w(me, 'KIN') + w(me, 'LEGACY')),
      goal: {
        id: 'find-a-spouse',
        textKey: 'goal.findSpouse',
        params: {},
        progress: round2(progress),
        done: false,
      },
    });
  }

  // --- own a workshop: coin toward a roof of your own -----------------------
  // Only while they own nothing. The day a place carries their name, the
  // ambition is spent and the goal steps aside for the next one.
  const owned = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM places WHERE owner_id = ?', me.id);
  if ((owned?.n ?? 0) === 0) {
    const progress = clamp01(me.coin / WORKSHOP_COST);
    candidates.push({
      score: 0.1 + w(me, 'WEALTH') + 0.5 * w(me, 'POWER'),
      goal: {
        id: 'own-a-workshop',
        textKey: 'goal.ownWorkshop',
        params: { coin: Math.max(0, Math.round(me.coin)), cost: WORKSHOP_COST },
        progress: round2(progress),
        done: progress >= 1,
      },
    });
  }

  // --- stand for something: deeds the village saw ---------------------------
  // Public events with your name on them, recent and loud enough to be talked
  // about. The event log is the one honest record of a reputation.
  {
    const deeds = one<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM events
        WHERE actor_id = ? AND visibility = 'public' AND salience >= ? AND tick >= ?`,
      me.id, DEED_SALIENCE, Math.max(0, tick - DEED_LOOKBACK),
    );
    const n = deeds?.n ?? 0;
    const progress = clamp01(n / DEED_TARGET);
    candidates.push({
      score: w(me, 'STATUS') + 0.5 * w(me, 'FAITH'),
      goal: {
        id: 'stand-for-something',
        textKey: 'goal.standing',
        // Capped at the target: "14 of 5 deeds" is a counter, not a sentence.
        params: { deeds: Math.min(n, DEED_TARGET), target: DEED_TARGET },
        progress: round2(progress),
        done: progress >= 1,
      },
    });
  }

  // --- leave something behind: a child ------------------------------------
  // Only when legacy or kin genuinely drives them; a child already born
  // finishes it, a child on the way is most of the road.
  if (me.age >= ADULT_AGE && w(me, 'LEGACY') + w(me, 'KIN') >= 0.25) {
    const children = one<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM bonds WHERE kind = 'parent' AND a_id = ?`,
      me.id,
    );
    // The pregnancies table belongs to the birth module and may not exist in a
    // bare world yet; a goal must never throw for the lack of it.
    let expecting = 0;
    try {
      expecting = one<{ n: number }>(
        db,
        `SELECT COUNT(*) AS n FROM pregnancies
          WHERE (mother_id = ? OR father_id = ?) AND born_tick IS NULL`,
        me.id, me.id,
      )?.n ?? 0;
    } catch { /* no births in this world yet */ }
    const has = (children?.n ?? 0) > 0;
    const progress = has ? 1 : expecting > 0 ? 0.7 : 0;
    candidates.push({
      score: w(me, 'LEGACY') + w(me, 'KIN'),
      goal: {
        id: 'raise-a-child',
        textKey: 'goal.child',
        params: {},
        progress: round2(progress),
        done: has,
      },
    });
  }

  // --- rank and keep 3 ------------------------------------------------------
  // Highest ambition first; ties break on the id so the list never flickers
  // between two calls over the same world.
  candidates.sort((a, b) => b.score - a.score || a.goal.id.localeCompare(b.goal.id));
  return candidates.slice(0, 3).map((c) => c.goal);
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
