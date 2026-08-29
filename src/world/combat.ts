// A FIGHT IS NOT A MINIGAME. IT IS A SOCIAL CONFLICT THE WORLD RESOLVES
// PHYSICALLY, AND ITS CONSEQUENCES CAN LIVE FOR WEEKS.
//
// Jan's brief (2026-08-29), condensed into law:
//
//   - An escalation ladder, not one assault: threaten → shove → strike →
//     brawl, with defend / flee / yield / intervene beside it. The engine
//     already had `threaten`; this file adds the rest.
//   - Defence is a real choice. Being struck does not mean fighting back.
//     A mind picks; a human is ASKED, and if they do not answer within a
//     phase or two the world assumes the safe default - covering up - never
//     an active counter-attack. World decides what is possible; the agent
//     decides what it wants.
//   - Capacity is derived, never stored. No STR 17. What you can do in a
//     fight tonight is a product of the life you are living: food, illness,
//     wounds, age, drink, fatigue, and the fights you have already survived.
//   - Injuries, not hit points. A broken rib is a fact with a healing time,
//     a work penalty, and a face the village can see. "Co se ti stalo?" is
//     a question this table makes possible.
//   - A knife changes lethality and psychology, not "+damage". Fists give
//     bruises; steel makes everyone reconsider, and only steel can kill in
//     a single exchange.
//   - One exchange never decides the fight. Outcomes are miss / blocked /
//     minor / solid / knockdown, then another decision.
//   - WHO STARTED IT is immutable. The brawl row carries the initiator and
//     every blow hangs off the causal chain, because "Jan napadl Halea" and
//     "Hale napadl Jana a Jan se bránil" must never blur - even though each
//     witness may still tell it differently.
//
// The starving robbery (`assault`) stays what it was - a desperate mugging
// from the survival layer. THIS ladder is the tavern, the square, jealousy,
// insult, and pride. Determinism: every roll is world.rng; nothing here may
// touch Math.random or the clock.

import { all, one, run, type DB } from '../core/db.ts';
import type { Character, ID } from '../core/types.ts';
import { clamp, clamp01, type Rng } from '../core/util.ts';
import { ailing } from './shocks.ts';
import { skillAt } from './skill.ts';
import { die } from './survival.ts';
import type { World } from './engine.ts';

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export function ensureCombatTables(db: DB): void {
  db.exec(`
    -- One standing conflict at one place. Escalation: 2 shoving, 3 blows,
    -- 4 steel out. (Level 1 - words - lives in the event log as Threatened.)
    CREATE TABLE IF NOT EXISTS brawls (
      id            TEXT PRIMARY KEY,
      place_id      TEXT NOT NULL,
      cause         TEXT NOT NULL DEFAULT 'unknown',
      -- THE ONE FACT NOBODY GETS TO RETELL: who first made it physical.
      initiator     TEXT NOT NULL,
      started_tick  INTEGER NOT NULL,
      ended_tick    INTEGER,
      escalation    INTEGER NOT NULL DEFAULT 2,
      outcome       TEXT
    );
    CREATE TABLE IF NOT EXISTS brawlers (
      brawl_id      TEXT NOT NULL,
      character_id  TEXT NOT NULL,
      -- 1 and 2 are the sides; 0 is somebody trying to stop it.
      side          INTEGER NOT NULL,
      stance        TEXT NOT NULL DEFAULT 'defend',
      joined_tick   INTEGER NOT NULL,
      -- yielded / fled / down / separated - out of the fight, still in the story.
      out           TEXT,
      PRIMARY KEY (brawl_id, character_id)
    );
    -- A wound is a fact with a duration, not a number subtracted from a bar.
    CREATE TABLE IF NOT EXISTS injuries (
      id             TEXT PRIMARY KEY,
      character_id   TEXT NOT NULL,
      kind           TEXT NOT NULL,
      severity       REAL NOT NULL,
      pain           REAL NOT NULL,
      work_penalty   REAL NOT NULL,
      combat_penalty REAL NOT NULL,
      visible        INTEGER NOT NULL,
      infection_risk REAL NOT NULL DEFAULT 0,
      got_tick       INTEGER NOT NULL,
      heals_tick     INTEGER NOT NULL,
      from_id        TEXT,
      healed         INTEGER NOT NULL DEFAULT 0
    );
    -- Ale in the blood. Units decay at dawn; courage first, coordination later.
    CREATE TABLE IF NOT EXISTS drinks (
      character_id TEXT PRIMARY KEY,
      units        REAL NOT NULL DEFAULT 0,
      last_tick    INTEGER NOT NULL DEFAULT 0
    );
    -- A struck human/external mind owes the world an answer. Until it comes -
    -- or the deadline passes and the safe default stands in - the fight waits
    -- on them, exactly one call per person.
    CREATE TABLE IF NOT EXISTS combat_calls (
      character_id TEXT PRIMARY KEY,
      brawl_id     TEXT NOT NULL,
      from_id      TEXT NOT NULL,
      since_tick   INTEGER NOT NULL
    );
  `);
}

