import { describe, expect, it } from 'vitest';
import { retime, type OldCall } from './reshape.ts';

// BRD duplicate-line FR-17 (AC-FR-17.2): when the first stop of a stop pattern changes, trips keep
// either their times at the stops that did not change, or the time they leave the first stop.
const call = (arr: number, dep = arr): OldCall => ({ arr, dep, pickup: 0, dropOff: 0 });

describe('retime: which times a trip keeps', () => {
  // Three stops: leaves at 1000, calls 1100 to 1110, arrives 1200.
  const old = [call(1000), call(1100, 1110), call(1200)];
  const options = { dwellSecs: 20, skipPenaltySecs: 20 };
  // The first stop is replaced by one 150 s from the second stop (it was 100 s).
  const replaced = [-1, 1, 2];
  const sections = [{ kind: 'new' as const, secs: 150 }, { kind: 'same' as const }];

  it('keeps the times at the unchanged stops unless told otherwise', () => {
    const out = retime(old, replaced, sections, options);
    expect(out[1]).toMatchObject({ arr: 1100, dep: 1110 });
    expect(out[2].arr).toBe(1200);
    expect(out[0].dep).toBe(950);
    expect(retime(old, replaced, sections, { ...options, anchor: 'kept' })).toEqual(out);
  });

  it('keeps the time the trip leaves the first stop when asked to', () => {
    const out = retime(old, replaced, sections, { ...options, anchor: 'start' });
    expect(out[0]).toMatchObject({ arr: 1000, dep: 1000 });
    // 150 s to the second stop, its own 10 s there, its own 90 s on.
    expect(out[1]).toMatchObject({ arr: 1150, dep: 1160 });
    expect(out[2].arr).toBe(1250);
  });

  it('a stop added before the first: the new first stop leaves when the old one did', () => {
    const out = retime(
      old,
      [-1, 0, 1, 2],
      [{ kind: 'new', secs: 100 }, { kind: 'same' }, { kind: 'same' }],
      { ...options, anchor: 'start' },
    );
    expect(out[0].dep).toBe(1000);
    // The old first stop is now a middle stop with the usual stop time.
    expect(out[1]).toMatchObject({ arr: 1100, dep: 1120 });
    expect(out[3].arr).toBe(1320);
  });

  it('makes no difference when the first stop has not changed', () => {
    const kept = [0, 1, -1];
    const tail = [{ kind: 'same' as const }, { kind: 'new' as const, secs: 60 }];
    expect(retime(old, kept, tail, { ...options, anchor: 'start' })).toEqual(
      retime(old, kept, tail, { ...options, anchor: 'kept' }),
    );
  });
});
