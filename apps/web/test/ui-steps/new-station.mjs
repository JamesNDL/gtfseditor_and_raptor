// ui-smoke steps 11c and 11d: add a new station to the line "UI1" by clicking the map, and the
// one-way loop the drawing panel offers.
import assert from 'node:assert/strict';

export async function newStationAndLoop(ctx) {
  const { sleep, waitFor, mouse, clickAt, find, click, type, text, shot, step } = ctx;
  // 11c. Add a station that does not exist yet by naming it and clicking the map, and run the line to it.
  await click('.inspector .button', 'Change route');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Change the route'`,
    'the route-changing panel again',
  );
  const stopsNow = await waitFor(
    `document.querySelectorAll('.inspector .stops li').length`,
    "the line's stops",
  );
  // The panel is still settling when the link first appears, and a click can land where the link was.
  for (let i = 0; i < 5 && !(await find('.new-stop input')); i++) {
    await click('.new-stop-link');
    await sleep(400);
  }
  await click('.new-stop input');
  await type('UI Halt');
  await click('.new-stop .button', 'Place it on the map');
  await waitFor(
    `document.querySelector('.new-stop')?.textContent.includes('Now click the map')`,
    'the prompt to click the map',
  );
  await mouse('mouseMoved', 700, 620, { buttons: 0 });
  await sleep(200);
  assert.match(await text('.map-tooltip'), /Click to place UI Halt here/);
  await clickAt(700, 620);
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('7 changes')`,
    'the new station to be added',
    30000,
  );
  await waitFor(
    `document.querySelectorAll('.inspector .stops li').length === ${stopsNow + 1}`,
    'the new station to join the line',
  );
  assert.ok(
    (await text('.inspector .stops')).includes('UI Halt'),
    'the new station is listed by name',
  );
  await waitFor(
    `document.querySelector('.reshape-preview')?.textContent.includes('1 stop added')`,
    'the preview with the new station',
    30000,
  );
  await shot('new-station');
  await click('.inspector .button', 'trips');
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('8 changes')`,
    'the line to run to the new station',
    60000,
  );
  await shot('line-to-new-station');
  step('new station named, placed with a click on the map, and added to the line');

  // 11d. The drawing panel offers a one-way loop, which needs a third stop.
  if (await find('.inspector .icon-button')) await click('.inspector .icon-button');
  await click('.draw-button', 'Draw a line');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Draw a new line'`,
    'the drawing panel again',
  );
  await click('.inspector .timeline-check', 'One-way loop');
  await waitFor(
    `[...document.querySelectorAll('.inspector .button')].some((b) => b.textContent.includes('Pick at least three stops'))`,
    'the loop to ask for three stops',
  );
  assert.ok(
    (await text('.inspector .form')).includes('one way round'),
    'the frequency is described as one way round',
  );
  step('the drawing panel offers a one-way loop');
  await click('.inspector .icon-button');
}
