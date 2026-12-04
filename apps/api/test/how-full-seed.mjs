// Two finished simulation runs made by hand, for checking the results window's "How full" tab
// with no journey router: the fixture stack cannot run the simulator, so the rows it would have
// written to sim_trip_loads are made up here from the test feed's own timetable.
//
// The two-way bus line with the most trips is the busy one. The first run (`bau`) has only every
// second trip of it, with more aboard than there are places around 08:00 (as a run with capacity
// off has). The second (`run`, set against the first) has every trip, fewer aboard each, capped at
// the places with the rest left behind: what making a line twice as frequent looks like.
// Every other line carries ten passengers a trip in both. Each stop of the busy line has passengers
// waiting from 08:00 to 08:15, fewer in the second run.

/** The places of every vehicle in the made-up runs. */
export const PLACES = 60;
/** The most waiting at once at each stop of the busy line, in the quarter of an hour from 08:00. */
export const WAITING = { bau: 50, run: 20 };

/** A run's summary as the simulator writes it, with nothing in it: the panels read these fields. */
const EMPTY_SUMMARY = {
  work: {},
  stops: {
    changedAtOrigin: 0,
    changedAtDestination: 0,
    rowsThatArePositions: 0,
    becauseAnotherWasBetter: 0,
    becauseTheirStopWasGone: 0,
  },
  demand: {
    rows: 0,
    users: 0,
    people: 0,
    rowsInFile: 0,
    rowsRefused: 0,
    leftOutOneEndInsideArea: 0,
    leftOutWhollyOutsideArea: 0,
  },
  limits: [],
  people: { ok: 0, gaveUp: 0, stranded: 0, noJourney: 0 },
  capacity: true,
  journeys: {
    boardings: 0,
    meanRides: 0,
    meanMinutes: 0,
    medianMinutes: 0,
    meanWaitMinutes: 0,
    meanWalkMinutes: 0,
    meanVehiclesBoarded: 0,
    percentile90Minutes: 0,
  },
  settings: {},
  plannedLoads: { furthestOver: [], tripsPlannedOverCapacity: 0, departuresPlannedOverCapacity: 0 },
  noJourneyBecause: {},
};

export async function seedHowFullRuns(sql) {
  const [{ id: baseline }] = await sql`select id from baselines order by id limit 1`;
  const [line] = await sql`
    select r.id, coalesce(r.short_name, r.long_name) as name, count(*)::int as trips
    from routes r join trips t on t.route_id = r.id
    where r.baseline_id = ${baseline} and r.scenario_id is null and t.scenario_id is null and r.mode_id = 'bus'
    group by r.id having count(distinct coalesce(t.direction_id, 0)) = 2
    order by count(*) desc, r.id limit 1`;
  const [{ n: trips }] =
    await sql`select count(*)::int as n from trips where baseline_id = ${baseline} and scenario_id is null`;
  const make = async (name, kind, bauRunId) => {
    const [{ id }] = await sql`
      insert into sim_runs (name, kind, baseline_id, timetable_id, timetable_version, plan_version,
                            bau_run_id, capacity, state, summary, finished_at)
      values (${name}, ${kind}, ${baseline}, 'how-full-check', 'v1', 'p1', ${bauRunId}, ${kind !== 'bau'},
              'done', ${sql.json({ ...EMPTY_SUMMARY, kind, name, capacities: { trips, placeholderOrAssumed: trips } })}, now())
      returning id`;
    return id;
  };
  const bau = await make('How full check: as published', 'bau', null);
  const run = await make('How full check: more trips', 'scenario', bau);

  const fill = async (runId, share, capped, everySecond) => {
    await sql.unsafe(
      `create table sim_trip_loads_r${runId} partition of sim_trip_loads for values in (${runId})`,
    );
    // Aboard rises to the middle of a trip and falls away, and is highest for trips around 08:00.
    await sql`
      insert into sim_trip_loads (run_id, trip_id, trip_gtfs_id, position, stop_id, arrive, depart,
                                  boardings, alightings, load, left_behind, capacity)
      select ${runId}, c.trip_id, c.gtfs_id, c.pos, c.stop_id, c.arr, c.dep,
             case when c.raw > 0 then 1 else 0 end, 0,
             case when ${capped} then least(c.raw, ${PLACES}) else c.raw end,
             case when ${capped} then greatest(c.raw - ${PLACES}, 0) else 0 end, ${PLACES}
      from (
        select x.*,
               case when x.pos = x.n - 1 then 0
                    when x.route_id <> ${line.id} then 10
                    else round(${PLACES} * ${share}::float8 * sin(pi() * (x.pos + 0.5) / x.n)
                               * (0.4 + 1.2 * exp(-power((x.dep - 28800) / 5400.0, 2))))::int end as raw
        from (
          select t.id as trip_id, t.gtfs_id, t.route_id, st.stop_id, st.arr, st.dep,
                 (row_number() over (partition by t.id order by st.seq) - 1)::int as pos,
                 (count(*) over (partition by t.id))::int as n
          from trips t join stop_times st on st.trip_id = t.id
          where t.baseline_id = ${baseline} and t.scenario_id is null
            and not (${everySecond} and t.route_id = ${line.id} and t.id % 2 = 1)) x) c`;
  };
  await fill(bau, 1, false, true);
  await fill(run, 0.75, true, false);
  // Passengers waiting at the busy line's stops in the quarter of an hour from 08:00.
  for (const [runId, waiting] of [
    [bau, WAITING.bau],
    [run, WAITING.run],
  ]) {
    await sql.unsafe(
      `create table sim_stop_activity_r${runId} partition of sim_stop_activity for values in (${runId})`,
    );
    await sql`
      insert into sim_stop_activity (run_id, stop_id, stop_gtfs_id, quarter_start, boardings, alightings,
                                     changes, left_behind, max_waiting)
      select distinct ${runId}::int, s.id, s.gtfs_id, 28800, 0, 0, 0, 0, ${waiting}::int
      from trips t join stop_times st on st.trip_id = t.id join stops s on s.id = st.stop_id
      where t.route_id = ${line.id} and t.scenario_id is null`;
  }
  return { bau, run, line: { id: Number(line.id), name: line.name, trips: line.trips }, baseline };
}

export async function removeHowFullRuns(sql, { bau, run }) {
  for (const id of [run, bau]) {
    await sql.unsafe(`drop table if exists sim_trip_loads_r${Number(id)}`);
    await sql.unsafe(`drop table if exists sim_stop_activity_r${Number(id)}`);
    await sql`delete from sim_link_loads where run_id = ${id}`;
    await sql`delete from sim_runs where id = ${id}`;
  }
}
