// ui-smoke step 11e: close a line by drawing round a station, look at the parts it is split
// into, try part of the day, apply it and undo it.
import assert from 'node:assert/strict';

export async function closures(ctx) {
  const { js, waitFor, mouse, clickAt, find, click, key, text, shot, step, findOnMap } = ctx;
  // 11e. Close a line: draw a line on the map round a station, see what it cuts, apply it, and undo it.
  const published = (tip) => !/UI Halt/.test(tip);
  let shut = null;
  for (const box of [
    { x0: 500, x1: 1000, y0: 220, y1: 450 },
    { x0: 500, x1: 1000, y0: 450, y1: 680 },
  ]) {
    const candidate = await findOnMap(/click for station details/, box);
    if (candidate && published(candidate.tip)) {
      shut = candidate;
      break;
    }
  }
  assert.ok(shut, 'found a station to close the line at');
  const shutName = shut.tip.split(' · ')[0];
  assert.ok(
    await js(
      `(() => { const b = document.querySelector('.map-tools .close-button'); const r = b?.getBoundingClientRect(); return !!r && r.height > 30 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.close-button') === b; })()`,
    ),
    'the closing tool is in plain sight on the map',
  );
  await click('.map-tools .close-button');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Close a road or a line'`,
    'the closure panel',
  );
  assert.ok((await text('.inspector-body')).includes('Not drawn yet'), 'the panel asks for a line');
  // Four clicks round the station, and a fifth back at the start: whichever way the track runs, the line crosses it.
  // Kept small: how far the map is zoomed out here depends on the line drawn earlier, and a line
  // of more than 20 km is refused.
  const corners = [
    [-30, -30],
    [30, -30],
    [30, 30],
    [-30, 30],
    [-30, -30],
  ];
  for (const [i, [dx, dy]] of corners.entries()) {
    await clickAt(shut.x + dx, shut.y + dy);
    if (i === 0)
      await waitFor(
        `document.querySelector('.inspector-body')?.textContent.includes('One point placed')`,
        'the first point of the line',
      );
  }
  await waitFor(
    `/closed [0-9]+ m either side/.test(document.querySelector('.inspector-body')?.textContent ?? '')`,
    'the line to be drawn',
  );
  const previewReady = `/Closed near|Nothing runs through/.test(document.querySelector('.reshape-preview')?.textContent ?? '')`;
  await waitFor(previewReady, 'the preview of the closure', 180000);
  // The line cuts every kind of service it crosses. To keep this quick, leave all but the trains running.
  const kinds = await js(
    `[...document.querySelectorAll('.closure-modes label')].map((l) => l.textContent.trim())`,
  );
  for (const kind of kinds) {
    if (/^Train/.test(kind)) continue;
    await js(
      `[...document.querySelectorAll('.closure-modes label')].find((l) => l.textContent.trim() === ${JSON.stringify(kind)})?.querySelector('input').click()`,
    );
  }
  if (kinds.some((k) => !/^Train/.test(k)))
    await waitFor(
      `/leaving .* running|Nothing runs through/.test(document.querySelector('.reshape-preview')?.textContent ?? '')`,
      'the preview without the other kinds',
      180000,
    );
  const closureText = (await text('.reshape-preview')).replace(/\s+/g, ' ');
  await shot('closing');
  // Each line is split into a part on each side, named after it; one side can be dropped and brought back.
  const press = (label) =>
    js(
      `[...document.querySelectorAll('.inspector .speeds button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click()`,
    );
  const settled = `!document.querySelector('.reshape-preview .stale')`;
  const partNames = await js(
    `[...document.querySelectorAll('.closure-part strong')].map((e) => e.textContent.trim())`,
  );
  if (/Train/.test(kinds.join()))
    assert.ok(
      partNames.some((n) => /-[NSEW]$/.test(n)),
      `the parts are named after their line: ${partNames.slice(0, 6).join(', ')}`,
    );
  const sideChoices = await js(
    `[...document.querySelectorAll('[aria-label="Which side to keep"] button')].map((b) => b.textContent.trim())`,
  );
  if (partNames.length > 1 && sideChoices.length === 3) {
    await press(sideChoices[1]);
    await waitFor(
      `document.querySelectorAll('.closure-part.dropped').length > 0 && ${settled}`,
      'the parts on the other side to be dropped',
      60000,
    );
    await shot('closing-one-side');
    await press('Both');
    await waitFor(
      `document.querySelectorAll('.closure-part.dropped').length === 0 && ${settled}`,
      'both sides to be kept again',
      60000,
    );
    step(
      `split into ${partNames.slice(0, 4).join(', ')}; "${sideChoices[1]}" drops the other side, "Both" brings it back`,
    );
  }
  // The list and the map pick out the same line: pointing at a row marks it, and a part clicked on the map is kept, dropped or listed.
  const lineRow = await find('.closure-lines li');
  await mouse('mouseMoved', lineRow.x, lineRow.y, { buttons: 0 });
  await waitFor(
    `!!document.querySelector('.closure-lines li.focus')`,
    'the row under the pointer to be marked',
  );
  await shot('closing-focus');
  const onPart = await findOnMap(/click to drop this part|click to list these lines/, {
    x0: 400,
    x1: 1100,
    y0: 150,
    y1: 760,
  });
  assert.ok(onPart, 'a part of a split line can be pointed at on the map');
  await clickAt(onPart.x, onPart.y);
  await waitFor(
    `!!document.querySelector('.closure-only') || document.querySelectorAll('.closure-part.dropped').length > 0`,
    'the click on the map to act on the part',
    60000,
  );
  await shot('closing-part-clicked');
  if (await js(`!!document.querySelector('.closure-only')`))
    await js(`document.querySelector('.closure-only button').click()`);
  else {
    await clickAt(onPart.x, onPart.y);
    await waitFor(
      `document.querySelectorAll('.closure-part.dropped').length === 0 && ${settled}`,
      'a second click to keep both parts again',
      60000,
    );
  }
  step(`a part pointed at on the map (${onPart.tip.slice(0, 60)}) answers a click`);
  step(`a line drawn round ${shutName} crosses: ${kinds.join(', ') || 'nothing'}`);
  // For part of the day: the preview names the hours, and going back to all day restores it.
  await press('Part of the day');
  await waitFor(
    `/10:00 to 14:00|between those times/.test(document.querySelector('.reshape-preview')?.textContent ?? '')`,
    'the preview of a part-day closure',
    180000,
  );
  const partDayText = (await text('.reshape-preview')).replace(/\s+/g, ' ');
  assert.equal(
    await js(`document.querySelectorAll('.closure-times input[type=time]').length`),
    2,
    'a start and an end time are offered',
  );
  await shot('closing-part-day');
  await press('All day');
  await waitFor(
    `(() => { const t = document.querySelector('.reshape-preview')?.textContent ?? ''; return !/10:00 to 14:00|between those times/.test(t) && /Closed near|Nothing runs through/.test(t); })()`,
    'the all-day preview again',
    180000,
  );
  step(`part-day closure previewed: ${partDayText.slice(18, 160)}`);
  if (/Closed near/.test(closureText) && /Train/.test(kinds.join())) {
    const changesBefore = Number((await text('.scenario-actions')).match(/(\d+) change/)[1]);
    await click('.inspector .button', 'Close it and change');
    await waitFor(
      `document.querySelector('.scenario-actions')?.textContent.includes('${changesBefore + 1} changes')`,
      'the closure to apply',
      240000,
    );
    await waitFor(
      `!document.querySelector('.inspector strong') || document.querySelector('.inspector strong').textContent !== 'Close a road or a line'`,
      'the closure panel to close',
    );
    await shot('closed');
    assert.match(await text('.edits li'), /the parts run as/, 'the change names the parts');
    step(`closed at ${shutName}: ${closureText.slice(18, 200)}`);
    await js(`document.activeElement?.blur()`);
    await key('z', 'KeyZ', 2, 90);
    await waitFor(
      `document.querySelector('.scenario-actions')?.textContent.includes('${changesBefore} changes')`,
      'undo to reopen the line',
      60000,
    );
    step('Ctrl+Z reopens the line');
  } else {
    step(`closure panel answered at ${shutName}: ${closureText.slice(0, 120)}`);
    await click('.inspector .icon-button');
  }
}
