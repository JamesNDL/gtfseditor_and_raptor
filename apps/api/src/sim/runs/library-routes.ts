// The library of runs: listing, renaming and moving, stopping and removing, archiving and
// restoring, and downloading a run's files.
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { int, name, optionalInt } from '../request-values.ts';
import { ROUTER, ROUTER_DOWN, router } from '../router-client.ts';
import { stopping } from './drive.ts';
import { oneRun, runs } from './library.ts';
import { RESULT_TABLES, countResults, dropResults, importResults } from './results-import.ts';
import { ACTIVE } from './run-states.ts';

export function runLibraryRoutes(app: FastifyInstance, sql: Sql) {
  /** The library: ?baseline=, ?scenario=, ?folder= (0 for unfiled), ?kind=, ?q= (in the name), ?madeBy=. */
  app.get('/api/sim-runs', async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const folder = optionalInt(query.folder, 'folder');
    return runs(
      sql,
      sql`true
      ${query.baseline ? sql`and r.baseline_id = ${int(query.baseline, 'baseline')}` : sql``}
      ${query.scenario ? sql`and r.scenario_id = ${int(query.scenario, 'scenario')}` : sql``}
      ${folder === null ? sql`` : folder === 0 ? sql`and r.folder_id is null` : sql`and r.folder_id = ${folder}`}
      ${query.kind ? sql`and r.kind = ${query.kind}` : sql``}
      ${query.q ? sql`and r.name ilike ${'%' + query.q.replace(/[%_\\]/g, (c) => '\\' + c) + '%'}` : sql``}
      ${query.madeBy ? sql`and r.made_by = ${query.madeBy}` : sql``}`,
    );
  });

  app.get('/api/sim-runs/:id', async (req) =>
    oneRun(sql, int((req.params as { id: string }).id, 'id')),
  );

  /** Rename a run or move it to another folder (null for unfiled). */
  app.patch('/api/sim-runs/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const current = await oneRun(sql, id);
    let folderId = current.folderId;
    if ('folderId' in body) {
      folderId = optionalInt(body.folderId, 'folderId');
      if (
        folderId !== null &&
        !(await sql`select 1 from sim_folders where id = ${folderId}`).length
      )
        throw fail(404, 'Folder not found');
    }
    await sql`update sim_runs set name = ${name(body.name, current.name)}, folder_id = ${folderId} where id = ${id}`;
    return oneRun(sql, id);
  });

  /**
   * Stop a run that is going, or remove one that has ended: its rows here and its files on the
   * router. A BAU run that scenario runs were made against is not removed unless ?force=true; they
   * stay viewable but lose their against-BAU link.
   */
  app.delete('/api/sim-runs/:id', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const run = await oneRun(sql, id);
    if (ACTIVE.includes(run.state)) {
      stopping.add(id);
      const [row] = await sql`select router_run_id from sim_runs where id = ${id}`;
      if (row.router_run_id)
        await router('DELETE', `/v1/simulations/${row.router_run_id}`).catch(() => {});
      return { ok: true, stopping: true };
    }
    const dependents = run.scenarioRuns + run.capacityRuns;
    if (dependents && (req.query as Record<string, string | undefined>).force !== 'true') {
      throw fail(
        409,
        `${dependents} other run${dependents === 1 ? ' was' : 's were'} made from this one. ${
          run.scenarioRuns
            ? 'Its scenario runs would stay viewable but lose what they are compared with. '
            : ''
        }Add ?force=true to remove it anyway.`,
      );
    }
    await dropResults(sql, id, RESULT_TABLES);
    const [row] = await sql`delete from sim_runs where id = ${id} returning router_run_id`;
    // Its files on the router go too. A router that is not running keeps them until it is told again.
    if (row?.router_run_id) {
      await router('DELETE', `/v1/simulations/${row.router_run_id}?force=true`).catch(() => {});
    }
    return { ok: true };
  });

  /**
   * Archive: the journeys and legs leave the database and stay as files on the router. The loads
   * on trips and the figures at stops stay, so the run still opens and compares in total.
   */
  app.post('/api/sim-runs/:id/archive', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const run = await oneRun(sql, id);
    if (run.state !== 'done') throw fail(409, 'Only a finished run can be archived');
    await dropResults(sql, id, ['sim_journeys', 'sim_legs']);
    await sql`update sim_runs set archived = true, result_rows = ${await countResults(sql, id)} where id = ${id}`;
    return oneRun(sql, id);
  });

  /** Restore an archived run's journeys and legs from its files. */
  app.post('/api/sim-runs/:id/restore', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const run = await oneRun(sql, id);
    if (!run.archived) return run;
    const [row] = await sql`select id, baseline_id, router_run_id from sim_runs where id = ${id}`;
    if (row.baseline_id === null)
      throw fail(409, 'The published day this run was made on has been removed');
    try {
      await importResults(sql, row as never, ['sim_journeys', 'sim_legs']);
    } catch (err) {
      await dropResults(sql, id, ['sim_journeys', 'sim_legs']);
      throw fail(502, err instanceof Error ? err.message : String(err));
    }
    await sql`update sim_runs set archived = false, result_rows = ${await countResults(sql, id)} where id = ${id}`;
    return oneRun(sql, id);
  });

  /** One result file, as the router wrote it: the download. */
  app.get('/api/sim-runs/:id/files/:file', async (req, reply) => {
    const { id, file } = req.params as { id: string; file: string };
    const [row] =
      await sql`select router_run_id from sim_runs where id = ${int(id, 'id')} and state = 'done'`;
    if (!row) throw fail(404, 'Run not found, or not finished');
    let res: Response;
    try {
      res = await fetch(
        `${ROUTER}/v1/simulations/${row.router_run_id}/files/${encodeURIComponent(file)}`,
      );
    } catch {
      throw fail(503, ROUTER_DOWN);
    }
    if (res.status !== 200 || !res.body) throw fail(404, 'The run has no such file');
    reply.header('content-type', res.headers.get('content-type') ?? 'application/octet-stream');
    reply.header(
      'content-disposition',
      `attachment; filename="run-${Number(id)}-${file.replace(/[^A-Za-z0-9._-]/g, '')}"`,
    );
    return reply.send(Readable.fromWeb(res.body as never));
  });
}
