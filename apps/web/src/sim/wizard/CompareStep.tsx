// The Simulate wizard's second step for a scenario run: the BAU run it is measured against, and
// what is taken from that run so that the two can be compared.
import type { SimRun } from '../sim-api.ts';
import type { Choose } from './remembered.ts';

export function CompareStep({
  bauRuns,
  bau,
  choose,
  setKind,
}: {
  /** The BAU runs a scenario run may be measured against. */
  bauRuns: SimRun[];
  bau: SimRun | null;
  choose: Choose;
  setKind: (kind: 'bau' | 'scenario') => void;
}) {
  return (
    <>
      <h3>Compare with</h3>
      {bauRuns.length === 0 ? (
        <>
          <p className="note">There is no BAU run of this published day to measure against.</p>
          <button className="button" onClick={() => setKind('bau')}>
            Make a BAU run first
          </button>
        </>
      ) : (
        <>
          <select
            className="day-select"
            value={bau?.id ?? ''}
            onChange={(e) => choose({ bauRunId: Number(e.target.value) })}
            aria-label="BAU run to compare with"
          >
            {bauRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.demandSetName ?? 'journeys removed'} ·{' '}
                {r.area ? (r.area.name ?? 'a box') : 'whole network'} ·{' '}
                {new Date(r.createdAt).toLocaleDateString('en-AU')}
              </option>
            ))}
          </select>
          {bau && (
            <div className="sim-report small">
              <div>Taken from that run, so that the two can be compared:</div>
              <ul>
                <li>The journeys: {bau.demandSetName ?? 'a set since removed'}</li>
                <li>The area: {bau.area ? (bau.area.name ?? 'a box') : 'the whole network'}</li>
                <li>Walk to another stop: {String(bau.settings.walkMetres ?? 500)} m</li>
                <li>
                  A change of vehicle must save:{' '}
                  {Number(bau.settings.changePenaltySecs ?? 600) / 60} minutes
                </li>
                <li>
                  School buses: {bau.settings.schoolBuses ? 'in' : 'out'}; demand:{' '}
                  {Number(bau.settings.shareOneIn ?? 1) === 1
                    ? 'all of it'
                    : `1 in ${bau.settings.shareOneIn}`}
                </li>
              </ul>
            </div>
          )}
        </>
      )}
    </>
  );
}
