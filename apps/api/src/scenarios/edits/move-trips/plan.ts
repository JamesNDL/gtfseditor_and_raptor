// Moving trips to another stop pattern their line already runs: reading what is there and working
// out which trips move where. Nothing here changes anything.
import {
  keptIndexes,
  mirrors,
  patternLabel,
  type DonorCall,
  type MirrorStop,
} from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../../http.ts';
import { visible, type Scenario } from '../../engine.ts';
import type { OldRow } from '../reshape/apply.ts';
import { tripsRunNext } from '../reshape/some-trips.ts';
import { loadStops } from '../reshape/stops.ts';
import type { StopRow } from '../reshape/types.ts';

/** The stop pattern trips are moved to, with the trips that already run it. */
export interface MoveTarget {
  id: number;
  routeId: number;
  routeName: string;
  modeId: string;
  ruleSet: string;
  direction: number | null;
  headsign: string | null;
  baselineId: number;
  shapeId: number | null;
  stopIds: number[];
  /** The station of each stop, or the stop itself when it has none: see `groupTrips`. */
  stationIds: number[];
  stops: StopRow[];
  /** How far along its path each stop is. */
  stopDist: number[];
  /** The calls of each trip that runs every stop of it: the times moved trips borrow. */
  donors: DonorCall[][];
  /** How many trips run it now. */
  trips: number;
  label: string;
}

/** A trip that may be moved, with the stops it really calls at (stops it runs through are left out). */
export interface MoveTrip {
  id: number;
  routeId: number;
  patternId: number | null;
  direction: number | null;
  headsign: string | null;
  startSecs: number;
  endSecs: number;
  stopIds: number[];
  /** The station of each of those stops, or the stop itself when it has none. */
  stationIds: number[];
}

/** Trips that call at the same stops, and so move in the same way. */
export interface MoveGroup {
  stopIds: number[];
  tripIds: number[];
  /**
   * For each stop of the new stop pattern, the place in `stopIds` of the stop the trips already
   * call at there (the same stop, or another platform of the same station), or -1.
   */
  keptAt: number[];
}

