// End-to-end check of what can be done to a line a scenario made: rename it (BRD duplicate-line
// FR-9), recolour it, and delete one of its stop patterns (FR-11).
// Usage: node apps/api/test/line-changes.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import {
  counts,
  duplicate,
  get,
  openScenario,
  send,
  step,
  twoWayBusLine,
} from './line-e2e-client.mjs';

const sc = await openScenario('line changes e2e');
const other = await openScenario('line changes e2e, another scenario');
const { baseline, routes, S, q, edit } = sc;

try {
  const line = await twoWayBusLine(routes, q);
  const copyId = (await duplicate(sc, line.id, `${line.shortName} copy`)).routeId;
  const change = (routeId, body, scenario = S) =>
    send('PATCH', `/api/scenarios/${scenario}/routes/${routeId}`, body);

  // ---- Rename (FR-9) ----
  assert.equal((await change(copyId, { name: '389X' })).status, 200);
  assert.equal((await get(`/api/routes/${copyId}${q}`)).shortName, '389X');
  assert.ok(
    (await get(`/api/baselines/${baseline.id}/routes${q}`)).some(
      (r) => r.id === copyId && r.shortName === '389X',
    ),
  );
  for (const [bad, why] of [
    ['  ', 'an empty name'],
    [null, 'a name of null'],
    [{ a: 1 }, 'a name that is not text'],
    [389, 'a name that is a number'],
  ]) {
    assert.equal((await change(copyId, { name: bad })).status, 400, `${why} is refused`);
  }
  assert.equal((await get(`/api/routes/${copyId}${q}`)).shortName, '389X', 'the name is kept');
  assert.equal((await change(line.id, { name: 'Nope' })).status, 400, 'a published line is not');
  assert.equal((await get(`/api/routes/${line.id}`)).shortName, line.shortName);
  step('a line the scenario made can be renamed; a published line cannot (AC-FR-9.1)');

  // ---- Recolour ----
  const done = await change(copyId, { color: '#ffd400' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.color, 'FFD400');
  const now = await get(`/api/routes/${copyId}${q}`);
  assert.equal(now.color, 'FFD400', 'the line panel shows the new colour');
  assert.equal(now.shortName, '389X', 'and the name is as it was');
  assert.ok(
    (await get(`/api/baselines/${baseline.id}/routes${q}`)).some(
      (r) => r.id === copyId && r.color === 'FFD400',
    ),
    'the list of lines shows it too',
  );
  assert.equal((await change(copyId, { color: 'yellow' })).status, 400, 'six hex digits');
  assert.equal((await change(line.id, { color: '#ffd400' })).status, 400, 'not a published line');
  assert.equal((await get(`/api/routes/${line.id}`)).color, line.color);
  const both = await change(copyId, { name: '389Y', color: '1F3A93' });
  assert.equal(both.status, 200);
  assert.deepEqual(
    [both.body.shortName, both.body.color],
    ['389Y', '1F3A93'],
    'name and colour can change together',
  );
  assert.equal((await change(copyId, { name: '389X' })).status, 200);
  assert.equal((await change(copyId, {})).status, 400, 'a change must say what changes');
  step('a line the scenario made can be recoloured; a published line cannot');

  // ---- Another scenario cannot change this one's line, and is not offered to ----
  assert.equal((await change(copyId, { name: 'Taken' }, other.S)).status, 400);
  assert.equal((await change(copyId, { color: '000000' }, other.S)).status, 400);
  const mine = await get(`/api/routes/${copyId}${q}`);
  assert.deepEqual([mine.shortName, mine.color], ['389X', '1F3A93'], 'nothing was changed');
  assert.equal(mine.scenarioMade, true);
  assert.equal(
    (await get(`/api/routes/${copyId}${other.q}`)).scenarioMade,
    false,
    'seen from another scenario, the line is not one it made',
  );
  assert.equal(
    (await get(`/api/routes/${copyId}`)).scenarioMade,
    false,
    'nor with no scenario open',
  );
  step("another scenario cannot rename or recolour this scenario's line");

  // ---- Delete a stop pattern (FR-11) ----
  const was = await get(`/api/routes/${copyId}${q}`);
  const gone = was.patterns[was.patterns.length - 1];
  assert.equal(
    (await other.edit({ kind: 'deletePattern', patternId: gone.id })).status,
    400,
    "another scenario cannot delete this scenario's stop pattern",
  );
  const del = await edit({ kind: 'deletePattern', patternId: gone.id });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  const after = await get(`/api/routes/${copyId}${q}`);
  assert.equal(after.tripCount, was.tripCount - gone.tripCount);
  assert.deepEqual(counts(after.patterns), counts(was.patterns.filter((p) => p.id !== gone.id)));
  assert.equal(
    (await edit({ kind: 'deletePattern', patternId: gone.id })).status,
    400,
    'a stop pattern with no trips left is refused',
  );
  await sc.undo();
  assert.deepEqual(counts((await get(`/api/routes/${copyId}${q}`)).patterns), counts(was.patterns));
  step(`delete a stop pattern, and undo (AC-FR-11.1, AC-FR-11.2): ${del.body.summary}`);

  // ---- An id that is not a number is refused in plain words, whatever the edit ----
  for (const body of [
    { kind: 'deletePattern', patternId: 'abc' },
    { kind: 'deletePattern' },
    { kind: 'duplicateLine', routeId: 'abc', name: 'X', offsetMins: 0 },
    { kind: 'deleteLine', routeId: 'abc' },
    { kind: 'reshape', patternId: 'abc', stopIds: [1, 2] },
  ]) {
    const refused = await edit(body);
    assert.equal(refused.status, 400, `${JSON.stringify(body)}: ${JSON.stringify(refused.body)}`);
    assert.doesNotMatch(refused.body.message, /bigint|syntax|NaN/, "not in the database's words");
  }
  assert.deepEqual(counts((await get(`/api/routes/${copyId}${q}`)).patterns), counts(was.patterns));
  step('an id that is not a number is refused in plain words');

  console.log('\nAll line change checks passed.');
} finally {
  await sc.remove();
  await other.remove();
}
