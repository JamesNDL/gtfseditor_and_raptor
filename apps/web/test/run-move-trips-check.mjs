// Drives "move trips to another stop pattern" in a headless browser, on a throwaway stack of its
// own: a database (gtfs_t25_mt) holding the small test feed, the fake router, an API on 3121 and
// a web app on 5193. Nothing of the owner's is touched, and it cleans up after (also on Ctrl+C).
// It moves a trip from its panel, picks trips on the trip diagram (Ctrl+click, Shift and drag a
// box) and moves them, and uses "Move trips here" on the line panel's Stop patterns tab.
// Usage: npm run test:move-trips   (needs only the database container: npm run db:up, and
// Microsoft Edge or Chrome). Screenshots go to data/ui-test/move-trips, or the folder in OUT.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { startFakeRouter } from '../../api/test/fake-router.mjs';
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
const DB = 'gtfs_t25_mt';
const API_PORT = 3121;
const WEB_PORT = 5193;
const API = `http://localhost:${API_PORT}`;
const APP = `http://localhost:${WEB_PORT}`;
const OUT = path.resolve(process.env.OUT ?? path.join(ROOT, 'data/ui-test/move-trips'));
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
  console.log(`[move trips ${((Date.now() - started) / 1000).toFixed(0)}s] ${words}`);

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

