import { describe, expect, it } from 'vitest';
import { byDirection, stationTotals, type LineStop } from './line-stops.ts';

const stop = (
  id: number,
  direction: number,
  at: number,
  counts: Partial<Pick<LineStop, 'aOn' | 'aOff' | 'bOn' | 'bOff'>> = {},
): LineStop => ({
  id,
  name: `Stop ${id}`,
  direction,
  at,
  aOn: 0,
  aOff: 0,
  bOn: 0,
  bOff: 0,
  ...counts,
});

describe('byDirection', () => {
  it('lists each direction on its own, its stops in the order the line calls at them', () => {
    const ways = byDirection([
      stop(3, 1, 0, { aOn: 5 }),
      stop(2, 0, 1.2, { aOff: 4 }),
      stop(1, 0, 0, { aOn: 9 }),
      stop(3, 0, 2, { aOff: 5 }),
      stop(1, 1, 2, { aOff: 5 }),
    ]);
    expect(ways.map((w) => w.direction)).toEqual([0, 1]);
    expect(ways[0].stops.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(ways[1].stops.map((s) => s.id)).toEqual([3, 1]);
  });

  it('names a direction by its first and last stop', () => {
    const [way] = byDirection([stop(1, 0, 0), stop(2, 0, 1), stop(3, 0, 2)]);
    expect(way.from).toBe('Stop 1');
    expect(way.to).toBe('Stop 3');
  });

  it('gives the biggest count of the direction, in either run, for scaling its bars', () => {
    const ways = byDirection([
      stop(1, 0, 0, { aOn: 9, bOn: 30 }),
      stop(2, 0, 1, { aOff: 12 }),
      stop(2, 1, 0, { aOn: 3 }),
    ]);
    expect(ways[0].max).toBe(30);
    expect(ways[1].max).toBe(3);
  });

  it('adds up the direction: on and off, in each run', () => {
    const [way] = byDirection([
      stop(1, 0, 0, { aOn: 9, bOn: 7 }),
      stop(2, 0, 1, { aOn: 1, aOff: 4, bOff: 2 }),
      stop(3, 0, 2, { aOff: 6, bOff: 5 }),
    ]);
    expect(way.total).toEqual({ aOn: 10, aOff: 10, bOn: 7, bOff: 7 });
  });

  it('never scales by nothing', () => {
    expect(byDirection([stop(1, 0, 0)])[0].max).toBe(1);
  });
});

describe('stationTotals', () => {
  it('adds a station up over both directions', () => {
    const totals = stationTotals([
      stop(1, 0, 0, { aOn: 9, bOn: 7 }),
      stop(2, 0, 1, { aOff: 4 }),
      stop(1, 1, 5, { aOff: 8, bOff: 6 }),
    ]);
    expect(totals).toHaveLength(2);
    expect(totals.find((s) => s.id === 1)).toMatchObject({ aOn: 9, aOff: 8, bOn: 7, bOff: 6 });
    expect(totals.find((s) => s.id === 2)).toMatchObject({ aOn: 0, aOff: 4 });
  });
});
