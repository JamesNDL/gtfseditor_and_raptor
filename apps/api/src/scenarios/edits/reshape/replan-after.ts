// Putting right the vehicles after a reshape. A reshape leaves each trip on its vehicle, and a trip
// that is now longer, or ends somewhere else, may no longer fit the trip its vehicle runs next.
// Only those trips are moved: to a vehicle of the line with spare time, or to a new one. Every other
// trip stays on the vehicle it had, so vehicles shared with other lines keep their days whole.
// (Until 3 Dec the whole line was taken off its vehicles and chained afresh: B1, which shares most
// of its buses with other lines, was said to add 75 vehicles. Decision D57.)
import { DEFAULT_CHAIN_RULES, tripsToMove, type FitTrip, type RuleSet } from '@gtfs-editor/core';
import type { Sql } from '@gtfs-editor/gtfs/db';
import { assignVehicles } from '../../vehicles.ts';
import { visible, type Scenario } from '../../engine.ts';

interface Row extends FitTrip {
  vd: number | null;
  ruleSet: RuleSet;
  clonedFrom: number | null;
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/**
 * Moves the rebuilt trips their vehicles can no longer run, and gives words for the edit's
 * summary. `rebuilt` are the trips the reshape has just made, each still on the vehicle of the
 * trip it replaced.
 */
export async function replanAfterReshape(
  tx: Sql,
  sc: Scenario,
  seq: number,
  rebuilt: number[],
): Promise<{ note: string }> {
  const now = { ...sc, head: seq };
  const load = async (where: ReturnType<Sql>): Promise<Row[]> => {
    const rows = await tx`
      select t.id, t.vehicle_day_id as vd, t.start_secs as s, t.end_secs as e, m.rule_set,
             t.cloned_from,
             ST_X(coalesce(fp.geom, f.geom)) as fx, ST_Y(coalesce(fp.geom, f.geom)) as fy,
             ST_X(coalesce(lp.geom, l.geom)) as lx, ST_Y(coalesce(lp.geom, l.geom)) as ly
      from trips t
      join routes r on r.id = t.route_id
      join modes m on m.id = r.mode_id
      join stops f on f.id = t.first_stop_id
      join stops l on l.id = t.last_stop_id
      left join stops fp on fp.id = f.parent_id and m.rule_set <> 'road'
      left join stops lp on lp.id = l.parent_id and m.rule_set <> 'road'
      where ${where}`;
    return rows.map((r) => ({
      id: r.id,
      vd: r.vd,
      s: r.s,
      e: r.e,
      ruleSet: r.rule_set as RuleSet,
      clonedFrom: r.cloned_from,
      fx: r.fx,
      fy: r.fy,
      lx: r.lx,
      ly: r.ly,
      was: null,
    }));
  };
  // Every trip the rebuilt trips' vehicles run now, on this line or another.
  const running = await load(tx`
    t.vehicle_day_id in (
      select x.vehicle_day_id from trips x where x.id = any(${rebuilt}) and x.vehicle_day_id is not null)
    and ${visible(tx, 't', now)}`);
  const changed = new Set(rebuilt);
  const olds = running.filter((t) => changed.has(t.id) && t.clonedFrom !== null);
  const before = new Map(
    (await load(tx`t.id = any(${olds.map((t) => t.clonedFrom!)})`)).map((t) => [t.id, t]),
  );
  for (const t of olds) t.was = before.get(t.clonedFrom!) ?? null;

  const days = new Map<number, Row[]>();
  for (const t of running) {
    const day = days.get(t.vd!) ?? [];
    day.push(t);
    days.set(t.vd!, day);
  }
  const moved: number[] = [];
  for (const day of days.values())
    moved.push(...tripsToMove(day, DEFAULT_CHAIN_RULES[day[0].ruleSet]));
  if (!moved.length) return { note: '. Every changed trip still fits the vehicle it had' };

  const fleet = await assignVehicles(tx, sc, seq, moved, false);
  // A new vehicle is of the type that was set on the vehicle its first trip came from.
  await tx`
    update vehicle_days nd set vehicle_type_id = od.vehicle_type_id
    from trips n join trips o on o.id = n.cloned_from join vehicle_days od on od.id = o.vehicle_day_id
    where n.vehicle_day_id = nd.id and n.id = any(${moved}) and nd.scenario_id = ${sc.id}
      and nd.created_edit = ${seq} and nd.vehicle_type_id is null and od.vehicle_type_id is not null`;
  return {
    note:
      `. Vehicles worked out again for the ${count(moved.length, 'trip')} a vehicle could no longer run: ` +
      `${fleet.reused} moved to vehicles with spare time, ${moved.length - fleet.reused} onto ${count(fleet.added, 'new vehicle')}`,
  };
}
