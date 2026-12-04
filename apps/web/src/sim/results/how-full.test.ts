import { cellKey, gridOf, noTrips, countTrip, type Departure } from '@gtfs-editor/core';
import { describe, expect, it } from 'vitest';
import {
  cellText,
  changeText,
  columnLabel,
  departuresOf,
  quarterRows,
  stepsText,
} from './how-full.ts';

// BRD how-full-chart FR-14: a square of the grid in words.
const dep = (load: number, places = 100, leftBehind = 0): Departure => ({
  trip: 0,
  station: 0,
  depart: 0,
  load,
  places,
  leftBehind,
});
const cell = (...departures: Departure[]) => gridOf(departures, 900).get(cellKey(0, 0));

describe('cellText', () => {
  it('one departure', () => {
    expect(cellText(cell(dep(88)), 'fullest')).toBe(
      '1 departure, 88% full (88 aboard, 100 places)',
    );
  });

  it('several: the fullest, what is aboard in all, and who was left behind (AC-FR-14.1)', () => {
    expect(cellText(cell(dep(60), dep(104, 100, 12)), 'fullest')).toBe(
      '2 departures, 1 full or over, the fullest 104% full (104 aboard, 100 places); 164 aboard in all, 12 left behind',
    );
    expect(cellText(cell(dep(60), dep(104, 100, 12)), 'together')).toBe(
      '2 departures, 1 full or over, 82% full between them (164 aboard, 200 places), 12 left behind',
    );
  });

  it('says how many of several were full, at exactly full as well', () => {
    expect(cellText(cell(dep(100), dep(100), dep(40)), 'fullest')).toBe(
      '3 departures, 2 full or over, the fullest 100% full (100 aboard, 100 places); 240 aboard in all',
    );
    expect(cellText(cell(dep(60), dep(40)), 'fullest')).toBe(
      '2 departures, none full, the fullest 60% full (60 aboard, 100 places); 100 aboard in all',
    );
  });

  it('nothing, nobody, and places not known', () => {
    expect(cellText(undefined, 'fullest')).toBe('no departures');
    expect(cellText(cell(dep(0)), 'fullest')).toBe('1 departure, nobody aboard');
    expect(cellText(cell(dep(30, 0)), 'fullest')).toBe('1 departure, 30 aboard, places not known');
  });
});

describe('changeText', () => {
  it('fuller, less full, the same, and in one run only (AC-FR-12.1, AC-FR-12.3)', () => {
    expect(changeText(cell(dep(104)), cell(dep(88)), 'fullest')).toBe('16 points fuller');
    expect(changeText(cell(dep(87)), cell(dep(88)), 'fullest')).toBe('1 point less full');
    expect(changeText(cell(dep(50)), cell(dep(50)), 'fullest')).toBe('No change');
    expect(changeText(cell(dep(50)), undefined, 'fullest')).toBe('Only in this run');
    expect(changeText(undefined, cell(dep(50)), 'fullest')).toBe('Only in the other run');
    expect(changeText(undefined, undefined, 'fullest')).toBe('');
  });
});

describe('columnLabel', () => {
  it('a time slot, past midnight too, or a trip by when it set out', () => {
    expect(columnLabel(32, 900, [])).toBe('08:00 to 08:15');
    expect(columnLabel(24, 3600, [])).toBe('24:00 to 25:00');
    expect(columnLabel(1, 'trip', [21600, 22500])).toBe('the trip that set out at 06:15');
  });
});

describe('departuresOf and stepsText', () => {
  it('reads departures six numbers at a time', () => {
    const rows = [0, 2, 100, 5, 60, 0, 1, 3, 200, 61, 60, 4];
    expect(departuresOf({ rows })).toEqual([
      { trip: 0, station: 2, depart: 100, load: 5, places: 60, leftBehind: 0 },
      { trip: 1, station: 3, depart: 200, load: 61, places: 60, leftBehind: 4 },
    ]);
    expect(departuresOf(null)).toEqual([]);
  });

  it('a line in words', () => {
    const line = noTrips();
    countTrip(line, 10, 100, 0, 20);
    countTrip(line, 120, 100, 0, 3);
    expect(stepsText(line)).toBe(
      '23 trips with anyone aboard, by the fullest each gets: 20 under 25%, 3 over 100%',
    );
    expect(stepsText(noTrips())).toBe('No trips with anyone aboard');
  });
});

describe('quarterRows', () => {
  it('adds up each quarter of an hour, with none skipped (AC-FR-28.1)', () => {
    const at = (depart: number, leftBehind: number): Departure => ({
      ...dep(10),
      depart,
      leftBehind,
    });
    const rows = quarterRows(
      [at(54000, 3), at(54100, 4), at(56700, 1)],
      [at(54899, 9)],
      [
        [54000, 85, 240],
        [55800, 12, 0],
      ],
    );
    expect(rows.map((r) => r.start)).toEqual([54000, 54900, 55800, 56700]);
    expect(rows[0]).toEqual({
      start: 54000,
      a: { leftBehind: 7, waiting: 85 },
      b: { leftBehind: 9, waiting: 240 },
    });
    expect(rows[1].a).toEqual({ leftBehind: 0, waiting: 0 });
    expect(rows[2].a.waiting).toBe(12);
    expect(rows[3].a.leftBehind).toBe(1);
    expect(quarterRows([], [], [])).toEqual([]);
  });
});
