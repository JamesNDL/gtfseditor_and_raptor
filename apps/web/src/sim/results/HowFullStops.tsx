// The fullest stops of the "How full" tab (BRD how-full-chart, part C).
import { formatSecs } from '@gtfs-editor/core';
import { useEffect, useState } from 'react';
import { useStore } from '../../app/store.ts';
import { resultsUrl, useResults } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import { Was } from './HowFullParts.tsx';
import { percent, type FullStations } from './how-full.ts';

/** The stations where vehicles leave fullest (part C). */
export function HowFullStops({ run, compared }: { run: SimRun; compared: boolean }) {
  const state = useStore((s) => s.simResults);
  const [typed, setTyped] = useState('');
  const [find, setFind] = useState('');
  // Asked of the server a moment after the typing stops, and only for two letters or more.
  useEffect(() => {
    const wanted = typed.trim().length >= 2 ? typed.trim() : '';
    const timer = setTimeout(() => setFind(wanted), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const stops = useResults<FullStations>(
    resultsUrl(run.id, 'how-full/stops', state, find ? { find } : {}),
  );
  /** Opens the station's own view in this tab. */
  const show = (s: FullStations['stations'][number]) => {
    const store = useStore.getState();
    store.set({
      simResults: { ...store.simResults, fullStop: { id: s.id, name: s.name }, lineId: null },
    });
  };
  const data = stops.data;
  return (
    <section className="how-full-stops">
      <h3>
        {find ? 'Stops by name' : 'Fullest stops'}
        {!find && data && data.stations.length > 0 && (
          <span className="muted small">
            {data.anyLeftBehind
              ? 'the most passengers left behind first'
              : 'the most departures full or over first'}
          </span>
        )}
      </h3>
      <input
        className="day-select how-full-find"
        placeholder="Find a stop or station, such as Wynyard"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        aria-label="Find a stop or station"
      />
      {stops.error ? (
        <p className="note">{stops.error}</p>
      ) : !data ? (
        <p className="muted">Working it out ...</p>
      ) : data.stations.length === 0 ? (
        <p className="note">
          {find
            ? 'No stop of that name has a departure in these hours.'
            : 'No vehicle leaves a stop full, and nobody is left behind.'}
        </p>
      ) : (
        <table className="results-table how-full-table">
          <thead>
            <tr>
              <th>Station</th>
              <th className="n">Left behind</th>
              <th className="n">Departures full</th>
              <th>Fullest departure</th>
            </tr>
          </thead>
          <tbody>
            {data.stations.map((s) => (
              <tr
                key={s.id}
                tabIndex={0}
                onClick={() => show(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') show(s);
                }}
                title="Open this station: its figures, and each line that leaves it"
              >
                <td>{s.name}</td>
                <td className="n">
                  <Was now={s.a.leftBehind} before={compared && s.b ? s.b.leftBehind : null} />
                </td>
                <td className="n">
                  <Was now={s.a.full} before={compared && s.b ? s.b.full : null} />
                </td>
                <td>
                  {s.a.top
                    ? `${percent(s.a.top.load / s.a.top.places)}, ${s.a.top.line ?? 'a line'} at ${formatSecs(s.a.top.depart)}`
                    : 'under half full'}
                  {s.b?.top && (
                    <span className="muted">
                      {' '}
                      (was {percent(s.b.top.load / s.b.top.places)}, {s.b.top.line ?? 'a line'} at{' '}
                      {formatSecs(s.b.top.depart)})
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
