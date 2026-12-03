// A check any suite can run on a scenario it has finished with: copy it, then walk the copy and
// the original back through their changes side by side, and see the same timetable with every
// change made, with half of them, and with none (a look at each change took minutes). It covers
// copying whatever kinds of change the suite made (closures, new lines, deleted stops…), the
// undone ones too. The original is left at the change it was on.
import assert from 'node:assert/strict';

/** `get` answers the JSON of a GET that must work; `send` answers `{ status, body }`. */
export async function checkCopy(id, { get, send }) {
  const shape = async (scenario) => {
    const info = await get(`/api/scenarios/${scenario}`);
    const stops = await get(`/api/scenarios/${scenario}/stops`);
    const lines = await get(`/api/scenarios/${scenario}/lines`);
    return {
      head: info.head,
      edits: info.edits,
      stats: info.stats,
      conflicts: info.conflicts.length,
      // Lines the scenario made have ids of their own in the copy, so they are told apart by name.
      impact: info.impact.map(({ routeId: _routeId, ...rest }) => JSON.stringify(rest)).sort(),
      stops: stops.features.map((f) => f.properties.name).sort(),
      lines: lines.features
        .map((f) => `${f.properties.name} ${f.properties.mode} ${f.geometry.coordinates.length}`)
        .sort(),
      removed: (await get(`/api/scenarios/${scenario}/removed`)).length,
    };
  };
  const step = (scenario, way) => send('POST', `/api/scenarios/${scenario}/${way}`);

  const startedAt = (await get(`/api/scenarios/${id}`)).head;
  const made = await send('POST', `/api/scenarios/${id}/copy`, {});
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const copy = made.body.id;
  let compared = 0;
  try {
    assert.equal(made.body.head, startedAt);
    // Forward to the last change, the undone ones done again, then back one at a time.
    for (;;) {
      const [a, b] = [await step(id, 'redo'), await step(copy, 'redo')];
      assert.equal(a.status, b.status, 'the copy has as many changes to do again');
      if (a.status !== 200) break;
    }
    const last = (await get(`/api/scenarios/${id}`)).head;
    const looks = new Set([last, Math.floor(last / 2), 0]);
    for (let head = last; ; head--) {
      if (looks.has(head)) {
        const [was, now] = [await shape(id), await shape(copy)];
        assert.equal(was.head, head);
        assert.deepEqual(now, was, `the copy matches the original at change ${head}`);
        compared++;
      }
      const [a, b] = [await step(id, 'undo'), await step(copy, 'undo')];
      assert.equal(a.status, b.status, 'the copy has as many changes to undo');
      if (a.status !== 200) break;
    }
    // A copy of the copy made while the first is still there: no name is made twice.
    const second = await send('POST', `/api/scenarios/${copy}/copy`, {});
    assert.equal(second.status, 200, JSON.stringify(second.body));
    await send('DELETE', `/api/scenarios/${second.body.id}`);
  } finally {
    await send('DELETE', `/api/scenarios/${copy}`);
    for (let head = 0; head < startedAt; head++) await step(id, 'redo');
  }
  return compared;
}
