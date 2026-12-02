// The words for an import of a day that is running on the server, or has ended.

export interface ImportJob {
  id: number;
  what: string;
  state: 'running' | 'done' | 'failed';
  startedAt: string;
  log: string[];
}

/** 'lost': it was running, and the server no longer knows of it (it was restarted). */
export type ImportStatus = 'none' | 'running' | 'done' | 'failed' | 'lost';

export const importStatus = (
  job: { state: 'running' | 'done' | 'failed' } | null,
  wasRunning: boolean,
): ImportStatus => (job ? job.state : wasRunning ? 'lost' : 'none');

/** "42 s", "3 min 25 s": how long an import has been running. */
export function elapsedLabel(startedAt: string, now: number): string {
  const secs = Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000));
  if (secs < 60) return `${secs} s`;
  return `${Math.floor(secs / 60)} min ${String(secs % 60).padStart(2, '0')} s`;
}
