import { useEffect, useState } from 'react';
import { getJson } from '../../shared/api-client.ts';
import { useStore } from '../../app/store.ts';
import { shortStop } from '../../shared/ui/parts.tsx';
import type { MapStop } from '../builder.ts';

const WAIT_MS = 250;
const FEWEST_LETTERS = 2;

/** A box to find a stop by name, nearest to a place first; picking a result hands it to `onPick`. */
export function StopSearch({
  modeId,
  near,
  onPick,
}: {
  modeId: string;
  near: { lon: number; lat: number };
  onPick: (stop: MapStop) => void;
}) {
  const baselineId = useStore((s) => s.baselineId);
  const scenarioId = useStore((s) => s.scenarioId);
  const [text, setText] = useState('');
  // The stops found, with the text they were found for: an answer to an older text is not shown.
  const [answer, setAnswer] = useState<{ query: string; stops: MapStop[] } | null>(null);
  const query = text.trim();
  const found = answer && answer.query === query ? answer.stops : null;

  useEffect(() => {
    if (baselineId === null || query.length < FEWEST_LETTERS) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query, mode: modeId, near: `${near.lon},${near.lat}` });
    if (scenarioId !== null) params.set('s', String(scenarioId));
    const timer = setTimeout(() => {
      getJson<MapStop[]>(`/api/baselines/${baselineId}/stops/search?${params}`, controller.signal)
        .then((stops) => setAnswer({ query, stops }))
        .catch(() => {});
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [baselineId, scenarioId, query, modeId, near.lon, near.lat]);

  return (
    <div className="stop-search">
      <input
        className="day-select"
        type="search"
        value={text}
        placeholder="or type a stop's name"
        aria-label="Find a stop by name"
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      {found && found.length === 0 && <p className="muted small">No stop has that in its name.</p>}
      {found && found.length > 0 && (
        <ul className="stop-search-results" aria-label="Stops found, nearest first">
          {found.map((s) => (
            <li key={s.id}>
              <button className="link" onClick={() => onPick(s)}>
                {shortStop(s.name)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
