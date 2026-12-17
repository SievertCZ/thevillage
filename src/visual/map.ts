// THE MAP
//
// Drawn from the world's own graph of places and roads, never from a picture
// with hotspots pasted on top. If somebody founds a library, it appears on the
// map because it exists, standing where the road that reaches it says it does.
// A painted map would be a lie the moment the world changed.
//
// Coordinates are presentation, not world state, so they live here rather than
// in the database. Places we know about are placed by hand, because a village
// laid out by a force-directed algorithm looks like a molecule. Anything
// founded later is placed deterministically near whatever it connects to.

import type { Place } from '../core/types.ts';
import { hashOf } from './identity.ts';

export type MapPoint = { x: number; y: number };

// THE CANVAS IS WIDER THAN IT IS TALL. The client paints 0..100 x 0..100 into
// a 3:2 frame, so a vertical unit is worth about two thirds of a horizontal
// one on screen. Every clearance below is judged in that squashed space,
// because that is the space the eye actually reads.
const YSQUASH = 0.66;

/**
 * Hand-placed so the village reads as a village. Space is 0..100 both ways.
 *
 * THE PLAT, NOT THE GRAPH. This layout was solved against the real road list
 * so that NO TWO ROADS CROSS and no road brushes past a place it does not
 * serve (checked as straight segments in screen space). The composition:
 *
 *   - The square is the hub, dead centre, with the well, bakery, chapel and
 *     row a short step away - the core you can walk in a phase.
 *   - The fields are the north-west band: pasture above the well, the two
 *     fields stacked above it, the granary between fields and square, the
 *     mill out west by its stream. Mill and granary each reach both fields
 *     and none of those four roads cross - the granary's pair is nested
 *     inside the mill's.
 *   - The woods are the south-east: park at the village edge, forest beyond,
 *     quarry past the forest, and the ridge alone up the east side, reached
 *     only from the woods and the manor - which is what a retreat is.
 *   - Meridan is elsewhere and drawn as elsewhere: the far north-east corner,
 *     one long road out of the square and nothing else touching it.
 */
const LAYOUT: Record<string, MapPoint> = {
  // The core, ringed around the square.
  pl_square: { x: 46, y: 52 },
  pl_well: { x: 37, y: 45 },
  pl_bakery: { x: 28, y: 56 },
  pl_church: { x: 35, y: 66 },
  pl_row: { x: 52, y: 68 },
  // One street back from the square, never on it - which is part of how it
  // works, because going there is a thing you can be seen doing.
  pl_lantern: { x: 60, y: 74 },
  pl_cafe: { x: 69, y: 66 },
  pl_library: { x: 76, y: 58 },
  // The seat is up and visible on the way out of town; the retreat is out on
  // the east edge and reached only from the woods and the manor.
  pl_manor: { x: 64, y: 43 },
  pl_ridge: { x: 90, y: 44 },
  // The working north-west: granary between the fields and the square that
  // eats from it, mill out west, fields stacked at the top of the map.
  pl_granary: { x: 44, y: 32 },
  pl_mill: { x: 16, y: 44 },
  pl_pasture: { x: 33, y: 32 },
  pl_farm_n: { x: 30, y: 21 },
  pl_farm_s: { x: 30, y: 9 },
  // The green south-east.
  pl_park: { x: 49, y: 80 },
  pl_forest: { x: 74, y: 85 },
  pl_quarry: { x: 88, y: 74 },
  // Elsewhere, and drawn as elsewhere: across a gap, off in its own corner.
  pl_town: { x: 90, y: 12 },
};

/** How close two places may be drawn before they read as one smudge. */
const CLEARANCE = 8;

/**
 * Where to draw a place. Known places sit where they were put; anything founded
 * during play is tucked deterministically beside its neighbour, so it does not
 * wander between page loads.
 */
