import { useState } from 'react';
import { useStore } from '../app/store.ts';
import { fmt } from '../shared/ui/parts.tsx';
import { elapsedLabel } from './import-progress.ts';
import type { DayImport } from './use-import.ts';
import './days.css';

const megabytes = (bytes: number) => `${fmt(Math.max(1, Math.round(bytes / 1e6)))} MB`;

/** Sends a request and gives the answer, or throws with the API's own words. */
async function send<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new Error(json.message ?? `Request failed (${res.status})`);
  return json as T;
}

/**
 * "Manage days": the days that are loaded, and bringing in another, from the latest TfNSW feed or
 * from a GTFS zip on this computer. The import runs in the background on the server; its progress
 * is shown here, and the new day joins the day picker when it is ready.
 */
export function ManageDays({ days, onClose }: { days: DayImport; onClose: () => void }) {
  const baselines = useStore((s) => s.baselines);
  const { feeds, job, status, now, load } = days;
  const [source, setSource] = useState<'tfnsw' | 'upload'>('tfnsw');
  const [upload, setUpload] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = status === 'running';

  const act = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await work();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  };
  const sendZip = (file: File) =>
    act('Uploading the zip ...', async () => {
      const saved = await send<{ name: string }>(
        `/api/feeds/upload?name=${encodeURIComponent(file.name)}`,
        { method: 'POST', headers: { 'content-type': 'application/zip' }, body: file },
      );
      setSource('upload');
      setUpload(saved.name);
    });
  const start = () =>
    act('Starting ...', async () => {
      await send('/api/feeds/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source, upload: source === 'upload' ? upload : undefined, date }),
      });
    });

  const uploads = feeds?.uploads ?? [];
  const ready = source === 'tfnsw' ? !!feeds?.tfnsw.keySet : upload !== '';
  return (
    <div className="fleet-backdrop" onClick={onClose}>
      <section
        className="panel fleet manage-days"
        aria-label="Manage days"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="fleet-header">
          <h2>Manage days</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="fleet-scroll manage-days-body">
          <h3>Days loaded</h3>
          <ul className="days-loaded">
            {baselines.length === 0 && <li className="muted">No days yet.</li>}
            {baselines.map((b) => (
              <li key={b.id}>
                <span>{b.label}</span>
                <span className="muted small">
                  {fmt(b.stats.trips)} trips · feed {b.feedId}
                </span>
              </li>
            ))}
          </ul>

          <h3>Bring in another day</h3>
          <label className="timeline-check">
            <input
              type="radio"
              name="feed-source"
              checked={source === 'tfnsw'}
              onChange={() => setSource('tfnsw')}
            />
            The latest TfNSW feed (fetched now if there is a newer one than is on this machine)
          </label>
          {feeds && !feeds.tfnsw.keySet && (
            <p className="muted small days-note">
              No TfNSW key is set (API_KEY in the .env file), so its feed cannot be fetched.
            </p>
          )}
          <label className="timeline-check">
            <input
              type="radio"
              name="feed-source"
              checked={source === 'upload'}
              onChange={() => setSource('upload')}
            />
            A GTFS zip from this computer
          </label>
          <div className="days-row">
            <select
              className="day-select grow"
              value={upload}
              aria-label="Uploaded GTFS zip"
              onChange={(e) => {
                setUpload(e.target.value);
                setSource('upload');
              }}
            >
              <option value="">
                {uploads.length ? 'Choose an uploaded zip' : 'No zip uploaded yet'}
              </option>
              {uploads.map((u) => (
                <option key={u.name} value={u.name}>
                  {u.name} · {megabytes(u.bytes)}
                </option>
              ))}
            </select>
            <label className="button small-button">
              Upload a zip
              <input
                type="file"
                accept=".zip"
                hidden
                onChange={(e) => e.target.files?.[0] && void sendZip(e.target.files[0])}
              />
            </label>
          </div>
          <label className="days-row">
            <span>Which day</span>
            <input
              className="day-select"
              type="date"
              value={date}
              aria-label="Day to import"
              onChange={(e) => setDate(e.target.value)}
            />
            <span className="muted small">Left empty: the first Tuesday the feed covers.</span>
          </label>
          <p className="muted small days-note">
            A whole-state feed takes several minutes and a good deal of memory. A day that is loaded
            already is replaced, unless it has scenarios: then it is left alone.
          </p>
          <div className="days-row">
            <button
              className="button"
              disabled={!ready || running || busy !== null}
              onClick={start}
            >
              {running ? 'Importing ...' : 'Import the day'}
            </button>
            {busy && <span className="muted small">{busy}</span>}
            {error && <span className="error-text small">{error}</span>}
          </div>

          {job && (
            <div className={`days-job days-job-${job.state}`} role="status">
              <strong>
                {running && <span className="days-spinner" aria-hidden="true" />}
                {running
                  ? `Importing, ${elapsedLabel(job.startedAt, now)} so far`
                  : job.state === 'done'
                    ? '✓ Imported'
                    : '✕ Not imported'}
                : {job.what}
              </strong>
              {running && (
                <p className="muted small">
                  Still working. A whole-state feed takes several minutes; this can be closed and
                  the import carries on.
                </p>
              )}
              <pre>{job.log.slice(-10).join('\n') || 'Starting ...'}</pre>
            </div>
          )}
          {status === 'lost' && (
            <div className="days-job days-job-failed" role="status">
              <strong>✕ The import was lost</strong>
              <p className="muted small">
                The server was restarted while it ran, so it did not finish and no day was added.
                Start it again.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
