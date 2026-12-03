// Reshaping an existing line: a stopping pattern is given a new list of stops, and every trip that
// uses it is rebuilt over the new list. Extending, cutting short, re-routing and adding or removing
// a stop are all the same operation.
//
// What stays and what is worked out:
// - Stretches between stops that did not change keep the published path and each trip's own times.
// - New stretches get a path (along roads for road vehicles where it can be found) and a run time
//   learned from published trips between the two stops, or estimated from the mode's typical speed.
// - Each trip still leaves the first stop it shares with the old line at the same time.
import { ROAD_MODES } from '../../routing/roads.ts';
import { cloneTrips, type Scenario, type Tx } from '../engine.ts';
import { NEW_LINE, SKIP_PENALTY } from './assumptions.ts';
import { applyReshape } from './reshape/apply.ts';
import { describeChange, describeNewStretches, describeStops } from './reshape/describe.ts';
import { planOtherWay } from './reshape/other-way.ts';
import { planReshape } from './reshape/plan.ts';
import { replanAfterReshape } from './reshape/replan-after.ts';
import { patternToJoin, sentTrips } from './reshape/some-trips.ts';
import type { ReshapeDeps } from './reshape/types.ts';

// What closures and new lines use from reshaping.
export { ROAD_MODES };
export { applyReshape } from './reshape/apply.ts';
export { describeChange } from './reshape/describe.ts';
export { planReshape } from './reshape/plan.ts';
export { acrossTheRoad } from './reshape/stops.ts';
export type { ReshapeDeps, ReshapePlan } from './reshape/types.ts';

export const reshapeDeps: ReshapeDeps = {
  cloneTrips,
  newLine: NEW_LINE,
  skipPenalty: SKIP_PENALTY,
};

/** The most points one path may be pulled through. */
const MOST_VIA = 40;

export interface ReshapeBody {
  patternId: number;
  stopIds: number[];
  followRoads?: boolean;
  direct?: boolean;
  bothWays?: boolean;
  /** Trips keep the time they leave the first stop, when the first stop changes. */
  keepStart?: boolean;
  /** Points the path is pulled through: `after` is the place in `stopIds` of the stop each follows. */
  via?: { after: number; lon: number; lat: number }[];
  /** New stretches follow the other direction's path, turned round. */
  likeOtherWay?: boolean;
  /** The line's vehicles are worked out again with the change, so none is asked to leave before it arrives. */
  replan?: boolean;
  /** Only these trips of the stop pattern change. With `bothWays`, so do the trips their vehicles run next. */
  tripIds?: number[];
}
/** The points sent with a reshape, as numbers: anything that is not a place on the map is left out. */
const viaOf = (sent: unknown) =>
  (Array.isArray(sent) ? sent : [])
    .slice(0, MOST_VIA)
    .map((v: { after?: unknown; lon?: unknown; lat?: unknown }) => ({
      after: Number(v?.after),
      lon: Number(v?.lon),
      lat: Number(v?.lat),
    }))
    .filter((v) => Number.isInteger(v.after) && Math.abs(v.lon) <= 180 && Math.abs(v.lat) <= 90);

export const reshapeOptions = (body: ReshapeBody) => ({
  followRoads: body.followRoads !== false,
  direct: body.direct === true,
  platformIndex: 0,
  keepStart: body.keepStart === true,
  via: viaOf(body.via),
  likeOtherWay: body.likeOtherWay === true,
  tripIds: sentTrips(body.tripIds),
});

/**
 * Gives one of a line's stop patterns a new list of stops and rebuilds every trip that uses it:
 * extending, cutting short, re-routing, adding or removing a stop. Unless told otherwise the
 * line's other direction is changed to match. Only the picked trips change, when some were picked.
 * Trips whose new stops another stop pattern of the line already runs join it, unless the path was
 * steered by hand.
 */
export async function editReshape(tx: Tx, sc: Scenario, seq: number, body: ReshapeBody) {
  const options = reshapeOptions(body);
  const plan = await planReshape(
    tx,
    sc,
    Number(body.patternId),
    body.stopIds ?? [],
    options,
    reshapeDeps,
  );
  const other =
    body.bothWays === false ? null : await planOtherWay(tx, sc, plan, options, reshapeDeps);
  // Trips whose vehicles are to be worked out again are made without one.
  const fleet = { keepVehicle: body.replan !== true };
  const joinFor = async (p: typeof plan) =>
    options.via.length ? null : await patternToJoin(tx, sc, p);
  const done = await applyReshape(tx, sc, seq, plan, 0, reshapeDeps, {
    ...fleet,
    join: await joinFor(plan),
  });
  const idMap = { ...done.idMap };
  let otherNote = '';
  if (other && 'plan' in other) {
    const back = await applyReshape(tx, sc, seq, other.plan, 1, reshapeDeps, {
      ...fleet,
      join: await joinFor(other.plan),
    });
    Object.assign(idMap, back.idMap);
    otherNote = `. The other direction changed to match: ${describeStops(other.plan)}, ${back.trips} trip${back.trips === 1 ? '' : 's'}, ${describeChange(back.changeSecs)}`;
  } else if (other && 'reason' in other) {
    otherNote = `. The other direction is unchanged: ${other.reason}`;
  }
  let fleetNote = '';
  if (body.replan === true) {
    const rebuilt = Object.values(idMap);
    const again = await replanAfterReshape(tx, sc, seq, plan.routeId, rebuilt, reshapeDeps);
    Object.assign(idMap, again.idMap);
    fleetNote = again.note;
  }
  const stretches = describeNewStretches(plan);
  const count =
    done.trips < plan.ofTrips
      ? `${done.trips} of ${plan.ofTrips} trips`
      : `${done.trips} trip${done.trips === 1 ? '' : 's'}`;
  const joined = done.joined ? ', joining the stop pattern that already runs these stops' : '';
  const towards = plan.stops[plan.stops.length - 1].name
    .replace(/,.*$/, '')
    .replace(/ Station$/, '');
  return {
    summary: `${plan.routeName} towards ${towards}: ${describeStops(plan)} on ${count}, ${describeChange(done.changeSecs)}${joined}${stretches ? `; ${stretches}` : ''}${otherNote}${fleetNote}`,
    idMap,
    routeId: plan.routeId,
  };
}
