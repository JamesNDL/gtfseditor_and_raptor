// The routes Change route reads while the stops are being changed: a stop pattern's stops, and
// what a new list of stops would do. Neither changes anything.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../../http.ts';
import { scenarioOf } from '../../engine.ts';
import { reshapeDeps, reshapeOptions, type ReshapeBody } from '../reshape.ts';
import { firstStopShift, typicalChange } from './apply.ts';
import { describeChange, describeNewStretches, describeStops } from './describe.ts';
import { planOtherWay } from './other-way.ts';
import { planReshape } from './plan.ts';
import { patternToJoin } from './some-trips.ts';
import type { ReshapePlan } from './types.ts';

export function reshapeRoutes(app: FastifyInstance, sql: Sql) {
  /** The stops of one stop pattern, in calling order, for the reshaping tool. */
  app.get('/api/patterns/:id/stops', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) throw fail(400, 'Bad pattern id');
    const [pattern] = await sql`
      select p.id, p.route_id as "routeId", coalesce(p.direction_id, 0) as direction, p.headsign from patterns p where p.id = ${id}`;
    if (!pattern) throw fail(404, 'Stop pattern not found');
    const stops = await sql`
      select s.id, s.name, s.parent_id as "parentId", ST_X(s.geom) as lon, ST_Y(s.geom) as lat
      from patterns p cross join unnest(p.stop_ids) with ordinality as o(stop_id, n)
      join stops s on s.id = o.stop_id where p.id = ${id} order by o.n`;
    return { ...pattern, stops };
  });

  /** What a reshape would do, for the preview while the stops are being changed. Changes nothing. */
  app.post('/api/reshape-preview', async (req) => {
    const body = req.body as ReshapeBody;
    const sc = await scenarioOf(req, sql);
    const options = reshapeOptions(body);
    const plan = await planReshape(
      sql,
      sc,
      Number(body.patternId),
      body.stopIds ?? [],
      options,
      reshapeDeps,
    );
    const other =
      body.bothWays === false ? null : await planOtherWay(sql, sc, plan, options, reshapeDeps);
    const side = async (p: ReshapePlan) => ({
      coords: p.coords,
      added: p.added,
      removed: p.removed,
      trips: p.tripIds.length,
      // More than `trips` when only some trips were picked.
      ofTrips: p.ofTrips,
      // The trips join a stop pattern that already runs these stops, and no new one is made.
      joins: !options.via.length && (await patternToJoin(sql, sc, p)) !== null,
      change: describeChange(await typicalChange(sql, p)),
      what: describeStops(p),
    });
    return {
      ...(await side(plan)),
      stretches: describeNewStretches(plan),
      // Set when the first stop changed: the choice of which times trips keep is then offered.
      firstStop: await firstStopShift(sql, plan),
      stops: plan.stops.map((s) => ({
        id: s.id,
        name: s.name,
        lon: s.lon,
        lat: s.lat,
        parentId: s.parentId,
      })),
      otherWay: !other
        ? null
        : 'plan' in other
          ? await side(other.plan)
          : 'reason' in other
            ? { reason: other.reason }
            : { same: true },
    };
  });
}
