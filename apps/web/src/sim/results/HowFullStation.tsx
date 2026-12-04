// One station in the "How full" tab (BRD how-full-chart 1.1, part E): the headline measures of
// the vehicles leaving it, passengers left behind and waiting through the hours chosen, and a
// grid with a row for each line that leaves it.
import { noTrips, type How } from '@gtfs-editor/core';
import { useMemo, useState } from 'react';
import { useStore } from '../../app/store.ts';
import { fmt, shortStop } from '../../shared/ui/parts.tsx';
import { resultsUrl, useResults } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import { HowFullGrid, type GridView } from './HowFullGrid.tsx';
import { HowFullMeasures } from './HowFullMeasures.tsx';
import { ChangeKey, FullKey } from './HowFullParts.tsx';
import { StationQuarters } from './HowFullQuarters.tsx';
import { type FullDirection, type FullStation } from './how-full.ts';

export function HowFullStation({
  run,
  stop,
  against,
  placeholders,
  onBack,
}: {
  run: SimRun;
  stop: { id: number; name: string };
  against: string | null;
  placeholders: string | null;
  onBack: () => void;
}) {
  const state = useStore((s) => s.simResults);
  const detail = useResults<FullStation>(resultsUrl(run.id, `how-full/stops/${stop.id}`, state));
  const [wanted, setWanted] = useState<GridView>('a');
  const [width, setWidth] = useState(900);
  const [how, setHow] = useState<How>('fullest');
  const data = detail.data?.station.id === stop.id ? detail.data : null;

  // The grid takes a line's shape: here its rows are the lines that leave the station.
  const way = useMemo<FullDirection | null>(
    () =>
      data && {
        direction: 0,
        stations: data.lines.map((l, i) => ({ id: i, name: `${l.name} to ${shortStop(l.to)}` })),
        from: data.station.name,
        to: 'every line that leaves it',
        mixed: false,
        a: { trips: [], rows: data.a, figures: noTrips() },
        b: data.b && { trips: [], rows: data.b, figures: noTrips() },
      },
    [data],
  );
  const onMap = () => {
    const store = useStore.getState();
    const at = data?.station;
    // The window folds to its title bar: open, it would cover the station on the map.
    store.set({
      simResults: { ...store.simResults, small: true },
      ...(at && at.lon !== null && at.lat !== null
        ? { fitBounds: [at.lon - 0.004, at.lat - 0.003, at.lon + 0.004, at.lat + 0.003] }
        : {}),
    });
    store.open({ kind: 'station', id: stop.id });
  };
  const view: GridView = way?.b ? wanted : 'a';

  return (
    <section className="how-full-line">
      <div className="how-full-head">
        <button className="button small-button" onClick={onBack}>
          ← All lines and stops
        </button>
        <strong>{stop.name}: how full vehicles leave</strong>
        <button
          className="button small-button"
          onClick={onMap}
          title="Fold the results away and show this station on the map"
        >
          Show on the map
        </button>
      </div>
      <HowFullMeasures run={run} where={`Leaving ${shortStop(stop.name)}`} stop={stop.id} />
      {placeholders && <p className="warn-text small">{placeholders}</p>}
      {detail.error ? (
        <p className="note">{detail.error}</p>
      ) : !data || !way ? (
        <p className="muted">Working it out ...</p>
      ) : data.lines.length === 0 ? (
        <p className="note">Nothing left this station with anyone aboard in these hours.</p>
      ) : (
        <>
          <StationQuarters data={data} compared={!!data.b} />
          <div className="how-full-controls">
            <strong className="small">
              Each line that leaves here ({fmt(data.lines.length)}), the most left behind first
            </strong>
            {way.b && (
              <div className="chips" role="group" aria-label="Which run is shown">
                {(
                  [
                    ['a', 'This run'],
                    ['b', 'Other run'],
                    ['both', 'Both'],
                    ['change', 'Change'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={view === id ? 'on' : ''}
                    aria-pressed={view === id}
                    onClick={() => setWanted(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <label className="results-pick small">
              <span className="muted">A column is</span>
              <select
                className="day-select"
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
              >
                <option value={900}>15 minutes</option>
                <option value={1800}>30 minutes</option>
                <option value={3600}>an hour</option>
              </select>
            </label>
            <label className="results-pick small">
              <span className="muted">A square shows</span>
              <select
                className="day-select"
                value={how}
                onChange={(e) => setHow(e.target.value as How)}
              >
                <option value="fullest">its fullest departure</option>
                <option value="together">all its departures together</option>
              </select>
            </label>
          </div>
          {view === 'change' ? <ChangeKey /> : <FullKey grid />}
          <HowFullGrid
            way={way}
            view={view}
            columns={width}
            how={how}
            names={{ a: run.name, b: way.b ? against : null }}
            label={`How full vehicles leave ${stop.name}, a row for each line`}
          />
        </>
      )}
    </section>
  );
}
