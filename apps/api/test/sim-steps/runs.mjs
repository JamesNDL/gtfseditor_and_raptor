// sim.e2e steps: the runs. A BAU run bounded to Newcastle, scenario runs against it (before and
// after an edit), and a run with capacity made from the BAU run's kept plans.
import assert from 'node:assert/strict';
import { API, call, get, ok, step, done } from '../sim-e2e-client.mjs';

/** Leaves the finished BAU run in `ctx` as `bau`. */
export async function bauRun(ctx) {
  const { B, made, newcastle, folder, uploaded, first } = ctx;
  // ---- a BAU run, bounded to Newcastle ---------------------------------------
  assert.equal(
    (
      await call('POST', '/api/sim-runs', {
        baselineId: B,
        demandSetId: uploaded.id,
        settings: { giveUpSecs: 600 },
      })
    ).status,
    400,
    'a BAU run cannot be given a scenario setting',
  );
  let bau = await ok('POST', '/api/sim-runs', {
    baselineId: B,
    demandSetId: uploaded.id,
    areaId: newcastle.id,
    folderId: folder.id,
    madeBy: 'e2e',
  });
  made.runs.push(bau.id);
  assert.equal(bau.kind, 'bau');
  assert.equal(bau.name, 'BAU bounded Newcastle and the Hunter');
  assert.ok(['queued', 'preparing', 'running'].includes(bau.state));
  bau = await done(bau.id);
  assert.equal(bau.outOfDate, false);
  assert.equal(bau.madeBy, 'e2e');
  assert.equal(bau.area.name, 'Newcastle and the Hunter');
  assert.equal(
    bau.summary.demand.rowsRefused,
    2,
    'the row that cannot be read and the row with the unknown stop',
  );
  assert.equal(bau.summary.demand.rows, 1502);
  assert.equal(bau.summary.people.ok + bau.summary.people.noJourney, 1541);
  assert.equal(bau.madeUp, false);
  assert.equal(
    bau.capacities.trips,
    bau.capacities.placeholderOrAssumed,
    'every capacity is a placeholder for now, and the run says so',
  );
  // Nobody waits half a day: a start in the small hours with nothing running for four hours is no journey.
  const early = await get(`/api/sim-runs/${bau.id}/journeys?user=e2e-early`);
  assert.equal(early.length, 1);
  if (early[0].status === 'ok')
    assert.ok(
      early[0].waitSecs + (early[0].depart - early[0].start) <= 4 * 3600,
      'nobody waits more than four hours in all',
    );
  else assert.match(early[0].noJourneyReason, /longer wait than the limit|nothing gets there/);
  assert.equal(
    bau.summary.stops.changedAtOrigin,
    0,
    'on the published timetable nobody changes stop',
  );
  assert.ok(
    bau.timetableId.startsWith(`b${B}-a`),
    'the router holds the timetable cut to the area under its own id',
  );
  assert.ok(bau.resultRows > 3000);
  step(
    `BAU run: ${bau.summary.people.ok} of ${bau.summary.demand.people} travel; ${bau.resultRows} rows copied in`,
  );

  // The counts in the database are the counts in the summary.
  const crowd = await get(`/api/sim-runs/${bau.id}/journeys?user=e2e-crowd`);
  assert.equal(crowd.length, 1);
  assert.equal(crowd[0].people, 40);
  const someone = await get(`/api/sim-runs/${bau.id}/journeys?user=${first[0]}`);
  assert.ok(someone.length >= 1);
  const travelled = [...crowd, ...someone].find((j) => j.status === 'ok');
  if (travelled) {
    const ride = travelled.legs.find((l) => l.kind === 'ride');
    assert.ok(
      ride.tripId && ride.fromStop && ride.routeName !== undefined,
      "legs carry the editor's own trips and stops",
    );
    const loads = await get(`/api/sim-runs/${bau.id}/trips/${ride.tripId}`);
    assert.ok(loads.length >= 2 && loads.some((l) => l.load >= travelled.people));
    assert.ok(
      loads.every((l) => l.stop),
      'every stop of the trip is one the editor knows',
    );
    const activity = await get(`/api/sim-runs/${bau.id}/stops/${ride.fromStopId}`);
    assert.ok(activity.reduce((sum, q) => sum + q.boardings, 0) >= travelled.people);
    // The trip belongs to the published day, so the editor's own trip page opens it.
    assert.equal((await get(`/api/trips/${ride.tripId}`)).id, ride.tripId);
  }
  const file = await fetch(`${API}/api/sim-runs/${bau.id}/files/journeys.csv.gz`);
  assert.equal(file.status, 200);
  assert.ok((await file.arrayBuffer()).byteLength > 1000);
  step("one person looked up; a trip's loads and a stop's activity read from the database");
  Object.assign(ctx, { bau });
}

