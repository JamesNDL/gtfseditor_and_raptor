import { create } from 'zustand';
import type { Baseline, Mode, RouteListItem } from '../shared/api-client.ts';
import type { ScenarioInfo, ScenarioSummary } from '../scenarios/scenario-client.ts';
import type { SimBox, SimJourney, SimRun } from '../sim/sim-api.ts';
import type { SimMapState, SimResultsState } from '../sim/results.ts';
import { defaultAnalysisView, type AnalysisView } from '../analysis/analysis-state.ts';
import type {
  Builder,
  BuilderPath,
  Closing,
  ClosingPreview,
  LeftPane,
  Selection,
  TimelineState,
} from './store-types.ts';

export const SPEEDS = [1, 10, 60, 300, 900];

/** The colours of the two sides of a closure being set up, on the map and in its panel. */
export const SIDE_COLORS = ['#30d5c8', '#ff9f0a'];

interface AppState {
  baselines: Baseline[];
  baselineId: number | null;
  modes: Mode[];
  enabledModes: Record<string, boolean>;
  routes: Map<number, RouteListItem>;
  /** Modes whose vehicle data has finished loading. */
  loadedModes: Record<string, boolean>;

  playing: boolean;
  speed: number;

  /** Navigation stack for the inspector; the last entry is what is shown. */
  history: Selection[];
  /** Route highlighted on the map (follows the selection where it makes sense). */
  highlightRouteId: number | null;
  /** Trip whose vehicle is ringed on the map and outlined in the timelines. */
  highlightTripId: number | null;
  /** Bounds the map should fit, set when a route is opened. */
  fitBounds: [number, number, number, number] | null;

  /** Scenarios for the chosen day, and the one being edited (null means the read-only baseline). */
  scenarios: ScenarioSummary[];
  scenarioId: number | null;
  scenarioInfo: ScenarioInfo | null;
  /** Bumped after every edit so that views refetch. */
  dataVersion: number;
  /** Which other trips move along with a retimed trip. */
  ripple: 'none' | 'vehicle' | 'line';
  /** Outline on the map the lines the scenario has changed. */
  showChanged: boolean;
  /** The dark or the light version of the interface. */
  theme: 'dark' | 'light';
  editBusy: boolean;
  editError: string | null;
  /** A change the server has worked out but not applied, because it adds many vehicles: waiting for a yes or no. */
  editConfirm: {
    edit: { kind: string; [key: string]: unknown };
    added: number;
    message: string;
    summary: string;
  } | null;
  /** The panel folded out of the rail on the left, or null when all are folded away. */
  leftPane: LeftPane | null;
  /** The vehicle catalogue screen. */
  fleetOpen: boolean;
  /** The screen that lists every scenario, to open, rename or delete. */
  scenariosOpen: boolean;
  /** A new line being drawn on the map, or null. Stops are in calling order. */
  builder: Builder | null;
  /** The path the line being drawn would take, once worked out. */
  builderPath: BuilderPath | null;
  /** A road or line being closed, or null. */
  closing: Closing | null;
  /** What the closure being set up would do, for the map. */
  closingPreview: ClosingPreview | null;
  /** The line of a closure that the pointer is on, in the list or on the map: it stands out on both. */
  closingFocus: number | null;
  /** Lines picked by a click on the map where several run together: the list shows only these. */
  closingOnly: number[] | null;
  /** A new stop that has been named and is waiting for a click on the map to place it. */
  placing: { name: string; pair: boolean; platforms: number } | null;
  /** Whether skipping a stop changes one trip or every trip with the same stopping pattern. */
  stopScope: 'trip' | 'pattern';
  /** Trips picked on the trip diagram (Ctrl+click, or Shift and drag a box), to act on together. */
  pickedTripIds: number[];
  /**
   * Trips about to be moved to another stop pattern, while the summary of the move is open: the
   * stop pattern is null until one is chosen there.
   */
  moveTrips: { tripIds: number[]; patternId: number | null } | null;

  /** The simulation library for the chosen day, refreshed while a run is going. */
  simRuns: SimRun[];
  /** The run whose passenger figures are shown on lines, trips and stations; null for none. */
  simRunId: number | null;
  /** The library or the wizard, when one is open. */
  simScreen: 'library' | 'wizard' | null;
  /** True while a box for a run's area is being dragged on the map; the wizard steps aside. */
  simDrawing: boolean;
  /** The area of the run being set up, drawn on the map. */
  simBox: SimBox | null;
  /** One person's journeys in the chosen run, drawn on the map. */
  simPerson: {
    user: string;
    journeys: SimJourney[];
    /** The same journeys in the run compared with, drawn underneath. */ before?: SimJourney[];
  } | null;
  /** The results window of the chosen run: what it shows and what the run is set against. */
  simResults: SimResultsState;
  /** What the results draw on the map. */
  simMap: SimMapState;
  /** Bumped by the map each time it has drawn the results, so that the key shows the scale in use. */
  simMapDrawn: number;
  /** Trips in the timelines are coloured by how full they are in the chosen run. */
  simTripColours: boolean;

