// Copying a run's results from the router into the database, and dropping them again.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { ROUTER, ROUTER_DOWN } from '../router-client.ts';

export const RESULT_TABLES = [
  'sim_journeys',
  'sim_legs',
  'sim_trip_loads',
  'sim_stop_activity',
] as const;
type ResultTable = (typeof RESULT_TABLES)[number];

/** Each result file: the columns as the simulator writes them, and how they become the table's rows. */
const IMPORTS: Record<
  ResultTable,
  { file: string; staging: string; select: (b: number) => string; indexes: string[] }
> = {
  sim_journeys: {
    file: 'journeys.csv.gz',
    staging: `journey_id text, part int, user_id text, people int, status text, start_secs int, depart int, arrive int,
      journey_secs int, rides int, boardings int, walk_secs int, wait_secs int, left_behind int, rerouted int, stops text,
      reference_arrive int, later_secs int, margin_secs int, origin_changed int, origin_stop text, origin_walk_metres int,
      destination_changed int, destination_stop text, destination_walk_metres int, change_reason text, own_arrive int,
      own_cost int, near_arrive int, near_cost int, no_journey_reason text, stranded_stop text, stranded_time int`,
    select: (b) => `
      select x.journey_id, x.part, x.user_id, x.people, x.status, x.start_secs, x.depart, x.arrive, x.journey_secs, x.rides,
             x.boardings, x.walk_secs, x.wait_secs, x.left_behind, x.rerouted = 1, x.stops, x.reference_arrive, x.later_secs,
             x.margin_secs, x.origin_changed = 1, o.id, x.origin_walk_metres, x.destination_changed = 1, d.id,
             x.destination_walk_metres, x.change_reason, x.no_journey_reason, s.id, x.stranded_time
      from staged x
      left join stops o on o.baseline_id = ${b} and o.gtfs_id = x.origin_stop
      left join stops d on d.baseline_id = ${b} and d.gtfs_id = x.destination_stop
      left join stops s on s.baseline_id = ${b} and s.gtfs_id = x.stranded_stop`,
    indexes: ['user_id', 'journey_id'],
  },
  sim_legs: {
    file: 'legs.csv.gz',
    staging: `journey_id text, part int, leg int, kind text, trip text, route text, from_stop text, to_stop text,
      depart int, arrive int, metres int, stay_aboard int, people int`,
    select: (b) => `
      select x.journey_id, x.part, x.leg, x.kind, t.id, r.id, f.id, o.id, x.depart, x.arrive, x.metres, x.stay_aboard = 1, x.people
      from staged x
      left join trips t on t.baseline_id = ${b} and t.gtfs_id = x.trip
      left join routes r on r.baseline_id = ${b} and r.gtfs_id = x.route
      left join stops f on f.baseline_id = ${b} and f.gtfs_id = x.from_stop
      left join stops o on o.baseline_id = ${b} and o.gtfs_id = x.to_stop`,
    indexes: ['journey_id', 'trip_id'],
  },
  sim_trip_loads: {
    file: 'trip_loads.csv.gz',
    staging: `trip text, position int, stop text, arrive int, depart int, boardings int, alightings int, load int,
      left_behind int, capacity int`,
    select: (b) => `
      select t.id, x.trip, x.position, s.id, x.arrive, x.depart, x.boardings, x.alightings, x.load, x.left_behind, x.capacity
      from staged x
      left join trips t on t.baseline_id = ${b} and t.gtfs_id = x.trip
      left join stops s on s.baseline_id = ${b} and s.gtfs_id = x.stop`,
    indexes: ['trip_id', 'stop_id'],
  },
  sim_stop_activity: {
    file: 'stop_activity.csv.gz',
    staging: `stop text, quarter_start int, boardings int, alightings int, changes int, left_behind int, max_waiting int`,
    select: (b) => `
      select s.id, x.stop, x.quarter_start, x.boardings, x.alightings, x.changes, x.left_behind, x.max_waiting
      from staged x left join stops s on s.baseline_id = ${b} and s.gtfs_id = x.stop`,
    indexes: ['stop_id'],
  },
};

const partition = (table: ResultTable, runId: number) => `${table}_r${Number(runId)}`;

/**
 * Copies result files from the router into this run's own partitions, turning GTFS ids into the
 * editor's. The database reads each file straight into a scratch table; nothing passes through
 * JavaScript objects.
 */
export async function importResults(
  sql: Sql,
  run: { id: number; baseline_id: number; router_run_id: string },
  tables: readonly ResultTable[],
) {
  let rows = 0;
  for (const table of tables) {
    const spec = IMPORTS[table];
    const part = partition(table, run.id);
    const staged = `staging.sim_${run.id}_${table}`;
    let res: Response;
    try {
      res = await fetch(`${ROUTER}/v1/simulations/${run.router_run_id}/files/${spec.file}`);
    } catch {
      throw new Error(ROUTER_DOWN);
    }
    if (res.status !== 200 || !res.body)
      throw new Error(`The router has no ${spec.file} for this run (${res.status})`);
    await sql.unsafe(
      `drop table if exists ${staged}; create unlogged table ${staged} (${spec.staging})`,
    );
    try {
      const writable = await sql
        .unsafe(`copy ${staged} from stdin with (format csv, header true)`)
        .writable();
      await pipeline(Readable.fromWeb(res.body as never), createGunzip(), writable);
      await sql.unsafe(`
        drop table if exists ${part};
        create table ${part} partition of ${table} for values in (${Number(run.id)});
        insert into ${part} select ${Number(run.id)}, q.* from (${spec.select(Number(run.baseline_id)).replace('from staged x', `from ${staged} x`)}) q;
        ${spec.indexes.map((column) => `create index on ${part} (${column});`).join('\n')}
        analyze ${part}`);
      const [{ n }] = await sql.unsafe(`select count(*)::bigint as n from ${part}`);
      rows += Number(n);
    } finally {
      await sql.unsafe(`drop table if exists ${staged}`);
    }
  }
  return rows;
}

export async function dropResults(sql: Sql, runId: number, tables: readonly ResultTable[]) {
  for (const table of tables) await sql.unsafe(`drop table if exists ${partition(table, runId)}`);
}

export async function countResults(sql: Sql, runId: number) {
  let rows = 0;
  for (const table of RESULT_TABLES) {
    const [found] = await sql`select to_regclass(${partition(table, runId)}) as name`;
    if (found.name)
      rows += Number(
        (await sql.unsafe(`select count(*)::bigint as n from ${partition(table, runId)}`))[0].n,
      );
  }
  return rows;
}
