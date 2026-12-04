// One line in the "How full" tab (BRD how-full-chart, part B): its how-full grid with the
// switches for direction, run, width of a column and what a square stands for.
import { type Columns, type How, type TripSteps } from '@gtfs-editor/core';
import { useState } from 'react';
import { useStore } from '../../app/store.ts';
import { Badge, fmt } from '../../shared/ui/parts.tsx';
import { lineName, resultsUrl, useResults } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import { HowFullGrid, type GridView } from './HowFullGrid.tsx';
import { HowFullMeasures } from './HowFullMeasures.tsx';
import { ChangeKey, FullKey } from './HowFullParts.tsx';
import { percent, type FullLine, type FullLineDetail } from './how-full.ts';

const WIDTHS: { value: string; label: string }[] = [
  { value: 'trip', label: 'every trip' },
  { value: '900', label: '15 minutes' },
  { value: '1800', label: '30 minutes' },
  { value: '3600', label: 'an hour' },
];

/** One line's grid, with its switches (part B). */
export function HowFullLine({
  run,
  line,
  against,
  placeholders,
  onBack,
}: {
  run: SimRun;
  line: FullLine;
  against: string | null;
  placeholders: string | null;
  onBack: () => void;
}) {
  const state = useStore((s) => s.simResults);
  const detail = useResults<FullLineDetail>(resultsUrl(run.id, `how-full/lines/${line.id}`, state));
  const [direction, setDirection] = useState<number | null>(null);
  const [wanted, setWanted] = useState<GridView>('a');
  const [width, setWidth] = useState('900');
  const [how, setHow] = useState<How>('fullest');

  const head = (
    <div className="how-full-head">
      <button className="button small-button" onClick={onBack}>
        ← All lines
      </button>
      <Badge color={line.color ?? '667085'}>{lineName(line)}</Badge>
      <strong>How full, stop by stop through the day</strong>
    </div>
  );
  // Asked of the server only when it is this line's answer: the last line's is kept while loading.
  const data = detail.data?.line.id === line.id ? detail.data : null;
  if (detail.error)
    return (
      <section className="how-full-line">
        {head}
        <p className="note">{detail.error}</p>
      </section>
    );
  if (!data)
    return (
      <section className="how-full-line">
        {head}
        <p className="muted">Working it out ...</p>
      </section>
    );
  const way = data.directions.find((d) => d.direction === direction) ?? data.directions[0];
  if (!way)
    return (
      <section className="how-full-line">
        {head}
        <p className="note">Nobody rode this line in this part of the day.</p>
      </section>
    );

  const view: GridView = way.b ? wanted : 'a';
  // Trips are not the same trips in two runs, so two runs are only ever set slot against slot:
  // asking for every trip shows one run, and asking for both runs goes back to slots of time.
  const twoRuns = (v: GridView) => v === 'both' || v === 'change';
  const columns: Columns = width === 'trip' && !twoRuns(view) ? 'trip' : Number(width) || 900;
  const pickView = (v: GridView) => {
    setWanted(v);
    if (twoRuns(v) && width === 'trip') setWidth('900');
  };
  const pickWidth = (w: string) => {
    setWidth(w);
    if (w === 'trip' && twoRuns(view)) setWanted('a');
  };
  const figures = (label: string, f: TripSteps) =>
    `${label}: ${fmt(f.trips)} trip${f.trips === 1 ? '' : 's'} with anyone aboard, ${fmt(f.full)} full or over, the fullest ${f.peak === null ? 'not known' : percent(f.peak)}, ${fmt(f.leftBehind)} left behind`;

  return (
    <section className="how-full-line">
      {head}
      <div className="how-full-controls">
        {data.directions.length > 1 && (
          <div className="chips" role="group" aria-label="Direction">
            {data.directions.map((d) => (
              <button
                key={d.direction}
                className={d === way ? 'on' : ''}
                aria-pressed={d === way}
                onClick={() => setDirection(d.direction)}
                title={`${d.from} to ${d.to}`}
              >
                To {d.to}
              </button>
            ))}
          </div>
        )}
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
                onClick={() => pickView(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <label className="results-pick small">
          <span className="muted">A column is</span>
          <select className="day-select" value={width} onChange={(e) => pickWidth(e.target.value)}>
            {WIDTHS.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        {columns !== 'trip' && (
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
        )}
      </div>
      <HowFullMeasures run={run} where={`On the ${lineName(line)}`} line={line.id} />
      <p className="muted small">
        {way.from} to {way.to}. {figures(against ? 'This run' : 'In all', way.a.figures)}
        {way.b ? `. ${figures('Other run', way.b.figures)}` : ''}.
      </p>
      {way.b && columns === 'trip' && (
        <p className="muted small">
          Every trip of {view === 'b' ? 'the other run' : 'this run'} alone. The two runs do not
          have the same trips, so Both and Change show columns of time.
        </p>
      )}
      {way.mixed && (
        <p className="muted small">
          Not every trip of this direction calls at every station, so a blank square can mean that
          nothing called there, not that nothing ran.
        </p>
      )}
      {placeholders && <p className="warn-text small">{placeholders}</p>}
      {view === 'change' ? <ChangeKey /> : <FullKey grid />}
      <HowFullGrid
        way={way}
        view={view}
        columns={columns}
        how={how}
        names={{ a: run.name, b: way.b ? against : null }}
      />
    </section>
  );
}
