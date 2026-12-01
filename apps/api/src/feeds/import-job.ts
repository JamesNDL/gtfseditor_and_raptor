// The import that is running, or the last one that ran. A day is imported by the same command
// `npm run import` runs, as a process of its own: it is heavy on memory and takes minutes, and it
// already knows how to fetch a feed, refuse a day that has scenarios, and roll back on failure.
// One at a time; what it says is kept so that the screen can show its progress. The job is held in
// memory only: if the API restarts, the import carries on but its progress is no longer shown.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { ImportCommand } from './import-request.ts';

/** The repository's top folder: the importer finds `data/feeds` and `.env` from there. */
const ROOT = path.resolve(import.meta.dirname, '../../../..');
const IMPORTER = 'packages/gtfs/src/cli/import.ts';
/** No more of the importer's lines than this are kept. */
const MOST_LINES = 200;

export interface ImportJob {
  id: number;
  /** What is being imported, in words: "Tuesday's TfNSW feed" is not known yet, so the source and day asked for. */
  what: string;
  state: 'running' | 'done' | 'failed';
  startedAt: string;
  endedAt: string | null;
  /** What the importer has said, oldest first. */
  log: string[];
}

let job: ImportJob | null = null;
let nextId = 1;

/** The import that is running or the last that ran, or null. */
export const currentJob = (): ImportJob | null => job;

/** Starts an import. The caller checks first that none is running. */
export function startImport(command: ImportCommand, what: string): ImportJob {
  const mine: ImportJob = {
    id: nextId++,
    what,
    state: 'running',
    startedAt: new Date().toISOString(),
    endedAt: null,
    log: [],
  };
  job = mine;
  const say = (line: string) => {
    // The importer ends with the day's figures as JSON over many lines: not progress.
    if (!line.trim() || /^[{}\s]|^\s+"/.test(line)) return;
    mine.log.push(line);
    if (mine.log.length > MOST_LINES) mine.log.shift();
  };
  const end = (state: 'done' | 'failed') => {
    if (mine.state !== 'running') return;
    mine.state = state;
    mine.endedAt = new Date().toISOString();
  };
  const child = spawn(process.execPath, [IMPORTER, ...command.dates], {
    cwd: ROOT,
    env: command.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  createInterface({ input: child.stdout }).on('line', say);
  createInterface({ input: child.stderr }).on('line', say);
  child.on('error', (err) => {
    say(`The import could not be started: ${err.message}`);
    end('failed');
  });
  child.on('close', (code) => end(code === 0 ? 'done' : 'failed'));
  return mine;
}