  /** What the Access pane is showing: its screen, map work in progress and the analysis open. */
  analysis: AnalysisView;

  timeline: TimelineState;
  /** Time window shown by every timeline view, in seconds since the start of the service day. */
  view: [number, number];

  set: (partial: Partial<AppState>) => void;
  toggleMode: (id: string) => void;
  open: (selection: Selection, options?: { replace?: boolean }) => void;
  back: () => void;
  close: () => void;
  openTimeline: (partial?: Partial<TimelineState>) => void;
  closeTimeline: () => void;
  setView: (start: number, end: number) => void;
}

const CLOSED_TIMELINE: TimelineState = {
  open: false,
  tab: 'stringline',
  routeId: null,
  patternId: null,
  stationId: null,
  focusStopId: null,
  showOthers: null,
};

export const useStore = create<AppState>((set) => ({
  baselines: [],
  baselineId: null,
  modes: [],
  enabledModes: {},
  routes: new Map(),
  loadedModes: {},
  playing: true,
  speed: 60,
  history: [],
  highlightRouteId: null,
  highlightTripId: null,
  fitBounds: null,
  scenarios: [],
  scenarioId: null,
  scenarioInfo: null,
  dataVersion: 0,
  ripple: 'none',
  showChanged: true,
  theme: (() => {
    try {
      return localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  })(),
  editBusy: false,
  editError: null,
  editConfirm: null,
  leftPane: (() => {
    try {
      const kept = localStorage.getItem('leftPane');
      return kept === 'scenario' || kept === 'sim' || kept === 'analysis' || kept === 'modes'
        ? kept
        : null;
    } catch {
      return null;
    }
  })(),
  fleetOpen: false,
  scenariosOpen: false,
  builder: null,
  builderPath: null,
  closing: null,
  closingPreview: null,
  closingFocus: null,
  closingOnly: null,
  placing: null,
  stopScope: 'trip',
  pickedTripIds: [],
  moveTrips: null,
  simRuns: [],
  simRunId: null,
  simScreen: null,
  simDrawing: false,
  simBox: null,
  simPerson: null,
  simResults: {
    open: false,
    small: false,
    full: false,
    tab: 'overview',
    vs: null,
    band: null,
    range: null,
    fullStop: null,
    lineId: null,
    who: null,
  },
  simMap: { layer: 'none', flow: 'change', by: 'stop', end: 'origin', side: 'b' },
  simTripColours: false,
  simMapDrawn: 0,
  analysis: defaultAnalysisView(),
  timeline: CLOSED_TIMELINE,
  view: [6 * 3600, 10 * 3600],

  set: (partial) => set(partial),
  toggleMode: (id) =>
    set((s) => ({ enabledModes: { ...s.enabledModes, [id]: !s.enabledModes[id] } })),
  open: (selection, options) =>
    set((s) => ({
      history: options?.replace ? [selection] : [...s.history, selection],
      ...(selection.kind === 'route'
        ? { highlightRouteId: selection.id, highlightTripId: null }
        : {}),
      ...(selection.kind === 'trip' ? { highlightTripId: selection.id } : {}),
    })),
  back: () => set((s) => ({ history: s.history.slice(0, -1) })),
  close: () => set({ history: [], highlightRouteId: null, highlightTripId: null }),
  openTimeline: (partial) =>
    set((s) => {
      const next = { ...s.timeline, ...partial, open: true };
      // A different line has different stopping patterns.
      if (
        partial?.routeId !== undefined &&
        partial.routeId !== s.timeline.routeId &&
        partial.patternId === undefined
      ) {
        next.patternId = null;
      }
      // Choosing a station without naming a platform clears any earlier platform focus.
      if (partial?.stationId !== undefined && partial.focusStopId === undefined)
        next.focusStopId = null;
      return { timeline: next };
    }),
  closeTimeline: () => set((s) => ({ timeline: { ...s.timeline, open: false } })),
  setView: (start, end) => set({ view: [start, end] }),
}));

export const currentSelection = (s: AppState): Selection | null =>
  s.history[s.history.length - 1] ?? null;
