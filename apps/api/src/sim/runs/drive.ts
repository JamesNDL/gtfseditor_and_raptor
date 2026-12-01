// Driving a run: getting its timetable into the router, starting the job there, following it,
// and copying the results in.
import path from 'node:path';
import type { Sql } from '@gtfs-editor/gtfs/db';
import type { Scenario } from '../../scenarios/engine.ts';
import { DEMAND_DIR } from '../demand/demand-sets.ts';
import { buildLinkLoads } from '../results-read.ts';
import { router } from '../router-client.ts';
import { SELF, ensureTimetable, timetableKey, type Box } from '../timetables.ts';
import { RESULT_TABLES, dropResults, importResults } from './results-import.ts';
import { ACTIVE, type RunState } from './run-states.ts';

/** Whether the router reads files where this API wrote them. Set to 0 when it runs on another machine. */
const SHARED_FILES = process.env.ROUTER_SHARES_FILES !== '0';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The runs that have been asked to stop. */
export const stopping = new Set<number>();

async function setState(sql: Sql, id: number, state: RunState, more: Record<string, unknown> = {}) {
  await sql`update sim_runs set ${sql({ state, ...more } as never)} where id = ${id}`;
}

/**
 * Takes a run from wherever it has got to through to the end. Safe to call again after this API
 * restarts: a run already on the router is followed from there.
 */
export async function drive(
  sql: Sql,
  id: number,
  log: (err: unknown, message: string) => void,
): Promise<void> {
  try {
    let [run] = await sql`select * from sim_runs where id = ${id}`;
    if (!run || !ACTIVE.includes(run.state)) return;
    const stopped = async () => {
      if (!stopping.has(id)) return false;
      await setState(sql, id, 'stopped', { finished_at: new Date(), progress: sql.json({}) });
      return true;
    };

    if (!run.router_run_id) {
      // 1. The timetable. Its version is the one recorded when the run was asked for; if the
      // scenario has been edited since, the run is of the scenario as it is now and says so.
      await setState(sql, id, 'preparing', {
        started_at: new Date(),
        progress: sql.json({ stage: 'timetable' }),
      });
      const sc = run.scenario_id
        ? ({ id: run.scenario_id, baselineId: run.baseline_id, head: 0 } as Scenario)
        : null;
      if (sc) {
        const [now] = await sql`select head from scenarios where id = ${sc.id}`;
        if (!now) throw new Error('The scenario was removed before the run could start');
        sc.head = now.head;
      }
      const box: Box | null =
        run.area_south === null
          ? null
          : {
              name: run.area_name,
              south: run.area_south,
              west: run.area_west,
              north: run.area_north,
              east: run.area_east,
            };
      const key = await timetableKey(sql, run.baseline_id, sc, box);
      if (run.plans_run_id && key.planVersion !== run.plan_version) {
        throw new Error(
          'The timetable has changed since the run whose plans these are; make a new run',
        );
      }
      await sql`update sim_runs set timetable_id = ${key.id}, timetable_version = ${key.version}, plan_version = ${key.planVersion} where id = ${id}`;
      await ensureTimetable(key, async (secs) => {
        await sql`update sim_runs set progress = ${sql.json({ stage: 'timetable', secs })} where id = ${id}`;
      });
      if (await stopped()) return;

      // 2. The job on the router.
      const settings = run.settings as Record<string, unknown>;
      const request: Record<string, unknown> = {
        timetable: key.id,
        id: `sim-${id}`,
        name: run.name,
        settings: { ...settings },
      };
      if (run.plans_run_id) {
        request.fromPlans = `sim-${run.plans_run_id}`;
      } else if (run.kind === 'scenario') {
        request.bau = `sim-${run.bau_run_id}`;
      } else {
        const [demand] =
          await sql`select id, file from demand_sets where id = ${run.demand_set_id}`;
        if (!demand) throw new Error('The demand set was removed before the run could start');
        request.demand = SHARED_FILES
          ? { path: path.join(DEMAND_DIR, demand.file) }
          : { url: `${SELF}/api/demand/${demand.id}/download/${demand.file}` };
        if (box)
          (request.settings as Record<string, unknown>).area = {
            south: box.south,
            west: box.west,
            north: box.north,
            east: box.east,
          };
      }
      // A run of this number left on the router by an earlier try is in the way.
      await router('DELETE', `/v1/simulations/sim-${id}?force=true`);
      await router('DELETE', `/v1/simulations/sim-${id}?force=true`);
      const asked = await router('POST', '/v1/simulations', request);
      if (asked.status !== 202)
        throw new Error(asked.body?.error ?? `The router refused the run (${asked.status})`);
      await setState(sql, id, 'running', {
        router_run_id: `sim-${id}`,
        progress: sql.json({ stage: 'queued' }),
      });
      [run] = await sql`select * from sim_runs where id = ${id}`;
    }

    // 3. Follow it.
    let summary: unknown = null;
    if (run.state !== 'importing') {
      for (;;) {
        if (stopping.has(id)) await router('DELETE', `/v1/simulations/${run.router_run_id}`);
        const now = await router('GET', `/v1/simulations/${run.router_run_id}`);
        if (now.status === 404)
          throw new Error(
            'The router no longer has this run; it was restarted while the run was going',
          );
        const job = now.body;
        if (job.state === 'done') {
          summary = job.summary;
          break;
        }
        if (job.state === 'failed') throw new Error(job.error ?? 'The run failed on the router');
        if (job.state === 'stopped') {
          await router('DELETE', `/v1/simulations/${run.router_run_id}`);
          stopping.add(id);
          await stopped();
          return;
        }
        const progress =
          job.state === 'queued'
            ? { stage: 'queued', runsAhead: job.runsAhead ?? 0 }
            : (job.progress ?? {});
        await sql`update sim_runs set progress = ${sql.json(progress)} where id = ${id}`;
        await sleep(1000);
      }
      await setState(sql, id, 'importing', {
        summary: sql.json(summary as never),
        progress: sql.json({ stage: 'copying results' }),
      });
    }

    // 4. Copy the results in.
    const rows = await importResults(sql, run as never, RESULT_TABLES);
    // The flows the results draw on the map. Without them the run is still good: they are worked
    // out the first time they are asked for.
    await buildLinkLoads(sql, id).catch((err) =>
      log(err, `could not work out the stretch loads of run ${id}`),
    );
    await setState(sql, id, 'done', {
      finished_at: new Date(),
      result_rows: rows,
      progress: sql.json({}),
      error: null,
    });
  } catch (err) {
    log(err, `simulation run ${id} failed`);
    const message = err instanceof Error ? err.message : String(err);
    await dropResults(sql, id, RESULT_TABLES).catch(() => {});
    await sql`update sim_runs set state = 'failed', error = ${message}, finished_at = now(), progress = '{}' where id = ${id}`.catch(
      () => {},
    );
  } finally {
    stopping.delete(id);
  }
}
