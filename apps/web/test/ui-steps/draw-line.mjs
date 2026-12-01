// ui-smoke steps 10, 11 and 11b: draw the line "UI1" through two stations, open the fleet
// screen, and change the route of the new line.
import assert from 'node:assert/strict';

export async function drawAndChangeLine(ctx) {
  const { sleep, js, waitFor, mouse, clickAt, click, type, key, text, shot, step, findOnMap } = ctx;
  // 10. Draw a new line through two stations.
  await click('.draw-button');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Draw a new line'`,
    'the drawing panel',
  );
  await js(
    `(() => { const s = document.querySelector('.inspector select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'train'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );
  const first = await findOnMap(/click to add/, { x0: 640, x1: 1100, y0: 120, y1: 250 });
  assert.ok(first, 'found a first station to add');
  await clickAt(first.x, first.y);
  await waitFor(
    `document.querySelectorAll('.inspector .stops li').length === 1`,
    'the first stop to be listed',
  );
  let second = null;
  for (const box of [
    { x0: 640, x1: 1100, y0: first.y + 40, y1: 420 },
    { x0: 640, x1: first.x - 40, y0: 120, y1: 420 },
  ]) {
    const candidate = await findOnMap(/click to add/, box);
    if (candidate && candidate.tip !== first.tip) {
      second = candidate;
      break;
    }
  }
  assert.ok(second, 'found a second station to add');
  await clickAt(second.x, second.y);
  await waitFor(
    `document.querySelectorAll('.inspector .stops li').length === 2`,
    'the second stop to be listed',
  );
  await click('.inspector .form input');
  await type('UI1');
  await shot('drawing');
  await click('.inspector .button', 'Create the line');
  await waitFor(
    `document.querySelector('.inspector h2') && document.querySelector('.inspector .badge')?.textContent === 'UI1'`,
    'the new line to open',
    60000,
  );
  await shot('new-line');
  step(
    `new line drawn by clicking two stations: ${first.tip.split(' · ')[0]} to ${second.tip.split(' · ')[0]}, ${await text('.inspector .tile-value')} trips`,
  );

  // 11. Fleet screen opens and closes with Escape.
  await click('.brand .button', 'Fleet');
  await waitFor(
    `document.querySelectorAll('.fleet-table tbody tr').length > 5`,
    'the vehicle catalogue',
  );
  await shot('fleet');
  await key('Escape', 'Escape', 0, 27);
  await waitFor(`!document.querySelector('.fleet')`, 'the catalogue to close');
  step('fleet screen opens and closes with Escape');

  // 11b. Change the route of the line just drawn: add a third station by clicking it, then take a stop off again.
  await click('.inspector .button', 'Change route');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Change the route'`,
    'the route-changing panel',
  );
  await waitFor(
    `document.querySelectorAll('.inspector .stops li').length === 2`,
    "the line's two stops",
  );
  // The map has zoomed to fit the line's two stations; zoom out a step so that their neighbours are in view.
  await click('.maplibregl-ctrl-zoom-out');
  await sleep(1500);
  let third = await findOnMap(/click to add to the line/, { x0: 380, x1: 1100, y0: 150, y1: 760 });
  // Two neighbouring stations make a short line and a close view; step out again until another station shows.
  for (let i = 0; i < 2 && !third; i++) {
    await click('.maplibregl-ctrl-zoom-out');
    await sleep(1500);
    third = await findOnMap(/click to add to the line/, { x0: 380, x1: 1100, y0: 150, y1: 760 });
  }
  assert.ok(third, 'found a station that is not on the line yet');
  await clickAt(third.x, third.y);
  await waitFor(
    `document.querySelectorAll('.inspector .stops li').length === 3`,
    'the added stop to be listed',
  );
  await waitFor(
    `document.querySelector('.reshape-preview')?.textContent.includes('1 stop added')`,
    'the preview of the change',
    30000,
  );
  const previewText = (await text('.reshape-preview')).replace(/\s+/g, ' ');
  await shot('reshaping');
  await mouse('mouseMoved', third.x, third.y, { buttons: 0 });
  await sleep(200);
  assert.match(
    await text('.map-tooltip'),
    /click to take it off the line/,
    'a stop on the line offers to come off',
  );
  await click('.inspector .button', 'trips');
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('6 changes')`,
    'the route change to apply',
    60000,
  );
  await waitFor(
    `document.querySelector('.inspector h2') && document.querySelector('.inspector .badge')?.textContent === 'UI1'`,
    'the line to reopen',
  );
  await shot('reshaped');
  step(`route changed by clicking ${third.tip.split(' · ')[0]}: ${previewText.slice(0, 160)}`);
}
