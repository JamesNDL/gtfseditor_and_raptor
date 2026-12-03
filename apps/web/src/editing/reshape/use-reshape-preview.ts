// What a change to a stop pattern's stops would do, asked for a moment after the list changes, with
// its path put on the map.
import { useEffect, useState } from 'react';
import { useStore } from '../../app/store.ts';

interface PreviewSide {
  coords: [number, number][];
  trips: number;
  /** How many trips the stop pattern has; more than `trips` when only some were picked. */
  ofTrips: number;
  /** The trips join a stop pattern that already runs these stops. */
  joins: boolean;
  /** "2 stops added, 1 removed" */
  what: string;
  /** "trip times about 4 min longer" */
  change: string;
}

interface ReshapePreview extends PreviewSide {
  /** How new stretches were drawn and timed; empty when there are none. */
  stretches: string;
  /**
   * Set when the first stop changed: its name, and how much later (earlier if negative) a typical
   * trip leaves it than it left the old first stop, if trips keep their times at the other stops.
   */
  firstStop: { name: string; shiftSecs: number } | null;
  /** Null when the line runs one way only. */
  otherWay: PreviewSide | { reason: string } | { same: true } | null;
}

const WAIT_MS = 300;

/**
 * The preview for a request body (JSON, or null when nothing is being changed), whether it is
 * still being worked out, and the reason when the change cannot be made.
 */
export function useReshapePreview(request: string | null) {
  const scenarioId = useStore((s) => s.scenarioId);
  const set = useStore((s) => s.set);
  const [preview, setPreview] = useState<ReshapePreview | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  // The request the preview or the hint answers; another request is still being worked out.
  const [answered, setAnswered] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/reshape-preview${scenarioId === null ? '' : `?s=${scenarioId}`}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: request,
        signal: controller.signal,
      })
        .then(async (r) => ({ ok: r.ok, json: (await r.json()) as unknown }))
        .then(({ ok, json }) => {
          setAnswered(request);
          if (!ok) {
            setPreview(null);
            setHint((json as { message?: string }).message ?? 'That change cannot be made');
            set({ builderPath: null });
            return;
          }
          const result = json as ReshapePreview;
          setPreview(result);
          setHint(null);
          const other =
            result.otherWay && 'coords' in result.otherWay ? result.otherWay.coords : null;
          set({
            builderPath: {
              coords: result.coords,
              description: result.stretches,
              otherCoords: other,
            },
          });
        })
        .catch(() => {
          // Called off because the list changed again: the next request answers. Otherwise the
          // editor's server did not answer, and the panel must stop saying it is working.
          if (controller.signal.aborted) return;
          setAnswered(request);
          setPreview(null);
          setHint("The change could not be worked out: the editor's server did not answer");
          set({ builderPath: null });
        });
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, scenarioId, set]);

  return { preview: request ? preview : null, hint, working: !!request && answered !== request };
}
