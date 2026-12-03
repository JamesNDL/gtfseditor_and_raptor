import { describe, expect, it } from 'vitest';
import { linkStillFits, tripsToMove, type FitTrip } from './vehicle-fit.ts';

const rules = { minLayoverSecs: 60, radiusM: 500 };
// About 1.1 km apart on the same street.
const A = { lon: 151.2, lat: -33.87 };
const B = { lon: 151.2, lat: -33.86 };
const trip = (
  id: number,
  s: number,
  e: number,
  from = A,
  to = A,
  was: FitTrip['was'] = null,
): FitTrip => ({ id, s, e, fx: from.lon, fy: from.lat, lx: to.lon, ly: to.lat, was });
/** A trip changed by the edit: as it is now, and as it was. */
const changed = (now: FitTrip, before: FitTrip): FitTrip => ({ ...now, was: before });

describe('linkStillFits', () => {
  it('says a link nothing changed on still fits, however tight it was published', () => {
    // 20 seconds to turn round is under the rule's minute, but that is how it was published.
    expect(linkStillFits(trip(1, 0, 980), trip(2, 1000, 2000), rules)).toBe(true);
  });
  it('says a trip made longer no longer fits when it arrives after the next trip leaves', () => {
    const longer = changed(trip(1, 0, 1500), trip(1, 0, 900));
    expect(linkStillFits(longer, trip(2, 1000, 2000), rules)).toBe(false);
  });
  it('wants the minute to turn round where the published gap had it', () => {
    const longer = changed(trip(1, 0, 970), trip(1, 0, 900));
    expect(linkStillFits(longer, trip(2, 1000, 2000), rules)).toBe(false);
    const alittle = changed(trip(1, 0, 930), trip(1, 0, 900));
    expect(linkStillFits(alittle, trip(2, 1000, 2000), rules)).toBe(true);
  });
  it('keeps a link that was published tight when it gets no tighter', () => {
    const same = changed(trip(1, 0, 980), trip(1, 0, 980));
    expect(linkStillFits(same, trip(2, 1000, 2000), rules)).toBe(true);
  });
  it('says a trip that now ends somewhere else no longer fits the next trip', () => {
    const elsewhere = changed(trip(1, 0, 900, A, B), trip(1, 0, 900, A, A));
    expect(linkStillFits(elsewhere, trip(2, 1000, 2000), rules)).toBe(false);
  });
  it('says a trip that now starts somewhere else no longer fits the trip before', () => {
    const elsewhere = changed(trip(2, 1000, 2000, B, A), trip(2, 1000, 2000, A, A));
    expect(linkStillFits(trip(1, 0, 900), elsewhere, rules)).toBe(false);
  });
  it('keeps a link that was published far apart when it gets no further', () => {
    const same = changed(trip(1, 0, 900, A, B), trip(1, 0, 900, A, B));
    expect(linkStillFits(same, trip(2, 1000, 2000), rules)).toBe(true);
  });
  it('fits when both trips moved to the same new place', () => {
    const out = changed(trip(1, 0, 900, A, B), trip(1, 0, 900, A, A));
    const back = changed(trip(2, 1000, 2000, B, A), trip(2, 1000, 2000, A, A));
    expect(linkStillFits(out, back, rules)).toBe(true);
  });
});

describe('tripsToMove', () => {
  it('moves nothing when every changed trip still fits', () => {
    const day = [changed(trip(1, 0, 920), trip(1, 0, 900)), trip(2, 1000, 2000)];
    expect(tripsToMove(day, rules)).toEqual([]);
  });
  it('moves the changed trip, not the one left alone', () => {
    const late = changed(trip(1, 0, 1500), trip(1, 0, 900));
    expect(tripsToMove([late, trip(2, 1000, 2000)], rules)).toEqual([1]);
    const early = changed(trip(2, 800, 2000), trip(2, 1000, 2000));
    expect(tripsToMove([trip(1, 0, 900), early], rules)).toEqual([2]);
  });
  it('moves the later of two changed trips that no longer fit each other', () => {
    const one = changed(trip(1, 0, 1500), trip(1, 0, 900));
    const two = changed(trip(2, 1000, 2600), trip(2, 1000, 2000));
    expect(tripsToMove([one, two, trip(3, 3000, 4000)], rules)).toEqual([2]);
  });
  it('checks the trips left on the vehicle against each other once one is taken off', () => {
    // Trip 1 now ends at B. Trip 2 (from A) is moved; trip 3 starts at B, so the vehicle can run it.
    const one = changed(trip(1, 0, 900, A, B), trip(1, 0, 900, A, A));
    const two = changed(trip(2, 1000, 2000, A, B), trip(2, 1000, 2000, A, A));
    const three = changed(trip(3, 3000, 4000, B, A), trip(3, 3000, 4000, A, A));
    expect(tripsToMove([one, two, three], rules)).toEqual([2]);
  });
  it('leaves links between trips the edit did not change alone', () => {
    // Trips 1 and 2 overlap as published: not this edit's business.
    expect(tripsToMove([trip(1, 0, 1200), trip(2, 1000, 2000)], rules)).toEqual([]);
  });
  it('takes the trips in the order they leave, whatever order they are given in', () => {
    const late = changed(trip(1, 0, 1500), trip(1, 0, 900));
    expect(tripsToMove([trip(2, 1000, 2000), late], rules)).toEqual([1]);
  });
});
