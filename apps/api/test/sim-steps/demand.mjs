// sim.e2e steps: sets of journeys. One made up by the router, one uploaded (and checked), and a
// set renamed.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { API, call, get, ok, step } from '../sim-e2e-client.mjs';

/** Leaves `madeUp`, `uploaded` and `first` (the first row of the made-up set) in `ctx`. */
export async function demandSets(ctx) {
  const { B, made, areas, newcastle } = ctx;
  // ---- demand: made up by the router, and uploaded --------------------------
  const madeUp = await ok('POST', '/api/demand/generate', {
    name: 'e2e made up',
    baselineId: B,
    journeys: 3000,
    seed: 7,
    areaId: newcastle.id,
    madeBy: 'e2e',
  });
  made.demand.push(madeUp.id);
  assert.equal(madeUp.state, 'generating');
  let demand;
  for (let i = 0; i < 600; i++) {
    demand = await get(`/api/demand/${madeUp.id}?baseline=${B}`);
    if (demand.state !== 'generating') break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.equal(demand.state, 'ready', demand.error);
  assert.equal(demand.rows, 3000);
  assert.equal(demand.madeUp, true);
  assert.equal(
    demand.unknownStops.stops,
    0,
    'made-up journeys use stops the published timetable has',
  );
  assert.ok(demand.report.busiestHourPeople > 0 && demand.users > 1000);
  assert.equal(demand.report.madeUpIds, true, "the check knows the generator's user ids");
  assert.deepEqual(demand.report.warnings, [], 'and has nothing to warn about');
  // Made-up journeys carry positions of their own, and those are what an area is checked against.
  const box = (a) => `south=${a.south}&west=${a.west}&north=${a.north}&east=${a.east}`;
  const inside = await get(`/api/demand/${madeUp.id}/coverage?baseline=${B}&${box(newcastle)}`);
  assert.equal(inside.journeyEnds, 6000);
  assert.equal(inside.endsInside, 6000, 'journeys made up for an area lie inside it');
  const elsewhere = await get(
    `/api/demand/${madeUp.id}/coverage?baseline=${B}&${box(areas.find((a) => a.name === 'Sydney'))}`,
  );
  assert.equal(elsewhere.endsInside, 0, 'and outside an area somewhere else');
  step(
    `made-up demand: ${demand.rows} journeys by ${demand.users} users (the router loaded the published timetable)`,
  );

  // Upload: the made-up set again with a row that cannot be read, a stop that does not exist, one
  // row standing for 40 people, and one that starts at twenty past midnight.
  const original = await (
    await fetch(`${API}/api/demand/${madeUp.id}/download/x.csv.gz`)
  ).arrayBuffer();
  const { gunzipSync } = await import('node:zlib');
  const lines = gunzipSync(Buffer.from(original)).toString('utf8').trimEnd().split('\n');
  const first = lines[1].split(',');
  const csv =
    [
      lines[0],
      ...lines.slice(1, 1501),
      'e2e-bad,not a time,A,B,,,,,,',
      `e2e-unknown,08:00:00,NO-SUCH-STOP,${first[3]},,,,,,`,
      `e2e-crowd,08:00:00,${first[2]},${first[3]},,,,,e2e-crowd,40`,
      `e2e-early,00:20:00,${first[2]},${first[3]},,,,,e2e-early,1`,
    ].join('\n') + '\n';
  const uploaded = await ok(
    'POST',
    `/api/demand?name=${encodeURIComponent('e2e uploaded')}&madeBy=e2e`,
    gzipSync(csv),
    { 'content-type': 'application/gzip' },
  );
  made.demand.push(uploaded.id);
  assert.equal(uploaded.state, 'ready');
  assert.equal(uploaded.report.rowsRead, 1504);
  assert.equal(uploaded.report.rowsRefused, 1);
  assert.equal(uploaded.rows, 1503);
  assert.equal(uploaded.people, 1542);
  assert.equal(uploaded.report.rowsBefore4am, 1);
  assert.match(
    uploaded.report.warnings[0],
    /1 journey starts before 04:00.*24:20/,
    'a small-hours start is warned about',
  );
  assert.equal(
    uploaded.madeUp,
    false,
    "a set with other people's ids in it is not taken for a made-up one",
  );
  const checked = await get(`/api/demand/${uploaded.id}?baseline=${B}`);
  assert.deepEqual(checked.unknownStops, { stops: 1, journeyEnds: 1, examples: ['NO-SUCH-STOP'] });
  assert.equal(
    (
      await call('POST', '/api/demand?name=x', 'user_id,start_time\nu,08:00\n', {
        'content-type': 'text/csv',
      })
    ).status,
    400,
    'a file without the needed columns is refused',
  );
  assert.equal(
    (await get('/api/demand')).filter((d) => d.name === 'x').length,
    0,
    'and nothing of it is kept',
  );
  step('uploaded demand is checked: one row refused, one stop id the timetable does not have');

  // ---- renaming a set of journeys --------------------------------------------
  const renamed = await ok('PATCH', `/api/demand/${uploaded.id}`, { name: '  e2e renamed  ' });
  assert.equal(renamed.name, 'e2e renamed', 'the new name comes back, trimmed');
  assert.equal(
    (await get('/api/demand')).find((d) => d.id === uploaded.id).name,
    'e2e renamed',
    'and the list shows it',
  );
  assert.equal((await get(`/api/demand/${uploaded.id}`)).rows, 1503, 'its journeys are untouched');
  for (const bad of [{ name: '   ' }, { name: 7 }, {}]) {
    assert.equal(
      (await call('PATCH', `/api/demand/${uploaded.id}`, bad)).status,
      400,
      'a set must keep a name',
    );
  }
  assert.equal((await call('PATCH', '/api/demand/999999999', { name: 'x' })).status, 404);
  step('a set of journeys is renamed; an empty name is refused');
  Object.assign(ctx, { madeUp, first, uploaded });
}
