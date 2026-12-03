// End-to-end check of copying a scenario (decision D58) against a running API and an imported
// baseline: the copy starts out the same as the original, with its list of changes; the two are
// then changed apart; and the copy still works once the original is deleted.
// Usage: node apps/api/test/scenario-copy.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import {
  byWayAndTime,
  duplicate,
  get,
  openScenario,
  send,
  step,
  twoWayBusLine,
} from './line-e2e-client.mjs';

const sc = await openScenario('copy e2e');
const { baseline, routes, S, q, edit, undo } = sc;
const made = [];

/** What a scenario looks like from outside, without the ids that differ between a copy and its original. */
const picture = async (id) => {
  const info = await get(`/api/scenarios/${id}`);
  return {
    head: info.head,
    edits: info.edits,
    stats: info.stats,
    conflicts: info.conflicts.length,
    impact: info.impact
      .map(({ routeId: _routeId, ...rest }) => rest)
      .sort((a, b) => a.name.localeCompare(b.name) || a.tripsAfter - b.tripsAfter),
  };
};
const lineNamed = async (id, name) => {
  const found = (await get(`/api/scenarios/${id}`)).impact.find((row) => row.name === name);
  assert.ok(found, `scenario ${id} has a line named ${name}`);
  return found.routeId;
};
const times = async (routeId, scenarioId) =>
  (await get(`/api/routes/${routeId}/trips?s=${scenarioId}`))
    .sort(byWayAndTime)
    .map((t) => [t.direction, t.startSecs, t.endSecs]);
const stopNames = async (id) =>
  (await get(`/api/scenarios/${id}/stops`)).features.map((f) => f.properties.name).sort();

