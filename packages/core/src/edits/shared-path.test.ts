import { describe, expect, it } from 'vitest';
import { restDriveSecs, sharedLengthM } from './shared-path.ts';

// A stop replaced by another (the owner's case: B1 from Central, not Wynyard). The new stretch
// leaves the old road for a while and then runs along it again; the part along it keeps the
// published speed, and only the rest is estimated.
type Coord = [number, number];
// About 92.5 m for each 0.001 of longitude at this latitude; 110.5 m for each 0.001 of latitude.
const at = (east: number, north = 0): Coord => [151.2 + east * 0.001, -33.86 + north * 0.001];
const road: Coord[] = [at(0), at(10), at(20), at(30)];
const near = (value: number, want: number, slack = 15) =>
  expect(Math.abs(value - want)).toBeLessThan(slack);

describe('sharedLengthM', () => {
  it('counts the whole of a path that runs along the other', () => {
    const got = sharedLengthM([at(5), at(25)], road, 40);
    near(got.lengthM, 20 * 92.5);
    near(got.sharedM, 20 * 92.5);
  });

  it('counts only the part that runs along it when a path joins part way', () => {
    // From three streets over, across to the road at 10, then along it to 30.
    const joining: Coord[] = [at(0, 3), at(10, 3), at(10, 0), at(30, 0)];
    const got = sharedLengthM(joining, road, 40);
    near(got.lengthM, 10 * 92.5 + 3 * 110.5 + 20 * 92.5);
    // The last 40 m of the cross street is within reach of the road as well.
    near(got.sharedM, 20 * 92.5 + 40, 45);
  });

  it('does not count the next street over', () => {
    const parallel: Coord[] = [at(0, 2), at(30, 2)];
    expect(sharedLengthM(parallel, road, 40).sharedM).toBe(0);
  });

  it('counts a few metres only where a path crosses the other', () => {
    const crossing: Coord[] = [at(15, -5), at(15, 5)];
    const got = sharedLengthM(crossing, road, 40);
    expect(got.sharedM).toBeGreaterThan(40);
    expect(got.sharedM).toBeLessThan(130);
  });

  it('judges a long straight piece along its length, not by its ends', () => {
    // One piece of path, 2.8 km long, that starts and ends on the road but bows nowhere: all shared.
    near(sharedLengthM([at(0), at(30)], road, 40).sharedM, 30 * 92.5);
    // One long piece that only touches the road at its start.
    const away = sharedLengthM([at(0), at(30, 20)], road, 40);
    expect(away.sharedM).toBeLessThan(200);
  });

  it('gives nothing for an empty path either side', () => {
    expect(sharedLengthM([], road, 40)).toEqual({ sharedM: 0, lengthM: 0 });
    expect(sharedLengthM([at(0), at(10)], [], 40).sharedM).toBe(0);
  });
});

// The owner's case again (2 Dec): B1 ended at Railway Square in place of Wynyard came out about
// 15 minutes longer, though the drive on from Wynyard is 4 minutes. The road beyond the shared
// part is timed by the drive the road router gives, not by the speed of stopping buses nearby.
describe('restDriveSecs', () => {
  // Neutral Bay to Wynyard, and to Railway Square, as the road router answers.
  const old = { metres: 4700, secs: 286 };
  const fresh = { metres: 7154, secs: 468 };

  it('times the road beyond the shared part at the speed of the drive over it', () => {
    // 2,454 m more in 182 s more: the path as drawn has 2,855 m off the old road.
    const secs = restDriveSecs({ fresh, old }, 4700, 2855)!;
    near(secs, 212, 5);
  });

  it('takes only the shared part of the old drive away', () => {
    // Half the old road is shared: the rest of the new drive is 7154 - 2350 m in 468 - 143 s.
    const secs = restDriveSecs({ fresh, old }, 2350, 1000)!;
    near(secs, 1000 / (4804 / 325), 2);
  });

  it('uses the speed of the whole new drive when the old drive is not known or leaves too little', () => {
    near(restDriveSecs({ fresh, old: null }, 4700, 1530)!, 100, 2);
    near(restDriveSecs({ fresh, old: { metres: 7100, secs: 460 } }, 7100, 1530)!, 100, 2);
  });

  it('gives nothing when there is no rest, or the drive makes no sense', () => {
    expect(restDriveSecs({ fresh, old }, 4700, 0)).toBe(0);
    expect(restDriveSecs({ fresh: { metres: 7154, secs: 0 }, old: null }, 0, 500)).toBeNull();
    expect(restDriveSecs({ fresh: { metres: 90000, secs: 600 }, old: null }, 0, 500)).toBeNull();
  });
});
