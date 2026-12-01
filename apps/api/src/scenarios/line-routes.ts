// Changes to a line a scenario made that are not edits: its name (decision D44) and its colour.
import type { FastifyInstance } from 'fastify';
import { lineColour, textColourOn } from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail, int } from '../http.ts';

const NAME_LENGTH = 40;

export function lineRoutes(app: FastifyInstance, sql: Sql) {
  /**
   * Renames or recolours a line the scenario made (duplicated or drawn): { name }, { color } or
   * both. A published line keeps its name and colour. This is a plain change, as renaming a
   * scenario is: undo does not put the old name or colour back.
   */
  app.patch('/api/scenarios/:id/routes/:routeId', async (req) => {
    const params = req.params as { id: string; routeId: string };
    const body = (req.body ?? {}) as { name?: unknown; color?: unknown };
    const change: { short_name?: string; color?: string; text_color?: string } = {};
    if (body.name !== undefined) {
      const name = String(body.name ?? '')
        .trim()
        .slice(0, NAME_LENGTH);
      if (!name) throw fail(400, 'Give the line a name');
      change.short_name = name;
    }
    if (body.color !== undefined) {
      const color = lineColour(body.color);
      if (!color) throw fail(400, 'A colour is six hex digits, like #1F9BD7');
      change.color = color;
      change.text_color = textColourOn(color);
    }
    if (Object.keys(change).length === 0) throw fail(400, 'Give a name or a colour to change');
    const [row] = await sql`
      update routes set ${sql(change)}
      where id = ${int(params.routeId)} and scenario_id = ${int(params.id)}
      returning id, short_name as "shortName", color`;
    if (!row) throw fail(400, 'Only a line this scenario made can be renamed or recoloured');
    return row;
  });
}
