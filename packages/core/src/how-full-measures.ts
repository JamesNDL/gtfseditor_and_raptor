// Headline measures of how full vehicles are in a simulation run, and the same in words, for the
// results window's "How full" tab (BRD how-full-chart 1.1, part D). The sums are made by the
// server over the network, one line or the departures from one station; the shares and the
// sentences are worked out here.

/** What the server adds up for one run, over the place and the hours asked for. */
export interface Crowding {
  /** Times a passenger could not board a vehicle because it was full. */
  leftBehind: number;
  /** People that happened to at least once; null when it is not known for this place. */
  peopleLeftBehind: number | null;
  /** Trips with anyone aboard, and those full or over at some call. */
  trips: number;
  tripsFull: number;
  /** Departures from a stop with anyone aboard, and those full or over. */
  departures: number;
  departuresFull: number;
  /** Seconds passengers spent aboard, in all, in vehicles over 85% full, and in full ones. */
  passengerSecs: number;
  crowdedSecs: number;
  fullSecs: number;
  /** Each passenger second times how full the vehicle was then, added up. */
  feltSecs: number;
  /** Seconds of places offered by the trips that carried anyone. */
  placeSecs: number;
  /** The most passengers waiting at once; only for one station, and null when not recorded. */
  waiting: number | null;
}

/** Above this share of its places taken, a vehicle counts as crowded. */
export const CROWDED_SHARE = 0.85;

const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** The shares the tiles show; null where there is nothing to divide by. */
export function crowdingShares(c: Crowding) {
  return {
    /** Of the time passengers spent aboard, the share in vehicles over 85% full. */
    crowded: share(c.crowdedSecs, c.passengerSecs),
    /** The same, in vehicles full or over. */
    full: share(c.fullSecs, c.passengerSecs),
    /** How full the vehicle of the average passenger is. */
    felt: share(c.feltSecs, c.passengerSecs),
    /** Of the places offered, the share used. */
    used: share(c.passengerSecs, c.placeSecs),
    tripsFull: share(c.tripsFull, c.trips),
    departuresFull: share(c.departuresFull, c.departures),
  };
}

const n = (value: number) => Math.round(value).toLocaleString('en-AU');
const pc = (value: number | null) => (value === null ? 'not known' : `${Math.round(value * 100)}%`);
const times = (count: number) => `${n(count)} time${count === 1 ? '' : 's'}`;

/** A whole-number change in words: "2,670 fewer than in the other run (3,910, down 68%)". */
export function countChange(now: number, before: number): string {
  if (now === before) return `the same as in the other run`;
  const gap = Math.abs(now - before);
  const way = now < before ? 'down' : 'up';
  const by = before > 0 ? `, ${way} ${Math.round((gap / before) * 100)}%` : '';
  return `${n(gap)} ${now < before ? 'fewer' : 'more'} than in the other run (${n(before)}${by})`;
}

/** A share's change in words: "down from 14%", "up from 3%", "as in the other run". */
export function shareChange(now: number | null, before: number | null): string {
  if (now === null || before === null) return '';
  const a = Math.round(now * 100);
  const b = Math.round(before * 100);
  return a === b ? ', as in the other run' : `, ${a < b ? 'down' : 'up'} from ${b}%`;
}

/**
 * The measures in plain sentences, to read out or copy into a report.
 * `where` opens the first sentence ("Across the network", "On the B1", "Leaving Wynyard Station");
 * `when` follows it ("between 15:00 and 19:00"), or is empty for the whole day.
 * `byDeparture` is for one station, where what is counted is vehicles leaving it, not whole trips.
 */
export function crowdingSummary(
  where: string,
  when: string,
  a: Crowding,
  b: Crowding | null,
  byDeparture = false,
): string[] {
  const out: string[] = [];
  const lead = `${where}${when ? ` ${when}` : ''}`;
  const sa = crowdingShares(a);
  const sb = b ? crowdingShares(b) : null;

  if (a.leftBehind === 0 && (!b || b.leftBehind === 0)) {
    out.push(`${lead}, nobody was left behind${b ? ' in either run' : ''}.`);
  } else {
    const people =
      a.peopleLeftBehind !== null && a.leftBehind > 0
        ? ` It happened to ${n(a.peopleLeftBehind)} ${a.peopleLeftBehind === 1 ? 'person' : 'people'} at least once${b && b.peopleLeftBehind !== null ? ` (${n(b.peopleLeftBehind)} in the other run)` : ''}.`
        : '';
    out.push(
      `${lead}, passengers were left behind by a full vehicle ${times(a.leftBehind)}${b ? `, ${countChange(a.leftBehind, b.leftBehind)}` : ''}.${people}`,
    );
  }

  if (a.waiting !== null)
    out.push(
      `At its busiest, up to ${n(a.waiting)} ${a.waiting === 1 ? 'passenger was' : 'passengers were'} waiting there at once${b && b.waiting !== null ? ` (${n(b.waiting)} in the other run)` : ''}.`,
    );

  if (sa.crowded !== null) {
    const ride = byDeparture ? 'on the ride away from it' : 'aboard';
    out.push(
      `Of the time passengers spent ${ride}, ${pc(sa.crowded)} was in vehicles over ${Math.round(CROWDED_SHARE * 100)}% full${shareChange(sa.crowded, sb?.crowded ?? null)}, and ${pc(sa.full)} in vehicles that were full or over${shareChange(sa.full, sb?.full ?? null)}.`,
    );
  }

  const [full, all, bFull, bAll, noun, verb] = byDeparture
    ? [a.departuresFull, a.departures, b?.departuresFull, b?.departures, 'departure', 'left']
    : [a.tripsFull, a.trips, b?.tripsFull, b?.trips, 'trip', 'were'];
  if (all > 0) {
    const was =
      bFull === undefined || bAll === undefined
        ? ''
        : bFull === full && bAll === all
          ? ', as in the other run'
          : `; in the other run it was ${n(bFull)} of ${n(bAll)}`;
    out.push(
      `${n(full)} of ${n(all)} ${noun}${all === 1 ? '' : 's'} with anyone aboard ${verb} full or over${byDeparture ? '' : ' at some stop'}${was}.`,
    );
  }

  if (sa.felt !== null)
    out.push(
      `The average passenger rode in a vehicle ${pc(sa.felt)} full${shareChange(sa.felt, sb?.felt ?? null)}, and ${pc(sa.used)} of the places offered were used${shareChange(sa.used, sb?.used ?? null)}.`,
    );
  return out;
}
