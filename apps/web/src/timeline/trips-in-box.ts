// Picking trips on the trip diagram by dragging a box: which trips' lines pass through it.

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A trip as drawn: its id and the points of its line, flat as x, y, x, y ... */
export interface DrawnTrip {
  id: number;
  points: number[];
}

/** Whether the straight line from a to b passes through, or lies inside, an upright box. */
function segmentInBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
): boolean {
  // Liang-Barsky: narrow the part of the segment that is inside each of the four edges in turn.
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edges: [number, number][] = [
    [-dx, ax - left],
    [dx, right - ax],
    [-dy, ay - top],
    [dy, bottom - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false; // parallel to this edge and outside it
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

/** The ids of the trips whose lines touch the box, in the order given. The box's corners may be in any order. */
export function tripsInBox(trips: DrawnTrip[], box: Box): number[] {
  const left = Math.min(box.x0, box.x1);
  const right = Math.max(box.x0, box.x1);
  const top = Math.min(box.y0, box.y1);
  const bottom = Math.max(box.y0, box.y1);
  const found: number[] = [];
  for (const trip of trips) {
    const p = trip.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (segmentInBox(p[i], p[i + 1], p[i + 2], p[i + 3], left, top, right, bottom)) {
        found.push(trip.id);
        break;
      }
    }
  }
  return found;
}

/** Adds a trip to those picked, or takes it out if it is there already. */
export const togglePicked = (picked: number[], tripId: number): number[] =>
  picked.includes(tripId) ? picked.filter((id) => id !== tripId) : [...picked, tripId];
