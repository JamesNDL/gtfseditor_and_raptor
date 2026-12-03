// Moving trips to another stop pattern their line already runs (BRD move-trips-to-stop-pattern,
// decision D59): an all-stops trip becomes an express, a full trip a short working.
//
// Each moved trip is rebuilt over the new stop pattern's stops, on its path. It keeps its times at
// the first stop it shares with the new stop pattern and on the stretches both run; everywhere
// else it takes the run times and stop times of the trip of the new stop pattern nearest in time.
// The trips are written by the same code as Change route (`applyReshape`), joined to the stop
// pattern that is already there, so no stop pattern or path is made.
import { moveTimes } from '@gtfs-editor/core';
import { fail } from '../../http.ts';
import type { EditResult, Scenario, Tx } from '../engine.ts';
import { reshapeDeps } from './reshape.ts';
import { applyReshape } from './reshape/apply.ts';
import { describeChange } from './reshape/describe.ts';
import { replanAfterReshape } from './reshape/replan-after.ts';
import type { ReshapePlan } from './reshape/types.ts';
import {
  groupTrips,
  loadMoveTrips,
  loadRealCalls,
  loadTarget,
  planNext,
  stopChanges,
  type LeftTrip,
  type MoveGroup,
  type MoveTarget,
} from './move-trips/plan.ts';
import { loadStops } from './reshape/stops.ts';

export interface MoveTripsBody {
  /** The stop pattern the trips move to. */
  patternId: number;
  tripIds: number[];
  /** Also move the trip each of these vehicles runs next, to the same stops the other way. */
  withNext?: boolean;
  /** Work the line's vehicles out again with the move, so none is asked to leave before it arrives. */
  replan?: boolean;
}

/** What a move did, beyond the words of its summary: for the screen shown before it is applied. */
export interface MoveDetail {
  routeId: number;
  pattern: { id: number; label: string };
  /** Old trip id to new, for the picked trips that moved. */
  moved: Record<number, number>;
  /** Picked trips that already ran these stops, and so did not change. */
  already: number;
  /** The stops each kind of moved trip gains and loses. */
  /** `replatformed`: stations they still call at, at another platform. */
  groups: { trips: number; added: string[]; removed: string[]; replatformed: string[] }[];
  /** The trips run next, when asked for: those moved, where to, and those left as they were. */
  next: {
    pattern: { id: number; label: string } | null;
    moved: Record<number, number>;
    left: LeftTrip[];
  } | null;
  replanned: boolean;
}

const count = (n: number, word = 'trip') => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Rebuilds one group of trips over the stops of the stop pattern they move to. */
async function moveGroup(
  tx: Tx,
  sc: Scenario,
  seq: number,
  target: MoveTarget,
  group: MoveGroup,
  part: number,
  keepVehicle: boolean,
) {
  const calls = await loadRealCalls(tx, group.tripIds);
  const oldStops = await loadStops(tx, sc, target.baselineId, group.stopIds);
  // Only what `applyReshape` reads matters here: the stops, which trips, and the stop pattern
  // joined. The path and the run times of new stretches belong to that stop pattern already.
  const plan: ReshapePlan = {
    patternId: target.id,
    routeId: target.routeId,
    routeName: target.routeName,
    modeId: target.modeId,
    ruleSet: target.ruleSet,
    direction: target.direction,
    headsign: target.headsign,
    baselineId: target.baselineId,
    // A stop the trips keep, at another platform of the same station, counts as the same stop:
    // the trip does not end somewhere new because its last platform has changed.
    oldStops: group.stopIds.map((id, a) => {
      const at = group.keptAt.indexOf(a);
      return (
        (at >= 0 ? target.stops[at] : oldStops.get(id)) ?? {
          id,
          name: '',
          lon: 0,
          lat: 0,
          locationType: 0,
          parentId: null,
        }
      );
    }),
    stops: target.stops,
    keptAt: group.keptAt,
    coords: [],
    lineDist: [],
    stopDist: target.stopDist,
    sections: [],
    added: 0,
    removed: 0,
    learned: 0,
    estimated: 0,
    timed: [],
    pathMethod: null,
    dwellSecs: 0,
    skipPenaltySecs: 0,
    rerouted: 0,
    blocked: false,
    tripIds: group.tripIds,
    ofTrips: group.tripIds.length,
    keepStart: false,
  };
  return applyReshape(tx, sc, seq, plan, part, reshapeDeps, {
    keepVehicle,
    join: { id: target.id, shapeId: target.shapeId, stopDist: target.stopDist },
    calls,
    timesOf: (old) => {
      const times = moveTimes(old, group.keptAt, target.donors);
      if (!times) throw fail(400, 'A trip shares no stop with that stop pattern');
      return times;
    },
  });
}

