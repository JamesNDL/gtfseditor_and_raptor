import { useEffect, useState } from 'react';
import { useStore } from '../app/store.ts';
import { startReshape } from '../editing/builder.ts';
import { moveChoices, startMoveTrips, type MoveChoices } from '../editing/move-trips.ts';
import type { TripDetail } from '../shared/api-client.ts';
import { fmt, shortStop } from '../shared/ui/parts.tsx';

/**
 * The "Stop pattern" row of a trip's edit tools: the stop pattern the trip runs, and the line's
 * other stop patterns of the same direction to move it to. Choosing one opens the summary of the
 * move; nothing changes until that is applied.
 */
export function TripStopPattern({ trip }: { trip: TripDetail }) {
  const scenarioId = useStore((s) => s.scenarioId);
  const version = useStore((s) => s.dataVersion);
  const busy = useStore((s) => s.editBusy);
  // What the server said for this trip as the timetable now stands, or why it could not say.
  const asked = `${trip.id}|${scenarioId}|${version}`;
  const [answer, setAnswer] = useState<{
    asked: string;
    choices: MoveChoices | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    moveChoices([trip.id], controller.signal).then(
      (choices) => setAnswer({ asked, choices, error: null }),
      (err) => {
        if (!controller.signal.aborted)
          setAnswer({
            asked,
            choices: null,
            error: err instanceof Error ? err.message : String(err),
          });
      },
    );
    return () => controller.abort();
  }, [trip.id, asked]);
  const choices = answer?.asked === asked ? answer.choices : null;
  const error = answer?.asked === asked ? answer.error : null;

  // The stops the trip really calls at: ones it runs through are not part of its stop pattern.
  const calls = trip.stopTimes.filter((s) => !(s.pickupType === 1 && s.dropOffType === 1));
  const now =
    calls.length >= 2
      ? `${shortStop(calls[0].name)} → ${shortStop(calls[calls.length - 1].name)}, ${calls.length} stops`
      : 'This trip';
  const offered = choices?.patterns.filter((p) => !p.current) ?? [];

  return (
    <>
      <div className="edit-row">
        <span className="muted small">Stop pattern</span>
        {offered.length > 0 ? (
          <select
            className="day-select grow-select"
            value=""
            disabled={busy}
            aria-label="Move this trip to another stop pattern of its line"
            title="Move this trip to another stop pattern of its line. A summary is shown first; nothing changes until you apply it."
            onChange={(e) => {
              if (e.target.value) startMoveTrips([trip.id], Number(e.target.value));
            }}
          >
            <option value="">{now} (now)</option>
            {offered.map((p) => (
              <option key={p.id} value={p.id}>
                Move to {shortStop(p.firstStop)} → {shortStop(p.lastStop)}, {p.stopCount} stops ·{' '}
                {fmt(p.tripCount)} trip{p.tripCount === 1 ? '' : 's'}
              </option>
            ))}
          </select>
        ) : (
          <span className="small">{now}</span>
        )}
      </div>
      <p className="muted small edit-hint">
        {error
          ? `The line's other stop patterns could not be loaded (${error}). `
          : choices && offered.length === 0
            ? 'This line runs no other stop pattern in this direction. '
            : ''}
        {trip.patternId !== null && (
          <button
            className="link-button"
            title="Open Change route on this trip's stop pattern, with only this trip ticked"
            onClick={() =>
              void startReshape(
                {
                  id: trip.routeId,
                  name: trip.routeShortName ?? trip.routeLongName ?? 'Line',
                  modeId: trip.modeId,
                  color: trip.color,
                },
                trip.patternId!,
                [trip.id],
              )
            }
          >
            {offered.length > 0 ? 'None of these: change the stops' : 'Change the stops'}
          </button>
        )}
      </p>
    </>
  );
}
