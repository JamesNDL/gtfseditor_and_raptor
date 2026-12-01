// End-to-end check of the simulator through the editor's API (docs/simulator-plan.md, phase S3).
// Usage: npm run test:sim
// Needs the API on :3001 (`npm run dev`), the journey router on :3002 (`npm run router:dev`), the
// database, and an imported day. It makes its own journeys, runs, scenario, folder and area, and
// removes them again. It takes a minute or two: the router has to load two timetables.
//
// This file runs the steps in order and cleans up. The calls to the API are in
// sim-e2e-client.mjs and the steps in sim-steps/. Each step is given the same `ctx`: the day `B`,
// `made` (the ids of everything made, for the clean-up), and what earlier steps left for later
// ones (areas, the folder, the sets of journeys, the runs).
import assert from 'node:assert/strict';
import { call, ended, get } from './sim-e2e-client.mjs';
import { demandSets } from './sim-steps/demand.mjs';
import { library } from './sim-steps/library.mjs';
import { results } from './sim-steps/results.mjs';
import { bauRun, capacityRun, scenarioRuns } from './sim-steps/runs.mjs';
import { waterAreasAndFolders } from './sim-steps/water-areas.mjs';

const status = await get('/api/sim/status');
assert.equal(status.router, true, status.message);
const [baseline] = await get('/api/baselines');
const B = baseline.id;
const made = { runs: [], demand: [], folders: [], areas: [], scenarios: [] };
const ctx = { B, made };

try {
  await waterAreasAndFolders(ctx);
  await demandSets(ctx);
  await bauRun(ctx);
  await scenarioRuns(ctx);
  await capacityRun(ctx);
  await results(ctx);
  await library(ctx);
} finally {
  for (const id of made.runs) {
    await call('DELETE', `/api/sim-runs/${id}?force=true`);
    await ended(id, 1).catch(() => {});
    await call('DELETE', `/api/sim-runs/${id}?force=true`);
  }
  for (const id of made.scenarios) await call('DELETE', `/api/scenarios/${id}`);
  for (const id of made.demand) await call('DELETE', `/api/demand/${id}?force=true`);
  for (const id of made.folders) await call('DELETE', `/api/sim-folders/${id}`);
  for (const id of made.areas) await call('DELETE', `/api/sim-areas/${id}`);
}
console.log('\nSimulator end-to-end checks passed.');
