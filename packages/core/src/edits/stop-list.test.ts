import { describe, expect, it } from 'vitest';
import { moveItem, replaceItem, replaceStop } from './stop-list.ts';

// BRD duplicate-line FR-13, FR-14 (moving a stop) and FR-15, FR-16 (replacing one).
describe('moveItem', () => {
  it('moves an item down the list', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
  });
  it('moves an item up the list', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });
  it('moves an item one place, as the up and down buttons do', () => {
    expect(moveItem(['a', 'b', 'c'], 1, 0)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 2)).toEqual(['a', 'c', 'b']);
  });
  it('gives back the same list when nothing moves', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 1, 1)).toBe(list);
  });
  it('gives back the same list when a place is off either end', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 3)).toBe(list);
    expect(moveItem(list, 5, 0)).toBe(list);
  });
  it('does not change the list it was given', () => {
    const list = ['a', 'b', 'c'];
    moveItem(list, 0, 2);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});

describe('replaceItem', () => {
  it('puts the new item at the same place and keeps the length', () => {
    expect(replaceItem(['a', 'b', 'c'], 0, 'x')).toEqual(['x', 'b', 'c']);
    expect(replaceItem(['a', 'b', 'c'], 2, 'x')).toEqual(['a', 'b', 'x']);
  });
  it('gives back the same list when the item is already there', () => {
    const list = ['a', 'b', 'c'];
    expect(replaceItem(list, 1, 'b')).toBe(list);
  });
  it('gives back the same list when the place is not in it', () => {
    const list = ['a', 'b', 'c'];
    expect(replaceItem(list, 3, 'x')).toBe(list);
    expect(replaceItem(list, -1, 'x')).toBe(list);
  });
  it('does not change the list it was given', () => {
    const list = ['a', 'b', 'c'];
    replaceItem(list, 1, 'x');
    expect(list).toEqual(['a', 'b', 'c']);
  });
});

// Review of 1 Dec 2026, finding F1: which row a picked stop replaces, and what goes in.
describe('replaceStop', () => {
  const stop = (id: number, parentId: number | null = null) => ({ id, parentId, name: `s${id}` });
  const wynyard = stop(1);
  const townHall = stop(2);
  const platform5 = stop(50, 5);
  const line = [wynyard, townHall, platform5];

  it('puts the picked stop in the marked row and leaves the others', () => {
    const central = stop(9);
    const out = replaceStop(line, 0, { id: 9, isStation: false }, [], central);
    expect(out).toEqual([central, townHall, platform5]);
    expect(out[1]).toBe(townHall);
  });

  it('replaces the row that is marked, not the first or the last', () => {
    const central = stop(9);
    expect(replaceStop(line, 1, { id: 9, isStation: false }, [], central)).toEqual([
      wynyard,
      central,
      platform5,
    ]);
  });

  it('changes nothing when the picked stop is the one in the row', () => {
    expect(replaceStop(line, 0, { id: 1, isStation: false }, [], stop(1))).toBe(line);
  });

  it('changes nothing when the station of the platform in the row is picked', () => {
    expect(replaceStop(line, 2, { id: 5, isStation: true }, [], stop(5))).toBe(line);
  });

  it('puts back a stop the pattern had before as itself', () => {
    const cut = [townHall, platform5];
    const out = replaceStop(cut, 0, { id: 1, isStation: false }, line, stop(1));
    expect(out[0]).toBe(wynyard);
  });

  it('puts back the platform the pattern used when its station is picked', () => {
    const cut = [wynyard, townHall];
    const out = replaceStop(cut, 1, { id: 5, isStation: true }, line, stop(5));
    expect(out).toEqual([wynyard, platform5]);
  });

  it('changes nothing when no row is marked or the row is not there', () => {
    const central = stop(9);
    expect(replaceStop(line, 7, { id: 9, isStation: false }, [], central)).toBe(line);
    expect(replaceStop(line, -1, { id: 9, isStation: false }, [], central)).toBe(line);
  });
});
