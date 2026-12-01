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

/** A stop in a stop list: a platform names its station in `parentId`, where that is known. */
export interface ListedStop {
  id: number;
  parentId?: number | null;
}

/** Whether a stop in the list is the one picked: the stop itself, or a platform of a picked station. */
export const isPicked = (listed: ListedStop, pick: { id: number; isStation: boolean }) =>
  listed.id === pick.id || (pick.isStation && listed.parentId === pick.id);

/**
 * Puts a picked stop in the row at `at` (the row marked "Replace"). A stop the stop pattern had
 * before goes back as itself, on the platform it used (`original`), not as a new stop (`fresh`).
 * Gives back the list it was given when the row already holds the picked stop, or is not there.
 */
export function replaceStop<T extends ListedStop>(
  stops: T[],
  at: number,
  pick: { id: number; isStation: boolean },
  original: T[],
  fresh: T,
): T[] {
  const row = stops[at];
  if (!Number.isInteger(at) || row === undefined || isPicked(row, pick)) return stops;
  return replaceItem(stops, at, original.find((s) => isPicked(s, pick)) ?? fresh);
}
