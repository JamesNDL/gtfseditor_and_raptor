// Small pieces the "How full" tab shares: a number with what it was, a line's bar, and the keys
// to the two scales.
import { FULL_SCALE, type TripSteps } from '@gtfs-editor/core';
import { useStore } from '../../app/store.ts';
import { fmt } from '../../shared/ui/parts.tsx';
import {
  CHANGE_COLOURS,
  CHANGE_LABELS,
  FULL_COLOURS,
  UNKNOWN_COLOUR,
  stepsText,
} from './how-full.ts';

/** A number, with what it was in the other run when that differs: "41, was 28". */
export function Was({ now, before }: { now: number; before: number | null }) {
  return (
    <>
      {fmt(now)}
      {before !== null && before !== now && <span className="muted">, was {fmt(before)}</span>}
    </>
  );
}

/** A line's trips as a bar split by the step of each trip's fullest moment. */
export function StepBar({ steps }: { steps: TripSteps }) {
  const theme = useStore((s) => s.theme);
  if (steps.trips === 0) return <span className="how-full-bar" title={stepsText(steps)} />;
  return (
    <span
      className="how-full-bar"
      title={stepsText(steps)}
      role="img"
      aria-label={stepsText(steps)}
    >
      {steps.steps.map((count, step) =>
        count > 0 ? (
          <i key={step} style={{ flexGrow: count, background: FULL_COLOURS[theme][step] }} />
        ) : null,
      )}
      {steps.unknown > 0 && <i style={{ flexGrow: steps.unknown, background: UNKNOWN_COLOUR }} />}
    </span>
  );
}

/** What the colours of the how-full scale mean. */
export function FullKey({ grid = false }: { grid?: boolean }) {
  const theme = useStore((s) => s.theme);
  return (
    <div className="how-full-key small muted">
      {grid && (
        <span>
          <i className="how-full-swatch empty" /> {FULL_SCALE[0]}
        </span>
      )}
      {FULL_SCALE.slice(1).map((label, i) => (
        <span key={label}>
          <i className="how-full-swatch" style={{ background: FULL_COLOURS[theme][i + 1] }} />{' '}
          {label}
        </span>
      ))}
      {grid && (
        <span>
          <i className="how-full-swatch empty left-behind" /> passengers left behind
        </span>
      )}
    </div>
  );
}

export function ChangeKey() {
  const theme = useStore((s) => s.theme);
  const c = CHANGE_COLOURS[theme];
  const swatch = (background: string, label: string) => (
    <span key={label}>
      <i className="how-full-swatch" style={{ background }} /> {label}
    </span>
  );
  return (
    <div className="how-full-key small muted">
      <span>Less full, in percentage points:</span>
      {[2, 1, 0].map((i) => swatch(c.less[i], CHANGE_LABELS[i + 1]))}
      {swatch(c.same, CHANGE_LABELS[0])}
      <span>Fuller:</span>
      {[0, 1, 2].map((i) => swatch(c.more[i], `${CHANGE_LABELS[i + 1]} `))}
      <span>
        <i className="how-full-swatch empty only-a" /> only in this run
      </span>
      <span>
        <i className="how-full-swatch empty only-b" /> only in the other run
      </span>
    </div>
  );
}
