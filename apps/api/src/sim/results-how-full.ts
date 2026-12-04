// The results window's "How full" tab (BRD how-full-chart): every line counted by how full its
// trips get, one line's departures for the grid, and the stations where vehicles leave fullest.
// All of it is read from sim_trip_loads, which an archived run keeps.
import { countTrip, noTrips, orderStations, type TripSteps } from '@gtfs-editor/core';
import type { FastifyInstance } from 'fastify';
import type { QueryValue, Sql } from '@gtfs-editor/gtfs/db';
import { fail } from '../http.ts';
import { registerHowFullMeasures } from './results-how-full-measures.ts';

/** What results-read.ts lends: the pair of runs asked for, its cache, and how lines are counted. */
export interface ResultHelpers {
  pair: (
    req: { params: unknown; query: unknown; url: string },
    needsJourneys: boolean,
  ) => Promise<{
    run: { id: number; archived: boolean };
    vs: { id: number; archived: boolean } | null;
    query: Record<string, string | undefined>;
    a: number;
    b: number;
    band: [number, number];
    key: string;
  }>;
  cached: <T>(key: string, work: () => Promise<T>) => Promise<T>;
  lineOf: (alias: string) => QueryValue;
  capacityOf: (run: never) => { trips: number; placeholder: number } | null;
}

/** How many stations the list of fullest stops holds. */
const STATIONS = 60;

/** One run's side of a direction of a line, as the grid takes it. */
interface Side {
  /** When each trip sets out, in the order they do. */
  trips: number[];
  /** Each departure as six numbers: trip, station (a row of the grid), time, aboard, places, left behind. */
  rows: number[];
  figures: TripSteps;
}

interface Call {
  station: number;
  depart: number;
  load: number;
  places: number;
  leftBehind: number;
}

