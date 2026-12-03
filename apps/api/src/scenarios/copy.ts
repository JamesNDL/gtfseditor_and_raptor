// Copying a scenario: a new scenario of the same day that starts out the same as another, with
// its list of changes, so that undo and redo work in the copy as they do in the original.
//
// A scenario's changes are rows it owns (trips, stops, lines and the rest, see engine.ts), so a
// copy is a copy of those rows under new ids, with every link between them pointed at the new
// rows. Links to published rows are kept as they are. Simulation runs and access analyses made on
// the original stay with the original.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import type { Tx } from './engine.ts';

/** The tables whose rows a scenario owns and other rows point at, in the order they are copied. */
const OWNED = ['stops', 'shapes', 'routes', 'vehicle_days', 'patterns', 'trips'] as const;
type Owned = (typeof OWNED)[number];

/** The new id of a copied row, or the id as it is when the row is a published one. */
const moved = (table: Owned, column: string) =>
  `coalesce((select m.new_id from copy_ids m where m.tbl = '${table}' and m.old_id = t.${column}), t.${column})`;

/**
 * A name that must be the only one of its kind in the day (a GTFS id, a stop pattern's key), made
 * new for the copy: the mark of an earlier copy is taken off and this copy's is put on. What comes
 * before the first '~' is kept, as the export reads a trip's published id from it.
 */
const renamed = (column: string) =>
  `regexp_replace(t.${column}, '~c[0-9]+$', '') || '~c' || $2::int`;

/** Columns that are not copied as they are: the SQL that gives each its value in the copy. */
const CHANGED: Record<Owned | 'stop_times', Record<string, string>> = {
  stops: {
    gtfs_id: renamed('gtfs_id'),
    parent_id: moved('stops', 'parent_id'),
    partner_id: moved('stops', 'partner_id'),
    // A platform of a station the scenario added names the station's id, which has just changed.
    parent_gtfs_id: `case when exists (select 1 from copy_ids m where m.tbl = 'stops' and m.old_id = t.parent_id)
      then ${renamed('parent_gtfs_id')} else t.parent_gtfs_id end`,
  },
  shapes: { gtfs_id: renamed('gtfs_id') },
  routes: {
    gtfs_id: renamed('gtfs_id'),
    // A line made from another (a copy, or one side of a closure) names it, and it may be one the
    // scenario made too.
    extra: `t.extra
      || coalesce((select jsonb_build_object('variantOf', m.new_id) from copy_ids m
                   where m.tbl = 'routes' and m.old_id = (t.extra->>'variantOf')::bigint), '{}')
      || coalesce((select jsonb_build_object('copyOf', m.new_id) from copy_ids m
                   where m.tbl = 'routes' and m.old_id = (t.extra->>'copyOf')::bigint), '{}')`,
  },
  vehicle_days: {},
  patterns: {
    key: renamed('key'),
    route_id: moved('routes', 'route_id'),
    shape_id: moved('shapes', 'shape_id'),
    stop_ids: `array(select coalesce((select m.new_id from copy_ids m where m.tbl = 'stops' and m.old_id = u.id), u.id)
                     from unnest(t.stop_ids) with ordinality as u(id, n) order by u.n)`,
  },
  trips: {
    gtfs_id: renamed('gtfs_id'),
    route_id: moved('routes', 'route_id'),
    pattern_id: moved('patterns', 'pattern_id'),
    shape_id: moved('shapes', 'shape_id'),
    vehicle_day_id: moved('vehicle_days', 'vehicle_day_id'),
    first_stop_id: moved('stops', 'first_stop_id'),
    last_stop_id: moved('stops', 'last_stop_id'),
    cloned_from: moved('trips', 'cloned_from'),
  },
  stop_times: { stop_id: moved('stops', 'stop_id') },
};

/**
 * Every column of a table, so that a column added by a later migration is copied without this
 * file being changed. (One that points at a row a scenario owns must still be added to CHANGED;
 * `scenario-copy.e2e.mjs` deletes the original and then uses the copy, which finds a link missed.)
 */
async function columnsOf(tx: Tx, table: string): Promise<string[]> {
  const rows = await tx`
    select column_name as name from information_schema.columns
    where table_schema = current_schema() and table_name = ${table} and is_generated = 'NEVER'
    order by ordinal_position`;
  return rows.map((r) => r.name as string);
}

/** Copies the rows of one table that the scenario owns, under the ids set aside in `copy_ids`. */
async function copyOwned(tx: Tx, table: Owned, fromId: number, toId: number) {
  const columns = await columnsOf(tx, table);
  const changed: Record<string, string> = {
    ...CHANGED[table],
    id: 'c.new_id',
    scenario_id: '$2::int',
  };
  await tx.unsafe(
    `insert into ${table} (${columns.join(', ')})
     select ${columns.map((name) => changed[name] ?? `t.${name}`).join(',\n            ')}
     from ${table} t join copy_ids c on c.tbl = '${table}' and c.old_id = t.id
     where t.scenario_id = $1::int`,
    [fromId, toId] as never[],
  );
}

