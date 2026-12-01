// End-to-end check of "Duplicate line" (BRD duplicate-line FR-1 to FR-7) against a running API and
// an imported baseline. Renaming, recolouring and deleting a stop pattern are in
// line-changes.e2e.mjs; Change route and the stop search are in change-route.e2e.mjs.
// Usage: node apps/api/test/duplicate-line.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import {
  byWayAndTime,
  duplicate,
  get,
  openScenario,
  patternStops,
  send,
  step,
  twoWayBusLine,
} from './line-e2e-client.mjs';

const sc = await openScenario('duplicate line e2e');
const { baseline, routes, S, q, edit, head } = sc;

try {
  const line = await twoWayBusLine(routes, q);
  const tripsWere = (await get(`/api/routes/${line.id}/trips${q}`)).sort(byWayAndTime);
  const totalWere = (await get(`/api/scenarios/${S}`)).stats.trips;

  const dup = (body) => edit({ kind: 'duplicateLine', routeId: line.id, ...body });
  for (const [bad, why] of [
    [{ name: '', offsetMins: 0 }, 'an empty name'],
    [{ name: '   ', offsetMins: 0 }, 'a name of spaces'],
    [{ offsetMins: 0 }, 'no name'],
    [{ name: 12345, offsetMins: 0 }, 'a name that is a number'],
    [{ name: { a: 1 }, offsetMins: 0 }, 'a name that is not text'],
    [{ name: 'X', offsetMins: 121 }, 'an offset over 120'],
    [{ name: 'X', offsetMins: -121 }, 'an offset under -120'],
    [{ name: 'X', offsetMins: 1.5 }, 'an offset that is not whole minutes'],
    [{ name: 'X', offsetMins: '5' }, 'an offset sent as text'],
    [{ name: 'X', offsetMins: null }, 'an offset of null'],
  ]) {
    const refused = await dup(bad);
    assert.equal(refused.status, 400, `${why} is refused: ${JSON.stringify(refused.body)}`);
  }
  assert.equal(await head(), 0, 'a refused duplicate changes nothing');
  step('duplicate line refuses a bad name or offset (AC-FR-2.1, AC-FR-3.2)');

  // Sent unconfirmed first, as the editor does: a copy that adds many vehicles is only described.
  let made = await dup({ name: `${line.shortName} copy`, offsetMins: 5, confirm: false });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  if (made.body.needsConfirm) {
    assert.equal(await head(), 0, 'an unconfirmed big copy changes nothing');
    made = await dup({ name: `${line.shortName} copy`, offsetMins: 5, confirm: true });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    step('a copy that adds ten or more vehicles asks first (AC-FR-5.2)');
  }
  const copyId = made.body.routeId;
  assert.ok(copyId && copyId !== line.id, 'the edit names the new line');
  const copy = await get(`/api/routes/${copyId}${q}`);
  assert.equal(copy.shortName, `${line.shortName} copy`);
  assert.equal(copy.modeId, line.modeId);
  assert.equal(copy.color, line.color);
  assert.equal(copy.agency, line.agency);
  assert.equal(copy.scenarioMade, true);
  assert.equal(line.scenarioMade, false);
  assert.equal(copy.tripCount, line.tripCount);
  assert.equal(copy.patterns.length, line.patterns.length);
  assert.deepEqual(
    copy.directions.map((d) => [d.direction, d.trips]),
    line.directions.map((d) => [d.direction, d.trips]),
  );
  const stopLists = async (patterns) =>
    (
      await Promise.all(patterns.map(async (p) => `${p.tripCount}:${await patternStops(p.id)}`))
    ).sort();
  assert.deepEqual(await stopLists(copy.patterns), await stopLists(line.patterns));
  assert.ok(
    copy.patterns.every((p) => !line.patterns.some((o) => o.id === p.id)),
    'the copy has stop patterns of its own',
  );
  step('duplicate line copies every stop pattern and trip (AC-FR-1.1, AC-FR-4.2)');

  const copyTrips = (await get(`/api/routes/${copyId}/trips${q}`)).sort(byWayAndTime);
  assert.equal(copyTrips.length, tripsWere.length);
  copyTrips.forEach((t, i) => {
    assert.equal(t.startSecs, tripsWere[i].startSecs + 300);
    assert.equal(t.endSecs, tripsWere[i].endSecs + 300);
    assert.equal(t.vehicleType, tripsWere[i].vehicleType);
  });
  for (const i of [0, Math.floor(copyTrips.length / 2), copyTrips.length - 1]) {
    const was = await get(`/api/trips/${tripsWere[i].id}${q}`);
    const now = await get(`/api/trips/${copyTrips[i].id}${q}`);
    assert.equal(now.routeId, copyId);
    assert.equal(now.vehicleTypeId, was.vehicleTypeId);
    assert.deepEqual(
      now.stopTimes.map((s) => [s.stopId, s.arr, s.dep, s.pickupType, s.dropOffType]),
      was.stopTimes.map((s) => [s.stopId, s.arr + 300, s.dep + 300, s.pickupType, s.dropOffType]),
    );
  }
  step('copied trips run 5 minutes later with the same calls (AC-FR-3.1, AC-FR-4.1)');

  const oldDays = new Set(tripsWere.map((t) => t.vehicleDayId));
  assert.ok(
    copyTrips.every((t) => t.vehicleDayId !== null),
    'every copied trip has a vehicle',
  );
  assert.ok(
    copyTrips.every((t) => !oldDays.has(t.vehicleDayId)),
    'no copied trip shares a vehicle with the original',
  );
  assert.match(made.body.summary, /vehicle/);
  assert.deepEqual(
    (await get(`/api/routes/${line.id}/trips${q}`)).sort(byWayAndTime),
    tripsWere,
    'the original line is unchanged',
  );
  step(`vehicles of its own, original untouched (AC-FR-5.1, AC-FR-6.1): ${made.body.summary}`);

  await sc.undo();
  assert.ok(
    !(await get(`/api/baselines/${baseline.id}/routes${q}`)).some((r) => r.id === copyId),
    'undo removes the new line',
  );
  assert.equal((await get(`/api/scenarios/${S}`)).stats.trips, totalWere);
  await sc.redo();
  assert.ok((await get(`/api/baselines/${baseline.id}/routes${q}`)).some((r) => r.id === copyId));
  assert.equal((await get(`/api/routes/${copyId}${q}`)).tripCount, line.tripCount);
  step('undo removes the copy and redo brings it back (AC-FR-7.1)');

  // A colour of the line's own is copied, not only the colour its mode lends it (the first copy's
  // colour could be either). A missing offset means none.
  {
    const before = await head();
    const paint = await send('PATCH', `/api/scenarios/${S}/routes/${copyId}`, { color: '#7A1FA2' });
    assert.equal(paint.status, 200, JSON.stringify(paint.body));
    const second = await edit({ kind: 'duplicateLine', routeId: copyId, name: 'Second copy' });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const twice = await get(`/api/routes/${second.body.routeId}${q}`);
    assert.equal(twice.color, '7A1FA2', "the copy has the line's own colour");
    const first = (await get(`/api/routes/${copyId}/trips${q}`)).sort(byWayAndTime);
    const again = (await get(`/api/routes/${second.body.routeId}/trips${q}`)).sort(byWayAndTime);
    assert.deepEqual(
      again.map((t) => t.startSecs),
      first.map((t) => t.startSecs),
      'with no offset given, the trips run at the same times',
    );
    assert.equal((await duplicate(sc, second.body.routeId, 'Third copy')).routeId > 0, true);
    while ((await head()) > before) await sc.undo();
    step("a copy of a copy keeps the line's own colour; no offset means the same times");
  }

  // A name over 40 characters is cut; copies made ever earlier are refused once a trip would start
  // before the day does. Both are undone afterwards.
  {
    const before = await head();
    const long = await dup({ name: 'N'.repeat(50), offsetMins: 0 });
    assert.equal(long.status, 200, JSON.stringify(long.body));
    assert.equal((await get(`/api/routes/${long.body.routeId}${q}`)).shortName.length, 40);
    let from = long.body.routeId;
    let refused = null;
    for (let i = 0; i < 14 && !refused; i++) {
      const earlier = await edit({
        kind: 'duplicateLine',
        routeId: from,
        name: `Earlier ${i}`,
        offsetMins: -120,
      });
      if (earlier.status === 200) from = earlier.body.routeId;
      else refused = earlier;
    }
    assert.ok(refused, 'a copy that would start before the day is refused');
    assert.equal(refused.status, 400);
    assert.match(refused.body.message, /before the day/);
    while ((await head()) > before) await sc.undo();
    step('a long name is cut to 40; a trip before the start of the day is refused (AC-FR-3.2)');
  }

  console.log('\nAll duplicate line checks passed.');
} finally {
  await sc.remove();
}
