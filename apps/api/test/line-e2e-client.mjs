// What the duplicate line, line changes and change route checks share: talking to the API, a
// scenario of their own, and a two-way bus line to work on.
import assert from 'node:assert/strict';

export const API = process.env.API ?? 'http://localhost:3001';

export const get = async (path) => {
  const res = await fetch(API + path);
  assert.equal(res.status, 200, `${path} responded ${res.status}: ${await res.clone().text()}`);
  return res.json();
};

export const send = async (method, path, body) => {
  const res = await fetch(API + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

export const step = (name) => console.log(`ok  ${name}`);

export const byWayAndTime = (a, b) =>
  a.direction - b.direction || a.startSecs - b.startSecs || a.id - b.id;

/**
 * Stop patterns with their trip counts, in a set order (the API lists them by trip count, and ties
 * can fall either way).
 */
export const counts = (patterns) =>
  patterns.map((p) => [p.id, p.tripCount]).sort((a, b) => a[0] - b[0]);

export const patternStops = async (id) =>
  (await get(`/api/patterns/${id}/stops`)).stops.map((s) => s.id);

/** A new scenario on the first day, and the calls that work in it. `remove` deletes it. */
export async function openScenario(name) {
  const [baseline] = await get('/api/baselines');
  const routes = await get(`/api/baselines/${baseline.id}/routes`);
  const created = await send('POST', '/api/scenarios', { baselineId: baseline.id, name });
  assert.equal(created.status, 200);
  const S = created.body.id;
  const q = `?s=${S}`;
  return {
    baseline,
    routes,
    S,
    q,
    edit: (body) => send('POST', `/api/scenarios/${S}/edits`, body),
    undo: () => send('POST', `/api/scenarios/${S}/undo`),
    redo: () => send('POST', `/api/scenarios/${S}/redo`),
    head: async () => (await get(`/api/scenarios/${S}`)).head,
    remove: () => send('DELETE', `/api/scenarios/${S}`),
  };
}

/** A two-way bus line with more than one stop pattern each way: the smallest (389 in the test feed). */
export async function twoWayBusLine(routes, q) {
  let line = null;
  for (const r of routes.filter((x) => x.modeId === 'bus')) {
    const d = await get(`/api/routes/${r.id}${q}`);
    if (
      d.directions.length === 2 &&
      d.patterns.length > 2 &&
      (!line || d.tripCount < line.tripCount)
    )
      line = d;
  }
  assert.ok(line, 'found a two-way bus line with several stop patterns');
  return line;
}

/** Copies a line in the scenario, agreeing if the copy asks first, and gives the edit's answer. */
export async function duplicate(sc, routeId, name, offsetMins = 0) {
  const body = { kind: 'duplicateLine', routeId, name, offsetMins };
  let made = await sc.edit({ ...body, confirm: false });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  if (made.body.needsConfirm) made = await sc.edit({ ...body, confirm: true });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return made.body;
}
