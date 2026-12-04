// The "How full" tab of the results window (BRD how-full-chart): what the API answers, the
// colours of the two scales, and the words for one square of the grid.
import {
  CHANGE_LABELS,
  FULL_SCALE,
  cellShare,
  changeOf,
  formatSecs,
  type Cell,
  type Columns,
  type Crowding,
  type Departure,
  type How,
  type TripSteps,
} from '@gtfs-editor/core';
import type { Capacities } from '../results.ts';

export interface FullLine {
  id: number;
  shortName: string | null;
  longName: string | null;
  modeId: string;
  color: string | null;
  isNew: boolean;
  a: TripSteps;
  /** Null when the run is set against nothing. */
  b: TripSteps | null;
}

export interface FullLines {
  /** The run this one is set against, or null for none. */
  vs: number | null;
  capacity: Capacities;
  lines: FullLine[];
}

/** One run's side of one direction of a line. */
export interface FullSide {
  /** When each trip sets out, in the order they do. */
  trips: number[];
  /** Each departure as six numbers: trip, station, time, aboard, places, left behind. */
  rows: number[];
  figures: TripSteps;
}

export interface FullDirection {
  direction: number;
  /** The stations vehicles leave, in the order they reach them: the rows of the grid. */
  stations: { id: number; name: string }[];
  from: string;
  to: string;
  /** Whether trips of this direction call at different stations (branches, expresses, short workings). */
  mixed: boolean;
  a: FullSide;
  b: FullSide | null;
}

export interface FullLineDetail {
  capacity: Capacities;
  line: { id: number; shortName: string | null; longName: string | null; color: string | null };
  directions: FullDirection[];
}

interface StationSide {
  leftBehind: number;
  full: number;
  top: { load: number; places: number; depart: number; line: string | null } | null;
}

export interface FullStations {
  capacity: Capacities;
  anyLeftBehind: boolean;
  stations: {
    id: number;
    name: string;
    lon: number | null;
    lat: number | null;
    a: StationSide;
    b: StationSide | null;
  }[];
}

/** The headline measures of both runs, over the network, a line or a station. */
export interface FullSummary {
  a: Crowding;
  b: Crowding | null;
}

/** One station: its departures by line, and the most waiting in each quarter hour. */
export interface FullStation {
  station: { id: number; name: string; lon: number | null; lat: number | null };
  /** Each line and direction that leaves here: the rows of the grid. */
  lines: { id: number; name: string; color: string | null; to: string }[];
  /** Departures as six numbers, as a line's are; the second is the row of `lines`. */
  a: number[];
  b: number[] | null;
  /** Quarter hour, and the most waiting in it in this run and the other. */
  waiting: [number, number, number][];
}

export function departuresOf(side: Pick<FullSide, 'rows'> | null): Departure[] {
  const out: Departure[] = [];
  const r = side?.rows ?? [];
  for (let i = 0; i + 5 < r.length; i += 6)
    out.push({
      trip: r[i],
      station: r[i + 1],
      depart: r[i + 2],
      load: r[i + 3],
      places: r[i + 4],
      leftBehind: r[i + 5],
    });
  return out;
}

type Theme = 'dark' | 'light';

/**
 * The colour of each step of FULL_SCALE. Up to full it is one blue that deepens away from the
 * panel behind it (so on the dark version the fullest is the lightest); full and over are the
 * orange and red the map already uses for them. Empty has no fill, only an outline.
 */
export const FULL_COLOURS: Record<Theme, string[]> = {
  light: ['', '#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#0d366b', '#ec835a', '#d03b3b'],
  dark: ['', '#184f95', '#256abf', '#3987e5', '#6da7ec', '#b7d3f6', '#ec835a', '#d03b3b'],
};
/** Passengers aboard a vehicle whose places are not known. */
export const UNKNOWN_COLOUR = '#7d8794';

/** Change against the other run: [less full by 1 to 3 steps], no change, [fuller by 1 to 3]. */
export const CHANGE_COLOURS: Record<Theme, { less: string[]; same: string; more: string[] }> = {
  light: {
    less: ['#b7d3f6', '#5598e7', '#184f95'],
    same: '#e6e8ec',
    more: ['#f3b3aa', '#d9564a', '#8f241c'],
  },
  dark: {
    less: ['#184f95', '#3987e5', '#b7d3f6'],
    same: '#383d46',
    more: ['#7a2a23', '#d9564a', '#f3b3aa'],
  },
};
export const changeColour = (theme: Theme, step: number) =>
  step === 0
    ? CHANGE_COLOURS[theme].same
    : (step < 0 ? CHANGE_COLOURS[theme].less : CHANGE_COLOURS[theme].more)[Math.abs(step) - 1];

