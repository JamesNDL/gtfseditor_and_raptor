import { useState } from 'react';
import { formatSecs, pickTrips } from '@gtfs-editor/core';
import { useApi, type RouteTrip } from '../../shared/api-client.ts';
import { fmt } from '../../shared/ui/parts.tsx';

/** "06:30" as seconds since the start of the day, or null when the box is empty. */
const secsOf = (clock: string): number | null => {
  const [h, m] = clock.split(':').map(Number);
  return clock && Number.isFinite(h) && Number.isFinite(m) ? h * 3600 + m * 60 : null;
};

const EVERY = [1, 2, 3, 4, 5, 6];
const NTH = ['', 'trip', '2nd trip', '3rd trip', '4th trip', '5th trip', '6th trip'];
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];

/**
 * Which trips of the stop pattern the change is for: all of them, or only the ones ticked. A rule
 * (every second trip, between two times) ticks boxes; it is not remembered after that.
 */
export function WhichTrips({
  routeId,
  patternId,
  tripIds,
  onChange,
}: {
  routeId: number;
  patternId: number;
  /** The ticked trips, or null for every trip. */
  tripIds: number[] | null;
  onChange: (tripIds: number[] | null) => void;
}) {
  const all = useApi<RouteTrip[]>(`/api/routes/${routeId}/trips`);
  const [every, setEvery] = useState(2);
  const [from, setFrom] = useState(1);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const trips = (all.data ?? []).filter((t) => t.patternId === patternId);
  const ticked = new Set(tripIds ?? []);
  const rule = { every, from, startSecs: secsOf(start), endSecs: secsOf(end) };

  return (
    <section>
      <h3>Which trips change</h3>
      <label className="timeline-check">
        <input type="radio" name="which-trips" checked={!tripIds} onChange={() => onChange(null)} />
        All {fmt(trips.length)} trips of this stop pattern
      </label>
      <label className="timeline-check">
        <input type="radio" name="which-trips" checked={!!tripIds} onChange={() => onChange([])} />
        Only some: the rest stay as they are
      </label>
      {tripIds && (
        <div className="which-trips">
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
          </div>
          <div className="which-trips-rule">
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
          <div className="which-trips-rule">
            <button
              className="button small-button"
              disabled={!trips.length}
              title="Ticks the trips the rule picks, and unticks the rest. Leave the times empty for the whole day."
              onClick={() => onChange(pickTrips(trips, rule))}
            >
              Tick these
            </button>
            <button className="button small-button" onClick={() => onChange([])}>
              Tick none
            </button>
            <span className="muted">
              {fmt(ticked.size)} of {fmt(trips.length)} ticked
            </span>
          </div>
          <ul className="which-trips-list">
            {trips.map((t) => (
              <li key={t.id}>
                <label className="timeline-check">
                  <input
                    type="checkbox"
                    checked={ticked.has(t.id)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked
                          ? [...ticked, t.id]
                          : [...ticked].filter((id) => id !== t.id),
                      )
                    }
                  />
                  {formatSecs(t.startSecs)} to {formatSecs(t.endSecs)}
                  {t.vehicleDayLabel && <span className="muted"> · {t.vehicleDayLabel}</span>}
                </label>
              </li>
            ))}
          </ul>
          {all.error ? (
            <p className="error-text small">
              The trips could not be loaded, so none can be ticked: the editor's server did not
              answer ({all.error}).
            </p>
          ) : (
            !all.data && <p className="muted small">Loading the trips ...</p>
          )}
        </div>
      )}
    </section>
  );
}
