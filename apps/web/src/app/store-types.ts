// The shapes of what the app store holds that have a name of their own: what is selected, the
// timeline, and a line, a reshape or a closure being set up on the map.

import type { ViaPoint } from '@gtfs-editor/core';

export type Selection =
  | { kind: 'route'; id: number }
  | { kind: 'trip'; id: number }
  | { kind: 'vehicleDay'; id: number }
  | { kind: 'station'; id: number }
  | { kind: 'routeList'; ids: number[] };

/** A stop picked for a line being drawn or reshaped. */
export interface BuilderStop {
  id: number;
  name: string;
  lon: number;
  lat: number;
  /** The station a platform belongs to, where known. */
  parentId?: number | null;
}

/** A new line being drawn on the map. Stops are in calling order. */
export interface Builder {
  name: string;
  modeId: string;
  color: string;
  headwayMin: number;
  /** Follow roads, or the track and ferry routes published services use, rather than running straight between stops. */
  followRoads: boolean;
  /** A new line that runs one way round and back to its first stop, with no return direction. */
  loop?: boolean;
  stops: BuilderStop[];
  /** Set when an existing line's stops are being changed rather than a new line drawn. */
  reshape?: {
    routeId: number;
    patternId: number;
    /** The stop pattern as it is now. */
    original: BuilderStop[];
    /** Where a stop clicked on the map joins the line. */
    insertAt: 'best' | 'end' | 'start';
    /** Where stops are removed, take the direct road rather than driving past them. */
    direct: boolean;
    /** Change the line's other direction to match. */
    bothWays: boolean;
    /** The row whose stop the next stop picked takes the place of, or null. */
    replacing: number | null;
    /** When the first stop changes: trips keep the time they leave it, not their times at the unchanged stops. */
    keepStart: boolean;
    /** Work out the line's vehicles again with the change, so that none leaves before it arrives. */
    replan: boolean;
    /** Points the path has been pulled through on the map, and the stops (their ids, joined) they were set for. */
    via: ViaPoint[];
    viaFor: string;
    /** New stretches take the roads the line's other direction uses. */
    likeOtherWay: boolean;
    /** The trips the change is for, when only some were picked; null for every trip of the stop pattern. */
    tripIds: number[] | null;
  };
}

/** The path the line being drawn would take, once worked out. */
export interface BuilderPath {
  coords: [number, number][];
  description: string;
  otherCoords?: [number, number][] | null;
}

/** A closure being set up: a line drawn on the map that nothing runs through. */
export interface Closing {
  /** The points clicked so far, as [lon, lat]. Two or more make a closure. */
  line: [number, number][];
  /** How far either side of the line is closed, in metres. */
  widthM: number;
  /** Modes left running through it. */
  exceptModes: string[];
  /** Buses and coaches: each line is split at the closure, or sent round it by other roads. */
  roads: 'split' | 'detour';
  /** Which parts of a split line are kept: 'both', or one side of the closure ('N', 'S', 'E' or 'W'). */
  keep: string;
  /** A different choice for single lines, by route id. */
  lines: Record<number, { how?: 'split' | 'detour' | 'leave'; keep?: string }>;
  /** False for a closure that lasts part of the day, between the two times ("HH:MM"). */
  allDay: boolean;
  startAt: string;
  endAt: string;
}

/** What the closure being set up would do, for the map. */
export interface ClosingPreview {
  zone: GeoJSON.Geometry;
  /** Ways round, for lines that are sent round. */
  paths: [number, number][][];
  /** The part of each split line on each side, kept or dropped, and the stops where vehicles turn back. */
  parts: { side: string; kept: boolean; coords: [number, number][]; routeIds: number[] }[];
  /** Each line the closure crosses: its name, which side is kept, and its parts. */
  lines: {
    routeId: number;
    name: string;
    keep: string;
    parts: { side: string; kept: boolean }[];
  }[];
  turns: { name: string; lon: number; lat: number; side: string; kept: boolean }[];
  /** The two sides, in the order of their colours. */
  sides: string[];
}

export type TimelineTab = 'stringline' | 'platforms' | 'vehicles';

/** The panels that fold out of the rail on the left: the timetable and its scenarios, the simulation, the access analysis, the modes shown. */
export type LeftPane = 'scenario' | 'sim' | 'analysis' | 'modes';

export interface TimelineState {
  open: boolean;
  tab: TimelineTab;
  /** Line shown in the stringline and vehicle views. */
  routeId: number | null;
  /** Stopping pattern used as the stringline's station axis; null picks the longest. */
  patternId: number | null;
  /** Station shown in the platform view. */
  stationId: number | null;
  /** Platform or stop to highlight within that station, when one was clicked directly. */
  focusStopId: number | null;
  /** Show other lines sharing the corridor; null means "decide by mode". */
  showOthers: boolean | null;
}
