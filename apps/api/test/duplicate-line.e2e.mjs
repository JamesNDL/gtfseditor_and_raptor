// End-to-end check of BRD duplicate-line against a running API and an imported baseline: duplicate
// a line, rename it, delete a stop pattern, replace and move stops in Change route, search stops.
// Usage: node apps/api/test/duplicate-line.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';

const API = process.env.API ?? 'http://localhost:3001';
const get = async (path) => {
  const res = await fetch(API + path);
  assert.equal(res.status, 200, `${path} responded ${res.status}: ${await res.clone().text()}`);
  return res.json();
};
const send = async (method, path, body) => {
  const res = await fetch(API + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};
const step = (name) => console.log(`ok  ${name}`);

const [baseline] = await get('/api/baselines');
const routes = await get(`/api/baselines/${baseline.id}/routes`);
const created = await send('POST', '/api/scenarios', {
  baselineId: baseline.id,
  name: 'duplicate line e2e',
});
assert.equal(created.status, 200);
const S = created.body.id;
const q = `?s=${S}`;
const edit = (body) => send('POST', `/api/scenarios/${S}/edits`, body);
const head = async () => (await get(`/api/scenarios/${S}`)).head;
const patternStops = async (id) => (await get(`/api/patterns/${id}/stops`)).stops.map((s) => s.id);
// Stop patterns with their trip counts, in a set order (the API lists them by trip count, and ties can fall either way).
const counts = (patterns) => patterns.map((p) => [p.id, p.tripCount]).sort((a, b) => a[0] - b[0]);
const byWayAndTime = (a, b) =>
  a.direction - b.direction || a.startSecs - b.startSecs || a.id - b.id;

try {
  // A two-way bus line with more than one stop pattern each way (389 in the test feed).
  let line = null;
  for (const r of routes.filter((x) => x.modeId === 'bus')) {
    const d = await get(`/api/routes/${r.id}${q}`);
    if (
      d.directions.length === 2 &&
      d.patterns.length > 2 &&
      (!line || d.tripCount < line.tripCount)
    )
      line = d;
  }
  assert.ok(line, 'found a two-way bus line with several stop patterns');
  const tripsWere = (await get(`/api/routes/${line.id}/trips${q}`)).sort(byWayAndTime);
  const totalWere = (await get(`/api/scenarios/${S}`)).stats.trips;

  // ---- Duplicate line (FR-1 to FR-7) ----
  const dup = (body) => edit({ kind: 'duplicateLine', routeId: line.id, ...body });
  for (const [bad, why] of [
    [{ name: '', offsetMins: 0 }, 'an empty name'],
    [{ name: '   ', offsetMins: 0 }, 'a name of spaces'],
    [{ name: 'X', offsetMins: 121 }, 'an offset over 120'],
    [{ name: 'X', offsetMins: -121 }, 'an offset under -120'],
    [{ name: 'X', offsetMins: 1.5 }, 'an offset that is not whole minutes'],
  ]) {
    assert.equal((await dup(bad)).status, 400, `${why} is refused`);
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

  await send('POST', `/api/scenarios/${S}/undo`);
  assert.ok(
    !(await get(`/api/baselines/${baseline.id}/routes${q}`)).some((r) => r.id === copyId),
    'undo removes the new line',
  );
  assert.equal((await get(`/api/scenarios/${S}`)).stats.trips, totalWere);
  await send('POST', `/api/scenarios/${S}/redo`);
  assert.ok((await get(`/api/baselines/${baseline.id}/routes${q}`)).some((r) => r.id === copyId));
  assert.equal((await get(`/api/routes/${copyId}${q}`)).tripCount, line.tripCount);
  step('undo removes the copy and redo brings it back (AC-FR-7.1)');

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
    while ((await head()) > before) await send('POST', `/api/scenarios/${S}/undo`);
    step('a long name is cut to 40; a trip before the start of the day is refused (AC-FR-3.2)');
  }

  // ---- Rename (FR-9) ----
  const rename = (routeId, name) =>
    send('PATCH', `/api/scenarios/${S}/routes/${routeId}`, { name });
  assert.equal((await rename(copyId, '389X')).status, 200);
  assert.equal((await get(`/api/routes/${copyId}${q}`)).shortName, '389X');
  assert.ok(
    (await get(`/api/baselines/${baseline.id}/routes${q}`)).some(
      (r) => r.id === copyId && r.shortName === '389X',
    ),
  );
  assert.equal((await rename(copyId, '  ')).status, 400, 'an empty name is refused');
  assert.equal((await rename(line.id, 'Nope')).status, 400, 'a published line is not renamed');
  assert.equal((await get(`/api/routes/${line.id}`)).shortName, line.shortName);
  step('a line the scenario made can be renamed; a published line cannot (AC-FR-9.1)');

  // ---- Recolour ----
  {
    const recolour = (routeId, color) =>
      send('PATCH', `/api/scenarios/${S}/routes/${routeId}`, { color });
    const done = await recolour(copyId, '#ffd400');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.color, 'FFD400');
    const now = await get(`/api/routes/${copyId}${q}`);
    assert.equal(now.color, 'FFD400', 'the line panel shows the new colour');
    assert.equal(now.shortName, '389X', 'and the name is as it was');
    assert.ok(
      (await get(`/api/baselines/${baseline.id}/routes${q}`)).some(
        (r) => r.id === copyId && r.color === 'FFD400',
      ),
      'the list of lines shows it too',
    );
    assert.equal((await recolour(copyId, 'yellow')).status, 400, 'a colour is six hex digits');
    assert.equal((await recolour(line.id, '#ffd400')).status, 400, 'a published line is not');
    assert.equal((await get(`/api/routes/${line.id}`)).color, line.color);
    const both = await send('PATCH', `/api/scenarios/${S}/routes/${copyId}`, {
      name: '389Y',
      color: '1F3A93',
    });
    assert.equal(both.status, 200);
    assert.deepEqual(
      [both.body.shortName, both.body.color],
      ['389Y', '1F3A93'],
      'name and colour can change together',
    );
    assert.equal((await rename(copyId, '389X')).status, 200);
    assert.equal(
      (await send('PATCH', `/api/scenarios/${S}/routes/${copyId}`, {})).status,
      400,
      'a change must say what changes',
    );
    step('a line the scenario made can be recoloured; a published line cannot');
  }

  // ---- Delete a stop pattern (FR-11) ----
  {
    const was = await get(`/api/routes/${copyId}${q}`);
    const gone = was.patterns[was.patterns.length - 1];
    const del = await edit({ kind: 'deletePattern', patternId: gone.id });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    const now = await get(`/api/routes/${copyId}${q}`);
    assert.equal(now.tripCount, was.tripCount - gone.tripCount);
    assert.deepEqual(counts(now.patterns), counts(was.patterns.filter((p) => p.id !== gone.id)));
    assert.equal(
      (await edit({ kind: 'deletePattern', patternId: gone.id })).status,
      400,
      'a stop pattern with no trips left is refused',
    );
    await send('POST', `/api/scenarios/${S}/undo`);
    assert.deepEqual(
      counts((await get(`/api/routes/${copyId}${q}`)).patterns),
      counts(was.patterns),
    );
    step(`delete a stop pattern, and undo (AC-FR-11.1, AC-FR-11.2): ${del.body.summary}`);
  }

  // ---- Stop search (FR-16) ----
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
  {
    const search = (text, extra = '') =>
      get(
        `/api/baselines/${baseline.id}/stops/search?q=${encodeURIComponent(text)}&mode=bus&s=${S}${extra}`,
      );
    assert.deepEqual(await search('a'), [], 'one letter finds nothing');
    const word = newFirst.name.slice(0, 5);
    const near = `&near=${stops[0].lon},${stops[0].lat}`;
    const found = await search(word.toUpperCase(), near);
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

  // ---- Change route: replace the first stop, with each choice of trip times (FR-17) ----
  {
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
    assert.equal(typeof p.body.firstStop.shiftSecs, 'number');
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
    // Only this stop pattern changed: the other direction has its trips as they were.
    assert.equal(
      (await get(`/api/routes/${copyId}/trips${q}`)).filter((t) => t.patternId !== null).length,
      (await get(`/api/routes/${copyId}${q}`)).tripCount,
    );
    await send('POST', `/api/scenarios/${S}/undo`);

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
    await send('POST', `/api/scenarios/${S}/undo`);
    step('each choice of trip times does what it says (AC-FR-17.2)');

    // A stop moved two places counts as one removed and one added (FR-19).
    const moved = [ids[0], ids[2], ids[3], ids[1], ...ids.slice(4)];
    const m = await preview({ patternId: main.id, stopIds: moved, bothWays: false });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    assert.equal(m.body.added, 1);
    assert.equal(m.body.removed, 1);
    assert.equal(m.body.firstStop, null);
    assert.deepEqual(
      m.body.stops.map((s) => s.id),
      moved,
    );
    step('a moved stop counts as one removed and one added (AC-FR-19.1)');
  }

  console.log('\nAll duplicate line checks passed.');
} finally {
  await send('DELETE', `/api/scenarios/${S}`);
}
