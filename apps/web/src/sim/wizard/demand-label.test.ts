import { describe, expect, it } from 'vitest';
import { addedOn, deletePath, deleteWarning, demandLabel } from './demand-label.ts';

const set = {
  name: 'Made up, 20,000 journeys, Sydney',
  state: 'ready' as const,
  rows: 20000,
  madeBy: 'James' as string | null,
  // Local time, so the test reads the same whatever clock it runs by.
  createdAt: new Date(2026, 10, 18, 14, 5).toISOString(),
};

describe('addedOn', () => {
  it('gives the day and the time a set was added', () => {
    expect(addedOn(set.createdAt)).toBe('18 Nov 2026, 14:05');
    expect(addedOn(new Date(2026, 0, 3, 9, 7).toISOString())).toBe('3 Jan 2026, 09:07');
  });
});

describe('demandLabel', () => {
  it('tells two sets of the same name apart by when they were added and by whom', () => {
    expect(demandLabel(set)).toBe(
      'Made up, 20,000 journeys, Sydney · 20,000 journeys · 18 Nov 2026, 14:05 · James',
    );
    expect(
      demandLabel({
        ...set,
        madeBy: 'Priya',
        createdAt: new Date(2026, 10, 18, 16, 40).toISOString(),
      }),
    ).toBe('Made up, 20,000 journeys, Sydney · 20,000 journeys · 18 Nov 2026, 16:40 · Priya');
  });

  it('leaves the maker out when nobody is named', () => {
    expect(demandLabel({ ...set, madeBy: null })).toBe(
      'Made up, 20,000 journeys, Sydney · 20,000 journeys · 18 Nov 2026, 14:05',
    );
  });

  it('says so when a set failed or is still being made', () => {
    expect(demandLabel({ ...set, state: 'failed' })).toBe(
      'Made up, 20,000 journeys, Sydney · failed · 18 Nov 2026, 14:05 · James',
    );
    expect(demandLabel({ ...set, state: 'generating' })).toBe(
      'Made up, 20,000 journeys, Sydney · being made ... · 18 Nov 2026, 14:05 · James',
    );
  });
});

describe('deleteWarning', () => {
  it('asks plainly when no run uses the set', () => {
    expect(deleteWarning(0)).toBe('Delete these journeys for good?');
  });

  it('says what happens to the runs made from the set', () => {
    expect(deleteWarning(1)).toBe(
      '1 run was made from these journeys. It keeps its results, but no new run can be made from them. Delete for good?',
    );
    expect(deleteWarning(4)).toBe(
      '4 runs were made from these journeys. They keep their results, but no new run can be made from them. Delete for good?',
    );
  });
});

// Review of 1 Dec 2026, finding F5: the server's own check is only set aside when the question
// asked has already said that runs were made from the set.
describe('deletePath', () => {
  it('lets the server refuse when the list knew of no runs', () => {
    expect(deletePath({ id: 7, runs: 0 })).toBe('/api/demand/7');
  });

  it('goes ahead when the list has said how many runs there are', () => {
    expect(deletePath({ id: 7, runs: 2 })).toBe('/api/demand/7?force=true');
  });
});