// ---------------------------------------------------------------------------
// Capacity - derived from the life, every time, never stored
// ---------------------------------------------------------------------------

/** Trades that put muscle and wind on a body, per tradeOf() naming. */
const HARD_TRADES = ['field', 'timber', 'stone', 'carrying', 'herding'];

const NUTRITION_STEPS: [number, number][] = [
  // food_days threshold -> factor. A man dying of hunger does not throw the
  // same punch as a fed farmhand, and that is most of what "strength" is here.
  [2, 1.0],
  [1, 0.95],
  [0.5, 0.8],
  [0.2, 0.6],
  [-Infinity, 0.35],
];

const AILMENT_FACTOR: Record<string, number> = { fever: 0.55, pox: 0.5, flux: 0.6 };

export type Fitness = {
  value: number;
  // The qualitative pieces, for a narrator ("vypadá vyčerpaně") and for tests.
  fed: number; ill: number; hurt: number; tired: number; drunk: number; aged: number; seasoned: number;
};

export function combatCapacity(world: World, ch: Character): Fitness {
  const db = world.db;

  const aged =
    ch.age < 16
      ? clamp(0.5 + (ch.age - 10) * 0.06, 0.4, 0.9)
      : clamp(1 - Math.max(0, ch.age - 35) * 0.011, 0.35, 1);

  const fd = ch.foodDays ?? 0;
  const fed = (NUTRITION_STEPS.find(([min]) => fd >= min) ?? [0, 0.35])[1];

  const sick = ailing(db, ch.id);
  const ill = sick ? (AILMENT_FACTOR[sick.kind] ?? 0.65) : 1;

  const hurt = openInjuries(db, ch.id).reduce((f, w) => f * (1 - w.combat_penalty), 1);

  // Shifts worked since the last dawn. One is a day's work; two is a spent man.
  const shifts = one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM events WHERE type = 'Worked' AND actor_id = ? AND tick > ?`,
    ch.id, world.tick - (world.tick % 4) - 1,
  )?.n ?? 0;
  const tired = shifts <= 0 ? 1 : shifts === 1 ? 0.95 : 0.82;

  const units = drunkennessOf(db, ch.id, world.tick);
  // One jug loosens; the rest of the jug loosens the knees.
  const drunk = units <= 0 ? 1 : units <= 1 ? 1.02 : clamp(1 - (units - 1) * 0.15, 0.55, 1.02);

  // Experience is history, not a stat: fights survived and years of hard trade.
  const fights = one<{ n: number }>(
    db, `SELECT COUNT(DISTINCT brawl_id) AS n FROM brawlers WHERE character_id = ? AND side > 0`, ch.id,
  )?.n ?? 0;
  const trade = Math.max(...HARD_TRADES.map((t) => skillAt(db, ch.id, t)), 0);
  const seasoned = 1 + Math.min(0.2, fights * 0.04) + Math.min(0.15, trade * 0.15);

  const value = clamp(aged * fed * ill * hurt * tired * drunk * seasoned, 0.05, 1.6);
  return { value, fed, ill, hurt, tired, drunk, aged, seasoned };
}

export function drunkennessOf(db: DB, id: ID, tick: number): number {
  const r = one<{ units: number; last_tick: number }>(
    db, 'SELECT units, last_tick FROM drinks WHERE character_id = ?', id,
  );
  if (!r) return 0;
  // Roughly a unit sweated off per phase.
  return Math.max(0, r.units - (tick - r.last_tick));
}

/** Called from the engine when somebody actually drinks ale. */
export function drank(db: DB, id: ID, tick: number): void {
  const now = drunkennessOf(db, id, tick);
  run(
    db,
    `INSERT INTO drinks (character_id, units, last_tick) VALUES (?, ?, ?)
     ON CONFLICT(character_id) DO UPDATE SET units = ?, last_tick = ?`,
    id, now + 1, tick, now + 1, tick,
  );
}

// ---------------------------------------------------------------------------
// Injuries
// ---------------------------------------------------------------------------

type InjurySpec = {
  severity: number; pain: number; work: number; combat: number;
  healDays: number; visible: 0 | 1; infection: number;
};

// The catalogue. Days are game days (4 ticks); `visible` is what lets the
// village ask what happened, and lets Hale lie about it.
const INJURIES: Record<string, InjurySpec> = {
  bruised:        { severity: 0.15, pain: 0.2,  work: 0.05, combat: 0.08, healDays: 3,  visible: 0, infection: 0 },
  black_eye:      { severity: 0.2,  pain: 0.25, work: 0.05, combat: 0.1,  healDays: 5,  visible: 1, infection: 0 },
  cut:            { severity: 0.3,  pain: 0.35, work: 0.1,  combat: 0.15, healDays: 6,  visible: 1, infection: 0.15 },
  broken_nose:    { severity: 0.35, pain: 0.5,  work: 0.1,  combat: 0.2,  healDays: 8,  visible: 1, infection: 0 },
  sprained_wrist: { severity: 0.4,  pain: 0.4,  work: 0.35, combat: 0.3,  healDays: 10, visible: 0, infection: 0 },
  concussion:     { severity: 0.5,  pain: 0.6,  work: 0.4,  combat: 0.45, healDays: 8,  visible: 0, infection: 0 },
  broken_rib:     { severity: 0.55, pain: 0.7,  work: 0.45, combat: 0.4,  healDays: 16, visible: 0, infection: 0 },
  stab_wound:     { severity: 0.8,  pain: 0.9,  work: 0.6,  combat: 0.6,  healDays: 20, visible: 1, infection: 0.35 },
};

export type Injury = {
  id: ID; character_id: ID; kind: string; severity: number; pain: number;
  work_penalty: number; combat_penalty: number; visible: number;
  infection_risk: number; got_tick: number; heals_tick: number; from_id: ID | null;
};

export function openInjuries(db: DB, id: ID): Injury[] {
  return all<Injury>(db, 'SELECT * FROM injuries WHERE character_id = ? AND healed = 0', id);
}

/** The one number honest work needs: how broken is this body for a shift. */
export function injuryWorkPenalty(db: DB, id: ID): number {
  return clamp01(openInjuries(db, id).reduce((p, w) => p + w.work_penalty, 0));
}

export function woundSomebody(
  world: World, victim: ID, kind: string, fromId: ID | null,
): Injury | null {
  const spec = INJURIES[kind];
  if (!spec) return null;
  const id = `inj_${world.tick}_${victim}_${Math.floor(world.rng.next() * 1e6)}`;
  run(
    world.db,
    `INSERT INTO injuries (id, character_id, kind, severity, pain, work_penalty, combat_penalty,
       visible, infection_risk, got_tick, heals_tick, from_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, victim, kind, spec.severity, spec.pain, spec.work, spec.combat,
    spec.visible, spec.infection, world.tick, world.tick + spec.healDays * 4, fromId,
  );
  return one<Injury>(world.db, 'SELECT * FROM injuries WHERE id = ?', id);
}

