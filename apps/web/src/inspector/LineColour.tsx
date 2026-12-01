import { useEffect, useRef, useState } from 'react';
import { useStore } from '../app/store.ts';
import { refreshScenario } from '../scenarios/scenario-client.ts';

/**
 * A colour box for a line the scenario made (duplicated or drawn). Published lines keep their
 * colours, so this is not shown for them. Like a name, a colour is not an edit: undo does not
 * change it back.
 */
export function LineColour({ routeId, color }: { routeId: number; color: string }) {
  const scenarioId = useStore((s) => s.scenarioId);
  const box = useRef<HTMLInputElement>(null);
  // The colour being picked; null when the box shows the line's own.
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The picker reports every colour passed over as "input"; the browser's own "change" comes once,
  // when a colour is settled on, and only then is it saved. (React's onChange fires for both.)
  useEffect(() => {
    const input = box.current;
    if (!input || scenarioId === null) return;
    const save = async () => {
      const res = await fetch(`/api/scenarios/${scenarioId}/routes/${routeId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ color: input.value }),
      });
      if (res.ok) {
        setError(null);
        // The line list, the map and this panel all show the colour.
        await refreshScenario();
      } else {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'The colour could not be changed');
      }
      setPicked(null);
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
        value={picked ?? `#${color.toLowerCase()}`}
        onChange={(e) => setPicked(e.target.value)}
      />
      {error && <span className="error-text small">{error}</span>}
    </label>
  );
}
