// Drives the real interface in a headless browser: clicks, typing, keyboard shortcuts and dragging.
// Usage: npm run test:ui     (needs `npm run dev` running, and Microsoft Edge or Chrome installed)
//
// It talks to the browser over the DevTools protocol directly, so it needs no extra packages.
// Screenshots of each step are written to data/ui-test/.
//
// This file starts the browser, runs the groups of steps in order, and cleans up. The helpers are
// in ui-driver.mjs and ui-helpers.mjs, and the steps in ui-steps/. Each group is given the same
// `ctx` (the helpers, the address of the app, the day); later groups count on what earlier ones
// left on screen: the open scenario, the line "UI1", the count of changes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDriver } from './ui-driver.mjs';
import { pageHelpers } from './ui-helpers.mjs';
import { charts } from './ui-steps/charts.mjs';
import { closures } from './ui-steps/closures.mjs';
import { deleting } from './ui-steps/deleting.mjs';
import { drawAndChangeLine } from './ui-steps/draw-line.mjs';
import { duplicateLine } from './ui-steps/duplicate-line.mjs';
import { fixAllAndTheme } from './ui-steps/fix-all-and-theme.mjs';
import { loadingAndVehicles } from './ui-steps/loading.mjs';
import { newStationAndLoop } from './ui-steps/new-station.mjs';
import { scheduleEdits } from './ui-steps/schedule-edits.mjs';
import { simulatorBau, simulatorScenario } from './ui-steps/simulator.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const API = process.env.API ?? 'http://localhost:3001';
const BROWSER = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
assert.ok(BROWSER, 'No browser found; set BROWSER_PATH');

const shots = path.resolve('data/ui-test');
await rm(shots, { recursive: true, force: true });
await mkdir(shots, { recursive: true });
const profile = path.join(os.tmpdir(), `gtfs-ui-test-${Date.now()}`);
const port = 9300 + Math.floor(Math.random() * 500);
const browser = spawn(
  BROWSER,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1600,900',
    '--enable-unsafe-swiftshader',
    '--no-first-run',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const driver = createDriver({ port, shots });
const { sleep, shot, problems, confirmsSeen } = driver;

const api = async (p, method = 'GET') => (await fetch(API + p, { method })).json();
const [baseline] = await api('/api/baselines');
const scenariosBefore = new Set(
  (await api(`/api/scenarios?baseline=${baseline.id}`)).map((s) => s.id),
);
const simRunsBefore = new Set(
  (await api(`/api/sim-runs?baseline=${baseline.id}`).catch(() => [])).map((r) => r.id),
);
const demandBefore = new Set((await api('/api/demand').catch(() => [])).map((d) => d.id));
let failed = null;
const ctx = { ...driver, ...pageHelpers(driver), APP, api, baseline };
try {
  await driver.connect();

  await loadingAndVehicles(ctx); // 1, 1a
  const simBauMade = await simulatorBau(ctx); // 1b
  if (process.env.UI_ONLY === 'sim') throw new Error('UI_ONLY');

  await scheduleEdits(ctx); // 2 to 9
  await drawAndChangeLine(ctx); // 10, 11, 11b
  await duplicateLine(ctx); // 11b2
  await newStationAndLoop(ctx); // 11c, 11d
  await closures(ctx); // 11e
  await fixAllAndTheme(ctx); // 12 to 15
  await charts(ctx); // 16, 17
  await deleting(ctx); // 17b
  await simulatorScenario(ctx, simBauMade); // 18
} catch (err) {
  if (err.message !== 'UI_ONLY') {
    failed = err;
    await shot('failure').catch(() => {});
  }
} finally {
  if (confirmsSeen.length)
    console.log(`    asked before adding vehicles, and agreed: ${confirmsSeen.join('; ')}`);
  // Remove whatever scenario the test created, and what its simulation left.
  for (const run of await api(`/api/sim-runs?baseline=${baseline.id}`).catch(() => [])) {
    if (!simRunsBefore.has(run.id))
      await api(`/api/sim-runs/${run.id}?force=true`, 'DELETE').catch(() => {});
  }
  for (const set of await api('/api/demand').catch(() => [])) {
    if (set.madeUp && !demandBefore.has(set.id))
      await api(`/api/demand/${set.id}?force=true`, 'DELETE').catch(() => {});
  }
  for (const s of await api(`/api/scenarios?baseline=${baseline.id}`)) {
    if (!scenariosBefore.has(s.id)) await api(`/api/scenarios/${s.id}`, 'DELETE');
  }
  try {
    driver.close();
  } catch {}
  browser.kill();
  await sleep(500);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
if (problems.length)
  console.log(
    `browser errors (${problems.length}):\n  ${[...new Set(problems)].slice(0, 8).join('\n  ')}`,
  );
if (failed) {
  console.error(`FAILED: ${failed.message}`);
  process.exit(1);
}
console.log(
  problems.length ? 'UI checks passed, with browser errors above' : 'all UI checks passed',
);
