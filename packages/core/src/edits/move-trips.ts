// Moving trips to another stop pattern their line already runs: the parts that need no database.
// A moved trip keeps its own times where the two stop patterns run the same stretch, and takes the
// times of a trip that already runs the new stop pattern everywhere else.
import { distanceM } from '../vehicle-days.ts';
import { retime, type NewCall, type OldCall, type ReshapeSection } from './reshape.ts';

/** One call of a trip that already runs the stop pattern trips are moved to. */
export interface DonorCall {
  arr: number;
  dep: number;
}

/**
 * One moved trip's times over its new stops.
 *
 * `keptAt` says, for each new stop, where it was in the trip's old stops (-1 if it is new to the
 * trip). The trip keeps its time at the first stop both lists share, and its own run time on every
 * stretch both lists run without a stop between. On the other stretches, and at stops it did not
 * call at before, it takes the run times and stop times of the donor: the trip of the new stop
 * pattern that leaves that first shared stop nearest in time.
 *
 * Null when the two lists share no stop, or there is no donor.
 */
export function moveTimes(
  old: OldCall[],
  keptAt: number[],
  donors: DonorCall[][],
): NewCall[] | null {
  const anchor = keptAt.findIndex((a) => a >= 0);
  if (anchor < 0) return null;
  const at = old[keptAt[anchor]].dep;
  let donor: DonorCall[] | null = null;
  for (const d of donors) {
    if (d.length !== keptAt.length) continue;
    if (!donor || Math.abs(d[anchor].dep - at) < Math.abs(donor[anchor].dep - at)) donor = d;
  }
  if (!donor) return null;
  const from = donor;
  const sections: ReshapeSection[] = [];
  for (let i = 0; i + 1 < keptAt.length; i++) {
    const a0 = keptAt[i];
    const a1 = keptAt[i + 1];
    sections.push(
      a0 >= 0 && a1 === a0 + 1
        ? { kind: 'same' }
        : { kind: 'new', secs: Math.max(0, from[i + 1].arr - from[i].dep) },
    );
  }
  return retime(old, keptAt, sections, {
    dwellSecs: 0,
    skipPenaltySecs: 0,
    anchor: 'kept',
    dwellAt: from.map((c) => Math.max(0, c.dep - c.arr)),
  });
}

/** A stop as far as matching the two directions of a line goes. */
export interface MirrorStop {
  id: number;
  /** The station a platform belongs to, or null. */
  parentId: number | null;
  lon: number;
  lat: number;
}

/** How far apart two stops across the road from each other may be, in metres. */
const ACROSS_ROAD_M = 150;

/**
 * Whether one stop pattern is another turned round: the same number of stops, each the same stop,
 * a platform of the same station, or a stop within 150 m, in the opposite order.
 */
export function mirrors(stops: MirrorStop[], other: MirrorStop[]): boolean {
  if (stops.length !== other.length || stops.length < 2) return false;
  const station = (s: MirrorStop) => s.parentId ?? s.id;
  return stops.every((a, i) => {
    const b = other[other.length - 1 - i];
    return (
      a.id === b.id ||
      station(a) === station(b) ||
      distanceM(a.lon, a.lat, b.lon, b.lat) <= ACROSS_ROAD_M
    );
  });
}

/** "Central → Hornsby (9 stops)": how a stop pattern is named in summaries. */
export const patternLabel = (first: string, last: string, stops: number): string => {
  const tidy = (name: string) => name.replace(/,.*$/, '').replace(/ Station$/, '');
  return `${tidy(first)} → ${tidy(last)} (${stops} stops)`;
};
