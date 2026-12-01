import { useState } from 'react';
import { LINE_NAME_LENGTH, MOST_OFFSET_MINS } from '@gtfs-editor/core';
import { useStore } from '../app/store.ts';
import { applyEdit } from '../scenarios/scenario-client.ts';

/**
 * "Duplicate line": copies the whole line, with every stop pattern and trip, as a separate new line
 * of the scenario, after asking for its name and how much earlier or later its trips run. The new
 * line is opened when it is made.
 */
export function DuplicateLineForm({ routeId, name }: { routeId: number; name: string }) {
  const busy = useStore((s) => s.editBusy);
  const open = useStore((s) => s.open);
  const [asking, setAsking] = useState(false);
  const [newName, setNewName] = useState('');
  const [offset, setOffset] = useState('0');

  if (!asking) {
    return (
      <button
        className="button"
        title="Copy this line, with every stop pattern and trip, as a new line you can change. This line stays as it is."
        onClick={() => {
          setNewName(`${name} copy`.slice(0, LINE_NAME_LENGTH));
          setOffset('0');
          setAsking(true);
        }}
      >
        Duplicate line
      </button>
    );
  }

  const offsetMins = Number(offset);
  const offsetOk =
    offset.trim() !== '' &&
    Number.isInteger(offsetMins) &&
    Math.abs(offsetMins) <= MOST_OFFSET_MINS;
  const ready = newName.trim() !== '' && offsetOk;
  return (
    <form
      className="duplicate-line"
      aria-label="Duplicate line"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready || busy) return;
        const made = await applyEdit({
          kind: 'duplicateLine',
          routeId,
          name: newName.trim(),
          offsetMins,
        });
        if (!made) return;
        setAsking(false);
        if (made.routeId) open({ kind: 'route', id: made.routeId });
      }}
    >
      <label>
        <span>Name of the new line</span>
        <input
          className="day-select"
          value={newName}
          maxLength={LINE_NAME_LENGTH}
          autoFocus
          onChange={(e) => setNewName(e.target.value)}
        />
      </label>
      <label title="Every copied trip runs this much later than its original. A minus number runs them earlier. 0 keeps the same times.">
        <span>Minutes later (minus for earlier)</span>
        <input
          className="day-select"
          type="number"
          step={1}
          min={-MOST_OFFSET_MINS}
          max={MOST_OFFSET_MINS}
          value={offset}
          onChange={(e) => setOffset(e.target.value)}
        />
      </label>
      {!offsetOk && (
        <p className="error-text small">
          Give whole minutes, from {MOST_OFFSET_MINS} earlier to {MOST_OFFSET_MINS} later.
        </p>
      )}
      <div className="actions">
        <button className="button" type="submit" disabled={!ready || busy}>
          {busy ? 'Duplicating ...' : 'Duplicate'}
        </button>
        <button className="button" type="button" onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
