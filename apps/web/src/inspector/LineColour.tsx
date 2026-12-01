import { useEffect, useRef, useState } from 'react';
import { useStore } from '../app/store.ts';
import { changeLine } from './line-change.ts';

/**
 * A colour box for a line the scenario made (duplicated or drawn). Published lines keep their
 * colours, so this is not shown for them. Like a name, a colour is not an edit: undo does not
 * change it back.
 */
export function LineColour({ routeId, color }: { routeId: number; color: string }) {
  const scenarioId = useStore((s) => s.scenarioId);
  const box = useRef<HTMLInputElement>(null);
  const own = `#${color.toLowerCase()}`;
  // The colour being picked or just saved, until the line read again shows it; null otherwise.
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = picked !== null && picked !== own ? picked : own;

  // The picker reports every colour passed over as "input"; the browser's own "change" comes once,
  // when a colour is settled on, and only then is it saved. (React's onChange fires for both.)
  useEffect(() => {
    const input = box.current;
    if (!input || scenarioId === null) return;
    const save = async () => {
      const problem = await changeLine(scenarioId, routeId, { color: input.value });
      setError(problem);
      // Not saved: the box goes back to the line's own colour. Saved: it keeps the new one, which
      // the line will carry once it has been read again.
      if (problem) setPicked(null);
    };
    const onSettled = () => void save();
    input.addEventListener('change', onSettled);
    return () => input.removeEventListener('change', onSettled);
  }, [scenarioId, routeId]);

  if (scenarioId === null) return null;
  return (
    <label
      className="line-colour"
      title="Change this line's colour. Undo does not change a colour back: pick the old one again instead."
    >
      Colour
      <input
        ref={box}
        type="color"
        aria-label="Colour of the line"
        value={shown}
        onChange={(e) => setPicked(e.target.value)}
      />
      {error && <span className="error-text small">{error}</span>}
    </label>
  );
}
