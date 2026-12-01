// The choices made in the Simulate wizard, kept in the browser from one run to the next.
import type { SimBox } from '../sim-api.ts';

/** What was chosen last time, so that repeating a run after an edit is two clicks. */
export interface Remembered {
  demandId: number | null;
  area: 'all' | 'box' | number;
  box: SimBox | null;
  walkMetres: number;
  changeMin: number;
  schoolBuses: boolean;
  share: number;
  capacity: boolean;
  thresholdMin: number;
  giveUpMin: number | null;
  bauRunId: number | null;
  folderId: number | null;
}

/** Changes some of the choices and leaves the rest. */
export type Choose = (patch: Partial<Remembered>) => void;

const DEFAULTS: Remembered = {
  demandId: null,
  area: 'all',
  box: null,
  walkMetres: 500,
  changeMin: 10,
  schoolBuses: false,
  share: 1,
  capacity: false,
  thresholdMin: 10,
  giveUpMin: 60,
  bauRunId: null,
  folderId: null,
};

export function remembered(): Remembered {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('simWizard') ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

/** Keeps the choices for next time. */
export function remember(choices: Remembered): void {
  try {
    localStorage.setItem('simWizard', JSON.stringify(choices));
  } catch {
    // Remembering the choices is a convenience only.
  }
}