/** Moves the trips, and says what it did in more detail than an edit's summary holds. */
export async function moveTrips(
  tx: Tx,
  sc: Scenario,
  seq: number,
  body: MoveTripsBody,
): Promise<{ result: EditResult; detail: MoveDetail }> {
  const target = await loadTarget(tx, sc, Number(body.patternId));
  const picked = await loadMoveTrips(
    tx,
    sc,
    target.baselineId,
    Array.isArray(body.tripIds) ? body.tripIds : [],
  );
  if (picked.some((t) => t.routeId !== target.routeId))
    throw fail(400, 'A trip can only move to a stop pattern of its own line');
  if (picked.some((t) => t.direction !== target.direction))
    throw fail(400, 'A trip can only move to a stop pattern of its own direction');
  const sorted = groupTrips(picked, target);
  if (sorted.apart.length)
    throw fail(
      400,
      `${count(sorted.apart.length)} share${sorted.apart.length === 1 ? 's' : ''} no stop with that stop pattern, so there is no time to keep. Use Change route for ${sorted.apart.length === 1 ? 'it' : 'them'}.`,
    );
  if (!sorted.groups.length)
    throw fail(
      400,
      picked.length === 1
        ? 'That trip already runs this stop pattern'
        : 'Those trips already run this stop pattern',
    );

  const movedIds = sorted.groups.flatMap((g) => g.tripIds);
  // Worked out before anything moves: afterwards the trips have new ids.
  const next = body.withNext === true ? await planNext(tx, sc, target, movedIds) : null;
  const names = new Map(
    [
      ...(await loadStops(tx, sc, target.baselineId, [
        ...new Set(sorted.groups.flatMap((g) => g.stopIds)),
      ])),
    ].map(([id, s]) => [id, s.name]),
  );

  // Trips whose vehicles are to be worked out again are made without one.
  const keepVehicle = body.replan !== true;
  const idMap: Record<number, number> = {};
  const moved: Record<number, number> = {};
  const changes: number[] = [];
  let part = 0;
  for (const group of sorted.groups) {
    const done = await moveGroup(tx, sc, seq, target, group, part++, keepVehicle);
    Object.assign(moved, done.idMap);
    for (let i = 0; i < done.trips; i++) changes.push(done.changeSecs);
  }
  Object.assign(idMap, moved);
  const nextMoved: Record<number, number> = {};
  if (next?.target) {
    for (const group of next.groups) {
      const done = await moveGroup(tx, sc, seq, next.target, group, part++, keepVehicle);
      Object.assign(nextMoved, done.idMap);
    }
    Object.assign(idMap, nextMoved);
  }
  let fleetNote = '';
  if (body.replan === true) {
    const again = await replanAfterReshape(
      tx,
      sc,
      seq,
      target.routeId,
      Object.values(idMap),
      reshapeDeps,
    );
    Object.assign(idMap, again.idMap);
    fleetNote = again.note;
  }

  changes.sort((a, b) => a - b);
  const typical = changes[Math.floor(changes.length / 2)] ?? 0;
  const nextCount = Object.keys(nextMoved).length;
  const nextNote = !next
    ? ''
    : nextCount
      ? `; ${count(nextCount)} run next by the same vehicles moved to ${next.target!.label}${next.left.length ? `, ${next.left.length} left as ${next.left.length === 1 ? 'it was' : 'they were'}` : ''}`
      : next.left.length
        ? `; the ${count(next.left.length)} run next by the same vehicles ${next.left.length === 1 ? 'was' : 'were'} left as ${next.left.length === 1 ? 'it was' : 'they were'}: ${next.left[0].reason}`
        : '';
  return {
    result: {
      summary: `Moved ${count(movedIds.length)} of ${target.routeName} to ${target.label}, ${describeChange(typical)}${nextNote}${fleetNote}`,
      idMap,
      routeId: target.routeId,
    },
    detail: {
      routeId: target.routeId,
      pattern: { id: target.id, label: target.label },
      moved,
      already: sorted.already.length,
      groups: sorted.groups.map((g) => ({
        trips: g.tripIds.length,
        ...stopChanges(g, target, names),
      })),
      next: next && {
        pattern: next.target && { id: next.target.id, label: next.target.label },
        moved: nextMoved,
        left: next.left,
      },
      replanned: body.replan === true,
    },
  };
}

/** Moves trips to another stop pattern of their line and direction, as one edit. */
export const editMoveTrips = async (tx: Tx, sc: Scenario, seq: number, body: MoveTripsBody) =>
  (await moveTrips(tx, sc, seq, body)).result;
