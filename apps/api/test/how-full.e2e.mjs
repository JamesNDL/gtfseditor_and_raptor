// End-to-end check of the results window's "How full" tab (BRD how-full-chart): the lines counted
// by how full their trips get, one line's departures for the grid, and the fullest stops, read
// from two runs made by hand (how-full-seed.mjs) and checked against the rows themselves.
// Usage: node apps/api/test/how-full.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { PLACES, WAITING, removeHowFullRuns, seedHowFullRuns } from './how-full-seed.mjs';
import { API, get, step } from './line-e2e-client.mjs';

const sql = postgres(process.env.DATABASE_URL ?? 'postgres://gtfs:gtfs@localhost:5433/gtfs_e2e', {
  max: 1,
  onnotice: () => {},
});
const seeded = await seedHowFullRuns(sql);
const { bau, run, line } = seeded;
const results = (what, query = '') => get(`/api/sim-runs/${run}/results/${what}${query}`);

try {
  // ---- the lines ---------------------------------------------------------------------------
  const lines = await results('how-full');
  assert.equal(lines.vs, bau, 'the run is set against the run it was made from');
  const mine = lines.lines.find((l) => l.id === line.id);
  assert.ok(mine, `${line.name} is listed`);
  // Each trip of the line by the most it has aboard, worked out here from the rows.
  const peaks = await sql`
    select l.run_id, max(l.load)::int as peak, sum(l.left_behind)::int as left_behind
    from sim_trip_loads l join trips t on t.id = l.trip_id
    where l.run_id in (${run}, ${bau}) and t.route_id = ${line.id}
    group by l.run_id, l.trip_gtfs_id having max(l.load) > 0`;
  for (const [side, id] of [
    ['a', run],
    ['b', bau],
  ]) {
    const own = peaks.filter((p) => p.run_id === id);
    const got = mine[side];
    assert.equal(got.trips, own.length, `${side}: trips with anyone aboard`);
    assert.equal(
      got.steps.reduce((x, y) => x + y, 0),
      own.length,
      `${side}: every trip in a step`,
    );
    assert.equal(got.steps[0], 0, `${side}: no trip with anyone aboard is "empty"`);
    assert.equal(got.steps[6], own.filter((p) => p.peak === PLACES).length, `${side}: full`);
    assert.equal(got.steps[7], own.filter((p) => p.peak > PLACES).length, `${side}: over`);
    assert.equal(got.full, got.steps[6] + got.steps[7], `${side}: full or over`);
    assert.equal(
      got.leftBehind,
      own.reduce((sum, p) => sum + p.left_behind, 0),
      `${side}: left behind`,
    );
    assert.ok(Math.abs(got.peak - Math.max(...own.map((p) => p.peak)) / PLACES) < 1e-9);
  }
  assert.ok(mine.b.steps[7] > 0, 'the published run has trips over 100%');
  assert.equal(mine.a.steps[7], 0, 'the capped run has none over 100%');
  assert.ok(mine.a.steps[6] > 0 && mine.a.leftBehind > 0, 'but full ones, with people left behind');
  assert.ok(mine.a.trips > mine.b.trips, 'and more trips');
  const quiet = lines.lines.find((l) => l.id !== line.id);
  assert.deepEqual(
    [quiet.a.full, quiet.a.steps[1], quiet.a.peak],
    [0, quiet.a.trips, 10 / PLACES],
    'another line: every trip under a quarter full',
  );
  assert.deepEqual(lines.capacity.placeholder, lines.capacity.trips, 'capacities are placeholders');
  step('the lines are counted by the fullest each trip gets, in both runs (FR-2, FR-3)');

  const alone = await results('how-full', '?vs=none');
  assert.equal(alone.vs, null);
  assert.equal(alone.lines.find((l) => l.id === line.id).b, null);
  const morning = await results('how-full', '?from=23400&to=34200');
  const inMorning = morning.lines.find((l) => l.id === line.id);
  assert.ok(inMorning.a.trips > 0 && inMorning.a.trips < mine.a.trips, 'fewer trips in the peak');
  step('with nothing to compare with there is one side; a part of the day counts only its trips');

  // ---- one line ----------------------------------------------------------------------------
  const detail = await results(`how-full/lines/${line.id}`);
  assert.equal(detail.line.id, line.id);
  assert.equal(detail.directions.length, 2, 'both directions');
  for (const way of detail.directions) {
    // The stations of the direction's longest trip, in order, are in the rows in that order.
    const [longest] = await sql`
      select array_agg(coalesce(s.parent_id, s.id) order by st.seq) as stations
      from trips t join stop_times st on st.trip_id = t.id join stops s on s.id = st.stop_id
      where t.route_id = ${line.id} and t.scenario_id is null and coalesce(t.direction_id, 0) = ${way.direction}
      group by t.id order by count(*) desc, t.id limit 1`;
    const order = way.stations.map((s) => s.id);
    const wanted = longest.stations.map(Number).slice(0, -1);
    assert.deepEqual(
      order.filter((id) => wanted.includes(id)),
      wanted.filter((id, i) => wanted.indexOf(id) === i),
      'stations in travelling order',
    );
    assert.ok(
      way.stations.every((s) => s.name),
      'every station is named',
    );
    assert.ok(way.to && way.from);

    for (const [side, id] of [
      ['a', run],
      ['b', bau],
    ]) {
      const got = way[side];
      const [own] = await sql`
        select count(*)::int as calls, count(distinct x.trip_gtfs_id)::int as trips,
               coalesce(sum(x.load), 0)::int as aboard, coalesce(sum(x.left_behind), 0)::int as left_behind
        from (
          select l.*, lead(l.position) over (partition by l.trip_gtfs_id order by l.position) as next
          from sim_trip_loads l join trips t on t.id = l.trip_id
          where l.run_id = ${id} and t.route_id = ${line.id} and coalesce(t.direction_id, 0) = ${way.direction}) x
        where x.next is not null`;
      assert.equal(
        got.rows.length,
        own.calls * 6,
        `${side}: every departure but each trip's last call`,
      );
      assert.equal(got.trips.length, own.trips, `${side}: trips`);
      assert.deepEqual(
        got.trips,
        [...got.trips].sort((x, y) => x - y),
        `${side}: trips in the order they set out`,
      );
      let aboard = 0;
      let leftBehind = 0;
      for (let i = 0; i < got.rows.length; i += 6) {
        assert.ok(got.rows[i] < got.trips.length && got.rows[i + 1] < way.stations.length);
        assert.equal(got.rows[i + 4], PLACES);
        aboard += got.rows[i + 3];
        leftBehind += got.rows[i + 5];
      }
      assert.equal(aboard, own.aboard, `${side}: passengers aboard`);
      assert.equal(leftBehind, own.left_behind, `${side}: left behind`);
      assert.equal(got.figures.trips, own.trips);
    }
  }
  step(
    'one line: stations in order, every departure of both runs, each direction apart (FR-6 to FR-9)',
  );

  const peak = await results(`how-full/lines/${line.id}`, '?from=23400&to=34200');
  const times = [];
  for (const way of peak.directions)
    for (let i = 0; i < way.a.rows.length; i += 6) times.push(way.a.rows[i + 2]);
  assert.ok(times.length > 0 && times.every((t) => t >= 23400 && t < 34200), 'only the peak');
  const single = await results(`how-full/lines/${line.id}`, '?vs=none');
  assert.ok(single.directions.every((d) => d.b === null));
  const missing = await fetch(`${API}/api/sim-runs/${run}/results/how-full/lines/999999999`);
  assert.equal(missing.status, 404);
  step('a part of the day, a run on its own, and a line that is not there');

  // ---- the fullest stops ---------------------------------------------------------------------
  const stops = await results('how-full/stops');
  assert.equal(stops.anyLeftBehind, true);
  const [worst] = await sql`
    select coalesce(s.parent_id, s.id) as station, sum(l.left_behind)::int as left_behind,
           count(*) filter (where l.load >= l.capacity)::int as full
    from sim_trip_loads l join stops s on s.id = l.stop_id
    where l.run_id = ${run} group by 1 order by 2 desc, 3 desc limit 1`;
  assert.equal(stops.stations[0].a.leftBehind, worst.left_behind, 'the most left behind is first');
  assert.equal(stops.stations[0].a.full, worst.full);
  assert.equal(stops.stations[0].a.top.load, PLACES, 'its fullest departure is full');
  assert.equal(stops.stations[0].a.top.line, line.name);
  assert.equal(stops.stations[0].b.leftBehind, 0, 'nobody is left behind with capacity off');
  assert.ok(stops.stations[0].b.top.load > PLACES, 'where the other run was over full');
  assert.ok(typeof stops.stations[0].lon === 'number' && stops.stations[0].name);
  for (let i = 1; i < stops.stations.length; i++)
    assert.ok(stops.stations[i - 1].a.leftBehind >= stops.stations[i].a.leftBehind, 'in order');
  step('the fullest stops: left behind, departures full and the fullest departure (FR-17, FR-18)');

  const published = await get(`/api/sim-runs/${bau}/results/how-full/stops`);
  assert.equal(published.anyLeftBehind, false);
  assert.ok(published.stations.length > 0 && published.stations[0].a.full > 0);
  assert.equal(published.stations[0].b, null);
  step('with nobody left behind, the stations with the most full departures');

  // ---- the headline measures -----------------------------------------------------------------
  // Each call but a trip's last starts a stretch: those aboard, for as long as it takes to the
  // next stop. Worked out here by joining each call to the one after it.
  const stretches = (where) => sql`
    select coalesce(sum(l.left_behind), 0)::int as left_behind,
           count(distinct l.trip_gtfs_id) filter (where l.load > 0)::int as trips,
           count(distinct l.trip_gtfs_id) filter (where l.load >= l.capacity)::int as trips_full,
           count(*) filter (where l.load > 0)::int as departures,
           count(*) filter (where l.load >= l.capacity)::int as departures_full,
           coalesce(sum(l.load * greatest(n.arrive - l.depart, 0)), 0)::float8 as passenger_secs,
           coalesce(sum(l.load * greatest(n.arrive - l.depart, 0)) filter (where l.load > 0.85 * l.capacity), 0)::float8 as crowded_secs,
           coalesce(sum(l.load * greatest(n.arrive - l.depart, 0)) filter (where l.load >= l.capacity), 0)::float8 as full_secs,
           coalesce(sum(l.capacity * greatest(n.arrive - l.depart, 0)), 0)::float8 as place_secs
    from sim_trip_loads l
    join sim_trip_loads n on n.run_id = l.run_id and n.trip_gtfs_id = l.trip_gtfs_id and n.position = l.position + 1
    join trips t on t.id = l.trip_id join stops s on s.id = l.stop_id
    where ${where}`;
  const same = (got, own, what) => {
    assert.equal(got.leftBehind, own.left_behind, `${what}: left behind`);
    assert.equal(got.trips, own.trips, `${what}: trips`);
    assert.equal(got.tripsFull, own.trips_full, `${what}: trips full`);
    assert.equal(got.departures, own.departures, `${what}: departures`);
    assert.equal(got.departuresFull, own.departures_full, `${what}: departures full`);
    assert.equal(got.passengerSecs, own.passenger_secs, `${what}: time aboard`);
    assert.equal(got.crowdedSecs, own.crowded_secs, `${what}: time over 85% full`);
    assert.equal(got.fullSecs, own.full_secs, `${what}: time in full vehicles`);
    assert.equal(got.placeSecs, own.place_secs, `${what}: places offered`);
    assert.ok(got.feltSecs > 0 && got.feltSecs <= got.passengerSecs * 2);
  };
  const all = await results('how-full/summary');
  same(all.a, (await stretches(sql`l.run_id = ${run}`))[0], 'this run');
  same(all.b, (await stretches(sql`l.run_id = ${bau}`))[0], 'the other run');
  assert.ok(all.a.leftBehind > 0 && all.b.leftBehind === 0, 'left behind only with capacity on');
  assert.ok(all.b.crowdedSecs > all.b.fullSecs && all.b.fullSecs > 0, 'over full counts as full');
  assert.equal(all.a.waiting, null, 'waiting is for one station');
  assert.equal(typeof all.a.peopleLeftBehind, 'number', 'people left behind, for the network');
  step('the measures across the network match the rows, stretch by stretch (FR-22, FR-23)');

  const onLine = await results('how-full/summary', `?line=${line.id}`);
  same(onLine.a, (await stretches(sql`l.run_id = ${run} and t.route_id = ${line.id}`))[0], 'line');
  assert.equal(onLine.a.leftBehind, mine.a.leftBehind, 'as the list of lines says');
  assert.equal(onLine.a.tripsFull, mine.a.full);
  assert.equal(onLine.a.peopleLeftBehind, null, 'people are counted for the network only');
  step('the measures for one line');

  // One station, in the two hours round 08:00.
  const station = stops.stations[0];
  const hours = '?from=25200&to=32400';
  const here = await results('how-full/summary', `${hours}&stop=${station.id}`);
  const leaving = sql`coalesce(s.parent_id, s.id) = ${station.id} and l.depart >= 25200 and l.depart < 32400`;
  same(here.a, (await stretches(sql`l.run_id = ${run} and ${leaving}`))[0], 'station');
  same(here.b, (await stretches(sql`l.run_id = ${bau} and ${leaving}`))[0], 'station, other run');
  assert.deepEqual([here.a.waiting, here.b.waiting], [WAITING.run, WAITING.bau], 'most waiting');
  const early = await results('how-full/summary', `?from=0&to=18000&stop=${station.id}`);
  assert.deepEqual([early.a.leftBehind, early.a.waiting], [0, null], 'nothing before 05:00');
  step('the measures for the vehicles leaving one station in chosen hours (FR-25 to FR-27)');

  const one = await results(`how-full/stops/${station.id}`, hours);
  assert.equal(one.station.name, station.name);
  assert.ok(one.lines.length > 0 && one.lines.every((l) => l.name && l.to), 'lines, each named');
  assert.equal(one.lines[0].name, line.name, 'the line that leaves most behind is first');
  for (const [rows, own] of [
    [one.a, here.a],
    [one.b, here.b],
  ]) {
    let leftBehind = 0;
    let withAnyone = 0;
    for (let i = 0; i < rows.length; i += 6) {
      assert.ok(rows[i + 1] < one.lines.length && rows[i + 2] >= 25200 && rows[i + 2] < 32400);
      leftBehind += rows[i + 5];
      if (rows[i + 3] > 0) withAnyone++;
    }
    assert.equal(
      leftBehind,
      own.leftBehind,
      'its departures leave as many behind as the measures say',
    );
    assert.equal(withAnyone, own.departures);
  }
  assert.deepEqual(one.waiting, [[28800, WAITING.run, WAITING.bau]], 'waiting by quarter hour');
  const gone = await fetch(`${API}/api/sim-runs/${run}/results/how-full/stops/999999999`);
  assert.equal(gone.status, 404);
  step(
    'one station: its departures by line, and passengers waiting by quarter hour (FR-28, FR-29)',
  );

  // Finding a station by name lists it however quiet it is.
  const part = station.name.split(' ').slice(0, 2).join(' ');
  const found = await results('how-full/stops', `?find=${encodeURIComponent(part.toLowerCase())}`);
  assert.ok(
    found.stations.some((s) => s.id === station.id),
    `found by "${part}"`,
  );
  assert.ok(found.stations.every((s) => s.name.toLowerCase().includes(part.toLowerCase())));
  const nothing = await results('how-full/stops', '?find=no%25such_stop');
  assert.deepEqual(nothing.stations, []);
  step('a station is found by part of its name (FR-30)');
} finally {
  await removeHowFullRuns(sql, seeded);
  await sql.end();
}
console.log('how full: all checks passed');
