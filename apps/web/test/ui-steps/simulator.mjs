// ui-smoke steps 1b and 18: the passenger simulator. A BAU run near the start of the test, and a
// scenario run against it at the end, once the scenario has been edited.
import assert from 'node:assert/strict';
import { readBauResults } from './simulator-results.mjs';
import { setUpAndRunBau } from './simulator-wizard.mjs';

/** Step 1b. Answers whether the BAU run was made, which step 18 needs to know. */
export async function simulatorBau(ctx) {
  const { waitFor, step, goTo, api, APP } = ctx;
  // 1b. The passenger simulator (docs/simulator-plan.md, phase S4): make up a few journeys, run them
  // through the published timetable in Newcastle, read the summary, look one person up, and see
  // passengers on a line and on a trip. Needs the journey router (`npm run router:dev`).
  const simStatus = await api('/api/sim/status');
  let simBauMade = false;
  if (!simStatus.router || process.env.UI_SKIP === 'sim') {
    step(
      simStatus.router
        ? 'simulator: left out (UI_SKIP=sim)'
        : 'simulator: the journey router is not running (not checked)',
    );
  } else {
    await setUpAndRunBau(ctx);

    await readBauResults(ctx);
    simBauMade = true;

    await goTo(APP);
    await waitFor(
      `Number(document.querySelector('.moving-count')?.textContent.replace(/,/g, '')) > 100`,
      'vehicles on the map again',
      60000,
    );
  }
  return simBauMade;
}

/** Step 18. `simBauMade` is what `simulatorBau` answered. */
export async function simulatorScenario(ctx, simBauMade) {
  const { js, waitFor, click, key, text, shot, step, pane, choose } = ctx;
  // 18. A scenario run, set up in the wizard against the BAU run of step 1b. The scenario is the one
  // this test has been editing; the same people are sent through it.
  if (simBauMade) {
    await pane('Simulate');
    await click('.sim-head button', 'New simulation');
    await waitFor(`!!document.querySelector('.sim-wizard')`, 'the wizard');
    assert.match(
      await text('.sim-choice.on'),
      /scenario on screen/,
      'with a scenario open, a scenario run is already chosen',
    );
    await click('.sim-footer button', 'Next');
    await waitFor(
      `!!document.querySelector('.sim-wizard select[aria-label="BAU run to compare with"]')`,
      'the BAU runs to compare with',
    );
    assert.ok(
      await choose('.sim-wizard select[aria-label="BAU run to compare with"]', 'UI test BAU'),
      'the BAU run made earlier is offered',
    );
    await waitFor(
      `/Newcastle/.test(document.querySelector('.sim-report')?.textContent ?? '')`,
      'what is taken from that BAU run',
    );
    assert.match(
      await text('.sim-report'),
      /Walk to another stop: 500 m/,
      'what is taken from the BAU run is shown, not asked for',
    );
    await click('.sim-footer button', 'Next');
    assert.match(await text('.sim-settings'), /before they give up/);
    await click('.sim-footer button', 'Next');
    await shot('sim-wizard-scenario-check');
    await click('.sim-footer button', 'Run the simulation');
    await waitFor(`!document.querySelector('.sim-wizard')`, 'the wizard to close', 20000);
    await waitFor(
      `/Against the published timetable/.test(document.querySelector('.sim-summary')?.textContent ?? '')`,
      'the scenario run to finish',
      300000,
    );
    await shot('sim-scenario-summary');
    step(
      `scenario run against the BAU run: ${(await text('.sim-summary .scenario-section')).replace('Against the published timetable', '').slice(0, 90)}`,
    );

    // The library lists the run; it can be removed from there.
    await pane('Simulate');
    await click('.sim-head button', 'Library');
    await waitFor(
      `[...document.querySelectorAll('.sim-run')].some((r) => r.textContent.includes('UI test BAU'))`,
      'the run in the library',
    );
    assert.match(
      await js(
        `[...document.querySelectorAll('.sim-run')].find((r) => r.textContent.includes('UI test BAU')).textContent`,
      ),
      /ui-test/,
      'who made it is shown',
    );
    assert.equal(
      await js(
        `(() => { const rows = [...document.querySelectorAll('.sim-run')]; const i = rows.findIndex((r) => r.querySelector('strong').textContent === 'UI test BAU'); return rows[i + 1]?.style.marginLeft; })()`,
      ),
      '22px',
      'the scenario run is listed under its BAU run',
    );
    await shot('sim-library');
    await js(
      `[...document.querySelectorAll('.sim-run')].find((r) => r.textContent.includes('UI test BAU')).querySelector('.sim-run-tools button:last-of-type').click()`,
    );
    await waitFor(
      `[...document.querySelectorAll('.sim-run button')].some((b) => b.textContent.startsWith('Remove, though'))`,
      'the second click to remove',
    );
    await click('.sim-run button', 'Remove, though 1 run depends on it');
    await waitFor(
      `![...document.querySelectorAll('.sim-run strong')].some((r) => r.textContent === 'UI test BAU')`,
      'the run to go from the library',
      30000,
    );
    assert.equal(
      await js(
        `[...document.querySelectorAll('.sim-run')].some((r) => r.textContent.includes('scenario'))`,
      ),
      true,
      'the scenario run stays, without its BAU run',
    );
    await key('Escape', 'Escape', 0, 27);
    step(
      'the library lists the scenario run under its BAU run, and removes the BAU run on the second click',
    );
  }
}
