// ONBOARDING IS NOT A TUTORIAL. IT IS THE FIRST CHAPTER OF A LIFE.
//
// Jan's brief (2026-08-29), the law of this file:
//
//   - Registration already created the character. What follows is the world
//     REACTING to who arrived - the first consequence of the creation screen.
//   - The help is DIEGETIC: a real inhabitant walks up, sized to the newcomer
//     by nature, age and purse, and says something that leaves real hooks -
//     work at a named place, a bed before dark, a face with a name.
//   - Everything is REAL STATE. The bread handed over leaves the giver's bag.
//     The kindness becomes a DEBT memory. The meeting is a public event the
//     chronicle will still show at day 100: "Den 0 - Sela Ward tě potkala na
//     cestě. Dala ti kus chleba." No parallel world, no reset, no
//     onboarding-only people.
//   - Three soft days: arrival (guide + hooks), survival (the systems teach
//     themselves through need), REMEMBERING (somebody references what the
//     newcomer actually did), and then a quiet sentence instead of a
//     TUTORIAL COMPLETED banner. After that there is nothing special left
//     to switch off, because nothing special was ever running - only life.
//
// Mechanically this file only PLACES people and WRITES first entries through
// the same tables every other system uses: events, messages, memories,
// relationships, inventory. The engine never knows it happened.

import { all, one, run, type DB } from '../core/db.ts';
import { j, pj } from '../core/db.ts';
import type { Character, ID } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import { applyFeeling } from './relationships.ts';
import type { World } from './engine.ts';

