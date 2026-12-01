// ui-smoke step 17b (both of them): delete a whole line and bring it back, then delete a station
// after its preview and put it back.
import assert from 'node:assert/strict';

export async function deleting(ctx) {
  const {
    sleep,
    js,
    waitFor,
    click,
    type,
    key,
    text,
    shot,
    step,
    pane,
    inApp,
    changeCount,
    api,
    baseline,
  } = ctx;
  let before;
  // 17b. Delete a whole line from its panel, in two clicks, and bring it back with Ctrl+Z.
  await key('Escape', 'Escape', 0, 27);
  await click('.search-input');
  await type('F1');
  await click('.search-results button', 'F1');
  await waitFor(
    `/Manly|Circular Quay/.test(document.querySelector('.inspector')?.textContent ?? '') && !!document.querySelector('.inspector .tile-value')`,
    'the F1 panel',
  );
  const ferryTrips = await text('.inspector .tile-value');
  before = await changeCount();
  await click('.inspector .actions button', 'Delete line');
  await click('.inspector .actions button', 'Delete all');
  await waitFor(
    `/no trips in this scenario/.test(document.querySelector('.inspector')?.textContent ?? '')`,
    'the line to be deleted',
    30000,
  );
  assert.equal(await changeCount(), before + 1);
  assert.match(await text('.edits li'), /Deleted line F1/);
  await shot('line-deleted');
  await pane('Timetable');
  await click('.scenario-actions button', 'Undo');
  await waitFor(
    `document.querySelector('.inspector .tile-value')?.textContent === ${JSON.stringify(ferryTrips)}`,
    'undo to bring the line back',
    30000,
  );
  step(`line deleted from its panel (F1, ${ferryTrips} trips) and brought back with undo`);

  // 17b. Delete a station from its panel. The preview says what happens to the trips before anything
  // changes; afterwards the panel says it is deleted, the map still has it (crossed out), and
  // "Put it back" undoes it. The station is the quietest wharf in the middle of the busiest ferry line.
  {
    const ferries = (await api(`/api/baselines/${baseline.id}/routes`))
      .filter((r) => r.modeId === 'ferry')
      .sort((a, b) => b.tripCount - a.tripCount);
    const ferry = await api(`/api/routes/${ferries[0].id}`);
    const wharves = (await api(`/api/patterns/${ferry.patterns[0].id}/stops`)).stops.slice(1, -1);
    let quiet = null;
    for (const w of wharves) {
      const s = await api(`/api/stations/${w.id}/summary`);
      if (s.calls > 0 && (!quiet || s.calls < quiet.calls)) quiet = s;
    }
    assert.ok(quiet, 'found a wharf to delete');
    await pane('Timetable');
    await js(inApp(`s.open({ kind: 'station', id: ${quiet.id} }); return true;`));
    await waitFor(
      `(document.querySelector('.inspector h2')?.textContent ?? '').includes(${JSON.stringify(quiet.name)})`,
      'the station panel',
    );
    before = await changeCount();
    await click('.inspector .actions button', 'Delete this');
    await waitFor(
      `/call there today|Nothing calls there/.test(document.querySelector('[data-testid="delete-preview"]')?.textContent ?? '')`,
      'the preview of the deletion',
      30000,
    );
    const deletePreview = await text('[data-testid="delete-preview"]');
    assert.match(
      deletePreview,
      /Nothing is re-routed, and no vehicle is added/,
      'the preview states the rule before anything changes',
    );
    assert.equal(await changeCount(), before, 'the preview changes nothing');
    await shot('delete-station-preview');
    await click('[data-testid="delete-preview"] .button.danger');
    await waitFor(
      `!!document.querySelector('[data-testid="deleted-note"]')`,
      'the station to be deleted',
      60000,
    );
    assert.equal(await changeCount(), before + 1);
    assert.match(await text('.inspector h2'), /deleted in this scenario/);
    assert.equal(
      await js(`document.querySelector('.scenario .error-text')?.textContent ?? ''`),
      '',
    );
    const openScenario = await js(inApp(`return s.scenarioId;`));
    const crossedOut = (await api(`/api/scenarios/${openScenario}/deleted-stops`)).features.map(
      (f) => f.properties.stop_id,
    );
    assert.ok(
      crossedOut.includes(quiet.id),
      "the deleted station is still in the map's data, to be drawn crossed out",
    );
    await sleep(800);
    await shot('station-deleted');
    await click('[data-testid="deleted-note"] button', 'Put it back');
    await waitFor(
      `!document.querySelector('[data-testid="deleted-note"]') && [...document.querySelectorAll('.inspector .actions button')].some((b) => b.textContent.includes('Delete this'))`,
      'undo to put the station back',
      60000,
    );
    assert.equal((await api(`/api/scenarios/${openScenario}/deleted-stops`)).features.length, 0);
    step(
      `station deleted from its panel after a preview, and put back (${quiet.name}): ${deletePreview.replace(/\s+/g, ' ').slice(0, 140)}`,
    );
  }
}
