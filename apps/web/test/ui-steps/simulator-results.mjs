// ui-smoke step 1b, second half: one person looked up, passenger figures on a line and a trip,
// and the results window with its map layers. Called from simulator.mjs.
import assert from 'node:assert/strict';

export async function readBauResults(ctx) {
  const { sleep, js, waitFor, click, text, shot, step, pane, fill, goTo, api, APP, baseline } = ctx;
  // One person, by their id, listed and drawn on the map.
  const simRun = (await api(`/api/sim-runs?baseline=${baseline.id}`)).find(
    (r) => r.name === 'UI test BAU',
  );
  let rider = null;
  for (let n = 1; n < 400 && !rider; n++) {
    const user = `u${String(n).padStart(7, '0')}`;
    const journeys = await api(`/api/sim-runs/${simRun.id}/journeys?user=${user}`);
    const journey = journeys.find(
      (j) => j.status === 'ok' && j.legs.some((l) => l.kind === 'ride' && l.routeId),
    );
    if (journey) rider = { user, ride: journey.legs.find((l) => l.kind === 'ride' && l.routeId) };
  }
  assert.ok(rider, 'someone rides something');
  await pane('Simulate');
  await fill('.sim-person input', rider.user);
  await click('.sim-person button', 'Find');
  await waitFor(`document.querySelectorAll('.sim-journeys li').length > 0`, 'their journeys');
  assert.match(await text('.sim-journeys'), / from .+ to /);
  await sleep(1200);
  await shot('sim-one-person');
  step(`one person looked up by user_id (${rider.user}) and drawn on the map`);

  // A link names the run, so passenger figures show on the line and the trip it opens.
  await goTo(`${APP}/#route=${rider.ride.routeId}&sim=${simRun.id}`);
  await waitFor(
    `/passengers a day/.test(document.querySelector('.inspector .sim-figures')?.textContent ?? '')`,
    'passengers on the line panel',
    60000,
  );
  const onLine = await text('.inspector .sim-figures .tile-value');
  await shot('sim-line-passengers');
  await goTo(`${APP}/#trip=${rider.ride.tripId}&sim=${simRun.id}`);
  await waitFor(
    `document.querySelectorAll('.inspector .sim-loads li').length >= 2`,
    'passengers along the trip',
    60000,
  );
  await shot('sim-trip-passengers');
  step(`passenger figures on a line (${onLine} a day) and along a trip`);

  // The results window on that run (docs/simulator-plan.md, section 18), and its flows on the map.
  await goTo(`${APP}/#sim=${simRun.id}&results=1`);
  await waitFor(
    `/people travel/.test(document.querySelector('.results')?.textContent ?? '')`,
    'the results window',
    60000,
  );
  await click('.results .tabs button', 'Lines');
  await waitFor(
    `document.querySelectorAll('.results-line-table tbody tr').length > 0`,
    'lines in the results',
    60000,
  );
  const resultLines = await js(`document.querySelectorAll('.results-line-table tbody tr').length`);
  await shot('sim-results-lines');
  await click('.map-key .chips button', 'Passenger flow');
  await waitFor(
    `/Width is passengers: the widest is/.test(document.querySelector('.map-key')?.textContent ?? '')`,
    'passenger flow on the map',
    120000,
  );
  await sleep(1500);
  await shot('sim-results-flow');
  step(`results window: ${resultLines} lines listed, and passenger flow drawn on the map`);

  // Travel patterns and People, one person drawn, a line's riders followed, and vehicles by how full.
  await click('.results .tabs button', 'Travel patterns');
  await waitFor(
    `/Passengers boarding, by mode/.test(document.querySelector('.results-body')?.textContent ?? '') && document.querySelectorAll('.results-compare li').length > 5`,
    'travel patterns',
    60000,
  );
  await shot('sim-results-patterns');
  await click('.results .tabs button', 'People');
  await waitFor(
    `document.querySelectorAll('.results-people-table tbody tr').length > 0`,
    'people in the results',
    60000,
  );
  const listed = await js(`document.querySelectorAll('.results-people-table tbody tr').length`);
  await click('.results-people-table tbody tr');
  await waitFor(
    `document.querySelectorAll('.results-journeys li').length > 0`,
    'the journey of one of them',
    30000,
  );
  await sleep(1500);
  await shot('sim-results-person');
  await click('.results-line-card .icon-button');
  await click('.results .tabs button', 'Lines');
  await click('.results-line-table tbody tr');
  await click('.results-line-card button', 'Its passengers on the map');
  await waitFor(
    `/people:/.test(document.querySelector('.map-key')?.textContent ?? '') && /where they start/.test(document.querySelector('.map-key')?.textContent ?? '')`,
    'the riders of a line followed on the map',
    120000,
  );
  const followed = (await text('.map-key')).match(/([\d,]+) people:/)?.[1];
  await sleep(1500);
  await shot('sim-results-through');
  await click('.map-key button', 'Pick again');
  await waitFor(
    `/Click a stretch or a stop/.test(document.querySelector('.map-key')?.textContent ?? '')`,
    'the stretches to pick from',
  );
  await sleep(600); // the key changes height as its words change; let it settle before clicking in it
  await click('.map-key .chips button', 'How full');
  await waitFor(
    `/under half/.test(document.querySelector('.map-key')?.textContent ?? '') && !/Working it out/.test(document.querySelector('.map-key')?.textContent ?? '')`,
    'vehicles coloured by how full',
    120000,
  );
  await sleep(1000);
  await shot('sim-results-vehicles');
  step(
    `results window: travel patterns, ${listed} people listed and one drawn, ${followed} riders of a line followed on the map, vehicles coloured by how full`,
  );
}
