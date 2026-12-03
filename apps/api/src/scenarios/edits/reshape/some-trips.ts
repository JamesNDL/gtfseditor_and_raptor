// Changing the route of only some of a stop pattern's trips: which trips those are, the trips their
// vehicles run next, and a stop pattern the changed trips can join because it already runs the
// same stops.
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../../http.ts';
import { visible, type Scenario } from '../../engine.ts';
import type { ReshapePlan } from './types.ts';

/** The trip ids sent with a change, or undefined when none were sent and every trip changes. */
export const sentTrips = (sent: unknown): number[] | undefined =>
  Array.isArray(sent) ? [...new Set(sent.map(Number))] : undefined;

/** The trips of a stop pattern a change is for: all of them, or the ones picked, in departure order. */
export function chosenTrips(all: number[], picked: number[] | undefined): number[] {
  if (!picked) return all;
  if (!picked.length) throw fail(400, 'Pick at least one trip');
  const wanted = new Set(picked);
  const chosen = all.filter((id) => wanted.has(id));
  if (chosen.length !== wanted.size)
    throw fail(400, 'One of the picked trips does not run this stop pattern any more');
  return chosen;
}

/**
 * The trip each of these trips' vehicles runs next, grouped by the stop pattern it runs. A trip
 * with no vehicle, or whose vehicle finishes with it, has none.
 */
export async function tripsRunNext(
  tx: Sql,
  sc: Scenario | null,
  tripIds: number[],
): Promise<Map<number, number[]>> {
  const rows = await tx`
    select n.id, n.pattern_id from trips t
    join lateral (
      select nx.id, nx.pattern_id from trips nx
      where nx.vehicle_day_id = t.vehicle_day_id and ${visible(tx, 'nx', sc)}
        and (nx.start_secs, nx.id) > (t.start_secs, t.id)
      order by nx.start_secs, nx.id limit 1) n on true
    where t.id = any(${tripIds}) and t.vehicle_day_id is not null
    order by n.id`;
  const byPattern = new Map<number, number[]>();
  for (const r of rows) {
    const list = byPattern.get(r.pattern_id) ?? [];
    if (!list.includes(r.id)) list.push(r.id);
    byPattern.set(r.pattern_id, list);
  }
  return byPattern;
}

export interface JoinedPattern {
  id: number;
  shapeId: number | null;
  /** How far along its path each stop is. */
  stopDist: number[];
}

/**
 * Another stop pattern of the line that already runs the planned stops the same way, with trips in
 * the scenario: the changed trips join it, so the line is not left with two stop patterns that look
 * the same. Null when there is none, or its trips do not say how far along the path each stop is.
 */
export async function patternToJoin(
  tx: Sql,
  sc: Scenario | null,
  plan: ReshapePlan,
  routeId: number = plan.routeId,
): Promise<JoinedPattern | null> {
  const stopIds = plan.stops.map((s) => s.id);
  const [found] = await tx`
    select p.id, p.shape_id,
           array(select st.dist from stop_times st where st.trip_id = one.id order by st.seq) as dists
    from patterns p
    join lateral (
      select t.id from trips t where t.pattern_id = p.id and ${visible(tx, 't', sc)}
      order by t.start_secs, t.id limit 1) one on true
    where p.route_id = ${routeId} and p.id <> ${plan.patternId}
      and p.direction_id is not distinct from ${plan.direction}
      and p.stop_ids = ${stopIds}::bigint[]
    order by p.id limit 1`;
  if (!found) return null;
  const dists = found.dists as (number | null)[];
  if (dists.length !== stopIds.length || dists.some((d) => d === null)) return null;
  return { id: found.id, shapeId: found.shape_id, stopDist: dists as number[] };
}
