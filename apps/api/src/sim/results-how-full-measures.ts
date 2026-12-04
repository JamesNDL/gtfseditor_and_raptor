// Headline measures for the results window's "How full" tab (BRD how-full-chart 1.1, part D), and
// one station's departures for its own view (part E). Read from sim_trip_loads, with the most
// passengers waiting from sim_stop_activity; an archived run keeps both.
import type { Crowding } from '@gtfs-editor/core';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import type { ResultHelpers } from './results-how-full.ts';

const NONE: Crowding = {
  leftBehind: 0,
  peopleLeftBehind: null,
  trips: 0,
  tripsFull: 0,
  departures: 0,
  departuresFull: 0,
  passengerSecs: 0,
  crowdedSecs: 0,
  fullSecs: 0,
  feltSecs: 0,
  placeSecs: 0,
  waiting: null,
};

export function registerHowFullMeasures(app: FastifyInstance, sql: Sql, h: ResultHelpers) {
  const { pair, cached, lineOf } = h;
  const id = (value: string | undefined, label: string) => {
    if (value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) throw fail(400, `${label} must be a whole number`);
    return n;
  };
  /** A station's own id and those of its platforms or stops. */
  const members = (station: number) =>
    sql`select s.id from stops s where s.id = ${station} or s.parent_id = ${station}`;

  /**
   * The measures for both runs: over everything, one line (?line=), or the departures from one
   * station (?stop=, and ?line= with it for one line there), in the hours asked for.
   *
   * Time aboard is counted stretch by stretch: the passengers aboard on leaving a stop, for as
   * long as the vehicle takes to reach the next. A trip's last call starts no stretch.
   */
  app.get('/api/sim-runs/:id/results/how-full/summary', async (req) => {
    const p = await pair(req, false);
    const line = id(p.query.line, 'line');
    const stop = id(p.query.stop, 'stop');
    return cached(p.key, async () => {
      // Only the trips that matter are put in order to find each call's next: every trip of the
      // line, or every trip that calls at the station.
      const mine = sql`
        l.run_id in (${p.a}, ${p.b})
        ${
          stop === null
            ? sql``
            : sql`and (l.run_id, l.trip_gtfs_id) in (
                select x.run_id, x.trip_gtfs_id from sim_trip_loads x
                where x.run_id in (${p.a}, ${p.b}) and x.stop_id in (${members(stop)}))`
        }
        ${line === null ? sql`` : sql`and ${lineOf('r')} = ${line}`}`;
      const rows = await sql`
        with calls as (
          select l.run_id, l.trip_gtfs_id, l.stop_id, l.depart, l.load, l.capacity, l.left_behind,
                 greatest(lead(l.arrive) over (partition by l.run_id, l.trip_gtfs_id order by l.position) - l.depart, 0) as secs
          from sim_trip_loads l
          ${line === null ? sql`` : sql`join trips t on t.id = l.trip_id join routes r on r.id = t.route_id`}
          where ${mine})
        select c.run_id = ${p.a} as "isA",
               coalesce(sum(c.left_behind), 0)::int as "leftBehind",
               count(distinct c.trip_gtfs_id) filter (where c.load > 0)::int as trips,
               count(distinct c.trip_gtfs_id) filter (where c.capacity > 0 and c.load >= c.capacity)::int as "tripsFull",
               count(*) filter (where c.load > 0)::int as departures,
               count(*) filter (where c.capacity > 0 and c.load >= c.capacity)::int as "departuresFull",
               coalesce(sum(c.load::float8 * c.secs) filter (where c.capacity > 0), 0) as "passengerSecs",
               coalesce(sum(c.load::float8 * c.secs) filter (where c.capacity > 0 and c.load > 0.85 * c.capacity), 0) as "crowdedSecs",
               coalesce(sum(c.load::float8 * c.secs) filter (where c.capacity > 0 and c.load >= c.capacity), 0) as "fullSecs",
               coalesce(sum(c.load::float8 * c.secs * c.load / c.capacity) filter (where c.capacity > 0), 0) as "feltSecs",
               coalesce(sum(c.capacity::float8 * c.secs) filter (where c.capacity > 0), 0) as "placeSecs"
        from calls c
        where c.secs is not null and c.depart >= ${p.band[0]} and c.depart < ${p.band[1]}
          ${stop === null ? sql`` : sql`and c.stop_id in (${members(stop)})`}
        group by 1`;

      // People left behind at least once: known from their journeys, so only for the whole
      // network and only while the run's journeys are kept.
      const people = new Map<boolean, number>();
      if (line === null && stop === null) {
        for (const run of [p.run, p.vs]) {
          if (!run || run.archived) continue;
          const [{ people: count }] = await sql`
            select coalesce(sum(people), 0)::int as people from sim_journeys
            where run_id = ${run.id} and left_behind > 0
              and start_secs >= ${p.band[0]} and start_secs < ${p.band[1]}`;
          people.set(run.id === p.a, count);
        }
      }
      // The most waiting at once at a station: each platform's fullest moment in a quarter hour is
      // known, but not whether they fall together, so this is the most it can have been.
      const waiting = new Map<boolean, number>();
      if (stop !== null && line === null) {
        const most = await sql`
          select q.run_id = ${p.a} as "isA", max(q.waiting)::int as waiting from (
            select v.run_id, v.quarter_start, sum(v.max_waiting) as waiting
            from sim_stop_activity v
            where v.run_id in (${p.a}, ${p.b}) and v.stop_id in (${members(stop)})
              and v.quarter_start >= ${p.band[0] - 899} and v.quarter_start < ${p.band[1]}
            group by 1, 2) q
          group by 1`;
        for (const row of most) waiting.set(row.isA, row.waiting);
      }
      const side = (isA: boolean): Crowding => ({
        ...NONE,
        ...(rows.find((r) => r.isA === isA) as Partial<Crowding> | undefined),
        peopleLeftBehind: people.get(isA) ?? null,
        waiting: waiting.get(isA) ?? null,
      });
      const { isA: _a, ...a } = side(true) as Crowding & { isA?: boolean };
      const { isA: _b, ...b } = side(false) as Crowding & { isA?: boolean };
      return { run: p.a, vs: p.vs?.id ?? null, a, b: p.vs ? b : null };
    });
  });

  /**
   * One station: every departure from it in both runs, by the line and direction it is on, and the
   * most passengers waiting in each quarter hour. The browser gathers the departures into the same
   * grid as a line's, with a row for each line in place of each station.
   */
  app.get('/api/sim-runs/:id/results/how-full/stops/:stop', async (req) => {
    const p = await pair(req, false);
    const stop = id((req.params as { stop: string }).stop, 'stop');
    if (stop === null) throw fail(400, 'stop must be a whole number');
    return cached(p.key, async () => {
      const [station] =
        await sql`select id, name, ST_X(geom) as lon, ST_Y(geom) as lat from stops where id = ${stop}`;
      if (!station) throw fail(404, 'Station not found');
      const rows = await sql`
        with here as (
          select l.run_id, l.trip_gtfs_id, l.trip_id, l.position, l.depart, l.load, l.capacity, l.left_behind
          from sim_trip_loads l
          where l.run_id in (${p.a}, ${p.b}) and l.stop_id in (${members(stop)})
            and l.depart >= ${p.band[0]} and l.depart < ${p.band[1]}),
        ends as (
          select distinct on (l.run_id, l.trip_gtfs_id) l.run_id, l.trip_gtfs_id, l.position, coalesce(s.parent_id, s.id) as station
          from sim_trip_loads l join stops s on s.id = l.stop_id
          where (l.run_id, l.trip_gtfs_id) in (select run_id, trip_gtfs_id from here)
          order by l.run_id, l.trip_gtfs_id, l.position desc)
        select h.run_id = ${p.a} as "isA", ${lineOf('r')} as line, coalesce(t.direction_id, 0) as direction,
               e.station as "to", h.depart, h.load, h.capacity as places, h.left_behind as "leftBehind"
        from here h join ends e on e.run_id = h.run_id and e.trip_gtfs_id = h.trip_gtfs_id
        join trips t on t.id = h.trip_id join routes r on r.id = t.route_id
        where h.position < e.position
        order by h.depart`;

      // A row of the grid for each line and direction, the one that leaves most behind first.
      type Way = { line: number; ends: Map<number, number>; leftBehind: number; aboard: number };
      const ways = new Map<string, Way>();
      for (const row of rows) {
        const key = `${row.line}|${row.direction}`;
        let way = ways.get(key);
        if (!way)
          ways.set(
            key,
            (way = { line: Number(row.line), ends: new Map(), leftBehind: 0, aboard: 0 }),
          );
        way.ends.set(Number(row.to), (way.ends.get(Number(row.to)) ?? 0) + 1);
        way.leftBehind += row.leftBehind;
        way.aboard += row.load;
      }
      const order = [...ways].sort(
        (x, y) => y[1].leftBehind - x[1].leftBehind || y[1].aboard - x[1].aboard,
      );
      const rowOf = new Map(order.map(([key], i) => [key, i]));
      // Where most of its trips end names the direction.
      const endOf = (way: Way) => [...way.ends].sort((x, y) => y[1] - x[1])[0][0];
      const lineIds = [...new Set(order.map(([, w]) => w.line))];
      const endIds = [...new Set(order.map(([, w]) => endOf(w)))];
      const lines = lineIds.length
        ? await sql`select id, coalesce(short_name, long_name) as name, color from routes where id = any(${lineIds})`
        : [];
      const ends = endIds.length
        ? await sql`select id, name from stops where id = any(${endIds})`
        : [];
      const lineBy = new Map(lines.map((l) => [Number(l.id), l]));
      const endName = new Map(ends.map((s) => [Number(s.id), s.name as string]));
      const side = (isA: boolean) => {
        const out: number[] = [];
        for (const row of rows)
          if (row.isA === isA)
            out.push(
              0,
              rowOf.get(`${row.line}|${row.direction}`)!,
              row.depart,
              row.load,
              row.places,
              row.leftBehind,
            );
        return out;
      };
      const quarters = await sql`
        select v.quarter_start as "quarterStart",
               coalesce(sum(v.max_waiting) filter (where v.run_id = ${p.a}), 0)::int as a,
               coalesce(sum(v.max_waiting) filter (where v.run_id = ${p.b}), 0)::int as b
        from sim_stop_activity v
        where v.run_id in (${p.a}, ${p.b}) and v.stop_id in (${members(stop)})
          and v.quarter_start >= ${p.band[0] - 899} and v.quarter_start < ${p.band[1]}
        group by 1 order by 1`;
      return {
        run: p.a,
        vs: p.vs?.id ?? null,
        station: { id: Number(station.id), name: station.name, lon: station.lon, lat: station.lat },
        lines: order.map(([, way]) => ({
          id: way.line,
          name: (lineBy.get(way.line)?.name as string) ?? 'A line',
          color: (lineBy.get(way.line)?.color as string | null) ?? null,
          to: endName.get(endOf(way)) ?? 'the end of the line',
        })),
        a: side(true),
        b: p.vs ? side(false) : null,
        waiting: quarters.map((q) => [q.quarterStart, q.a, q.b]),
      };
    });
  });
}
