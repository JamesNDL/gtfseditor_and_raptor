// The Simulate wizard's second step for a BAU run, second half: the area the run is bounded to,
// picked from the saved ones, taken from the map on screen or drawn on it.
import { useStore } from '../../app/store.ts';
import {
  mapView,
  send,
  type Coverage,
  type DemandSet,
  type SimArea,
  type SimBox,
} from '../sim-api.ts';
import type { Choose, Remembered } from './remembered.ts';

export function AreaChoice({
  c,
  choose,
  areas,
  setAreas,
  areaName,
  setAreaName,
  setError,
  box,
  coverage,
  chosenDemand,
  insideShare,
}: {
  c: Remembered;
  choose: Choose;
  areas: SimArea[];
  setAreas: (areas: SimArea[]) => void;
  areaName: string;
  setAreaName: (name: string) => void;
  setError: (error: string | null) => void;
  /** The area in use, or null for the whole network. */
  box: SimBox | null;
  coverage: Coverage | null;
  chosenDemand: DemandSet | null;
  /** The share of the journeys' ends that are inside the area. */
  insideShare: number;
}) {
  const set = useStore((s) => s.set);
  return (
    <>
      <h3>The area</h3>
      <div className="sim-row">
        <select
          className="day-select grow"
          value={String(c.area)}
          aria-label="Area of the run"
          onChange={(e) =>
            choose({
              area:
                e.target.value === 'all' || e.target.value === 'box'
                  ? e.target.value
                  : Number(e.target.value),
            })
          }
        >
          <option value="all">The whole network</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          <option value="box">A box of my own{c.box ? '' : ' (not drawn yet)'}</option>
        </select>
        <button
          className="button small-button"
          disabled={!mapView.bounds}
          onClick={() =>
            choose({ area: 'box', box: mapView.bounds && { ...mapView.bounds, name: null } })
          }
          title="Use the part of the map now on screen"
        >
          What is on screen
        </button>
        <button
          className="button small-button"
          onClick={() => set({ simDrawing: true })}
          title="Drag a box on the map"
        >
          Draw on the map
        </button>
      </div>
      {c.area === 'box' && c.box && (
        <div className="sim-row">
          <span className="muted small">
            {c.box.south.toFixed(3)}, {c.box.west.toFixed(3)} to {c.box.north.toFixed(3)},{' '}
            {c.box.east.toFixed(3)}
          </span>
          <input
            className="day-select grow"
            placeholder="Name it to save it"
            value={areaName}
            onChange={(e) => setAreaName(e.target.value)}
            aria-label="Name for this area"
          />
          <button
            className="button small-button"
            disabled={!areaName.trim()}
            onClick={() =>
              send<SimArea>('POST', '/api/sim-areas', {
                ...c.box,
                name: areaName.trim(),
              }).then(
                (made) => {
                  setAreas([...areas, made]);
                  choose({ area: made.id });
                  setAreaName('');
                },
                (e) => setError(e.message),
              )
            }
          >
            Save area
          </button>
        </div>
      )}
      <p className="muted small">
        {box
          ? 'Only journeys that start and end inside the area are run, on a timetable cut to it. Journeys across its edge are left out, so a local change looks smaller than it is.'
          : 'A whole-network run of a full day is long. For a local change, an area is the practical way to work.'}
        {coverage &&
          chosenDemand &&
          box &&
          ` ${Math.round(100 * insideShare)}% of these journeys' ends are inside it.`}
      </p>
    </>
  );
}
