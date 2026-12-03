// Picking stops on the map, for a new line being drawn or an existing one being reshaped.
import { distanceM, isPicked, replaceStop } from '@gtfs-editor/core';
import { getJson } from '../shared/api-client.ts';
import { applyEdit } from '../scenarios/scenario-client.ts';
import { useStore } from '../app/store.ts';
import type { BuilderStop } from '../app/store-types.ts';

export interface MapStop {
  id: number;
  name: string;
  isStation: boolean;
  lon: number;
  lat: number;
}

const ROAD_MODES = ['bus', 'coach', 'school_bus'];
export const isRoadMode = (modeId: string) => ROAD_MODES.includes(modeId);

/** Where on the line a stop already is: by its own id, or by its station when a station was clicked. */
const positionOf = (stops: BuilderStop[], stop: MapStop) =>
  stops.findIndex((s) => isPicked(s, stop));

/** The place in the list where a stop adds the least extra distance. */
function bestFit(stops: BuilderStop[], stop: MapStop): number {
  if (stops.length === 0) return 0;
  const d = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
    distanceM(a.lon, a.lat, b.lon, b.lat);
  let best = stops.length;
  let cost = d(stops[stops.length - 1], stop);
  const atStart = d(stop, stops[0]);
  if (atStart < cost) {
    best = 0;
    cost = atStart;
  }
  for (let i = 1; i < stops.length; i++) {
    const detour = d(stops[i - 1], stop) + d(stop, stops[i]) - d(stops[i - 1], stops[i]);
    if (detour < cost) {
      best = i;
      cost = detour;
    }
  }
  return best;
}

/** What clicking a stop will do, for the map's tooltip. */
export function describePick(stop: MapStop): string {
  const { builder } = useStore.getState();
  if (!builder?.reshape) return 'click to add to the new line';
  const marked =
    builder.reshape.replacing === null ? null : builder.stops[builder.reshape.replacing];
  if (marked) return `click to put it in place of ${marked.name.replace(/,.*$/, '')}`;
  return positionOf(builder.stops, stop) >= 0
    ? 'click to take it off the line'
    : 'click to add to the line';
}

/** A stop was clicked on the map while drawing. */
export function pickStop(stop: MapStop) {
  const { builder, set } = useStore.getState();
  if (!builder) return;
  const picked: BuilderStop = {
    id: stop.id,
    name: stop.name,
    lon: stop.lon,
    lat: stop.lat,
    parentId: null,
  };
  if (!builder.reshape) {
    if (builder.stops[builder.stops.length - 1]?.id !== stop.id)
      set({ builder: { ...builder, stops: [...builder.stops, picked] } });
    return;
  }
  // A row is marked to be replaced: the picked stop takes its place, and the mark comes off.
  const marked = builder.reshape.replacing;
  if (marked !== null) {
    set({
      builder: {
        ...builder,
        stops: replaceStop(builder.stops, marked, stop, builder.reshape.original, picked),
        reshape: { ...builder.reshape, replacing: null },
      },
    });
    return;
  }
  // A stop taken off earlier and picked again goes back as itself (its own platform), not as a new stop.
  const original = builder.reshape.original.find((s) => isPicked(s, stop));
  // Otherwise a stop already on the line comes off; any other stop goes on.
  const at = positionOf(builder.stops, stop);
  if (at >= 0) {
    if (builder.stops.length > 2)
      set({ builder: { ...builder, stops: builder.stops.filter((_, i) => i !== at) } });
    return;
  }
  const where =
    builder.reshape.insertAt === 'end'
      ? builder.stops.length
      : builder.reshape.insertAt === 'start'
        ? 0
        : bestFit(builder.stops, stop);
  set({
    builder: {
      ...builder,
      stops: [...builder.stops.slice(0, where), original ?? picked, ...builder.stops.slice(where)],
    },
  });
}