export interface CopiedScenario {
  id: number;
  name: string;
  head: number;
  baselineId: number;
  editCount: number;
}

/** Makes a copy of a scenario and answers the copy. `name` is the copy's name, if one was given. */
export async function copyScenario(
  sql: Sql,
  fromId: number,
  name: string,
): Promise<CopiedScenario> {
  return sql.begin((tx) =>
    copyWithin(tx as unknown as Tx, fromId, name),
  ) as Promise<CopiedScenario>;
}

/** The copy itself, inside a transaction the caller has opened. */
export async function copyWithin(tx: Tx, fromId: number, name: string): Promise<CopiedScenario> {
  // Locked, so that no change is made to the original half way through the copy.
  const [from] =
    await tx`select id, baseline_id, name, head from scenarios where id = ${fromId} for update`;
  if (!from) throw fail(404, 'Scenario not found');
  const [made] = await tx`
    insert into scenarios (baseline_id, name, head)
    values (${from.baseline_id}, ${name || `${String(from.name).slice(0, 75)} copy`}, ${from.head})
    returning id, name, head, baseline_id as "baselineId"`;
  const toId = made.id as number;

  // A new id for every row the scenario owns, set aside first so that the rows can point at each
  // other whatever order they are copied in.
  await tx.unsafe(
    `create temp table copy_ids (tbl text not null, old_id bigint not null, new_id bigint not null,
                                 primary key (tbl, old_id)) on commit drop`,
  );
  for (const table of OWNED) {
    await tx.unsafe(
      `insert into copy_ids (tbl, old_id, new_id)
       select '${table}', id, nextval(pg_get_serial_sequence('${table}', 'id')) from ${table} where scenario_id = $1::int`,
      [fromId] as never[],
    );
  }
  await tx.unsafe('analyze copy_ids');
  for (const table of OWNED) await copyOwned(tx, table, fromId, toId);

  const stopTimeColumns = await columnsOf(tx, 'stop_times');
  const stopTimeChanged: Record<string, string> = { ...CHANGED.stop_times, trip_id: 'c.new_id' };
  await tx.unsafe(
    `insert into stop_times (${stopTimeColumns.join(', ')})
     select ${stopTimeColumns.map((column) => stopTimeChanged[column] ?? `t.${column}`).join(', ')}
     from stop_times t join copy_ids c on c.tbl = 'trips' and c.old_id = t.trip_id`,
  );

  // What the scenario has taken away, where it has closed a road or a line, and its changes.
  await tx`
    insert into scenario_removed (scenario_id, trip_id, edit_seq)
    select ${toId}, trip_id, edit_seq from scenario_removed where scenario_id = ${fromId}`;
  await tx.unsafe(
    `insert into scenario_removed_stops (scenario_id, stop_id, edit_seq)
     select $2::int, ${moved('stops', 'stop_id')}, t.edit_seq from scenario_removed_stops t where t.scenario_id = $1::int`,
    [fromId, toId] as never[],
  );
  const closureColumns = (await columnsOf(tx, 'scenario_closures')).filter((c) => c !== 'id');
  await tx.unsafe(
    `insert into scenario_closures (${closureColumns.join(', ')})
     select ${closureColumns.map((column) => (column === 'scenario_id' ? '$2::int' : `t.${column}`)).join(', ')}
     from scenario_closures t where t.scenario_id = $1::int order by t.id`,
    [fromId, toId] as never[],
  );
  await tx`
    insert into scenario_edits (scenario_id, seq, kind, summary, created_at)
    select ${toId}, seq, kind, summary, created_at from scenario_edits where scenario_id = ${fromId}`;
  const [{ n }] =
    await tx`select count(*)::int as n from scenario_edits where scenario_id = ${toId}`;
  return { ...(made as unknown as Omit<CopiedScenario, 'editCount'>), editCount: n as number };
}

export function copyRoutes(app: FastifyInstance, sql: Sql) {
  /** Copy a scenario. The body may give the copy's name; without one it is the old name and "copy". */
  app.post('/api/scenarios/:id/copy', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) throw fail(400, 'Bad scenario id');
    const given = (req.body as { name?: unknown } | null)?.name;
    if (given !== undefined && typeof given !== 'string')
      throw fail(400, 'The name of the copy must be text');
    return copyScenario(sql, id, (given ?? '').trim().slice(0, 80));
  });
}
