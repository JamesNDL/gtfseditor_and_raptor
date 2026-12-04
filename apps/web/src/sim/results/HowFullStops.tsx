// The fullest stops of the "How full" tab (BRD how-full-chart, part C).
import { formatSecs } from '@gtfs-editor/core';
import { useStore } from '../../app/store.ts';
import { resultsUrl, useResults } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import { Was } from './HowFullParts.tsx';
import { percent, type FullStations } from './how-full.ts';

/** The stations where vehicles leave fullest (part C). */
export function HowFullStops({ run, compared }: { run: SimRun; compared: boolean }) {
  const state = useStore((s) => s.simResults);
  const stops = useResults<FullStations>(resultsUrl(run.id, 'how-full/stops', state));
  const show = (s: FullStations['stations'][number]) => {
    const store = useStore.getState();
    // The window folds to its title bar: open, it would cover the station on the map.
    store.set({
      simResults: { ...store.simResults, small: true },
      ...(s.lon !== null && s.lat !== null
        ? { fitBounds: [s.lon - 0.004, s.lat - 0.003, s.lon + 0.004, s.lat + 0.003] }
        : {}),
    });
    store.open({ kind: 'station', id: s.id });
  };
  const data = stops.data;
  return (
    <section className="how-full-stops">
      <h3>
        Fullest stops
        {data && data.stations.length > 0 && (
          <span className="muted small">
            {data.anyLeftBehind
              ? 'the most passengers left behind first'
              : 'the most departures full or over first'}
          </span>
        )}
      </h3>
      {stops.error ? (
        <p className="note">{stops.error}</p>
      ) : !data ? (
        <p className="muted">Working it out ...</p>
      ) : data.stations.length === 0 ? (
        <p className="note">No vehicle leaves a stop full, and nobody is left behind.</p>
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
                title="Show this station on the map"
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
