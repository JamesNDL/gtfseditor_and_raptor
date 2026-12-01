// ui-smoke step 1b, first half: make up journeys in the wizard, rename the set from "Manage", and
// run them through the published timetable. Called from simulator.mjs.
import assert from 'node:assert/strict';

export async function setUpAndRunBau(ctx) {
  const { js, waitFor, mouse, find, click, text, shot, step, pane, choose, fill } = ctx;
  await pane('Simulate');
  await click('.sim-head button', 'New simulation');
  await waitFor(`!!document.querySelector('.sim-wizard')`, 'the wizard');
  assert.match(
    await text('.sim-choice.on'),
    /published timetable/,
    'with no scenario open, a BAU run is already chosen',
  );
  await click('.sim-footer button', 'Next');
  await fill('.sim-wizard input[aria-label="How many journeys to make up"]', '2500');
  // The area can be dragged on the map: the wizard steps aside and comes back with the box.
  await click('.sim-wizard button', 'Draw on the map');
  await waitFor(
    `document.querySelector('.sim-wizard')?.offsetParent === null`,
    'the wizard to step aside',
  );
  await mouse('mouseMoved', 700, 300, { buttons: 0 });
  await mouse('mousePressed', 700, 300);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', 700 + i * 40, 300 + i * 30);
  await shot('sim-drawing-a-box');
  await mouse('mouseReleased', 940, 480);
  await waitFor(
    `document.querySelector('.sim-wizard')?.offsetParent != null`,
    'the wizard to come back',
  );
  // The wizard is back a moment before the box it was given is chosen in the list.
  await waitFor(
    `/box of my own/.test(document.querySelector('.sim-wizard select[aria-label="Area of the run"]')?.selectedOptions[0]?.textContent ?? '')`,
    'the drawn box to be chosen',
    8000,
  ).catch(() => {});
  assert.match(
    await js(
      `document.querySelector('.sim-wizard select[aria-label="Area of the run"]').selectedOptions[0].textContent`,
    ),
    /box of my own/,
  );
  assert.match(
    await text('.sim-wizard'),
    /-3\d\.\d+, 15\d\.\d+ to -3\d\.\d+, 15\d\.\d+/,
    'the box drawn is shown',
  );
  assert.equal(
    await js(`!!document.querySelector('.inspector h2')`),
    false,
    'drawing the box opened nothing on the map',
  );
  assert.ok(
    await choose('.sim-wizard select[aria-label="Area of the run"]', 'Newcastle'),
    'the Newcastle area is offered',
  );
  assert.match(
    await js(
      `document.querySelector('.sim-wizard select[aria-label="Area of the run"]').selectedOptions[0].textContent`,
    ),
    /Newcastle/,
  );
  await click('.sim-wizard button', 'Make up');
  // The first time, the router has to load the published timetable before it can make journeys up.
  await waitFor(
    `/2,500 journeys by/.test(document.querySelector('.sim-report')?.textContent ?? '')`,
    'the made-up journeys',
    240000,
  );
  assert.match(
    await js(
      `document.querySelector('.sim-wizard select[aria-label="Area of the run"]').selectedOptions[0].textContent`,
    ),
    /Newcastle/,
    'the area chosen stays chosen',
  );
  // "Manage" lists the sets of journeys, newest first; the one just made up is renamed there, and
  // the drop-down names it by its new name and when it was added. Then it is named back.
  await click('.sim-wizard button', 'Manage');
  await waitFor(
    `document.querySelectorAll('.journey-sets li').length > 0`,
    'the list of sets of journeys',
  );
  const setName = await text('.journey-sets li:first-child .journey-set .grow div');
  const chosenSet = `document.querySelector('.sim-wizard select[aria-label="Journeys to simulate"]').selectedOptions[0].textContent`;
  for (const name of ['UI test journeys', setName]) {
    await click('.journey-sets li:first-child .small-button', 'Rename');
    await fill('.journey-sets input', name);
    await click('.journey-sets .small-button', 'Save');
    await waitFor(
      `${chosenSet}.startsWith(${JSON.stringify(`${name} · 2,500 journeys · `)}) && /\\d{4}/.test(${chosenSet})`,
      `the drop-down to show "${name}" and when it was added`,
    );
    if (name !== setName) await shot('sim-journey-sets');
  }
  assert.ok(
    await find('.journey-sets li:first-child .small-button', 'Delete'),
    'each set can be deleted',
  );
  await click('.sim-wizard button', 'Manage');
  await waitFor(`!document.querySelector('.journey-sets')`, 'the list to fold away');
  step('a set of journeys renamed from "Manage", and named back');
  await shot('sim-wizard-who-and-where');
  await click('.sim-footer button', 'Next');
  assert.match(
    await text('.sim-settings'),
    /500 m, about 11 min/,
    'the walk to another stop starts at 500 m',
  );
  await click('.sim-footer button', 'Next');
  await fill('.sim-wizard input[aria-label="Name of the run"]', 'UI test BAU');
  await fill('.sim-wizard input[aria-label="Your name"]', 'ui-test');
  // Journeys made up for an area lie inside it: the last step must not say that none do.
  await waitFor(
    `/about 2,500 journeys, the 100% of journey ends inside Newcastle/.test(document.querySelector('.sim-wizard')?.textContent ?? '')`,
    'the journeys counted inside the area',
    30000,
  );
  await shot('sim-wizard-check');
  await click('.sim-footer button', 'Run the simulation');
  await waitFor(`!document.querySelector('.sim-wizard')`, 'the wizard to close', 20000);
  await waitFor(`!!document.querySelector('.sim-going')`, 'the run in progress');
  await waitFor(
    `!!document.querySelector('.sim-stats')`,
    'the run to finish and its summary to show',
    240000,
  );
  const travel = await text('.sim-stats .stat-value');
  assert.ok(Number(travel.replace(/,/g, '')) > 500, `people travel: ${travel}`);
  assert.match(await text('.sim-summary'), /Journey time/);
  await shot('sim-summary');
  step(`simulation set up in the wizard and run: ${travel} of 2,500 made-up people travel`);
}
