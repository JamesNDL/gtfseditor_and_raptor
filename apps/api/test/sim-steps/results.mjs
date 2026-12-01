// sim.e2e step: the results view of the runs made in runs.mjs (overview, lines, flows, places,
// travel patterns, people, "through here" and how full each vehicle is).
import assert from 'node:assert/strict';
import { call, get, step } from '../sim-e2e-client.mjs';

/** Reads only; leaves nothing in `ctx`. */
export async function results(ctx) {
  const { bau, same, edited, crowded } = ctx;
  // ---- the results view (docs/simulator-plan.md, section 18) --------------------
  const overview = await get(`/api/sim-runs/${same.id}/results/overview`);
  assert.equal(overview.vs.id, bau.id, 'a scenario run is set against its BAU run');
  assert.equal(
    overview.compared,
    bau.summary.people.ok,
    'everyone who travels in both is compared',
  );
  assert.equal(
    overview.groups.reduce((x, y) => x + y, 0),
    overview.compared,
    'and is in one group of change',
  );
  assert.equal(
    overview.groups[4],
    overview.compared,
    'an unedited scenario leaves everyone arriving when they did',
  );
  assert.equal(overview.lost.people + overview.gained, 0);
  assert.equal(
    overview.sooner.truly.people + overview.sooner.nearby.people + overview.gaveUp.people,
    0,
  );
  assert.equal(overview.net.hours, 0, 'nothing changed, so no time is lost or gained');
  assert.equal(overview.madeUp, false);
  assert.equal(
    overview.capacity.placeholder,
    overview.capacity.trips,
    'wherever crowding is shown, the placeholder capacities are known',
  );
  // Made-up people start where the router would send them, so hardly any has a nearby stop that
  // already beats their own. (The set was made on the whole network and the run is cut to an area.)
  assert.ok(
    overview.margin.people > 0 && overview.margin.beaten / overview.margin.people < 0.1,
    `${overview.margin.beaten} of ${overview.margin.people} travellers start at a stop a nearby one beats`,
  );
  assert.equal(overview.times.a.people, same.summary.people.ok);
  assert.equal(
    overview.byHour.reduce((x, h) => x + h.groups[4], 0),
    overview.compared,
    'the hours add up to the day',
  );
  const morning = await get(`/api/sim-runs/${same.id}/results/overview?from=23400&to=34200`);
  assert.ok(
    morning.compared > 0 && morning.compared < overview.compared,
    'a part of the day has part of the people',
  );
  const lineAnswer = await get(`/api/sim-runs/${same.id}/results/lines`);
  assert.deepEqual(lineAnswer.capacity, overview.capacity);
  const lineRows = lineAnswer.lines;
  assert.ok(
    lineRows.length > 0 && lineRows.every((l) => l.a === l.b),
    'every line carries what it did',
  );
  const lineDetail = await get(`/api/sim-runs/${same.id}/results/lines/${lineRows[0].id}`);
  assert.ok(lineDetail.hourly.length > 0 && lineDetail.stops.length > 0);
  assert.equal(lineDetail.went.riders, lineDetail.cameFrom.riders);
  assert.equal(
    lineDetail.went.people + lineDetail.cameFrom.people,
    0,
    'and the same people ride it',
  );
  const flows = await get(`/api/sim-runs/${same.id}/results/flows`);
  assert.ok(
    flows.links.length > 0 && flows.links.every((l) => l[2] === l[3]),
    'every stretch carries what it did',
  );
  assert.ok(
    flows.links.every((l) => flows.stops.some((s) => s[0] === l[0])),
    'and each has somewhere to be drawn',
  );
  for (const by of ['stop', '1000']) {
    const places = await get(`/api/sim-runs/${same.id}/results/places?by=${by}`);
    assert.ok(
      places.places.length > 0 && places.places.every((p) => p[5] + p[6] + p[7] + p[8] === 0),
      `nobody is affected anywhere (by ${by})`,
    );
    // Someone who walks the whole way boards nowhere, so has no stop to be placed by.
    const placed = places.places.reduce((x, p) => x + p[3], 0);
    assert.ok(placed > 0 && placed <= overview.compared, `and nobody is counted twice (by ${by})`);
  }
  // Capacity is set against the run whose plans it replays: whoever is stranded travelled before.
  const crowdedView = await get(`/api/sim-runs/${crowded.id}/results/overview`);
  assert.equal(crowdedView.vs.id, bau.id);
  assert.equal(crowdedView.lost.people, crowded.summary.people.stranded);
  assert.equal(crowdedView.lost.stranded, crowded.summary.people.stranded);
  assert.equal(
    (await get(`/api/sim-runs/${crowded.id}/results/people?who=noJourney&limit=1`)).people,
    crowded.summary.people.stranded,
  );
  assert.equal(
    (await get(`/api/sim-runs/${crowded.id}/results/people?who=gaveUp&limit=1`)).people,
    0,
  );
  // A BAU run has nothing to be set against, and says which runs it could be.
  const alone = await get(`/api/sim-runs/${bau.id}/results/overview`);
  assert.equal(alone.vs, null);
  assert.equal(alone.compared, undefined);
  assert.deepEqual(alone.others.map((o) => o.id).sort(), [same.id, edited.id, crowded.id].sort());
  assert.equal(
    (await call('GET', `/api/sim-runs/${bau.id}/results/places`)).status,
    400,
    'who is affected needs two runs',
  );
  assert.equal(
    (await get(`/api/sim-runs/${bau.id}/results/overview?vs=${same.id}`)).vs.id,
    same.id,
    'but it can be asked for',
  );
  // Travel patterns: the same boardings by mode and vehicles a journey, and nobody at another stop.
  const patterns = await get(`/api/sim-runs/${same.id}/results/patterns`);
  assert.ok(
    patterns.byMode.length > 0 && patterns.byMode.every((m) => m.a === m.b),
    'every mode carries what it did',
  );
  assert.equal(
    patterns.byMode.reduce((x, m) => x + m.a, 0),
    lineRows.reduce((x, l) => x + l.a, 0),
    'the modes add up to the lines',
  );
  assert.deepEqual(patterns.vehicles.a, patterns.vehicles.b);
  assert.equal(
    patterns.vehicles.a.reduce((x, y) => x + y, 0),
    same.summary.people.ok,
    'everyone who travels boards some number of vehicles',
  );
  assert.equal(
    patterns.stopChange.origin + patterns.stopChange.destination,
    0,
    'nobody uses another stop',
  );
  assert.ok(
    patterns.stations.length > 0 &&
      patterns.stations.every((s) => s.aOn === s.bOn && s.aOff === s.bOff),
  );
  // People: nobody's journey changed, everyone can be listed, and one of them read both ways.
  assert.equal(
    (await get(`/api/sim-runs/${same.id}/results/people`)).journeys,
    0,
    'nobody is listed as changed',
  );
  const everyone = await get(`/api/sim-runs/${same.id}/results/people?who=all&limit=5`);
  assert.equal(everyone.people, bau.summary.demand.people);
  assert.equal(everyone.rows.length, 5);
  const traveller = (await get(`/api/sim-runs/${same.id}/results/people?who=group:4&limit=1`))
    .rows[0];
  assert.ok(
    traveller.aStatus === 'ok' && traveller.bStatus === 'ok' && Math.abs(traveller.later) < 60,
  );
  assert.equal(
    (
      await get(
        `/api/sim-runs/${same.id}/results/people?who=user:${encodeURIComponent(traveller.user)}`,
      )
    ).rows.some((r) => r.journeyId === traveller.journeyId),
    true,
  );
  const bothWays = await get(
    `/api/sim-runs/${same.id}/results/people/${encodeURIComponent(traveller.journeyId)}`,
  );
  assert.equal(bothWays.a[0].arrive, bothWays.b[0].arrive, 'the same journey in both runs');
  assert.ok(bothWays.a[0].legs.length > 0);
  assert.equal(
    (await call('GET', `/api/sim-runs/${bau.id}/results/people?who=later`)).status,
    400,
    'nobody is later in a run on its own',
  );
  // Through here: the riders of the busiest stretch, of a line and of a stop, followed on the map.
  const busiest = [...flows.links].sort((x, y) => y[2] - x[2])[0];
  const through = await get(
    `/api/sim-runs/${same.id}/results/trace?who=link:${busiest[0]}-${busiest[1]}:b`,
  );
  assert.ok(
    through.people > 0 && through.people <= busiest[2],
    'the people on a stretch are no more than its passengers',
  );
  const itself = through.links.find((l) => l[0] === busiest[0] && l[1] === busiest[1]);
  assert.ok(
    itself && itself[2] === itself[3] && itself[2] >= through.people,
    'they ride that stretch in both runs',
  );
  assert.ok(
    through.links.every((l) => l[2] === l[3]),
    'and every other stretch as before',
  );
  assert.ok(
    through.origins.length > 0 && through.origins.reduce((x, o) => x + o[3], 0) <= through.people,
  );
  const riders = await get(`/api/sim-runs/${same.id}/results/trace?who=line:${lineRows[0].id}:a`);
  assert.equal(
    riders.people,
    lineDetail.went.riders,
    "a line's riders are the people its card counts",
  );
  const atStop = await get(
    `/api/sim-runs/${same.id}/results/trace?who=stop:${patterns.stations[0].id}:a`,
  );
  assert.ok(atStop.people > 0 && atStop.links.length > 0);
  assert.equal(
    (await get(`/api/sim-runs/${bau.id}/results/trace?who=line:${lineRows[0].id}:a`)).people,
    riders.people,
    'a run on its own can be followed too',
  );
  // How full each vehicle is through the day.
  const loads = await get(`/api/sim-runs/${same.id}/results/vehicle-loads`);
  assert.ok(
    loads.trips.length > 0 &&
      loads.trips.every((t) => t.length >= 5 && t.length % 2 === 1 && t[2] > 0),
    'every trip answered carries someone',
  );
  assert.ok(
    loads.trips.every((t) => t[t.length - 1] === 0),
    'and ends empty',
  );
  step(
    `results: ${overview.compared} people compared, ${lineRows.length} lines, ${flows.links.length} stretches on the map; ${through.people} people followed through the busiest stretch`,
  );
}