export function pointFor(place: Place, neighbours: string[], taken: MapPoint[] = []): MapPoint {
  const known = LAYOUT[place.id];
  if (known) return known;

  // Anything founded during play is tucked beside whatever it connects to, at
  // an angle derived from its own id so it does not wander between page loads.
  // It then walks around that neighbour until it is clear of everything already
  // drawn - because deterministic and legible are different things, and six new
  // places at six hash angles all landed on top of each other.
  const anchor = neighbours.map((n) => LAYOUT[n]).find(Boolean);
  const h = hashOf(place.id);
  const base = anchor ?? { x: 50, y: 50 };
  const occupied = [...Object.values(LAYOUT), ...taken];

  for (let step = 0; step < 24; step += 1) {
    const angle = (((h % 360) + step * 37) * Math.PI) / 180;
    const radius = 10 + (h % 4) + Math.floor(step / 8) * 5;
    const at = {
      x: Math.max(6, Math.min(94, Math.round((base.x + Math.cos(angle) * radius) * 10) / 10)),
      y: Math.max(8, Math.min(92, Math.round((base.y + (Math.sin(angle) * radius) / YSQUASH) * 10) / 10)),
    };
    const clear = occupied.every(
      (o) => Math.hypot(o.x - at.x, (o.y - at.y) * YSQUASH) >= CLEARANCE,
    );
    if (clear) return at;
  }
  // Twenty-four tries and nowhere clear: the map is full, and a legible overlap
  // beats an invisible place.
  const angle = ((h % 360) * Math.PI) / 180;
  return {
    x: Math.max(6, Math.min(94, Math.round((base.x + Math.cos(angle) * 12) * 10) / 10)),
    y: Math.max(8, Math.min(92, Math.round((base.y + Math.sin(angle) * 12) * 10) / 10)),
  };
}

/**
 * Which patch of country a place belongs to, for the soft painted areas under
 * the roads. Decided by what the place IS, never by what the viewer has seen,
 * so the areas hold still while discovery fills them in.
 */
export function zoneOf(place: Pick<Place, 'kind' | 'region'>): 'town' | 'fields' | 'woods' | 'core' {
  if (place.region === 'town') return 'town';
  if (['farm', 'pasture', 'mill', 'granary'].includes(place.kind)) return 'fields';
  if (['forest', 'quarry', 'retreat'].includes(place.kind)) return 'woods';
  return 'core';
}

/**
 * How much a road should bow, and to which side. A straight line reads as a
 * diagram; a road bows a little, the way a cart actually goes. The bow is
 * deterministic (same world, same map) and it leans AWAY from whichever place
 * stands nearest the road's midpoint, so a curve never grazes a house the
 * road was never meant to visit.
 *
 * Returned in map units, signed: positive bows to the left of a->b in screen
 * space.
 */
export function bendFor(a: MapPoint, b: MapPoint, others: MapPoint[], key: string): number {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const vx = b.x - a.x;
  const vy = (b.y - a.y) * YSQUASH;
  const len = Math.hypot(vx, vy) || 1;
  // Which side of the road is the nearest bystander on, and how near?
  let side = 0;
  let nearest = Infinity;
  for (const o of others) {
    const ox = o.x - mid.x;
    const oy = (o.y - mid.y) * YSQUASH;
    const d = Math.hypot(ox, oy);
    if (d < nearest) {
      nearest = d;
      side = Math.sign(vx * oy - vy * ox) || 1;
    }
  }
  // A short lane barely bows; a long road wanders more. Never more than a
  // gentle arc - this is a road, not a river.
  const wander = Math.min(3.4, 0.9 + len / 22 + (hashOf(key) % 7) / 10);
  const dodge = nearest < 7 ? Math.min(3.2, 7 - nearest) : 0;
  return -side * Math.max(wander, dodge);
}

/** A label for a region, so the map can say where one settlement ends. */
export const REGION_LABEL: Record<string, string> = {
  village: 'The village',
  town: 'Half a day away',
};

/**
 * The bounding box of a region's places, so the map can draw a soft boundary
 * around a settlement rather than leaving points floating on nothing.
 */
export function regionBounds(points: MapPoint[]): { x: number; y: number; w: number; h: number } | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const pad = 7;
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return {
    x,
    y,
    w: Math.max(...xs) - Math.min(...xs) + pad * 2,
    h: Math.max(...ys) - Math.min(...ys) + pad * 2,
  };
}
