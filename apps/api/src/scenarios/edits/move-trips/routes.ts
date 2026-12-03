// What the editor reads before trips are moved to another stop pattern: the stop patterns some
// trips could move to, and what a move would do. Neither changes anything.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { patternLabel } from '@gtfs-editor/core';
import { asBadRequest, fail } from '../../../http.ts';
import { conflictsIn } from '../../clashes.ts';
import { scenarioOf, tryEdit, visible } from '../../engine.ts';
import { moveTrips, type MoveTripsBody } from '../move-trips.ts';
import { groupTrips, loadMoveTrips } from './plan.ts';

/** The most clashes a summary lists. */
const MOST_CLASHES = 20;

export function moveTripsRoutes(app: FastifyInstance, sql: Sql) {
  /**
   * The stop patterns these trips could move to: those of their line and direction that have trips
   * and share a stop with each of them. When the trips are of both directions none is offered, and
   * the trips come back sorted by direction so that one direction can be kept.
   */
  app.post('/api/move-trips/choices', async (req) => {
    const body = req.body as { tripIds?: unknown };
    const sc = await scenarioOf(req, sql);
    const trips = await loadMoveTrips(
      sql,
      sc,
      null,
      Array.isArray(body?.tripIds) ? (body.tripIds as number[]) : [],
    );
    if (new Set(trips.map((t) => t.routeId)).size > 1)
      throw fail(400, 'Pick trips of one line: trips move between the stop patterns of their line');
    const routeId = trips[0].routeId;
    const ways = [...new Set(trips.map((t) => t.direction))];
    const directions = ways.map((direction) => {
      const mine = trips.filter((t) => t.direction === direction);
      return { direction, headsign: mine[0].headsign, tripIds: mine.map((t) => t.id) };
    });
    if (ways.length > 1) return { routeId, directions, patterns: [] };

    const rows = await sql`
      select p.id, p.headsign, p.stop_ids as "stopIds", f.name as "firstStop", l.name as "lastStop",
             array(select coalesce(s.parent_id, s.id) from unnest(p.stop_ids) with ordinality as o(id, n)
                   join stops s on s.id = o.id order by o.n) as "stationIds",
             (select count(*)::int from trips t where t.pattern_id = p.id and ${visible(sql, 't', sc)}) as "tripCount"
      from patterns p
      join stops f on f.id = p.stop_ids[1]
      join stops l on l.id = p.stop_ids[array_length(p.stop_ids, 1)]
      where p.route_id = ${routeId} and p.direction_id is not distinct from ${ways[0]}`;
    const patterns = rows
      .filter((p) => p.tripCount > 0)
      .map((p) => {
        const sorted = groupTrips(trips, {
          stopIds: p.stopIds as number[],
          stationIds: p.stationIds as number[],
        });
        return {
          id: p.id as number,
          headsign: p.headsign as string | null,
          firstStop: p.firstStop as string,
          lastStop: p.lastStop as string,
          stopCount: (p.stopIds as number[]).length,
          tripCount: p.tripCount as number,
          label: patternLabel(p.firstStop, p.lastStop, (p.stopIds as number[]).length),
          /** How many of the trips run these stops already. */
          already: sorted.already.length,
          usable: sorted.apart.length === 0 && sorted.groups.length > 0,
        };
      })
      .filter((p) => p.usable || p.already === trips.length)
      .sort((a, b) => b.tripCount - a.tripCount || a.id - b.id);
    return {
      routeId,
      directions,
      // The stop pattern every one of the trips runs now is named but cannot be chosen.
      patterns: patterns.map(({ usable, ...p }) => ({ ...p, current: !usable })),
    };
  });

  /**
   * What moving these trips would do. The move is made for real, read back, and then undone, so
   * the figures are the ones "Apply" will give: each trip's old and new times, the stops gained and
   * lost, and the clashes that were not there before.
   */
  app.post('/api/move-trips/preview', async (req) => {
    const body = req.body as MoveTripsBody & { baselineId?: number };
    const sc = await scenarioOf(req, sql);
    const baselineId = sc?.baselineId ?? Number(body.baselineId);
    if (!Number.isInteger(baselineId)) throw fail(400, 'Which day is this for?');
    return tryEdit(sql, { scenarioId: sc?.id ?? null, baselineId }, async (tx, at, seq) => {
      // A scenario with no changes has no clashes of its own, and reading them is the slow part
      // (most of a second on a full day), so it is skipped then.
      const before = at.head > 0 ? (await conflictsIn(tx, at, false)).conflicts : [];
      const { result, detail } = await moveTrips(tx, at, seq, body).catch((err: unknown) => {
        throw asBadRequest(err);
      });
      const after = await conflictsIn(tx, { ...at, head: seq }, false);

      // A clash is new when the same two trips did not clash in the same way before the move.
      const was = new Map(Object.entries(result.idMap).map(([old, now]) => [now, Number(old)]));
      const key = (c: { kind: string; tripId: number; otherTripId: number; stopId?: number }) => {
        const a = was.get(c.tripId) ?? c.tripId;
        const b = was.get(c.otherTripId) ?? c.otherTripId;
        return `${c.kind}|${Math.min(a, b)}|${Math.max(a, b)}|${c.stopId ?? ''}`;
      };
      const had = new Set(before.map(key));
      const clashes = after.conflicts.filter((c) => !had.has(key(c)));

      const pairs = [
        ...Object.entries(detail.moved).map(([old, now]) => ({
          old: Number(old),
          now,
          next: false,
        })),
        ...Object.entries(detail.next?.moved ?? {}).map(([old, now]) => ({
          old: Number(old),
          now,
          next: true,
        })),
      ];
      const times = await tx`
        select t.id, t.start_secs as "startSecs", t.end_secs as "endSecs" from trips t
        where t.id = any(${pairs.flatMap((p) => [p.old, p.now])})`;
      const at2 = new Map(times.map((t) => [t.id as number, t]));
      const trips = pairs
        .map((p) => {
          const o = at2.get(p.old)!;
          const n = at2.get(p.now)!;
          return {
            id: p.old,
            next: p.next,
            startSecs: o.startSecs as number,
            endSecs: o.endSecs as number,
            newStartSecs: n.startSecs as number,
            newEndSecs: n.endSecs as number,
          };
        })
        .sort((a, b) => Number(a.next) - Number(b.next) || a.startSecs - b.startSecs);
      const [{ added }] =
        await tx`select count(*)::int as added from vehicle_days where scenario_id = ${at.id} and created_edit = ${seq}`;
      return {
        summary: result.summary,
        pattern: detail.pattern,
        already: detail.already,
        groups: detail.groups,
        next: detail.next && {
          pattern: detail.next.pattern,
          moved: Object.keys(detail.next.moved).length,
          left: detail.next.left,
        },
        trips,
        clashes: clashes
          .slice(0, MOST_CLASHES)
          .map((c) => ({ kind: c.kind, title: c.title, detail: c.detail })),
        clashCount: clashes.length,
        // True when a list of clashes reached its limit, so the count may be short.
        clashesCapped: after.capped === true,
        vehiclesAdded: added as number,
      };
    });
  });
}
