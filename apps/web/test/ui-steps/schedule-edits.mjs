// ui-smoke steps 2 to 9: pause, search for a line, change a frequency (which starts the
// scenario), undo and redo, retime a trip, skip a stop, drag on the trip diagram, open a station.
import assert from 'node:assert/strict';

export async function scheduleEdits(ctx) {
  const {
    sleep,
    js,
    waitFor,
    mouse,
    clickAt,
    find,
    click,
    type,
    key,
    text,
    shot,
    step,
    findOnMap,
  } = ctx;
  // 2. Space pauses.
  await clickAt(800, 300); // focus the page without hitting a panel
  await sleep(300);
  await js(`document.activeElement?.blur()`);
  await key(' ', 'Space', 0, 32);
  await sleep(300);
  const paused = await text('.clock-time');
  await sleep(1300);
  assert.equal(await text('.clock-time'), paused, 'Space pauses the clock');
  step('Space pauses the clock');
  if (await find('.inspector .icon-button')) await click('.inspector .icon-button');

  // 3. Search for a line and open it.
  await click('.search-input');
  await type('T1');
  await click('.search-results button', 'T1');
  await waitFor(
    `document.querySelector('.inspector h2')?.textContent.includes('T1')`,
    'the T1 panel',
  );
  await waitFor(`document.querySelectorAll('.bands tbody tr').length === 5`, 'the frequency card');
  const tripsBefore = await text('.inspector .tile-value');
  await shot('line-open');
  step(`search opens T1 (${tripsBefore} trips), with the frequency card`);

  // 4. Change the daytime frequency: the first edit starts a scenario by itself.
  const daytime = await find('.bands tbody tr:nth-child(3) input');
  await clickAt(daytime.x, daytime.y);
  await type('20');
  await click('.inspector .button', 'Apply to 1 part');
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('1 change')`,
    'the change to be applied',
    60000,
  );
  assert.equal(await js(`document.querySelector('.scenario .error-text')?.textContent ?? ''`), '');
  await waitFor(
    `document.querySelector('.impact-row')?.textContent.includes('T1')`,
    'the impact list',
  );
  const tripsAfter = await waitFor(
    `(() => { const v = document.querySelector('.inspector .tile-value')?.textContent; return v && v !== ${JSON.stringify(tripsBefore)} ? v : null; })()`,
    'the trip count to change',
  );
  await shot('frequency-changed');
  step(
    `frequency change applied without creating a scenario first: ${tripsBefore} to ${tripsAfter} trips`,
  );

  // 5. Ctrl+Z undoes, Ctrl+Y redoes.
  await js(`document.activeElement?.blur()`);
  await key('z', 'KeyZ', 2, 90);
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('0 changes')`,
    'undo',
    30000,
  );
  await waitFor(
    `document.querySelector('.inspector .tile-value')?.textContent === ${JSON.stringify(tripsBefore)}`,
    'the trip count to return',
  );
  await key('y', 'KeyY', 2, 89);
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('1 change')`,
    'redo',
    30000,
  );
  step('Ctrl+Z undoes and Ctrl+Y redoes');

  // 6. Open a trip from the list and move it five minutes later.
  await click('.inspector .rows.clickable .row .time');
  await waitFor(`!!document.querySelector('.edit-tools')`, 'the trip tools');
  const timesBefore = await text('.inspector .title-row .muted');
  await click('.edit-tools .speeds button', '+5 min');
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('2 changes')`,
    'the retime',
    30000,
  );
  await waitFor(
    `document.querySelector('.inspector .title-row .muted')?.textContent !== ${JSON.stringify(timesBefore)}`,
    'the trip to show its new time',
  );
  assert.ok((await text('.edit-tools h3')).includes('changed'), 'the trip is tagged as changed');
  step(
    `trip retimed with a button: "${timesBefore.split(' · ')[0]}" became "${(await text('.inspector .title-row .muted')).split(' · ')[0]}"`,
  );

  // 7. Skip a stop.
  const durationBefore = (await text('.inspector .title-row .muted')).split(' · ')[1];
  const row = await find('.stops li:nth-child(4)');
  await mouse('mouseMoved', row.x, row.y, { buttons: 0 });
  await click('.stops li:nth-child(4) .skip-button');
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('3 changes')`,
    'the skip',
    30000,
  );
  await waitFor(
    `document.querySelector('.stops li:nth-child(4)')?.textContent.includes('passes through')`,
    'the stop to show as passed through',
  );
  step(
    `stop skipped: trip was ${durationBefore}, now ${(await text('.inspector .title-row .muted')).split(' · ')[1]}`,
  );

  // 8. Trip diagram: drag a trip sideways.
  await click('.inspector .badge-button');
  await click('.inspector .button', 'Trip diagram');
  await waitFor(`!!document.querySelector('.timeline-canvas')`, 'the trip diagram');
  await sleep(2500);
  const canvas = await js(
    `(() => { const r = document.querySelector('.timeline-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`,
  );
  let grab = null;
  for (let fy = 0.3; fy < 0.9 && !grab; fy += 0.07) {
    for (let fx = 0.35; fx < 0.9 && !grab; fx += 0.03) {
      const x = canvas.x + canvas.w * fx;
      const y = canvas.y + canvas.h * fy;
      await mouse('mouseMoved', x, y, { buttons: 0 });
      await sleep(40);
      if ((await js(`document.querySelector('.timeline-canvas').style.cursor`)) === 'pointer')
        grab = { x, y };
    }
  }
  assert.ok(grab, 'found a trip line to drag on the diagram');
  await mouse('mousePressed', grab.x, grab.y);
  for (let dx = 8; dx <= 64; dx += 8) await mouse('mouseMoved', grab.x + dx, grab.y);
  const dragTip = await text('.timeline-tooltip');
  await shot('dragging');
  await mouse('mouseReleased', grab.x + 64, grab.y);
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('4 changes')`,
    'the drag to apply',
    30000,
  );
  await shot('after-drag');
  step(`trip dragged on the diagram (tooltip while dragging: "${dragTip}")`);
  await click('.tl-panel .icon-button');

  // 9. Click a station on the map.
  const station = await findOnMap(/click for station details/, {
    x0: 640,
    x1: 1100,
    y0: 120,
    y1: 380,
  });
  assert.ok(station, 'found a station on the map by hovering');
  await clickAt(station.x, station.y);
  await waitFor(
    `[...document.querySelectorAll('.inspector h3')].some((h) => h.textContent.includes('Lines that call here'))`,
    'the station panel',
  );
  await click('.inspector .button', 'Platform chart');
  await waitFor(
    `document.querySelector('.timeline-tabs .on')?.textContent === 'Platforms'`,
    'the platform chart',
  );
  await waitFor(
    `(document.querySelector('.timeline-context')?.textContent ?? '').length > 2`,
    'the station name',
  );
  step(
    `station click opens its details on the right, and its platform chart from there: ${station.tip.split(' · ')[0]}`,
  );
  await shot('station');
  await click('.tl-panel .icon-button');
}
