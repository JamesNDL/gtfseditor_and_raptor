// Renaming a set of journeys. The journeys, and the runs made from them, are untouched.
import type { FastifyInstance } from 'fastify';
import { JOURNEY_SET_NAME_LENGTH, nameOf } from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';

export function demandRenameRoutes(app: FastifyInstance, sql: Sql) {
  /** { name }: the set's new name. Answers { id, name }. */
  app.patch('/api/demand/:id', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id < 0) throw fail(400, 'id must be a whole number');
    const given = ((req.body ?? {}) as { name?: unknown }).name;
    const name = nameOf(given, JOURNEY_SET_NAME_LENGTH);
    if (!name) throw fail(400, 'Give the set of journeys a name');
    const [row] = await sql<{ id: number; name: string }[]>`
      update demand_sets set name = ${name} where id = ${id} returning id, name`;
    if (!row) throw fail(404, 'Demand set not found');
    return row;
  });
}
