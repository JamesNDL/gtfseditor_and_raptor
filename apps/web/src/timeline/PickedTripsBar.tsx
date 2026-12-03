import { useStore } from '../app/store.ts';
import { startMoveTrips } from '../editing/move-trips.ts';
import { fmt } from '../shared/ui/parts.tsx';

/**
 * Shown on the trip diagram while trips are picked (Ctrl+click, or Shift and drag a box): how
 * many, a way to move them to another stop pattern, and a way to let them go.
 */
export function PickedTripsBar() {
  const picked = useStore((s) => s.pickedTripIds);
  const set = useStore((s) => s.set);
  if (!picked.length) return null;
  return (
    <div className="picked-bar" role="toolbar" aria-label="Picked trips">
      <strong aria-live="polite">
        {fmt(picked.length)} trip{picked.length === 1 ? '' : 's'} picked
      </strong>
      <button
        className="button small-button"
        title="Move the picked trips to another stop pattern of their line. A summary is shown first."
        onClick={() => startMoveTrips(picked)}
      >
        Stop pattern ...
      </button>
      <button
        className="button small-button"
        title="Let go of the picked trips (Esc)"
        onClick={() => set({ pickedTripIds: [] })}
      >
        Clear
      </button>
    </div>
  );
}