// ---------------------------------------------------------------------------
// Brawls
// ---------------------------------------------------------------------------

export type Brawl = {
  id: ID; place_id: ID; cause: string; initiator: ID;
  started_tick: number; ended_tick: number | null; escalation: number; outcome: string | null;
};

export function activeBrawlAt(db: DB, placeId: ID): Brawl | null {
  return one<Brawl>(db, 'SELECT * FROM brawls WHERE place_id = ? AND ended_tick IS NULL', placeId);
}

export function brawlOf(db: DB, characterId: ID): Brawl | null {
  return one<Brawl>(
    db,
    `SELECT b.* FROM brawls b JOIN brawlers f ON f.brawl_id = b.id
      WHERE f.character_id = ? AND f.out IS NULL AND b.ended_tick IS NULL`,
    characterId,
  );
}

export function sideOf(db: DB, brawlId: ID, characterId: ID): number | null {
  return one<{ side: number }>(
    db, 'SELECT side FROM brawlers WHERE brawl_id = ? AND character_id = ? AND out IS NULL',
    brawlId, characterId,
  )?.side ?? null;
}

/**
 * Why are these two at each other? The answer is read off the recent record,
 * not invented: an insult, a threat, a discovered affair, a debt. It becomes
 * the brawl's cause and the first link of the chain the reeve will follow.
 */
