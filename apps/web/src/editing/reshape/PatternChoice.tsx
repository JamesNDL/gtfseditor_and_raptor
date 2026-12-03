import { getJson, type RouteDetail } from '../../shared/api-client.ts';
import type { BuilderStop } from '../../app/store-types.ts';
import { fmt, shortStop } from '../../shared/ui/parts.tsx';

type Pattern = RouteDetail['patterns'][number];

const label = (p: Pattern) =>
  `${shortStop(p.firstStop)} → ${shortStop(p.lastStop)} · ${p.stopCount} stops · ${fmt(p.tripCount)} trips`;

/**
 * Which of the line's stop patterns is being changed, and a way to give it the stops of another
 * stop pattern of the same direction: with some trips ticked, those trips move across to it.
 */
export function PatternChoice({
  route,
  patternId,
  onPattern,
  onStops,
}: {
  route: RouteDetail;
  patternId: number;
  onPattern: (patternId: number) => void;
  onStops: (stops: BuilderStop[]) => void;
}) {
  if (route.patterns.length < 2) return null;
  const mine = route.patterns.find((p) => p.id === patternId);
  const others = route.patterns.filter(
    (p) => p.id !== patternId && p.direction === mine?.direction,
  );
  return (
    <div className="form">
      <label className="form-wide">
        <span>Which stop pattern (this line runs {route.patterns.length})</span>
        <select
          className="day-select"
          value={patternId}
          onChange={(e) => onPattern(Number(e.target.value))}
        >
          {route.patterns.map((p) => (
            <option key={p.id} value={p.id}>
              {label(p)}
            </option>
          ))}
        </select>
      </label>
      {others.length > 0 && (
        <label className="form-wide">
          <span>Give it the stops of another stop pattern</span>
          <select
            className="day-select"
            value=""
            title="Fills the list of stops below from another stop pattern of this direction. With only some trips ticked, those trips move across to it."
            onChange={async (e) => {
              const id = Number(e.target.value);
              if (!id) return;
              const picked = await getJson<{ stops: BuilderStop[] }>(`/api/patterns/${id}/stops`);
              onStops(picked.stops);
            }}
          >
            <option value="">Choose one ...</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {label(p)}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
