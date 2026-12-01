// Runs as the library shows them: each with its figures, and whether it is out of date.
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { madeUp } from '../demand/demand-sets.ts';
import { timetableKey, type TimetableKey } from '../timetables.ts';
import { ACTIVE, type RunState } from './run-states.ts';

/** A run as the library query reads it, before the figures are worked out. */
interface SimRunRow {
  id: number;
  name: string;
  kind: 'bau' | 'scenario';
  baselineId: number | null;
  scenarioId: number | null;
  scenarioName: string | null;
  demandSetId: number | null;
  demandSetName: string | null;
  bauRunId: number | null;
  bauRunName: string | null;
  madeUp: boolean | null;
  plansRunId: number | null;
  capacity: boolean;
  settings: Record<string, unknown>;
  state: RunState;
  progress: Record<string, unknown>;
  error: string | null;
  folderId: number | null;
  madeBy: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  resultRows: number;
  archived: boolean;
  timetableId: string;
  timetable_version: string;
  plan_version: string;
  /** The box: the four sides are all set or all null. */
  area_name: string | null;
  area_south: number | null;
  area_west: number | null;
  area_north: number | null;
  area_east: number | null;
  /** The router's summary of the run; only the parts read here are named. */
  summary: {
    work?: { journeysPlannedPerSecond?: number };
    capacities?: unknown;
    people?: unknown;
  } | null;
  scenarioRuns: number;
  capacityRuns: number;
  scenario_head: number | null;
  scenario_now: number | null;
}

/**
 * Runs as the library shows them. A run is out of date when the timetable it was planned on is
 * no longer the scenario's (or the published day's); its capacity results alone are out of
 * date when only vehicle capacities have changed since.
 */
export async function runs(sql: Sql, where: ReturnType<Sql>, full = false) {
  const rows = await sql<SimRunRow[]>`
      select r.id, r.name, r.kind, r.baseline_id as "baselineId", r.scenario_id as "scenarioId", s.name as "scenarioName",
             r.demand_set_id as "demandSetId", d.name as "demandSetName", r.bau_run_id as "bauRunId", b.name as "bauRunName",
             ${madeUp(sql)} as "madeUp",
             r.plans_run_id as "plansRunId", r.capacity, r.settings, r.state, r.progress, r.error,
             r.folder_id as "folderId", r.made_by as "madeBy", r.created_at as "createdAt", r.started_at as "startedAt",
             r.finished_at as "finishedAt", r.result_rows as "resultRows", r.archived,
             r.timetable_id as "timetableId", r.timetable_version, r.plan_version, r.area_name, r.area_south, r.area_west,
             r.area_north, r.area_east, r.summary,
             (select count(*)::int from sim_runs x where x.bau_run_id = r.id and x.plans_run_id is null) as "scenarioRuns",
             (select count(*)::int from sim_runs x where x.plans_run_id = r.id) as "capacityRuns",
             s.head as scenario_head, s.id as scenario_now
      from sim_runs r
      left join scenarios s on s.id = r.scenario_id
      left join demand_sets d on d.id = r.demand_set_id
      left join sim_runs b on b.id = r.bau_run_id
      where ${where} order by r.created_at desc, r.id desc`;
  // What each run's results take up in the database.
  const sizes = new Map<number, number>(
    (
      await sql`
        select (regexp_match(c.relname, '_r([0-9]+)$'))[1]::int as run, sum(pg_total_relation_size(c.oid))::bigint as bytes
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname ~ '^sim_(journeys|legs|trip_loads|stop_activity)_r[0-9]+$'
        group by 1`
    ).map((r) => [r.run, Number(r.bytes)]),
  );
  const keys = new Map<string, TimetableKey | null>();
  const out = [];
  for (const row of rows) {
    const {
      timetable_version: version,
      plan_version: planVersion,
      area_name,
      area_south,
      area_west,
      area_north,
      area_east,
      scenario_head,
      scenario_now,
      summary,
      ...run
    } = row;
    const gone = run.baselineId === null || (run.kind === 'scenario' && scenario_now === null);
    let outOfDate = gone;
    let capacityOutOfDate = false;
    if (!gone && !ACTIVE.includes(run.state)) {
      const at = `${run.baselineId}/${run.scenarioId ?? ''}`;
      if (!keys.has(at)) {
        keys.set(
          at,
          await timetableKey(
            sql,
            run.baselineId!, // not null: a run without one is gone
            // scenario_head is not null here: deleting a scenario clears the run's scenario id
            // (on delete set null), and scenarios.head is never null.
            run.scenarioId
              ? { id: run.scenarioId, baselineId: run.baselineId!, head: scenario_head! }
              : null,
            null,
          ).catch(() => null),
        );
      }
      const key = keys.get(at);
      outOfDate = !key || key.planVersion !== planVersion;
      capacityOutOfDate =
        !outOfDate && run.capacity && !String(version).endsWith(key!.version.split('|')[1]);
    }
    out.push({
      ...run,
      area:
        area_south === null
          ? null
          : {
              name: area_name,
              south: area_south,
              west: area_west!,
              north: area_north!,
              east: area_east!,
            },
      timetableVersion: version,
      sizeBytes: sizes.get(run.id) ?? 0,
      // Journeys planned a second, for guessing how long the next run will take.
      planRate: summary?.work?.journeysPlannedPerSecond ?? null,
      // How many trips the run had, and how many of their capacities are placeholders or assumed:
      // for the warning wherever crowding is shown.
      capacities: summary?.capacities ?? null,
      outOfDate,
      capacityOutOfDate,
      // The list carries the headline figures; the whole summary is at the run's own address.
      ...(full ? { summary } : { people: summary?.people ?? null }),
    });
  }
  return out;
}

export const oneRun = async (sql: Sql, id: number) => {
  const [run] = await runs(sql, sql`r.id = ${id}`, true);
  if (!run) throw fail(404, 'Run not found');
  return run;
};
