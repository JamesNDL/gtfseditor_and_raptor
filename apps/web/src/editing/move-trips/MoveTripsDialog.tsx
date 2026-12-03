import { formatSecs } from '@gtfs-editor/core';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../app/store.ts';
import { applyEdit } from '../../scenarios/scenario-client.ts';
import { fmt } from '../../shared/ui/parts.tsx';
import { moveChoices, movePreview, type MoveChoices, type MovePreview } from '../move-trips.ts';
import './move-trips.css';

/** Above this many trips the summary gives the range of the change, not a line for each trip. */
const LIST_UP_TO = 10;

const trips = (n: number) => `${fmt(n)} trip${n === 1 ? '' : 's'}`;

/** "11 min shorter", "4 min longer" or "the same time". */
const change = (secs: number) => {
  const mins = Math.round(Math.abs(secs) / 60);
  return mins === 0 ? 'the same time' : `${mins} min ${secs > 0 ? 'longer' : 'shorter'}`;
};

type Row = MovePreview['trips'][number];
// Worked out from the minutes shown, so that "07:42 to 08:32 becomes 07:42 to 08:21" always says
// "11 min shorter": the seconds behind the two would sometimes round the other way.
const mins = (secs: number) => Math.floor(secs / 60);
const longer = (t: Row) =>
  (mins(t.newEndSecs) - mins(t.newStartSecs) - (mins(t.endSecs) - mins(t.startSecs))) * 60;

/** How the running time of some trips changes: one figure, or the least and the most. */
function rangeOf(rows: Row[]): string {
  const all = rows.map(longer);
  const least = Math.min(...all);
  const most = Math.max(...all);
  if (Math.round(least / 60) === Math.round(most / 60)) return change(least);
  if (least < 0 && most <= 0)
    return `${Math.round(-most / 60)} to ${Math.round(-least / 60)} min shorter`;
  if (least >= 0) return `${Math.round(least / 60)} to ${Math.round(most / 60)} min longer`;
  return `from ${change(least)} to ${change(most)}`;
}

/** One trip, as it is and as it would be. */
function TripRow({ t }: { t: Row }) {
  const moved = t.newStartSecs !== t.startSecs;
  return (
    <li>
      <span>
        {formatSecs(t.startSecs)} to {formatSecs(t.endSecs)}
      </span>
      <span className="muted"> becomes </span>
      <span>
        {formatSecs(t.newStartSecs)} to {formatSecs(t.newEndSecs)}
      </span>
      <span className="muted">
        {' '}
        · runs {change(longer(t))}
        {moved ? ` · leaves ${formatSecs(t.newStartSecs)}, not ${formatSecs(t.startSecs)}` : ''}
      </span>
    </li>
  );
}

/**
 * The summary shown before trips are moved to another stop pattern of their line: which stop
 * pattern, what it does to each trip's times and stops, and the clashes it would make. Nothing
 * changes until "Apply"; the figures come from the server making the move and undoing it again.
 */
export function MoveTripsDialog() {
  const move = useStore((s) => s.moveTrips);
  // A new set of trips is a fresh start: nothing carries over from the last summary.
  return move ? <Summary key={move.tripIds.join(',')} move={move} /> : null;
}

/** What the server said about one request: the summary, or why there is none. */
interface Answer {
  request: string;
  patternId: number;
  preview: MovePreview | null;
  hint: string | null;
}

