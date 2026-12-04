// The how-full grid (BRD how-full-chart, part B): one direction of a line with its stations down
// the side and time across, each square coloured by how full vehicles are as they leave. It is
// drawn on a canvas, as a busy line's day is tens of thousands of squares; the square under the
// pointer, or moved to with the arrow keys, is put into words beside it.
import {
  cellKey,
  columnOf,
  formatSecs,
  gridOf,
  type Cell,
  type Columns,
  type How,
} from '@gtfs-editor/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../app/store.ts';
import { drawGrid } from './how-full-draw.ts';
import { cellText, changeText, columnLabel, departuresOf, type FullDirection } from './how-full.ts';

export type GridView = 'a' | 'b' | 'both' | 'change';

const ROW = 20;
/** The widest a canvas may be, in device pixels. */
const WIDEST = 16_000;
const NO_TRIPS: number[] = [];

interface Panel {
  id: 'a' | 'b' | 'change';
  title: string;
}

export function HowFullGrid({
  way,
  view,
  columns,
  how,
  names,
  label,
}: {
  way: FullDirection;
  view: GridView;
  columns: Columns;
  how: How;
  /** What each run is called. */
  names: { a: string; b: string | null };
  /** What the grid is, for a screen reader; a line's direction when left out. */
  label?: string;
}) {
  const theme = useStore((s) => s.theme);
  const scroller = useRef<HTMLDivElement>(null);
  const canvases = useRef(new Map<string, HTMLCanvasElement>());
  const [at, setAt] = useState<{ panel: number; row: number; col: number } | null>(null);

  const grid = useMemo(() => {
    const a = departuresOf(way.a);
    const b = departuresOf(way.b);
    const cellsA = gridOf(a, columns);
    const cellsB = gridOf(b, columns);
    // The same columns whichever run is shown, so that switching between them moves nothing.
    let first = 0;
    let count = 0;
    if (columns === 'trip') {
      count = (view === 'b' ? way.b : way.a)?.trips.length ?? 0;
    } else {
      const all = [...a, ...b].map((d) => columnOf(d, columns));
      if (all.length) {
        first = all.reduce((x, y) => Math.min(x, y));
        count = all.reduce((x, y) => Math.max(x, y)) - first + 1;
      }
    }
    return { cellsA, cellsB, first, count };
  }, [way, columns, view]);

  const panels: Panel[] =
    view === 'both'
      ? [
          { id: 'a', title: `This run: ${names.a}` },
          { id: 'b', title: `Other run: ${names.b ?? ''}` },
        ]
      : view === 'change'
        ? [{ id: 'change', title: `Change: this run against ${names.b ?? 'the other run'}` }]
        : view === 'b'
          ? [{ id: 'b', title: `Other run: ${names.b ?? ''}` }]
          : [{ id: 'a', title: names.b ? `This run: ${names.a}` : names.a }];

  const rows = way.stations.length;
  const ratio = window.devicePixelRatio || 1;
  const wide = columns === 'trip' ? 7 : columns <= 900 ? 16 : columns <= 1800 ? 24 : 40;
  const colW = Math.max(3, Math.min(wide, Math.floor(WIDEST / ratio / Math.max(1, grid.count))));
  const width = grid.count * colW;
  const trips = (view === 'b' ? way.b : way.a)?.trips ?? NO_TRIPS;

  // The marks along the top: each hour, at the column where it starts.
  const hours = useMemo(() => {
    const out: { col: number; label: string }[] = [];
    if (columns === 'trip') {
      let last = -1;
      trips.forEach((start, col) => {
        const hour = Math.floor(start / 3600);
        if (hour !== last) out.push({ col, label: formatSecs(hour * 3600) });
        last = hour;
      });
    } else {
      for (let col = 0; col < grid.count; col++) {
        const secs = (grid.first + col) * columns;
        if (secs % 3600 === 0) out.push({ col, label: formatSecs(secs) });
      }
    }
    // Labels are about 34 px wide: leave out any that would run into the one before.
    let edge = -Infinity;
    return out.filter((h) => {
      if (h.col * colW < edge) return false;
      edge = h.col * colW + 40;
      return true;
    });
  }, [columns, trips, grid.first, grid.count, colW]);

  useEffect(() => {
    for (const panel of panels) {
      const canvas = canvases.current.get(panel.id);
      if (canvas)
        drawGrid(canvas, panel.id, {
          cellsA: grid.cellsA,
          cellsB: grid.cellsB,
          first: grid.first,
          count: grid.count,
          rows,
          colW,
          rowH: ROW,
          how,
          theme,
        });
    }
  });

  const cellAt = (row: number, col: number): [Cell | undefined, Cell | undefined] => {
    const key = cellKey(row, grid.first + col);
    return [grid.cellsA.get(key), grid.cellsB.get(key)];
  };
  const shown = at && at.row < rows && at.col < grid.count && at.panel < panels.length ? at : null;
  let readout = 'Point at a square, or click the grid and use the arrow keys, to read its figures.';
  if (shown) {
    const [a, b] = cellAt(shown.row, shown.col);
    const where = `${way.stations[shown.row].name}, ${columnLabel(grid.first + shown.col, columns, trips)}`;
    const single = columns === 'trip' ? (view === 'b' ? b : a) : null;
    readout =
      columns === 'trip'
        ? `${where}: ${single ? cellText(single, how) : 'does not call here'}`
        : way.b
          ? `${where}. This run: ${cellText(a, how)}. Other run: ${cellText(b, how)}. ${changeText(a, b, how)}`
          : `${where}: ${cellText(a, how)}`;
  }

  const move = (rowBy: number, colBy: number) => {
    const from = shown ?? { panel: 0, row: 0, col: 0 };
    const next = {
      panel: from.panel,
      row: Math.max(0, Math.min(rows - 1, from.row + (shown ? rowBy : 0))),
      col: Math.max(0, Math.min(grid.count - 1, from.col + (shown ? colBy : 0))),
    };
    setAt(next);
    // Keep the square in view, clear of the names on the left and the hours along the top.
    const box = scroller.current;
    const canvas = canvases.current.get(panels[next.panel].id);
    if (!box || !canvas) return;
    const left = canvas.offsetLeft + next.col * colW;
    const top = canvas.offsetTop + next.row * ROW;
    if (left < box.scrollLeft + canvas.offsetLeft) box.scrollLeft = left - canvas.offsetLeft;
    else if (left + colW > box.scrollLeft + box.clientWidth)
      box.scrollLeft = left + colW - box.clientWidth;
    if (top < box.scrollTop + 26) box.scrollTop = top - 26;
    else if (top + ROW > box.scrollTop + box.clientHeight)
      box.scrollTop = top + ROW - box.clientHeight;
  };

  if (!rows || !grid.count)
    return <p className="note">{label ? 'Nothing to show.' : 'Nobody rode this direction.'}</p>;

  return (
    <>
      <p className="how-full-readout small" aria-live="polite">
        {readout}
      </p>
      <div
        className="how-full-scroll"
        ref={scroller}
        tabIndex={0}
        role="application"
        aria-label={`${label ?? `How full, ${way.from} to ${way.to}`}: ${rows} rows down, ${grid.count} columns of time across. Arrow keys move from square to square.`}
        onKeyDown={(e) => {
          const by: Record<string, [number, number]> = {
            ArrowUp: [-1, 0],
            ArrowDown: [1, 0],
            ArrowLeft: [0, -1],
            ArrowRight: [0, 1],
          };
          const step = by[e.key];
          if (!step) return;
          e.preventDefault();
          move(step[0], step[1] * (e.shiftKey ? 4 : 1));
        }}
      >
        <div className="how-full-inner">
          <div className="how-full-hours">
            <span className="how-full-corner" />
            <span className="how-full-hour-track" style={{ width }}>
              {hours.map((h) => (
                <i key={h.col} style={{ left: h.col * colW }}>
                  {h.label}
                </i>
              ))}
            </span>
          </div>
          {panels.map((panel, index) => (
            <div key={panel.id}>
              {(panels.length > 1 || names.b) && (
                <div className="how-full-panel-title small">
                  <span>{panel.title}</span>
                </div>
              )}
              <div className="how-full-panel">
                <ol className="how-full-names">
                  {way.stations.map((s, row) => (
                    <li
                      key={s.id}
                      className={`ellipsis${shown?.row === row ? ' on' : ''}`}
                      title={s.name}
                    >
                      {s.name}
                    </li>
                  ))}
                </ol>
                <div className="how-full-canvas" style={{ width, height: rows * ROW }}>
                  <canvas
                    ref={(el) => {
                      if (el) canvases.current.set(panel.id, el);
                      else canvases.current.delete(panel.id);
                    }}
                    style={{ width, height: rows * ROW }}
                    onMouseMove={(e) => {
                      const box = e.currentTarget.getBoundingClientRect();
                      const col = Math.floor((e.clientX - box.left) / colW);
                      const row = Math.floor((e.clientY - box.top) / ROW);
                      if (col < 0 || row < 0 || col >= grid.count || row >= rows) return;
                      if (at?.panel !== index || at.row !== row || at.col !== col)
                        setAt({ panel: index, row, col });
                    }}
                  />
                  {shown && (
                    <i
                      className="how-full-cursor"
                      style={{
                        left: shown.col * colW - 1,
                        top: shown.row * ROW - 1,
                        width: colW + 1,
                        height: ROW + 1,
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
