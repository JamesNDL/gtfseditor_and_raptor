// sim.e2e steps: the library. Filing and finding runs, archive and restore, stopping a run that
// is going, and removing runs that others depend on.
import assert from 'node:assert/strict';
import { call, get, ok, step, ended } from '../sim-e2e-client.mjs';

/** Removes some of the runs made earlier; the clean-up in sim.e2e.mjs copes with that. */
export async function library(ctx) {
  const { B, made, area, folder, inner, madeUp, uploaded, bau, same, edited, crowded } = ctx;
  // ---- the library -----------------------------------------------------------
  const inFolder = await get(`/api/sim-runs?folder=${folder.id}`);
  assert.deepEqual(
    inFolder.map((r) => r.id).sort(),
    [bau.id, same.id, edited.id, crowded.id].sort(),
  );
  assert.ok(
    inFolder.every((r) => r.summary === undefined && r.people),
    'the list carries the headline figures only',
  );
  assert.deepEqual(
    (await get(`/api/sim-runs?q=${encodeURIComponent('after the edit')}`)).map((r) => r.id),
    [edited.id],
  );
  assert.equal(
    (await get(`/api/sim-runs?kind=bau&baseline=${B}&madeBy=e2e`)).some((r) => r.id === bau.id),
    true,
  );
  const listed = (await get(`/api/sim-runs?baseline=${B}`)).find((r) => r.id === bau.id);
  assert.equal(listed.scenarioRuns, 2);
  assert.equal(listed.capacityRuns, 1);
  const moved = await ok('PATCH', `/api/sim-runs/${edited.id}`, {
    name: 'e2e renamed',
    folderId: inner.id,
  });
  assert.equal(moved.name, 'e2e renamed');
  assert.equal(moved.folderId, inner.id);
  assert.equal(
    (await ok('PATCH', `/api/sim-runs/${edited.id}`, { folderId: null })).folderId,
    null,
  );
  step('runs are filed, found by folder, name, kind and maker, renamed and moved');

  // Archive and restore.
  const archived = await ok('POST', `/api/sim-runs/${bau.id}/archive`);
  assert.equal(archived.archived, true);
  assert.ok(archived.resultRows < bau.resultRows && archived.resultRows > 0);
  assert.equal(
    (await call('GET', `/api/sim-runs/${bau.id}/journeys?user=e2e-crowd`)).status,
    409,
    'an archived run has no journeys to look up',
  );
  assert.ok((await get(`/api/sim-runs/${bau.id}`)).summary.people.ok > 0, 'but it still opens');
  assert.equal(
    (await call('GET', `/api/sim-runs/${same.id}/results/overview`)).status,
    409,
    'results about people need the journeys of both runs',
  );
  assert.ok(
    (await get(`/api/sim-runs/${same.id}/results/lines`)).lines.length > 0,
    'results about lines do not',
  );
  assert.ok(
    (await get(`/api/sim-runs/${same.id}/results/flows`)).links.length > 0,
    'nor do the flows on the map',
  );
  const restored = await ok('POST', `/api/sim-runs/${bau.id}/restore`);
  assert.equal(restored.archived, false);
  assert.equal(restored.resultRows, bau.resultRows);
  assert.equal((await get(`/api/sim-runs/${bau.id}/journeys?user=e2e-crowd`)).length, 1);
  step('archive takes the journeys out of the database; restore brings them back whole');

  // Stopping a run that is going.
  let stopped = await ok('POST', '/api/sim-runs', {
    baselineId: B,
    demandSetId: madeUp.id,
    areaId: area.id,
    name: 'e2e to be stopped',
  });
  made.runs.push(stopped.id);
  assert.equal((await ok('DELETE', `/api/sim-runs/${stopped.id}`)).stopping, true);
  stopped = await ended(stopped.id);
  assert.equal(stopped.state, 'stopped');
  step('a run that is going can be stopped');

  // Removing: a BAU run others were made from asks first.
  const refused = await call('DELETE', `/api/sim-runs/${bau.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /3 other runs/);
  assert.equal(
    (await call('DELETE', `/api/demand/${uploaded.id}`)).status,
    409,
    'journeys that runs were made from ask first too',
  );
  await ok('DELETE', `/api/sim-runs/${same.id}`);
  assert.equal((await call('GET', `/api/sim-runs/${same.id}`)).status, 404);
  await ok('DELETE', `/api/sim-runs/${bau.id}?force=true`);
  const orphan = await get(`/api/sim-runs/${edited.id}`);
  assert.equal(orphan.bauRunId, null, 'its scenario run stays, without what it was compared with');
  assert.ok(orphan.summary.againstBau, 'and keeps its figures');
  step('removing asks first when other runs depend on it');
}
