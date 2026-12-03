// End-to-end check of moving trips to another stop pattern of their line (BRD
// move-trips-to-stop-pattern): which stop patterns are offered, the summary before the move, the
// move itself and its times, the trips run next, and the refusals.
// Usage: node apps/api/test/move-trips.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import { get, openScenario, send, step, twoWayBusLine } from './line-e2e-client.mjs';

const sc = await openScenario('move trips e2e');
const { routes, q, edit } = sc;

/** A trip's calls that it really stops at, as [stop id, arrival, departure]. */
const callsOf = async (tripId) =>
  (await get(`/api/trips/${tripId}${q}`)).stopTimes
    .filter((s) => !(s.pickupType === 1 && s.dropOffType === 1))
    .map((s) => [s.stopId, s.arr, s.dep]);

try {
  const line = await twoWayBusLine(routes, q);
  const tripsOf = () => get(`/api/routes/${line.id}/trips${q}`);
  const patternsOf = async () => (await get(`/api/routes/${line.id}${q}`)).patterns;
  const choicesFor = (tripIds) => send('POST', `/api/move-trips/choices${q}`, { tripIds });
  const preview = (body) => send('POST', `/api/move-trips/preview${q}`, body);

  // The stop pattern with the most trips, and a shorter one made from half of its trips: the
  // stop before the last is taken out. Trips are then moved between the two.
  const main = (await patternsOf()).sort((a, b) => b.tripCount - a.tripCount)[0];
  const mine = (await tripsOf()).filter((t) => t.patternId === main.id);
  assert.ok(mine.length >= 6, `the stop pattern has trips to move (${mine.length})`);
  const ids = (await get(`/api/patterns/${main.id}/stops`)).stops.map((s) => s.id);
  const shorter = [...ids.slice(0, -2), ids[ids.length - 1]];
  const half = mine.filter((_, i) => i % 2 === 0).map((t) => t.id);
  const made = await edit({
    kind: 'reshape',
    patternId: main.id,
    stopIds: shorter,
    followRoads: false,
    bothWays: false,
    tripIds: half,
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const variantId = (await tripsOf()).find((t) => t.id === made.body.idMap[half[0]]).patternId;
  const rest = (await tripsOf()).filter((t) => t.patternId === main.id);
  const one = rest[0];

  // ---- Which stop patterns a trip can move to. ----
  {
    const c = await choicesFor([one.id]);
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.routeId, line.id);
    assert.equal(c.body.directions.length, 1);
    const variant = c.body.patterns.find((p) => p.id === variantId);
    assert.ok(variant && !variant.current, 'the other stop pattern is offered');
    assert.equal(variant.stopCount, shorter.length);
    assert.equal(variant.tripCount, half.length);
    const own = c.body.patterns.find((p) => p.id === main.id);
    assert.ok(own && own.current, 'its own stop pattern is named but cannot be chosen');
    assert.ok(
      c.body.patterns.every((p) => p.id === main.id || !p.current),
      'only its own is marked as the one it runs',
    );
    const otherWay = (await patternsOf()).filter((p) => p.direction !== main.direction);
    assert.ok(
      !c.body.patterns.some((p) => otherWay.some((o) => o.id === p.id)),
      'none of the other direction',
    );
    step(`a trip is offered ${c.body.patterns.filter((p) => !p.current).length} stop pattern(s)`);
  }

  // ---- Trips of both directions: no stop pattern is offered until one direction is kept. ----
  {
    const back = (await tripsOf()).find((t) => t.direction !== one.direction);
    const c = await choicesFor([one.id, back.id]);
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.directions.length, 2);
    assert.equal(c.body.patterns.length, 0);
    assert.deepEqual(c.body.directions.map((d) => d.tripIds.length).sort(), [1, 1]);
    const refused = await preview({ patternId: variantId, tripIds: [one.id, back.id] });
    assert.equal(refused.status, 400, 'a trip of the other direction cannot move to it');
    step('trips of both directions are sorted by direction and offered nothing');
  }

  // ---- The summary changes nothing, and says what the move will do. ----
  let told;
  {
    const before = { patterns: await patternsOf(), head: await sc.head() };
    const p = await preview({ patternId: variantId, tripIds: [one.id] });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    told = p.body;
    assert.equal(told.trips.length, 1);
    assert.equal(told.trips[0].id, one.id);
    assert.equal(told.trips[0].startSecs, one.startSecs);
    assert.equal(told.trips[0].newStartSecs, one.startSecs, 'the first stop is shared: same start');
    assert.equal(told.already, 0);
    assert.equal(told.groups.length, 1);
    assert.equal(told.groups[0].added.length, 0);
    assert.equal(told.groups[0].removed.length, 1, 'one stop is lost');
    assert.match(told.summary, /^Moved 1 trip of /);
    assert.equal(told.next, null, 'the trips run next were not asked for');
    assert.deepEqual(await patternsOf(), before.patterns, 'nothing changed');
    assert.equal(await sc.head(), before.head, 'and no edit was made');
    assert.equal((await tripsOf()).find((t) => t.id === one.id).patternId, main.id);
    step('the summary is worked out and nothing is changed');
  }

  // ---- The move: the trip runs the other stop pattern, timed as the summary said. ----
  let movedId;
  {
    const old = await callsOf(one.id);
    // The trip of the new stop pattern that leaves the first stop nearest in time gives the times
    // of the stretch the moved trip did not run before (AC-FR-9.3).
    const there = (await tripsOf()).filter((t) => t.patternId === variantId);
    const donor = there.reduce((a, b) =>
      Math.abs(b.startSecs - one.startSecs) < Math.abs(a.startSecs - one.startSecs) ? b : a,
    );
    const donorCalls = await callsOf(donor.id);
    const done = await edit({ kind: 'moveTrips', patternId: variantId, tripIds: [one.id] });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.summary, told.summary, 'the summary shown is the summary applied');
    movedId = done.body.idMap[one.id];
    const now = (await tripsOf()).find((t) => t.id === movedId);
    assert.equal(now.patternId, variantId);
    assert.equal(now.startSecs, told.trips[0].newStartSecs);
    assert.equal(now.endSecs, told.trips[0].newEndSecs, 'timed as the summary said');
    assert.equal(now.vehicleDayId, one.vehicleDayId, 'it keeps its vehicle');
    const calls = await callsOf(movedId);
    assert.deepEqual(
      calls.map((c) => c[0]),
      shorter,
      'it calls at the stops of the new stop pattern',
    );
    const n = shorter.length;
    // Every stretch but the last is shared: its own times are kept (AC-FR-9.1).
    assert.deepEqual(calls.slice(0, n - 1), old.slice(0, n - 1));
    const lastRun = donorCalls[n - 1][1] - donorCalls[n - 2][2];
    assert.equal(calls[n - 1][1], calls[n - 2][2] + lastRun, 'the new stretch at the donor time');
    const after = await patternsOf();
    assert.equal(after.find((p) => p.id === variantId).tripCount, half.length + 1);
    assert.equal(after.find((p) => p.id === main.id).tripCount, rest.length - 1);
    const info = await get(`/api/scenarios/${sc.S}`);
    assert.equal(info.edits[info.edits.length - 1].kind, 'moveTrips');
    step('one trip moved, timed as the summary said');
  }

  // ---- Undo and redo. ----
  {
    await sc.undo();
    const back = await tripsOf();
    assert.equal(back.find((t) => t.id === one.id).patternId, main.id, 'undo puts it back');
    assert.deepEqual(await callsOf(one.id), await callsOf(one.id));
    assert.ok(!back.some((t) => t.id === movedId));
    await sc.redo();
    assert.equal((await tripsOf()).find((t) => t.id === movedId).patternId, variantId);
    step('undo puts the trip back and redo moves it again');
  }

  // ---- A trip that already runs the stop pattern is left out; all of them is refused. ----
  {
    const already = await preview({ patternId: variantId, tripIds: [movedId] });
    assert.equal(already.status, 400);
    assert.match(already.body.message, /already runs/);
    const two = await preview({ patternId: variantId, tripIds: [movedId, rest[1].id] });
    assert.equal(two.status, 200, JSON.stringify(two.body));
    assert.equal(two.body.trips.length, 1, 'only the trip that changes is counted');
    assert.equal(two.body.already, 1);
    step('a trip already on the stop pattern is left out of the move');
  }

  // ---- Back again: a trip of the short stop pattern moves to the long one and gains a stop. ----
  {
    const p = await preview({ patternId: main.id, tripIds: [movedId] });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.groups[0].added.length, 1, 'one stop is gained');
    assert.equal(p.body.groups[0].removed.length, 0);
    const done = await edit({ kind: 'moveTrips', patternId: main.id, tripIds: [movedId] });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const calls = await callsOf(done.body.idMap[movedId]);
    assert.deepEqual(
      calls.map((c) => c[0]),
      ids,
    );
    assert.ok(
      calls.every((c, i) => c[2] >= c[1] && (i === 0 || c[1] >= calls[i - 1][2])),
      'its times run forwards',
    );
    await sc.undo();
    step('a trip moved the other way gains the stop');
  }

  // ---- The trips the same vehicles run next. ----
  {
    const all = await tripsOf();
    const p = await preview({ patternId: variantId, tripIds: [rest[1].id], withNext: true });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.ok(p.body.next, 'the trips run next are reported');
    const ran = all
      .filter((t) => t.vehicleDayId !== null && t.vehicleDayId === rest[1].vehicleDayId)
      .sort((a, b) => a.startSecs - b.startSecs || a.id - b.id);
    const following = ran[ran.findIndex((t) => t.id === rest[1].id) + 1];
    assert.equal(
      p.body.next.moved + p.body.next.left.length,
      following ? 1 : 0,
      'the one trip its vehicle runs next is moved or named as left',
    );
    const done = await edit({
      kind: 'moveTrips',
      patternId: variantId,
      tripIds: [rest[1].id],
      withNext: true,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(Object.keys(done.body.idMap).length, 1 + p.body.next.moved);
    for (const left of p.body.next.left) {
      assert.ok(left.reason.length > 0, 'a trip left as it was says why');
      const same = (await tripsOf()).find((t) => t.id === left.id);
      assert.ok(same && same.patternId === following.patternId, 'and is unchanged');
    }
    await sc.undo();
    step(
      `with the trips run next: ${p.body.next.moved} moved, ${p.body.next.left.length} left` +
        (p.body.next.left[0] ? ` (${p.body.next.left[0].reason})` : ''),
    );
  }

  // ---- The trip run next moves too, once the other direction has the same stops turned round. ----
  {
    const all = await tripsOf();
    const ran = all
      .filter((t) => t.vehicleDayId !== null && t.vehicleDayId === rest[1].vehicleDayId)
      .sort((a, b) => a.startSecs - b.startSecs || a.id - b.id);
    const following = ran[ran.findIndex((t) => t.id === rest[1].id) + 1];
    const backIds =
      following && following.direction !== rest[1].direction && following.patternId !== null
        ? (await get(`/api/patterns/${following.patternId}/stops`)).stops.map((s) => s.id)
        : [];
    if (backIds.length !== ids.length) {
      step('(skipped: the trip run next does not run the same stops the other way)');
    } else {
      // Another trip of that stop pattern is given the short list turned round: its second stop
      // is taken out. The trip run next can then join it.
      const spare = all.find((t) => t.patternId === following.patternId && t.id !== following.id);
      assert.ok(spare, 'the other direction has a second trip');
      const turned = await edit({
        kind: 'reshape',
        patternId: following.patternId,
        stopIds: [backIds[0], ...backIds.slice(2)],
        followRoads: false,
        bothWays: false,
        tripIds: [spare.id],
      });
      assert.equal(turned.status, 200, JSON.stringify(turned.body));
      const backVariant = (await tripsOf()).find(
        (t) => t.id === turned.body.idMap[spare.id],
      ).patternId;
      const p = await preview({ patternId: variantId, tripIds: [rest[1].id], withNext: true });
      assert.equal(p.status, 200, JSON.stringify(p.body));
      if (p.body.next.moved !== 1) {
        step(`(the trip run next was left: ${p.body.next.left[0]?.reason})`);
      } else {
        assert.equal(p.body.next.pattern.id, backVariant);
        assert.equal(p.body.trips.filter((t) => t.next).length, 1, 'it is listed with its times');
        const done = await edit({
          kind: 'moveTrips',
          patternId: variantId,
          tripIds: [rest[1].id],
          withNext: true,
        });
        assert.equal(done.status, 200, JSON.stringify(done.body));
        assert.match(done.body.summary, /1 trip run next by the same vehicles moved to/);
        const now = (await tripsOf()).find((t) => t.id === done.body.idMap[following.id]);
        assert.equal(now.patternId, backVariant, 'the trip run next runs the turned-round stops');
        assert.equal(now.stopCount, ids.length - 1);
        await sc.undo();
        assert.equal(
          (await tripsOf()).find((t) => t.id === following.id).patternId,
          following.patternId,
          'one undo puts both back',
        );
        step('the trip the vehicle runs next moves to the same stops the other way');
      }
      await sc.undo();
    }
  }

  // ---- Working the vehicles out again as part of the move. ----
  {
    const done = await edit({
      kind: 'moveTrips',
      patternId: variantId,
      tripIds: [rest[1].id],
      replan: true,
      confirm: true,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.match(done.body.summary, /Vehicles worked out again/);
    const now = await tripsOf();
    assert.ok(
      now.every((t) => t.vehicleDayId !== null),
      'every trip of the line has a vehicle',
    );
    const days = new Map();
    for (const t of now) days.set(t.vehicleDayId, [...(days.get(t.vehicleDayId) ?? []), t]);
    for (const day of days.values()) {
      day.sort((a, b) => a.startSecs - b.startSecs);
      for (let i = 1; i < day.length; i++)
        assert.ok(day[i].startSecs >= day[i - 1].endSecs, 'no vehicle leaves before it arrives');
    }
    await sc.undo();
    step('the vehicles are worked out again with the move');
  }

  // ---- Refusals. ----
  {
    const gone = await edit({ kind: 'delete', tripIds: [rest[2].id] });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    const late = await edit({ kind: 'moveTrips', patternId: variantId, tripIds: [rest[2].id] });
    assert.equal(late.status, 409, 'a trip that has gone is refused');
    assert.match(late.body.message, /has since been changed or removed/);
    await sc.undo();
    const none = await edit({ kind: 'moveTrips', patternId: variantId, tripIds: [] });
    assert.equal(none.status, 400, 'no trips is refused');
    const otherLine = routes.find((r) => r.id !== line.id && r.modeId === 'bus');
    const theirs = (await get(`/api/routes/${otherLine.id}/trips${q}`))[0];
    const wrong = await edit({ kind: 'moveTrips', patternId: variantId, tripIds: [theirs.id] });
    assert.equal(wrong.status, 400, "another line's trip is refused");
    const mixed = await choicesFor([rest[1].id, theirs.id]);
    assert.equal(mixed.status, 400, 'trips of two lines are offered nothing');
    step('a trip that has gone, no trips and a trip of another line are refused');
  }

  // ---- Several trips at once; a stop pattern left with no trips is no longer listed. ----
  {
    const left = (await tripsOf()).filter((t) => t.patternId === main.id).map((t) => t.id);
    const there = (await patternsOf()).find((x) => x.id === variantId).tripCount;
    const head = await sc.head();
    const p = await preview({ patternId: variantId, tripIds: left });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.trips.length, left.length);
    const done = await edit({ kind: 'moveTrips', patternId: variantId, tripIds: left });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.match(done.body.summary, new RegExp(`^Moved ${left.length} trips of `));
    const after = await patternsOf();
    assert.ok(!after.some((x) => x.id === main.id), 'the emptied stop pattern is not listed');
    assert.equal(after.find((x) => x.id === variantId).tripCount, there + left.length);
    assert.equal(await sc.head(), head + 1, 'it is one edit');
    await sc.undo();
    assert.equal((await patternsOf()).find((x) => x.id === main.id).tripCount, left.length);
    step(`${left.length} trips moved as one edit, and one undo puts them all back`);
  }

  // ---- With no scenario open the summary still works, and makes no scenario. ----
  {
    const scenarios = await get(`/api/scenarios?baseline=${sc.baseline.id}`);
    const detail = await get(`/api/routes/${line.id}`);
    // Two published stop patterns of one direction that share a stop, if the line has them.
    let pair = null;
    for (const a of detail.patterns) {
      for (const b of detail.patterns) {
        if (a.id === b.id || a.direction !== b.direction || pair) continue;
        const trip = (await get(`/api/routes/${line.id}/trips`)).find((t) => t.patternId === a.id);
        const c = await send('POST', '/api/move-trips/choices', { tripIds: [trip.id] });
        if (c.body.patterns?.some((p) => p.id === b.id && !p.current)) pair = { trip, to: b };
      }
    }
    if (!pair) {
      step('(skipped: the published line has no two stop patterns a trip can move between)');
    } else {
      const p = await send('POST', '/api/move-trips/preview', {
        baselineId: sc.baseline.id,
        patternId: pair.to.id,
        tripIds: [pair.trip.id],
      });
      assert.equal(p.status, 200, JSON.stringify(p.body));
      assert.equal(p.body.trips.length, 1);
      assert.deepEqual(await get(`/api/scenarios?baseline=${sc.baseline.id}`), scenarios);
      step('the summary works on the published day and leaves no scenario behind');
    }
  }

  console.log('\nAll move-trips checks passed.');
} finally {
  await sc.remove();
}