try {
  // A scenario with a line of its own (and so its own stop patterns, trips and vehicles), a stop
  // of its own, a published trip moved, and one change undone.
  const line = await twoWayBusLine(routes, q);
  const copyName = `${line.shortName} twin`;
  const dup = await duplicate(sc, line.id, copyName, 7);
  const stops = (await get(`/api/patterns/${line.patterns[0].id}/stops`)).stops;
  const end = stops[stops.length - 1];
  const before = stops[stops.length - 2];
  const added = await edit({
    kind: 'addStop',
    name: 'Copy e2e stop',
    modeId: 'bus',
    lon: end.lon + (end.lon - before.lon) * 0.2,
    lat: end.lat + (end.lat - before.lat) * 0.2,
  });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const [first] = (await get(`/api/routes/${line.id}/trips${q}`)).sort(byWayAndTime);
  const shifted = await edit({ kind: 'shift', tripIds: [first.id], delta: 120, ripple: 'none' });
  assert.equal(shifted.status, 200, JSON.stringify(shifted.body));
  const twinTrips = (await get(`/api/routes/${dup.routeId}/trips${q}`)).sort(byWayAndTime);
  const removed = await edit({ kind: 'delete', tripIds: [twinTrips[0].id] });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal((await undo()).status, 200);

  const was = await picture(S);
  assert.equal(was.head, 3);
  assert.equal(was.edits.length, 4, 'the undone change is still listed, to be done again');

  for (const [bad, why] of [
    [{ name: 12 }, 'a name that is a number'],
    [{ name: { a: 1 } }, 'a name that is not text'],
  ]) {
    const refused = await send('POST', `/api/scenarios/${S}/copy`, bad);
    assert.equal(refused.status, 400, `${why} is refused: ${JSON.stringify(refused.body)}`);
  }
  assert.equal((await send('POST', '/api/scenarios/999999999/copy', {})).status, 404);
  assert.equal((await send('POST', '/api/scenarios/x/copy', {})).status, 400);
  step('a copy of no scenario, or with a name that is not text, is refused');

  const copied = await send('POST', `/api/scenarios/${S}/copy`, {});
  assert.equal(copied.status, 200, JSON.stringify(copied.body));
  const C = copied.body.id;
  made.push(C);
  assert.notEqual(C, S);
  assert.equal(copied.body.name, 'copy e2e copy');
  assert.equal(copied.body.head, 3);
  assert.equal(copied.body.editCount, 4);
  assert.equal(copied.body.baselineId, baseline.id);
  const list = await get(`/api/scenarios?baseline=${baseline.id}`);
  assert.ok(list.some((row) => row.id === C && row.name === 'copy e2e copy'));
  step('a copy is a new scenario of the same day, named after the original');

  assert.deepEqual(await picture(C), was);
  const twin = await lineNamed(C, copyName);
  assert.notEqual(twin, dup.routeId, 'the copy has a line of its own, not the original’s');
  const twinTimes = await times(dup.routeId, S);
  assert.deepEqual(await times(twin, C), twinTimes);
  assert.deepEqual(await times(line.id, C), await times(line.id, S));
  assert.deepEqual(await stopNames(C), await stopNames(S));
  assert.ok((await stopNames(C)).includes('Copy e2e stop'));
  const twinLine = await get(`/api/routes/${twin}?s=${C}`);
  const dupLine = await get(`/api/routes/${dup.routeId}${q}`);
  assert.equal(twinLine.patterns.length, dupLine.patterns.length);
  assert.equal(twinLine.tripCount, dupLine.tripCount);
  for (const pattern of twinLine.patterns)
    assert.ok(
      !dupLine.patterns.some((p) => p.id === pattern.id),
      'the copy has stop patterns of its own',
    );
  step('the copy has the same changes, lines, trips and stops as the original');

  // The copy is changed on its own: the undone change is done again there, and a trip is moved.
  const redone = await send('POST', `/api/scenarios/${C}/redo`);
  assert.equal(redone.status, 200, JSON.stringify(redone.body));
  assert.equal((await times(twin, C)).length, twinTimes.length - 1);
  const [twinFirst] = (await get(`/api/routes/${twin}/trips?s=${C}`)).sort(byWayAndTime);
  const moved = await send('POST', `/api/scenarios/${C}/edits`, {
    kind: 'shift',
    tripIds: [twinFirst.id],
    delta: 180,
    ripple: 'none',
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.deepEqual(await picture(S), was, 'the original is as it was');
  assert.deepEqual(await times(dup.routeId, S), twinTimes);
  step('changing the copy, and doing an undone change again in it, leaves the original alone');

  // And the other way: the original is changed, and the copy is not.
  const copyWas = await picture(C);
  const renamed = await duplicate(sc, line.id, `${line.shortName} third`, 0);
  assert.ok(renamed.routeId);
  assert.deepEqual(await picture(C), copyWas);
  step('changing the original leaves the copy alone');

  // A copy of the copy: the names made for the first copy's rows must not be made again.
  const again = await send('POST', `/api/scenarios/${C}/copy`, { name: '  Second copy  ' });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const D = again.body.id;
  made.push(D);
  assert.equal(again.body.name, 'Second copy');
  assert.deepEqual(await picture(D), copyWas);
  const twice = await send('POST', `/api/scenarios/${S}/copy`, {});
  assert.equal(twice.status, 200, JSON.stringify(twice.body));
  made.push(twice.body.id);
  step('a copy can be copied, and a scenario copied twice');

  // Nothing in a copy leans on the original: with the original gone, the copy is whole.
  assert.equal((await sc.remove()).status, 200);
  assert.deepEqual(await picture(C), copyWas);
  assert.deepEqual(await picture(D), copyWas);
  assert.equal((await times(twin, C)).length, twinTimes.length - 1);
  assert.ok((await stopNames(C)).includes('Copy e2e stop'));
  const pack = await fetch(`${process.env.API ?? 'http://localhost:3001'}/api/scenarios/${C}/pack`);
  assert.equal(pack.status, 200);
  const back = await send('POST', `/api/scenarios/${C}/undo`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  step('the copies are whole after the original is deleted');
} finally {
  await sc.remove();
  for (const id of made) await send('DELETE', `/api/scenarios/${id}`);
}
console.log('scenario copy: all checks passed');
