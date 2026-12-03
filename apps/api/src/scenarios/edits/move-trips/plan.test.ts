import { describe, expect, it } from 'vitest';
import { groupTrips, stopChanges } from './plan.ts';

// BRD move-trips-to-stop-pattern FR-17 and FR-12: which trips change, and the stops they gain
// and lose. Stops 11, 12 ... are platforms; their stations are 1, 2 ...
const trip = (id: number, stopIds: number[], stationIds = stopIds) => ({ id, stopIds, stationIds });

describe('groupTrips', () => {
  const target = { stopIds: [11, 13, 14], stationIds: [1, 3, 4] };

  it('leaves out a trip that already calls at these stops', () => {
    const sorted = groupTrips(
      [trip(1, [11, 13, 14], [1, 3, 4]), trip(2, [11, 12, 13, 14], [1, 2, 3, 4])],
      target,
    );
    expect(sorted.already).toEqual([1]);
    expect(sorted.groups).toHaveLength(1);
    expect(sorted.groups[0].tripIds).toEqual([2]);
    expect(sorted.groups[0].keptAt).toEqual([0, 2, 3]);
  });

  it('groups trips by the stops they call at', () => {
    const sorted = groupTrips(
      [
        trip(1, [11, 12, 13, 14], [1, 2, 3, 4]),
        trip(2, [13, 14], [3, 4]),
        trip(3, [11, 12, 13, 14], [1, 2, 3, 4]),
      ],
      target,
    );
    expect(sorted.groups.map((g) => g.tripIds)).toEqual([[1, 3], [2]]);
    expect(sorted.groups[1].keptAt).toEqual([-1, 0, 1]);
  });

  it('a trip that shares no stop cannot be moved', () => {
    const sorted = groupTrips([trip(1, [91, 92], [9, 8])], target);
    expect(sorted.apart).toEqual([1]);
    expect(sorted.groups).toEqual([]);
  });

  it('another platform of the same station is the same stop, kept', () => {
    // The trip uses platform 23 at station 3, where the new stop pattern uses platform 13.
    const sorted = groupTrips([trip(1, [11, 12, 23, 14], [1, 2, 3, 4])], target);
    expect(sorted.already).toEqual([]);
    expect(sorted.groups[0].keptAt).toEqual([0, 2, 3]);
  });

  it('a trip that differs only by a platform still moves', () => {
    const sorted = groupTrips([trip(1, [11, 23, 14], [1, 3, 4])], target);
    expect(sorted.already).toEqual([]);
    expect(sorted.groups[0].keptAt).toEqual([0, 1, 2]);
  });
});

describe('stopChanges', () => {
  const stop = (id: number, name: string) => ({
    id,
    name,
    lon: 0,
    lat: 0,
    locationType: 0,
    parentId: null,
  });
  const names = new Map([
    [11, 'Central Station, Platform 16'],
    [12, 'Redfern Station, Platform 3'],
    [23, 'Strathfield Station, Platform 2'],
    [14, 'Hornsby Station, Platform 1'],
  ]);

  it('names the stops gained and lost, and a change of platform on its own', () => {
    const target = {
      stops: [
        stop(11, 'Central Station, Platform 16'),
        stop(13, 'Strathfield Station, Platform 5'),
        stop(14, 'Hornsby Station, Platform 1'),
        stop(15, 'Berowra Station, Platform 2'),
      ],
    };
    const group = { stopIds: [11, 12, 23, 14], tripIds: [1], keptAt: [0, 2, 3, -1] };
    expect(stopChanges(group, target, names)).toEqual({
      added: ['Berowra'],
      removed: ['Redfern'],
      replatformed: ['Strathfield'],
    });
  });
});
