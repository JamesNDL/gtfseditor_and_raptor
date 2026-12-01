// The routes for sets of journeys (demand sets), and removing one.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { demandRenameRoutes } from '../demand-rename.ts';
import { int } from '../request-values.ts';
import { DEMAND_DIR } from './demand-sets.ts';
import { demandMakeRoutes } from './make-routes.ts';
import { demandReadRoutes } from './read-routes.ts';

export function demandRoutes(
  app: FastifyInstance,
  sql: Sql,
  log: (err: unknown, message: string) => void,
) {
  demandMakeRoutes(app, sql, log);
  demandReadRoutes(app, sql, log);
  demandRenameRoutes(app, sql);

  app.delete('/api/demand/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const [row] = await sql`select file from demand_sets where id = ${id}`;
    if (!row) throw fail(404, 'Demand set not found');
    const runs = await sql`select name from sim_runs where demand_set_id = ${id} order by id`;
    if (runs.length && (req.query as Record<string, string | undefined>).force !== 'true') {
      throw fail(
        409,
        `${runs.length} run${runs.length === 1 ? ' uses' : 's use'} these journeys (${runs
          .slice(0, 3)
          .map((r) => r.name)
          .join(
            ', ',
          )}${runs.length > 3 ? ', ...' : ''}). The runs keep their results, but no new BAU run can be made from them. Add ?force=true to remove the set anyway.`,
      );
    }
    await sql`delete from demand_sets where id = ${id}`;
    if (row.file) await rm(path.join(DEMAND_DIR, row.file), { force: true });
    return { ok: true };
  });
}
