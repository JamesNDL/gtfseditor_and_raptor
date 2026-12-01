// Changing the order of a stop pattern's stops in Change route: moving one to another place, and
// putting another in its place. Both give back a new list, or the list they were given when there
// is nothing to change, so a caller can tell the two apart.

/** Moves the item at `from` so that it ends up at `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const inList = (i: number) => Number.isInteger(i) && i >= 0 && i < list.length;
  if (!inList(from) || !inList(to) || from === to) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Puts `item` in place of the one at `at`. */
export function replaceItem<T>(list: T[], at: number, item: T): T[] {
  if (!Number.isInteger(at) || at < 0 || at >= list.length || list[at] === item) return list;
  const out = [...list];
  out[at] = item;
  return out;
}
