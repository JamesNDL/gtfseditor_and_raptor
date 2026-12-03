// End-to-end check of what a route change does to trip times and vehicles when a stop is replaced
// or the route is made longer: the published time is kept over shared road, and the line's vehicles
// can be worked out again with the change.
// Usage: node apps/api/test/route-times.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import { duplicate, get, openScenario, send, step, twoWayBusLine } from './line-e2e-client.mjs';

const sc = await openScenario('route times e2e');
const { routes, S, q, edit } = sc;

try {
  const line = await twoWayBusLine(routes, q);
  const copyId = (await duplicate(sc, line.id, `${line.shortName} copy`)).routeId;
  const main = (await get(`/api/routes/${copyId}${q}`)).patterns[0];
  const stops = (await get(`/api/patterns/${main.id}/stops`)).stops;
  const ids = stops.map((s) => s.id);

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
    const asPublished = (await onLine()).trips;
    const tripsBefore = asPublished.length;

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
    // Only trips whose vehicle can no longer run them are moved: the trips the change did not
    // touch stay on the vehicles they had. (Found by the owner on 3 Dec: B1, which shares most of
    // its buses with other lines, was said to add 75 vehicles.)
    const untouched = asPublished.filter((t) => t.patternId !== main.id);
    assert.ok(untouched.length > 0, 'the line has trips the change does not touch');
    for (const t of untouched) {
      const same = now.trips.find((x) => x.id === t.id);
      assert.ok(same, `trip ${t.id}, which was not changed, is still the same trip`);
      assert.equal(same.vehicleDayId, t.vehicleDayId, `and trip ${t.id} is on the vehicle it had`);
    }
    const stayed = asPublished
      .filter((t) => t.patternId === main.id)
      .filter((t) => {
        const copy = now.trips.find((x) => x.id === replanned.body.idMap[t.id]);
        return copy && copy.vehicleDayId === t.vehicleDayId;
      }).length;
    assert.ok(
      now.vehicles - left.vehicles < asPublished.length - untouched.length,
      'fewer vehicles are added than trips were changed',
    );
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
      `a longer route with its vehicles worked out again: ${left.clashes.length} clashes without, none with; ${left.vehicles} vehicles became ${now.vehicles}; ${stayed} changed trips stayed on their vehicle`,
    );
  }

  console.log('\nAll route time checks passed.');
} finally {
  await sc.remove();
}
