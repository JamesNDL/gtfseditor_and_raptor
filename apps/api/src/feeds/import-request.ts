// What the importer is asked to do when a day is brought in from the screen: which feed (the
// latest from TfNSW, or a GTFS zip that was uploaded) and which day. Pure: nothing is run here.
import path from 'node:path';

/** A file this API saved in the uploads folder: letters, digits, dashes and underscores, then ".zip". */
const UPLOAD_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.zip$/;

export interface ImportCommand {
  /** The days to import, as YYYYMMDD: none leaves the choice to the importer. */
  dates: string[];
  /** The importer's environment. FEED_PATH names a feed on disk; without it the TfNSW feed is used. */
  env: Record<string, string | undefined>;
}

/** "2026-11-24" as "20261124", or null when it is not a real day. */
function dayOf(date: string): string | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  const real =
    d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real ? `${parts[1]}${parts[2]}${parts[3]}` : null;
}

/**
 * The importer's arguments and environment for a request from the screen: `{ source: 'tfnsw' |
 * 'upload', upload?, date? }`. Throws, in words for the person, when the request cannot be met.
 */
export function importCommand(
  request: { source?: unknown; upload?: unknown; date?: unknown },
  uploadsDir: string,
  env: Record<string, string | undefined>,
): ImportCommand {
  const dates: string[] = [];
  if (request.date !== undefined && request.date !== '') {
    const day = typeof request.date === 'string' ? dayOf(request.date) : null;
    if (!day) throw new Error('Give the date as a real day, such as 2026-11-24');
    dates.push(day);
  }
  if (request.source === 'tfnsw') {
    if (!env.API_KEY)
      throw new Error('The TfNSW key (API_KEY) is not set in .env, so its feed cannot be fetched');
    return { dates, env: { ...env, FEED_PATH: undefined } };
  }
  if (request.source === 'upload') {
    const name = request.upload;
    if (typeof name !== 'string' || !UPLOAD_NAME.test(name))
      throw new Error('Choose one of the GTFS zips that have been uploaded');
    return { dates, env: { ...env, FEED_PATH: path.join(uploadsDir, name) } };
  }
  throw new Error('Say which source to import from: the TfNSW feed or an uploaded zip');
}

/** The name an uploaded zip is saved under: what is usable of its own name, and a stamp. */
export function uploadName(given: string, stamp: string): string {
  const stem = path
    .basename(given.replaceAll('\\', '/'))
    .replace(/\.zip$/i, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${stem || 'feed'}-${stamp}.zip`;
}
