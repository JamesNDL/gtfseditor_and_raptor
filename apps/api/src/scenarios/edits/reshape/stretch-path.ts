// The path of one new stretch of a reshaped line. Usually the router's choice between the stops
// (`linePath`); the person changing the route can overrule it by pulling the path through points
// of their own, or by asking for the roads the line's other direction uses.
import { viaByStretch, type Coord, type ViaPoint } from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { linePath, ROAD_MODES, type Avoid, type RoadPath } from '../../../routing/roads.ts';
import { visible, type Scenario } from '../../engine.ts';
import type { StopRow } from './types.ts';

/** How near the other direction's path must come to a stop for the stretch to follow it, in metres. */
const NEAR_OTHER_WAY_M = 250;
/** No more of the other direction's stop patterns than this are looked at. */
const MOST_OTHER_WAYS = 8;

export interface StretchPaths {
  /** Points the path is pulled through, by the place of the stop they follow. */
  via: Map<number, Coord[]>;
  /**
   * The paths of the line's other direction, turned round, when this direction is to follow it:
   * one for each of its stop patterns, the most used first.
   */
  otherWay: Coord[][];
}

/**
 * Works out, once for a reshape, what its new stretches are to be steered by. Road lines only.
 * `line` is the stop pattern's row, with its line and mode.
 */
export async function stretchPaths(
  tx: Sql,
  sc: Scenario | null,
  line: { [column: string]: unknown },
  stopCount: number,
  options: { via?: ViaPoint[]; likeOtherWay?: boolean },
): Promise<StretchPaths> {
  if (!ROAD_MODES.has(String(line.mode_id))) return { via: new Map(), otherWay: [] };
  const via = viaByStretch(options.via ?? [], stopCount);
  if (!options.likeOtherWay) return { via, otherWay: [] };
  // The other direction's stop patterns as the scenario has them now. Of two used as much as each
  // other the newer comes first: it is the one a change has just been made to.
  const others = await tx`
    select array(select ST_X((dp).geom) from ST_DumpPoints(s.geom) dp order by (dp).path[1]) as lon,
           array(select ST_Y((dp).geom) from ST_DumpPoints(s.geom) dp order by (dp).path[1]) as lat
    from patterns p join shapes s on s.id = p.shape_id
    cross join lateral (
      select count(*)::int as n from trips t where t.pattern_id = p.id and ${visible(tx, 't', sc)}) used
    where p.route_id = ${Number(line.route_id)} and p.direction_id <> ${Number(line.direction_id)} and used.n > 0
    order by used.n desc, p.id desc limit ${MOST_OTHER_WAYS}`;
  const otherWay = others
    .map((o) => (o.lon as number[]).map((x, k): Coord => [x, (o.lat as number[])[k]]).toReversed())
    .filter((coords) => coords.length >= 2);
  return { via, otherWay };
}

/** The place on a path nearest a point: which corner, and how far off in metres. */
function nearestCorner(coords: Coord[], lon: number, lat: number, from = 0) {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  let best = { at: -1, offM: Infinity };
  for (let k = from; k < coords.length; k++) {
    const offM = Math.hypot((coords[k][0] - lon) * kx, (coords[k][1] - lat) * 110_540);
    if (offM < best.offM) best = { at: k, offM };
  }
  return best;
}

/** The other direction's path between the first and last stop of a run, if it runs past both. */
function alongOtherWay(otherWay: Coord[], run: StopRow[]): Coord[] | null {
  const first = run[0];
  const last = run[run.length - 1];
  const a = nearestCorner(otherWay, first.lon, first.lat);
  const b = nearestCorner(otherWay, last.lon, last.lat, Math.max(0, a.at));
  if (a.offM > NEAR_OTHER_WAY_M || b.offM > NEAR_OTHER_WAY_M || b.at <= a.at) return null;
  return [[first.lon, first.lat], ...otherWay.slice(a.at, b.at + 1), [last.lon, last.lat]];
}

/**
 * The path for the new stretch through `run`, whose last stop is at place `end` in the line's new
 * stop list. Points the path was pulled through come first: the router is sent through them in
 * order. Failing that the other direction's path is used where it passes both ends of the run, and
 * failing that the router chooses.
 */
export async function stretchPath(
  tx: Sql,
  baselineId: number,
  modeId: string,
  run: StopRow[],
  end: number,
  steer: StretchPaths,
  options: { follow: boolean; avoid?: Avoid },
): Promise<RoadPath> {
  const start = end - (run.length - 1);
  const through = run.flatMap((s, k) => [
    { id: s.id, lon: s.lon, lat: s.lat, stationId: s.parentId },
    // A point pulled to is not a stop: it has no id for the router's fallbacks to look up.
    ...(k < run.length - 1 ? (steer.via.get(start + k) ?? []) : []).map(([lon, lat]) => ({
      id: 0,
      lon,
      lat,
    })),
  ]);
  const steered = through.length > run.length;
  if (!steered && !options.avoid) {
    // The first of the other direction's paths that runs past both ends of this stretch.
    for (const way of steer.otherWay) {
      const coords = alongOtherWay(way, run);
      if (coords) return { coords, method: 'bus_paths' };
    }
  }
  return linePath(tx, baselineId, modeId, through, options);
}

/** Whether the path between the stop at place `i - 1` and the next has been pulled through a point. */
export const isSteered = (steer: StretchPaths, i: number) => steer.via.has(i - 1);
