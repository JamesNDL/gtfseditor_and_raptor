// deletePattern edits: every trip of one stop pattern taken out of the scenario. A stop pattern
// with no trips is left out of every list, so nothing else needs to change.
import type { Sql } from '@gtfs-editor/gtfs/db';
import { removeTrips, visible, type Scenario, type Tx } from '../engine.ts';
import { fail } from '../../http.ts';

export interface DeletePatternBody {
  patternId: number;
}

const tidy = (stopName: string) => stopName.replace(/,.*$/, '').replace(/ Station$/, '');

/** Takes one of a line's stop patterns out of the scenario: every trip that still runs it. */
export async function editDeletePattern(
  tx: Tx,
  sc: Scenario,
  seq: number,
  body: DeletePatternBody,
) {
  const patternId = Number(body.patternId);
  const [pattern] = await tx`
    select coalesce(r.short_name, r.long_name, 'the line') as line, f.name as first, l.name as last
    from patterns p
    join routes r on r.id = p.route_id
    join stops f on f.id = p.stop_ids[1]
    join stops l on l.id = p.stop_ids[cardinality(p.stop_ids)]
    where p.id = ${patternId} and p.baseline_id = ${sc.baselineId}`;
  if (!pattern) throw fail(404, 'Stop pattern not found');
  const trips = await tx`
    select t.id from trips t
    where t.pattern_id = ${patternId} and ${visible(tx as unknown as Sql, 't', sc)}`;
  if (!trips.length) throw fail(400, 'No trips use that stop pattern any more');
  await removeTrips(
    tx,
    sc,
    seq,
    trips.map((t) => t.id as number),
  );
  return {
    summary: `Deleted the ${tidy(pattern.first)} → ${tidy(pattern.last)} stop pattern of ${pattern.line}: ${trips.length} trip${trips.length === 1 ? '' : 's'}`,
    idMap: {},
  };
}
