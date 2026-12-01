// The geometry of a path: distances along it, cutting a stretch out of it, where stops sit on it
// and how close it comes to a point or to another path.
import { distanceM } from '../vehicle-days.ts';

export type Coord = [number, number];

/** Distance along a path at each of its points, in metres. */
export function pathDistances(coords: Coord[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++)
    out.push(
      out[i - 1] + distanceM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]),
    );
  return out;
}

/** The stretch of a path between two distances along it, with the cut ends interpolated. */
export function slicePath(
  coords: Coord[],
  dists: ArrayLike<number>,
  from: number,
  to: number,
): Coord[] {
  const at = (d: number, k: number): Coord => {
    // k is the first point at or beyond d.
    if (k <= 0) return coords[0];
    if (k >= coords.length) return coords[coords.length - 1];
    const span = dists[k] - dists[k - 1];
    const f = span > 0 ? (d - dists[k - 1]) / span : 0;
    return [
      coords[k - 1][0] + (coords[k][0] - coords[k - 1][0]) * f,
      coords[k - 1][1] + (coords[k][1] - coords[k - 1][1]) * f,
    ];
  };
  let a = 0;
  while (a < coords.length && dists[a] < from) a++;
  let b = a;
  while (b < coords.length && dists[b] < to) b++;
  const out: Coord[] = [at(from, a)];
  for (let k = a; k < b; k++) if (dists[k] > from) out.push(coords[k]);
  out.push(at(to, b));
  return out;
}

/**
 * Which point of a path each stop sits at, at or after the previous stop's.
 * The first and last stops take the path's two ends.
 *
 * A path can pass the same place twice (a divided road, a turn-round, a loop). The stop belongs to
 * the first pass that comes about as close as any pass does: taking the nearest point of the whole
 * remaining path could jump to the second pass, and every stop after it would then be squeezed
 * into what is left of the path.
 */
export function locateStops(coords: Coord[], stops: Coord[]): number[] {
  const out: number[] = [];
  let at = 0;
  stops.forEach((s, i) => {
    if (i === stops.length - 1) at = coords.length - 1;
    else if (i > 0) {
      const d = (k: number) => distanceM(s[0], s[1], coords[k][0], coords[k][1]);
      let bestD = Infinity;
      for (let k = at; k < coords.length; k++) bestD = Math.min(bestD, d(k));
      // The first point that is nearly as close as the closest, then on to the closest point of that pass.
      const near = bestD + Math.max(25, bestD * 0.5);
      let k = at;
      while (k < coords.length - 1 && d(k) > near) k++;
      while (k < coords.length - 1 && d(k + 1) <= d(k)) k++;
      at = k;
    }
    out.push(at);
  });
  return out;
}

/** How close a path comes to a point, in metres. */
export function distanceToPathM(coords: Coord[], lon: number, lat: number): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const bx = (coords[i][0] - lon) * kx;
    const by = (coords[i][1] - lat) * ky;
    if (i === 0) {
      best = Math.hypot(bx, by);
      continue;
    }
    const ax = (coords[i - 1][0] - lon) * kx;
    const ay = (coords[i - 1][1] - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const span = dx * dx + dy * dy;
    const f = span > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span)) : 0;
    best = Math.min(best, Math.hypot(ax + f * dx, ay + f * dy));
  }
  return best;
}

/** How close two paths come to each other, in metres: nothing where they cross. */
export function distanceBetweenPathsM(a: Coord[], b: Coord[]): number {
  if (!a.length || !b.length) return Infinity;
  const side = (p: Coord, q: Coord, r: Coord) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  // The box round b, so that most of a long path is passed over quickly.
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity;
  for (const p of b) {
    west = Math.min(west, p[0]);
    east = Math.max(east, p[0]);
    south = Math.min(south, p[1]);
    north = Math.max(north, p[1]);
  }
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1];
    const q = a[i];
    if (
      Math.max(p[0], q[0]) < west ||
      Math.min(p[0], q[0]) > east ||
      Math.max(p[1], q[1]) < south ||
      Math.min(p[1], q[1]) > north
    )
      continue;
    for (let j = 1; j < b.length; j++) {
      const r = b[j - 1];
      const s = b[j];
      if (side(p, q, r) !== side(p, q, s) && side(r, s, p) !== side(r, s, q)) return 0;
    }
  }
  let best = Infinity;
  for (const p of a) best = Math.min(best, distanceToPathM(b, p[0], p[1]));
  for (const p of b) best = Math.min(best, distanceToPathM(a, p[0], p[1]));
  return best;
}
