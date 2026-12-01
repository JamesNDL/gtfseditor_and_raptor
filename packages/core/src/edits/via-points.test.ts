import { describe, expect, it } from 'vitest';
import { addVia, moveVia, stretchAt, viaByStretch, type ViaPoint } from './via-points.ts';

// Dragging the path of a route change onto another road (asked for by the owner, 2 Dec 2026): each
// drag leaves a point the path must pass through, between two of the line's stops.
type Coord = [number, number];
const at = (east: number, north = 0): Coord => [151.2 + east * 0.001, -33.86 + north * 0.001];
// A path east along a road, with stops at 0, 10, 20 and 30.
const path: Coord[] = [at(0), at(5), at(10), at(15), at(20), at(25), at(30)];
const stops: Coord[] = [at(0), at(10), at(20), at(30)];

describe('stretchAt', () => {
  it('names the stop a point on the path comes after', () => {
    expect(stretchAt(path, stops, at(3))).toBe(0);
    expect(stretchAt(path, stops, at(12))).toBe(1);
    expect(stretchAt(path, stops, at(29))).toBe(2);
  });

  it('goes by where the path passes nearest, for a point pulled off to one side', () => {
    expect(stretchAt(path, stops, at(14, 4))).toBe(1);
  });

  it('keeps to the first or the last stretch for a point beyond either end', () => {
    expect(stretchAt(path, stops, at(-5))).toBe(0);
    expect(stretchAt(path, stops, at(40))).toBe(2);
  });

  it('gives the first stretch when there is no path to go by', () => {
    expect(stretchAt([], stops, at(12))).toBe(0);
  });
});

describe('addVia', () => {
  it('adds a point to the stretch it was dragged from', () => {
    const [lon, lat] = at(14, 4);
    expect(addVia([], path, stops, at(14, 0), at(14, 4))).toEqual([{ after: 1, lon, lat }]);
  });

  it('keeps points in the order the path meets them, whatever order they were dragged in', () => {
    // A path already pulled through a point north of 16; then grabbed at 12 and at 26.
    const bent: Coord[] = [at(0), at(10), at(12), at(16, 4), at(18), at(20), at(30)];
    const one: ViaPoint[] = [{ after: 1, lon: at(16, 4)[0], lat: at(16, 4)[1] }];
    const two = addVia(one, bent, stops, at(12), at(12, -3));
    expect(two.map((v) => [v.after, v.lat])).toEqual([
      [1, at(12, -3)[1]],
      [1, at(16, 4)[1]],
    ]);
    const three = addVia(two, bent, stops, at(26), at(26, 2));
    expect(three.map((v) => v.after)).toEqual([1, 1, 2]);
  });

  it('does not change the list it was given', () => {
    const before: ViaPoint[] = [];
    addVia(before, path, stops, at(14), at(14, 4));
    expect(before).toEqual([]);
  });
});

describe('moveVia', () => {
  it('moves one point and leaves its stretch and the others as they were', () => {
    const vias: ViaPoint[] = [
      { after: 0, lon: 151.203, lat: -33.861 },
      { after: 1, lon: 151.214, lat: -33.856 },
    ];
    const moved = moveVia(vias, 1, at(15, 6));
    expect(moved[0]).toBe(vias[0]);
    expect(moved[1]).toEqual({ after: 1, lon: at(15, 6)[0], lat: at(15, 6)[1] });
  });
});

describe('viaByStretch', () => {
  it('groups points by the stop they follow, in order, leaving out any that fit no stretch', () => {
    const vias = [
      { after: 2, lon: 3, lat: 3 },
      { after: 0, lon: 1, lat: 1 },
      { after: 2, lon: 4, lat: 4 },
      { after: 9, lon: 0, lat: 0 },
      { after: -1, lon: 0, lat: 0 },
      { after: 1.5, lon: 0, lat: 0 },
    ];
    const by = viaByStretch(vias, 4);
    expect([...by.keys()].sort()).toEqual([0, 2]);
    expect(by.get(2)).toEqual([
      [3, 3],
      [4, 4],
    ]);
  });
});
