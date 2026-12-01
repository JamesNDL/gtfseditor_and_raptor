import { shortStop } from '../../shared/ui/parts.tsx';

/** "about 6 min earlier", "about 6 min later", or "at about the same time". */
function about(secs: number): string {
  const mins = Math.round(Math.abs(secs) / 60);
  if (mins === 0) return 'at about the same time';
  return `about ${mins} min ${secs > 0 ? 'later' : 'earlier'}`;
}

/**
 * Shown when the first stop of the list is no longer the stop pattern's first stop: which times
 * the trips keep, with what each choice does to a typical trip.
 */
export function TripTimes({
  firstStop,
  oldFirstName,
  keepStart,
  onChange,
}: {
  firstStop: { name: string; shiftSecs: number };
  oldFirstName: string;
  keepStart: boolean;
  onChange: (keepStart: boolean) => void;
}) {
  const first = shortStop(firstStop.name);
  return (
    <fieldset className="trip-times">
      <legend>The first stop has changed. Which times do trips keep?</legend>
      <label className="timeline-check">
        <input
          type="radio"
          name="trip-times"
          checked={!keepStart}
          onChange={() => onChange(false)}
        />
        <span>
          The times at the stops that have not changed
          <span className="muted small trip-times-effect">
            Trips leave {first} {about(firstStop.shiftSecs)}
            {firstStop.shiftSecs === 0 ? ' as' : ' than'} they left {shortStop(oldFirstName)}.
          </span>
        </span>
      </label>
      <label className="timeline-check">
        <input type="radio" name="trip-times" checked={keepStart} onChange={() => onChange(true)} />
        <span>
          The time they leave the first stop
          <span className="muted small trip-times-effect">
            Trips leave {first} when they left {shortStop(oldFirstName)}; later stops are reached{' '}
            {about(-firstStop.shiftSecs)}.
          </span>
        </span>
      </label>
    </fieldset>
  );
}
