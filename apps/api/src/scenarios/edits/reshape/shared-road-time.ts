// The run time of a new stretch that still follows part of the road an old stretch used. When a
// stop is replaced by another (B1 sent on from Wynyard to Central, or started from Central), the
// stretch from the stop the line keeps is new as a whole, but most of it is road the timetable
// already times. That part keeps the published speed; the rest is timed by its drive (D55).
import { minRunSecs, restDriveSecs, sharedLengthM, type Coord } from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { driveBetween } from '../../../routing/drive-time.ts';
import { ROAD_MODES } from '../../../routing/roads.ts';
import { sectionTime, type SectionTime } from '../../../routing/timings.ts';
import type { StopRow } from './types.ts';

/**
 * How close the new path must keep to the old one to count as the same road or track, in metres:
 * the other carriageway counts, the next street over does not.
 */
const SAME_WAY_M = { road: 40, other: 60 };
/** Less shared road than this is not worth keeping a published time for, in metres. */
const LEAST_SHARED_M = 200;

const round10 = (secs: number) => Math.round(secs / 10) * 10;

export interface NewStretch {
  /** The line's new stops and its old ones, and where each new stop was in the old list (-1: new). */
  stops: StopRow[];
  oldStops: StopRow[];
  keptAt: number[];
  /** The stretch runs from `stops[i]` to `stops[i + 1]`, along `piece`. */
  i: number;
  piece: Coord[];
  lengthM: number;
  /** The published path between two old stops next to each other, and its length; null if unknown. */
  oldPath: (fromOld: number, toOld: number) => { coords: Coord[]; lengthM: number } | null;
}

/**
 * Run time for one new stretch, by part of the day. Published trips between its two stops are the
 * best evidence, as for any stretch. Failing that, if one end is a stop the line keeps, the old
 * stretch on that side of the stop is looked at: over the road the new path shares with it, the
 * published time is kept in proportion. The rest of a road line's new path takes as long as it
 * takes to drive, by the road router; without one, or off the road, it is estimated as before.
 */
export async function newStretchTime(
  tx: Sql,
  baselineId: number,
  modeId: string,
  stretch: NewStretch,
  model: { speed: number; dwellAtTo: number },
): Promise<SectionTime> {
  const { stops, oldStops, keptAt, i, piece, lengthM, oldPath } = stretch;
  const time = (a: StopRow, b: StopRow, metres: number) =>
    sectionTime(tx, baselineId, modeId, a, b, metres, model);
  const whole = await time(stops[i], stops[i + 1], lengthM);
  if (whole.source === 'published' || lengthM <= 0) return whole;

  // The old stretch that left the kept stop this one leaves, or reached the kept stop this one reaches.
  const oldFrom =
    keptAt[i] >= 0 && keptAt[i + 1] < 0
      ? keptAt[i]
      : keptAt[i + 1] >= 0 && keptAt[i] < 0
        ? keptAt[i + 1] - 1
        : -1;
  if (oldFrom < 0 || oldFrom + 1 >= oldStops.length) return whole;
  const old = oldPath(oldFrom, oldFrom + 1);
  if (!old || old.lengthM <= 0) return whole;
  const withinM = ROAD_MODES.has(modeId) ? SAME_WAY_M.road : SAME_WAY_M.other;
  const sharedM = Math.min(sharedLengthM(piece, old.coords, withinM).sharedM, old.lengthM, lengthM);
  if (sharedM < LEAST_SHARED_M) return whole;
  const published = await time(oldStops[oldFrom], oldStops[oldFrom + 1], old.lengthM);
  if (published.source !== 'published') return whole;

  const shared = sharedM / old.lengthM;
  const restM = lengthM - sharedM;
  // The road beyond the shared part: stopping buses nearby say little about a run with no stops.
  let driven: number | null = null;
  if (ROAD_MODES.has(modeId)) {
    const fresh = await driveBetween(stops[i], stops[i + 1]);
    const along = await driveBetween(oldStops[oldFrom], oldStops[oldFrom + 1]);
    if (fresh) driven = restDriveSecs({ fresh, old: along }, sharedM, restM);
  }
  const least = minRunSecs(modeId, lengthM);
  return {
    byBand: whole.byBand.map((secs, k) =>
      Math.max(least, round10(published.byBand[k] * shared + (driven ?? (secs * restM) / lengthM))),
    ),
    source: 'partly published',
  };
}
