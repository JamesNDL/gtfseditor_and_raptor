// End-to-end check of the fuller Change route (BRD duplicate-line FR-16, FR-17, FR-19): finding a
// stop by name, replacing the first stop with each choice of trip times, and moving a stop.
// Usage: node apps/api/test/change-route.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import { duplicate, get, openScenario, send, step, twoWayBusLine } from './line-e2e-client.mjs';

const sc = await openScenario('change route e2e');
const { baseline, routes, S, q, edit } = sc;

try {
  const line = await twoWayBusLine(routes, q);
  const copyId = (await duplicate(sc, line.id, `${line.shortName} copy`)).routeId;
  const main = (await get(`/api/routes/${copyId}${q}`)).patterns[0];
  const stops = (await get(`/api/patterns/${main.id}/stops`)).stops;
  const ids = stops.map((s) => s.id);
  // A first stop from another bus line, to put in place of this line's.
  let newFirst = null;
  for (const r of routes.filter((x) => x.modeId === 'bus' && x.id !== line.id)) {
    const other = await get(`/api/routes/${r.id}`);
    const first = (await get(`/api/patterns/${other.patterns[0].id}/stops`)).stops[0];
    if (!ids.includes(first.id)) {
      newFirst = first;
      break;
    }
  }
  assert.ok(newFirst, 'found a stop that is not on the line');

  // ---- Stop search (FR-16) ----
  const search = (text, mode = 'bus', extra = '') =>
    get(
      `/api/baselines/${baseline.id}/stops/search?q=${encodeURIComponent(text)}&mode=${mode}&s=${S}${extra}`,
    );
  {
    assert.deepEqual(await search('a'), [], 'one letter finds nothing');
    const word = newFirst.name.slice(0, 5);
    const near = `&near=${stops[0].lon},${stops[0].lat}`;
    const found = await search(word.toUpperCase(), 'bus', near);
    assert.ok(found.length > 0 && found.length <= 20);
    assert.ok(
      found.some((s) => s.id === newFirst.id),
      'the stop is found by the start of its name',
    );
    for (const s of found) {
      assert.ok(s.name.toLowerCase().includes(word.toLowerCase()), `${s.name} matches "${word}"`);
      assert.equal(typeof s.lon, 'number');
      assert.equal(s.isStation, false);
    }
    // Metres on a flat map are close enough to tell nearer from further; 1% allows for the difference.
    const far = (s) =>
      Math.hypot(
        (s.lon - stops[0].lon) * Math.cos((stops[0].lat * Math.PI) / 180),
        s.lat - stops[0].lat,
      );
    for (let i = 1; i < found.length; i++)
      assert.ok(far(found[i]) >= far(found[i - 1]) * 0.99, 'nearest first');
    step(`stop search by name, nearest first (AC-FR-16.1): ${found.length} for "${word}"`);
  }

  // A stop the scenario added is found for its own kind of line only, and one it deleted is not
  // found at all.
  {
    const before = await sc.head();
    const end = stops[stops.length - 1];
    const prev = stops[stops.length - 2];
    const road = await edit({
      kind: 'addStop',
      name: 'Zzpeer Road',
      modeId: 'bus',
      lon: end.lon + (end.lon - prev.lon) * 0.1,
      lat: end.lat + (end.lat - prev.lat) * 0.1,
    });
    assert.equal(road.status, 200, JSON.stringify(road.body));
    const rail = await edit({
      kind: 'addStop',
      name: 'Zzpeer Junction',
      modeId: 'train',
      lon: end.lon + 0.02,
      lat: end.lat + 0.01,
      platforms: 2,
    });
    assert.equal(rail.status, 200, JSON.stringify(rail.body));

    const forBus = await search('zzpeer', 'bus');
    assert.ok(
      forBus.some((s) => s.id === road.body.stops[0].id),
      'a bus stop the scenario added is found for a bus line',
    );
    assert.deepEqual(
      forBus.filter((s) => /Junction/.test(s.name)).map((s) => s.name),
      [],
      'a train platform the scenario added is not offered to a bus line',
    );
    const forTrain = await search('zzpeer', 'train');
    assert.deepEqual(
      forTrain.map((s) => [s.name, s.isStation]),
      [['Zzpeer Junction Station', true]],
      'for a train line the new station is found, and no bus stop',
    );
    assert.deepEqual(
      await get(`/api/baselines/${baseline.id}/stops/search?q=zzpeer&mode=bus`),
      [],
      'with no scenario open, stops a scenario added are not found',
    );

    const gone = await edit({ kind: 'deleteStop', stopIds: [road.body.stops[0].id] });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.ok(
      !(await search('zzpeer', 'bus')).some((s) => s.id === road.body.stops[0].id),
      'a deleted stop is not found',
    );
    while ((await sc.head()) > before) await sc.undo();
    step('stops the scenario added are found for their own mode; a deleted stop is not found');
  }

  // ---- A last stop replaced by one a little further on keeps the published time as far as the
  // old stop: the stretch still runs past it, so only the bit beyond is estimated. (Found by the
  // owner on 2 Dec: B1 sent on from Wynyard to Central came out 30 minutes longer.) ----
  {
    const before = await sc.head();
    const end = stops[stops.length - 1];
    const prev = stops[stops.length - 2];
    const apart = Math.hypot(
      (end.lon - prev.lon) * Math.cos((end.lat * Math.PI) / 180) * 111320,
      (end.lat - prev.lat) * 110540,
    );
    // 300 m beyond the last stop, carrying on the way the line was heading.
    const scale = 300 / Math.max(1, apart);
    const beyond = await edit({
      kind: 'addStop',
      name: 'Zzpeer Beyond',
      modeId: 'bus',
      lon: end.lon + (end.lon - prev.lon) * scale,
      lat: end.lat + (end.lat - prev.lat) * scale,
    });
    assert.equal(beyond.status, 200, JSON.stringify(beyond.body));
    const onward = [...ids.slice(0, -1), beyond.body.stops[0].id];
    const p = await send('POST', `/api/reshape-preview${q}`, {
      patternId: main.id,
      stopIds: onward,
      bothWays: false,
      followRoads: false,
    });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.match(p.body.stretches, /partly from published trips/, p.body.stretches);
    const sample = (await get(`/api/routes/${copyId}/trips${q}`)).find(
      (t) => t.patternId === main.id,
    );
    const was = await get(`/api/trips/${sample.id}${q}`);
    const done = await edit({
      kind: 'reshape',
      patternId: main.id,
      stopIds: onward,
      bothWays: false,
      followRoads: false,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const now = await get(`/api/trips/${done.body.idMap[sample.id]}${q}`);
    const lastWas = was.stopTimes[was.stopTimes.length - 1];
    const lastNow = now.stopTimes[now.stopTimes.length - 1];
    assert.equal(now.startSecs, was.startSecs, 'the trip leaves when it did');
    assert.ok(
      lastNow.arr >= lastWas.arr,
      `the stop beyond is not reached before the old last stop was (${lastNow.arr} against ${lastWas.arr})`,
    );
    assert.ok(
      lastNow.arr - lastWas.arr <= 300,
      `300 m further on takes no more than 5 minutes longer, not a fresh estimate of the whole stretch (${lastNow.arr - lastWas.arr} s)`,
    );
    while ((await sc.head()) > before) await sc.undo();
    step(
      `a last stop replaced by one 300 m on: ${lastNow.arr - lastWas.arr} s longer; ${p.body.stretches}`,
    );
  }

  // ---- A change that makes trips much longer leaves vehicles whose next trip leaves before they
  // arrive, unless the line's vehicles are worked out again with the change. (Asked for by the
  // owner on 2 Dec: B1 sent on to Central left 179 such clashes.) ----
  {
    const before = await sc.head();
    const end = stops[stops.length - 1];
    const prev = stops[stops.length - 2];
    const apart = Math.hypot(
      (end.lon - prev.lon) * Math.cos((end.lat * Math.PI) / 180) * 111320,
      (end.lat - prev.lat) * 110540,
    );
    // 12 km beyond the last stop: well over half an hour more on every trip.
    const scale = 12000 / Math.max(1, apart);
    const far = await edit({
      kind: 'addStop',
      name: 'Zzpeer Far',
      modeId: 'bus',
      lon: end.lon + (end.lon - prev.lon) * scale,
      lat: end.lat + (end.lat - prev.lat) * scale,
    });
    assert.equal(far.status, 200, JSON.stringify(far.body));
    const longer = {
      kind: 'reshape',
      patternId: main.id,
      stopIds: [...ids, far.body.stops[0].id],
      bothWays: false,
      followRoads: false,
    };
    const onLine = async () => {
      const trips = await get(`/api/routes/${copyId}/trips${q}`);
      const mine = new Set(trips.map((t) => t.id));
      const clashes = (await get(`/api/scenarios/${S}`)).conflicts.filter(
        (c) => c.kind === 'vehicle' && (mine.has(c.tripId) || mine.has(c.otherTripId)),
      );
      return { trips, clashes, vehicles: new Set(trips.map((t) => t.vehicleDayId)).size };
    };
    const tripsBefore = (await onLine()).trips.length;

    const kept = await edit(longer);
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    const left = await onLine();
    assert.ok(
      left.clashes.length > 0,
      'trips half an hour longer on their old vehicles clash with the next trip',
    );
    assert.match(left.clashes[0].title, /next trip leaves before it arrives/);
    await sc.undo();

    const replanned = await edit({ ...longer, replan: true });
    assert.equal(replanned.status, 200, JSON.stringify(replanned.body));
    assert.match(replanned.body.summary, /vehicles worked out again/i);
    const now = await onLine();
    assert.deepEqual(now.clashes, [], 'no vehicle of the line is asked to leave before it arrives');
    assert.equal(now.trips.length, tripsBefore, 'every trip is still there');
    assert.ok(
      now.trips.every((t) => t.vehicleDayId !== null),
      'and every trip has a vehicle',
    );
    assert.ok(now.vehicles >= left.vehicles, 'longer trips do not take fewer vehicles');
    const head = await sc.head();
    await sc.undo();
    assert.equal(
      await sc.head(),
      head - 1,
      'one undo takes back the route and the vehicles together',
    );
    assert.equal((await onLine()).clashes.length, 0);
    while ((await sc.head()) > before) await sc.undo();
    step(
      `a longer route with its vehicles worked out again: ${left.clashes.length} clashes without, none with; ${left.vehicles} vehicles became ${now.vehicles}`,
    );
  }

  // ---- Change route: replace the first stop, with each choice of trip times (FR-17) ----
  const preview = (body) => send('POST', `/api/reshape-preview${q}`, body);
  const replaced = [newFirst.id, ...ids.slice(1)];
  const sample = (await get(`/api/routes/${copyId}/trips${q}`)).find(
    (t) => t.patternId === main.id,
  );
  const was = await get(`/api/trips/${sample.id}${q}`);

  const unchangedFirst = await preview({
    patternId: main.id,
    stopIds: ids.slice(0, -1),
    bothWays: false,
  });
  assert.equal(unchangedFirst.status, 200, JSON.stringify(unchangedFirst.body));
  assert.equal(unchangedFirst.body.firstStop, null, 'no choice when the first stop is the same');

  const p = await preview({ patternId: main.id, stopIds: replaced, bothWays: false });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.added, 1);
  assert.equal(p.body.removed, 1);
  assert.equal(p.body.firstStop.name, newFirst.name);
  step('the preview offers the trip times choice only when the first stop changes (AC-FR-17.1)');

  const kept = await edit({
    kind: 'reshape',
    patternId: main.id,
    stopIds: replaced,
    bothWays: false,
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const keptTrip = await get(`/api/trips/${kept.body.idMap[sample.id]}${q}`);
  assert.equal(keptTrip.stopTimes.length, was.stopTimes.length);
  assert.equal(keptTrip.stopTimes[0].stopId, newFirst.id);
  assert.equal(keptTrip.stopTimes[1].stopId, ids[1]);
  assert.equal(
    keptTrip.stopTimes[1].dep,
    was.stopTimes[1].dep,
    'the unchanged stops keep their times',
  );
  assert.equal(keptTrip.endSecs, was.endSecs);
  // What the preview said the first stop's time would do is what it did: the same way (later or
  // earlier), which is what the screen's wording hangs on.
  const moved = keptTrip.startSecs - was.startSecs;
  assert.notEqual(moved, 0, 'the new first stop is not where the old one was');
  assert.equal(
    Math.sign(p.body.firstStop.shiftSecs),
    Math.sign(moved),
    `the preview said ${p.body.firstStop.shiftSecs} s; this trip's first stop moved ${moved} s`,
  );
  // Only this stop pattern changed: the other direction has its trips as they were.
  assert.equal(
    (await get(`/api/routes/${copyId}/trips${q}`)).filter((t) => t.patternId !== null).length,
    (await get(`/api/routes/${copyId}${q}`)).tripCount,
  );
  await sc.undo();

  const start = await edit({
    kind: 'reshape',
    patternId: main.id,
    stopIds: replaced,
    bothWays: false,
    keepStart: true,
  });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const startTrip = await get(`/api/trips/${start.body.idMap[sample.id]}${q}`);
  assert.equal(startTrip.startSecs, was.startSecs, 'the trip leaves its first stop when it did');
  assert.equal(
    startTrip.stopTimes[1].dep - was.stopTimes[1].dep,
    was.startSecs - keptTrip.startSecs,
    'later stops move by what the first stop would have',
  );
  await sc.undo();
  step('each choice of trip times does what it says (AC-FR-17.2)');

  // A stop moved two places counts as one removed and one added (FR-19).
  const order = [ids[0], ids[2], ids[3], ids[1], ...ids.slice(4)];
  const m = await preview({ patternId: main.id, stopIds: order, bothWays: false });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(m.body.added, 1);
  assert.equal(m.body.removed, 1);
  assert.equal(m.body.firstStop, null);
  assert.deepEqual(
    m.body.stops.map((s) => s.id),
    order,
  );
  step('a moved stop counts as one removed and one added (AC-FR-19.1)');

  console.log('\nAll change route checks passed.');
} finally {
  await sc.remove();
}
