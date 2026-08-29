// GET /api/goals - "this year I want..."
//
// THE THINNEST POSSIBLE ADAPTER. The derivation lives in src/world/goals.ts,
// where the world's own rules are; this file only renders the result into the
// player's language and shapes it for the wire. Session gating happens in
// server.ts with the same resolveCharacter every player route uses - by the
// time this function runs, `me` is a real, living, authenticated body.
//
// THE WALL: goals are computed for the session's own character and read only
// their own state plus the public record. Nothing in this payload is about
// anybody else.

import type { Character, Locale } from '../core/types.ts';
import { t } from '../i18n/index.ts';
import type { World } from '../world/engine.ts';
import { lifeGoalsOf } from '../world/goals.ts';

export function goalsPayload(world: World, me: Character, locale: Locale): Record<string, unknown> {
  const goals = lifeGoalsOf(world.db, me, world.tick).map((g) => ({
    id: g.id,
    text: t(locale, g.textKey, g.params),
    textKey: g.textKey,
    params: g.params,
    progress: g.progress,
    done: g.done,
    doneText: g.done ? t(locale, 'goal.done') : null,
  }));
  return {
    day: world.time().day,
    title: t(locale, 'goal.title'),
    goals,
  };
}
