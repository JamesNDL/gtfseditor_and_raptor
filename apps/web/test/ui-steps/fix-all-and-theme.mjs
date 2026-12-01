// ui-smoke steps 12 to 15: clashes and "Fix all", the tools in view on the map, a trip added
// from the line panel, and the light version.
import assert from 'node:assert/strict';

export async function fixAllAndTheme(ctx) {
  const { sleep, js, waitFor, click, type, key, text, shot, step, pane } = ctx;
  // 12. Clashes and "Fix all".
  const clashes = Number(
    (
      await js(
        `[...document.querySelectorAll('.scenario-stat')].find((s) => s.textContent.includes('clashes'))?.querySelector('.stat-value')?.textContent ?? '0'`,
      )
    ).replace(/,/g, ''),
  );
  if (clashes > 0) {
    await pane('Timetable');
    await click('.scenario .button', 'Fix all');
    // The Fix all button is disabled while fixes are being applied, and disappears when none are left.
    const fixAllBusy = `(() => { const b = [...document.querySelectorAll('.scenario .button')].find((x) => x.textContent.trim() === 'Fix all'); return !!b && b.disabled; })()`;
    await sleep(1500);
    await waitFor(`!${fixAllBusy}`, 'fix all to finish', 400000);
    await sleep(1500);
    await waitFor(`!${fixAllBusy}`, 'fix all to settle', 400000);
    const left = Number(
      (
        await js(
          `[...document.querySelectorAll('.scenario-stat')].find((s) => s.textContent.includes('clashes'))?.querySelector('.stat-value')?.textContent ?? '0'`,
        )
      ).replace(/,/g, ''),
    );
    await shot('after-fix-all');
    step(`Fix all: ${clashes} clashes before, ${left} after`);
  } else {
    step('no clashes to fix');
  }

  // 13. The two tools are on the map, in view however far the scenario panel is scrolled.
  await js(
    `(() => { const b = document.querySelector('.scenario-body'); if (b) b.scrollTop = b.scrollHeight; })()`,
  );
  await sleep(200);
  const toolsVisible = await js(`['.draw-button', '.close-button'].every((c) => {
    const b = document.querySelector('.map-tools ' + c);
    if (!b) return false;
    const r = b.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && (top === b || b.contains(top));
  })`);
  assert.ok(toolsVisible, 'the drawing and closing tools should be in view on the map');
  step('the drawing and closing tools are in view on the map');

  // 14. A trip added to a line from its panel, at a typed time.
  await click('.search-input');
  await type('T1');
  await waitFor(`document.querySelectorAll('.search-results button').length > 0`, 'search results');
  await click('.search-results button');
  await waitFor(
    `[...document.querySelectorAll('.inspector .edit-row')].some((r) => r.textContent.includes('Add a trip at'))`,
    'the add-a-trip row',
  );
  await click('.inspector .edit-row .button', 'Add');
  await waitFor(
    `(document.querySelector('.inspector h3')?.textContent ?? '').includes('Edit this trip')`,
    'the new trip to open',
    60000,
  );
  assert.match(
    await text('.inspector .title-row .muted'),
    /^12:00/,
    'the new trip leaves at the time typed',
  );
  step(
    `trip added from the line panel: ${(await text('.inspector .title-row .muted')).split(' · ')[0]}`,
  );
  await key('z', 'KeyZ', 2, 90);
  await sleep(1500);

  // 15. The light version, and back.
  await click('.button', 'Light');
  await waitFor(`document.documentElement.dataset.theme === 'light'`, 'the light theme');
  await waitFor(`!!document.querySelector('.maplibregl-canvas')`, 'the map to be rebuilt');
  await sleep(4000);
  const panelColour = await js(
    `getComputedStyle(document.querySelector('.panel')).backgroundColor`,
  );
  assert.equal(panelColour, 'rgb(255, 255, 255)', 'panels are white in the light version');
  await shot('light-theme');
  await click('.button', 'Dark');
  await waitFor(`document.documentElement.dataset.theme === 'dark'`, 'the dark theme');
  step('the light version switches on and off');
}
