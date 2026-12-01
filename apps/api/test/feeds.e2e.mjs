// End-to-end check of bringing a day in from the screen: a GTFS zip is uploaded and a day of it
// imported in the background, with its progress read back. Run last by `npm run test:e2e:fixture`,
// against the small test feed, as it adds a day to the database.
// Usage: node apps/api/test/feeds.e2e.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';

const API = process.env.API ?? 'http://localhost:3001';
const FEED = path.resolve('packages/gtfs/test/fixtures/mini-feed');
const step = (name) => console.log(`ok  ${name}`);
const call = async (method, p, body, headers) => {
  const res = await fetch(API + p, {
    method,
    headers: headers ?? (body ? { 'content-type': 'application/json' } : {}),
    body: body === undefined ? undefined : headers ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits for the import that is running to end, and gives the job as it ended. */
const ended = async () => {
  for (let i = 0; i < 240; i++) {
    const { body } = await call('GET', '/api/feeds');
    if (body.job && body.job.state !== 'running') return body.job;
    await sleep(500);
  }
  throw new Error('the import did not end within two minutes');
};

/** The test feed as a zip, in memory. */
const zipped = await new Promise((resolve, reject) => {
  const zip = new yazl.ZipFile();
  for (const name of readdirSync(FEED)) zip.addFile(path.join(FEED, name), name);
  const chunks = [];
  zip.outputStream.on('data', (c) => chunks.push(c));
  zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
  zip.outputStream.on('error', reject);
  zip.end();
});

// A day the feed covers that is not loaded yet: the day after one that is.
const daysBefore = (await call('GET', '/api/baselines')).body;
const calendar = readFileSync(path.join(FEED, 'calendar.txt'), 'utf8').trim().split(/\r?\n/);
const cols = calendar[0].split(',');
const lastDay = Math.max(
  ...calendar.slice(1).map((l) => Number(l.split(',')[cols.indexOf('end_date')])),
);
const loaded = new Set(daysBefore.map((b) => b.serviceDate));
let date = null;
for (let d = new Date(`${daysBefore[0].serviceDate}T00:00:00Z`), i = 0; i < 14 && !date; i++) {
  d.setUTCDate(d.getUTCDate() + 1);
  const iso = d.toISOString().slice(0, 10);
  if (!loaded.has(iso) && Number(iso.replaceAll('-', '')) <= lastDay) date = iso;
}
assert.ok(date, 'the test feed covers a day that is not loaded yet');

const start = await call('GET', '/api/feeds');
assert.equal(start.status, 200);
assert.equal(start.body.job, null, 'nothing is being imported to begin with');
assert.deepEqual(start.body.uploads, []);
assert.equal(typeof start.body.tfnsw.keySet, 'boolean');

for (const [bad, why] of [
  [{}, 'no source'],
  [{ source: 'ftp' }, 'a source that is not known'],
  [{ source: 'upload' }, 'an upload that is not named'],
  [{ source: 'upload', upload: '../x.zip' }, 'an upload outside the folder'],
  [{ source: 'upload', upload: 'nothing-here.zip' }, 'an upload that is not there'],
  [{ source: 'upload', upload: 'x.zip', date: '2026-02-30' }, 'a date that is not a day'],
]) {
  assert.equal((await call('POST', '/api/feeds/import', bad)).status, 400, `${why} is refused`);
}
assert.equal(
  (
    await call('POST', '/api/feeds/upload?name=notes.zip', 'this is not a zip', {
      'content-type': 'application/zip',
    })
  ).status,
  400,
  'a file that is not a zip is refused',
);
assert.deepEqual((await call('GET', '/api/feeds')).body.uploads, [], 'and nothing of it is kept');
step('bad requests to import or upload are refused');

const up = await call('POST', '/api/feeds/upload?name=Mini%20Feed.zip', zipped, {
  'content-type': 'application/zip',
});
assert.equal(up.status, 200, JSON.stringify(up.body));
assert.match(up.body.name, /^Mini-Feed-[a-z0-9]+\.zip$/);
assert.equal(up.body.bytes, zipped.length);
assert.deepEqual(
  (await call('GET', '/api/feeds')).body.uploads.map((u) => u.name),
  [up.body.name],
);
step(`a GTFS zip is uploaded and listed: ${up.body.name}`);

const begun = await call('POST', '/api/feeds/import', {
  source: 'upload',
  upload: up.body.name,
  date,
});
assert.equal(begun.status, 200, JSON.stringify(begun.body));
assert.equal(begun.body.state, 'running');
assert.equal(
  (await call('POST', '/api/feeds/import', { source: 'upload', upload: up.body.name, date }))
    .status,
  409,
  'one import at a time',
);
const done = await ended();
assert.equal(done.state, 'done', done.log.join('\n'));
assert.ok(
  done.log.some((l) => /Baseline \d+ ready/.test(l)),
  'the progress says the day is ready',
);
const daysAfter = (await call('GET', '/api/baselines')).body;
assert.equal(daysAfter.length, daysBefore.length + 1);
const added = daysAfter.find((b) => b.serviceDate === date);
assert.ok(added, 'the new day is in the list of days');
assert.ok(added.stats.trips > 0);
assert.ok(
  (await call('GET', `/api/baselines/${added.id}/routes`)).body.length > 0,
  'and its lines can be read',
);
step(
  `a day of the uploaded feed is imported in the background: ${added.label}, ${added.stats.trips} trips`,
);

// A day that has a scenario is not replaced from the screen: the import ends refused.
const scenario = await call('POST', '/api/scenarios', { baselineId: added.id, name: 'feeds e2e' });
assert.equal(scenario.status, 200);
const again = await call('POST', '/api/feeds/import', {
  source: 'upload',
  upload: up.body.name,
  date,
});
assert.equal(again.status, 200, JSON.stringify(again.body));
const refused = await ended();
assert.equal(refused.state, 'failed');
assert.ok(
  refused.log.some((l) => /scenario/i.test(l)),
  `the reason is given: ${refused.log.join(' | ')}`,
);
assert.ok(
  (await call('GET', '/api/scenarios?baseline=' + added.id)).body.some(
    (s) => s.id === scenario.body.id,
  ),
  'and the scenario is still there',
);
await call('DELETE', `/api/scenarios/${scenario.body.id}`);
step('a day that has a scenario is not replaced: the import ends refused, with the reason');

console.log('\nAll feed checks passed.');
