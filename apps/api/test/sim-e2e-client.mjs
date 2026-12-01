// What the simulator checks (sim.e2e.mjs and sim-steps/) share: talking to the API, and waiting
// for a run to end. It keeps nothing between calls.
import assert from 'node:assert/strict';

export const API = process.env.API ?? 'http://localhost:3001';
export const call = async (method, path, body, headers) => {
  const res = await fetch(API + path, {
    method,
    headers: headers ?? (body ? { 'content-type': 'application/json' } : {}),
    body: body === undefined ? undefined : headers ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // not JSON: a file
  }
  return { status: res.status, body: parsed };
};
export const get = async (path) => {
  const res = await call('GET', path);
  assert.equal(
    res.status,
    200,
    `${path} responded ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`,
  );
  return res.body;
};
export const ok = async (method, path, body, headers) => {
  const res = await call(method, path, body, headers);
  assert.equal(
    res.status,
    200,
    `${method} ${path} responded ${res.status}: ${JSON.stringify(res.body).slice(0, 400)}`,
  );
  return res.body;
};
export const step = (name) => console.log(`ok  ${name}`);
export const ended = async (id, minutes = 6) => {
  for (let i = 0; i < minutes * 60; i++) {
    const run = await get(`/api/sim-runs/${id}`);
    if (!['queued', 'preparing', 'running', 'importing'].includes(run.state)) return run;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`run ${id} had not ended after ${minutes} minutes`);
};
export const done = async (id) => {
  const run = await ended(id);
  assert.equal(run.state, 'done', `run ${id}: ${run.error}`);
  return run;
};
