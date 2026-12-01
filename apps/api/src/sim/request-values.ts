// Reading what a simulator request gives: whole numbers and names, refused in plain words.
import { fail } from '../http.ts';

export const int = (value: unknown, label: string): number => {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isInteger(n) || n < 0) {
    throw fail(400, `${label} must be a whole number`);
  }
  return n;
};
export const optionalInt = (value: unknown, label: string) =>
  value === null || value === undefined || value === '' ? null : int(value, label);
export const name = (value: unknown, otherwise: string) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : otherwise;
