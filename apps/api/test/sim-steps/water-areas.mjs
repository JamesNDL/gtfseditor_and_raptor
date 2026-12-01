// sim.e2e steps: the water file the router is given, then areas and folders.
import assert from 'node:assert/strict';
import { call, get, ok, step } from '../sim-e2e-client.mjs';

/** Leaves `areas`, `newcastle`, `area`, `folder` and `inner` in `ctx`. */
export async function waterAreasAndFolders(ctx) {
  const { B, made } = ctx;
  // ---- water: what the router is given so that it does not walk across a harbour ----
  const waterFile = await call('GET', `/api/sim/water?baseline=${B}`);
  assert.equal(waterFile.status, 200);
  const waterLines = String(waterFile.body).trimEnd().split('\n');
  assert.equal(waterLines[0], 'kind,lat1,lon1,lat2,lon2');
  assert.ok(
    waterLines.filter((l) => l.startsWith('water,')).length > 100,
    'the day has ferries, so it has water lines',
  );
  assert.ok(
    waterLines.some((l) => l.startsWith('bridge,')),
    'and bridges that buses cross them by',
  );
  step(
    `water: ${waterLines.filter((l) => l.startsWith('water,')).length} pieces of ferry path, ${waterLines.filter((l) => l.startsWith('bridge,')).length} bridges`,
  );

  // ---- areas and folders ----------------------------------------------------
  const areas = await get('/api/sim-areas');
  const newcastle = areas.find((a) => a.name.startsWith('Newcastle'));
  assert.ok(
    newcastle && areas.filter((a) => a.provided).length === 4,
    'the four areas the editor comes with',
  );
  assert.equal(
    (await call('DELETE', `/api/sim-areas/${newcastle.id}`)).status,
    400,
    'a provided area cannot be removed',
  );
  const area = await ok('POST', '/api/sim-areas', {
    name: `e2e box ${Date.now()}`,
    south: -33.0,
    west: 151.6,
    north: -32.85,
    east: 151.82,
  });
  made.areas.push(area.id);
  assert.equal(
    (await call('POST', '/api/sim-areas', { name: 'bad', south: 1, west: 1, north: 0, east: 2 }))
      .status,
    400,
  );
  const folder = await ok('POST', '/api/sim-folders', { name: 'e2e Newcastle' });
  const inner = await ok('POST', '/api/sim-folders', { name: 'e2e inner', parentId: folder.id });
  made.folders.push(inner.id, folder.id);
  assert.equal(
    (await call('PATCH', `/api/sim-folders/${folder.id}`, { parentId: inner.id })).status,
    400,
    'a folder cannot go inside itself',
  );
  assert.equal(
    (await call('DELETE', `/api/sim-folders/${folder.id}`)).status,
    409,
    'only an empty folder can be removed',
  );
  step('areas and folders');
  Object.assign(ctx, { areas, newcastle, area, folder, inner });
}
