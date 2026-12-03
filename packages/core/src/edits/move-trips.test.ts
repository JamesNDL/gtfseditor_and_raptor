import { describe, expect, it } from 'vitest';
import { keptIndexes, type OldCall } from './reshape.ts';
import { mirrors, moveTimes, patternLabel, type DonorCall } from './move-trips.ts';

// BRD move-trips-to-stop-pattern FR-9: a moved trip keeps its times at the first stop both stop
// patterns call at and on the stretches they share; elsewhere it takes the times of the trip of
// the new stop pattern nearest in time.
const call = (arr: number, dep = arr): OldCall => ({ arr, dep, pickup: 0, dropOff: 0 });
const donor = (...times: [number, number][]): DonorCall[] =>
  times.map(([arr, dep]) => ({ arr, dep }));

describe('moveTimes', () => {
  // An all-stops trip over stops 1 2 3 4: leaves 1000, calls 1100-1110 and 1200-1210, arrives 1300.
  const allStops = [call(1000), call(1100, 1110), call(1200, 1210), call(1300)];
  // An express over 1 2 4, an hour later: 2 to 4 without stopping takes 150 s, not 190.
  const express = donor([4600, 4600], [4700, 4705], [4855, 4855]);

  it('all-stops to express: same start, the skipped stretch at the express time (AC-FR-9.1)', () => {
    const keptAt = keptIndexes([1, 2, 3, 4], [1, 2, 4]);
    const out = moveTimes(allStops, keptAt, [express])!;
    expect(out.map((c) => [c.arr, c.dep])).toEqual([
      [1000, 1000],
      [1100, 1110], // its own stop time at a stop it already called at
      [1260, 1260], // 150 s on from 1110, as the express runs it
    ]);
  });

  it('express to all-stops: the added stop gets the run times and stop time of the donor', () => {
    const old = [call(1000), call(1100, 1105), call(1255)];
    const keptAt = keptIndexes([1, 2, 4], [1, 2, 3, 4]);
    const all = donor([5000, 5000], [5100, 5110], [5200, 5215], [5300, 5300]);
    const out = moveTimes(old, keptAt, [all])!;
    expect(out.map((c) => [c.arr, c.dep])).toEqual([
      [1000, 1000],
      [1100, 1105],
      [1195, 1210], // 90 s run, 15 s stop: the donor's (AC-FR-9.3)
      [1295, 1295], // 85 s run
    ]);
    expect(out[2].from).toBe(-1);
  });

  it('a later first stop: the times at the first shared stop are kept (AC-FR-9.2)', () => {
    // The new stop pattern is a short working over 2 3 4.
    const keptAt = keptIndexes([1, 2, 3, 4], [2, 3, 4]);
    const short = donor([9000, 9000], [9100, 9110], [9200, 9200]);
    const out = moveTimes(allStops, keptAt, [short])!;
    expect(out[0].dep).toBe(1110);
    expect(out[1]).toMatchObject({ arr: 1200, dep: 1210 });
    expect(out[2].arr).toBe(1300);
  });

  it('an earlier first stop: the trip starts earlier by the run time of the donor', () => {
    const old = [call(1110), call(1200, 1210), call(1300)];
    const keptAt = keptIndexes([2, 3, 4], [1, 2, 3, 4]);
    const all = donor([5000, 5000], [5120, 5130], [5200, 5215], [5300, 5300]);
    const out = moveTimes(old, keptAt, [all])!;
    // Leaves stop 2 at 1110 as before, so arrives there 10 s earlier and left stop 1 120 s before.
    expect(out[1].dep).toBe(1110);
    expect(out[0].dep).toBe(1110 - 10 - 120);
    expect(out[3].arr).toBe(1300);
  });

  it('takes the donor that leaves the first shared stop nearest in time', () => {
    const keptAt = keptIndexes([1, 2, 3, 4], [1, 2, 4]);
    const far = donor([9000, 9000], [9100, 9105], [9900, 9900]);
    const near = donor([1300, 1300], [1400, 1405], [1505, 1505]);
    const out = moveTimes(allStops, keptAt, [far, near])!;
    expect(out[2].arr).toBe(1110 + 100);
  });

  it('null when the stop patterns share no stop, or no trip runs the new one', () => {
    expect(moveTimes(allStops, [-1, -1], [donor([1, 1], [2, 2])])).toBeNull();
    expect(moveTimes(allStops, keptIndexes([1, 2, 3, 4], [1, 2, 4]), [])).toBeNull();
    // A donor with the wrong number of calls cannot be used.
    expect(
      moveTimes(allStops, keptIndexes([1, 2, 3, 4], [1, 2, 4]), [donor([1, 1], [2, 2])]),
    ).toBeNull();
  });

  it('opens a stop to passengers when it stops being the end of the trip', () => {
    const old = [
      { arr: 1000, dep: 1000, pickup: 0, dropOff: 1 },
      { arr: 1100, dep: 1100, pickup: 1, dropOff: 0 },
    ];
    const keptAt = keptIndexes([1, 2], [1, 2, 3]);
    const longer = donor([5000, 5000], [5100, 5120], [5220, 5220]);
    const out = moveTimes(old, keptAt, [longer])!;
    expect(out[1]).toMatchObject({ arr: 1100, dep: 1120, pickup: 0, dropOff: 0 });
    expect(out[2]).toMatchObject({ arr: 1220, pickup: 1 });
  });
});

describe('mirrors', () => {
  const s = (id: number, parentId: number | null, lon = 151, lat = -33) => ({
    id,
    parentId,
    lon,
    lat,
  });

  it('platforms of the same stations in the opposite order', () => {
    const out = [s(1, 10, 151.0), s(2, 20, 151.1), s(3, 30, 151.2)];
    const back = [s(6, 30, 151.2), s(5, 20, 151.1), s(4, 10, 151.0)];
    expect(mirrors(out, back)).toBe(true);
    expect(mirrors(out, [...back].reverse())).toBe(false);
  });

  it('stops across the road from each other', () => {
    const out = [s(1, null, 151.0, -33), s(2, null, 151.01, -33)];
    const back = [s(4, null, 151.01, -33.0005), s(3, null, 151.0, -33.0005)];
    expect(mirrors(out, back)).toBe(true);
    const far = [s(4, null, 151.01, -33.01), s(3, null, 151.0, -33.0005)];
    expect(mirrors(out, far)).toBe(false);
  });

  it('not when one has more stops', () => {
    const out = [s(1, 10), s(2, 20), s(3, 30)];
    expect(mirrors(out, [s(6, 30), s(4, 10)])).toBe(false);
  });
});

describe('patternLabel', () => {
  it('names a stop pattern by its ends', () => {
    expect(patternLabel('Central Station, Platform 16', 'Hornsby Station', 9)).toBe(
      'Central → Hornsby (9 stops)',
    );
  });
});