export { CHANGE_LABELS, FULL_SCALE };

export const percent = (share: number | null) =>
  share === null ? 'places not known' : `${Math.round(share * 100)}%`;
const n = (value: number) => value.toLocaleString('en-AU');

/** A column in words: a time slot, or the trip that set out at a time. */
export const columnLabel = (column: number, columns: Columns, trips: number[]) =>
  columns === 'trip'
    ? `the trip that set out at ${formatSecs(trips[column] ?? 0)}`
    : `${formatSecs(column * columns)} to ${formatSecs((column + 1) * columns)}`;

/** One run's side of a square in words (FR-14). */
export function cellText(cell: Cell | undefined, how: How): string {
  if (!cell) return 'no departures';
  const count = `${n(cell.n)} departure${cell.n === 1 ? '' : 's'}`;
  const left = cell.leftBehind > 0 ? `, ${n(cell.leftBehind)} left behind` : '';
  if (cell.aboard <= 0) return `${count}, nobody aboard${left}`;
  const share = cellShare(cell, how);
  if (share === null) return `${count}, ${n(cell.aboard)} aboard, places not known${left}`;
  if (cell.n === 1)
    return `${count}, ${percent(share)} full (${n(cell.load)} aboard, ${n(cell.places)} places)${left}`;
  // How many of them were full, which neither the fullest nor the share of all says.
  const full = `${cell.full > 0 ? n(cell.full) : 'none'} full${cell.full > 0 ? ' or over' : ''}`;
  if (how === 'together')
    return `${count}, ${full}, ${percent(share)} full between them (${n(cell.load)} aboard, ${n(cell.places)} places)${left}`;
  return `${count}, ${full}, the fullest ${percent(share)} full (${n(cell.topLoad)} aboard, ${n(cell.topPlaces)} places); ${n(cell.aboard)} aboard in all${left}`;
}

/** The difference between the two runs' squares in words, as a sentence of its own. */
export function changeText(a: Cell | undefined, b: Cell | undefined, how: How): string {
  const change = changeOf(a, b, how);
  if (change.kind === 'none') return '';
  if (change.kind === 'onlyA') return 'Only in this run';
  if (change.kind === 'onlyB') return 'Only in the other run';
  if (change.points === null) return 'Change not known';
  if (change.points === 0) return 'No change';
  return `${Math.abs(change.points)} point${Math.abs(change.points) === 1 ? '' : 's'} ${change.points > 0 ? 'fuller' : 'less full'}`;
}

/** A line's trips in words, for the bar's tooltip: "62 trips: 20 under 25%, 3 over 100%". */
export function stepsText(steps: TripSteps): string {
  if (steps.trips === 0) return 'No trips with anyone aboard';
  const parts = steps.steps
    .map((count, step) => (count > 0 ? `${n(count)} ${FULL_SCALE[step]}` : ''))
    .filter(Boolean);
  if (steps.unknown > 0) parts.push(`${n(steps.unknown)} places not known`);
  return `${n(steps.trips)} trip${steps.trips === 1 ? '' : 's'} with anyone aboard, by the fullest each gets: ${parts.join(', ')}`;
}

/** One quarter of an hour at a station, in this run (a) and the other (b). */
export interface QuarterRow {
  start: number;
  a: { leftBehind: number; waiting: number };
  b: { leftBehind: number; waiting: number };
}

/**
 * A station's quarters of an hour, from the first with anything in it to the last, none skipped:
 * passengers left behind by the departures of each, and the most waiting in it.
 */
export function quarterRows(
  a: Departure[],
  b: Departure[],
  waiting: [number, number, number][],
): QuarterRow[] {
  const rows = new Map<number, QuarterRow>();
  const at = (secs: number) => {
    const start = Math.floor(secs / 900) * 900;
    let row = rows.get(start);
    if (!row) {
      row = { start, a: { leftBehind: 0, waiting: 0 }, b: { leftBehind: 0, waiting: 0 } };
      rows.set(start, row);
    }
    return row;
  };
  for (const d of a) at(d.depart).a.leftBehind += d.leftBehind;
  for (const d of b) at(d.depart).b.leftBehind += d.leftBehind;
  for (const [start, mine, other] of waiting) {
    const row = at(start);
    row.a.waiting = mine;
    row.b.waiting = other;
  }
  if (!rows.size) return [];
  const starts = [...rows.keys()];
  const first = Math.min(...starts);
  const last = Math.max(...starts);
  const out: QuarterRow[] = [];
  for (let start = first; start <= last; start += 900) out.push(at(start));
  return out;
}
