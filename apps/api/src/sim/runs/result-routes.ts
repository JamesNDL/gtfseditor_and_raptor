// Reading a finished run's results, for the views of phase S4: one person's journeys, and the
// figures of one trip, one line and one stop.
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../../http.ts';
import { int } from '../request-values.ts';

export function runResultRoutes(app: FastifyInstance, sql: Sql) {
  const finished = async (id: number, needsJourneys = false) => {
    const [run] = await sql`select state, archived from sim_runs where id = ${id}`;
    if (!run) throw fail(404, 'Run not found');
    if (run.state !== 'done') throw fail(409, 'The run has not finished');
    if (needsJourneys && run.archived)
      throw fail(409, 'This run is archived; restore it to look up journeys');
  };

  /** One person's journeys in a run, each with its legs: ?user=. */
  app.get('/api/sim-runs/:id/journeys', async (req) => {
    const id = int((req.params as { id: string }).id, 'id');
    const user = (req.query as Record<string, string | undefined>).user;
    if (!user) throw fail(400, 'Say whose journeys with ?user=');
    await finished(id, true);
    const journeys = await sql`
      select j.journey_id as "journeyId", j.part, j.people, j.status, j.start_secs as "start", j.depart, j.arrive,
             j.journey_secs as "journeySecs", j.rides, j.boardings, j.walk_secs as "walkSecs", j.wait_secs as "waitSecs",
             j.left_behind as "leftBehind", j.rerouted, j.stops, j.reference_arrive as "referenceArrive",
             j.later_secs as "laterSecs", j.margin_secs as "marginSecs", j.origin_changed as "originChanged",
             j.origin_stop_id as "originStopId", j.origin_walk_metres as "originWalkMetres",
             j.destination_changed as "destinationChanged", j.destination_stop_id as "destinationStopId",
             j.destination_walk_metres as "destinationWalkMetres", j.change_reason as "changeReason",
             j.no_journey_reason as "noJourneyReason", j.stranded_stop_id as "strandedStopId", j.stranded_time as "strandedTime"
      from sim_journeys j where j.run_id = ${id} and j.user_id = ${user} order by j.start_secs, j.journey_id, j.part`;
    const legs = await sql`
      select l.journey_id as "journeyId", l.part, l.leg, l.kind, l.trip_id as "tripId", l.route_id as "routeId",
             r.short_name as "routeName", l.from_stop_id as "fromStopId", f.name as "fromStop", l.to_stop_id as "toStopId",
             o.name as "toStop", l.depart, l.arrive, l.metres, l.stay_aboard as "stayAboard",
             ST_X(f.geom) as "fromLon", ST_Y(f.geom) as "fromLat", ST_X(o.geom) as "toLon", ST_Y(o.geom) as "toLat"
      from sim_legs l
      left join routes r on r.id = l.route_id left join stops f on f.id = l.from_stop_id left join stops o on o.id = l.to_stop_id
      where l.run_id = ${id} and l.journey_id = any(${journeys.map((j) => j.journeyId)})
      order by l.journey_id, l.part, l.leg`;
    return journeys.map((j) => ({
      ...j,
      legs: legs.filter((l) => l.journeyId === j.journeyId && l.part === j.part),
    }));
  });

  /** Passengers aboard one trip along its stops, against its capacity. */
  app.get('/api/sim-runs/:id/trips/:trip', async (req) => {
    const { id, trip } = req.params as { id: string; trip: string };
    await finished(int(id, 'id'));
    return sql`
      select l.position, l.stop_id as "stopId", s.name as "stop", l.arrive, l.depart, l.boardings, l.alightings, l.load,
             l.left_behind as "leftBehind", l.capacity
      from sim_trip_loads l left join stops s on s.id = l.stop_id
      where l.run_id = ${int(id, 'id')} and l.trip_id = ${int(trip, 'trip')} order by l.position`;
  });

  /**
   * A line's day in a run: passengers, how full its trips get, and passengers by direction and the
   * hour their trip starts, to set against the places the line's hourly chart already shows.
   */
  app.get('/api/sim-runs/:id/routes/:route', async (req) => {
    const { id, route } = req.params as { id: string; route: string };
    const run = int(id, 'id');
    await finished(run);
    const perTrip = sql`
      select t.id, t.direction_id, t.start_secs, max(l.capacity) as capacity, max(l.load) as peak,
             sum(l.boardings)::int as boardings, sum(l.left_behind)::int as left_behind
      from sim_trip_loads l join trips t on t.id = l.trip_id
      where l.run_id = ${run} and t.route_id = ${int(route, 'route')} group by t.id`;
    const [totals] = await sql`
      select coalesce(sum(boardings), 0)::int as passengers, count(*)::int as trips,
             count(*) filter (where capacity > 0 and peak >= capacity)::int as "tripsFull",
             count(*) filter (where capacity > 0 and peak >= 0.8 * capacity)::int as "tripsOver80",
             coalesce(sum(left_behind), 0)::int as "leftBehind"
      from (${perTrip}) x`;
    const hourly = await sql`
      select coalesce(direction_id, 0) as direction, (start_secs / 3600)::int as hour, sum(boardings)::int as passengers,
             max(case when capacity > 0 then peak::float / capacity else 0 end) as "peakShare"
      from (${perTrip}) x group by 1, 2 order by 1, 2`;
    const [fullest] = await sql`
      select s.name as stop, l.depart, l.load, l.capacity
      from sim_trip_loads l join trips t on t.id = l.trip_id left join stops s on s.id = l.stop_id
      where l.run_id = ${run} and t.route_id = ${int(route, 'route')} and l.capacity > 0
      order by l.load::float / l.capacity desc, l.load desc limit 1`;
    return { ...totals, hourly, fullest: fullest && fullest.load > 0 ? fullest : null };
  });

  /**
   * One stop, or with a station id every stop under it, by quarter hour. The most waiting at once
   * is known for each platform apart: `maxWaiting` is the largest of them, and `maxWaitingAtMost`
   * their sum, which the station as a whole cannot exceed and reaches only if every platform is
   * at its fullest in the same moment. `platforms` says how many stops the row adds up.
   */
  app.get('/api/sim-runs/:id/stops/:stop', async (req) => {
    const { id, stop } = req.params as { id: string; stop: string };
    await finished(int(id, 'id'));
    return sql`
      select a.quarter_start as "quarterStart", sum(a.boardings)::int as boardings, sum(a.alightings)::int as alightings,
             sum(a.changes)::int as changes, sum(a.left_behind)::int as "leftBehind", max(a.max_waiting)::int as "maxWaiting",
             sum(a.max_waiting)::int as "maxWaitingAtMost", count(*) filter (where a.max_waiting > 0)::int as platforms
      from sim_stop_activity a
      where a.run_id = ${int(id, 'id')}
        and a.stop_id in (select s.id from stops s where s.id = ${int(stop, 'stop')} or s.parent_id = ${int(stop, 'stop')})
      group by 1 order by 1`;
  });
}