const get = async (p) => (await fetch(API + p)).json();
const send = async (method, p, body) => {
  const res = await fetch(API + p, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  assert.equal(res.status, 200, `${method} ${p}: ${JSON.stringify(json)}`);
  return json;
};

/** The check itself, once the stack and the browser are up. */
async function check(driver) {
  const { sleep, js, waitFor, mouse, click, key, shot, step, problems, inApp, choose } = driver;

  // A scenario with a line that runs two stop patterns one way: the busiest stop pattern of the
  // smallest two-way bus line, and a shorter one made from half its trips.
  const [baseline] = await get('/api/baselines');
  const routes = await get(`/api/baselines/${baseline.id}/routes`);
  const made = await send('POST', '/api/scenarios', {
    baselineId: baseline.id,
    name: 'move trips check',
  });
  const S = made.id;
  const q = `?s=${S}`;
  let line = null;
  for (const r of routes.filter((x) => x.modeId === 'bus')) {
    const d = await get(`/api/routes/${r.id}${q}`);
    if (
      d.directions.length === 2 &&
      d.patterns.length > 2 &&
      (!line || d.tripCount < line.tripCount)
    )
      line = d;
  }
  assert.ok(line, 'found a two-way bus line with several stop patterns');
  const main = [...line.patterns].sort((a, b) => b.tripCount - a.tripCount)[0];
  const tripsOf = () => get(`/api/routes/${line.id}/trips${q}`);
  const mine = (await tripsOf()).filter((t) => t.patternId === main.id);
  const ids = (await get(`/api/patterns/${main.id}/stops`)).stops.map((s) => s.id);
  const half = mine.filter((_, i) => i % 2 === 0).map((t) => t.id);
  const variant = await send('POST', `/api/scenarios/${S}/edits`, {
    kind: 'reshape',
    patternId: main.id,
    stopIds: [...ids.slice(0, -2), ids[ids.length - 1]],
    followRoads: false,
    bothWays: false,
    tripIds: half,
  });
  const variantId = (await tripsOf()).find((t) => t.id === variant.idMap[half[0]]).patternId;
  const rest = (await tripsOf()).filter((t) => t.patternId === main.id);
  const edits = async () => (await get(`/api/scenarios/${S}`)).edits.filter((e) => e.applied);
  const onVariant = async () => (await tripsOf()).filter((t) => t.patternId === variantId).length;

  // Open the app on that scenario.
  await driver.goTo(APP);
  await waitFor(
    inApp('return s.baselineId !== null && s.routes.size > 0'),
    'the app to load',
    60000,
  );
  await js(
    inApp(
      `const m = await find('scenarios/scenario-client.ts'); await m.loadScenarios(s.baselineId); await m.selectScenario(${S}); return true;`,
    ),
  );
  await waitFor(inApp(`return s.scenarioId === ${S} && s.scenarioInfo !== null`), 'the scenario');
  const dialogText = () => js(`document.querySelector('.move-trips')?.textContent ?? ''`);
  const dialogGone = () =>
    waitFor(`!document.querySelector('.move-trips')`, 'the summary to close');
  const summaryReady = () =>
    waitFor(
      `!!document.querySelector('.move-trips-summary:not(.working)') && !document.querySelector('.move-trips')?.textContent.includes('Working out')`,
      'the summary of the move',
    );

  // ---- 1. From the trip panel. ----
  await js(inApp(`s.open({ kind: 'trip', id: ${rest[0].id} }); return true;`));
  const rowSelect = `select[aria-label^="Move this trip"]`;
  await waitFor(`!!document.querySelector('${rowSelect}')`, 'the Stop pattern row');
  const offered = await js(
    `[...document.querySelector('${rowSelect}').options].map((o) => o.textContent)`,
  );
  assert.match(offered[0], /\(now\)$/, 'the row names the stop pattern the trip runs');
  assert.ok(
    offered.slice(1).every((o) => o.startsWith('Move to ')),
    'and lists the others',
  );
  assert.ok(offered.length >= 2, 'at least one other stop pattern is offered');
  assert.ok(
    await js(
      `!![...document.querySelectorAll('.link-button')].find((b) => b.textContent.includes('None of these'))`,
    ),
    'with a way on to Change route',
  );
  await shot('trip-panel-row');
  step(`the trip panel names its stop pattern and offers ${offered.length - 1} other(s)`);

  // Esc cancels the summary and changes nothing.
  const before = (await edits()).length;
  assert.ok(await choose(rowSelect, `${ids.length - 1} stops`), 'chose the shorter stop pattern');
  await summaryReady();
  await key('Escape', 'Escape', 0, 27);
  await dialogGone();
  assert.equal((await edits()).length, before, 'Esc changed nothing');
  assert.ok(await js(`!!document.querySelector('${rowSelect}')`), 'and the trip is still open');
  step('Esc closes the summary and nothing changes');

  await choose(rowSelect, `${ids.length - 1} stops`);
  await summaryReady();
  let said = await dialogText();
  assert.match(said, /Move 1 trip to /);
  assert.match(said, /1 trip moves/);
  assert.match(said, /No longer calls at one stop/);
  assert.match(said, /Nothing has been changed yet/);
  await shot('summary-one-trip');
  // The trip the vehicle runs next: ticked, the summary is worked out again and says what happens.
  await click('.move-trips .timeline-check', 'Also move the trip');
  await waitFor(
    `/run next|None of these vehicles/.test(document.querySelector('.move-trips-summary:not(.working)')?.textContent ?? '')`,
    'the trips run next in the summary',
  );
  await shot('summary-with-next');
  await click('.move-trips .timeline-check', 'Also move the trip');
  await summaryReady();
  await sleep(300);
  const there = await onVariant();
  await click('.move-trips .confirm-go');
  await dialogGone();
  await waitFor(inApp('return !s.editBusy'), 'the move to finish');
  const after = await edits();
  assert.equal(after.length, before + 1, 'one change was made');
  assert.match(after[after.length - 1].summary, /^Moved 1 trip of /);
  assert.equal(await onVariant(), there + 1);
  await waitFor(
    `document.querySelector('${rowSelect}')?.options[0].textContent.includes('${ids.length - 1} stops (now)')`,
    'the trip panel to show the new stop pattern',
  );
  await shot('trip-moved');
  step('a trip is moved from its panel after the summary');

  // ---- 2. From the trip diagram. ----
  await js(inApp(`s.open({ kind: 'route', id: ${line.id} }); return true;`));
  await click('.inspector .button', 'Trip diagram');
  await waitFor(`!!document.querySelector('.timeline-canvas')`, 'the trip diagram');
  await js(inApp(`s.openTimeline({ patternId: ${main.id}, showOthers: false }); return true;`));
  await click('.timeline-window .button', 'Day');
  await sleep(800);
  const box = await js(
    `(() => { const r = document.querySelector('.timeline-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`,
  );
  // Sweep along the middle of the diagram for two different trips.
  const found = [];
  const y = box.y + box.h / 2;
  for (let x = box.x + 170; x < box.x + box.w - 20 && found.length < 2; x += 3) {
    await mouse('mouseMoved', x, y, { buttons: 0 });
    await sleep(15);
    const tip = await js(
      `(() => { const t = document.querySelector('.timeline-tooltip'); return t && t.style.display !== 'none' ? (t.firstChild?.textContent ?? '') : ''; })()`,
    );
    if (/\d\d:\d\d to \d\d:\d\d/.test(tip) && !found.some((f) => f.tip === tip))
      found.push({ x, y, tip });
  }
  assert.equal(found.length, 2, 'two trips were found on the diagram');
  const CTRL = 2;
  const SHIFT = 8;
  const ctrlClick = async (at) => {
    await mouse('mouseMoved', at.x, at.y, { buttons: 0, modifiers: CTRL });
    await mouse('mousePressed', at.x, at.y, { modifiers: CTRL });
    await mouse('mouseReleased', at.x, at.y, { modifiers: CTRL });
    await sleep(120);
  };
  const picked = () => js(inApp('return s.pickedTripIds.length'));
  const bar = () => js(`document.querySelector('.picked-bar')?.textContent ?? ''`);
  await ctrlClick(found[0]);
  assert.equal(await picked(), 1);
  assert.match(await bar(), /1 trip picked/);
  await ctrlClick(found[1]);
  assert.match(await bar(), /2 trips picked/);
  await ctrlClick(found[0]);
  assert.match(await bar(), /1 trip picked/, 'Ctrl+click on a picked trip lets it go');
  assert.equal(
    await js(inApp(`return s.history[s.history.length - 1].kind`)),
    'route',
    'Ctrl+click did not open the trip',
  );
  step('Ctrl+click picks a trip and lets it go again');

  await key('Escape', 'Escape', 0, 27);
  await sleep(150);
  assert.equal(await picked(), 0, 'Esc lets go of the picked trips');
  assert.ok(await js(`!!document.querySelector('.timeline-canvas')`), 'and the diagram stays open');

  // A plain drag pans as before and picks nothing; with Shift it draws a box that picks.
  const from = { x: box.x + 200, y: box.y + box.h * 0.3 };
  const to = { x: box.x + box.w - 60, y: box.y + box.h * 0.7 };
  const view0 = await js(inApp('return s.view'));
  const drag = async (modifiers) => {
    await mouse('mouseMoved', from.x, from.y, { buttons: 0, modifiers });
    await mouse('mousePressed', from.x, from.y, { modifiers });
    for (let i = 1; i <= 8; i++)
      await mouse(
        'mouseMoved',
        from.x + ((to.x - from.x) * i) / 8,
        from.y + ((to.y - from.y) * i) / 8,
        { modifiers },
      );
  };
  await drag(SHIFT);
  assert.ok(
    await js(`getComputedStyle(document.querySelector('.timeline-box')).display === 'block'`),
    'the box is drawn while dragging',
  );
  await shot('diagram-box');
  await mouse('mouseReleased', to.x, to.y, { modifiers: SHIFT });
  await sleep(200);
  const boxed = await picked();
  assert.ok(boxed >= 3, `the box picked several trips (${boxed})`);
  assert.deepEqual(await js(inApp('return s.view')), view0, 'the box did not pan the diagram');
  assert.match(await bar(), new RegExp(`${boxed} trips picked`));
  await shot('diagram-picked');
  step(`Shift and drag picks ${boxed} trips with a box`);

  // Their stop pattern: the picked trips are of both directions, so one direction is kept first.
  await click('.picked-bar .button', 'Stop pattern');
  await waitFor(`!!document.querySelector('.move-trips')`, 'the summary');
  await waitFor(
    `/both directions|Stop pattern/.test(document.querySelector('.move-trips')?.textContent ?? '') && !document.querySelector('.move-trips')?.textContent.includes('Loading')`,
    'the stop patterns',
  );
  said = await dialogText();
  if (/both directions/.test(said)) {
    await shot('summary-both-directions');
    // Keep the direction of the stop pattern the diagram is drawn on.
    const mainWay = (await tripsOf())
      .filter((t) => t.direction === main.direction)
      .map((t) => t.id);
    const keepIndex = await js(
      inApp(
        `const way = new Set(${JSON.stringify(mainWay)}); const picked = s.pickedTripIds; const mineN = picked.filter((id) => way.has(id)).length;
         return [...document.querySelectorAll('.move-trips-buttons.start .button')].findIndex((b) => b.textContent.includes('Keep the ' + mineN + ' '));`,
      ),
    );
    assert.ok(keepIndex >= 0, 'a button keeps the trips of each direction');
    await js(
      `document.querySelectorAll('.move-trips-buttons.start .button')[${keepIndex}].click()`,
    );
    await waitFor(
      `!!document.querySelector('.move-trips-choice select')`,
      'the stop patterns of that direction',
    );
    assert.ok((await picked()) < boxed, 'the picked trips are now of one direction');
    step('trips of both directions: one direction is kept before a stop pattern is offered');
  }
  const keptNow = await picked();
  assert.ok(await choose('.move-trips-choice select', `${ids.length - 1} stops`));
  await summaryReady();
  said = await dialogText();
  assert.match(said, /trips? moves?/);
  await shot('summary-several');
  const head = (await edits()).length;
  const wasThere = await onVariant();
  await click('.move-trips .confirm-go');
  await dialogGone();
  await waitFor(inApp('return !s.editBusy'), 'the move to finish');
  const now = await edits();
  assert.equal(now.length, head + 1, 'several trips moved as one change');
  const movedN = Number(now[now.length - 1].summary.match(/^Moved (\d+) trips? of /)?.[1]);
  assert.ok(movedN >= 1 && movedN <= keptNow, `moved ${movedN} of the ${keptNow} picked`);
  assert.equal(await onVariant(), wasThere + movedN);
  assert.equal(await picked(), 0, 'the picked trips are let go after the move');
  assert.ok(!(await js(`!!document.querySelector('.picked-bar')`)), 'and the bar is gone');
  await sleep(600);
  await shot('diagram-after-move');
  step(`${movedN} picked trips moved from the trip diagram as one change`);

  // Ctrl+Z takes it back.
  await key('z', 'KeyZ', CTRL, 90);
  await waitFor(inApp('return !s.editBusy'), 'the undo');
  await sleep(300);
  assert.equal(await onVariant(), wasThere, 'Ctrl+Z puts the trips back');
  step('Ctrl+Z puts them back');

  // ---- 3. From the Stop patterns tab. ----
  await click('.inspector .tabs button', 'Stop patterns');
  await click('.inspector .skip-button', 'Move trips here');
  await waitFor(`!!document.querySelector('.move-here .which-trips-list')`, 'the trips to tick');
  assert.ok(
    await js(`document.querySelectorAll('.move-here input[type=checkbox]').length > 0`),
    'the other trips of that direction are listed',
  );
  assert.ok(
    await js(
      `[...document.querySelectorAll('.move-here .button')].find((b) => b.textContent === 'Next').disabled`,
    ),
    '"Next" waits for a trip to be ticked',
  );
  await click('.move-here .button', 'Tick by the rule');
  const ticked = await js(
    `document.querySelectorAll('.move-here input[type=checkbox]:checked').length`,
  );
  const listed = await js(
    `document.querySelector('.move-here .which-trips-list').querySelectorAll('input[type=checkbox]').length`,
  );
  assert.equal(ticked, Math.ceil(listed / 2), 'the rule ticks every second trip of the group');
  await shot('move-trips-here');
  await click('.move-here .button', 'Next');
  await summaryReady();
  said = await dialogText();
  assert.match(said, new RegExp(`${ticked} trips? moves?`));
  await shot('summary-from-patterns-tab');
  await click('.move-trips .button', 'Cancel');
  await dialogGone();
  assert.equal((await edits()).length, head, 'Cancel changes nothing');
  step(`"Move trips here" ticks ${ticked} of ${listed} trips by the rule and shows the summary`);

  // ---- Trips of both directions: one direction is kept before a stop pattern is offered. ----
  {
    const all = await tripsOf();
    const out = all.filter((t) => t.patternId === main.id).slice(0, 2);
    const back = all.filter((t) => t.direction !== main.direction).slice(0, 3);
    const both = [...out, ...back].map((t) => t.id);
    await js(
      inApp(
        `s.set({ pickedTripIds: ${JSON.stringify(both)}, moveTrips: { tripIds: ${JSON.stringify(both)}, patternId: null } }); return true;`,
      ),
    );
    await waitFor(
      `/both directions/.test(document.querySelector('.move-trips')?.textContent ?? '')`,
      'the question of which direction',
    );
    assert.ok(
      !(await js(`!!document.querySelector('.move-trips-choice select')`)),
      'no stop pattern yet',
    );
    const keeps = await js(
      `[...document.querySelectorAll('.move-trips-buttons.start .button')].map((b) => b.textContent)`,
    );
    assert.equal(keeps.length, 2, 'a button for each direction');
    assert.ok(
      keeps.some((k) => k.startsWith('Keep the 2 ')) &&
        keeps.some((k) => k.startsWith('Keep the 3 ')),
    );
    await shot('summary-both-directions');
    await click('.move-trips-buttons.start .button', 'Keep the 2 ');
    await waitFor(`!!document.querySelector('.move-trips-choice select')`, 'the stop patterns');
    assert.equal(await picked(), 2, 'the picked trips are now of one direction');
    assert.match(await dialogText(), /Move 2 trips to another stop pattern/);
    await click('.move-trips .button', 'Cancel');
    await dialogGone();
    await js(inApp(`s.set({ pickedTripIds: [] }); return true;`));
    step('trips of both directions: one direction is kept before a stop pattern is offered');
  }

  // ---- The light version. ----
  await js(inApp(`s.open({ kind: 'trip', id: ${rest[2].id} }); return true;`));
  await waitFor(`!!document.querySelector('${rowSelect}')`, 'the Stop pattern row');
  await js(inApp(`s.set({ theme: 'light' }); return true;`));
  await choose(rowSelect, `${ids.length - 1} stops`);
  await summaryReady();
  await shot('summary-light');
  await click('.move-trips .button', 'Cancel');
  await dialogGone();
  step('the summary reads in the light version');

  assert.deepEqual(problems, [], 'no errors in the browser console');
  await send('DELETE', `/api/scenarios/${S}`);
}

try {
  for (const url of [API, APP]) await checkFree(url);
  tmp = await mkdtemp(path.join(os.tmpdir(), `gtfs-move-trips-${process.pid}-`));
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
  console.error(`[move trips] ${err?.stack ?? err}`);
  code = 1;
} finally {
  await cleanUp();
  say(code === 0 ? `passed; cleaned up. Screenshots in ${OUT}` : 'failed; cleaned up');
}
process.exit(code);
