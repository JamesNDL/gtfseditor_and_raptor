import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../app/store.ts';
import { getJson, type Baseline } from '../shared/api-client.ts';
import { importStatus, type ImportJob, type ImportStatus } from './import-progress.ts';

export interface Feeds {
  tfnsw: { keySet: boolean };
  uploads: { name: string; bytes: number; uploadedAt: string }[];
  job: ImportJob | null;
}

export interface DayImport {
  feeds: Feeds | null;
  job: ImportJob | null;
  status: ImportStatus;
  /** The time now, ticking each second while an import runs. */
  now: number;
  /** Reads the feeds and the import again. */
  load: () => Promise<void>;
}

/**
 * The import of a day that is running on the server, watched for as long as the app is open, so
 * that it can be shown wherever the "Manage days" dialog is, open or not. When an import ends the
 * days are read again; when the server forgets one that was running, it is called lost.
 */
export function useDayImport(): DayImport {
  const set = useStore((s) => s.set);
  const [feeds, setFeeds] = useState<Feeds | null>(null);
  const [lost, setLost] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const wasRunning = useRef(false);
  // The import whose end has been acted on, so that the days are read again once for each.
  const seenDone = useRef<number | null>(null);

  const load = useCallback(async () => {
    // The server not answering (it is restarting) is not news: the next look will tell.
    const next = await getJson<Feeds>('/api/feeds').catch(() => null);
    if (!next) return;
    if (next.job) setLost(false);
    else if (wasRunning.current) setLost(true);
    wasRunning.current = next.job?.state === 'running';
    setFeeds(next);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const job = feeds?.job ?? null;
  const running = job?.state === 'running';
  useEffect(() => {
    if (!running) return;
    const look = setInterval(() => void load(), 1500);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(look);
      clearInterval(tick);
    };
  }, [running, load]);
  // A finished import has added a day (or replaced one): read the days again.
  useEffect(() => {
    if (!job || job.state !== 'done' || seenDone.current === job.id) return;
    seenDone.current = job.id;
    void getJson<Baseline[]>('/api/baselines').then((days) => set({ baselines: days }));
  }, [job, set]);

  return { feeds, job, status: importStatus(job, lost), now, load };
}
