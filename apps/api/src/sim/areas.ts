// Areas: the box a run or a made-up set of journeys is kept to, and the saved ones.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import { int } from './request-values.ts';
import type { Box } from './timetables.ts';

const areaColumns = (sql: Sql) => sql`id, name, south, west, north, east, provided`;

/** The box a request names: a saved area by `areaId`, a box given as `area`, or neither. */
export async function boxOf(
  sql: Sql,
  body: Record<string, unknown>,
  otherwise: Box | null = null,
): Promise<Box | null> {
  if (body.areaId !== undefined && body.areaId !== null && body.areaId !== '') {
    const [area] =
      await sql`select ${areaColumns(sql)} from sim_areas where id = ${int(body.areaId, 'areaId')}`;
    if (!area) throw fail(404, 'Area not found');
    return {
      name: area.name,
      south: area.south,
      west: area.west,
      north: area.north,
      east: area.east,
    };
  }
  if (body.area === 'all' || body.area === null) return null;
  if (body.area === undefined) return otherwise;
  return readBox(body.area as Record<string, unknown>);
}

export function readBox(given: Record<string, unknown>): Box {
  const [south, west, north, east] = ['south', 'west', 'north', 'east'].map((side) =>
    Number(given?.[side]),
  );
  if (
    ![south, west, north, east].every(Number.isFinite) ||
    !(south < north) ||
    !(west < east) ||
    south < -90 ||
    north > 90 ||
    west < -180 ||
    east > 180
  ) {
    throw fail(
      400,
      'An area needs south, west, north and east, with south below north and west below east',
    );
  }
  return {
    name:
      typeof given.name === 'string' && given.name.trim() ? given.name.trim().slice(0, 80) : null,
    south,
    west,
    north,
    east,
  };
}

export function areaRoutes(app: FastifyInstance, sql: Sql) {
  app.get(
    '/api/sim-areas',
    async () => sql`select ${areaColumns(sql)} from sim_areas order by provided desc, name`,
  );

  app.post('/api/sim-areas', async (req) => {
    const box = readBox((req.body ?? {}) as Record<string, unknown>);
    if (!box.name) throw fail(400, 'Give the area a name');
    const [taken] = await sql`select 1 from sim_areas where name = ${box.name}`;
    if (taken) throw fail(409, `There is already an area called ${box.name}`);
    const [row] = await sql`
      insert into sim_areas (name, south, west, north, east) values (${box.name}, ${box.south}, ${box.west}, ${box.north}, ${box.east})
      returning ${areaColumns(sql)}`;
    return row;
  });

  app.delete('/api/sim-areas/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const [area] = await sql`select provided from sim_areas where id = ${id}`;
    if (!area) throw fail(404, 'Area not found');
    if (area.provided) throw fail(400, 'The areas the editor comes with cannot be removed');
    await sql`delete from sim_areas where id = ${id}`; // runs keep their own copy of the box
    return { ok: true };
  });
}
