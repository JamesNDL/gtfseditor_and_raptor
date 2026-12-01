// duplicateLine edits: a whole line copied as a separate new line of the scenario, with every stop
// pattern and every trip, each trip an offset earlier or later. The original is not touched.
import type { Sql } from '@gtfs-editor/gtfs/db';
import { platformNote, settlePlatforms } from '../platforms.ts';
import { assignVehicles } from '../vehicles.ts';
import { fleetNote } from '../wording.ts';
import { cloneTrips, visible, type Scenario, type Tx } from '../engine.ts';
import { fail } from '../../http.ts';

export interface DuplicateLineBody {
  routeId: number;
  name: string;
  /** How much later (earlier if negative) every copied trip runs, in whole minutes. */
  offsetMins?: number;
}

const NAME_LENGTH = 40;
const MOST_OFFSET_MINS = 120;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Copies a line, its stop patterns and its trips as a new line owned by the scenario. One undoable edit. */
export async function editDuplicateLine(
  tx: Tx,
  sc: Scenario,
  seq: number,
  body: DuplicateLineBody,
) {
  const routeId = Number(body.routeId);
  const name = String(body.name ?? '')
    .trim()
    .slice(0, NAME_LENGTH);
  if (!name) throw fail(400, 'Give the new line a name');
  const offsetMins = Number(body.offsetMins ?? 0);
  if (!Number.isInteger(offsetMins) || Math.abs(offsetMins) > MOST_OFFSET_MINS)
    throw fail(400, 'Give an offset in whole minutes, from 120 earlier to 120 later');
  const delta = offsetMins * 60;

  const [original] = await tx`
    select coalesce(short_name, long_name, 'the line') as name from routes
    where id = ${routeId} and baseline_id = ${sc.baselineId}
      and (scenario_id is null or (scenario_id = ${sc.id} and created_edit <= ${sc.head}))`;
  if (!original) throw fail(404, 'Line not found');
  const trips = await tx`
    select t.id, t.pattern_id, t.start_secs from trips t
    where t.route_id = ${routeId} and ${visible(tx as unknown as Sql, 't', sc)}`;
  if (!trips.length) throw fail(400, 'That line has no trips to copy');
  if (Math.min(...trips.map((t) => t.start_secs as number)) + delta < 0)
    throw fail(400, 'The earliest trip would start before the day does');

  const [line] = await tx`
    insert into routes (baseline_id, gtfs_id, agency_gtfs_id, agency_name, short_name, long_name, description,
                        route_type, mode_id, color, text_color, vehicle_type_id, extra, scenario_id, created_edit)
    select baseline_id, ${`COPY-${sc.id}-${seq}`}, agency_gtfs_id, agency_name, ${name}, long_name, description,
           route_type, mode_id, color, text_color, vehicle_type_id, jsonb_build_object('copyOf', id), ${sc.id}, ${seq}
    from routes where id = ${routeId}
    returning id`;

  // A stop pattern of its own for each one that has trips. Paths are shared: a path never changes.
  const patternIds = [
    ...new Set(trips.map((t) => t.pattern_id as number | null).filter((id) => id !== null)),
  ];
  const keyStart = `copy-${sc.id}-${seq}-`;
  await tx`
    insert into patterns (baseline_id, route_id, direction_id, shape_id, headsign, stop_ids, trip_count, key, scenario_id, created_edit)
    select baseline_id, ${line.id}, direction_id, shape_id, headsign, stop_ids, 0, ${keyStart} || id, ${sc.id}, ${seq}
    from patterns where id = any(${patternIds})`;

  const idMap = await cloneTrips(
    tx,
    sc,
    seq,
    trips.map((t) => t.id as number),
    delta,
    { replace: false, keepVehicle: false },
  );
  const copies = Object.values(idMap);
  await tx`
    update trips t set route_id = ${line.id},
      pattern_id = (select p.id from patterns p where p.baseline_id = ${sc.baselineId} and p.key = ${keyStart} || t.pattern_id)
    where t.id = any(${copies})`;
  // A copy gets a new vehicle, so a vehicle type that was set on the original's vehicle is written
  // on the copied trip itself.
  await tx`
    update trips n set vehicle_type_id = vd.vehicle_type_id
    from trips o join vehicle_days vd on vd.id = o.vehicle_day_id
    where n.id = any(${copies}) and o.id = n.cloned_from
      and n.vehicle_type_id is null and vd.vehicle_type_id is not null`;

  const fleet = await assignVehicles(tx, sc, seq, copies, 'fresh');
  const settled = await settlePlatforms(tx, sc, seq, copies);
  const when = offsetMins
    ? `, ${Math.abs(offsetMins)} min ${offsetMins > 0 ? 'later' : 'earlier'}`
    : ', at the same times';
  return {
    summary: `Duplicated ${original.name} as ${name}: ${count(copies.length, 'trip')} on ${count(patternIds.length, 'stop pattern')}${when}${fleetNote(fleet)}${platformNote(settled)}`,
    idMap: {},
    routeId: line.id as number,
  };
}
