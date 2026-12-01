// Working out a line's vehicles again as part of a reshape. A reshape that makes trips longer or
// shorter leaves each trip on its old vehicle, whose next trip may then leave before it arrives.
// With this the whole line is chained onto vehicles afresh in the same edit, as "Work out the
// vehicles again" does on its own.
import type { Sql } from '@gtfs-editor/gtfs/db';
import { assignVehicles } from '../../vehicles.ts';
import { visible, type Scenario } from '../../engine.ts';
import type { ReshapeDeps } from './types.ts';

/**
 * Takes every trip of the line off its vehicle and chains them all afresh. `rebuilt` are the trips
 * the reshape has just made, which must have been made without vehicles; the line's other trips
 * are replaced by copies without vehicles here. Gives the copies' ids against the trips they
 * replace, and words for the edit's summary.
 */
export async function replanAfterReshape(
  tx: Sql,
  sc: Scenario,
  seq: number,
  routeId: number,
  rebuilt: number[],
  deps: ReshapeDeps,
): Promise<{ idMap: Record<number, number>; note: string }> {
  const now = { ...sc, head: seq };
  // The vehicles the line used before this edit, for the summary.
  const [{ n: before }] = await tx`
    select count(distinct t.vehicle_day_id)::int as n from trips t
    where t.route_id = ${routeId} and t.baseline_id = ${sc.baselineId} and ${visible(tx, 't', sc)}`;
  const others = await tx`
    select t.id from trips t
    where t.route_id = ${routeId} and t.baseline_id = ${sc.baselineId} and ${visible(tx, 't', now)}
      and t.id <> all(${rebuilt})`;
  const idMap = await deps.cloneTrips(
    tx,
    sc,
    seq,
    others.map((t) => t.id as number),
    0,
    { replace: true, keepVehicle: false },
  );
  const all = [...rebuilt, ...Object.values(idMap)];
  // A trip taken off its vehicle keeps the vehicle type that was set on that vehicle.
  await tx`
    update trips n set vehicle_type_id = vd.vehicle_type_id
    from trips o join vehicle_days vd on vd.id = o.vehicle_day_id
    where n.id = any(${all}) and o.id = n.cloned_from
      and n.vehicle_type_id is null and vd.vehicle_type_id is not null`;
  const fleet = await assignVehicles(tx, sc, seq, all, 'fresh');
  return {
    idMap,
    note: `. Vehicles worked out again for all ${all.length} trips of the line: ${fleet.added} vehicle${fleet.added === 1 ? '' : 's'} where there ${before === 1 ? 'was' : 'were'} ${before}`,
  };
}