export function causeBetween(db: DB, a: ID, b: ID, tick: number): { cause: string; eventId: ID | null } {
  const r = one<{ id: ID; type: string }>(
    db,
    `SELECT id, type FROM events
      WHERE tick > ? AND type IN ('Insulted', 'Threatened', 'InfidelityDiscovered', 'RepaymentDemanded', 'Accused', 'Stolen')
        AND ((actor_id = ? AND target_id = ?) OR (actor_id = ? AND target_id = ?))
      ORDER BY tick DESC, rowid DESC LIMIT 1`,
    tick - 24, a, b, b, a,
  );
  if (!r) return { cause: 'unknown', eventId: null };
  const CAUSE: Record<string, string> = {
    Insulted: 'insult', Threatened: 'threat', InfidelityDiscovered: 'jealousy',
    RepaymentDemanded: 'debt', Accused: 'accusation', Stolen: 'theft',
  };
  return { cause: CAUSE[r.type] ?? 'unknown', eventId: r.id };
}

/** Open a brawl (or join the standing one) the moment a hand touches a body. */
export function intoTheBrawl(
  world: World, aggressor: Character, victim: Character, escalation: number,
): { brawl: Brawl; opened: boolean; causeEventId: ID | null } {
  ensureCombatTables(world.db);
  let brawl = activeBrawlAt(world.db, aggressor.placeId);
  let opened = false;
  let causeEventId: ID | null = null;
  if (!brawl) {
    const why = causeBetween(world.db, aggressor.id, victim.id, world.tick);
    causeEventId = why.eventId;
    const id = `brawl_${world.tick}_${aggressor.id}`;
    run(
      world.db,
      `INSERT INTO brawls (id, place_id, cause, initiator, started_tick, escalation) VALUES (?, ?, ?, ?, ?, ?)`,
      id, aggressor.placeId, why.cause, aggressor.id, world.tick, escalation,
    );
    brawl = one<Brawl>(world.db, 'SELECT * FROM brawls WHERE id = ?', id)!;
    opened = true;
  } else if (escalation > brawl.escalation) {
    run(world.db, 'UPDATE brawls SET escalation = ? WHERE id = ?', escalation, brawl.id);
    brawl.escalation = escalation;
  }
  enlist(world, brawl, aggressor.id, sideOf(world.db, brawl.id, victim.id) === 1 ? 2 : 1, 'press');
  enlist(world, brawl, victim.id, sideOf(world.db, brawl.id, aggressor.id) === 2 ? 1 : 2, 'defend');
  return { brawl, opened, causeEventId };
}

export function enlist(world: World, brawl: Brawl, characterId: ID, side: number, stance: string): void {
  const existing = one<{ side: number }>(
    world.db, 'SELECT side FROM brawlers WHERE brawl_id = ? AND character_id = ?', brawl.id, characterId,
  );
  if (existing) {
    run(world.db, 'UPDATE brawlers SET stance = ?, out = NULL WHERE brawl_id = ? AND character_id = ?', stance, brawl.id, characterId);
    return;
  }
  run(
    world.db,
    'INSERT INTO brawlers (brawl_id, character_id, side, stance, joined_tick) VALUES (?, ?, ?, ?, ?)',
    brawl.id, characterId, side, stance, world.tick,
  );
}

export function leaveTheBrawl(db: DB, brawlId: ID, characterId: ID, how: string): void {
  run(db, 'UPDATE brawlers SET out = ? WHERE brawl_id = ? AND character_id = ?', how, brawlId, characterId);
}

