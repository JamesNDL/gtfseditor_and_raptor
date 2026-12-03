// Picking some of a stop pattern's trips by a rule: every second or third one, between two times.
// The rule only makes the pick; nothing remembers it afterwards.

export interface TripPickRule {
  /** Every trip (1), every second (2), every third (3) and so on. */
  every: number;
  /** Which trip the count starts from: 1 for the first trip inside the times. */
  from: number;
  /** Only trips that leave at or after this, in seconds since the start of the day. Null for no limit. */
  startSecs: number | null;
  /** Only trips that leave at or before this. Null for no limit. */
  endSecs: number | null;
}

/** The ids of the trips a rule picks, in the order they leave. */
export function pickTrips(
  trips: { id: number; startSecs: number }[],
  rule: TripPickRule,
): number[] {
  const every = Math.max(1, Math.floor(rule.every) || 1);
  const from = Math.max(1, Math.floor(rule.from) || 1);
  return [...trips]
    .sort((a, b) => a.startSecs - b.startSecs || a.id - b.id)
    .filter(
      (t) =>
        (rule.startSecs === null || t.startSecs >= rule.startSecs) &&
        (rule.endSecs === null || t.startSecs <= rule.endSecs),
    )
    .filter((_, i) => i >= from - 1 && (i - (from - 1)) % every === 0)
    .map((t) => t.id);
}