function Summary({ move }: { move: { tripIds: number[]; patternId: number | null } }) {
  const busy = useStore((s) => s.editBusy);
  const editError = useStore((s) => s.editError);
  const confirming = useStore((s) => s.editConfirm !== null);
  const set = useStore((s) => s.set);
  const [choices, setChoices] = useState<MoveChoices | null>(null);
  const [choicesError, setChoicesError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [withNext, setWithNext] = useState(false);
  const [replan, setReplan] = useState(false);

  const tripKey = move.tripIds.join(',');
  const patternId = move.patternId;
  const close = () => set({ moveTrips: null });

  // Which stop patterns these trips can move to.
  useEffect(() => {
    const controller = new AbortController();
    moveChoices(tripKey.split(',').map(Number), controller.signal).then(setChoices, (err) => {
      if (!controller.signal.aborted)
        setChoicesError(err instanceof Error ? err.message : String(err));
    });
    return () => controller.abort();
  }, [tripKey]);

  // What the move would do, once a stop pattern is chosen.
  const request = patternId === null ? null : `${patternId}|${withNext}|${replan}`;
  useEffect(() => {
    if (request === null || patternId === null) return;
    const controller = new AbortController();
    movePreview(
      { patternId, tripIds: tripKey.split(',').map(Number), withNext, replan },
      controller.signal,
    ).then(
      (preview) => setAnswer({ request, patternId, preview, hint: null }),
      (err) => {
        if (!controller.signal.aborted)
          setAnswer({
            request,
            patternId,
            preview: null,
            hint: err instanceof Error ? err.message : String(err),
          });
      },
    );
    return () => controller.abort();
  }, [tripKey, request, patternId, withNext, replan]);

  // The keyboard starts inside the summary, and goes back to where it was when the summary closes.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    return () => before?.focus?.();
  }, []);

  // Esc cancels, unless the question about adding vehicles is on top.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !useStore.getState().editConfirm && !useStore.getState().editBusy)
        useStore.getState().set({ moveTrips: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // While a tick box is being worked out again, the last summary for this stop pattern stays up.
  const working = request !== null && answer?.request !== request;
  const preview = answer && answer.patternId === patternId ? answer.preview : null;
  const hint = choicesError ?? (answer && answer.request === request ? answer.hint : null);

  const bothWays = (choices?.directions.length ?? 0) > 1;
  const offered = choices?.patterns.filter((p) => !p.current) ?? [];
  const mine = preview?.trips.filter((t) => !t.next) ?? [];
  const after = preview?.trips.filter((t) => t.next) ?? [];
  const chosen = choices?.patterns.find((p) => p.id === patternId);

  /** Keeps only the trips of one direction, here and among the trips picked on the trip diagram. */
  const keep = (tripIds: number[]) => {
    const kept = new Set(tripIds);
    const picked = useStore.getState().pickedTripIds;
    set({
      moveTrips: { tripIds, patternId: null },
      ...(picked.length && { pickedTripIds: picked.filter((id) => kept.has(id)) }),
    });
  };

  const apply = async () => {
    if (patternId === null) return;
    const done = await applyEdit({
      kind: 'moveTrips',
      patternId,
      tripIds: move.tripIds,
      withNext,
      replan,
    });
    if (done) set({ moveTrips: null, pickedTripIds: [] });
  };

  return (
    <div className="fleet-backdrop" onClick={() => !busy && close()}>
      <section
        ref={panel}
        tabIndex={-1}
        className="panel move-trips"
        role="dialog"
        aria-modal="true"
        aria-label="Move trips to another stop pattern"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>
          Move {trips(preview ? mine.length : move.tripIds.length)} to{' '}
          {chosen ? chosen.label : 'another stop pattern'}
        </h2>

        {bothWays && choices && (
          <div className="move-trips-part">
            <p>
              These trips run in both directions, and a trip can only move to a stop pattern of its
              own direction. Keep one direction:
            </p>
            <div className="move-trips-buttons start">
              {choices.directions.map((d) => (
                <button
                  key={String(d.direction)}
                  className="button small-button"
                  onClick={() => keep(d.tripIds)}
                >
                  Keep the {fmt(d.tripIds.length)} {d.headsign ? `to ${d.headsign}` : 'this way'}
                </button>
              ))}
            </div>
          </div>
        )}

        {choices && !bothWays && offered.length === 0 && (
          <p className="note">
            This line runs no other stop pattern in this direction that{' '}
            {move.tripIds.length === 1 ? 'this trip' : 'these trips'} can move to. To give{' '}
            {move.tripIds.length === 1 ? 'it' : 'them'} different stops, use Change route on the
            line.
          </p>
        )}

        {choices && !bothWays && offered.length > 0 && (
          <label className="move-trips-part move-trips-choice">
            <span className="muted small">Stop pattern</span>
            <select
              className="day-select"
              value={patternId ?? ''}
              disabled={busy}
              autoFocus={patternId === null}
              onChange={(e) =>
                set({
                  moveTrips: {
                    tripIds: move.tripIds,
                    patternId: e.target.value ? Number(e.target.value) : null,
                  },
                })
              }
            >
              <option value="">Choose one ...</option>
              {choices.patterns.map((p) => (
                <option key={p.id} value={p.id} disabled={p.current}>
                  {p.label} · {trips(p.tripCount)}
                  {p.current ? ' · runs it now' : ''}
                </option>
              ))}
            </select>
          </label>
        )}

        {!choices && !hint && <p className="muted">Loading the stop patterns ...</p>}
        {working && <p className="muted">Working out what this would do ...</p>}

        {preview && (
          <div className={`move-trips-summary${working ? ' working' : ''}`} aria-busy={working}>
            <div className="move-trips-part">
              <h3>
                {trips(mine.length)} {mine.length === 1 ? 'moves' : 'move'}
                {mine.length > LIST_UP_TO ? `: each runs ${rangeOf(mine)}` : ''}
              </h3>
              {preview.already > 0 && (
                <p className="muted small">
                  {trips(preview.already)} already {preview.already === 1 ? 'runs' : 'run'} these
                  stops and {preview.already === 1 ? 'stays as it is' : 'stay as they are'}.
                </p>
              )}
              {mine.length <= LIST_UP_TO && (
                <ul className="move-trips-list">
                  {mine.map((t) => (
                    <TripRow key={t.id} t={t} />
                  ))}
                </ul>
              )}
              {mine.length > LIST_UP_TO && (
                <p className="muted small">
                  The first leaves at {formatSecs(mine[0].startSecs)} and the last at{' '}
                  {formatSecs(mine[mine.length - 1].startSecs)}.
                </p>
              )}
            </div>

            <div className="move-trips-part">
              {preview.groups.map((g, i) => (
                <div key={i} className="small">
                  {preview.groups.length > 1 && <strong>{trips(g.trips)}: </strong>}
                  {g.added.length > 0 && (
                    <span>
                      {g.added.length === 1 ? 'Gains a stop' : `Gains ${g.added.length} stops`}:{' '}
                      {g.added.join(', ')}.{' '}
                    </span>
                  )}
                  {g.removed.length > 0 && (
                    <span>
                      No longer{' '}
                      {preview.groups.length > 1 ? 'call' : mine.length === 1 ? 'calls' : 'call'} at{' '}
                      {g.removed.length === 1 ? 'one stop' : `${g.removed.length} stops`}:{' '}
                      {g.removed.join(', ')}.
                    </span>
                  )}
                  {g.replatformed.length > 0 && (
                    <span> Another platform at {g.replatformed.join(', ')}.</span>
                  )}
                </div>
              ))}
            </div>

            <div className="move-trips-part">
              <label className="timeline-check">
                <input
                  type="checkbox"
                  checked={withNext}
                  disabled={busy}
                  onChange={(e) => setWithNext(e.target.checked)}
                />
                Also move the trip each of these vehicles runs next
              </label>
              {preview.next && (
                <div className="move-trips-indent small">
                  {preview.next.moved > 0 && preview.next.pattern && (
                    <p>
                      {trips(preview.next.moved)} run next{' '}
                      {preview.next.moved === 1 ? 'moves' : 'move'} to {preview.next.pattern.label}
                      {after.length > 0
                        ? `: ${after.length === 1 ? 'it runs' : 'each runs'} ${rangeOf(after)}`
                        : ''}
                      .
                    </p>
                  )}
                  {preview.next.moved === 0 && preview.next.left.length === 0 && (
                    <p className="muted">
                      None of these vehicles runs another trip of this line afterwards that would
                      change.
                    </p>
                  )}
                  {preview.next.left.length > 0 && (
                    <>
                      <p>
                        {trips(preview.next.left.length)} run next{' '}
                        {preview.next.left.length === 1 ? 'stays as it is' : 'stay as they are'}:
                      </p>
                      <ul className="move-trips-list">
                        {preview.next.left.slice(0, LIST_UP_TO).map((t) => (
                          <li key={t.id}>
                            The {formatSecs(t.startSecs)} trip: {t.reason}
                          </li>
                        ))}
                        {preview.next.left.length > LIST_UP_TO && (
                          <li className="muted">
                            and {fmt(preview.next.left.length - LIST_UP_TO)} more
                          </li>
                        )}
                      </ul>
                    </>
                  )}
                </div>
              )}
              <label className="timeline-check">
                <input
                  type="checkbox"
                  checked={replan}
                  disabled={busy}
                  onChange={(e) => setReplan(e.target.checked)}
                />
                Work out the line's vehicles again, so that none leaves before it arrives
              </label>
              {replan && (
                <p className="move-trips-indent muted small">
                  Every trip of the line is put on a vehicle afresh
                  {preview.vehiclesAdded > 0
                    ? `, on ${fmt(preview.vehiclesAdded)} vehicle${preview.vehiclesAdded === 1 ? '' : 's'} in all`
                    : ''}
                  .
                </p>
              )}
            </div>

            <div className="move-trips-part">
              {preview.clashCount === 0 ? (
                <p className="muted">No new clashes.</p>
              ) : (
                <>
                  <h3 className="move-trips-warn">
                    This would make {fmt(preview.clashCount)}
                    {preview.clashesCapped ? ' or more' : ''} new clash
                    {preview.clashCount === 1 ? '' : 'es'}
                  </h3>
                  <ul className="move-trips-list">
                    {preview.clashes.map((c, i) => (
                      <li key={i}>
                        <strong>{c.title}</strong>
                        <span className="muted"> · {c.detail}</span>
                      </li>
                    ))}
                    {preview.clashCount > preview.clashes.length && (
                      <li className="muted">
                        and {fmt(preview.clashCount - preview.clashes.length)} more
                      </li>
                    )}
                  </ul>
                  <p className="muted small">
                    A clash does not stop the move. Each is listed with a fix under Scenario
                    afterwards.
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {hint && <p className="error-text">{hint}</p>}
        {editError && !confirming && <p className="error-text">Not moved: {editError}</p>}

        <p className="muted small">Nothing has been changed yet. Ctrl+Z takes a move back.</p>
        <div className="move-trips-buttons">
          <button className="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            className="button confirm-go"
            disabled={busy || working || !preview || patternId === null}
            onClick={() => void apply()}
          >
            {busy ? 'Moving ...' : `Apply`}
          </button>
        </div>
      </section>
    </div>
  );
}
