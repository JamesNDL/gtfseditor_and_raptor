// End-to-end check of changing the route of some of a stop pattern's trips: only the picked trips
// move to the new stop pattern, the trips their vehicles run next can follow, and trips moved later
// join the stop pattern that already runs the same stops.
// Usage: node apps/api/test/some-trips.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import { duplicate, get, openScenario, send, step, twoWayBusLine } from './line-e2e-client.mjs';

const sc = await openScenario('some trips e2e');
const { routes, q, edit } = sc;

try {
  const line = await twoWayBusLine(routes, q);
  const copyId = (await duplicate(sc, line.id, `${line.shortName} copy`)).routeId;
  const tripsOf = () => get(`/api/routes/${copyId}/trips${q}`);
  const patternsOf = async () => (await get(`/api/routes/${copyId}${q}`)).patterns;
  // The stop pattern with the most trips, and its trips in the order they leave.
  const main = (await patternsOf()).sort((a, b) => b.tripCount - a.tripCount)[0];
  const mine = (await tripsOf()).filter((t) => t.patternId === main.id);
  assert.ok(mine.length >= 4, `the stop pattern has trips to pick from (${mine.length})`);
  const ids = (await get(`/api/patterns/${main.id}/stops`)).stops.map((s) => s.id);
  assert.ok(ids.length >= 4, 'and stops to take one out of');
  // The change: the stop before the last is taken out.
  const shorter = [...ids.slice(0, -2), ids[ids.length - 1]];
  const everySecond = mine.filter((_, i) => i % 2 === 0).map((t) => t.id);
  const change = { kind: 'reshape', patternId: main.id, stopIds: shorter, followRoads: false };

  // ---- The preview counts only the picked trips. ----
  {
    const p = await send('POST', `/api/reshape-preview${q}`, {
      ...change,
      bothWays: false,
      tripIds: everySecond,
    });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.trips, everySecond.length, 'the picked trips');
    assert.equal(p.body.ofTrips, mine.length, 'out of all the stop pattern has');
    const none = await send('POST', `/api/reshape-preview${q}`, {
      ...change,
      bothWays: false,
      tripIds: [],
    });
    assert.equal(none.status, 400, 'no trips picked is refused');
    const wrong = (await tripsOf()).find((t) => t.patternId !== main.id);
    const other = await send('POST', `/api/reshape-preview${q}`, {
      ...change,
      bothWays: false,
      tripIds: [wrong.id],
    });
    assert.equal(other.status, 400, "another stop pattern's trip is refused");
    step(`the preview counts ${p.body.trips} of ${p.body.ofTrips} trips`);
  }

  // ---- Only the picked trips move; the rest stay on the stop pattern as they were. ----
  let variantId;
  {
    const before = await patternsOf();
    const done = await edit({ ...change, bothWays: false, tripIds: everySecond });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.match(done.body.summary, new RegExp(`${everySecond.length} of ${mine.length} trips`));
    const now = await tripsOf();
    const moved = everySecond.map((id) => now.find((t) => t.id === done.body.idMap[id]));
    assert.ok(moved.every(Boolean), 'each picked trip has its copy');
    variantId = moved[0].patternId;
    assert.notEqual(variantId, main.id);
    assert.ok(
      moved.every((t) => t.patternId === variantId && t.stopCount === shorter.length),
      'the picked trips run the new stop pattern',
    );
    const stayed = mine.filter((t) => !everySecond.includes(t.id));
    for (const t of stayed) {
      const same = now.find((x) => x.id === t.id);
      assert.ok(same && same.patternId === main.id, `trip ${t.id} is untouched`);
    }
    const after = await patternsOf();
    assert.equal(after.length, before.length + 1, 'the line has one more stop pattern');
    assert.equal(after.find((p) => p.id === main.id).tripCount, stayed.length);
    assert.equal(after.find((p) => p.id === variantId).tripCount, everySecond.length);
    step(`${everySecond.length} of ${mine.length} trips moved to a new stop pattern`);
  }

  // ---- One more trip given the same stops joins that stop pattern; no second one is made. ----
  {
    const left = (await tripsOf()).filter((t) => t.patternId === main.id);
    const before = await patternsOf();
    const p = await send('POST', `/api/reshape-preview${q}`, {
      ...change,
      bothWays: false,
      tripIds: [left[0].id],
    });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.joins, true, 'the preview says the trip joins a stop pattern');
    const done = await edit({ ...change, bothWays: false, tripIds: [left[0].id] });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.match(done.body.summary, /already runs these stops/);
    const now = await tripsOf();
    assert.equal(now.find((t) => t.id === done.body.idMap[left[0].id]).patternId, variantId);
    const after = await patternsOf();
    assert.equal(after.length, before.length, 'no new stop pattern');
    assert.equal(after.find((x) => x.id === variantId).tripCount, everySecond.length + 1);
    await sc.undo();
    const back = await patternsOf();
    assert.equal(back.find((x) => x.id === variantId).tripCount, everySecond.length);
    assert.equal(back.find((x) => x.id === main.id).tripCount, left.length, 'undo puts it back');
    step('a trip moved later joins the stop pattern that already runs the stops');
  }

  // ---- Undo puts every picked trip back. ----
  {
    await sc.undo();
    const back = await patternsOf();
    assert.equal(back.find((x) => x.id === main.id).tripCount, mine.length);
    assert.ok(!back.some((x) => x.id === variantId), 'the new stop pattern is gone');
    step('undo puts the picked trips back');
  }

  // ---- With the other direction: only the trips the picked trips' vehicles run next follow. ----
  {
    const all = await tripsOf();
    const byVehicle = new Map();
    for (const t of all) {
      if (t.vehicleDayId === null) continue;
      if (!byVehicle.has(t.vehicleDayId)) byVehicle.set(t.vehicleDayId, []);
      byVehicle.get(t.vehicleDayId).push(t);
    }
    // The trip each trip's vehicle runs next on this line, where it goes the other way.
    const nextOf = (t) => {
      const day = byVehicle.get(t.vehicleDayId) ?? [];
      const next = day[day.findIndex((x) => x.id === t.id) + 1];
      return next && next.direction !== t.direction ? next : null;
    };
    const withNext = mine.filter((t) => nextOf(t));
    if (!withNext.length) {
      step('(skipped: no vehicle of this line turns round onto the other direction)');
    } else {
      const picked = withNext.slice(0, 2);
      const p = await send('POST', `/api/reshape-preview${q}`, {
        ...change,
        bothWays: true,
        tripIds: picked.map((t) => t.id),
      });
      assert.equal(p.status, 200, JSON.stringify(p.body));
      if (p.body.otherWay && 'trips' in p.body.otherWay) {
        // The other direction's stop pattern that is changed takes some or all of the next trips.
        assert.ok(
          p.body.otherWay.trips >= 1 && p.body.otherWay.trips <= picked.length,
          `the other direction changes only trips run next (${p.body.otherWay.trips})`,
        );
        const done = await edit({ ...change, bothWays: true, tripIds: picked.map((t) => t.id) });
        assert.equal(done.status, 200, JSON.stringify(done.body));
        const followers = picked.map(nextOf).filter((n) => done.body.idMap[n.id]);
        assert.equal(followers.length, p.body.otherWay.trips);
        assert.equal(
          Object.keys(done.body.idMap).length,
          picked.length + followers.length,
          'nothing else was rebuilt',
        );
        await sc.undo();
        step(`${followers.length} trip(s) run next by the same vehicles changed with them`);
      } else {
        step(`(the other direction was not changed: ${JSON.stringify(p.body.otherWay)})`);
      }
    }
  }

  console.log('\nAll some-trips checks passed.');
} finally {
  await sc.remove();
}
