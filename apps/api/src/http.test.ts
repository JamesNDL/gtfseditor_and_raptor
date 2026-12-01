import { describe, expect, it } from 'vitest';
import { asBadRequest } from './http.ts';

// Peer review of 1 Dec 2026, note N1: an id that is not a number reached the database, and its
// own words came back with a 500.
describe('asBadRequest', () => {
  it('turns the database refusing a value as a number into a 400 in plain words', () => {
    const fromDb = Object.assign(new Error('invalid input syntax for type bigint: "NaN"'), {
      code: '22P02',
    });
    const out = asBadRequest(fromDb) as Error & { statusCode?: number };
    expect(out.statusCode).toBe(400);
    expect(out.message).toBe('That change names something by an id that is not a whole number');
    expect(out.message).not.toMatch(/bigint|syntax/);
  });

  it('leaves every other error as it is', () => {
    const refused = Object.assign(new Error('Line not found'), { statusCode: 404 });
    expect(asBadRequest(refused)).toBe(refused);
    const other = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    expect(asBadRequest(other)).toBe(other);
    expect(asBadRequest('odd')).toBe('odd');
  });
});
