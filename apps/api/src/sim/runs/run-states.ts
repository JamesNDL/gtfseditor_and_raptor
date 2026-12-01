// The states a simulation run goes through.

/** A run's state, as migrations/0001_initial.sql lists them for sim_runs.state. */
export type RunState =
  'queued' | 'preparing' | 'running' | 'importing' | 'done' | 'failed' | 'stopped';

export const ACTIVE: readonly RunState[] = ['queued', 'preparing', 'running', 'importing'];
