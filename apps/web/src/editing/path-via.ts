// The points a route change's path has been pulled through on the map. They belong to one list of
// stops: when a stop is added, removed, moved or replaced they no longer say which stretch they are
// in, so they are dropped.
import { addVia, moveVia, type ViaPoint } from '@gtfs-editor/core';
import { useStore } from '../app/store.ts';
import type { Builder } from '../app/store-types.ts';

type Point = [number, number];

const stopKey = (builder: Builder) => builder.stops.map((s) => s.id).join(',');

/** The points the path is pulled through now: none once the stops have changed since. */
export function viaOf(builder: Builder | null): ViaPoint[] {
  const reshape = builder?.reshape;
  return builder && reshape && reshape.viaFor === stopKey(builder) ? reshape.via : [];
}

function setVia(via: ViaPoint[]) {
  const { builder, set } = useStore.getState();
  if (!builder?.reshape) return;
  set({ builder: { ...builder, reshape: { ...builder.reshape, via, viaFor: stopKey(builder) } } });
}

/** The path was grabbed at one place and pulled to another: it now passes through there. */
export function pullPath(grabbed: Point, to: Point) {
  const { builder, builderPath } = useStore.getState();
  if (!builder || !builderPath) return;
  const stops = builder.stops.map((s): Point => [s.lon, s.lat]);
  setVia(addVia(viaOf(builder), builderPath.coords as Point[], stops, grabbed, to));
}

/** A point the path is pulled through was dragged somewhere else. */
export const moveViaTo = (index: number, to: Point) =>
  setVia(moveVia(viaOf(useStore.getState().builder), index, to));

/** A point is taken away, and the path left to find its own way there. */
export const removeVia = (index: number) =>
  setVia(viaOf(useStore.getState().builder).filter((_, k) => k !== index));

/** Every point is taken away. */
export const clearVia = () => setVia([]);
