// Drives the results window's "How full" tab in a headless browser, on a throwaway stack of its
// own: a database (gtfs_t26_hf) holding the small test feed and two simulation runs made by hand
// (apps/api/test/how-full-seed.mjs: the fixture cannot run the simulator), the fake router, an
// API on 3141 and a web app on 5203. Nothing of the owner's is touched, and it cleans up after
// (also on Ctrl+C). It opens the tab, sorts and narrows the lines, opens a line's grid, changes
// each switch, reads squares with the pointer and the arrow keys, and shows a station on the map.
// Usage: npm run test:how-full   (needs only the database container: npm run db:up, and
// Microsoft Edge or Chrome). Screenshots go to data/ui-test/how-full, or the folder in OUT.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { startFakeRouter } from '../../api/test/fake-router.mjs';
import { seedHowFullRuns } from '../../api/test/how-full-seed.mjs';
import {
  checkDatabaseName,
  checkFree,
  runScript,
  startServer,
  stopServer,
  waitUntil,
} from './access-stack.mjs';
import { createDriver } from './ui-driver.mjs';
import { pageHelpers } from './ui-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PG = 'postgres://gtfs:gtfs@localhost:5433';
const DB = 'gtfs_t26_hf';
const API_PORT = 3141;
const WEB_PORT = 5203;
const API = `http://localhost:${API_PORT}`;
const APP = `http://localhost:${WEB_PORT}`;
const OUT = path.resolve(process.env.OUT ?? path.join(ROOT, 'data/ui-test/how-full'));
checkDatabaseName(DB);

const BROWSER = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
assert.ok(BROWSER, 'No browser found; set BROWSER_PATH');

const started = Date.now();
const say = (words) =>
  console.log(`[how full ${((Date.now() - started) / 1000).toFixed(0)}s] ${words}`);

const admin = postgres(`${PG}/postgres`, { max: 1, onnotice: () => {} });
let tmp = null;
let fake = null;
let api = null;
let web = null;
let browser = null;
let code = 1;
let cleaning = null;

function cleanUp() {
  cleaning ??= (async () => {
    browser?.kill();
    await stopServer(web, WEB_PORT);
    await stopServer(api, API_PORT);
    await fake?.stop();
    await admin.unsafe(`drop database if exists ${DB} with (force)`).catch((err) => {
      code = 1;
      console.error(`could not drop ${DB}: ${err.message}`);
    });
    if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => {});
    await admin.end();
  })();
  return cleaning;
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    say(`stopped (${signal}); cleaning up`);
    await cleanUp();
    process.exit(1);
  });
}

