// The folders of the library of runs.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import { int, name, optionalInt } from './request-values.ts';

export function folderRoutes(app: FastifyInstance, sql: Sql) {
  const folderColumns = sql`
    f.id, f.name, f.parent_id as "parentId", (select count(*)::int from sim_runs r where r.folder_id = f.id) as runs`;

  async function folderParent(value: unknown, self: number | null) {
    const parent = optionalInt(value, 'parentId');
    if (parent === null) return null;
    // A folder cannot go inside itself or anything under it.
    const chain = await sql`
      with recursive up as (
        select id, parent_id from sim_folders where id = ${parent}
        union all select f.id, f.parent_id from sim_folders f join up on f.id = up.parent_id)
      select id from up`;
    if (!chain.length) throw fail(404, 'Folder not found');
    if (self !== null && chain.some((f) => f.id === self))
      throw fail(400, 'A folder cannot be moved inside itself');
    return parent;
  }

  app.get(
    '/api/sim-folders',
    async () => sql`select ${folderColumns} from sim_folders f order by f.name, f.id`,
  );

  app.post('/api/sim-folders', async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const folder = name(body.name, '');
    if (!folder) throw fail(400, 'Give the folder a name');
    const [row] = await sql`
      insert into sim_folders (name, parent_id) values (${folder}, ${await folderParent(body.parentId, null)}) returning id`;
    return (await sql`select ${folderColumns} from sim_folders f where f.id = ${row.id}`)[0];
  });

  app.patch('/api/sim-folders/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const [current] = await sql`select name, parent_id from sim_folders where id = ${id}`;
    if (!current) throw fail(404, 'Folder not found');
    const parent = 'parentId' in body ? await folderParent(body.parentId, id) : current.parent_id;
    await sql`update sim_folders set name = ${name(body.name, current.name)}, parent_id = ${parent} where id = ${id}`;
    return (await sql`select ${folderColumns} from sim_folders f where f.id = ${id}`)[0];
  });

  app.delete('/api/sim-folders/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const [folder] = await sql`
      select (select count(*)::int from sim_runs where folder_id = f.id) as runs,
             (select count(*)::int from sim_folders c where c.parent_id = f.id) as folders
      from sim_folders f where f.id = ${id}`;
    if (!folder) throw fail(404, 'Folder not found');
    if (folder.runs || folder.folders)
      throw fail(409, 'Only an empty folder can be removed; move what is in it first');
    await sql`delete from sim_folders where id = ${id}`;
    return { ok: true };
  });
}
