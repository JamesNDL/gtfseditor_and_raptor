// Moving trips to another stop pattern of their line: what the trip panel, the trip diagram and
// the line panel share. Each of them hands over some trips; the summary (MoveTripsDialog) does the
// rest.
import { useStore } from '../app/store.ts';

/** A stop pattern some trips could move to. */
export interface MoveChoice {
  id: number;
  headsign: string | null;
  firstStop: string;
  lastStop: string;
  stopCount: number;
  tripCount: number;
  /** "Central → Hornsby (9 stops)" */
  label: string;
  /** How many of the trips already run these stops. */
  already: number;
  /** True for the stop pattern every one of the trips runs now: named, but not to be chosen. */
  current: boolean;
}

export interface MoveChoices {
  routeId: number;
  /** The trips by direction: more than one entry means no stop pattern can be offered yet. */
  directions: { direction: number | null; headsign: string | null; tripIds: number[] }[];
  patterns: MoveChoice[];
}

/** What a move would do, worked out by the server by making it and undoing it again. */
export interface MovePreview {
  summary: string;
  pattern: { id: number; label: string };
  /** Picked trips that already run these stops and so do not change. */
  already: number;
  /** For each kind of trip moved: stops gained, stops lost, and stations called at on another platform. */
  groups: { trips: number; added: string[]; removed: string[]; replatformed: string[] }[];
  next: {
    pattern: { id: number; label: string } | null;
    moved: number;
    left: { id: number; startSecs: number; reason: string }[];
  } | null;
  /** Each trip that moves, as it is and as it would be; `next` marks a trip run next. */
  trips: {
    id: number;
    next: boolean;
    startSecs: number;
    endSecs: number;
    newStartSecs: number;
    newEndSecs: number;
  }[];
  clashes: { kind: string; title: string; detail: string }[];
  clashCount: number;
  clashesCapped: boolean;
  vehiclesAdded: number;
}

/** Opens the summary for moving these trips, with a stop pattern already chosen or not. */
export function startMoveTrips(tripIds: number[], patternId: number | null = null) {
  if (tripIds.length)
    useStore.getState().set({ moveTrips: { tripIds, patternId }, editError: null });
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const { scenarioId } = useStore.getState();
  const res = await fetch(`${path}${scenarioId === null ? '' : `?s=${scenarioId}`}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const json = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok)
    throw new Error(
      (json as { message?: string }).message ?? `The editor's server answered ${res.status}`,
    );
  return json as T;
}

/** The stop patterns these trips could move to. */
export const moveChoices = (tripIds: number[], signal?: AbortSignal) =>
  post<MoveChoices>('/api/move-trips/choices', { tripIds }, signal);

/** What moving these trips to a stop pattern would do. Changes nothing. */
export const movePreview = (
  move: { patternId: number; tripIds: number[]; withNext: boolean; replan: boolean },
  signal?: AbortSignal,
) =>
  post<MovePreview>(
    '/api/move-trips/preview',
    { ...move, baselineId: useStore.getState().baselineId },
    signal,
  );
