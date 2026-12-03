// After an edit changes some trips: can each vehicle still run its trips one after another? A
// changed trip that ends later, or somewhere else, may no longer fit the trip its vehicle runs
// next. Only such trips are moved to another vehicle; the rest stay where they were.
import { distanceM } from '../vehicle-days.ts';

/** A trip on a vehicle: when and where it starts and ends, and how it was before the edit. */
export interface FitTrip {
  id: number;
  /** Start and end, in seconds since the start of the day. */
  s: number;
  e: number;
  /** The first stop's place (lon, lat) and the last stop's. */
  fx: number;
  fy: number;
  lx: number;
  ly: number;
  /** The trip as it was before the edit, when the edit changed it; null when it did not. */
  was: FitTrip | null;
}

export interface FitRules {
  /** The least time a vehicle needs between one trip and the next. */
  minLayoverSecs: number;
  /** How far apart one trip's last stop and the next trip's first stop may be, in metres. */
  radiusM: number;
}

/**
 * Whether a vehicle can still run `after` straight after `before`. The link is held to the rules,
 * or to how it was before the edit where that was tighter or further apart: a link the published
 * timetable has is not broken by an edit that makes it no worse.
 */
export function linkStillFits(before: FitTrip, after: FitTrip, rules: FitRules): boolean {
  const wasBefore = before.was ?? before;
  const wasAfter = after.was ?? after;
  const need = Math.min(rules.minLayoverSecs, wasAfter.s - wasBefore.e);
  if (after.s - before.e < need) return false;
  const apart = distanceM(before.lx, before.ly, after.fx, after.fy);
  const wasApart = distanceM(wasBefore.lx, wasBefore.ly, wasAfter.fx, wasAfter.fy);
  return apart <= Math.max(rules.radiusM, wasApart) + 1;
}

/**
 * The trips of one vehicle that it can no longer run, given the trips it has after an edit. Only
 * links with a changed trip are looked at. Where a link no longer fits, the changed trip is the
 * one moved, and the later one when both changed; the trips left are then checked against each
 * other. Gives the ids in the order the trips leave.
 */
export function tripsToMove(day: FitTrip[], rules: FitRules): number[] {
  const sorted = [...day].sort((a, b) => a.s - b.s || a.id - b.id);
  const kept: FitTrip[] = [];
  const moved: FitTrip[] = [];
  for (const trip of sorted) {
    let stays = true;
    while (kept.length) {
      const prev = kept[kept.length - 1];
      if ((!prev.was && !trip.was) || linkStillFits(prev, trip, rules)) break;
      if (trip.was) {
        stays = false;
        break;
      }
      // Only the earlier trip changed: it is the one moved, and this trip meets the one before it.
      moved.push(kept.pop()!);
    }
    if (stays) kept.push(trip);
    else moved.push(trip);
  }
  return moved.sort((a, b) => a.s - b.s || a.id - b.id).map((t) => t.id);
}
