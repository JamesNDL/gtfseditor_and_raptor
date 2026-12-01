// Reading sets of journeys: the list, one set, what a run of it would cover, and the file.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { visible, type Scenario } from '../../scenarios/engine.ts';
import { fail } from '../../http.ts';
import { readBox } from '../areas.ts';
import { int } from '../request-values.ts';
import { DEMAND_DIR, checkDemand, demandColumns } from './demand-sets.ts';
import { positionedEndsInside } from './ends-in-box.ts';

export function demandReadRoutes(
  app: FastifyInstance,
  sql: Sql,
  log: (err: unknown, message: string) => void,
) {
  /**
   * Sets checked before the check looked at user ids or at small-hours times are checked again,
   * once, when the list is first asked for. It needs the router; without it they wait for next time.
   */
  let recheck: Promise<void> | null = null;
  const recheckOldSets = () => {
    recheck ??= (async () => {
      const old =
        await sql`select id, file from demand_sets where state = 'ready' and file <> '' and not (report ? 'madeUpIds') order by id`;
      for (const set of old) await checkDemand(sql, set.id, set.file);
    })().catch((err) => {
      recheck = null;
      if ((err as { statusCode?: number }).statusCode !== 503)
        log(err, 'could not check the older demand sets again');
    });
    return recheck;
  };

  app.get('/api/demand', async () => {
    await recheckOldSets();
    return sql`select ${demandColumns(sql)} from demand_sets d order by d.created_at desc, d.id desc`;
  });

  /**
   * One demand set. With ?baseline=, also the stop ids that day's published timetable does not
   * have, and how many journey ends name them: a warning for the wizard's last step.
   */
  app.get('/api/demand/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const [row] =
      await sql`select ${demandColumns(sql)}, d.stop_counts from demand_sets d where d.id = ${id}`;
    if (!row) throw fail(404, 'Demand set not found');
    const { stop_counts: counts, ...set } = row as Record<string, any>;
    const baseline = (req.query as Record<string, string | undefined>).baseline;
    if (!baseline) return set;
    const ids = Object.keys(counts ?? {}).filter((stop) => stop !== '');
    const known = new Set(
      (
        await sql`select gtfs_id from stops where baseline_id = ${int(baseline, 'baseline')} and scenario_id is null and gtfs_id = any(${ids})`
      ).map((s) => s.gtfs_id),
    );
    const unknown = ids.filter((stop) => !known.has(stop));
    return {
      ...set,
      unknownStops: {
        stops: unknown.length,
        journeyEnds: unknown.reduce((sum, stop) => sum + counts[stop], 0),
        examples: unknown.slice(0, 10),
      },
    };
  });

  /**
   * What the wizard's last step warns about, for one demand set on one day (and scenario, with ?s=):
   * with ?south=&west=&north=&east=, how many journey ends lie inside that box; and how many name a
   * stop that nothing calls at, and of those how many have a served stop within ?walk= metres.
   * Journey ends are counted, not journeys: which journeys have both ends inside is known only
   * once the run has read the file. An end with a position of its own (every end of a made-up
   * set) is placed by that position, read from the file; the others by their stop.
   */
  app.get('/api/demand/:id/coverage', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const query = req.query as Record<string, string | undefined>;
    const baseline = int(query.baseline, 'baseline');
    const [row] = await sql`select stop_counts, report, file from demand_sets where id = ${id}`;
    if (!row) throw fail(404, 'Demand set not found');
    const counts = (row.stop_counts ?? {}) as Record<string, number>;
    const ids = Object.keys(counts).filter((stop) => stop !== '');
    const positioned = Number((row.report as any)?.endsWithOwnPosition ?? 0);
    const total = ids.reduce((sum, stop) => sum + counts[stop], 0) + positioned;
    const scenarioId = query.s ? int(query.s, 's') : null;
    const [found] =
      scenarioId === null
        ? [null]
        : await sql`select id, baseline_id as "baselineId", head from scenarios where id = ${scenarioId}`;
    const sc = (found ?? null) as Scenario | null;
    const walk = Math.min(2000, Math.max(0, Number(query.walk ?? 500)));
    const box = query.south === undefined ? null : readBox(query as never);
    // Each stop the journeys name, with its position, whether anything calls there, and for a
    // stop nothing calls at whether a served stop is within the walk. A station counts through
    // its platforms.
    const stops = await sql`
      with named as (
        select s.id, s.gtfs_id, s.geom from stops s
        where s.baseline_id = ${baseline} and s.scenario_id is null and s.gtfs_id = any(${ids})),
      served as (
        select n.id, n.gtfs_id, n.geom, exists (
          select 1 from stops p join stop_times st on st.stop_id = p.id join trips t on t.id = st.trip_id
          where (p.id = n.id or p.parent_id = n.id) and ${visible(sql, 't', sc)}) as has_service
        from named n)
      select v.gtfs_id, v.has_service,
             ${box ? sql`v.geom && ST_MakeEnvelope(${box.west}, ${box.south}, ${box.east}, ${box.north}, 4326)` : sql`true`} as inside,
             case when v.has_service then true else exists (
               select 1 from stops o join stop_times st on st.stop_id = o.id join trips t on t.id = st.trip_id
               where o.baseline_id = ${baseline} and ST_DWithin(o.geom::geography, v.geom::geography, ${walk}) and ${visible(sql, 't', sc)}) end as near
      from served v`;
    // Ends with a position of their own are not in the stop counts; they are counted from the file.
    let inside =
      box && positioned > 0 && row.file
        ? Math.min(positioned, await positionedEndsInside(row.file, box))
        : 0;
    const none = { stops: 0, journeyEnds: 0, withAnotherNear: 0 };
    for (const stop of stops) {
      if (stop.inside) inside += counts[stop.gtfs_id];
      if (!stop.has_service) {
        none.stops++;
        none.journeyEnds += counts[stop.gtfs_id];
        if (stop.near) none.withAnotherNear += counts[stop.gtfs_id];
      }
    }
    return { journeyEnds: total, endsInside: box ? inside : total, noService: none };
  });

  /** The file itself, for a router that cannot read this machine's disk. */
  app.get('/api/demand/:id/download/:file', async (req, reply) => {
    const id = int((req.params as { id: string }).id, 'id');
    const [row] = await sql`select file from demand_sets where id = ${id} and state = 'ready'`;
    if (!row) throw fail(404, 'Demand set not found');
    reply.header('content-type', row.file.endsWith('.gz') ? 'application/gzip' : 'text/csv');
    reply.header('content-length', (await stat(path.join(DEMAND_DIR, row.file))).size);
    return reply.send(createReadStream(path.join(DEMAND_DIR, row.file)));
  });
}