export function registerHowFullRoutes(app: FastifyInstance, sql: Sql, h: ResultHelpers) {
  const { pair, cached, lineOf } = h;
  registerHowFullMeasures(app, sql, h);
  const capacityOf = (run: unknown) => h.capacityOf(run as never);

  /** Every line with anyone aboard in either run: its trips by the step of their fullest moment. */
  app.get('/api/sim-runs/:id/results/how-full', async (req) => {
    const p = await pair(req, false);
    return cached(p.key, async () => {
      // Trips alike in line, most aboard and places are sent as one row with their number.
      const rows = await sql`
        select x.run_id = ${p.a} as "isA", ${lineOf('r')} as line, x.peak, x.capacity,
               count(*)::int as trips, sum(x.left_behind)::int as "leftBehind"
        from (
          select l.run_id, max(l.trip_id) as trip_id, max(l.load) as peak, max(l.capacity) as capacity,
                 sum(l.left_behind) as left_behind
          from sim_trip_loads l
          where l.run_id in (${p.a}, ${p.b}) and l.depart >= ${p.band[0]} and l.depart < ${p.band[1]}
          group by l.run_id, l.trip_gtfs_id) x
        join trips t on t.id = x.trip_id join routes r on r.id = t.route_id
        group by 1, 2, 3, 4`;
      const byLine = new Map<number, { a: TripSteps; b: TripSteps }>();
      for (const row of rows) {
        const id = Number(row.line);
        let line = byLine.get(id);
        if (!line) byLine.set(id, (line = { a: noTrips(), b: noTrips() }));
        countTrip(row.isA ? line.a : line.b, row.peak, row.capacity, row.leftBehind, row.trips);
      }
      const ids = [...byLine].filter(([, l]) => l.a.trips + l.b.trips > 0).map(([id]) => id);
      const routes = ids.length
        ? await sql`
            select id, short_name as "shortName", long_name as "longName", mode_id as "modeId", color,
                   scenario_id is not null as "isNew"
            from routes where id = any(${ids})`
        : [];
      return {
        run: p.a,
        vs: p.vs?.id ?? null,
        capacity: capacityOf(p.run),
        lines: routes.map((r) => {
          const line = byLine.get(Number(r.id))!;
          return { ...r, id: Number(r.id), a: line.a, b: p.vs ? line.b : null };
        }),
      };
    });
  });

  /**
   * One line, each direction apart: its stations in the order vehicles reach them, and every
   * departure of both runs. The browser gathers the departures into the squares of the grid, so
   * that changing the width of a column or what a square shows asks nothing more of the server.
   */
  app.get('/api/sim-runs/:id/results/how-full/lines/:line', async (req) => {
    const p = await pair(req, false);
    const lineId = Number((req.params as { line: string }).line);
    if (!Number.isInteger(lineId) || lineId < 0) throw fail(400, 'line must be a whole number');
    return cached(p.key, async () => {
      const [line] = await sql`
        select id, short_name as "shortName", long_name as "longName", mode_id as "modeId", color
        from routes where id = ${lineId}`;
      if (!line) throw fail(404, 'Line not found');
      const rows = await sql`
        select l.run_id = ${p.a} as "isA", l.trip_gtfs_id as trip, coalesce(t.direction_id, 0) as direction,
               coalesce(s.parent_id, s.id) as station, l.depart, l.load, l.capacity as places,
               l.left_behind as "leftBehind"
        from sim_trip_loads l join trips t on t.id = l.trip_id join routes r on r.id = t.route_id
        join stops s on s.id = l.stop_id
        where l.run_id in (${p.a}, ${p.b}) and ${lineOf('r')} = ${lineId}
        order by l.run_id, l.trip_gtfs_id, l.position`;

      // Each trip's calls, by direction and run.
      type Trip = { isA: boolean; calls: Call[] };
      const ways = new Map<number, Map<string, Trip>>();
      for (const row of rows) {
        let way = ways.get(row.direction);
        if (!way) ways.set(row.direction, (way = new Map()));
        const key = `${row.isA ? 'a' : 'b'}|${row.trip}`;
        let trip = way.get(key);
        if (!trip) way.set(key, (trip = { isA: row.isA, calls: [] }));
        trip.calls.push({
          station: Number(row.station),
          depart: row.depart,
          load: row.load,
          places: row.places,
          leftBehind: row.leftBehind,
        });
      }

      const directions = [];
      const names = new Map<number, string>();
      for (const [direction, way] of [...ways].sort((x, y) => x[0] - y[0])) {
        const trips = [...way.values()];
        const order = orderStations(trips.map((t) => t.calls.map((c) => c.station)));
        // A trip's last call is where it ends: nothing leaves it with passengers (FR-7).
        const leaves = new Set(trips.flatMap((t) => t.calls.slice(0, -1).map((c) => c.station)));
        const stations = order.filter((id) => leaves.has(id));
        const rowOf = new Map(stations.map((id, i) => [id, i]));
        const side = (isA: boolean): Side => {
          const mine = trips
            .filter((t) => t.isA === isA)
            .sort((x, y) => x.calls[0].depart - y.calls[0].depart);
          const out: Side = { trips: [], rows: [], figures: noTrips() };
          for (const trip of mine) {
            const calls = trip.calls
              .slice(0, -1)
              .filter((c) => c.depart >= p.band[0] && c.depart < p.band[1]);
            if (!calls.length) continue;
            const index = out.trips.push(trip.calls[0].depart) - 1;
            for (const c of calls)
              out.rows.push(index, rowOf.get(c.station)!, c.depart, c.load, c.places, c.leftBehind);
            countTrip(
              out.figures,
              Math.max(...calls.map((c) => c.load)),
              Math.max(...calls.map((c) => c.places)),
              calls.reduce((sum, c) => sum + c.leftBehind, 0),
            );
          }
          return out;
        };
        for (const id of order) names.set(id, '');
        directions.push({
          direction,
          stations,
          // Whether trips call at different stations, so that a blank square may be "no call".
          mixed: new Set(trips.map((t) => t.calls.map((c) => c.station).join(','))).size > 1,
          from: order[0],
          to: order[order.length - 1],
          a: side(true),
          b: p.vs ? side(false) : null,
        });
      }
      const named = names.size
        ? await sql`select id, name from stops where id = any(${[...names.keys()]})`
        : [];
      for (const s of named) names.set(Number(s.id), s.name);
      const name = (id: number) => names.get(id) || 'A stop';
      return {
        run: p.a,
        vs: p.vs?.id ?? null,
        capacity: capacityOf(p.run),
        line: { ...line, id: Number(line.id) },
        directions: directions.map((d) => ({
          ...d,
          stations: d.stations.map((id) => ({ id, name: name(id) })),
          from: name(d.from),
          to: name(d.to),
        })),
      };
    });
  });

  /**
   * The stations where vehicles leave fullest: passengers left behind there, departures full or
   * over, and the fullest departure, in each run. The most left behind first, then the most full
   * departures (FR-17).
   */
  app.get('/api/sim-runs/:id/results/how-full/stops', async (req) => {
    const p = await pair(req, false);
    // ?find= lists the stations whose names hold the text, however quiet, in place of the fullest.
    const find = (p.query.find ?? '').trim();
    // The text as a pattern that matches it anywhere in a name, its own % and _ taken literally.
    const anywhere = `%${find.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const wanted = find
      ? sql`and coalesce(s.parent_id, s.id) in (select n.id from stops n where n.name ilike ${anywhere})`
      : sql`and (l.left_behind > 0 or (l.capacity > 0 and l.load * 2 >= l.capacity))`;
    return cached(p.key, async () => {
      const rows = await sql`
        select coalesce(s.parent_id, s.id) as station, l.run_id = ${p.a} as "isA",
               sum(l.left_behind)::int as "leftBehind",
               count(*) filter (where l.capacity > 0 and l.load >= l.capacity)::int as "full",
               (array_agg(array[l.load::bigint, l.capacity::bigint, l.depart::bigint, coalesce(${lineOf('r')}, 0)]
                          order by case when l.capacity > 0 then l.load::float8 / l.capacity end desc nulls last,
                                   l.depart))[1:1] as top
        from sim_trip_loads l join stops s on s.id = l.stop_id
        left join trips t on t.id = l.trip_id left join routes r on r.id = t.route_id
        where l.run_id in (${p.a}, ${p.b}) and l.depart >= ${p.band[0]} and l.depart < ${p.band[1]}
          ${wanted}
        group by 1, 2`;
      type Side = {
        leftBehind: number;
        full: number;
        top: { load: number; places: number; depart: number; line: number } | null;
      };
      const none = (): Side => ({ leftBehind: 0, full: 0, top: null });
      const byStation = new Map<number, { a: Side; b: Side }>();
      for (const row of rows) {
        const id = Number(row.station);
        let both = byStation.get(id);
        if (!both) byStation.set(id, (both = { a: none(), b: none() }));
        const [load, places, depart, line] = (row.top as (string | number)[][])[0].map(Number);
        const side = row.isA ? both.a : both.b;
        side.leftBehind = row.leftBehind;
        side.full = row.full;
        side.top = places > 0 ? { load, places, depart, line } : null;
      }
      // By this run first; a station that is only full in the other run comes after those.
      const size = (s: { a: Side; b: Side }) =>
        (s.a.leftBehind * 1e6 + s.a.full) * 1e9 + s.b.leftBehind * 1e3 + s.b.full;
      const kept = [...byStation]
        .filter(([, s]) => find !== '' || size(s) > 0)
        .sort((x, y) => size(y[1]) - size(x[1]))
        .slice(0, STATIONS);
      const ids = kept.map(([id]) => id);
      const lineIds = [
        ...new Set(kept.flatMap(([, s]) => [s.a.top?.line ?? 0, s.b.top?.line ?? 0])),
      ].filter((id) => id > 0);
      const stops = ids.length
        ? await sql`select id, name, ST_X(geom) as lon, ST_Y(geom) as lat from stops where id = any(${ids})`
        : [];
      const lines = lineIds.length
        ? await sql`select id, coalesce(short_name, long_name) as name from routes where id = any(${lineIds})`
        : [];
      const stopOf = new Map(stops.map((s) => [Number(s.id), s]));
      const lineName = new Map(lines.map((l) => [Number(l.id), l.name as string]));
      const named = (side: Side) => ({
        ...side,
        top: side.top && { ...side.top, line: lineName.get(side.top.line) ?? null },
      });
      return {
        run: p.a,
        vs: p.vs?.id ?? null,
        capacity: capacityOf(p.run),
        anyLeftBehind: kept.some(([, s]) => s.a.leftBehind + s.b.leftBehind > 0),
        stations: kept
          .map(([id, s]) => {
            const stop = stopOf.get(id);
            return {
              id,
              name: (stop?.name as string) ?? 'A stop',
              lon: stop?.lon ?? null,
              lat: stop?.lat ?? null,
              a: named(s.a),
              b: p.vs ? named(s.b) : null,
            };
          })
          // Found by name: a name that starts with the text comes before one that only holds it
          // ("Wynyard Station" before "Woodville Rd At Wynyard St"). The sort keeps the rest in order.
          .sort((x, y) =>
            find === ''
              ? 0
              : Number(y.name.toLowerCase().startsWith(find.toLowerCase())) -
                Number(x.name.toLowerCase().startsWith(find.toLowerCase())),
          ),
      };
    });
  });
}