/** The check itself, once the stack and the browser are up. */
async function check(driver) {
  const { sleep, js, waitFor, mouse, click, key, text, shot, step, problems, inApp, choose, fill } =
    driver;

  const sql = postgres(`${PG}/${DB}`, { max: 1, onnotice: () => {} });
  const { run, line } = await seedHowFullRuns(sql);
  await sql.end();

  const rows = (part) => `document.querySelectorAll('.how-full-${part} tbody tr').length`;
  const readout = () => text('.how-full-readout');
  const canvases = () => js(`document.querySelectorAll('.how-full-canvas canvas').length`);
  /** How many pixels of the first grid are painted, and how wide it is. */
  const painted = () =>
    js(`(() => {
      const c = document.querySelector('.how-full-canvas canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return { n, width: c.width };
    })()`);
  const chip = (label) => click('.how-full-controls .chips button', label);

  // Open the app with the results window on the made-up run, full screen, at the new tab.
  await driver.goTo(APP);
  await waitFor(
    inApp('return s.baselineId !== null && s.routes.size > 0'),
    'the app to load',
    60000,
  );
  await js(
    inApp(
      `const m = await find('sim/sim-api.ts'); await m.refreshRuns(); s.set({ simRunId: ${run}, simResults: { ...s.simResults, open: true, full: true } }); return true;`,
    ),
  );
  await click('.results .tabs button', 'How full');
  await waitFor(`${rows('lines')} > 0 && ${rows('stops')} > 0`, 'the lines and the stops');

  // Part A: the busy line is first, with a bar for each run and what it was.
  const first = await text('.how-full-lines tbody tr');
  assert.ok(first.startsWith(line.name), `the fullest line is first: ${first}`);
  assert.match(first, /, was \d/, 'what it was in the other run');
  assert.equal(
    await js(
      `document.querySelectorAll('.how-full-lines tbody tr')[0].querySelectorAll('.how-full-bar').length`,
    ),
    2,
  );
  assert.match(await text('.how-full-lines'), /placeholder/, 'the note on capacities (FR-20)');
  const network = await text('.how-full-all .how-full-words');
  assert.match(
    network,
    /^Across the network, passengers were left behind by a full vehicle [\d,]+ times/,
  );
  assert.match(
    network,
    /more than in the other run \(0\)/,
    'against a run with nobody left behind',
  );
  assert.ok((await js(`document.querySelectorAll('.how-full-all .how-full-tile').length`)) >= 6);
  await shot('lines-and-stops');
  step('the tab lists the lines, fullest first, this run beside the other (FR-1 to FR-3)');

  await choose('.how-full-lines select', 'By name');
  await sleep(200);
  const names = await js(
    `[...document.querySelectorAll('.how-full-lines tbody tr .badge')].map((b) => b.textContent)`,
  );
  assert.deepEqual(
    names,
    [...names].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })),
    'in name order',
  );
  await fill('.how-full-lines input', line.name);
  await waitFor(`${rows('lines')} < ${names.length}`, 'the list to narrow');
  step('the list sorts by name and narrows by name (FR-4)');

  // Part B: Enter on a row opens its grid.
  await js(`document.querySelector('.how-full-lines tbody tr').focus()`);
  await key('Enter', 'Enter', 0, 13);
  await waitFor(`!!document.querySelector('.how-full-canvas canvas')`, 'the grid');
  await sleep(300);
  const quarter = await painted();
  assert.ok(quarter.n > 500, `the grid is drawn (${quarter.n} pixels)`);
  assert.match(await text('.how-full-line'), /trips? with anyone aboard, \d+ full or over/);
  assert.match(await text('.how-full-key'), /over 100%.*left behind/s, 'the key');
  assert.match(
    await text('.how-full-line .how-full-words'),
    /^On the 389, passengers were left behind/,
  );
  await shot('grid-this-run');
  step('Enter on a line opens its grid, with its figures and the key (FR-5, FR-10, FR-16)');

  // A square in words: with the pointer, then with the arrow keys.
  const box = await js(`(() => {
    const r = document.querySelector('.how-full-canvas canvas').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  })()`);
  let said = '';
  for (let x = box.x + 8; x < box.x + Math.min(box.w, 900) && !/left behind/.test(said); x += 16) {
    await mouse('mouseMoved', x, box.y + 30, { buttons: 0 });
    await sleep(30);
    said = await readout();
  }
  assert.match(said, /This run: \d+ departure.*Other run: /s, `a square in words: ${said}`);
  assert.match(said, /\d\d:\d\d to \d\d:\d\d/, 'with its time slot');
  await shot('grid-square');
  await js(`document.querySelector('.how-full-scroll').focus()`);
  await key('ArrowDown', 'ArrowDown', 0, 40);
  await key('ArrowRight', 'ArrowRight', 0, 39);
  await sleep(100);
  const moved = await readout();
  assert.notEqual(moved, said, 'the arrow keys move to another square');
  assert.equal(await js(`document.querySelectorAll('.how-full-names li.on').length`), 1);
  step('a square is put into words under the pointer and with the arrow keys (FR-14, NFR-2)');

  // Both runs, one above the other, and the change between them.
  await chip('Both');
  await waitFor(`document.querySelectorAll('.how-full-canvas canvas').length === 2`, 'two grids');
  const widths = await js(
    `[...document.querySelectorAll('.how-full-canvas canvas')].map((c) => c.width)`,
  );
  assert.equal(widths[0], widths[1], 'their columns line up');
  await shot('grid-both');
  await chip('Change');
  await waitFor(
    `/Fuller/.test(document.querySelector('.how-full-key')?.textContent ?? '')`,
    'the key of the change',
  );
  assert.equal(await canvases(), 1);
  await sleep(200);
  assert.ok((await painted()).n > 500, 'the change is drawn');
  await shot('grid-change');
  step('Both lines the two runs up; Change has its own key (FR-11, FR-12)');

  // Every trip is one run's: choosing it from Change shows this run alone and says why, and
  // choosing Change again goes back to 15 minutes.
  await choose('.how-full-controls select', 'every trip');
  await sleep(300);
  assert.match(
    await text('.how-full-line'),
    /Every trip of this run alone/,
    'the note (AC-FR-12.2)',
  );
  const pressed = await js(
    `[...document.querySelectorAll('.how-full-controls .chips button[aria-pressed="true"]')].map((b) => b.textContent)`,
  );
  assert.ok(pressed.includes('This run'), `this run alone is shown: ${pressed}`);
  const byTrip = await painted();
  assert.notEqual(byTrip.width, quarter.width, 'a column for each trip');
  await chip('Change');
  await sleep(300);
  assert.equal((await painted()).width, quarter.width, 'Change goes back to 15 minutes');
  assert.doesNotMatch(await text('.how-full-line'), /Every trip of/);
  await choose('.how-full-controls select', 'every trip');
  await sleep(300);
  await mouse('mouseMoved', box.x + 20, box.y + 30, { buttons: 0 });
  await sleep(100);
  assert.match(await readout(), /the trip that set out at \d\d:\d\d/);
  await shot('grid-every-trip');
  await choose('.how-full-controls select', 'an hour');
  await sleep(200);
  await choose('.how-full-controls select', 'all its departures together');
  await sleep(200);
  assert.ok((await painted()).width < quarter.width, 'fewer, wider columns by the hour');
  step(
    'columns can be every trip, or slots of a width; a square its fullest or all together (FR-8, FR-9)',
  );

  // The other direction, and the light version.
  const before = await text('.how-full-names');
  await js(
    `document.querySelectorAll('.how-full-controls [aria-label="Direction"] button')[1].click()`,
  );
  await waitFor(
    `document.querySelector('.how-full-names')?.textContent !== ${JSON.stringify(before)}`,
    'the other direction',
  );
  await choose('.how-full-controls select', '15 minutes');
  await js(inApp(`s.set({ theme: 'light' }); return true;`));
  await sleep(400);
  await shot('grid-light');
  await js(inApp(`s.set({ theme: 'dark' }); return true;`));
  step('the direction switches, and the grid reads in the light version (FR-6)');

  // Back to the list as it was left, then a station on the map.
  await click('.how-full-head .button', 'All lines');
  await waitFor(`!document.querySelector('.how-full-canvas canvas')`, 'the list again');
  assert.equal(await js(`document.querySelector('.how-full-lines input').value`), line.name);
  assert.equal(await js(`document.querySelector('.how-full-lines select').value`), 'name');
  step('back at the list, it is as it was left (AC-FR-5.1)');

  // Part E: a station of the busy line, found by name, in the two hours round 08:00.
  const station = await text('.how-full-stops tbody tr td');
  await choose('.results-bar select', 'Between two times');
  await waitFor(
    `document.querySelectorAll('.results-bar input[type=time]').length === 2`,
    'the two times',
  );
  await js(
    inApp(`s.set({ simResults: { ...s.simResults, range: [25200, 32400] } }); return true;`),
  );
  await waitFor(
    `/between 07:00 and 09:00/.test(document.querySelector('.how-full-all .how-full-words')?.textContent ?? '')`,
    'the measures of those hours',
  );
  assert.match(await text('.results-head'), /between 07:00 and 09:00 only/);
  await fill('.how-full-find', station.split(' ').slice(0, 2).join(' '));
  await waitFor(
    `/Stops by name/.test(document.querySelector('.how-full-stops h3')?.textContent ?? '')`,
    'the stops found',
  );
  await shot('measures-and-find');
  step('any two times can be chosen, and a stop found by name (FR-25, FR-30)');

  await click('.how-full-stops tbody tr td', station);
  await waitFor(
    `!!document.querySelector('.how-full-line .how-full-canvas canvas') && !!document.querySelector('.how-full-line .how-full-words')`,
    'the station',
  );
  const leaving = await text('.how-full-line .how-full-words');
  assert.match(leaving, /^Leaving .* between 07:00 and 09:00, passengers were left behind/);
  assert.match(leaving, /up to 20 passengers were waiting there at once \(50 in the other run\)/);
  assert.match(await text('.how-full-line .how-full-measures'), /most waiting at once/);
  assert.equal(await js(`document.querySelectorAll('.how-full-quarters').length`), 2);
  assert.ok(
    (await js(`document.querySelectorAll('.how-full-quarter').length`)) >= 8,
    'a bar for each quarter',
  );
  assert.match(await text('.how-full-names'), /389 to /, 'a row for each line that leaves');
  await shot('station');
  step(
    `a station (${station}) has its own figures, quarter hours and a row for each line (FR-26 to FR-29)`,
  );

  await click('.how-full-head .button', 'Show on the map');
  await waitFor(
    inApp(
      `const now = s.history[s.history.length - 1]; return s.simResults.small && now?.kind === 'station';`,
    ),
    'the station to open',
  );
  await sleep(800);
  await shot('station-on-map');
  step('"Show on the map" folds the window and opens the station on the map (FR-19)');

  assert.deepEqual(problems, [], 'no errors in the browser console');
}