/** Leaves `scenario`, and the runs `same` (unedited) and `edited`, in `ctx`. */
export async function scenarioRuns(ctx) {
  const { B, made, bau, uploaded, folder } = ctx;
  // ---- a scenario run against it ---------------------------------------------
  const scenario = await ok('POST', '/api/scenarios', { baselineId: B, name: 'e2e simulator' });
  made.scenarios.push(scenario.id);
  assert.equal(
    (await call('POST', `/api/sim-runs?s=${scenario.id}`, {})).status,
    400,
    'a scenario run needs its BAU run named',
  );
  assert.equal(
    (
      await call('POST', `/api/sim-runs?s=${scenario.id}`, {
        bauRunId: bau.id,
        settings: { walkMetres: 900 },
      })
    ).status,
    400,
    'a scenario run cannot choose what its BAU run decides',
  );
  let same = await ok('POST', `/api/sim-runs?s=${scenario.id}`, {
    bauRunId: bau.id,
    madeBy: 'e2e',
  });
  made.runs.push(same.id);
  same = await done(same.id);
  assert.equal(same.kind, 'scenario');
  assert.equal(same.bauRunId, bau.id);
  assert.equal(same.demandSetId, uploaded.id, 'the same people as the BAU run');
  assert.deepEqual(same.area, bau.area, 'and the same area');
  assert.equal(same.folderId, folder.id, 'filed with its BAU run');
  assert.equal(same.summary.againstBau.compared, bau.summary.people.ok);
  assert.equal(
    same.summary.againstBau.later + same.summary.againstBau.sooner,
    0,
    "an unedited scenario changes nobody's arrival",
  );
  assert.equal(same.summary.stops.changedAtOrigin, 0);
  step('scenario run on an unedited scenario: the same people, nobody moved');

  // Edit the scenario: the run made on it is now out of date, and the BAU run is not.
  const routes = await get(`/api/baselines/${B}/routes`);
  const line = routes
    .filter((r) => r.modeId === 'train')
    .sort((a, b) => b.tripCount - a.tripCount)[0];
  const trips = await get(`/api/routes/${line.id}/trips`);
  const edit = await call('POST', `/api/scenarios/${scenario.id}/edits`, {
    kind: 'shift',
    tripIds: [trips[0].id],
    delta: 300,
    ripple: 'none',
  });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal((await get(`/api/sim-runs/${same.id}`)).outOfDate, true);
  assert.equal((await get(`/api/sim-runs/${bau.id}`)).outOfDate, false);
  assert.equal(
    (await call('POST', '/api/sim-runs', { fromRunId: same.id })).status,
    409,
    'capacity cannot be added to an out-of-date run',
  );
  let edited = await ok('POST', `/api/sim-runs?s=${scenario.id}`, {
    bauRunId: bau.id,
    name: 'e2e after the edit',
    settings: { giveUpSecs: null },
  });
  made.runs.push(edited.id);
  edited = await done(edited.id);
  assert.equal(edited.outOfDate, false);
  assert.notEqual(edited.timetableVersion, same.timetableVersion);
  await ok('POST', `/api/scenarios/${scenario.id}/undo`);
  assert.equal(
    (await get(`/api/sim-runs/${edited.id}`)).outOfDate,
    true,
    'undoing the edit puts the run out of date too',
  );
  await ok('POST', `/api/scenarios/${scenario.id}/redo`);
  assert.equal(
    (await get(`/api/sim-runs/${edited.id}`)).outOfDate,
    false,
    'and redoing it brings the run back',
  );
  step(
    'editing the scenario marks its earlier run out of date; a new run is of the edited timetable',
  );
  Object.assign(ctx, { scenario, same, edited });
}

/** Leaves the run with capacity in `ctx` as `crowded`. */
export async function capacityRun(ctx) {
  const { made, bau } = ctx;
  // ---- capacity from the BAU run's kept plans --------------------------------
  let crowded = await ok('POST', '/api/sim-runs', { fromRunId: bau.id, settings: { fullAt: 0.5 } });
  made.runs.push(crowded.id);
  crowded = await done(crowded.id);
  assert.equal(crowded.capacity, true);
  assert.equal(crowded.plansRunId, bau.id);
  assert.equal(crowded.kind, 'bau');
  assert.equal(crowded.summary.capacity, true);
  assert.equal(
    crowded.summary.people.ok + crowded.summary.people.stranded + crowded.summary.people.noJourney,
    1541,
  );
  step(
    `capacity from kept plans: ${crowded.summary.capacityResults.timesLeftBehind} times left behind at half capacity`,
  );
  Object.assign(ctx, { crowded });
}
