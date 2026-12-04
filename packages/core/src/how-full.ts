// How full vehicles are in a simulation run, for the results window's "How full" tab (BRD
// how-full-chart): the steps of the scale, a line's departures gathered into the squares of a
// grid, the change between two runs, and the order of a line's stations.

/** Where the steps below "full" end, as shares of the places taken. */
const EDGES = [0.25, 0.5, 0.7, 0.85];

/** The steps of the scale, from empty to over full. A step is an index into this. */
export const FULL_SCALE = [
  'empty',
  'under 25%',
  '25 to 50%',
  '50 to 70%',
  '70 to 85%',
  '85% to full',
  'full',
  'over 100%',
] as const;
export const STEP_EMPTY = 0;
export const STEP_FULL = 6;
export const STEP_OVER = 7;
/** Passengers aboard a vehicle whose places are not known. */
export const STEP_UNKNOWN = -1;

/** The step of a vehicle with this many aboard and this many places (FR-10). */
export function fullStep(load: number, places: number): number {
  if (load <= 0) return STEP_EMPTY;
  if (places <= 0) return STEP_UNKNOWN;
  if (load > places) return STEP_OVER;
  if (load === places) return STEP_FULL;
  const share = load / places;
  const at = EDGES.findIndex((edge) => share < edge);
  return at < 0 ? EDGES.length + 1 : at + 1;
}

/** One vehicle leaving one station. */
export interface Departure {
  /** Which of the run's trips, counted from 0 in the order they set out. */
  trip: number;
  /** Which station, as a row of the grid. */
  station: number;
  depart: number;
  load: number;
  places: number;
  leftBehind: number;
}

/** The departures of one square of the grid, added up. */
export interface Cell {
  /** How many departures. */
  n: number;
  /** Passengers aboard, all departures. */
  aboard: number;
  /** Passengers and places of the departures whose places are known. */
  load: number;
  places: number;
  leftBehind: number;
  /** The fullest departure whose places are known. */
  topLoad: number;
  topPlaces: number;
  /** How many departures were full or over, of those whose places are known. */
  full: number;
}

/** Fullest: the square is its fullest departure. Together: all aboard over all places (FR-9). */
export type How = 'fullest' | 'together';
/** Columns are single trips, or time slots this many seconds wide (FR-8). */
export type Columns = 'trip' | number;

export const cellKey = (station: number, column: number) => station * 100_000 + column;
export const columnOf = (d: Departure, columns: Columns) =>
  columns === 'trip' ? d.trip : Math.floor(d.depart / columns);

/** Gathers departures into squares, keyed by cellKey. */
export function gridOf(departures: Departure[], columns: Columns): Map<number, Cell> {
  const cells = new Map<number, Cell>();
  for (const d of departures) {
    const key = cellKey(d.station, columnOf(d, columns));
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        n: 0,
        aboard: 0,
        load: 0,
        places: 0,
        leftBehind: 0,
        topLoad: 0,
        topPlaces: 0,
        full: 0,
      };
      cells.set(key, cell);
    }
    cell.n++;
    cell.aboard += d.load;
    cell.leftBehind += d.leftBehind;
    if (d.places <= 0) continue;
    cell.load += d.load;
    cell.places += d.places;
    if (d.load >= d.places) cell.full++;
    // Compared without dividing: d.load / d.places > topLoad / topPlaces.
    if (cell.topPlaces === 0 || d.load * cell.topPlaces > cell.topLoad * d.places) {
      cell.topLoad = d.load;
      cell.topPlaces = d.places;
    }
  }
  return cells;
}

const figures = (cell: Cell, how: How): [number, number] =>
  how === 'fullest' ? [cell.topLoad, cell.topPlaces] : [cell.load, cell.places];

export function cellStep(cell: Cell, how: How): number {
  if (cell.aboard <= 0) return STEP_EMPTY;
  const [load, places] = figures(cell, how);
  return places <= 0 ? STEP_UNKNOWN : fullStep(load, places);
}