/** A fight with one side empty - or peacemakers prevailing - is over. */
export function settleIfDone(world: World, brawl: Brawl): string | null {
  const standing = all<{ side: number; n: number }>(
    world.db,
    `SELECT side, COUNT(*) AS n FROM brawlers WHERE brawl_id = ? AND out IS NULL GROUP BY side`,
    brawl.id,
  );
  const fighters = (s: number) => standing.find((r) => r.side === s)?.n ?? 0;
  const stoppers = fighters(0);
  let outcome: string | null = null;
  if (fighters(1) === 0 || fighters(2) === 0) outcome = 'settled';
  // Two cool heads - or one with authority - can pull a fistfight apart.
  else if (stoppers >= 2 && brawl.escalation < 4 && world.rng.chance(0.5 + stoppers * 0.15)) outcome = 'separated';
  if (outcome) {
    run(world.db, 'UPDATE brawls SET ended_tick = ?, outcome = ? WHERE id = ?', world.tick, outcome, brawl.id);
    run(world.db, 'DELETE FROM combat_calls WHERE brawl_id = ?', brawl.id);
  }
  return outcome;
}

// ---------------------------------------------------------------------------
// The exchange - one swing, one answer, never the whole story
// ---------------------------------------------------------------------------

export type ExchangeResult = {
  outcome: 'miss' | 'blocked' | 'minor_hit' | 'solid_hit' | 'knockdown';
  injury: Injury | null;
  fatal: boolean;
};

const MINOR: string[] = ['bruised', 'bruised', 'black_eye', 'cut'];
const SOLID: string[] = ['black_eye', 'broken_nose', 'sprained_wrist', 'broken_rib', 'concussion'];

export function exchange(
  world: World, attacker: Character, defender: Character,
  opts: { steel: boolean; defenderCovering: boolean },
): ExchangeResult {
  const rng: Rng = world.rng;
  const capA = combatCapacity(world, attacker).value;
  // Covering up is worth a third again on defence - the safe default is
  // genuinely safe, which is what makes it an honest default for a player
  // who did not answer in time.
  const capB = combatCapacity(world, defender).value * (opts.defenderCovering ? 1.35 : 1);

  const advantage = capA / (capA + capB);
  // A strong man has the better of it, never the certainty of it.
  const hit = clamp(0.15 + advantage * 0.55, 0.18, 0.78);
  const r = rng.next();

  // Every exchange burns the evening's bread, winner and loser alike.
  run(world.db, 'UPDATE characters SET food_days = MAX(0, food_days - 0.05) WHERE id IN (?, ?)', attacker.id, defender.id);

  if (r >= hit + 0.22) return { outcome: 'miss', injury: null, fatal: false };
  if (r >= hit) return { outcome: 'blocked', injury: null, fatal: false };

  // A landed blow. How badly it lands scales with the same advantage.
  const weight = rng.next();
  const solid = weight < 0.25 + Math.max(0, advantage - 0.5) * 0.8;
  const down = solid && rng.chance(0.18 + Math.max(0, capA - capB) * 0.3);

  let injuryKind: string;
  let fatal = false;
  if (opts.steel) {
    // Steel does not hit harder; it hits deeper. Only steel kills in one
    // exchange, and even steel usually does not.
    injuryKind = solid ? 'stab_wound' : 'cut';
    fatal = solid && rng.chance(0.16);
  } else {
    injuryKind = solid ? rng.pick(SOLID) : rng.pick(MINOR);
  }
  const injury = fatal ? null : woundSomebody(world, defender.id, injuryKind, attacker.id);
  return { outcome: down ? 'knockdown' : solid ? 'solid_hit' : 'minor_hit', injury, fatal };
}

/**
 * What one fighter can honestly tell about another across a tavern table -
 * words, never percentages. The player reads "sotva stojí rovně", not 78.4%.
 */
export function sizeUp(world: World, other: Character): string[] {
  const f = combatCapacity(world, other);
  const signs: string[] = [];
  if (f.fed <= 0.6) signs.push('starved');
  if (f.drunk < 0.95) signs.push('drunk');
  if (f.ill < 1) signs.push('ill');
  if (f.hurt < 0.9) signs.push('hurt');
  if (f.tired <= 0.82) signs.push('spent');
  if (f.seasoned >= 1.15) signs.push('seasoned');
  return signs;
}

// ---------------------------------------------------------------------------
// The pending answer - a struck mind owes the world a decision
// ---------------------------------------------------------------------------