try {
  for (const url of [API, APP]) await checkFree(url);
  tmp = await mkdtemp(path.join(os.tmpdir(), `gtfs-how-full-${process.pid}-`));
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const env = {
    ...process.env,
    DATABASE_URL: `${PG}/${DB}`,
    PACKS_DIR: path.join(tmp, 'packs'),
    EXPORTS_DIR: path.join(tmp, 'exports'),
    API_PUBLIC_URL: API,
  };
  delete env.API_KEY;
  await mkdir(env.PACKS_DIR);

  say(`creating database ${DB} and importing the test feed`);
  await admin.unsafe(`drop database if exists ${DB} with (force)`);
  await admin.unsafe(`create database ${DB}`);
  const imported = await runScript(ROOT, 'packages/gtfs/src/cli/import.ts', [], {
    ...env,
    FEED_PATH: path.join(ROOT, 'packages/gtfs/test/fixtures/mini-feed'),
  });
  if (imported !== 0) throw new Error(`the import failed with code ${imported}`);
  fake = await startFakeRouter();
  env.ROUTER_SERVICE_URL = fake.url;
  env.ROUTER_URL = fake.url;

  say(`starting the API on ${API}`);
  api = startServer('api', {
    node: ['apps/api/src/server.ts'],
    cwd: ROOT,
    env: { ...env, PORT: String(API_PORT) },
  });
  await waitUntil(api, () => fetch(`${API}/api/health`).then((r) => r.ok), 'the API', 120);

  say(`starting the web app on ${APP}`);
  web = startServer('web', {
    node: [
      path.join(
        path.dirname(createRequire(import.meta.url).resolve('vite/package.json')),
        'bin/vite.js',
      ),
      '--port',
      String(WEB_PORT),
      '--strictPort',
    ],
    cwd: path.join(ROOT, 'apps/web'),
    env: { ...env, WEB_PORT: String(WEB_PORT), API_TARGET: `http://127.0.0.1:${API_PORT}` },
  });
  await waitUntil(web, () => fetch(APP).then((r) => r.ok), 'the web app', 120);

  const port = 9300 + Math.floor(Math.random() * 500);
  browser = spawn(
    BROWSER,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${path.join(tmp, 'browser')}`,
      '--window-size=1600,900',
      '--enable-unsafe-swiftshader',
      '--no-first-run',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const driver = createDriver({ port, shots: OUT });
  await driver.connect();
  say('driving the browser');
  try {
    await check({ ...driver, ...pageHelpers(driver) });
    code = 0;
  } catch (err) {
    await driver.shot('failure').catch(() => {});
    throw err;
  } finally {
    driver.close();
  }
} catch (err) {
  console.error(`[how full] ${err?.stack ?? err}`);
  code = 1;
} finally {
  await cleanUp();
  say(code === 0 ? `passed; cleaned up. Screenshots in ${OUT}` : 'failed; cleaned up');
}
process.exit(code);
