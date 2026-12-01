import { moveItem } from '@gtfs-editor/core';
import { useEffect, useState } from 'react';
import type { BuilderStop } from '../../app/store-types.ts';
import { shortStop, Tag } from '../../shared/ui/parts.tsx';
import { pickStop } from '../builder.ts';
import { StopSearch } from './StopSearch.tsx';

/**
 * The stops of the stop pattern being changed, in calling order. Each row can be taken off, moved
 * up or down (by its buttons or by dragging it) and marked to be replaced by the next stop picked
 * on the map or found by name.
 */
export function StopList({
  stops,
  original,
  color,
  modeId,
  replacing,
  onStops,
  onReplacing,
}: {
  stops: BuilderStop[];
  original: BuilderStop[];
  color: string;
  modeId: string;
  /** The row marked to be replaced, or null. */
  replacing: number | null;
  /** The list after a move or a removal. The mark comes off, as rows have changed places. */
  onStops: (stops: BuilderStop[]) => void;
  onReplacing: (row: number | null) => void;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const wasThere = new Set(original.map((s) => s.id));
  const move = (from: number, to: number) => {
    const next = moveItem(stops, from, to);
    if (next !== stops) onStops(next);
  };

  // Escape calls off a replacement.
  useEffect(() => {
    if (replacing === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onReplacing(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replacing, onReplacing]);

  return (
    <ol className="stops reshape-stops">
      {stops.map((s, i) => {
        const name = shortStop(s.name);
        const marked = replacing === i;
        return (
          <li
            key={`${s.id}-${i}`}
            className={[marked ? 'replacing' : '', over === i && dragged !== i ? 'drop-here' : '']
              .join(' ')
              .trim()}
            draggable={replacing === null}
            onDragStart={(e) => {
              setDragged(i);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(i));
            }}
            onDragOver={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) move(dragged, i);
              setDragged(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragged(null);
              setOver(null);
            }}
          >
            <span className="stop-time">{i + 1}</span>
            <span className="stop-dot" style={{ borderColor: `#${color}` }} />
            <span className="stop-name">
              {name}
              {!wasThere.has(s.id) && <Tag kind="info">new</Tag>}
              {marked && (
                <span className="replace-how">
                  <span className="muted small">
                    Click the stop on the map that takes its place,
                  </span>
                  <StopSearch modeId={modeId} near={s} onPick={pickStop} />
                </span>
              )}
            </span>
            <span className="stop-actions">
              <button
                className="skip-button always"
                title="Move this stop one place earlier"
                aria-label={`Move ${name} up`}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                className="skip-button always"
                title="Move this stop one place later"
                aria-label={`Move ${name} down`}
                disabled={i === stops.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button
                className="skip-button always"
                title={
                  marked
                    ? 'Leave this stop where it is'
                    : 'Put another stop in this place: click it on the map or find it by name'
                }
                aria-label={marked ? `Cancel replacing ${name}` : `Replace ${name}`}
                aria-pressed={marked}
                onClick={() => onReplacing(marked ? null : i)}
              >
                {marked ? 'Cancel' : 'Replace'}
              </button>
              <button
                className="skip-button always"
                title="Take this stop off the line"
                aria-label={`Remove ${name}`}
                disabled={stops.length <= 2}
                onClick={() => onStops(stops.filter((_, k) => k !== i))}
              >
                Remove
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
