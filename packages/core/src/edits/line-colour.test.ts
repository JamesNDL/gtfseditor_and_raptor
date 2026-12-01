import { describe, expect, it } from 'vitest';
import { lineColour, textColourOn } from './line-colour.ts';

describe('lineColour', () => {
  it('takes six hex digits, with or without a #, and writes them in capitals', () => {
    expect(lineColour('#1f9bd7')).toBe('1F9BD7');
    expect(lineColour('00AA5B')).toBe('00AA5B');
    expect(lineColour('  #ffffff ')).toBe('FFFFFF');
  });

  it('refuses anything else', () => {
    for (const bad of ['', 'red', '#fff', '12345', '1234567', 'GGGGGG', 7, null, undefined]) {
      expect(lineColour(bad)).toBeNull();
    }
  });
});

describe('textColourOn', () => {
  it('puts black on a light colour and white on a dark one', () => {
    expect(textColourOn('FFFFFF')).toBe('000000');
    expect(textColourOn('FFD400')).toBe('000000');
    expect(textColourOn('000000')).toBe('FFFFFF');
    expect(textColourOn('1F3A93')).toBe('FFFFFF');
    expect(textColourOn('D11F2F')).toBe('FFFFFF');
  });
});
