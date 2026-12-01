import { useState } from 'react';
import { LINE_NAME_LENGTH } from '@gtfs-editor/core';
import { useStore } from '../app/store.ts';
import { changeLine } from './line-change.ts';

/**
 * "Rename" for a line the scenario made (duplicated or drawn). Published lines keep their names,
 * so this is not shown for them. A name is not an edit: undo does not change it back.
 */
export function LineName({ routeId, name }: { routeId: number; name: string }) {
  const scenarioId = useStore((s) => s.scenarioId);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (scenarioId === null) return null;

  if (text === null) {
    return (
      <button
        className="link"
        title="Change this line's name. Undo does not change a name back: rename it again instead."
        onClick={() => setText(name)}
      >
        Rename
      </button>
    );
  }

  const save = async () => {
    const problem = await changeLine(scenarioId, routeId, { name: text.trim() });
    setError(problem);
    if (!problem) setText(null);
  };

  return (
    <form
      className="line-name"
      aria-label="Rename line"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) void save();
      }}
    >
      <input
        className="day-select"
        value={text}
        maxLength={LINE_NAME_LENGTH}
        aria-label="Name of the line"
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      <button className="button small-button" type="submit" disabled={!text.trim()}>
        Save
      </button>
      <button className="button small-button" type="button" onClick={() => setText(null)}>
        Cancel
      </button>
      {error && <span className="error-text small">{error}</span>}
    </form>
  );
}
