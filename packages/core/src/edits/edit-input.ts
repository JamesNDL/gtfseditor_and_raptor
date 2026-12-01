// Reading what an edit is given, strictly: a name must be text and an offset a whole number. A
// value of another kind is refused, not turned into text or a number.
import { MOST_OFFSET_MINS } from '../limits.ts';

/** The name trimmed and cut to `most` letters, or null when it is empty or not text. */
export function nameOf(value: unknown, most: number): string | null {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, most) || null;
}

/**
 * How many minutes later (earlier if negative) copied trips run: a whole number no further from 0
 * than MOST_OFFSET_MINS. Not given at all means 0. Null for anything else.
 */
export function offsetMinsOf(value: unknown): number | null {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return Math.abs(value) <= MOST_OFFSET_MINS ? value : null;
}
