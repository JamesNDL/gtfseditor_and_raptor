// The geometry of a path: cutting a piece out of it and finding where stops fall along it.
import { describe, expect, it } from 'vitest';
import { locateStops, pathDistances, slicePath, type Coord } from './path-geometry.ts';

describe('slicePath', () => {
  const path: Coord[] = [
    [151, -33.8],
    [151.01, -33.8],
    [151.02, -33.8],
  ];
  const dists = pathDistances(path);
  it('cuts between two distances, interpolating the ends', () => {
    const piece = slicePath(path, dists, dists[1] / 2, dists[1] + (dists[2] - dists[1]) / 2);
    expect(piece.length).toBe(3);
    expect(piece[0][0]).toBeCloseTo(151.005, 6);
    expect(piece[1]).toEqual(path[1]);
    expect(piece[2][0]).toBeCloseTo(151.015, 6);
  });
  it('returns both ends even for an empty stretch', () => {
    expect(slicePath(path, dists, dists[1], dists[1]).length).toBe(2);
  });
});

describe('locateStops', () => {
  it('keeps stops in order along the path', () => {
    const path: Coord[] = [
      [151, -33.8],
      [151.01, -33.8],
      [151.02, -33.8],
      [151.03, -33.8],
    ];
    expect(
      locateStops(path, [
        [151, -33.8],
        [151.021, -33.8001],
        [151.03, -33.8],
      ]),
    ).toEqual([0, 2, 3]);
  });
});

describe('stops on a path that doubles back', () => {
  it('puts each stop on the first pass, not the nearest point of the whole path', () => {
    // Out along a road and back along the same road: the second stop is 400 m out, the third at the far end.
    const out: Coord[] = [];
    for (let k = 0; k <= 10; k++) out.push([151 + k * 0.001, -33.8]);
    const path: Coord[] = [
      ...out,
      ...[...out]
        .reverse()
        .slice(1)
        .map((p) => [p[0], p[1] - 0.00002] as Coord),
    ];
    // The stop sits a few metres to the side that the way back runs along, so the way back is nearer.
    const at = locateStops(path, [
      [151, -33.8],
      [151.004, -33.80003],
      [151.01, -33.8],
      [151.005, -33.80002],
      [151, -33.80002],
    ]);
    expect(at[1]).toBe(4);
    expect(at[2]).toBe(10);
    expect(at[3]).toBe(15);
    expect(at[4]).toBe(path.length - 1);
  });
});
