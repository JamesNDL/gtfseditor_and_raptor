import { clearVia } from '../path-via.ts';

/**
 * How the path of a road line's new stretches is chosen, beyond the router's own choice: pulled
 * through points by dragging it on the map, or along the roads the other direction uses.
 */
export function PathChoices({
  pulled,
  likeOtherWay,
  onLikeOtherWay,
}: {
  /** How many points the path has been pulled through. */
  pulled: number;
  likeOtherWay: boolean;
  onLikeOtherWay: (on: boolean) => void;
}) {
  return (
    <div className="path-choices">
      <label
        className="timeline-check"
        title="Where a new stretch runs between places the other direction's path also passes, it takes that path, turned round, in place of the router's choice. One-way streets are not checked."
      >
        <input
          type="checkbox"
          checked={likeOtherWay}
          onChange={(e) => onLikeOtherWay(e.target.checked)}
        />
        New stretches use the roads the other direction uses
      </label>
      <p className="muted small">
        Drag the dashed path on the map to send it along another road.
        {pulled > 0 && (
          <>
            {' '}
            Pulled through {pulled} point{pulled === 1 ? '' : 's'}: drag one to move it, click it to
            take it away, or{' '}
            <button className="link" onClick={clearVia}>
              put the path back
            </button>
            .
          </>
        )}
      </p>
    </div>
  );
}
