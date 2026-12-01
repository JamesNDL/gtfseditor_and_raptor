// Sets of journeys (demand sets): where their files are kept, the columns every answer about a
// set carries, and the router's check of a file.
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { ROUTER, ROUTER_DOWN } from '../router-client.ts';

/** Demand files, outside git. */
export const DEMAND_DIR =
  process.env.SIM_DEMAND_DIR ?? path.resolve(import.meta.dirname, '../../../../../data/sim/demand');

// A set counts as made up if the editor made it, or if the router's check found that every user
// id has the form the generator writes (u0000001 ...): a made-up file that was uploaded.
export const madeUp = (sql: Sql) =>
  sql`(d.made_up or coalesce((d.report->>'madeUpIds')::boolean, false))`;
export const demandColumns = (sql: Sql) => sql`
    d.id, d.name, d.state, d.error, ${madeUp(sql)} as "madeUp", d.row_count as "rows", d.people, d.users, d.earliest, d.latest,
    d.report, d.made_by as "madeBy", d.created_at as "createdAt",
    (select count(*)::int from sim_runs r where r.demand_set_id = d.id) as runs`;

/** Has the router read the file, and records what it made of it. */
export async function checkDemand(sql: Sql, id: number, file: string) {
  const full = path.join(DEMAND_DIR, file);
  let res: Response;
  try {
    res = await fetch(`${ROUTER}/v1/demand/check`, {
      method: 'POST',
      headers: { 'content-type': file.endsWith('.gz') ? 'application/gzip' : 'text/csv' },
      body: Readable.toWeb(createReadStream(full)) as never,
      duplex: 'half',
    } as never);
  } catch {
    throw fail(503, ROUTER_DOWN);
  }
  const body = (await res.json().catch(() => ({}))) as any;
  if (res.status !== 200)
    throw fail(400, body.error ?? `The router could not read the file (${res.status})`);
  const { stops, ...report } = body;
  await sql`
      update demand_sets set state = 'ready', error = null, row_count = ${body.rows}, people = ${body.people}, users = ${body.users},
        earliest = ${body.rows ? body.earliest : null}, latest = ${body.rows ? body.latest : null},
        report = ${sql.json(report)}, stop_counts = ${sql.json(stops ?? {})}
      where id = ${id}`;
}
