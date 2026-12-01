// ui-smoke step 11b2: duplicate the line "UI1", recolour the copy, move and replace stops of one
// of its stop patterns, and undo the duplicate.
import assert from 'node:assert/strict';

export async function duplicateLine(ctx) {
  const { js, waitFor, find, click, type, key, text, shot, step } = ctx;
  // 11b2. Duplicate the line, open one of the copy's stop patterns from the Stop patterns tab, move
  // a stop and mark one to be replaced, then put everything back (BRD duplicate-line, main flow).
  await click('.inspector .button', 'Duplicate line');
  await waitFor(
    `document.querySelector('.duplicate-line input')?.value === 'UI1 copy'`,
    'the form with the name of the copy',
  );
  await shot('duplicate-line');
  await click('.duplicate-line .button', 'Duplicate');
  await waitFor(
    `document.querySelector('.inspector .badge')?.textContent === 'UI1 copy'`,
    'the copy to open',
    60000,
  );
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('7 changes')`,
    'the duplicate to be listed as a change',
    30000,
  );
  assert.ok(await find('.inspector .link', 'Rename'), 'a line the scenario made can be renamed');
  // The copy is given a colour of its own in the colour box; the badge follows. A colour is not an
  // edit, so the count of changes stays.
  await js(`(() => {
    const box = document.querySelector('.inspector .line-colour input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, '#ffd400');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    `getComputedStyle(document.querySelector('.inspector .badge')).backgroundColor === 'rgb(255, 212, 0)'`,
    'the badge to take the new colour',
  );
  assert.ok(
    (await text('.scenario-actions')).includes('7 changes'),
    'a new colour is not counted as a change',
  );
  await shot('recoloured-line');
  await click('.inspector .tabs button', 'Stop patterns');
  await click('.inspector .stop-pattern .row');
  await waitFor(
    `document.querySelector('.inspector strong')?.textContent === 'Change the route'`,
    'Change route to open from the stop pattern',
  );
  const nameAt = (i) =>
    `document.querySelectorAll('.inspector .reshape-stops li .stop-name')[${i}]?.firstChild?.textContent`;
  const firstWas = await waitFor(nameAt(0), "the stop pattern's stops");
  assert.equal(
    await js(
      `[...document.querySelectorAll('.inspector .timeline-check')].find((l) => l.textContent.includes('other direction'))?.querySelector('input').checked`,
    ),
    false,
    'the other direction is not changed unless asked',
  );
  assert.equal(
    await js(
      `[...document.querySelectorAll('.inspector .timeline-check')].find((l) => l.textContent.includes("line's vehicles again"))?.querySelector('input').checked`,
    ),
    true,
    "the line's vehicles are worked out again with the change unless that is switched off",
  );
  await click('.inspector .reshape-stops li:first-child [aria-label$=" down"]');
  await waitFor(`${nameAt(1)} === ${JSON.stringify(firstWas)}`, 'the first stop to move down');
  await click('.inspector .reshape-stops li:nth-child(2) [aria-label$=" up"]');
  await waitFor(`${nameAt(0)} === ${JSON.stringify(firstWas)}`, 'the stop to move back up');
  await click('.inspector .reshape-stops li:first-child .skip-button', 'Replace');
  await waitFor(
    `!!document.querySelector('.inspector .reshape-stops li.replacing .stop-search input')`,
    'the row to be marked, with its search box',
  );
  await shot('replacing-a-stop');
  await click('.inspector .reshape-stops li.replacing .skip-button', 'Cancel');
  await waitFor(
    `!document.querySelector('.inspector .reshape-stops li.replacing')`,
    'the replacement to be called off',
  );
  // Replace the first stop for real: mark it, find another station by name, and pick it. (A station
  // whose first word a stop on the line shares is passed over: picking the station of the stop in
  // the row rightly changes nothing.) The row
  // takes the new stop, the mark comes off, and as the first stop changed the preview offers the
  // choice of which times trips keep. Nothing is applied: the panel is closed afterwards.
  await click('.inspector .reshape-stops li:first-child .skip-button', 'Replace');
  const secondWas = await js(nameAt(1));
  await click('.inspector .reshape-stops li.replacing .stop-search input');
  await type('Station');
  await waitFor(
    `document.querySelectorAll('.inspector .stop-search-results button').length > 1`,
    'stations found by name',
  );
  const onLine = await js(
    `[...document.querySelectorAll('.inspector .reshape-stops li .stop-name')].map((n) => n.firstChild.textContent.match(/[A-Za-z]+/)?.[0])`,
  );
  const pickedName = await js(`(() => {
    const onLine = ${JSON.stringify(onLine)};
    const other = [...document.querySelectorAll('.inspector .stop-search-results button')]
      .find((b) => !onLine.includes(b.textContent.match(/[A-Za-z]+/)?.[0]));
    if (!other) return null;
    other.click();
    return other.textContent.trim();
  })()`);
  assert.ok(pickedName, 'a station that is not on the line was found by name');
  await waitFor(
    `!document.querySelector('.inspector .reshape-stops li.replacing') && ${nameAt(0)} !== ${JSON.stringify(firstWas)}`,
    'the picked stop to take the place of the first',
  );
  assert.ok(
    (await js(nameAt(0))).startsWith(pickedName.split(' ')[0]),
    `the first row now holds ${pickedName}`,
  );
  assert.equal(await js(nameAt(1)), secondWas, 'the row below is as it was');
  assert.equal(
    await js(`document.querySelectorAll('.inspector .reshape-stops li').length`),
    onLine.length,
    'no row was added or lost',
  );
  await waitFor(
    `/1 stop added, 1 removed/.test(document.querySelector('.reshape-preview')?.textContent ?? '') && !!document.querySelector('.inspector .trip-times')`,
    'the preview of the replacement, with the choice of trip times',
    30000,
  );
  await shot('replaced-first-stop');
  await click('.inspector .icon-button');
  await waitFor(
    `document.querySelector('.inspector .badge')?.textContent === 'UI1 copy'`,
    'the copy again',
  );
  await key('z', 'KeyZ', 2, 90);
  await waitFor(
    `document.querySelector('.scenario-actions')?.textContent.includes('6 changes')`,
    'the duplicate to be undone',
    30000,
  );
  await click('.inspector .link', 'Back');
  await waitFor(
    `document.querySelector('.inspector h2') && document.querySelector('.inspector .badge')?.textContent === 'UI1'`,
    'the original line again',
  );
  step('line duplicated; a stop moved and marked for replacing from the Stop patterns tab; undone');
}
