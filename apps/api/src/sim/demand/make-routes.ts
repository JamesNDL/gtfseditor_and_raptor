// Making a set of journeys: uploading a file, or having the router make one up.
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { boxOf } from '../areas.ts';
import { int, name } from '../request-values.ts';
import { ROUTER, router } from '../router-client.ts';
import { ensureTimetable, timetableKey } from '../timetables.ts';
import { DEMAND_DIR, checkDemand, demandColumns } from './demand-sets.ts';

export function demandMakeRoutes(
  app: FastifyInstance,
  sql: Sql,
  log: (err: unknown, message: string) => void,
) {
  /**
   * Upload a demand CSV (gzipped or not) as the body, with ?name= and ?madeBy=. The rows are checked
   * and the report comes back with the set. Whether each stop still has a service is checked when a
   * run starts, against the timetable chosen.
   */
  app.post('/api/demand', async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const type = String(req.headers['content-type'] ?? '');
    if (!req.body || typeof (req.body as Readable).pipe !== 'function') {
      throw fail(
        415,
        'Send the CSV itself as the body, with Content-Type text/csv (or application/gzip if it is gzipped)',
      );
    }
    const gz = type.startsWith('application/gzip') || query.gzip === '1';
    await mkdir(DEMAND_DIR, { recursive: true });
    const incoming = path.join(
      DEMAND_DIR,
      `incoming-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    );
    await pipeline(req.body as Readable, createWriteStream(incoming));
    const [row] = await sql`
      insert into demand_sets (name, file, state, made_by)
      values (${name(query.name, 'Uploaded journeys')}, '', 'checking', ${query.madeBy?.trim().slice(0, 80) || null}) returning id`;
    const file = `demand-${row.id}.csv${gz ? '.gz' : ''}`;
    try {
      await rename(incoming, path.join(DEMAND_DIR, file));
      await sql`update demand_sets set file = ${file} where id = ${row.id}`;
      await checkDemand(sql, row.id, file);
    } catch (err) {
      // A file that cannot be read, or no router to read it: keep nothing.
      await sql`delete from demand_sets where id = ${row.id}`;
      await rm(incoming, { force: true });
      await rm(path.join(DEMAND_DIR, file), { force: true });
      throw err;
    }
    const [made] =
      await sql`select ${demandColumns(sql)} from demand_sets d where d.id = ${row.id}`;
    return made;
  });

  /**
   * Make a demand set up (section 3.3): { name, baselineId, journeys, seed, areaId | area, withinKm,
   * focus, people, madeBy }. Answers at once; the set is 'generating' until the router has made it,
   * which first needs the published timetable loaded there.
   */
  app.post('/api/demand/generate', async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const baselineId = int(body.baselineId, 'baselineId');
    const journeys = int(body.journeys ?? 100_000, 'journeys');
    if (journeys < 1 || journeys > 5_000_000) throw fail(400, 'journeys is 1 to 5,000,000');
    const box = await boxOf(sql, body, {
      name: 'Opal area',
      south: -34.75,
      west: 150.1,
      north: -32.7,
      east: 151.85,
    });
    const key = await timetableKey(sql, baselineId, null, null);
    await router('GET', '/v1/health'); // say at once if the router is not there
    const [row] = await sql`
      insert into demand_sets (name, file, state, made_up, made_by)
      values (${name(body.name, `Made up, ${journeys.toLocaleString('en-AU')} journeys${box ? `, ${box.name ?? 'a box'}` : ''}`)}, '',
              'generating', true, ${typeof body.madeBy === 'string' ? body.madeBy.trim().slice(0, 80) || null : null}) returning id`;
    const file = `demand-${row.id}.csv.gz`;
    void (async () => {
      try {
        await ensureTimetable(key, async () => {});
        const res = await fetch(`${ROUTER}/v1/demand/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            timetable: key.id,
            journeys,
            seed: body.seed ?? 1,
            withinKm: body.withinKm ?? 25,
            focus: body.focus ?? 1,
            people: body.people ?? 1,
            area: box
              ? { south: box.south, west: box.west, north: box.north, east: box.east }
              : 'all',
          }),
        });
        if (res.status !== 200 || !res.body)
          throw new Error(
            ((await res.json().catch(() => ({}))) as any).error ??
              `The router answered ${res.status}`,
          );
        await mkdir(DEMAND_DIR, { recursive: true });
        await pipeline(
          Readable.fromWeb(res.body as never),
          createWriteStream(path.join(DEMAND_DIR, file)),
        );
        await sql`update demand_sets set file = ${file} where id = ${row.id}`;
        await checkDemand(sql, row.id, file);
      } catch (err) {
        log(err, `making up demand set ${row.id} failed`);
        await rm(path.join(DEMAND_DIR, file), { force: true }).catch(() => {});
        await sql`update demand_sets set state = 'failed', error = ${err instanceof Error ? err.message : String(err)} where id = ${row.id}`;
      }
    })();
    const [made] =
      await sql`select ${demandColumns(sql)} from demand_sets d where d.id = ${row.id}`;
    return made;
  });
}
