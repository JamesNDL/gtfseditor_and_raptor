// The passenger simulator, as the editor sees it (docs/simulator-plan.md, section 6 and phase S3).
//
// The simulator itself runs in the journey router service. This file keeps what the editor needs
// around it: demand sets, saved areas, the library of runs and its folders. For each run it gets
// the right timetable into the router, starts the job there, follows it, and copies the results
// into PostgreSQL so that the editor can query them like everything else.
//
// The browser talks only to this API; this API talks to the router.
//
// The routes are registered here and kept by what they are about: sets of journeys in demand/,
// runs in runs/, saved areas in areas.ts and the library's folders in folders.ts.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import { areaRoutes } from './areas.ts';
import { demandRoutes } from './demand/routes.ts';
import { folderRoutes } from './folders.ts';
import { int } from './request-values.ts';
import { ROUTER, ROUTER_DOWN, router } from './router-client.ts';
import { drive } from './runs/drive.ts';
import { runLibraryRoutes } from './runs/library-routes.ts';
import { runResultRoutes } from './runs/result-routes.ts';
import { ACTIVE } from './runs/run-states.ts';
import { runStartRoutes } from './runs/start-route.ts';
import { waterFile } from './timetables.ts';

export function registerSimRoutes(app: FastifyInstance, sql: Sql) {
  const log = (err: unknown, message: string) => app.log.error(err as Error, message);
  const start = (id: number) => void drive(sql, id, log);

  // An upload arrives as the file itself; hand the stream on untouched.
  app.addContentTypeParser(
    ['text/csv', 'application/gzip', 'application/octet-stream'],
    (_req, payload, done) => done(null, payload),
  );

  /** Whether the router is there, and what it holds. The panel asks before offering to run anything. */
  app.get('/api/sim/status', async () => {
    try {
      const health = await router('GET', '/v1/health');
      return { router: true, url: ROUTER, timetables: health.body?.timetables ?? [] };
    } catch {
      return { router: false, url: ROUTER, message: ROUTER_DOWN, timetables: [] };
    }
  });

  /**
   * Where a straight walk would cross water on a published day: ?baseline=. The router fetches it
   * with the timetable. Worked out once and kept until this API restarts.
   */
  app.get('/api/sim/water', async (req, reply) => {
    const baseline = int((req.query as Record<string, string | undefined>).baseline, 'baseline');
    if (!(await sql`select 1 from baselines where id = ${baseline}`).length)
      throw fail(404, 'Day not found');
    reply.header('content-type', 'text/csv; charset=utf-8');
    return waterFile(sql, baseline);
  });

  demandRoutes(app, sql, log);
  areaRoutes(app, sql);
  folderRoutes(app, sql);
  runStartRoutes(app, sql, start);
  runLibraryRoutes(app, sql);
  runResultRoutes(app, sql);

  // Runs that were going when this API last stopped carry on from where they were.
  void (async () => {
    try {
      for (const run of await sql`select id from sim_runs where state = any(${ACTIVE}) order by id`)
        start(run.id);
      await sql`update demand_sets set state = 'failed', error = 'The editor was restarted while this was being made'
                where state in ('checking', 'generating')`;
    } catch (err) {
      log(err, 'could not pick up unfinished simulation runs');
    }
  })();
}
