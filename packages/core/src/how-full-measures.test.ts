import { describe, expect, it } from 'vitest';
import {
  countChange,
  crowdingShares,
  crowdingSummary,
  shareChange,
  type Crowding,
} from './how-full-measures.ts';

// BRD how-full-chart 1.1, part D: headline measures and the same in words.
const run = (over: Partial<Crowding> = {}): Crowding => ({
  leftBehind: 1240,
  peopleLeftBehind: 900,
  trips: 2339,
  tripsFull: 41,
  departures: 30000,
  departuresFull: 600,
  passengerSecs: 1000,
  crowdedSecs: 60,
  fullSecs: 20,
  feltSecs: 620,
  placeSecs: 2500,
  waiting: null,
  ...over,
});
const before = run({
  leftBehind: 3910,
  peopleLeftBehind: 2500,
  trips: 2300,
  tripsFull: 96,
  crowdedSecs: 140,
  fullSecs: 50,
  feltSecs: 710,
  placeSecs: 2222,
});

describe('crowdingShares', () => {
  it('divides the sums (AC-FR-23.1)', () => {
    expect(crowdingShares(run())).toMatchObject({
      crowded: 0.06,
      full: 0.02,
      felt: 0.62,
      used: 0.4,
    });
  });

  it('is null where nobody rode', () => {
    const none = crowdingShares(run({ passengerSecs: 0, placeSecs: 0, trips: 0, departures: 0 }));
    expect(none).toEqual({
      crowded: null,
      full: null,
      felt: null,
      used: null,
      tripsFull: null,
      departuresFull: null,
    });
  });
});

describe('changes in words', () => {
  it('counts', () => {
    expect(countChange(1240, 3910)).toBe('2,670 fewer than in the other run (3,910, down 68%)');
    expect(countChange(12, 0)).toBe('12 more than in the other run (0)');
    expect(countChange(5, 5)).toBe('the same as in the other run');
  });

  it('shares', () => {
    expect(shareChange(0.06, 0.14)).toBe(', down from 14%');
    expect(shareChange(0.2, 0.1)).toBe(', up from 10%');
    expect(shareChange(0.101, 0.099)).toBe(', as in the other run');
    expect(shareChange(null, 0.1)).toBe('');
  });
});

describe('crowdingSummary', () => {
  it('two runs across the network (AC-FR-24.1)', () => {
    expect(crowdingSummary('Across the network', '', run(), before)).toEqual([
      'Across the network, passengers were left behind by a full vehicle 1,240 times, 2,670 fewer than in the other run (3,910, down 68%). It happened to 900 people at least once (2,500 in the other run).',
      'Of the time passengers spent aboard, 6% was in vehicles over 85% full, down from 14%, and 2% in vehicles that were full or over, down from 5%.',
      '41 of 2,339 trips with anyone aboard were full or over at some stop; in the other run it was 96 of 2,300.',
      'The average passenger rode in a vehicle 62% full, down from 71%, and 40% of the places offered were used, down from 45%.',
    ]);
  });

  it('one station in part of the day counts departures and gives the most waiting (AC-FR-27.1)', () => {
    const here = run({
      leftBehind: 1,
      peopleLeftBehind: null,
      departures: 40,
      departuresFull: 3,
      waiting: 85,
    });
    const was = run({
      leftBehind: 0,
      peopleLeftBehind: null,
      departures: 20,
      departuresFull: 9,
      waiting: 240,
    });
    const lines = crowdingSummary(
      'Leaving Wynyard Station',
      'between 15:00 and 19:00',
      here,
      was,
      true,
    );
    expect(lines[0]).toBe(
      'Leaving Wynyard Station between 15:00 and 19:00, passengers were left behind by a full vehicle 1 time, 1 more than in the other run (0).',
    );
    expect(lines[1]).toBe(
      'At its busiest, up to 85 passengers were waiting there at once (240 in the other run).',
    );
    expect(lines[2]).toMatch(/^Of the time passengers spent on the ride away from it, 6% was/);
    expect(lines[3]).toBe(
      '3 of 40 departures with anyone aboard left full or over; in the other run it was 9 of 20.',
    );
  });

  it('a run on its own, and nobody left behind', () => {
    const alone = crowdingSummary('On the B1', '', run({ leftBehind: 0 }), null);
    expect(alone[0]).toBe('On the B1, nobody was left behind.');
    expect(alone[1]).toBe(
      'Of the time passengers spent aboard, 6% was in vehicles over 85% full, and 2% in vehicles that were full or over.',
    );
    expect(
      crowdingSummary('On the B1', '', run({ leftBehind: 0 }), run({ leftBehind: 0 }))[0],
    ).toBe('On the B1, nobody was left behind in either run.');
  });

  it('says only what it can when nobody rode', () => {
    const empty = run({
      leftBehind: 0,
      trips: 0,
      departures: 0,
      passengerSecs: 0,
      placeSecs: 0,
    });
    expect(crowdingSummary('On the 99', '', empty, null)).toEqual([
      'On the 99, nobody was left behind.',
    ]);
  });
});
