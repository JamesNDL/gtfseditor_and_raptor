import { useApi, type RouteDetail } from '../../shared/api-client.ts';
import { isRoadMode, startReshape } from '../builder.ts';
import { Badge, fmt } from '../../shared/ui/parts.tsx';
import { NewStopTool } from '../NewStopTool.tsx';
import { applyEdit } from '../../scenarios/scenario-client.ts';
import { useStore } from '../../app/store.ts';
import { StopList } from './StopList.tsx';
import { TripTimes } from './TripTimes.tsx';
import { viaOf } from '../path-via.ts';
import { INSERT_AT } from './insert-at.ts';
import { PathChoices } from './PathChoices.tsx';
import { PatternChoice } from './PatternChoice.tsx';
import { WhichTrips } from './WhichTrips.tsx';
import { useReshapePreview } from './use-reshape-preview.ts';
import '../editing.css';

/** Shown while a stop pattern's stops are being changed: add, remove, move or replace stops. */
export function ReshapePanel() {
  const builder = useStore((s) => s.builder);
  const busy = useStore((s) => s.editBusy);
  const error = useStore((s) => s.editError);
  const set = useStore((s) => s.set);
  const reshape = builder?.reshape ?? null;
  const route = useApi<RouteDetail>(reshape ? `/api/routes/${reshape.routeId}` : null);

  const stopKey = builder ? builder.stops.map((s) => s.id).join(',') : '';
  const roads = !!builder && isRoadMode(builder.modeId);
  // Only some trips, and none ticked yet: the path is still worked out and drawn, as for every
  // trip, but there is nothing to change.
  const noneTicked = reshape?.tripIds?.length === 0;
  const request =
    reshape && builder
      ? JSON.stringify({
          patternId: reshape.patternId,
          stopIds: builder.stops.map((s) => s.id),
          followRoads: builder.followRoads,
          direct: roads && reshape.direct,
          bothWays: reshape.bothWays,
          keepStart: reshape.keepStart,
          via: roads ? viaOf(builder) : [],
          likeOtherWay: roads && reshape.likeOtherWay,
          ...(reshape.tripIds?.length && { tripIds: reshape.tripIds }),
        })
      : null;

  const { preview, hint, working } = useReshapePreview(request);

  if (!builder || !reshape) return null;

  const update = (patch: Partial<typeof builder>) => set({ builder: { ...builder, ...patch } });
  const option = (patch: Partial<typeof reshape>) => update({ reshape: { ...reshape, ...patch } });
  const cancel = () => set({ builder: null, builderPath: null, placing: null });
  const pulled = roads ? viaOf(builder).length : 0;
  const changed = pulled > 0 || stopKey !== reshape.original.map((s) => s.id).join(',');
  const r = route.data;
  const other = preview?.otherWay ?? null;

  return (
    <aside className="panel inspector" aria-label="Change route">
      <div className="inspector-nav">
        <strong>Change the route</strong>
        <button className="icon-button" onClick={cancel} aria-label="Cancel">
          ✕
        </button>
      </div>
      <div className="inspector-body">
        <div className="title-row">
          <Badge color={builder.color}>{builder.name}</Badge>
          <div className="muted">
            Click a stop on the map to add it to the line. Click a stop that is already on the line,
            or "Remove" below, to take it off. Drag a stop in the list, or use its arrows, to move
            it. "Replace" puts another stop in its place.
          </div>
        </div>

        {r && (
          <PatternChoice
            route={r}
            patternId={reshape.patternId}
            onPattern={(patternId) =>
              void startReshape(
                {
                  id: reshape.routeId,
                  name: builder.name,
                  modeId: builder.modeId,
                  color: builder.color,
                },
                patternId,
                reshape.tripIds !== null,
              )
            }
            onStops={(stops) => update({ stops, reshape: { ...reshape, replacing: null } })}
          />
        )}

        <section>
          <div className="section-head">
            <h3>A clicked stop goes</h3>
            <div className="speeds">
              {INSERT_AT.map((o) => (
                <button
                  key={o.id}
                  className={reshape.insertAt === o.id ? 'on' : ''}
                  title={o.title}
                  onClick={() => option({ insertAt: o.id })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <label className="timeline-check">
            <input
              type="checkbox"
              checked={reshape.bothWays}
              onChange={(e) => option({ bothWays: e.target.checked })}
            />
            {reshape.tripIds
              ? 'Also change the trip each of these vehicles runs next'
              : 'Change the other direction to match'}
          </label>
          <label
            className="timeline-check"
            title="A changed trip may end later, or somewhere else, so that its vehicle cannot run its next trip. With this on, only those trips are moved: to a vehicle of the line with spare time, or to a new one. Every other trip stays on its vehicle, and the timetable is not touched. Without it every trip stays on its vehicle, and the ones that no longer fit show as clashes."
          >
            <input
              type="checkbox"
              checked={reshape.replan}
              onChange={(e) => option({ replan: e.target.checked })}
            />
            Move trips their vehicle can no longer run
          </label>
          {roads && (
            <PathChoices
              pulled={pulled}
              likeOtherWay={reshape.likeOtherWay}
              onLikeOtherWay={(likeOtherWay) => option({ likeOtherWay })}
            />
          )}
          <label className="timeline-check">
            <input
              type="checkbox"
              checked={builder.followRoads}
              onChange={(e) => update({ followRoads: e.target.checked })}
            />
            New stretches follow{' '}
            {roads
              ? 'roads'
              : builder.modeId === 'ferry'
                ? 'existing ferry routes'
                : 'existing track'}
          </label>
          {roads && (
            <label
              className="timeline-check"
              title="Otherwise the bus keeps to its published path and simply does not stop"
            >
              <input
                type="checkbox"
                checked={reshape.direct}
                onChange={(e) => option({ direct: e.target.checked })}
              />
              Where stops are removed, take the direct road
            </label>
          )}
        </section>

        <WhichTrips
          routeId={reshape.routeId}
          patternId={reshape.patternId}
          tripIds={reshape.tripIds}
          onChange={(tripIds) => option({ tripIds })}
        />

        <section className="reshape-preview">
          <h3>What this does</h3>
          {!changed ? (
            <p className="muted">Nothing yet. The line is as published.</p>
          ) : preview && noneTicked ? (
            <p className="muted">
              The new path is drawn on the map. Tick the trips to change, above.
            </p>
          ) : preview ? (
            <>
              <p>
                {preview.what} on {fmt(preview.trips)}
                {preview.trips < preview.ofTrips
                  ? ` of ${fmt(preview.ofTrips)} trips`
                  : ` trip${preview.trips === 1 ? '' : 's'}`}
                ; {preview.change}.
                {preview.joins && ' They join the stop pattern that already runs these stops.'}
                {preview.stretches && (
                  <span className="muted">
                    {' '}
                    {preview.stretches[0].toUpperCase() + preview.stretches.slice(1)}.
                  </span>
                )}
              </p>
              {other && 'coords' in other && (
                <p>
                  Other direction: {other.what} on {fmt(other.trips)} trip
                  {other.trips === 1 ? '' : 's'}; {other.change}.
                </p>
              )}
              {other && 'reason' in other && (
                <p className="muted">The other direction stays as it is: {other.reason}.</p>
              )}
              {other && 'same' in other && (
                <p className="muted">The other direction already matches.</p>
              )}
              {!other && reshape.bothWays && (
                <p className="muted">This stop pattern has no opposite direction to change.</p>
              )}
              {preview.firstStop ? (
                <TripTimes
                  firstStop={preview.firstStop}
                  oldFirstName={reshape.original[0].name}
                  keepStart={reshape.keepStart}
                  onChange={(keepStart) => option({ keepStart })}
                />
              ) : (
                <p className="muted small">
                  Trips keep their times at the first stop that has not changed.
                </p>
              )}
              <p className="muted small">
                {reshape.tripIds ? 'The trips not ticked, and other' : 'Other'} stop patterns of
                this line, are not touched.
              </p>
            </>
          ) : (
            <p className="muted">{working ? 'Working it out ...' : (hint ?? '')}</p>
          )}
        </section>

        <section>
          <div className="section-head">
            <h3>Stops ({builder.stops.length})</h3>
            {changed && (
              <button
                className="link"
                onClick={() =>
                  update({ stops: reshape.original, reshape: { ...reshape, replacing: null } })
                }
              >
                Put back the published stops
              </button>
            )}
          </div>
          <StopList
            stops={builder.stops}
            original={reshape.original}
            color={builder.color}
            modeId={builder.modeId}
            replacing={reshape.replacing}
            onStops={(stops) => update({ stops, reshape: { ...reshape, replacing: null } })}
            onReplacing={(replacing) => option({ replacing })}
          />
        </section>

        <NewStopTool />

        {error && <p className="error-text small">That did not work: {error}</p>}

        <div className="actions">
          <button
            className="button"
            disabled={busy || !preview || !changed || noneTicked}
            onClick={async () => {
              // The trip times choice counts only while it is on screen: when the first stop changed.
              const result = await applyEdit({
                kind: 'reshape',
                ...JSON.parse(request!),
                keepStart: reshape.keepStart && !!preview?.firstStop,
                replan: reshape.replan,
              });
              if (result) {
                set({ builder: null, builderPath: null });
                useStore.getState().open({ kind: 'route', id: reshape.routeId }, { replace: true });
              }
            }}
          >
            {busy
              ? 'Changing ...'
              : preview && changed && !noneTicked
                ? `Change ${fmt(preview.trips + (other && 'coords' in other ? other.trips : 0))} trips`
                : 'Change the line'}
          </button>
          <button className="button" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    </aside>
  );
}
