// Changes to a line a scenario made that are not edits: its name (decision D44).
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail, int } from '../http.ts';

const NAME_LENGTH = 40;

export function lineRoutes(app: FastifyInstance, sql: Sql) {
  /**
   * Renames a line the scenario made (duplicated or drawn). A published line keeps its name.
   * This is a plain change, as renaming a scenario is: undo does not put the old name back.
   */
  app.patch('/api/scenarios/:id/routes/:routeId', async (req) => {
    const params = req.params as { id: string; routeId: string };
    const name = String((req.body as { name?: unknown } | null)?.name ?? '')
      .trim()
      .slice(0, NAME_LENGTH);
    if (!name) throw fail(400, 'Give the line a name');
    const [row] = await sql`
      update routes set short_name = ${name}
      where id = ${int(params.routeId)} and scenario_id = ${int(params.id)}
      returning id, short_name as "shortName"`;
    if (!row) throw fail(400, 'Only a line this scenario made can be renamed');
    return row;
  });
}
