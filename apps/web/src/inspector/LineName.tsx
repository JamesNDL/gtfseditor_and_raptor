import { useState } from 'react';
import { useStore } from '../app/store.ts';
import { refreshScenario } from '../scenarios/scenario-client.ts';

const NAME_LENGTH = 40;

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
    const res = await fetch(`/api/scenarios/${scenarioId}/routes/${routeId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: text.trim() }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'The name could not be changed');
      return;
    }
    setText(null);
    setError(null);
    // The line list, the map's labels and this panel all show the name.
    await refreshScenario();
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
        maxLength={NAME_LENGTH}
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
