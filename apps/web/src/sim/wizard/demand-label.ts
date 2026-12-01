// How a set of journeys is named in lists, so that sets with the same name can be told apart.
import type { DemandSet } from '../sim-api.ts';

const count = (n: number) => n.toLocaleString('en-AU');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * When a set was added, by the clock here: "18 Nov 2026, 14:05". The time is there because several
 * sets are often made on one day, under one name.
 */
export function addedOn(createdAt: string): string {
  const at = new Date(createdAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${at.getDate()} ${MONTHS[at.getMonth()]} ${at.getFullYear()}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** One line for a set: its name, its journeys (or its state), when it was added and by whom. */
export function demandLabel(
  d: Pick<DemandSet, 'name' | 'state' | 'rows' | 'madeBy' | 'createdAt'>,
): string {
  const size =
    d.state === 'ready'
      ? `${count(d.rows)} journeys`
      : d.state === 'failed'
        ? 'failed'
        : 'being made ...';
  return [d.name, size, addedOn(d.createdAt), d.madeBy].filter(Boolean).join(' · ');
}

/**
 * Where a delete is sent. The server refuses to delete a set that runs were made from unless told
 * to go ahead; it is told so only when the question asked (`deleteWarning`) has already said there
 * are runs. If runs were made since the list was read, the server refuses and the list is read again.
 */
export const deletePath = (d: Pick<DemandSet, 'id' | 'runs'>) =>
  `/api/demand/${d.id}${d.runs > 0 ? '?force=true' : ''}`;

/** What is asked before a set is deleted, given how many runs were made from it. */
export function deleteWarning(runs: number): string {
  if (runs === 0) return 'Delete these journeys for good?';
  const made =
    runs === 1
      ? '1 run was made from these journeys. It keeps its results'
      : `${count(runs)} runs were made from these journeys. They keep their results`;
  return `${made}, but no new run can be made from them. Delete for good?`;
}
