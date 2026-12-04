// The "How full" tab of the results window (BRD how-full-chart): every line by how full its trips
// get, the stations where vehicles leave fullest, and, for a line picked, its how-full grid.
import { useMemo, useState } from 'react';
import { useStore } from '../../app/store.ts';
import { Badge, fmt } from '../../shared/ui/parts.tsx';
import { lineName, placeholderNote, resultsUrl, useResults } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import { HowFullLine } from './HowFullLine.tsx';
import { HowFullMeasures } from './HowFullMeasures.tsx';
import { FullKey, StepBar, Was } from './HowFullParts.tsx';
import { HowFullStation } from './HowFullStation.tsx';
import { HowFullStops } from './HowFullStops.tsx';
import { percent, type FullLine, type FullLines } from './how-full.ts';
import './how-full.css';

type Sort = 'full' | 'change' | 'name';

export function HowFullTab({ run }: { run: SimRun }) {
  const state = useStore((s) => s.simResults);
  const runs = useStore((s) => s.simRuns);
  const set = useStore((s) => s.set);
  const lines = useResults<FullLines>(resultsUrl(run.id, 'how-full', state));
  // The run this one is set against, from the answer itself: the tab does not wait for the
  // Overview's figures about people, which take longer on a big run.
  const vs = lines.data?.vs ?? null;
  const against = vs === null ? null : (runs.find((r) => r.id === vs)?.name ?? 'the other run');
  const [sort, setSort] = useState<Sort>('full');
  const [find, setFind] = useState('');
  const compared = against !== null;
  const open = (lineId: number | null) =>
    set({ simResults: { ...useStore.getState().simResults, lineId }, highlightRouteId: lineId });

  const list = useMemo(() => {
    const wanted = find.trim().toLowerCase();
    const kept = (lines.data?.lines ?? []).filter(
      (l) => !wanted || `${l.shortName ?? ''} ${l.longName ?? ''}`.toLowerCase().includes(wanted),
    );
    const change = (l: FullLine) =>
      Math.abs(l.a.full - (l.b?.full ?? 0)) * 1000 + Math.abs((l.a.peak ?? 0) - (l.b?.peak ?? 0));
    const by: Record<Sort, (x: FullLine, y: FullLine) => number> = {
      full: (x, y) => y.a.full - x.a.full || (y.a.peak ?? 0) - (x.a.peak ?? 0),
      change: (x, y) => change(y) - change(x),
      name: (x, y) => lineName(x).localeCompare(lineName(y), 'en', { numeric: true }),
    };
    return kept.sort(by[sort]);
  }, [lines.data, sort, find]);

  if (lines.error) return <p className="note">{lines.error}</p>;
  if (!lines.data) return <p className="muted">Working it out ...</p>;
  const placeholders = placeholderNote(
    lines.data.capacity ??
      (run.capacities
        ? { trips: run.capacities.trips, placeholder: run.capacities.placeholderOrAssumed }
        : null),
  );
  const chosen =
    state.lineId !== null ? (lines.data.lines.find((l) => l.id === state.lineId) ?? null) : null;

  const station = chosen ? null : state.fullStop;

  return (
    <>
      {station && (
        <HowFullStation
          run={run}
          stop={station}
          against={against}
          placeholders={placeholders}
          onBack={() => set({ simResults: { ...useStore.getState().simResults, fullStop: null } })}
        />
      )}
      {chosen && (
        <HowFullLine
          run={run}
          line={chosen}
          against={against}
          placeholders={placeholders}
          onBack={() => open(null)}
        />
      )}
      {/* Kept while a grid is open, so the list is as it was left on the way back (FR-5). */}
      <div className="how-full-home" hidden={!!chosen || !!station}>
        <section className="how-full-all">
          <h3>Across the network</h3>
          <HowFullMeasures run={run} where="Across the network" />
        </section>
        <section className="how-full-lines">
          <h3>Lines, by how full their trips get</h3>
          <div className="results-filters">
            <input
              className="day-select grow"
              placeholder="Find a line"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a line"
            />
            <select
              className="day-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Order of the lines"
            >
              <option value="full">Fullest first</option>
              {compared && <option value="change">Biggest change first</option>}
              <option value="name">By name</option>
            </select>
          </div>
          <FullKey />
          {placeholders && <p className="warn-text small">{placeholders}</p>}
          {list.length === 0 ? (
            <p className="note">
              {lines.data.lines.length === 0
                ? 'Nobody rides anything in this part of the day.'
                : 'No line matches.'}
            </p>
          ) : (
            <table className="results-table how-full-table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th title="Each trip is counted by the fullest it gets. The bar is the share of the line's trips in each step.">
                    Trips by their fullest{compared ? ': this run, then the other run' : ''}
                  </th>
                  <th className="n">Trips full</th>
                  <th className="n">Fullest</th>
                  <th className="n">Left behind</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, 400).map((line) => (
                  <tr
                    key={line.id}
                    tabIndex={0}
                    onClick={() => open(line.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') open(line.id);
                    }}
                    title="Open this line's grid"
                  >
                    <td>
                      <Badge color={line.color ?? '667085'}>{lineName(line)}</Badge>
                      {line.isNew && <span className="tag tag-info">new</span>}
                    </td>
                    <td className="how-full-bars">
                      <StepBar steps={line.a} />
                      {line.b &&
                        (line.b.trips > 0 ? (
                          <StepBar steps={line.b} />
                        ) : (
                          <span className="muted small">not in the other run</span>
                        ))}
                    </td>
                    <td className={`n${line.a.full > 0 ? ' warn-text' : ''}`}>
                      <Was now={line.a.full} before={line.b?.trips ? line.b.full : null} />
                    </td>
                    <td className="n">
                      {line.a.peak === null ? '' : percent(line.a.peak)}
                      {line.b && line.b.peak !== null && line.b.peak !== line.a.peak && (
                        <span className="muted">, was {percent(line.b.peak)}</span>
                      )}
                    </td>
                    <td className="n">
                      <Was
                        now={line.a.leftBehind}
                        before={line.b?.trips ? line.b.leftBehind : null}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {list.length > 400 && (
            <p className="muted small">
              The first 400 of {fmt(list.length)} lines. Narrow the list by name to see the rest.
            </p>
          )}
        </section>
        <HowFullStops run={run} compared={compared} />
      </div>
    </>
  );
}
