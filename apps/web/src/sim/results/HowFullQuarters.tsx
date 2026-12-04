// A station through the hours chosen, a quarter of an hour at a time: passengers left behind and
// the most waiting at once, this run beside the other (BRD how-full-chart 1.1, FR-28).
import { formatSecs } from '@gtfs-editor/core';
import { fmt } from '../../shared/ui/parts.tsx';
import { departuresOf, quarterRows, type FullStation } from './how-full.ts';

function Bars({
  title,
  note,
  rows,
  pick,
  compared,
}: {
  title: string;
  note: string;
  rows: ReturnType<typeof quarterRows>;
  pick: (row: ReturnType<typeof quarterRows>[number]) => [number, number];
  compared: boolean;
}) {
  const max = Math.max(1, ...rows.flatMap((row) => pick(row)));
  const total = rows.reduce((sum, row) => sum + pick(row)[0], 0);
  return (
    <div className="how-full-quarters">
      <h4 title={note}>{title}</h4>
      {total === 0 && rows.every((row) => pick(row)[1] === 0) ? (
        <p className="muted small">None.</p>
      ) : (
        <div className="how-full-quarter-bars" role="img" aria-label={`${title}. ${note}`}>
          {rows.map((row) => {
            const [a, b] = pick(row);
            const hour = row.start % 3600 === 0;
            return (
              <div
                key={row.start}
                className="how-full-quarter"
                title={`${formatSecs(row.start)} to ${formatSecs(row.start + 900)}: ${fmt(a)}${compared ? `, was ${fmt(b)} in the other run` : ''}`}
              >
                <div className="how-full-quarter-pair">
                  <i className="now" style={{ height: `${(a / max) * 100}%` }} />
                  {compared && <i className="before" style={{ height: `${(b / max) * 100}%` }} />}
                </div>
                <span className="muted">{hour ? formatSecs(row.start) : ''}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function StationQuarters({ data, compared }: { data: FullStation; compared: boolean }) {
  const rows = quarterRows(
    departuresOf({ rows: data.a }),
    departuresOf({ rows: data.b ?? [] }),
    data.waiting,
  );
  if (!rows.length) return null;
  return (
    <div className="how-full-quarter-charts">
      <Bars
        title="Left behind, each quarter of an hour"
        note="Times a passenger could not board a vehicle leaving here in that quarter of an hour."
        rows={rows}
        pick={(row) => [row.a.leftBehind, row.b.leftBehind]}
        compared={compared}
      />
      <Bars
        title="Most waiting at once, each quarter of an hour"
        note="Across several platforms or stands this is the most it can have been."
        rows={rows}
        pick={(row) => [row.a.waiting, row.b.waiting]}
        compared={compared}
      />
      {compared && (
        <div className="how-full-key small muted">
          <span>
            <i className="how-full-swatch now" /> this run
          </span>
          <span>
            <i className="how-full-swatch before" /> other run
          </span>
        </div>
      )}
    </div>
  );
}
