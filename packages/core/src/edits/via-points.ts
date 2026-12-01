// Points a line's path is pulled through between two of its stops, when the path of a route change
// is dragged onto another road. A point belongs to the stretch after one stop; within a stretch the
// points are kept in the order the path meets them.

type Point = [number, number];

export interface ViaPoint {
  /** The path passes through the point between this stop (its place in the new stop list) and the next. */
  after: number;
  lon: number;
  lat: number;
}

/** How far along a path, in metres, it comes closest to a point: the first such place if it comes back. */
function alongM(coords: Point[], point: Point): number {
  const [lon, lat] = point;
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  let best = { along: 0, off: Infinity };
  let length = 0;
  for (let i = 0; i < coords.length; i++) {
    const bx = (coords[i][0] - lon) * kx;
    const by = (coords[i][1] - lat) * ky;
    if (i === 0) {
      best = { along: 0, off: Math.hypot(bx, by) };
      continue;
    }
    const ax = (coords[i - 1][0] - lon) * kx;
    const ay = (coords[i - 1][1] - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const span = dx * dx + dy * dy;
    const f = span > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span)) : 0;
    const off = Math.hypot(ax + f * dx, ay + f * dy);
    const piece = Math.sqrt(span);
    if (off < best.off - 1) best = { along: length + f * piece, off };
    length += piece;
  }
  return best.along;
}

/**
 * Which stretch of a path a point on it is in: the place in `stops` of the stop it comes after.
 * `stops` are the line's stops in calling order, and `coords` the path through them.
 */
export function stretchAt(coords: Point[], stops: Point[], point: Point): number {
  if (coords.length < 2 || stops.length < 2) return 0;
  const where = alongM(coords, point);
  let reached = 0;
  let after = 0;
  // A stop is never counted as earlier along the path than the stop before it.
  for (let k = 0; k < stops.length - 1; k++) {
    reached = Math.max(reached, alongM(coords, stops[k]));
    if (reached <= where) after = k;
  }
  return after;
}

/**
 * The points with one more: the path was grabbed at `grabbed` and pulled to `to`. The new point
 * goes in the stretch it was grabbed in, before any point of that stretch the path meets later.
 */
export function addVia(
  vias: ViaPoint[],
  coords: Point[],
  stops: Point[],
  grabbed: Point,
  to: Point,
): ViaPoint[] {
  const after = stretchAt(coords, stops, grabbed);
  const where = alongM(coords, grabbed);
  const point: ViaPoint = { after, lon: to[0], lat: to[1] };
  const at = vias.findIndex(
    (v) => v.after > after || (v.after === after && alongM(coords, [v.lon, v.lat]) > where),
  );
  return at < 0 ? [...vias, point] : [...vias.slice(0, at), point, ...vias.slice(at)];
}

/** The points with the one at `index` moved to another place. */
export function moveVia(vias: ViaPoint[], index: number, to: Point): ViaPoint[] {
  return vias.map((v, k) => (k === index ? { after: v.after, lon: to[0], lat: to[1] } : v));
}

/**
 * The points of each stretch, in order, by the place of the stop they follow. A point that names
 * no stretch of a line with `stopCount` stops is left out.
 */
export function viaByStretch(vias: ViaPoint[], stopCount: number): Map<number, Point[]> {
  const by = new Map<number, Point[]>();
  for (const v of vias) {
    if (!Number.isInteger(v.after) || v.after < 0 || v.after > stopCount - 2) continue;
    by.set(v.after, [...(by.get(v.after) ?? []), [v.lon, v.lat]]);
  }
  return by;
}
