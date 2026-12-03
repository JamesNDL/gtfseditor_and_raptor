import { useState } from 'react';
import { useStore } from '../app/store.ts';
import { startReshape } from '../editing/builder.ts';
import { applyEdit } from '../scenarios/scenario-client.ts';
import type { RouteDetail } from '../shared/api-client.ts';
import { fmt, shortStop } from '../shared/ui/parts.tsx';
import { canMoveTripsHere, MoveTripsHere } from './MoveTripsHere.tsx';

/**
 * A line's stop patterns. While editing, a row opens its stop pattern in Change route, "Copy"
 * opens it there to make a copy for some of its trips, "Move trips here" lists the line's other
 * trips of that direction to move onto it, and "Delete" takes the stop pattern's trips out of the
 * scenario after asking.
 */
export function StopPatternList({ route, editing }: { route: RouteDetail; editing: boolean }) {
  const busy = useStore((s) => s.editBusy);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [movingTo, setMovingTo] = useState<number | null>(null);
  const line = {
    id: route.id,
    name: route.shortName ?? route.longName ?? 'Line',
    modeId: route.modeId,
    color: route.color,
  };

  // Spans, not divs, inside the row: while editing the row is a button, which may only hold text
  // and spans.
  return (
    <ul className={`rows${editing ? ' clickable' : ''}`}>
      {route.patterns.map((p) => {
        const label = `${shortStop(p.firstStop)} → ${shortStop(p.lastStop)}`;
        const about = (
          <>
            <span className="grow stop-pattern-text">
              <span className="ellipsis">{label}</span>
              <span className="muted">
                {p.stopCount} stops{p.headsign ? ` · to ${p.headsign}` : ''}
              </span>
            </span>
            <span className="row-end">{fmt(p.tripCount)} trips</span>
          </>
        );
        if (!editing) {
          return (
            <li key={p.id} className="row">
              {about}
            </li>
          );
        }
        return (
          <li key={p.id}>
            <div className="stop-pattern">
              <button
                className="row"
                title="Change this stop pattern's stops: add, remove, move or replace them"
                onClick={() => void startReshape(line, p.id)}
              >
                {about}
              </button>
              {deleting === p.id ? (
                <span className="stop-pattern-delete">
                  <button
                    className="button small-button danger"
                    disabled={busy}
                    title="Takes these trips out of the scenario. Ctrl+Z brings them back."
                    onClick={async () => {
                      await applyEdit({ kind: 'deletePattern', patternId: p.id });
                      setDeleting(null);
                    }}
                  >
                    Delete {fmt(p.tripCount)} trip{p.tripCount === 1 ? '' : 's'}
                  </button>
                  <button className="button small-button" onClick={() => setDeleting(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <>
                  <button
                    className="skip-button always"
                    title="Make a copy of this stop pattern for some of its trips: change the copy's stops, then tick the trips that run it"
                    aria-label={`Copy the stop pattern ${label}`}
                    onClick={() => void startReshape(line, p.id, true)}
                  >
                    Copy
                  </button>
                  {canMoveTripsHere(route, p) && (
                    <button
                      className={`skip-button always${movingTo === p.id ? ' on' : ''}`}
                      title="Move other trips of this line onto this stop pattern: tick them, then see what the move would do"
                      aria-label={`Move trips to the stop pattern ${label}`}
                      aria-expanded={movingTo === p.id}
                      onClick={() => setMovingTo(movingTo === p.id ? null : p.id)}
                    >
                      Move trips here
                    </button>
                  )}
                  <button
                    className="skip-button always"
                    title="Take this stop pattern and its trips out of the scenario"
                    aria-label={`Delete the stop pattern ${label}`}
                    onClick={() => setDeleting(p.id)}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
            {movingTo === p.id && (
              <MoveTripsHere route={route} to={p} onClose={() => setMovingTo(null)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
