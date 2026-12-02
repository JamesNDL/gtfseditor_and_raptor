import { describe, expect, it } from 'vitest';
import { elapsedLabel, importStatus } from './import-progress.ts';

// Asked for by the owner (2 Dec 2026): an import that had been lost looked as if it had finished.
// The screen says what state an import is in, and for how long it has been running.
describe('elapsedLabel', () => {
  it('counts seconds, then minutes and seconds', () => {
    const start = '2026-12-01T22:54:47.000Z';
    const at = (secs: number) => Date.parse(start) + secs * 1000;
    expect(elapsedLabel(start, at(0))).toBe('0 s');
    expect(elapsedLabel(start, at(42))).toBe('42 s');
    expect(elapsedLabel(start, at(60))).toBe('1 min 00 s');
    expect(elapsedLabel(start, at(205))).toBe('3 min 25 s');
  });

  it('does not go below nought when the clocks disagree', () => {
    expect(elapsedLabel('2026-12-01T22:54:47.000Z', Date.parse('2026-12-01T22:54:40.000Z'))).toBe(
      '0 s',
    );
  });
});

describe('importStatus', () => {
  const job = (state: 'running' | 'done' | 'failed') => ({ state });

  it('names the state of the import the server knows of', () => {
    expect(importStatus(job('running'), false)).toBe('running');
    expect(importStatus(job('done'), false)).toBe('done');
    expect(importStatus(job('failed'), false)).toBe('failed');
  });

  it('says an import was lost when it was running and the server no longer knows of it', () => {
    expect(importStatus(null, true)).toBe('lost');
    expect(importStatus(null, false)).toBe('none');
  });

  it('believes the server once it knows of an import again', () => {
    expect(importStatus(job('running'), true)).toBe('running');
  });
});
