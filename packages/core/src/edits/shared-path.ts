// How much of one path runs along another: used to time a new stretch that still follows part of
// the road a replaced stretch used, by keeping the published speed over the part they share.

type Point = [number, number];

/** How close a path comes to a point, in metres. */
function offPathM(coords: Point[], lon: number, lat: number): number {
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

/** No piece of a path longer than this is judged as one, in metres: longer pieces are cut up first. */
const STEP_M = 40;

/**
 * The length of `path`, and how much of it runs within `withinM` metres of `other`. A path that
 * crosses the other counts only for the few metres at the crossing; one in the next street over
 * does not count at all.
 */
export function sharedLengthM(
  path: Point[],
  other: Point[],
  withinM: number,
): { sharedM: number; lengthM: number } {
  let sharedM = 0;
  let lengthM = 0;
  if (other.length === 0) return { sharedM, lengthM };
  for (let i = 1; i < path.length; i++) {
    const [lon0, lat0] = path[i - 1];
    const [lon1, lat1] = path[i];
    const kx = 111_320 * Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
    const piece = Math.hypot((lon1 - lon0) * kx, (lat1 - lat0) * 110_540);
    lengthM += piece;
    // Judge the piece by the middle of each short step along it.
    const steps = Math.max(1, Math.ceil(piece / STEP_M));
    for (let k = 0; k < steps; k++) {
      const f = (k + 0.5) / steps;
      const off = offPathM(other, lon0 + (lon1 - lon0) * f, lat0 + (lat1 - lat0) * f);
      if (off <= withinM) sharedM += piece / steps;
    }
  }
  return { sharedM, lengthM };
}

/** A drive between two places, as the road router gives it. */
export interface Drive {
  metres: number;
  secs: number;
}

/** A drive slower or faster than this, in metres a second, is not believed. */
const DRIVE_SPEEDS = { least: 1.5, most: 35 };
/** With less road than this off the old stretch, the speed of the whole new drive is used, in metres. */
const LEAST_OFF_M = 100;

/**
 * How long the part of a new stretch that leaves the old road takes to drive, in seconds: `restM`
 * metres at the speed of the drive over that part. `fresh` is the drive between the new stretch's
 * two stops and `old` the drive along the stretch it replaces, of which `sharedM` metres are
 * shared: what the new drive has over the shared part of the old one is the part off the old road.
 * Null when the drives give no speed that can be believed.
 */
export function restDriveSecs(
  drive: { fresh: Drive; old: Drive | null },
  sharedM: number,
  restM: number,
): number | null {
  if (restM <= 0) return 0;
  const { fresh, old } = drive;
  let metres = fresh.metres;
  let secs = fresh.secs;
  if (old && old.metres > 0) {
    const offM = fresh.metres - sharedM;
    const offSecs = fresh.secs - old.secs * Math.min(1, sharedM / old.metres);
    if (offM >= LEAST_OFF_M && offSecs > 0) {
      metres = offM;
      secs = offSecs;
    }
  }
  const speed = secs > 0 ? metres / secs : 0;
  if (!(speed >= DRIVE_SPEEDS.least && speed <= DRIVE_SPEEDS.most)) return null;
  return restM / speed;
}