export function callToAnswer(db: DB, victim: ID, brawlId: ID, fromId: ID, tick: number): void {
  run(
    db,
    `INSERT INTO combat_calls (character_id, brawl_id, from_id, since_tick) VALUES (?, ?, ?, ?)
     ON CONFLICT(character_id) DO UPDATE SET brawl_id = ?, from_id = ?, since_tick = ?`,
    victim, brawlId, fromId, tick, brawlId, fromId, tick,
  );
}

export function pendingCall(db: DB, characterId: ID): { brawlId: ID; fromId: ID; sinceTick: number } | null {
  const r = one<{ brawl_id: ID; from_id: ID; since_tick: number }>(
    db, 'SELECT brawl_id, from_id, since_tick FROM combat_calls WHERE character_id = ?', characterId,
  );
  return r ? { brawlId: r.brawl_id, fromId: r.from_id, sinceTick: r.since_tick } : null;
}

export function answered(db: DB, characterId: ID): void {
  run(db, 'DELETE FROM combat_calls WHERE character_id = ?', characterId);
}

// ---------------------------------------------------------------------------
// Upkeep - every tick, cheap; the heavier accounting at dawn
// ---------------------------------------------------------------------------

export function combatUpkeep(world: World): void {
  ensureCombatTables(world.db);
  const db = world.db;

  // 1. Unanswered calls age out into the safe default: cover up. The world
  //    never volunteers a counter-attack on a silent player's behalf.
  for (const c of all<{ character_id: ID; brawl_id: ID; since_tick: number }>(
    db, 'SELECT character_id, brawl_id, since_tick FROM combat_calls WHERE since_tick <= ?', world.tick - 2,
  )) {
    run(db, 'UPDATE brawlers SET stance = ? WHERE brawl_id = ? AND character_id = ?', 'defend', c.brawl_id, c.character_id);
    run(db, 'DELETE FROM combat_calls WHERE character_id = ?', c.character_id);
  }

  // 2. A brawl nobody has swung in for a phase burns out on its own.
  for (const b of all<Brawl>(db, 'SELECT * FROM brawls WHERE ended_tick IS NULL', )) {
    const lastBlow = one<{ t: number }>(
      db,
      `SELECT MAX(tick) AS t FROM events WHERE type IN ('Struck', 'Shoved', 'WeaponDrawn') AND payload LIKE ?`,
      `%${b.id}%`,
    )?.t ?? b.started_tick;
    if (world.tick - lastBlow >= 2) {
      run(db, 'UPDATE brawls SET ended_tick = ?, outcome = COALESCE(outcome, ?) WHERE id = ?', world.tick, 'burned_out', b.id);
      run(db, 'DELETE FROM combat_calls WHERE brawl_id = ?', b.id);
    } else {
      settleIfDone(world, b);
    }
  }

  if (world.tick % 4 !== 1) return; // the rest is dawn work

  // 3. Wounds close when their time comes...
  run(db, 'UPDATE injuries SET healed = 1 WHERE healed = 0 AND heals_tick <= ?', world.tick);

  // 4. ...unless they fester. An untreated cut in a medieval village is a
  //    coin-flip with worse odds than the knife that made it.
  for (const w of all<Injury>(
    db, 'SELECT * FROM injuries WHERE healed = 0 AND infection_risk > 0', )
  ) {
    if (!world.rng.chance(w.infection_risk * 0.25)) continue;
    const worse = Math.min(1.1, w.severity + 0.2);
    run(db, 'UPDATE injuries SET severity = ?, heals_tick = heals_tick + 8 WHERE id = ?', worse, w.id);
    const ch = world.character(w.character_id);
    if (!ch || !ch.alive) continue;
    if (worse > 1) {
      // The wound won. A week after the knife came out, quietly, at home -
      // which is how most fight deaths actually arrived.
      die(db, ch.id, world.tick, 'wounds');
      world.emit({
        type: 'Died', placeId: ch.placeId, actorId: ch.id, visibility: 'public',
        salience: 1, textKey: 'ev.diedOfWounds', textParams: { actor: ch.name },
      });
    } else {
      world.emit({
        type: 'WoundFestered', placeId: ch.placeId, actorId: ch.id, visibility: 'local',
        salience: 0.9, textKey: 'ev.woundFestered', textParams: { actor: ch.name },
      });
    }
  }
}
