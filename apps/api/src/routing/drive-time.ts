// How far and how long the drive between two places is, from the road router. Used to time road a
// line has not run along before (D55).
import type { Drive } from '@gtfs-editor/core';
import { ask } from './roads.ts';
import type { Place } from './timings.ts';

/** The drive from one place to another, or null without a road router or a way between them. */
export async function driveBetween(from: Place, to: Place): Promise<Drive | null> {
  const ends = [from, to].map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const answer = (await ask(`route/v1/driving/${ends}?overview=false`)) as {
    code?: string;
    routes?: { distance?: number; duration?: number }[];
  } | null;
  const route = answer?.code === 'Ok' ? answer.routes?.[0] : undefined;
  const metres = Number(route?.distance);
  const secs = Number(route?.duration);
  return metres > 0 && secs > 0 ? { metres, secs } : null;
}
