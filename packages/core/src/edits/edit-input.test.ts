import { describe, expect, it } from 'vitest';
import { nameOf, offsetMinsOf } from './edit-input.ts';
import { LINE_NAME_LENGTH, MOST_OFFSET_MINS } from '../limits.ts';

// Review of 1 Dec 2026, finding F9: a name must be text and an offset a whole number.
describe('nameOf', () => {
  it('trims a name and cuts it to the most letters allowed', () => {
    expect(nameOf('  B1 copy  ', LINE_NAME_LENGTH)).toBe('B1 copy');
    expect(nameOf('N'.repeat(50), LINE_NAME_LENGTH)).toHaveLength(40);
  });

  it('gives null for an empty name and for anything that is not text', () => {
    for (const bad of ['', '   ', 12345, { a: 1 }, ['x'], null, undefined, true]) {
      expect(nameOf(bad, LINE_NAME_LENGTH)).toBeNull();
    }
  });
});

describe('offsetMinsOf', () => {
  it('takes whole minutes up to the most allowed, either way', () => {
    expect(offsetMinsOf(0)).toBe(0);
    expect(offsetMinsOf(5)).toBe(5);
    expect(offsetMinsOf(-MOST_OFFSET_MINS)).toBe(-120);
    expect(offsetMinsOf(MOST_OFFSET_MINS)).toBe(120);
  });

  it('takes no offset given as none', () => {
    expect(offsetMinsOf(undefined)).toBe(0);
  });

  it('gives null for anything else', () => {
    for (const bad of [1.5, 121, -121, '5', 'abc', null, NaN, Infinity, {}, true]) {
      expect(offsetMinsOf(bad)).toBeNull();
    }
  });
});
