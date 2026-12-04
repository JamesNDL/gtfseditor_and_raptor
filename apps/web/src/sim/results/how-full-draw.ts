// Draws one how-full grid on a canvas: a run's squares by how full, or the change between runs.
import {
  STEP_EMPTY,
  STEP_UNKNOWN,
  cellKey,
  cellStep,
  changeOf,
  changeStep,
  type Cell,
  type How,
} from '@gtfs-editor/core';
import { FULL_COLOURS, UNKNOWN_COLOUR, changeColour } from './how-full.ts';

export interface GridDrawing {
  /** The squares of this run and of the other run, keyed by cellKey. */
  cellsA: Map<number, Cell>;
  cellsB: Map<number, Cell>;
  /** The first column shown, and how many. */
  first: number;
  count: number;
  rows: number;
  colW: number;
  rowH: number;
  how: How;
  theme: 'dark' | 'light';
}

/** Sizes the canvas and draws run a, run b, or the change of a against b. */
export function drawGrid(canvas: HTMLCanvasElement, what: 'a' | 'b' | 'change', g: GridDrawing) {
  const ratio = window.devicePixelRatio || 1;
  const width = g.count * g.colW;
  const height = g.rows * g.rowH;
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const style = getComputedStyle(document.documentElement);
  const hairline = style.getPropertyValue('--border').trim() || '#888';
  const ink = style.getPropertyValue('--text').trim() || '#000';
  const surface = style.getPropertyValue('--surface').trim() || '#fff';
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const w = g.colW - (g.colW >= 6 ? 1 : 0);
  const h = g.rowH - 1;

  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.count; col++) {
      const key = cellKey(row, g.first + col);
      const a = g.cellsA.get(key);
      const b = g.cellsB.get(key);
      const x = col * g.colW;
      const y = row * g.rowH;
      const outline = (dash: boolean) => {
        ctx.strokeStyle = hairline;
        ctx.lineWidth = 1;
        ctx.setLineDash(dash ? [2, 2] : []);
        ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), h - 1);
        ctx.setLineDash([]);
      };

      if (what === 'change') {
        const change = changeOf(a, b, g.how);
        if (change.kind === 'none') continue;
        if (change.kind === 'both' && change.points !== null) {
          ctx.fillStyle = changeColour(g.theme, changeStep(change.points));
          ctx.fillRect(x, y, w, h);
          continue;
        }
        // Not known: a dashed outline. In one run only: an outline with a stroke that rises to
        // the right for this run and falls for the other (FR-12).
        outline(change.kind === 'both');
        if (change.kind === 'both') continue;
        ctx.strokeStyle = ink;
        ctx.beginPath();
        if (change.kind === 'onlyA') {
          ctx.moveTo(x + 1, y + h - 1);
          ctx.lineTo(x + w - 1, y + 1);
        } else {
          ctx.moveTo(x + 1, y + 1);
          ctx.lineTo(x + w - 1, y + h - 1);
        }
        ctx.stroke();
        continue;
      }

      const cell = what === 'a' ? a : b;
      if (!cell) continue;
      const step = cellStep(cell, g.how);
      if (step === STEP_EMPTY) outline(false);
      else {
        ctx.fillStyle = step === STEP_UNKNOWN ? UNKNOWN_COLOUR : FULL_COLOURS[g.theme][step];
        ctx.fillRect(x, y, w, h);
      }
      if (cell.leftBehind > 0) {
        // Left behind: a dot ringed in the panel's colour, so it shows on any square (FR-13).
        const r = Math.max(1.5, Math.min(3.5, w / 2 - 1));
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.strokeStyle = surface;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
}
