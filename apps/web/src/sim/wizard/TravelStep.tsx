// The Simulate wizard's third step, how people travel: the settings of a BAU run, and those of a
// scenario run.
import type { Choose, Remembered } from './remembered.ts';

/** Minutes on foot for a straight-line distance, at the router's pace and detour. */
const walkMinutes = (metres: number) => Math.round((metres * 1.3) / 1.03 / 60);

export function BauTravel({ c, choose }: { c: Remembered; choose: Choose }) {
  return (
    <div className="sim-settings">
      <label>
        <span>How far people will walk to another stop</span>
        <input
          type="range"
          min={0}
          max={2000}
          step={50}
          value={c.walkMetres}
          onChange={(e) => choose({ walkMetres: Number(e.target.value) })}
        />
        <b>
          {c.walkMetres} m
          {c.walkMetres ? `, about ${walkMinutes(c.walkMetres)} min` : ': nobody changes stop'}
        </b>
      </label>
      <label>
        <span>How much time one more change of vehicle must save</span>
        <input
          type="range"
          min={0}
          max={30}
          value={c.changeMin}
          onChange={(e) => choose({ changeMin: Number(e.target.value) })}
        />
        <b>{c.changeMin} min</b>
      </label>
      <label>
        <span>How much of the demand</span>
        <select
          className="day-select"
          value={c.share}
          onChange={(e) => choose({ share: Number(e.target.value) })}
        >
          <option value={1}>All of it</option>
          {[2, 5, 10].map((n) => (
            <option key={n} value={n}>
              1 journey in {n}, each standing for {n}
            </option>
          ))}
        </select>
        <b />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={c.schoolBuses}
          onChange={(e) => choose({ schoolBuses: e.target.checked })}
        />{' '}
        People may ride school buses
      </label>
      <Capacity on={c.capacity} set={(capacity) => choose({ capacity })} />
    </div>
  );
}

export function ScenarioTravel({ c, choose }: { c: Remembered; choose: Choose }) {
  return (
    <div className="sim-settings">
      <label>
        <span>How much better another stop must be before they change to it</span>
        <input
          type="range"
          min={0}
          max={30}
          value={c.thresholdMin}
          onChange={(e) => choose({ thresholdMin: Number(e.target.value) })}
        />
        <b>{c.thresholdMin} min, on top of how much better it already was on the day</b>
      </label>
      <label>
        <span>How much later they will accept arriving before they give up</span>
        <input
          type="range"
          min={10}
          max={180}
          step={5}
          disabled={c.giveUpMin === null}
          value={c.giveUpMin ?? 60}
          onChange={(e) => choose({ giveUpMin: Number(e.target.value) })}
        />
        <b>{c.giveUpMin === null ? 'no limit' : `${c.giveUpMin} min`}</b>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={c.giveUpMin === null}
          onChange={(e) => choose({ giveUpMin: e.target.checked ? null : 60 })}
        />{' '}
        No limit: nobody gives up
      </label>
      <Capacity on={c.capacity} set={(capacity) => choose({ capacity })} />
    </div>
  );
}

function Capacity({ on, set }: { on: boolean; set: (on: boolean) => void }) {
  return (
    <label
      className="check"
      title="Every run is planned with capacity off. With it on, a full vehicle leaves people behind and they plan again from where they stand. It can also be added afterwards without planning again."
    >
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> Capacity on: a
      full vehicle leaves people behind
    </label>
  );
}
