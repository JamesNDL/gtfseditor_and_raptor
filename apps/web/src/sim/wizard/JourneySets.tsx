import { useState } from 'react';
import { JOURNEY_SET_NAME_LENGTH } from '@gtfs-editor/core';
import { fmt } from '../../shared/ui/parts.tsx';
import { send, type DemandSet } from '../sim-api.ts';
import { addedOn, deletePath, deleteWarning } from './demand-label.ts';

/**
 * Every set of journeys, newest first, with "Rename" and "Delete" on each: the way to keep the
 * wizard's drop-down short. `onChanged` is called after a set is renamed or deleted.
 */
export function JourneySets({
  sets,
  onChanged,
}: {
  sets: DemandSet[];
  onChanged: () => Promise<unknown>;
}) {
  const [renaming, setRenaming] = useState<{ id: number; text: string } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (method: string, url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await send(method, url, body);
      setRenaming(null);
      setDeleting(null);
    } catch (err) {
      // The server's refusal ends with advice for someone calling the API; here it is one more press.
      setError(
        (err as Error).message.replace(
          / Add \?force=true.*$/,
          ' Press "Delete" again to go ahead.',
        ),
      );
    }
    // Read again either way: after a refusal the list may be what was out of date.
    await onChanged().catch(() => {});
    setBusy(false);
  };

  if (sets.length === 0) return <p className="muted small">No journeys have been added yet.</p>;
  return (
    <div className="journey-sets" role="group" aria-label="Sets of journeys">
      {error && <p className="error-text small">{error}</p>}
      <ul>
        {sets.map((d) => (
          <li key={d.id}>
            {renaming?.id === d.id ? (
              <form
                className="sim-row"
                aria-label={`Rename ${d.name}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renaming.text.trim() && !busy)
                    void change('PATCH', `/api/demand/${d.id}`, { name: renaming.text.trim() });
                }}
              >
                <input
                  className="day-select grow"
                  value={renaming.text}
                  maxLength={JOURNEY_SET_NAME_LENGTH}
                  aria-label="Name of the set of journeys"
                  autoFocus
                  onChange={(e) => setRenaming({ id: d.id, text: e.target.value })}
                  onKeyDown={(e) => {
                    // Escape leaves the name as it was; it must not close the whole wizard.
                    if (e.key !== 'Escape') return;
                    e.stopPropagation();
                    e.nativeEvent.stopImmediatePropagation();
                    setRenaming(null);
                  }}
                />
                <button
                  className="button small-button"
                  type="submit"
                  disabled={!renaming.text.trim() || busy}
                >
                  Save
                </button>
                <button
                  className="button small-button"
                  type="button"
                  onClick={() => setRenaming(null)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="journey-set">
                <div className="grow">
                  <div>{d.name}</div>
                  <div className="muted small">
                    {d.state === 'ready'
                      ? `${fmt(d.rows)} journeys`
                      : d.state === 'failed'
                        ? 'failed'
                        : 'being made ...'}
                    {' · '}
                    {d.madeUp ? 'made up' : 'uploaded'} {addedOn(d.createdAt)}
                    {d.madeBy ? ` by ${d.madeBy}` : ''}
                    {' · '}
                    {d.runs === 0 ? 'no runs' : `${fmt(d.runs)} run${d.runs === 1 ? '' : 's'}`}
                  </div>
                </div>
                <button
                  className="button small-button"
                  aria-label={`Rename ${d.name}`}
                  onClick={() => {
                    setDeleting(null);
                    setRenaming({ id: d.id, text: d.name });
                  }}
                >
                  Rename
                </button>
                <button
                  className="button small-button"
                  aria-label={`Delete ${d.name}`}
                  disabled={d.state === 'generating' || d.state === 'checking'}
                  title={
                    d.state === 'generating' || d.state === 'checking'
                      ? 'Wait until the set has been made'
                      : undefined
                  }
                  onClick={() => {
                    setRenaming(null);
                    setDeleting(d.id);
                  }}
                >
                  Delete
                </button>
              </div>
            )}
            {deleting === d.id && (
              <div className="sim-row journey-set-confirm" role="alert">
                <span className="small grow">{deleteWarning(d.runs)}</span>
                <button
                  className="button small-button danger"
                  disabled={busy}
                  onClick={() => void change('DELETE', deletePath(d))}
                >
                  {busy ? 'Deleting ...' : 'Delete'}
                </button>
                <button className="button small-button" onClick={() => setDeleting(null)}>
                  Keep
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
