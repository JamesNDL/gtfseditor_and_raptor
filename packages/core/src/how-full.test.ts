import { describe, expect, it } from 'vitest';
import {
  STEP_EMPTY,
  STEP_FULL,
  STEP_OVER,
  STEP_UNKNOWN,
  cellKey,
  cellShare,
  cellStep,
  changeOf,
  changeStep,
  countTrip,
  fullStep,
  gridOf,
  noTrips,
  orderStations,
  type Departure,
} from './how-full.ts';

// BRD how-full-chart.
const dep = (
  station: number,
  depart: number,
  load: number,
  places = 100,
  leftBehind = 0,
  trip = 0,
): Departure => ({ trip, station, depart, load, places, leftBehind });

describe('fullStep', () => {
  it('gives 99%, 100% and 101% three different steps (AC-FR-10.1)', () => {
    expect(fullStep(99, 100)).toBe(5);
    expect(fullStep(100, 100)).toBe(STEP_FULL);
    expect(fullStep(101, 100)).toBe(STEP_OVER);
  });

  it('steps up at 25, 50, 70 and 85%', () => {
    expect([1, 24, 25, 49, 50, 69, 70, 84, 85].map((load) => fullStep(load, 100))).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 5,
    ]);
  });

  it('empty with nobody aboard, not known with no places', () => {
    expect(fullStep(0, 100)).toBe(STEP_EMPTY);
    expect(fullStep(0, 0)).toBe(STEP_EMPTY);
    expect(fullStep(5, 0)).toBe(STEP_UNKNOWN);
  });
});

describe('gridOf', () => {
  const quarter = 900;

  it('puts 08:14 in the 08:00 slot and 08:15 in the next (AC-FR-8.1)', () => {
    const cells = gridOf([dep(2, 8 * 3600 + 14 * 60, 10), dep(2, 8 * 3600 + 15 * 60, 20)], quarter);
    expect(cells.get(cellKey(2, 32))?.aboard).toBe(10);
    expect(cells.get(cellKey(2, 33))?.aboard).toBe(20);
  });

  it('carries on past midnight', () => {
    const cells = gridOf([dep(0, 24 * 3600 + 60, 5)], 3600);
    expect(cells.get(cellKey(0, 24))?.n).toBe(1);
  });

  it('one column for each trip when asked (AC-FR-8.2)', () => {
    const cells = gridOf([dep(0, 100, 5, 100, 0, 0), dep(0, 110, 7, 100, 0, 1)], 'trip');
    expect(cells.get(cellKey(0, 0))?.aboard).toBe(5);
    expect(cells.get(cellKey(0, 1))?.aboard).toBe(7);
  });

  it('fullest against all together (AC-FR-9.1)', () => {
    const cell = gridOf([dep(0, 10, 60), dep(0, 20, 110, 100, 12)], quarter).get(cellKey(0, 0))!;
    expect(cell).toMatchObject({ n: 2, aboard: 170, places: 200, leftBehind: 12 });
    expect(cellStep(cell, 'fullest')).toBe(STEP_OVER);
    expect(cellShare(cell, 'fullest')).toBeCloseTo(1.1);
    expect(cellStep(cell, 'together')).toBe(5);
    expect(cellShare(cell, 'together')).toBeCloseTo(0.85);
  });

  it('fullest is by share, not by passengers', () => {
    const cell = gridOf([dep(0, 10, 300, 1000), dep(0, 20, 45, 50)], quarter).get(cellKey(0, 0))!;
    expect(cellShare(cell, 'fullest')).toBeCloseTo(0.9);
  });

  it('an empty vehicle makes a square; no departure makes none (AC-FR-9.2)', () => {
    const cells = gridOf([dep(0, 10, 0)], quarter);
    expect(cellStep(cells.get(cellKey(0, 0))!, 'fullest')).toBe(STEP_EMPTY);
    expect(cells.get(cellKey(0, 1))).toBeUndefined();
  });

  it('places of nought count in no step', () => {
    const cell = gridOf([dep(0, 10, 30, 0)], quarter).get(cellKey(0, 0))!;
    expect(cellStep(cell, 'fullest')).toBe(STEP_UNKNOWN);
    expect(cellShare(cell, 'together')).toBeNull();
    expect(cell.aboard).toBe(30);
  });
});

