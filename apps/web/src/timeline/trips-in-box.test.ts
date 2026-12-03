import { describe, expect, it } from 'vitest';
import { togglePicked, tripsInBox } from './trips-in-box.ts';

// BRD move-trips-to-stop-pattern FR-6: a box dragged on the trip diagram picks every trip whose
// line passes through it.
describe('tripsInBox', () => {
  // Three sloping trips, one after another, and one that stops short.
  const trips = [
    { id: 1, points: [0, 0, 100, 100] },
    { id: 2, points: [50, 0, 150, 100] },
    { id: 3, points: [200, 0, 300, 100] },
    { id: 4, points: [0, 0, 20, 20, 30, 20] },
  ];

  it('picks the trips that cross the box, though no point of theirs is inside it', () => {
    expect(tripsInBox(trips, { x0: 40, y0: 40, x1: 110, y1: 60 })).toEqual([1, 2]);
  });

  it('picks a trip that lies wholly inside', () => {
    expect(tripsInBox(trips, { x0: -5, y0: -5, x1: 35, y1: 25 })).toEqual([1, 4]);
  });

  it('takes the corners in any order', () => {
    expect(tripsInBox(trips, { x0: 110, y0: 60, x1: 40, y1: 40 })).toEqual([1, 2]);
  });

  it('picks nothing between two trips', () => {
    expect(tripsInBox(trips, { x0: 160, y0: 10, x1: 190, y1: 40 })).toEqual([]);
  });

  it('follows a flat stretch where a trip waits at a stop', () => {
    expect(tripsInBox(trips, { x0: 24, y0: 15, x1: 28, y1: 22 })).toEqual([4]);
  });

  it('a trip with one point or none is never picked', () => {
    expect(tripsInBox([{ id: 9, points: [5, 5] }], { x0: 0, y0: 0, x1: 10, y1: 10 })).toEqual([]);
  });
});

describe('togglePicked', () => {
  it('adds a trip, and takes it out again', () => {
    expect(togglePicked([1, 2], 3)).toEqual([1, 2, 3]);
    expect(togglePicked([1, 2, 3], 2)).toEqual([1, 3]);
  });
});
