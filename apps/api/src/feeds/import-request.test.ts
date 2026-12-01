import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { importCommand, uploadName } from './import-request.ts';

// Bringing a day in from the screen (asked for by the owner, 2 Dec 2026): the latest TfNSW feed,
// or a GTFS zip that was uploaded. The import itself is the command `npm run import` runs.
const uploads = path.resolve('data/feeds/uploads');
const base = { PATH: 'x', FEED_PATH: 'left over from somewhere', API_KEY: 'k' };

describe('importCommand', () => {
  it('asks for a day of the TfNSW feed by its date, with no feed on disk named', () => {
    const cmd = importCommand({ source: 'tfnsw', date: '2026-11-24' }, uploads, base);
    expect(cmd.dates).toEqual(['20261124']);
    expect(cmd.env.FEED_PATH).toBeUndefined();
    expect(cmd.env.API_KEY).toBe('k');
  });

  it('leaves the day to the importer when none is given: the first Tuesday the feed covers', () => {
    expect(importCommand({ source: 'tfnsw' }, uploads, base).dates).toEqual([]);
    expect(importCommand({ source: 'tfnsw', date: '' }, uploads, base).dates).toEqual([]);
  });

  it('points the importer at an uploaded zip', () => {
    const cmd = importCommand(
      { source: 'upload', upload: 'my-feed-mb2x1.zip', date: '2026-01-07' },
      uploads,
      base,
    );
    expect(cmd.env.FEED_PATH).toBe(path.join(uploads, 'my-feed-mb2x1.zip'));
    expect(cmd.dates).toEqual(['20260107']);
  });

  it('needs the TfNSW key for the TfNSW feed', () => {
    expect(() => importCommand({ source: 'tfnsw' }, uploads, { PATH: 'x' })).toThrow(/API_KEY/);
  });

  it('refuses a date that is not a real day', () => {
    for (const date of ['2026-13-01', '2026-02-30', '24/11/2026', 'tomorrow', 20261124]) {
      expect(() => importCommand({ source: 'tfnsw', date }, uploads, base)).toThrow(/date/i);
    }
  });

  it('refuses an upload named by anything but a file it saved', () => {
    for (const upload of [
      undefined,
      '',
      '../secrets.zip',
      'a/b.zip',
      'a\\b.zip',
      'C:\\feeds\\x.zip',
      'feed.txt',
      '.zip',
      7,
    ]) {
      expect(() => importCommand({ source: 'upload', upload }, uploads, base)).toThrow(/upload/i);
    }
  });

  it('refuses a source it does not know', () => {
    expect(() => importCommand({ source: 'ftp' }, uploads, base)).toThrow(/source/i);
    expect(() => importCommand({}, uploads, base)).toThrow(/source/i);
  });
});

describe('uploadName', () => {
  it('keeps the letters and digits of the name and adds a stamp, so two uploads never collide', () => {
    expect(uploadName('My Feed (v2).zip', 'mb2x1')).toBe('My-Feed-v2-mb2x1.zip');
    expect(uploadName('../../etc/passwd', 'mb2x1')).toBe('etc-passwd-mb2x1.zip');
  });

  it('gives a name to a file that had none worth keeping', () => {
    expect(uploadName('', 'mb2x1')).toBe('feed-mb2x1.zip');
    expect(uploadName('???.zip', 'mb2x1')).toBe('feed-mb2x1.zip');
  });

  it('makes names the importer will accept', () => {
    const name = uploadName('Sydney Buses 2026.ZIP', 'mb2x1');
    const cmd = importCommand({ source: 'upload', upload: name }, uploads, base);
    expect(cmd.env.FEED_PATH).toBe(path.join(uploads, name));
  });
});
