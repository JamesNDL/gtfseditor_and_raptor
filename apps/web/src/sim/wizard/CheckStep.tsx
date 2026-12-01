// The Simulate wizard's last step: the run's name, folder and maker, then what it will cover, how
// long it should take and what to be wary of.
import { fmt } from '../../shared/ui/parts.tsx';
import type { Coverage, DemandSet, SimBox, SimFolder } from '../sim-api.ts';
import type { Choose, Remembered } from './remembered.ts';

const roughTime = (secs: number) =>
  secs < 90
    ? 'about a minute'
    : secs < 3600
      ? `about ${Math.round(secs / 60)} minutes`
      : `about ${(secs / 3600).toFixed(1)} hours`;

export function CheckStep({
  kind,
  c,
  choose,
  name,
  setName,
  suggested,
  who,
  setWho,
  folders,
  folderId,
  journeys,
  box,
  coverage,
  insideShare,
  rates,
  routerUp,
  unknown,
}: {
  kind: 'bau' | 'scenario';
  c: Remembered;
  choose: Choose;
  name: string;
  setName: (name: string) => void;
  /** The name the run gets if none is typed. */
  suggested: string;
  who: string;
  setWho: (who: string) => void;
  folders: SimFolder[];
  /** The folder the run goes in: a scenario run goes with its BAU run. */
  folderId: number | null;
  /** About how many journeys the run will plan. */
  journeys: number;
  box: SimBox | null;
  coverage: Coverage | null;
  /** The share of the journeys' ends that are inside the area. */
  insideShare: number;
  /** Journeys planned a second in earlier runs on this machine. */
  rates: number[];
  routerUp: { router: boolean; message?: string } | null;
  unknown: DemandSet['unknownStops'] | null;
}) {
  return (
    <>
      <div className="sim-settings">
        <label>
          <span>Name</span>
          <input
            className="day-select"
            placeholder={suggested}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Name of the run"
          />
          <b />
        </label>
        <label>
          <span>Folder</span>
          {kind === 'scenario' ? (
            <span className="muted">
              {folders.find((f) => f.id === folderId)?.name ?? 'Unfiled'}, with its BAU run
            </span>
          ) : (
            <select
              className="day-select"
              value={c.folderId ?? ''}
              onChange={(e) => choose({ folderId: e.target.value ? Number(e.target.value) : null })}
              aria-label="Folder"
            >
              <option value="">Unfiled</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          <b />
        </label>
        <label>
          <span>Your name</span>
          <input
            className="day-select"
            placeholder="So that others can see who made it"
            value={who}
            onChange={(e) => setWho(e.target.value)}
            aria-label="Your name"
          />
          <b />
        </label>
      </div>
      <div className="sim-report small">
        <div>
          <strong>{name.trim() || suggested}</strong>: about {fmt(journeys)} journeys
          {kind === 'bau' && box && coverage
            ? `, the ${Math.round(100 * insideShare)}% of journey ends inside ${box.name ?? 'the box'}`
            : ''}
          {kind === 'bau' && c.share > 1 ? `, 1 in ${c.share}` : ''}, capacity{' '}
          {c.capacity ? 'on' : 'off'}.
        </div>
        <div className="muted">
          {rates.length
            ? `Planning should take ${roughTime(journeys / (rates.reduce((a, b) => a + b, 0) / rates.length))}, going by earlier runs on this machine.`
            : 'This is the first run on this machine, so there is nothing to judge the time by.'}{' '}
          The timetable takes up to half a minute to prepare if the router does not hold it.
        </div>
        {routerUp && !routerUp.router && <div className="error-text">{routerUp.message}</div>}
        {unknown && unknown.stops > 0 && (
          <div className="warn-text">
            {fmt(unknown.stops)} stop id{unknown.stops === 1 ? '' : 's'} in the journeys (
            {fmt(unknown.journeyEnds)} journey ends) are not in this day's timetable, for example{' '}
            {unknown.examples.slice(0, 3).join(', ')}. Those journeys are left out unless the file
            gave them a position.
          </div>
        )}
        {coverage && coverage.noService.stops > 0 && (
          <div className={kind === 'scenario' ? 'warn-text' : 'muted'}>
            Nothing calls at {fmt(coverage.noService.stops)} of the stops people use (
            {fmt(coverage.noService.journeyEnds)} journey ends)
            {kind === 'scenario' ? ' in this scenario' : ''};{' '}
            {fmt(coverage.noService.withAnotherNear)} of those have a served stop within the walking
            distance.
          </div>
        )}
        {c.capacity && (
          <div className="warn-text">
            Every vehicle capacity is a placeholder until real ones are entered in the fleet screen,
            so "left behind" and "stranded" are illustrative.
          </div>
        )}
      </div>
    </>
  );
}
