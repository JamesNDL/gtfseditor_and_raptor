// Counting the journey ends of a demand file that lie inside a box, read from the file itself.
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import type { Box } from '../timetables.ts';
import { DEMAND_DIR } from './demand-sets.ts';

/** One CSV line as its fields. Quotes are honoured; a quoted field does not run over a line end here. */
function csvFields(line: string): string[] {
  if (!line.includes('"')) return line.split(',');
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (line[i + 1] === '"') field += line[i++];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      fields.push(field);
      field = '';
    } else field += ch;
  }
  fields.push(field);
  return fields;
}

/**
 * How many journey ends of a demand file carry a position of their own (origin_lat and so on)
 * that lies inside a box. Such ends are not in the set's stop counts, whatever stop id they also
 * name, so the file is the only place to count them. Made-up sets are all of this kind. The file
 * is read through once per box and the answer kept.
 */
const endsInBox = new Map<string, Promise<number>>();
export function positionedEndsInside(file: string, box: Box): Promise<number> {
  const key = `${file}:${box.south},${box.west},${box.north},${box.east}`;
  let known = endsInBox.get(key);
  if (!known) {
    known = (async () => {
      const raw = createReadStream(path.join(DEMAND_DIR, file));
      const lines = createInterface({
        input: file.endsWith('.gz') ? raw.pipe(createGunzip()) : raw,
        crlfDelay: Infinity,
      });
      let at: number[][] | null = null;
      let inside = 0;
      for await (const line of lines) {
        if (!at) {
          const names = csvFields(line.replace(/^﻿/, '')).map((n) => n.trim().toLowerCase());
          at = [
            ['origin_lat', 'origin_lon'],
            ['destination_lat', 'destination_lon'],
          ]
            .map((pair) => pair.map((n) => names.indexOf(n)))
            .filter((pair) => pair.every((i) => i >= 0));
          if (!at.length) break;
          continue;
        }
        const fields = csvFields(line);
        for (const [latAt, lonAt] of at) {
          const latText = fields[latAt]?.trim();
          const lonText = fields[lonAt]?.trim();
          if (!latText || !lonText) continue;
          const lat = Number(latText);
          const lon = Number(lonText);
          if (lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east) inside++;
        }
      }
      return inside;
    })();
    endsInBox.set(key, known);
    known.catch(() => endsInBox.delete(key));
    if (endsInBox.size > 200) endsInBox.delete(endsInBox.keys().next().value!);
  }
  return known;
}
