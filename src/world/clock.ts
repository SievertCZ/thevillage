// THE CLOCK
//
// World time is anchored to the real clock, not to a `setInterval`. The tick a
// world is on is a pure function of how long it has existed:
//
//   tick = floor((now - epoch) / phaseSeconds)
//
// Three things follow, and all three matter.
//
//  1. The world keeps proper time across a server restart. A crash does not
//     rewind the village or freeze it.
//  2. Pace is a property of the world, stored with it, rather than of whichever
//     process happens to be running.
//  3. Most importantly: it lets the world run SLOWLY. This game is meant to be
//     checked a few times a day for a few minutes, the way Travian or OGame
//     were. At eight seconds a phase a player cannot finish reading a scene
//     before it changes, and every act they submit resolves into a village
//     they no longer recognise. Slow time is not a limitation to be tuned
//     away; it is the thing that makes deliberation, travel and waiting for
//     someone mean anything at all.

export const PHASES_PER_DAY = 4;

export type Pace = {
  id: string;
  /** Real seconds per world phase. */
  phaseSeconds: number;
  /** Short description for the operator, not for players. */
  note: string;
};

export const PACES: Pace[] = [
  {
    id: 'real',
    phaseSeconds: 6 * 60 * 60,
    note: 'One world day per real day. Dawn, midday, dusk and night fall six hours apart.',
  },
  {
    id: 'brisk',
    phaseSeconds: 60 * 60,
    note: 'One world day every four hours. Still comfortable to play, faster to watch.',
  },
  {
    id: 'fast',
    phaseSeconds: 15 * 60,
    note: 'One world day per hour. For a session where you want to see consequences land.',
  },
  {
    id: 'demo',
    phaseSeconds: 10,
    note: 'One world day every forty seconds. For development only - unplayable by design.',
  },
];

export const PACE_BY_ID = new Map(PACES.map((p) => [p.id, p]));
export const DEFAULT_PACE = 'brisk';

export function paceSeconds(idOrSeconds: string): number {
  const preset = PACE_BY_ID.get(idOrSeconds);
  if (preset) return preset.phaseSeconds;
  const n = Number(idOrSeconds);
  return Number.isFinite(n) && n > 0 ? n : PACE_BY_ID.get(DEFAULT_PACE)!.phaseSeconds;
}

/**
 * Which tick the world should be on, given when it was founded.
 *
 * `nowMs` is passed in rather than read here so that headless runs, replays and
 * tests can drive time themselves. The simulation core never reads the clock.
 */
export function tickFor(epochMs: number, phaseSeconds: number, nowMs: number): number {
  if (phaseSeconds <= 0) return 0;
  return Math.max(0, Math.floor((nowMs - epochMs) / (phaseSeconds * 1000)));
}

/** Real milliseconds until the world moves on. */
export function msUntilNextPhase(epochMs: number, phaseSeconds: number, nowMs: number): number {
  if (phaseSeconds <= 0) return 0;
  const period = phaseSeconds * 1000;
  const elapsed = nowMs - epochMs;
  return period - (((elapsed % period) + period) % period);
}

/** Human-readable countdown, e.g. "3h 12m" or "48s". */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