const sameStops = (a: number[], b: number[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The trips with these ids, as the scenario has them now, in the order they leave. */
export async function loadMoveTrips(
  tx: Sql,
  sc: Scenario | null,
  baselineId: number | null,
  ids: number[],
): Promise<MoveTrip[]> {
  const wanted = [...new Set(ids.map(Number))];
  if (wanted.some((id) => !Number.isInteger(id))) throw fail(400, 'Bad trip id');
  if (!wanted.length) throw fail(400, 'Pick at least one trip');
  const rows = await tx`
    select t.id, t.route_id as "routeId", t.pattern_id as "patternId", t.direction_id as direction,
           t.headsign, t.start_secs as "startSecs", t.end_secs as "endSecs", t.baseline_id as "baselineId",
           array(select st.stop_id from stop_times st where st.trip_id = t.id
                   and not (st.pickup_type = 1 and st.drop_off_type = 1) order by st.seq) as "stopIds",
           array(select coalesce(s.parent_id, s.id) from stop_times st join stops s on s.id = st.stop_id
                 where st.trip_id = t.id
                   and not (st.pickup_type = 1 and st.drop_off_type = 1) order by st.seq) as "stationIds"
    from trips t where t.id = any(${wanted}) and ${visible(tx, 't', sc)}
    order by t.start_secs, t.id`;
  if (
    rows.length !== wanted.length ||
    rows.some((r) => (baselineId ?? sc?.baselineId ?? r.baselineId) !== r.baselineId)
  ) {
    throw fail(
      409,
      wanted.length === 1
        ? 'That trip has since been changed or removed, so nothing was done. The timetable has been reloaded: try again.'
        : 'One of those trips has since been changed or removed, so nothing was done. The timetable has been reloaded: try again.',
    );
  }
  return rows as unknown as MoveTrip[];
}

/**
 * The stop pattern trips are to be moved to. Refused when no trip runs it any more, or its trips
 * do not say how far along the path each stop is: there would be no times or places to give a
 * moved trip.
 */
export async function loadTarget(
  tx: Sql,
  sc: Scenario | null,
  patternId: number,
): Promise<MoveTarget> {
  if (!Number.isInteger(patternId)) throw fail(400, 'Bad stop pattern id');
  const [p] = await tx`
    select p.id, p.route_id as "routeId", p.direction_id as direction, p.shape_id as "shapeId", p.headsign,
           p.stop_ids as "stopIds", p.baseline_id as "baselineId",
           coalesce(r.short_name, r.long_name, 'Line') as "routeName", r.mode_id as "modeId", m.rule_set as "ruleSet"
    from patterns p join routes r on r.id = p.route_id join modes m on m.id = r.mode_id
    where p.id = ${patternId}`;
  if (!p) throw fail(404, 'Stop pattern not found');
  if (sc && sc.baselineId !== p.baselineId) throw fail(400, 'That line belongs to a different day');
  const stopIds = p.stopIds as number[];
  const running = await tx`
    select t.id,
           array(select st.stop_id from stop_times st where st.trip_id = t.id order by st.seq) as stops,
           array(select st.arr from stop_times st where st.trip_id = t.id order by st.seq) as arr,
           array(select st.dep from stop_times st where st.trip_id = t.id order by st.seq) as dep,
           array(select st.dist from stop_times st where st.trip_id = t.id order by st.seq) as dist,
           exists (select 1 from stop_times st where st.trip_id = t.id
                     and st.pickup_type = 1 and st.drop_off_type = 1) as passes
    from trips t where t.pattern_id = ${patternId} and ${visible(tx, 't', sc)}
    order by t.start_secs, t.id`;
  if (!running.length) throw fail(400, 'No trips run that stop pattern any more');
  // A trip that runs through one of the stops, or has had a stop added, is no guide to the times.
  const whole = running.filter((t) => !t.passes && sameStops(t.stops as number[], stopIds));
  if (!whole.length)
    throw fail(
      400,
      'No trip calls at every stop of that stop pattern, so there are no times to give a moved trip. Use Change route for this one.',
    );
  const placed = whole.find((t) => (t.dist as (number | null)[]).every((d) => d !== null));
  if (!placed)
    throw fail(
      400,
      'The trips of that stop pattern do not say how far along the path each stop is, so trips cannot be moved to it. Use Change route for this one.',
    );
  const known = await loadStops(tx, sc, p.baselineId, stopIds);
  const stops = stopIds.map((id) => known.get(id));
  if (stops.some((s) => !s)) throw fail(400, 'A stop of that stop pattern has been deleted');
  const named = stops as StopRow[];
  return {
    ...(p as unknown as Omit<
      MoveTarget,
      'stopIds' | 'stationIds' | 'stops' | 'stopDist' | 'donors' | 'trips' | 'label'
    >),
    stopIds,
    stationIds: named.map((s) => s.parentId ?? s.id),
    stops: named,
    stopDist: placed.dist as number[],
    donors: whole.map((t) =>
      (t.arr as number[]).map((arr, i) => ({ arr, dep: (t.dep as number[])[i] })),
    ),
    trips: running.length,
    label: patternLabel(named[0].name, named[named.length - 1].name, named.length),
  };
}

/**
 * Sorts trips into those that already run the new stop pattern's stops, and groups of the rest by
 * the stops they call at. A trip that shares no stop with the new stop pattern has no time to
 * keep, so it cannot be moved: those come back as `apart`.
 *
 * Stops are matched by station, not by platform. Two stop patterns of a train line often use
 * different platforms at the same station; a trip moved between them keeps its times there and
 * only changes platform, where matching by platform would call it one stop lost and one gained.
 */
export function groupTrips(
  trips: Pick<MoveTrip, 'id' | 'stopIds' | 'stationIds'>[],
  target: Pick<MoveTarget, 'stopIds' | 'stationIds'>,
) {
  const groups = new Map<string, MoveGroup>();
  const already: number[] = [];
  const apart: number[] = [];
  for (const t of trips) {
    if (sameStops(t.stopIds, target.stopIds)) {
      already.push(t.id);
      continue;
    }
    const key = t.stopIds.join(',');
    let group = groups.get(key);
    if (!group) {
      const keptAt = keptIndexes(t.stationIds, target.stationIds);
      if (!keptAt.some((a) => a >= 0)) {
        apart.push(t.id);
        continue;
      }
      groups.set(key, (group = { stopIds: t.stopIds, tripIds: [], keptAt }));
    }
    group.tripIds.push(t.id);
  }
  return { groups: [...groups.values()], already, apart };
}

/** The calls a group's trips are rebuilt from: only the stops they really call at. */
export async function loadRealCalls(tx: Sql, tripIds: number[]): Promise<Map<number, OldRow[]>> {
  const rows = await tx`
    select st.trip_id, st.seq, st.arr, st.dep, st.pickup_type as pickup, st.drop_off_type as "dropOff"
    from stop_times st
    where st.trip_id = any(${tripIds}) and not (st.pickup_type = 1 and st.drop_off_type = 1)
    order by st.trip_id, st.seq`;
  const byTrip = new Map<number, OldRow[]>();
  for (const r of rows) {
    let list = byTrip.get(r.trip_id);
    if (!list) byTrip.set(r.trip_id, (list = []));
    list.push({ seq: r.seq, arr: r.arr, dep: r.dep, pickup: r.pickup, dropOff: r.dropOff });
  }
  return byTrip;
}

/** A trip run next that stays as it is, and why. */
export interface LeftTrip {
  id: number;
  startSecs: number;
  reason: string;
}

export interface NextMove {
  /** The stop pattern of the other direction the trips run next move to, when the line has one. */
  target: MoveTarget | null;
  groups: MoveGroup[];
  trips: MoveTrip[];
  left: LeftTrip[];
}

/**
 * The trips the moved trips' vehicles run next, and where they go: the stop pattern of the other
 * direction that is the new one turned round. Trips with no such stop pattern to go to, on another
 * line, or going the same way, are left as they are, each with the reason.
 */
export async function planNext(
  tx: Sql,
  sc: Scenario | null,
  target: MoveTarget,
  movedIds: number[],
): Promise<NextMove> {
  const next = await tripsRunNext(tx, sc, movedIds);
  const ids = [...next.values()].flat().filter((id) => !movedIds.includes(id));
  if (!ids.length) return { target: null, groups: [], trips: [], left: [] };
  const all = await loadMoveTrips(tx, sc, target.baselineId, ids);
  const left: LeftTrip[] = [];
  const leave = (t: MoveTrip, reason: string) =>
    left.push({ id: t.id, startSecs: t.startSecs, reason });
  const back: MoveTrip[] = [];
  for (const t of all) {
    if (t.routeId !== target.routeId) leave(t, 'it is a trip of another line');
    else if (t.direction === target.direction) leave(t, 'it runs the same direction');
    else back.push(t);
  }
  if (!back.length) return { target: null, groups: [], trips: [], left };

  // The stop patterns the trips run next could move to: the other direction's, with trips.
  const candidates = await tx`
    select q.id, q.stop_ids as "stopIds",
           (select count(*)::int from trips t where t.pattern_id = q.id and ${visible(tx, 't', sc)}) as trips
    from patterns q
    where q.route_id = ${target.routeId} and q.direction_id is distinct from ${target.direction}`;
  const live = candidates.filter((q) => q.trips > 0);
  const rows = await loadStops(tx, sc, target.baselineId, [
    ...new Set(live.flatMap((q) => q.stopIds as number[])),
  ]);
  const asMirror = (s: StopRow): MirrorStop => s;
  const turned = live
    .filter((q) => {
      const stops = (q.stopIds as number[]).map((id) => rows.get(id));
      return stops.every(Boolean) && mirrors(target.stops.map(asMirror), stops as StopRow[]);
    })
    .sort((a, b) => b.trips - a.trips || a.id - b.id);
  let other: MoveTarget | null = null;
  for (const q of turned) {
    try {
      other = await loadTarget(tx, sc, q.id);
      break;
    } catch (err) {
      // A stop pattern with no trip to take times from cannot be moved to; try the next.
      if ((err as { statusCode?: number }).statusCode !== 400) throw err;
    }
  }
  if (!other) {
    for (const t of back)
      leave(t, 'the other direction has no stop pattern that calls at the same stops');
    return { target: null, groups: [], trips: [], left };
  }
  const sorted = groupTrips(back, other);
  const byId = new Map(back.map((t) => [t.id, t]));
  for (const id of sorted.apart)
    leave(byId.get(id)!, 'it shares no stop with the stop pattern it would move to');
  const moving = new Set(sorted.groups.flatMap((g) => g.tripIds));
  return {
    target: other,
    groups: sorted.groups,
    trips: back.filter((t) => moving.has(t.id)),
    left,
  };
}

/**
 * The names of the stops a group of trips gains and loses by the move, and of the stations where
 * they keep calling but at another platform.
 */
export function stopChanges(
  group: MoveGroup,
  target: Pick<MoveTarget, 'stops'>,
  names: Map<number, string>,
): { added: string[]; removed: string[]; replatformed: string[] } {
  const tidy = (name: string) => name.replace(/, Platform .*$/, '').replace(/ Station$/, '');
  const kept = new Set(group.keptAt.filter((a) => a >= 0));
  return {
    added: target.stops.filter((_, i) => group.keptAt[i] < 0).map((s) => tidy(s.name)),
    removed: group.stopIds
      .filter((_, a) => !kept.has(a))
      .map((id) => tidy(names.get(id) ?? 'a stop')),
    replatformed: target.stops
      .filter((s, i) => group.keptAt[i] >= 0 && group.stopIds[group.keptAt[i]] !== s.id)
      .map((s) => tidy(s.name)),
  };
}