/** The map was clicked while a named new stop was waiting to be placed: add it there and put it on the line. */
export async function placeStop(lon: number, lat: number) {
  const { builder, placing, editBusy } = useStore.getState();
  if (!builder || !placing || editBusy) return;
  const result = await applyEdit({
    kind: 'addStop',
    name: placing.name,
    lon,
    lat,
    modeId: builder.modeId,
    pair: placing.pair,
    platforms: placing.platforms,
  });
  if (!result) return; // the reason is shown in the panel; the stop is still waiting to be placed
  useStore.getState().set({ placing: null });
  const stop = result.stops?.[0];
  // The line may have been cancelled while the stop was being added.
  if (stop && useStore.getState().builder) pickStop(stop);
}

interface PatternStops {
  id: number;
  routeId: number;
  stops: BuilderStop[];
}

/**
 * Starts changing the stops of one of a line's stop patterns. With `someTrips` it starts with no
 * trip ticked, to make a copy of the stop pattern for the trips that are then picked; given trip
 * ids, it starts with those ticked.
 */
export async function startReshape(
  route: { id: number; name: string; modeId: string; color: string },
  patternId: number,
  someTrips: boolean | number[] = false,
) {
  const pattern = await getJson<PatternStops>(`/api/patterns/${patternId}/stops`);
  const previous = useStore.getState().builder?.reshape;
  useStore.getState().set({
    builderPath: null,
    closing: null,
    closingPreview: null,
    builder: {
      name: route.name,
      modeId: route.modeId,
      color: route.color,
      headwayMin: 15,
      followRoads: true,
      stops: pattern.stops,
      reshape: {
        routeId: route.id,
        patternId,
        original: pattern.stops,
        insertAt: previous?.insertAt ?? 'best',
        direct: previous?.direct ?? false,
        // Each direction is changed on its own unless the owner asks otherwise, every time (D46).
        bothWays: false,
        replacing: null,
        keepStart: false,
        // On each time: a change in trip times would otherwise leave vehicles that cannot make their next trip.
        replan: true,
        via: [],
        viaFor: '',
        likeOtherWay: false,
        tripIds: someTrips === false ? null : someTrips === true ? [] : someTrips,
      },
    },
  });
}

/** The map was clicked while a closure is being drawn: the line goes on to that point. */
export function addClosurePoint(lon: number, lat: number) {
  const { closing, set } = useStore.getState();
  if (closing && closing.line.length < 60)
    set({ closing: { ...closing, line: [...closing.line, [lon, lat]] } });
}

/** A part of a line was clicked, in the list or on the map: a part that is kept is dropped, and one that is dropped is kept again. */
export function togglePart(routeId: number, side: string) {
  const { closing, closingPreview, set } = useStore.getState();
  const line = closingPreview?.lines.find((l) => l.routeId === routeId);
  const part = line?.parts.find((p) => p.side === side);
  if (!closing || !line || !part) return;
  const kept = line.parts.filter((p) => (p.side === side ? !p.kept : p.kept)).map((p) => p.side);
  const keep = kept.length === line.parts.length ? 'both' : (kept[0] ?? 'none');
  const lines = { ...closing.lines };
  const mine = { ...lines[routeId] };
  // The same as the choice for every line: nothing of its own to remember.
  if (keep === closing.keep) delete mine.keep;
  else mine.keep = keep;
  if (mine.how || mine.keep) lines[routeId] = mine;
  else delete lines[routeId];
  set({ closing: { ...closing, lines } });
}

/** Starts setting up a closure, putting away any line being drawn. */
export function startClosing() {
  useStore.getState().set({
    builder: null,
    builderPath: null,
    placing: null,
    closingPreview: null,
    closingFocus: null,
    closingOnly: null,
    closing: {
      line: [],
      widthM: 20,
      exceptModes: [],
      roads: 'split',
      keep: 'both',
      lines: {},
      allDay: true,
      startAt: '10:00',
      endAt: '14:00',
    },
  });
}
