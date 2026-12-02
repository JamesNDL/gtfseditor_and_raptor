// A line's stops in a run, as the results card shows them: each direction apart with its stops in
// the order the line calls at them, and each station added up over both directions.
import type { LineDetail } from '../results.ts';

/** One stop in one direction: who got on and off there in this run (a) and the one compared with (b). */
export type LineStop = LineDetail['stops'][number] & { direction: number };

type Counts = Pick<LineStop, 'aOn' | 'aOff' | 'bOn' | 'bOff'>;
const COUNTS = ['aOn', 'aOff', 'bOn', 'bOff'] as const;

export interface WayStops {
  direction: number;
  /** The first and last stop, which is how the direction is named. */
  from: string;
  to: string;
  stops: LineStop[];
  /** The biggest count at any stop, in either run: what the bars are scaled by. Never 0. */
  max: number;
  total: Counts;
}

/** Each direction of the line, with its stops in the order the line calls at them. */
export function byDirection(stops: LineStop[]): WayStops[] {
  const directions = [...new Set(stops.map((s) => s.direction))].sort((x, y) => x - y);
  return directions.map((direction) => {
    const mine = stops.filter((s) => s.direction === direction).sort((x, y) => x.at - y.at);
    const total: Counts = { aOn: 0, aOff: 0, bOn: 0, bOff: 0 };
    for (const s of mine) for (const k of COUNTS) total[k] += s[k];
    return {
      direction,
      from: mine[0].name,
      to: mine[mine.length - 1].name,
      stops: mine,
      max: Math.max(1, ...mine.flatMap((s) => COUNTS.map((k) => s[k]))),
      total,
    };
  });
}

/** Each station once, its counts added up over both directions. */
export function stationTotals(stops: LineStop[]): LineStop[] {
  const byId = new Map<number, LineStop>();
  for (const s of stops) {
    const sum = byId.get(s.id);
    if (!sum) byId.set(s.id, { ...s });
    else for (const k of COUNTS) sum[k] += s[k];
  }
  return [...byId.values()];
}
