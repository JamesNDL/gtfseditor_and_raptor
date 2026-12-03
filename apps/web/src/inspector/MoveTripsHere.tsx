import { formatSecs, pickTrips } from '@gtfs-editor/core';
import { useState } from 'react';
import { startMoveTrips } from '../editing/move-trips.ts';
import { useApi, type RouteDetail, type RouteTrip } from '../shared/api-client.ts';
import { fmt, shortStop } from '../shared/ui/parts.tsx';

type Pattern = RouteDetail['patterns'][number];

/** "06:30" as seconds since the start of the day, or null when the box is empty. */
const secsOf = (clock: string): number | null => {
  const [h, m] = clock.split(':').map(Number);
  return clock && Number.isFinite(h) && Number.isFinite(m) ? h * 3600 + m * 60 : null;
};

const EVERY = [1, 2, 3, 4, 5, 6];
const NTH = ['', 'trip', '2nd trip', '3rd trip', '4th trip', '5th trip', '6th trip'];
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];

/** Whether another stop pattern of the same direction has trips that could move to this one. */
export const canMoveTripsHere = (route: RouteDetail, to: Pattern) =>
  route.patterns.some((p) => p.id !== to.id && p.direction === to.direction && p.tripCount > 0);

/**
 * "Move trips here" on a stop pattern of the line panel: the line's other trips of the same
 * direction, under the stop pattern each runs now, to tick by hand or by a rule (every second
 * trip, between two times). "Next" opens the summary of the move.
 */
export function MoveTripsHere({
  route,
  to,
  onClose,
}: {
  route: RouteDetail;
  to: Pattern;
  onClose: () => void;
}) {
  const all = useApi<RouteTrip[]>(`/api/routes/${route.id}/trips`);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [every, setEvery] = useState(2);
  const [from, setFrom] = useState(1);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const rule = { every, from, startSecs: secsOf(start), endSecs: secsOf(end) };

  const others = (all.data ?? []).filter(
    (t) => t.direction === to.direction && t.patternId !== to.id,
  );
  // One group for each stop pattern, biggest first; trips in the order they leave.
  const groups = route.patterns
    .filter((p) => p.id !== to.id && p.direction === to.direction)
    .map((p) => ({
      pattern: p,
      trips: others
        .filter((t) => t.patternId === p.id)
        .sort((a, b) => a.startSecs - b.startSecs || a.id - b.id),
    }))
    .filter((g) => g.trips.length > 0);
  const here = `${shortStop(to.firstStop)} → ${shortStop(to.lastStop)}`;

  /** Replaces what is ticked in one group, leaving the other groups as they are. */
  const tickIn = (trips: RouteTrip[], ids: number[]) => {
    const next = new Set(ticked);
    for (const t of trips) next.delete(t.id);
    for (const id of ids) next.add(id);
    setTicked(next);
  };

  return (
    <div className="move-here" role="group" aria-label={`Move trips to ${here}`}>
      <strong>
        Move trips to {here}, {to.stopCount} stops
      </strong>
      <p className="muted small">
        Tick the trips that should run this stop pattern. The rule ticks trips in the group whose
        button is pressed.
      </p>
      <div className="which-trips-rule">
        Every
        <select
          className="day-select"
          aria-label="Every how many trips"
          value={every}
          onChange={(e) => {
            setEvery(Number(e.target.value));
            setFrom(1);
          }}
        >
          {EVERY.map((n) => (
            <option key={n} value={n}>
              {NTH[n]}
            </option>
          ))}
        </select>
        {every > 1 && (
          <>
            from the
            <select
              className="day-select"
              aria-label="Starting from which trip"
              value={from}
              onChange={(e) => setFrom(Number(e.target.value))}
            >
              {EVERY.slice(0, every).map((n) => (
                <option key={n} value={n}>
                  {ORDINAL[n]}
                </option>
              ))}
            </select>
          </>
        )}
        leaving between
        <input
          type="time"
          aria-label="Leaving from"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        and
        <input
          type="time"
          aria-label="Leaving until"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </div>

      {groups.map((g) => {
        const name = `${shortStop(g.pattern.firstStop)} → ${shortStop(g.pattern.lastStop)}, ${g.pattern.stopCount} stops`;
        const mine = g.trips.filter((t) => ticked.has(t.id)).length;
        return (
          <div key={g.pattern.id}>
            <h4>
              {name}{' '}
              <span className="muted">
                · {fmt(mine)} of {fmt(g.trips.length)} ticked
              </span>
            </h4>
            <div className="which-trips-rule">
              <button
                className="button small-button"
                title="Ticks the trips of this stop pattern the rule picks, and unticks its others. Leave the times empty for the whole day."
                aria-label={`Tick by the rule among the trips of ${name}`}
                onClick={() => tickIn(g.trips, pickTrips(g.trips, rule))}
              >
                Tick by the rule
              </button>
              <button
                className="button small-button"
                aria-label={`Tick all the trips of ${name}`}
                onClick={() =>
                  tickIn(
                    g.trips,
                    g.trips.map((t) => t.id),
                  )
                }
              >
                Tick all
              </button>
              <button
                className="button small-button"
                aria-label={`Tick none of the trips of ${name}`}
                onClick={() => tickIn(g.trips, [])}
              >
                Tick none
              </button>
            </div>
            <ul className="which-trips-list">
              {g.trips.map((t) => (
                <li key={t.id}>
                  <label className="timeline-check">
                    <input
                      type="checkbox"
                      checked={ticked.has(t.id)}
                      onChange={(e) => {
                        const next = new Set(ticked);
                        if (e.target.checked) next.add(t.id);
                        else next.delete(t.id);
                        setTicked(next);
                      }}
                    />
                    {formatSecs(t.startSecs)} to {formatSecs(t.endSecs)}
                    {t.vehicleDayLabel && <span className="muted"> · {t.vehicleDayLabel}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {all.error ? (
        <p className="error-text small">
          The trips could not be loaded, so none can be ticked: the editor's server did not answer (
          {all.error}).
        </p>
      ) : !all.data ? (
        <p className="muted small">Loading the trips ...</p>
      ) : (
        groups.length === 0 && (
          <p className="muted small">No other trips of this direction are left to move.</p>
        )
      )}

      <div className="edit-row">
        <button
          className="button small-button"
          disabled={ticked.size === 0}
          title="Shows what the move would do. Nothing changes until you apply it."
          onClick={() =>
            startMoveTrips(
              others.filter((t) => ticked.has(t.id)).map((t) => t.id),
              to.id,
            )
          }
        >
          Next
        </button>
        <button className="button small-button" onClick={onClose}>
          Close
        </button>
        <span className="muted small">
          {fmt(ticked.size)} trip{ticked.size === 1 ? '' : 's'} ticked
        </span>
      </div>
    </div>
  );
}
