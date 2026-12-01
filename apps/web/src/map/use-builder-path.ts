// The line being drawn or changed, on the map: a dashed path through its stops, and, while a road
// line's route is being changed, the handles of the points its path has been pulled through. The
// path can be dragged onto another road: each drag leaves a handle, which can be dragged again or
// clicked to take it away. The 'builder' source and its layers are added by MapView with the rest
// of the network's; the handles ('path-via') are added here.
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useEffectEvent, type RefObject } from 'react';
import { useStore } from '../app/store.ts';
import { isRoadMode } from '../editing/builder.ts';
import { moveViaTo, pullPath, removeVia, viaOf } from '../editing/path-via.ts';

const VIA_SOURCE = 'path-via';
const VIA_LAYER = 'path-via-handles';
/** A press that moves the pointer less than this many pixels is a click, not a drag. */
const DRAG_PX = 4;

type Point = [number, number];

const handle = (at: Point, index: number, color: string): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: at },
  properties: { index, color },
});

export function useBuilderPath(
  mapRef: RefObject<maplibregl.Map | null>,
  whenLoaded: (fn: () => void) => void,
): void {
  const builder = useStore((s) => s.builder);
  const builderPath = useStore((s) => s.builderPath);
  // The map's helper is made afresh on each render; drawing should not rerun because of that.
  const onceLoaded = useEffectEvent(whenLoaded);

  // The line being drawn: a dashed path through the stops picked so far.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const stops = builder?.stops ?? [];
    const color = `#${builder?.color ?? 'ffffff'}`;
    const reshape = builder?.reshape;
    const original = new Set(reshape?.original.map((s) => s.id));
    const current = new Set(stops.map((s) => s.id));
    const point = (s: { lon: number; lat: number }, kind: string): GeoJSON.Feature => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { color, kind },
    });
    const features: GeoJSON.Feature[] = [
      ...(reshape?.original.filter((s) => !current.has(s.id)).map((s) => point(s, 'gone')) ?? []),
      ...stops.map((s) => point(s, !reshape || !original.has(s.id) ? 'new' : 'kept')),
    ];
    // `main` marks the path of the direction being changed: the one that can be dragged.
    const line = (coordinates: number[][], main: boolean) =>
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: { color, main },
      });
    // The worked-out path when there is one. A new line falls back to straight between its stops;
    // a reshaped line shows nothing until its path is known, since the published line is still drawn.
    if (builderPath) line(builderPath.coords, true);
    else if (!reshape && stops.length >= 2)
      line(
        [...stops, ...(builder?.loop && stops.length >= 3 ? [stops[0]] : [])].map((s) => [
          s.lon,
          s.lat,
        ]),
        false,
      );
    if (builderPath?.otherCoords) line(builderPath.otherCoords, false);
    const handles = viaOf(builder).map((v, k) => handle([v.lon, v.lat], k, color));
    onceLoaded(() => {
      (map.getSource('builder') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features,
      });
      if (!map.getSource(VIA_SOURCE)) {
        map.addSource(VIA_SOURCE, {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: VIA_LAYER,
          type: 'circle',
          source: VIA_SOURCE,
          paint: {
            'circle-radius': 6,
            'circle-color': ['get', 'color'],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          },
        });
      }
      // Layers the network adds later (a day chosen again) would cover the handles: keep them on top.
      map.moveLayer(VIA_LAYER);
      (map.getSource(VIA_SOURCE) as maplibregl.GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: handles,
      });
    });
    map.getCanvas().style.cursor = builder ? 'crosshair' : '';
  }, [mapRef, builder, builderPath]);

  // Dragging the path of a road line whose route is being changed.
  const draggable = !!builder?.reshape && !!builderPath && isRoadMode(builder.modeId);
  const color = `#${builder?.color ?? 'ffffff'}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !draggable) return;
    /** `to` is where the pointer last was over the map. */
    type Drag = { from: maplibregl.Point; to: Point; moved: boolean } & (
      { grabbed: Point } | { index: number }
    );
    let drag: Drag | null = null;
    const at = (e: maplibregl.MapMouseEvent): Point => [e.lngLat.lng, e.lngLat.lat];
    const begin = (e: maplibregl.MapMouseEvent, what: { grabbed: Point } | { index: number }) => {
      // Taken by the drag: the map must not pan under it.
      e.preventDefault();
      drag = { from: e.point, to: at(e), moved: false, ...what };
    };
    const onHandle = (e: maplibregl.MapLayerMouseEvent) => {
      const index = Number(e.features?.[0]?.properties.index);
      if (Number.isInteger(index)) begin(e, { index });
    };
    const onLine = (e: maplibregl.MapLayerMouseEvent) => {
      // A handle or a stop under the pointer comes first; the other direction's path is not dragged.
      if (drag || !e.features?.some((f) => f.properties.main)) return;
      if (map.queryRenderedFeatures(e.point, { layers: ['builder-points'] }).length) return;
      begin(e, { grabbed: at(e) });
    };
    const onMove = (e: maplibregl.MapMouseEvent) => {
      const going = drag;
      if (!going) return;
      if (!going.moved && e.point.dist(going.from) < DRAG_PX) return;
      going.moved = true;
      going.to = at(e);
      map.getCanvas().style.cursor = 'grabbing';
      // Where it is being pulled to, shown at once; the path follows when it is let go.
      const shown = viaOf(useStore.getState().builder).map((v, k) =>
        handle('index' in going && going.index === k ? at(e) : [v.lon, v.lat], k, color),
      );
      if ('grabbed' in going) shown.push(handle(at(e), -1, color));
      (map.getSource(VIA_SOURCE) as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: shown,
      });
    };
    // The button may be let go anywhere, over a panel as well as the map: the drag ends where the
    // pointer last was over the map.
    const onUp = () => {
      const done = drag;
      drag = null;
      if (!done) return;
      map.getCanvas().style.cursor = 'crosshair';
      if ('grabbed' in done) {
        if (done.moved) pullPath(done.grabbed, done.to);
      } else if (done.moved) moveViaTo(done.index, done.to);
      else removeVia(done.index);
    };
    const hover = (cursor: string) => () => {
      if (!drag) map.getCanvas().style.cursor = cursor;
    };
    const overLine = hover('grab');
    const overHandle = hover('move');
    const off = hover('crosshair');
    map.on('mousedown', VIA_LAYER, onHandle);
    map.on('mousedown', 'builder-line', onLine);
    map.on('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    map.on('mouseenter', 'builder-line', overLine);
    map.on('mouseleave', 'builder-line', off);
    map.on('mouseenter', VIA_LAYER, overHandle);
    map.on('mouseleave', VIA_LAYER, off);
    return () => {
      map.off('mousedown', VIA_LAYER, onHandle);
      map.off('mousedown', 'builder-line', onLine);
      map.off('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      map.off('mouseenter', 'builder-line', overLine);
      map.off('mouseleave', 'builder-line', off);
      map.off('mouseenter', VIA_LAYER, overHandle);
      map.off('mouseleave', VIA_LAYER, off);
    };
  }, [mapRef, draggable, color]);
}
