// The stops of one line in the results card: who got on and who got off at each stop, in the order
// the line calls at them and each direction apart, and the stations where the most changed.
import { useState } from 'react';
import { fmt } from '../../shared/ui/parts.tsx';
import { divergingColor, signed } from '../results.ts';
import { byDirection, stationTotals, type LineStop, type WayStops } from './line-stops.ts';

export function LineStops({ stops, compared }: { stops: LineStop[]; compared: boolean }) {
  const ways = byDirection(stops);
  const [chosen, setChosen] = useState(0);
  const way = ways.find((w) => w.direction === chosen) ?? ways[0];
  return (
    <>
      <h3>Getting on and off, stop by stop, whole day</h3>
      {!way ? (
        <p className="note">Nobody gets on or off.</p>
      ) : (
        <>
          {ways.length > 1 && (
            <div className="chips">
              {ways.map((w) => (
                <button
                  key={w.direction}
                  className={w === way ? 'on' : ''}
                  onClick={() => setChosen(w.direction)}
                  title={`${w.from} to ${w.to}`}
                >
                  To {w.to}
                </button>
              ))}
            </div>
          )}
          <OnAndOff way={way} compared={compared} />
        </>
      )}
      <h3>
        Stations on the line, both directions, {compared ? 'biggest change first' : 'busiest first'}
      </h3>
      <Along stops={stationTotals(stops)} compared={compared} />
    </>
  );
}

/** One direction: each stop in order, with a bar for getting on and a bar for getting off. */
function OnAndOff({ way, compared }: { way: WayStops; compared: boolean }) {
  const t = way.total;
  const bar = (now: number, before: number, off: boolean) => (
    <>
      <span className="results-bar-track">
        <i
          style={{
            width: `${(now / way.max) * 100}%`,
            background: off ? 'var(--muted)' : 'var(--series-1)',
          }}
        />
        {compared && <i className="before" style={{ width: `${(before / way.max) * 100}%` }} />}
      </span>
      <span className="results-bar-n">
        {fmt(now)}
        {compared && now !== before && (
          <span className="muted results-on-off-change"> {signed(now - before)}</span>
        )}
      </span>
    </>
  );
  return (
    <>
      <p className="muted small">
        {way.from} to {way.to}: {fmt(t.aOn)} get on and {fmt(t.aOff)} get off
        {compared ? ` (before: ${fmt(t.bOn)} on, ${fmt(t.bOff)} off)` : ''}. Stops are in the order
        the line calls at them.
        {compared ? ' The dashed outline is before; the small number is the change.' : ''}
      </p>
      <ul className="results-along results-on-off">
        <li className="results-on-off-head muted" aria-hidden="true">
          <span />
          <span>Getting on</span>
          <span />
          <span>Getting off</span>
          <span />
        </li>
        {way.stops.map((s) => (
          <li
            key={s.id}
            title={`${s.name}: ${fmt(s.aOn)} on and ${fmt(s.aOff)} off${compared ? ` now, ${fmt(s.bOn)} on and ${fmt(s.bOff)} off before` : ''}`}
          >
            <span className="results-bar-label ellipsis">{s.name}</span>
            {bar(s.aOn, s.bOn, false)}
            {bar(s.aOff, s.bOff, true)}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The stations where the most people get on or off, now against before. */
function Along({ stops, compared }: { stops: LineStop[]; compared: boolean }) {
  const used = stops.filter((s) => s.aOn + s.aOff + s.bOn + s.bOff > 0);
  if (!used.length) return <p className="note">Nobody gets on or off.</p>;
  const max = Math.max(1, ...used.map((s) => Math.max(s.aOn + s.aOff, s.bOn + s.bOff)));
  const size = (s: LineStop) =>
    (compared ? Math.abs(s.aOn + s.aOff - s.bOn - s.bOff) : 0) * 1e9 + s.aOn + s.aOff;
  const ordered = [...used].sort((x, y) => size(y) - size(x)).slice(0, 30);
  return (
    <ul className="results-along">
      {ordered.map((s) => {
        const now = s.aOn + s.aOff;
        const before = s.bOn + s.bOff;
        const d = now - before;
        return (
          <li
            key={s.id}
            title={`${s.name}: ${fmt(s.aOn)} on and ${fmt(s.aOff)} off${compared ? ` now, ${fmt(s.bOn)} on and ${fmt(s.bOff)} off before` : ''}`}
          >
            <span className="results-bar-label ellipsis">{s.name}</span>
            <span className="results-bar-track">
              <i style={{ width: `${(now / max) * 100}%`, background: 'var(--series-1)' }} />
              {compared && <i className="before" style={{ width: `${(before / max) * 100}%` }} />}
            </span>
            <span className="results-bar-n">
              {compared && d !== 0 ? (
                <>
                  <i
                    className="results-dot"
                    style={{ background: divergingColor(d / Math.max(now, before), 0) }}
                  />
                  {signed(d)}
                </>
              ) : (
                fmt(now)
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
