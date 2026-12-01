// End-to-end check of steering the path of a route change (asked for by the owner, 2 Dec 2026):
// pulling it through a point between two stops, and having new stretches follow the roads the
// line's other direction uses.
// Usage: node apps/api/test/route-path.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import { duplicate, get, openScenario, send, step, twoWayBusLine } from './line-e2e-client.mjs';

const sc = await openScenario('route path e2e');
const { routes, q, edit } = sc;

/** Metres between two places, near enough for a few kilometres. */
const metres = (a, b) =>
  Math.hypot(
    (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180) * 111320,
    (a.lat - b.lat) * 110540,
  );
/** How close a path comes to a place, going by its corners. */
const nearest = (coords, place) =>
  Math.min(...coords.map(([lon, lat]) => metres({ lon, lat }, place)));
/** A place `along` of the way from a to b, and `aside` metres off to one side. */
const beside = (a, b, along, aside) => {
  const length = Math.max(1, metres(a, b));
  const east = ((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180) * 111320) / length;
  const north = ((b.lat - a.lat) * 110540) / length;
  return {
    lon:
      a.lon +
      (b.lon - a.lon) * along +
      (-north * aside) / (Math.cos((a.lat * Math.PI) / 180) * 111320),
    lat: a.lat + (b.lat - a.lat) * along + (east * aside) / 110540,
  };
};

try {
  const line = await twoWayBusLine(routes, q);
  const copyId = (await duplicate(sc, line.id, `${line.shortName} copy`)).routeId;
  const copy = await get(`/api/routes/${copyId}${q}`);
  const main = copy.patterns[0];
  const stops = (await get(`/api/patterns/${main.id}/stops`)).stops;
  const ids = stops.map((s) => s.id);
  const preview = (body) =>
    send('POST', `/api/reshape-preview${q}`, { followRoads: false, ...body });
  const reshape = (body) => edit({ kind: 'reshape', followRoads: false, bothWays: false, ...body });

  // ---- The path pulled through a point between two stops the line keeps ----
  {
    const before = await sc.head();
    const k = Math.min(2, stops.length - 2);
    // Off to one side by as far as the two stops are apart, so the way round is clearly longer.
    const aside = Math.max(600, metres(stops[k], stops[k + 1]));
    const via = { after: k, ...beside(stops[k], stops[k + 1], 0.5, aside) };
    const same = { patternId: main.id, stopIds: ids, bothWays: false };
    assert.equal((await preview(same)).status, 400, 'with nothing moved there is nothing to do');
    assert.equal(
      (await preview({ ...same, via: [{ ...via, after: 99 }] })).status,
      400,
      'a point that is between no two stops is no change either',
    );
    const p = await preview({ ...same, via: [via] });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual([p.body.added, p.body.removed], [0, 0], 'the stops are as they were');
    assert.ok(nearest(p.body.coords, via) < 30, 'the path passes through the point');
    assert.match(p.body.change, /longer/, `the way round takes longer: ${p.body.change}`);

    const sample = (await get(`/api/routes/${copyId}/trips${q}`)).find(
      (t) => t.patternId === main.id,
    );
    const was = await get(`/api/trips/${sample.id}${q}`);
    const done = await reshape({ patternId: main.id, stopIds: ids, via: [via] });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const now = await get(`/api/trips/${done.body.idMap[sample.id]}${q}`);
    assert.deepEqual(
      now.stopTimes.map((s) => s.stopId),
      was.stopTimes.map((s) => s.stopId),
    );
    assert.deepEqual(
      now.stopTimes.slice(0, k + 1).map((s) => s.dep),
      was.stopTimes.slice(0, k + 1).map((s) => s.dep),
      'stops before the pulled stretch keep their times',
    );
    assert.ok(now.stopTimes[k + 1].arr > was.stopTimes[k + 1].arr, 'the stop after it is later');
    while ((await sc.head()) > before) await sc.undo();
    step(`the path pulled through a point ${Math.round(aside)} m off the line: ${p.body.change}`);
  }

  // ---- A new stretch that follows the roads the other direction uses ----
  {
    const before = await sc.head();
    const end = stops[stops.length - 1];
    const prev = stops[stops.length - 2];
    // A new terminus 1.5 km beyond the last stop, reached by way of a point 500 m off to one side.
    const beyond = beside(prev, end, 1 + 1500 / Math.max(1, metres(prev, end)), 0);
    const added = await edit({ kind: 'addStop', name: 'Zzpeer Path', modeId: 'bus', ...beyond });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    const terminus = added.body.stops[0];
    const via = { after: ids.length - 1, ...beside(end, beyond, 0.5, 500) };
    const out = await reshape({ patternId: main.id, stopIds: [...ids, terminus.id], via: [via] });
    assert.equal(out.status, 200, JSON.stringify(out.body));

    // The other direction: the stop pattern that starts where this one ended.
    let back = null;
    for (const p of (await get(`/api/routes/${copyId}${q}`)).patterns) {
      const its = (await get(`/api/patterns/${p.id}/stops`)).stops;
      if (!its.some((s) => s.id === terminus.id) && metres(its[0], end) < 300) back = its;
    }
    assert.ok(back, 'found the stop pattern that runs the other way');
    const backPattern = (await get(`/api/routes/${copyId}${q}`)).patterns.find(
      (p) => p.firstStop === back[0].name && p.stopCount === back.length,
    );
    const from = { patternId: backPattern.id, stopIds: [terminus.id, ...back.map((s) => s.id)] };
    const plain = await preview({ ...from, bothWays: false });
    assert.equal(plain.status, 200, JSON.stringify(plain.body));
    assert.ok(
      nearest(plain.body.coords, via) > 300,
      'left to itself the new stretch does not go by way of the point',
    );
    const mirrored = await preview({ ...from, bothWays: false, likeOtherWay: true });
    assert.equal(mirrored.status, 200, JSON.stringify(mirrored.body));
    assert.ok(
      nearest(mirrored.body.coords, via) < 40,
      `asked to, it takes the other direction's path (${Math.round(nearest(mirrored.body.coords, via))} m from the point)`,
    );
    const first = mirrored.body.coords[0];
    assert.ok(
      metres({ lon: first[0], lat: first[1] }, terminus) < 30,
      'and still starts at the new terminus',
    );
    while ((await sc.head()) > before) await sc.undo();
    step("a new stretch follows the other direction's path when asked to");
  }

  console.log('\nAll route path checks passed.');
} finally {
  await sc.remove();
}
