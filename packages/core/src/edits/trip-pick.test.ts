import { describe, expect, it } from 'vitest';
import { pickTrips } from './trip-pick.ts';

// Ten trips, ten minutes apart from 06:00, given out of order to show the order does not matter.
const trips = Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, startSecs: 21600 + i * 600 }));
const shuffled = [trips[3], trips[0], trips[9], ...trips.filter((_, i) => ![0, 3, 9].includes(i))];
const all = { every: 1, from: 1, startSecs: null, endSecs: null };

describe('pickTrips', () => {
  it('picks every trip when asked for every one', () => {
    expect(pickTrips(shuffled, all)).toEqual(trips.map((t) => t.id));
  });
  it('picks every second trip, starting from the first', () => {
    expect(pickTrips(shuffled, { ...all, every: 2 })).toEqual([100, 102, 104, 106, 108]);
  });
  it('picks every second trip, starting from the second', () => {
    expect(pickTrips(shuffled, { ...all, every: 2, from: 2 })).toEqual([101, 103, 105, 107, 109]);
  });
  it('picks every third trip, starting from the third', () => {
    expect(pickTrips(shuffled, { ...all, every: 3, from: 3 })).toEqual([102, 105, 108]);
  });
  it('picks only trips that leave between two times, both ends counted', () => {
    expect(pickTrips(shuffled, { ...all, startSecs: 22200, endSecs: 23400 })).toEqual([
      101, 102, 103,
    ]);
  });
  it('counts from the first trip inside the times, not the first of the day', () => {
    expect(pickTrips(shuffled, { ...all, every: 2, startSecs: 22200, endSecs: null })).toEqual([
      101, 103, 105, 107, 109,
    ]);
  });
  it('picks nothing when no trip leaves between the times', () => {
    expect(pickTrips(shuffled, { ...all, startSecs: 100, endSecs: 200 })).toEqual([]);
  });
  it('treats a count that is not a whole number of one or more as every trip', () => {
    expect(pickTrips(trips, { ...all, every: 0 })).toHaveLength(10);
    expect(pickTrips(trips, { ...all, every: 2.5, from: 0 })).toEqual([100, 102, 104, 106, 108]);
  });
  it('orders trips that leave at the same time by id', () => {
    const tied = [
      { id: 9, startSecs: 100 },
      { id: 3, startSecs: 100 },
      { id: 5, startSecs: 50 },
    ];
    expect(pickTrips(tied, { ...all, every: 2 })).toEqual([5, 9]);
  });
});