describe('changeOf', () => {
  const one = (load: number) => gridOf([dep(0, 0, load)], 900).get(cellKey(0, 0));

  it('104% against 88% is 16 points fuller (AC-FR-12.1)', () => {
    expect(changeOf(one(104), one(88), 'fullest')).toEqual({ kind: 'both', points: 16 });
    expect(changeOf(one(40), one(90), 'fullest')).toEqual({ kind: 'both', points: -50 });
  });

  it('marks a square with departures in one run only (AC-FR-12.3)', () => {
    expect(changeOf(one(50), undefined, 'fullest')).toEqual({ kind: 'onlyA' });
    expect(changeOf(undefined, one(50), 'fullest')).toEqual({ kind: 'onlyB' });
    expect(changeOf(undefined, undefined, 'fullest')).toEqual({ kind: 'none' });
  });

  it('an empty vehicle in both runs is no change', () => {
    expect(changeOf(one(0), one(0), 'together')).toEqual({ kind: 'both', points: 0 });
  });

  it('steps', () => {
    expect([0, 4, 5, 14, 15, 29, 30, 80].map(changeStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(changeStep(-16)).toBe(-2);
  });
});

describe('countTrip', () => {
  it('counts each trip by its fullest moment (AC-FR-2.1)', () => {
    const line = noTrips();
    for (let i = 0; i < 8; i++) countTrip(line, 40, 100, 0);
    countTrip(line, 105, 100, 3);
    countTrip(line, 131, 100, 9);
    countTrip(line, 0, 100, 0); // carries nobody: not a trip with anyone aboard
    expect(line.trips).toBe(10);
    expect(line.steps[STEP_OVER]).toBe(2);
    expect(line.steps[2]).toBe(8);
    expect(line.full).toBe(2);
    expect(line.peak).toBeCloseTo(1.31);
    expect(line.leftBehind).toBe(12);
  });

  it('a trip whose places are not known is counted apart', () => {
    const line = noTrips();
    countTrip(line, 20, 0, 0);
    expect(line).toMatchObject({ trips: 1, unknown: 1, full: 0, peak: null });
  });
});

describe('orderStations', () => {
  it('one stop pattern: as it is', () => {
    expect(orderStations([[1, 2, 3]])).toEqual([1, 2, 3]);
  });

  it('a short working that starts part way along does not move its first station', () => {
    expect(
      orderStations([
        [3, 4, 5],
        [1, 2, 3, 4, 5],
        [3, 4, 5],
      ]),
    ).toEqual([1, 2, 3, 4, 5]);
  });

  it('an express and an all-stops trip, and a branch', () => {
    expect(
      orderStations([
        [1, 3, 5],
        [1, 2, 3, 4, 5],
      ]),
    ).toEqual([1, 2, 3, 4, 5]);
    // 1 2 3 4, and a branch 1 2 8 9: the branch follows the station it leaves the main line at.
    expect(
      orderStations([
        [1, 2, 3, 4],
        [1, 2, 8, 9],
      ]),
    ).toEqual([1, 2, 8, 9, 3, 4]);
  });

  it('a trip that starts before the others', () => {
    expect(
      orderStations([
        [2, 3, 4],
        [0, 3, 4],
      ]),
    ).toEqual([2, 0, 3, 4]);
    expect(orderStations([[2, 3], [7, 8, 9].slice(0, 1)])).toEqual([2, 3, 7]);
  });

  it('a loop back to the start counts the station once', () => {
    expect(orderStations([[1, 2, 3, 1]])).toEqual([1, 2, 3]);
  });
});
