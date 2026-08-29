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

/** Hand-placed so the village reads as a village. Space is 0..100 both ways. */
const LAYOUT: Record<string, MapPoint> = {
  // Laid out to follow the roads that actually exist, so the drawing reads as
  // a place rather than a graph. The fields sit above the mill and the granary
  // they feed; the square is the hub everything else hangs off; the woods sit
  // out past the park. One crossing between the fields is unavoidable - both
  // feed both - so it is placed where nothing else competes for the space.
  pl_farm_n: { x: 20, y: 12 },
  pl_farm_s: { x: 45, y: 10 },
  pl_mill: { x: 14, y: 33 },
  pl_granary: { x: 47, y: 31 },
  pl_bakery: { x: 24, y: 54 },
  pl_square: { x: 47, y: 55 },
  pl_cafe: { x: 68, y: 40 },
  pl_library: { x: 76, y: 60 },
  pl_row: { x: 25, y: 76 },
  pl_church: { x: 45, y: 80 },
  pl_park: { x: 63, y: 78 },
  pl_forest: { x: 80, y: 88 },
  // The six added later, hand-placed for the same reason as the rest: six
  // places tucked at hash angles beside their neighbours overlapped each other
  // and the map stopped reading as a village at all. Each sits where the roads
  // that reach it say it should.
  //
  // The well is deliberately near the middle of everything. It is the one thing
  // in the village that everybody needs and nobody owns, so it belongs where
  // people cross each other on the way to somewhere else.
  pl_well: { x: 36, y: 44 },
  pl_pasture: { x: 30, y: 24 },
  pl_quarry: { x: 93, y: 82 },
  // One street back from the square, never on it - which is part of how it
  // works, because going there is a thing you can be seen doing.
  pl_lantern: { x: 58, y: 66 },
  // The seat is up and visible; the retreat is out on the edge and reached only
  // from the woods. Their positions say what they are before anybody clicks.
  pl_manor: { x: 62, y: 20 },
  pl_ridge: { x: 90, y: 48 },
  // Elsewhere, and drawn as elsewhere: across a gap, off in its own corner.
  pl_town: { x: 91, y: 13 },
};

/** How close two places may be drawn before they read as one smudge. */
const CLEARANCE = 11;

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
      x: Math.max(4, Math.min(96, Math.round((base.x + Math.cos(angle) * radius) * 10) / 10)),
      y: Math.max(6, Math.min(94, Math.round((base.y + Math.sin(angle) * radius) * 10) / 10)),
    };
    const clear = occupied.every(
      (o) => Math.hypot(o.x - at.x, o.y - at.y) >= CLEARANCE,
    );
    if (clear) return at;
  }
  // Twenty-four tries and nowhere clear: the map is full, and a legible overlap
  // beats an invisible place.
  const angle = ((h % 360) * Math.PI) / 180;
  return {
    x: Math.max(4, Math.min(96, Math.round((base.x + Math.cos(angle) * 12) * 10) / 10)),
    y: Math.max(6, Math.min(94, Math.round((base.y + Math.sin(angle) * 12) * 10) / 10)),
  };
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
