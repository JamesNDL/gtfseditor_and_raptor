// Bringing a day in from the screen: uploading a GTFS zip, and importing a day from it or from the
// latest TfNSW feed. The import itself runs in the background (import-job.ts).
import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { fail } from '../http.ts';
import { currentJob, startImport } from './import-job.ts';
import { importCommand, uploadName } from './import-request.ts';

const FEEDS_DIR = path.resolve(import.meta.dirname, '../../../../data/feeds');
/** Uploaded zips. Set apart for tests by FEED_UPLOADS_DIR. */
const UPLOADS_DIR = process.env.FEED_UPLOADS_DIR ?? path.join(FEEDS_DIR, 'uploads');

/** Whether a file starts as a zip does ("PK"). */
async function looksLikeZip(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  } finally {
    await handle.close();
  }
}

async function uploads() {
  const names = await readdir(UPLOADS_DIR).catch(() => [] as string[]);
  const found = await Promise.all(
    names
      .filter((n) => n.endsWith('.zip'))
      .map(async (name) => {
        const info = await stat(path.join(UPLOADS_DIR, name));
        return { name, bytes: info.size, uploadedAt: info.mtime.toISOString() };
      }),
  );
  return found.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function registerFeedRoutes(app: FastifyInstance) {
  // A zip arrives as the file itself; hand the stream on untouched.
  app.addContentTypeParser('application/zip', (_req, payload, done) => done(null, payload));

  /** What a day can be imported from, and the import that is running or last ran. */
  app.get('/api/feeds', async () => ({
    tfnsw: { keySet: !!process.env.API_KEY },
    uploads: await uploads(),
    job: currentJob(),
  }));

  /** Upload a GTFS zip as the body (Content-Type application/zip), with ?name= its own name. */
  app.post('/api/feeds/upload', async (req) => {
    const body = req.body as Readable | undefined;
    if (!body || typeof body.pipe !== 'function')
      throw fail(415, 'Send the zip itself as the body, with Content-Type application/zip');
    await mkdir(UPLOADS_DIR, { recursive: true });
    const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    const name = uploadName(String((req.query as { name?: string }).name ?? ''), stamp);
    const incoming = path.join(UPLOADS_DIR, `incoming-${stamp}`);
    await pipeline(body, createWriteStream(incoming));
    if (!(await looksLikeZip(incoming))) {
      await rm(incoming, { force: true });
      throw fail(400, 'That file is not a zip. A GTFS feed is a zip of text files');
    }
    await rename(incoming, path.join(UPLOADS_DIR, name));
    const info = await stat(path.join(UPLOADS_DIR, name));
    return { name, bytes: info.size, uploadedAt: info.mtime.toISOString() };
  });

  /**
   * Start importing a day: `{ source: 'tfnsw' | 'upload', upload?, date? }`, the date as
   * YYYY-MM-DD. Answers at once with the job; GET /api/feeds says how it is going.
   */
  app.post('/api/feeds/import', async (req) => {
    const request = (req.body ?? {}) as { source?: unknown; upload?: unknown; date?: unknown };
    let command;
    try {
      command = importCommand(request, UPLOADS_DIR, process.env);
    } catch (err) {
      throw fail(400, (err as Error).message);
    }
    const feedPath = command.env.FEED_PATH;
    if (feedPath && !(await stat(feedPath).catch(() => null)))
      throw fail(400, 'That uploaded zip is no longer there');
    if (currentJob()?.state === 'running')
      throw fail(409, 'A day is being imported already. Wait for it to finish');
    const day = command.dates[0] ? `the day ${request.date}` : 'the first Tuesday it covers';
    const from = feedPath ? `the uploaded zip ${request.upload}` : 'the latest TfNSW feed';
    return startImport(command, `${day}, from ${from}`);
  });
}
