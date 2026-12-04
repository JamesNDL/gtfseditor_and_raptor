// Lines that have a vehicle type of their own by default (migration 0012, decision D62): the B1
// runs double-deckers, where a bus is otherwise assumed to be a standard one.

/**
 * The SQL that gives the published lines of one day the vehicle type that line_default_vehicle
 * names for them, by mode and short name. A line that already has a vehicle type is left alone.
 */
export const lineDefaultsSql = (baselineId: number) => `
  update routes r set vehicle_type_id = d.vehicle_type_id
  from line_default_vehicle d
  where r.baseline_id = ${Number(baselineId)} and r.scenario_id is null and r.vehicle_type_id is null
    and r.mode_id = d.mode_id and r.short_name = d.short_name`;