export function ensureOnboardingTables(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS onboarding (
      character_id TEXT PRIMARY KEY,
      guide_id     TEXT NOT NULL,
      hook_place   TEXT,
      arrived_tick INTEGER NOT NULL,
      stage        INTEGER NOT NULL DEFAULT 0,
      done         INTEGER NOT NULL DEFAULT 0
    );
  `);
}

// ---------------------------------------------------------------------------
// Who walks up to the stranger - the guide, chosen by fit, never invented
// ---------------------------------------------------------------------------

type Sensitivities = { socialOpenness?: number; curiosity?: number };

/**
 * The first face is not random. A warm newcomer is met by the village's own
 * warmth; a pragmatic one by somebody with work to offer; an ambitious one by
 * standing; a watchful one by the person who ALSO watches the road. Whoever
 * it is, they are a real inhabitant the player can meet again in fifty days -
 * and who will remember this morning, because it is written into them.
 */
export function chooseGuide(world: World, ch: Character): Character | null {
  const folk = world
    .livingCharacters()
    .filter((c) => c.mind === 'native' && c.id !== ch.id && c.placeId !== 'away' && (c.age ?? 30) >= 16);
  if (folk.length === 0) return null;

  const owners = new Set(world.places().filter((p) => p.ownerId).map((p) => p.ownerId as string));
  const scored = folk.map((c) => {
    const raw = (c as unknown as { sensitivities?: string | Sensitivities }).sensitivities;
    const sens: Sensitivities = typeof raw === 'string' ? pj<Sensitivities>(raw, {}) : (raw ?? {});
    let s = (sens.socialOpenness ?? 0.4) + (sens.curiosity ?? 0.3) * 0.5;
    switch (ch.nature) {
      case 'warm':
      case 'devoted':
        if (c.nature === 'warm' || c.nature === 'devoted') s += 0.6;
        if (c.gender === 'f') s += 0.2;
        break;
      case 'pragmatic':
        if (owners.has(c.id)) s += 0.8; // somebody who can actually offer a shift
        break;
      case 'ambitious':
        if (c.office !== 'none') s += 1.0;
        s += c.standing * 0.5;
        break;
      case 'watchful':
      case 'guarded':
        if (c.nature === 'watchful' || c.nature === 'guarded') s += 0.6;
        break;
      default:
        break;
    }
    // The world's little grain of chance, from the world's own dice.
    return { c, s: s + world.rng.next() * 0.15 };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored[0].c;
}

/** Where the guide points the newcomer, by what the newcomer is. */
function hookPlace(world: World, ch: Character): { id: ID; name: string } | null {
  const byKind = (kinds: string[]) => {
    for (const k of kinds) {
      const p = world.places().find((pl) => pl.kind === k);
      if (p) return { id: p.id, name: p.name };
    }
    return null;
  };
  switch (ch.nature) {
    case 'pragmatic': return byKind(['mill', 'farm', 'smithy']);
    case 'ambitious': return byKind(['library', 'manor', 'square']);
    case 'warm':
    case 'devoted': return byKind(['tavern', 'cafe', 'church']);
    default: return byKind(['bakery', 'mill', 'farm']);
  }
}

// ---------------------------------------------------------------------------
// Day 0 - the arrival, made of real rows
// ---------------------------------------------------------------------------

export type Prologue = { blocks: { key: string; params: Record<string, string | number> }[] };

/**
 * Called once, from the join handler, right after the character exists.
 * Returns the prologue for the client to show; everything else this function
 * does is already true in the world by the time it returns.
 */
export function beginLife(world: World, ch: Character): Prologue {
  ensureOnboardingTables(world.db);
  const locale = (one<{ locale: string }>(world.db, 'SELECT locale FROM world WHERE id = 1')?.locale ?? 'cs') as 'cs' | 'en';

  const guide = chooseGuide(world, ch);
  const hook = hookPlace(world, ch);

  // The prologue tells the truth: the purse in the text is the purse in the
  // table, and the road behind is as long as the age in front.
  const blocks: Prologue['blocks'] = [
    { key: 'prolog.road', params: {} },
    { key: 'prolog.purse', params: { coin: Math.round(ch.coin) } },
    { key: 'prolog.heard', params: {} },
    { key: `prolog.nature.${ch.nature}`, params: {} },
    { key: 'prolog.hill', params: {} },
  ];

  if (!guide) {
    blocks.push({ key: 'prolog.arrive', params: { coin: Math.round(ch.coin), place: world.place(ch.placeId)?.name ?? '' } });
    return { blocks }; // an empty village still gets an arrival
  }

  // The guide walks to the square. Really. If somebody watches the map at
  // that moment, they see her cross it.
  world.moveCharacter(guide.id, ch.placeId);

  // The meeting is a public event - the chronicle's "Den 0".
  const met = world.emit({
    type: 'Newcomer',
    placeId: ch.placeId,
    actorId: guide.id,
    targetId: ch.id,
    visibility: 'public',
    salience: 0.7,
    textKey: 'ev.onboard.met',
    textParams: { actor: guide.name, target: ch.name },
  });

  // What she says depends on who arrived - and it lands in the real inbox.
  const lineKey = `onboard.line.${ch.nature}`;
  const line = t(locale, lineKey, { place: hook?.name ?? '', name: guide.name });
  run(
    world.db,
    `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
     VALUES (?, ?, ?, ?, 'plain', NULL, ?, ?, 0, 0)`,
    world.nextId('msg'), guide.id, ch.id, line, world.tick, world.tick,
  );

  // Both of them will remember this morning - separately, as people do.
  run(
    world.db,
    `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
     VALUES (?, ?, 'EVENT', ?, 'mem.onboard.firstFace', ?, 0.7, 0.4, 1, 'witnessed', ?, ?, 0)`,
    world.nextId('mem'), ch.id, j([guide.id]), j({ other: guide.name }), met, world.tick,
  );
  run(
    world.db,
    `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
     VALUES (?, ?, 'EVENT', ?, 'mem.onboard.stranger', ?, 0.5, 0.1, 1, 'witnessed', ?, ?, 0)`,
    world.nextId('mem'), guide.id, j([ch.id]), j({ other: ch.name }), met, world.tick,
  );
  applyFeeling(world.db, ch.id, guide.id, { familiarity: 0.2, trust: 0.1 }, met, world.tick);
  applyFeeling(world.db, guide.id, ch.id, { familiarity: 0.15 }, met, world.tick);

  // A poor newcomer gets bread - IF the guide actually carries any. It leaves
  // her bag, it enters the world's memory as a debt, and somebody saw it.
  if (ch.coin < 10 && world.stock(guide.id, 'bread') >= 1) {
    world.addStock(guide.id, 'bread', -1);
    world.addStock(ch.id, 'bread', 1);
    const gave = world.emit({
      type: 'Gifted',
      placeId: ch.placeId,
      actorId: guide.id,
      targetId: ch.id,
      visibility: 'public',
      salience: 0.6,
      textKey: 'ev.onboard.bread',
      textParams: { actor: guide.name, target: ch.name },
    });
    run(
      world.db,
      `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
       VALUES (?, ?, 'DEBT', ?, 'mem.onboard.owe', ?, 0.8, 0.5, 1, 'witnessed', ?, ?, 0)`,
      world.nextId('mem'), ch.id, j([guide.id]), j({ other: guide.name }), gave, world.tick,
    );
    applyFeeling(world.db, ch.id, guide.id, { obligation: 0.3, affection: 0.15 }, gave, world.tick);
  }

  run(
    world.db,
    'INSERT OR REPLACE INTO onboarding (character_id, guide_id, hook_place, arrived_tick, stage, done) VALUES (?, ?, ?, ?, 0, 0)',
    ch.id, guide.id, hook?.id ?? null, world.tick,
  );

  blocks.push({ key: 'prolog.met', params: { name: guide.name } });
  // The last breath dissolves into the screen it describes: the purse in the
  // text is the purse in the HUD one click later, knife and all.
  const knife = world.stock(ch.id, 'knife') >= 1;
  blocks.push({
    key: knife ? 'prolog.arriveKnife' : 'prolog.arrive',
    params: { coin: Math.round(ch.coin), place: world.place(ch.placeId)?.name ?? '' },
  });
  return { blocks };
}

// ---------------------------------------------------------------------------
// The soft arc - dawns 1..3 after arrival
// ---------------------------------------------------------------------------

export function onboardingDawn(world: World): void {
  ensureOnboardingTables(world.db);
  const rows = all<{ character_id: ID; guide_id: ID; arrived_tick: number; stage: number }>(
    world.db, 'SELECT character_id, guide_id, arrived_tick, stage FROM onboarding WHERE done = 0',
  );
  for (const row of rows) {
    const ch = world.character(row.character_id);
    if (!ch || !ch.alive) {
      run(world.db, 'UPDATE onboarding SET done = 1 WHERE character_id = ?', row.character_id);
      continue;
    }
    const daysIn = Math.floor((world.tick - row.arrived_tick) / 4);

    // DAY 2 - PEOPLE REMEMBER. Whoever the newcomer actually dealt with most
    // says so - and if they dealt with nobody, the guide still nods to them.
    // The lesson is not scripted kindness; it is that the ledger is real.
    if (daysIn >= 2 && row.stage < 2) {
      const most = one<{ who: ID; n: number }>(
        world.db,
        `SELECT CASE WHEN actor_id = ? THEN target_id ELSE actor_id END AS who, COUNT(*) AS n
           FROM events
          WHERE tick > ? AND (actor_id = ? OR target_id = ?)
            AND actor_id IS NOT NULL AND target_id IS NOT NULL
            AND who IS NOT NULL AND who != ?
          GROUP BY who ORDER BY n DESC LIMIT 1`,
        ch.id, row.arrived_tick, ch.id, ch.id, ch.id,
      );
      const rememberer = world.character(most?.who ?? row.guide_id) ?? world.character(row.guide_id);
      if (rememberer && rememberer.alive) {
        const locale = (one<{ locale: string }>(world.db, 'SELECT locale FROM world WHERE id = 1')?.locale ?? 'cs') as 'cs' | 'en';
        run(
          world.db,
          `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
           VALUES (?, ?, ?, ?, 'warm', NULL, ?, ?, 0, 0)`,
          world.nextId('msg'), rememberer.id, ch.id,
          t(locale, 'onboard.line.remembered', { name: rememberer.name }),
          world.tick, world.tick,
        );
      }
      run(world.db, 'UPDATE onboarding SET stage = 2 WHERE character_id = ?', ch.id);
      continue;
    }

    // DAY 3+ - the quiet sentence, and nothing to switch off afterwards.
    if (daysIn >= 3) {
      world.emit({
        type: 'Settled',
        placeId: ch.placeId,
        actorId: ch.id,
        visibility: 'private',
        salience: 0.6,
        textKey: 'ev.onboard.settled',
        textParams: { actor: ch.name },
      });
      run(world.db, 'UPDATE onboarding SET stage = 3, done = 1 WHERE character_id = ?', ch.id);
    }
  }
}
