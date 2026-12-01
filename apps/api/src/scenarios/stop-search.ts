// Finding stops by name, for replacing a stop in Change route (BRD duplicate-line FR-16).
import type { FastifyInstance } from 'fastify';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { ROAD_MODES } from '../routing/roads.ts';
import { int } from '../http.ts';
import { scenarioOf } from './engine.ts';
import { stopVisible } from './stops-visible.ts';

/** A stop as the map hands one to the tool that is picking stops. */
interface FoundStop {
  id: number;
  name: string;
  isStation: boolean;
  lon: number;
  lat: number;
}

const MOST_RESULTS = 20;
const FEWEST_LETTERS = 2;

/** The text as a pattern that matches it anywhere in a name, with its own % and _ taken literally. */
const anywhere = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** "151.2,-33.8" as a point, or null. */
function parsePoint(raw: string | undefined): { lon: number; lat: number } | null {
  const [lon, lat] = (raw ?? '').split(',').map(Number);
  return Number.isFinite(lon) && Number.isFinite(lat) ? { lon, lat } : null;
}

export function stopSearchRoutes(app: FastifyInstance, sql: Sql) {
  /**
   * Stops of a day whose names hold the text: bus and coach stops for a road mode, stations that
   * have a platform of the mode otherwise. Stops the scenario deleted are left out and ones it
   * added for that mode are in (decision D50). Nearest to `near` first when it is given, else by name.
   */
  app.get('/api/baselines/:b/stops/search', async (req): Promise<FoundStop[]> => {
    const baselineId = int((req.params as { b: string }).b);
    const query = req.query as Record<string, string | undefined>;
    const text = (query.q ?? '').trim();
    if (text.length < FEWEST_LETTERS) return [];
    const sc = await scenarioOf(req, sql);
    const mode = query.mode ?? null;
    const near = parsePoint(query.near);
    // A stop the scenario added carries the mode it was added for, as a published stop does.
    const suits = (alias: string) =>
      mode === null ? sql`true` : sql`${mode} = any(${sql(alias)}.mode_ids)`;
    const kind =
      mode === null || ROAD_MODES.has(mode)
        ? sql`s.location_type = 0 and ${suits('s')}`
        : sql`s.location_type = 1 and exists (
            select 1 from stops c
            where c.parent_id = s.id and c.location_type = 0 and ${suits('c')} and ${stopVisible(sql, 'c', sc)})`;
    const order = near
      ? sql`ST_Distance(s.geom::geography, ST_SetSRID(ST_MakePoint(${near.lon}, ${near.lat}), 4326)::geography), s.name, s.id`
      : sql`s.name, s.id`;
    return sql<FoundStop[]>`
      select s.id, s.name, (s.location_type = 1) as "isStation", ST_X(s.geom) as lon, ST_Y(s.geom) as lat
      from stops s
      where s.baseline_id = ${baselineId} and s.name ilike ${anywhere(text)}
        and ${kind} and ${stopVisible(sql, 's', sc)}
      order by ${order}
      limit ${MOST_RESULTS}`;
  });
}
