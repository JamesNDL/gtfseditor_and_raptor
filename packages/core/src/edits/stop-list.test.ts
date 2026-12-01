import { describe, expect, it } from 'vitest';
import { moveItem, replaceItem } from './stop-list.ts';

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
