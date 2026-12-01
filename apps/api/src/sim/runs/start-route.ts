// Starting a run: a BAU run, a scenario run against one, or a run's plans again with capacity.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import type { Scenario } from '../../scenarios/engine.ts';
import { fail } from '../../http.ts';
import { boxOf } from '../areas.ts';
import { int, name, optionalInt } from '../request-values.ts';
import { router } from '../router-client.ts';
import { timetableKey } from '../timetables.ts';
import { oneRun } from './library.ts';

/** The settings each kind of run chooses for itself; the router checks their values. */
const BAU_SETTINGS = [
  'walkMetres',
  'changePenaltySecs',
  'shareOneIn',
  'schoolBuses',
  'maxWaitSecs',
  'capacity',
  'fullAt',
  'maxLeftBehind',
];
const SCENARIO_SETTINGS = [
  'switchThresholdSecs',
  'giveUpSecs',
  'capacity',
  'fullAt',
  'maxLeftBehind',
];
const CAPACITY_SETTINGS = ['fullAt', 'maxLeftBehind'];

/** `start` sets the new run going; it does not wait for it. */
export function runStartRoutes(app: FastifyInstance, sql: Sql, start: (id: number) => void) {
  /** Keeps the settings this kind of run may choose, and refuses the rest with the reason. */
  function settingsFor(given: unknown, allowed: string[], what: string) {
    const settings: Record<string, unknown> = {};
    for (const [key, value] of Object.entries((given ?? {}) as Record<string, unknown>)) {
      if (!allowed.includes(key)) {
        const known = [...BAU_SETTINGS, ...SCENARIO_SETTINGS].includes(key);
        throw fail(
          400,
          known ? `${key} cannot be set for ${what}` : `There is no setting called ${key}`,
        );
      }
      settings[key] = value;
    }
    return settings;
  }

  /**
   * Start a run. Three kinds, told apart by what the request names:
   *   { demandSetId, baselineId, areaId | area, settings }   a BAU run, on the published timetable
   *   { bauRunId, settings } with ?s= or scenarioId           a scenario run against that BAU run
   *   { fromRunId, settings }                                 that run's plans again, capacity on
   * and for any: name, folderId, madeBy. Answers at once with the run; follow it at its address.
   */
  app.post('/api/sim-runs', async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = req.query as Record<string, string | undefined>;
    const folderId = optionalInt(body.folderId, 'folderId');
    if (folderId !== null && !(await sql`select 1 from sim_folders where id = ${folderId}`).length)
      throw fail(404, 'Folder not found');
    const madeBy = typeof body.madeBy === 'string' ? body.madeBy.trim().slice(0, 80) || null : null;
    await router('GET', '/v1/health'); // say at once if the router is not there

    let row: Record<string, unknown>;
    if (body.fromRunId !== undefined && body.fromRunId !== null) {
      // Capacity, from the kept plans of a finished run.
      const from = await oneRun(sql, int(body.fromRunId, 'fromRunId'));
      if (from.state !== 'done')
        throw fail(409, 'Capacity can be added once that run has finished');
      if (from.plansRunId)
        throw fail(
          400,
          'That run is itself a capacity run; add capacity to the run it was made from',
        );
      if (from.outOfDate) {
        throw fail(
          409,
          "That run is out of date: its timetable, or the router's rules for walks and changes, have changed since. Make a new run",
        );
      }
      const [source] = await sql`select * from sim_runs where id = ${from.id}`;
      row = {
        name: name(body.name, `${from.name}, with capacity`),
        kind: from.kind,
        baseline_id: source.baseline_id,
        scenario_id: source.scenario_id,
        timetable_id: source.timetable_id,
        timetable_version: source.timetable_version,
        plan_version: source.plan_version,
        demand_set_id: source.demand_set_id,
        bau_run_id: source.bau_run_id,
        plans_run_id: from.id,
        area_name: source.area_name,
        area_south: source.area_south,
        area_west: source.area_west,
        area_north: source.area_north,
        area_east: source.area_east,
        capacity: true,
        settings: sql.json(
          settingsFor(
            body.settings,
            CAPACITY_SETTINGS,
            'a capacity run: the rest are the settings of the run it is made from',
          ) as never,
        ),
        folder_id: folderId ?? source.folder_id,
      };
    } else if (query.s || body.scenarioId) {
      // A scenario run, measured against a BAU run that the owner picks.
      const scenarioId = int(query.s ?? body.scenarioId, 'scenario');
      const [sc] =
        await sql`select id, baseline_id as "baselineId", head, name from scenarios where id = ${scenarioId}`;
      if (!sc) throw fail(404, 'Scenario not found');
      if (body.bauRunId === undefined || body.bauRunId === null) {
        throw fail(
          400,
          'A scenario run is measured against a BAU run: name one with bauRunId, or make a BAU run first',
        );
      }
      const bau = await oneRun(sql, int(body.bauRunId, 'bauRunId'));
      if (bau.kind !== 'bau' || bau.plansRunId) throw fail(400, 'bauRunId must be a BAU run');
      if (bau.state !== 'done') throw fail(409, 'That BAU run has not finished');
      if (bau.baselineId !== sc.baselineId)
        throw fail(400, 'That BAU run is of a different published day from the scenario');
      if (bau.outOfDate) {
        throw fail(
          409,
          "That BAU run is out of date: the published day has been imported again, or the router's rules for walks and changes have changed since. Make a new one",
        );
      }
      const [source] = await sql`select * from sim_runs where id = ${bau.id}`;
      const key = await timetableKey(sql, sc.baselineId, sc as Scenario, bau.area);
      row = {
        name: name(body.name, `${sc.name} against ${bau.name}`),
        kind: 'scenario',
        baseline_id: sc.baselineId,
        scenario_id: sc.id,
        timetable_id: key.id,
        timetable_version: key.version,
        plan_version: key.planVersion,
        // The same people, the same area: taken from the BAU run, not asked for again.
        demand_set_id: source.demand_set_id,
        bau_run_id: bau.id,
        area_name: source.area_name,
        area_south: source.area_south,
        area_west: source.area_west,
        area_north: source.area_north,
        area_east: source.area_east,
        capacity:
          body.settings !== undefined &&
          (body.settings as Record<string, unknown>)?.capacity === true,
        settings: sql.json(
          settingsFor(
            body.settings,
            SCENARIO_SETTINGS,
            'a scenario run: it is taken from the BAU run',
          ) as never,
        ),
        folder_id: folderId ?? source.folder_id,
      };
    } else {
      // A BAU run.
      const baselineId = int(body.baselineId, 'baselineId');
      const [demand] =
        await sql`select id, name, state from demand_sets where id = ${int(body.demandSetId, 'demandSetId')}`;
      if (!demand) throw fail(404, 'Demand set not found');
      if (demand.state !== 'ready')
        throw fail(409, `Those journeys are not ready (${demand.state})`);
      const box = await boxOf(sql, body);
      const key = await timetableKey(sql, baselineId, null, box);
      row = {
        name: name(body.name, box ? `BAU bounded ${box.name ?? 'to a box'}` : 'BAU, whole network'),
        kind: 'bau',
        baseline_id: baselineId,
        timetable_id: key.id,
        timetable_version: key.version,
        plan_version: key.planVersion,
        demand_set_id: demand.id,
        area_name: box?.name ?? null,
        area_south: box?.south ?? null,
        area_west: box?.west ?? null,
        area_north: box?.north ?? null,
        area_east: box?.east ?? null,
        capacity: (body.settings as Record<string, unknown> | undefined)?.capacity === true,
        settings: sql.json(settingsFor(body.settings, BAU_SETTINGS, 'a BAU run') as never),
        folder_id: folderId,
      };
    }
    const [made] =
      await sql`insert into sim_runs ${sql({ ...row, made_by: madeBy } as never)} returning id`;
    start(made.id);
    return oneRun(sql, made.id);
  });
}