/** The share of places taken, or null when no departure's places are known. */
export function cellShare(cell: Cell, how: How): number | null {
  const [load, places] = figures(cell, how);
  return places <= 0 ? null : load / places;
}

export type CellChange =
  | { kind: 'none' }
  /** Departures in this run only, or in the other run only: nothing to take from what. */
  | { kind: 'onlyA' }
  | { kind: 'onlyB' }
  /** Percentage points fuller (above 0) or less full than the other run; null if not known. */
  | { kind: 'both'; points: number | null };

/** A square of this run (a) against the same square of the other run (b) (FR-12). */
export function changeOf(a: Cell | undefined, b: Cell | undefined, how: How): CellChange {
  if (!a && !b) return { kind: 'none' };
  if (!b) return { kind: 'onlyA' };
  if (!a) return { kind: 'onlyB' };
  const shareA = cellShare(a, how);
  const shareB = cellShare(b, how);
  return {
    kind: 'both',
    points: shareA === null || shareB === null ? null : Math.round((shareA - shareB) * 100),
  };
}

/** The step of a change: 0 for under 5 points, then 1 to 3 (to 15, to 30, more), signed. */
export function changeStep(points: number): number {
  const size = Math.abs(points);
  const step = size < 5 ? 0 : size < 15 ? 1 : size < 30 ? 2 : 3;
  return points < 0 ? -step : step;
}
export const CHANGE_LABELS = ['under 5 points', '5 to 15', '15 to 30', '30 or more'] as const;

/** A line's trips counted by the step of each one's fullest moment (FR-2, FR-3). */
export interface TripSteps {
  /** Trips with anyone aboard. */
  trips: number;
  /** How many of them in each step of FULL_SCALE; the first, empty, is always 0. */
  steps: number[];
  /** Trips whose places are not known. */
  unknown: number;
  /** Trips full or over. */
  full: number;
  /** The fullest any trip gets, as a share of its places; null when none is known. */
  peak: number | null;
  leftBehind: number;
}

export const noTrips = (): TripSteps => ({
  trips: 0,
  steps: FULL_SCALE.map(() => 0),
  unknown: 0,
  full: 0,
  peak: null,
  leftBehind: 0,
});

/**
 * Counts a trip by the most it has aboard at once, or `trips` trips that are alike in that, with
 * the passengers they left behind between them. A trip that carries nobody is not counted.
 */
export function countTrip(
  into: TripSteps,
  peak: number,
  places: number,
  leftBehind: number,
  trips = 1,
) {
  into.leftBehind += leftBehind;
  if (peak <= 0) return;
  into.trips += trips;
  const step = fullStep(peak, places);
  if (step === STEP_UNKNOWN) {
    into.unknown += trips;
    return;
  }
  into.steps[step] += trips;
  if (step >= STEP_FULL) into.full += trips;
  into.peak = Math.max(into.peak ?? 0, peak / places);
}

/**
 * The stations of one direction of a line in the order vehicles reach them, from the stations
 * each trip calls at. Trips need not run the same stop pattern: the longest is taken first, and a
 * station only other trips call at is placed after the station those trips come to it from (or
 * before the one they go on to, at the start of a trip).
 */
export function orderStations(sequences: number[][]): number[] {
  const distinct = new Map<string, number[]>();
  for (const sequence of sequences) {
    const once = sequence.filter((id, i) => sequence.indexOf(id) === i);
    distinct.set(once.join(','), once);
  }
  const longestFirst = [...distinct.values()].sort((x, y) => y.length - x.length);
  const order: number[] = [];
  for (const sequence of longestFirst) {
    sequence.forEach((id, i) => {
      if (order.includes(id)) return;
      if (i > 0) {
        order.splice(order.indexOf(sequence[i - 1]) + 1, 0, id);
        return;
      }
      const next = sequence.find((later) => order.includes(later));
      if (next === undefined) order.push(id);
      else order.splice(order.indexOf(next), 0, id);
    });
  }
  return order;
}
