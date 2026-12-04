// The headline measures of the "How full" tab (BRD how-full-chart 1.1, part D): a row of tiles,
// each with what it was in the other run, and the same in plain sentences that can be copied.
import { CROWDED_SHARE, crowdingShares, crowdingSummary, type Crowding } from '@gtfs-editor/core';
import { useState } from 'react';
import { useStore } from '../../app/store.ts';
import { fmt } from '../../shared/ui/parts.tsx';
import { resultsUrl, signed, useResults, whenPhrase } from '../results.ts';
import type { SimRun } from '../sim-api.ts';
import type { FullSummary } from './how-full.ts';

const pc = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`);

/** What a count was in the other run, and the change: "was 3,910, −68%". */
function wasCount(now: number, before: number | undefined): string {
  if (before === undefined) return '';
  if (before === now) return 'the same in the other run';
  const by = before > 0 ? `, ${signed(Math.round(((now - before) / before) * 100))}%` : '';
  return `was ${fmt(before)}${by}`;
}

/** The same for a share, in percentage points: "was 14%, −8 points". */
function wasShare(now: number | null, before: number | null | undefined): string {
  if (before === undefined || before === null || now === null) return '';
  const points = Math.round(now * 100) - Math.round(before * 100);
  if (points === 0) return 'the same in the other run';
  return `was ${pc(before)}, ${signed(points)} point${Math.abs(points) === 1 ? '' : 's'}`;
}

function Tile({
  value,
  label,
  was,
  note,
}: {
  value: string;
  label: string;
  was: string;
  note: string;
}) {
  return (
    <div className="tile results-figure how-full-tile" title={note}>
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
      {was && <div className="muted small">{was}</div>}
    </div>
  );
}

export function HowFullMeasures({
  run,
  where,
  line,
  stop,
}: {
  run: SimRun;
  /** How the sentences open: "Across the network", "On the B1", "Leaving Wynyard Station". */
  where: string;
  line?: number;
  /** A station: the measures are then of the vehicles leaving it. */
  stop?: number;
}) {
  const state = useStore((s) => s.simResults);
  const [copied, setCopied] = useState(false);
  const more: Record<string, string> = {};
  if (line !== undefined) more.line = String(line);
  if (stop !== undefined) more.stop = String(stop);
  const summary = useResults<FullSummary>(resultsUrl(run.id, 'how-full/summary', state, more));

  if (summary.error) return <p className="note">{summary.error}</p>;
  if (!summary.data) return <p className="muted small">Working out the measures ...</p>;
  const a: Crowding = summary.data.a;
  const b = summary.data.b;
  const sa = crowdingShares(a);
  const sb = b ? crowdingShares(b) : null;
  const here = stop !== undefined;
  const crowded = Math.round(CROWDED_SHARE * 100);
  const sentences = crowdingSummary(where, whenPhrase(state), a, b, here);
  const copy = () => {
    void navigator.clipboard?.writeText(sentences.join(' ')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="how-full-measures">
      <div className="tiles">
        <Tile
          value={fmt(a.leftBehind)}
          label="times left behind"
          was={wasCount(a.leftBehind, b?.leftBehind)}
          note={
            here
              ? 'Times a passenger could not board a vehicle here because it was full. One person can be left behind more than once.'
              : 'Times a passenger could not board a vehicle because it was full. One person can be left behind more than once.'
          }
        />
        {a.peopleLeftBehind !== null && (
          <Tile
            value={fmt(a.peopleLeftBehind)}
            label="people left behind"
            was={wasCount(a.peopleLeftBehind, b?.peopleLeftBehind ?? undefined)}
            note="People left behind at least once on their journey, by when they set out."
          />
        )}
        {a.waiting !== null && (
          <Tile
            value={fmt(a.waiting)}
            label="most waiting at once"
            was={wasCount(a.waiting, b?.waiting ?? undefined)}
            note="The most passengers waiting here in any quarter of an hour. Across several platforms or stands it is the most it can have been: each one's fullest moment is known, but not whether they fall together."
          />
        )}
        <Tile
          value={pc(sa.crowded)}
          label={`of time aboard over ${crowded}% full`}
          was={wasShare(sa.crowded, sb?.crowded)}
          note={`Of all the time passengers spent ${here ? 'on the ride away from here, to the next stop' : 'aboard'}, the share in vehicles more than ${crowded}% full. ${pc(sa.full)} was in vehicles full or over${sb ? ` (${pc(sb.full)} in the other run)` : ''}.`}
        />
        <Tile
          value={here ? fmt(a.departuresFull) : fmt(a.tripsFull)}
          label={
            here
              ? `of ${fmt(a.departures)} departures full`
              : `of ${fmt(a.trips)} trips full at some stop`
          }
          was={
            here
              ? wasCount(a.departuresFull, b?.departuresFull)
              : wasCount(a.tripsFull, b?.tripsFull)
          }
          note={
            here
              ? `Vehicles that left here full or over, of those that left with anyone aboard${b ? ` (${fmt(b.departuresFull)} of ${fmt(b.departures)} in the other run)` : ''}.`
              : `Trips full or over at some stop, of the trips with anyone aboard${b ? ` (${fmt(b.tripsFull)} of ${fmt(b.trips)} in the other run)` : ''}. Departures from a stop: ${fmt(a.departuresFull)} of ${fmt(a.departures)} full${b ? ` (${fmt(b.departuresFull)} of ${fmt(b.departures)})` : ''}.`
          }
        />
        <Tile
          value={pc(sa.felt)}
          label="how full for the average passenger"
          was={wasShare(sa.felt, sb?.felt)}
          note="How full the vehicle is, averaged over every minute every passenger spends aboard. It is higher than the average over vehicles, as more people are on the full ones."
        />
        <Tile
          value={pc(sa.used)}
          label="of places used"
          was={wasShare(sa.used, sb?.used)}
          note="Passengers carried against places offered, by time aboard. Trips that carried nobody all day are not in a run's results, so this is of the trips that carried someone."
        />
      </div>
      <div className="how-full-words">
        <p>{sentences.join(' ')}</p>
        <button
          className="button small-button"
          onClick={copy}
          title="Copy these sentences, to paste into a report or a message"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
