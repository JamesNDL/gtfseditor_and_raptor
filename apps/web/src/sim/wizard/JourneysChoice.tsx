// The Simulate wizard's second step for a BAU run, first half: which set of journeys to run, with
// uploading, making up and managing sets, and what the chosen set holds.
import { fmt } from '../../shared/ui/parts.tsx';
import type { DemandSet, SimBox } from '../sim-api.ts';
import { demandLabel } from './demand-label.ts';
import { JourneySets } from './JourneySets.tsx';
import type { Choose } from './remembered.ts';
import type { Demand } from './use-demand.ts';

export function JourneysChoice({
  sets,
  chosenDemand,
  choose,
  box,
  busy,
}: {
  sets: Demand;
  chosenDemand: DemandSet | null;
  choose: Choose;
  /** The area chosen below, which made-up journeys stay inside. */
  box: SimBox | null;
  busy: string | null;
}) {
  const { demand, loadDemand, makeUp, setMakeUp, managing, setManaging, upload, generate } = sets;
  return (
    <>
      <h3>Who is travelling</h3>
      <div className="sim-row">
        <select
          className="day-select grow"
          value={chosenDemand?.id ?? ''}
          onChange={(e) => choose({ demandId: e.target.value ? Number(e.target.value) : null })}
          aria-label="Journeys to simulate"
        >
          <option value="">Choose a set of journeys</option>
          {demand.map((d) => (
            <option key={d.id} value={d.id} disabled={d.state !== 'ready'}>
              {demandLabel(d)}
            </option>
          ))}
        </select>
        <label
          className="button small-button"
          title="A CSV with user_id, start_time, origin_stop and destination_stop; it may be gzipped"
        >
          Upload a CSV
          <input
            type="file"
            accept=".csv,.gz"
            hidden
            onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
          />
        </label>
        <button
          className={`button small-button${managing ? ' on' : ''}`}
          aria-expanded={managing}
          title="Rename or delete sets of journeys, to keep this list short"
          onClick={() => setManaging(!managing)}
        >
          Manage
        </button>
      </div>
      {managing && <JourneySets sets={demand} onChanged={loadDemand} />}
      <div className="sim-row">
        <span className="muted small">or make some up:</span>
        <input
          className="day-select sim-number"
          value={makeUp.journeys}
          onChange={(e) => setMakeUp({ ...makeUp, journeys: e.target.value })}
          aria-label="How many journeys to make up"
        />
        <span className="muted small">journeys, seed</span>
        <input
          className="day-select sim-number"
          value={makeUp.seed}
          onChange={(e) => setMakeUp({ ...makeUp, seed: e.target.value })}
          aria-label="Seed"
        />
        <button
          className="button small-button"
          onClick={() => void generate(box)}
          title="Stop pairs picked by how much service each stop has, in the area chosen below. Says nothing about real travel."
        >
          Make up
        </button>
      </div>
      {busy && <p className="muted small">{busy}</p>}
      {demand
        .filter((d) => d.state === 'failed')
        .slice(0, 1)
        .map((d) => (
          <p key={d.id} className="error-text small">
            "{d.name}" could not be made: {d.error}
          </p>
        ))}
      {chosenDemand && (
        <div className="sim-report small">
          <div>
            {fmt(chosenDemand.rows)} journeys by {fmt(chosenDemand.users)} users, standing for{' '}
            {fmt(chosenDemand.people)} people
            {chosenDemand.madeUp ? ' (made up)' : ''}.
            {chosenDemand.report.busiestHour !== undefined &&
              ` Busiest hour ${String(chosenDemand.report.busiestHour).padStart(2, '0')}:00, ${fmt(chosenDemand.report.busiestHourPeople ?? 0)} people.`}
          </div>
          {(chosenDemand.report.rowsRefused ?? 0) > 0 && (
            <div className="warn-text">
              {fmt(chosenDemand.report.rowsRefused!)} of {fmt(chosenDemand.report.rowsRead ?? 0)}{' '}
              rows refused:{' '}
              {Object.entries(chosenDemand.report.refused ?? {})
                .map(([why, n]) => `${fmt(n)} with ${why}`)
                .join('; ')}
            </div>
          )}
          {(chosenDemand.report.warnings ?? []).map((warning) => (
            <div key={warning} className="warn-text">
              {warning}
            </div>
          ))}
          {chosenDemand.madeUp && (
            <div className="muted">
              Made-up journeys show how the simulator behaves, not how real travel would change.
              Every result of a run on them says so.
            </div>
          )}
        </div>
      )}
    </>
  );
}
