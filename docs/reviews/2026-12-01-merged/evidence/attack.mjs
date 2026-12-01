// Peer review, 1 Dec 2026: bad and odd input sent to the routes merged in pull requests 16 to 18.
// Run with the dev API up:  node docs/reviews/2026-12-01-merged/evidence/attack.mjs
// It makes two throwaway scenarios on the first day and deletes them at the end. It adds one
// throwaway set of journeys only through PATCH/DELETE calls on ids that do not exist.
const API = process.env.API ?? 'http://localhost:3001';
const call = async (method, path, body) => {
  const res = await fetch(API + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text.slice(0, 200);
  }
  return { status: res.status, body: json };
};
let n = 0;
const log = (what, r, keep = (b) => b?.message ?? b) => {
  n++;
  const shown = JSON.stringify(keep(r.body));
  console.log(`PR-T-${String(n).padStart(3, '0')} | ${what} | ${r.status} | ${(shown ?? '').slice(0, 220)}`);
  return r;
};

const [day] = (await call('GET', '/api/baselines')).body;
const B = day.id;
const routes = (await call('GET', `/api/baselines/${B}/routes`)).body;
const ferry = routes.find((r) => r.shortName === 'BRKL') ?? routes.find((r) => r.modeId === 'ferry');
console.log(`# ${new Date().toISOString()} day ${B} (${day.label}); line ${ferry.shortName} id ${ferry.id}, ${ferry.tripCount} trips`);
const A = (await call('POST', '/api/scenarios', { baselineId: B })).body.id;
const Z = (await call('POST', '/api/scenarios', { baselineId: B })).body.id;
const edit = (s, body) => call('POST', `/api/scenarios/${s}/edits`, body);
const dup = (extra, s = A) => edit(s, { kind: 'duplicateLine', routeId: ferry.id, name: 'x', offsetMins: 0, ...extra });
try {
  console.log('## duplicateLine: bad input');
  log('name empty', await dup({ name: '' }));
  log('name spaces', await dup({ name: '   ' }));
  log('name missing', await edit(A, { kind: 'duplicateLine', routeId: ferry.id, offsetMins: 0 }));
  log('name a number', await dup({ name: 12345 }));
  log('offset 1.5', await dup({ offsetMins: 1.5 }));
  log('offset 121', await dup({ offsetMins: 121 }));
  log('offset -121', await dup({ offsetMins: -121 }));
  log('offset "abc"', await dup({ offsetMins: 'abc' }));
  log('offset null', await dup({ offsetMins: null }));
  log('offset "5" (string)', await dup({ offsetMins: '5' }));
  log('offset missing', await edit(A, { kind: 'duplicateLine', routeId: ferry.id, name: 'x' }));
  log('routeId unknown', await dup({ routeId: 999999999 }));
  log('routeId "abc"', await dup({ routeId: 'abc' }));
  log('routeId -1', await dup({ routeId: -1 }));
  const headAfterRefusals = (await call('GET', `/api/scenarios/${A}`)).body.head;
  console.log(`   head of scenario after the refusals (want 0 unless one above was let through): ${headAfterRefusals}`);

  console.log('## duplicateLine: odd but allowed input');
  const html = log('name with HTML and quotes', await dup({ name: `<img src=x onerror=alert(1)>'";--` }), (b) => b.summary ?? b.message);
  const long = log('name of 200 letters', await dup({ name: 'L'.repeat(200) }), (b) => b.summary?.length ?? b.message);
  const uni = log('name in unicode', await dup({ name: 'Ligne 🚌 東京 é' }), (b) => b.summary ?? b.message);
  const first = log('a plain copy', await dup({ name: 'COPY1' }), (b) => ({ routeId: b.routeId, summary: b.summary }));
  const second = log('the same copy again', await dup({ name: 'COPY1' }), (b) => ({ routeId: b.routeId, summary: b.summary }));
  const copyId = first.body.routeId;
  const copy = (await call('GET', `/api/routes/${copyId}?s=${A}`)).body;
  const orig = (await call('GET', `/api/routes/${ferry.id}?s=${A}`)).body;
  console.log(`   copy: ${copy.tripCount} trips, ${copy.patterns.length} patterns, scenarioMade ${copy.scenarioMade}; original still ${orig.tripCount} trips, ${orig.patterns.length} patterns`);
  if (long.body.routeId) console.log(`   long name stored as ${(await call('GET', `/api/routes/${long.body.routeId}?s=${A}`)).body.shortName.length} letters`);
  log('a copy of a copy', await dup({ routeId: copyId, name: 'COPY-OF-COPY' }), (b) => b.summary ?? b.message);
  log("another scenario copies this scenario's copy", await dup({ routeId: copyId, name: 'STOLEN' }, Z), (b) => b.summary ?? b.message);
  log('the copy seen with no scenario', await call('GET', `/api/routes/${copyId}`), (b) => b.message ?? { tripCount: b.tripCount });
  log("the copy seen from the other scenario", await call('GET', `/api/routes/${copyId}?s=${Z}`), (b) => b.message ?? { tripCount: b.tripCount });

  console.log('## rename and recolour');
  const patch = (s, id, body) => call('PATCH', `/api/scenarios/${s}/routes/${id}`, body);
  log("other scenario renames this scenario's copy", await patch(Z, copyId, { name: 'HIJACK' }));
  log("other scenario recolours this scenario's copy", await patch(Z, copyId, { color: '#000000' }));
  log('published line renamed', await patch(A, ferry.id, { name: 'NOPE' }));
  log('name null', await patch(A, copyId, { name: null }));
  log('name an object', await patch(A, copyId, { name: { a: 1 } }));
  log('name with HTML', await patch(A, copyId, { name: '<b>x</b>' }), (b) => b.shortName ?? b.message);
  log('colour "red"', await patch(A, copyId, { color: 'red' }));
  log('colour #fff', await patch(A, copyId, { color: '#fff' }));
  log('colour with SQL', await patch(A, copyId, { color: "FFFFFF'; drop table routes;--" }));
  log('colour a number', await patch(A, copyId, { color: 123456 }));
  log('colour null', await patch(A, copyId, { color: null }));
  log('no body', await call('PATCH', `/api/scenarios/${A}/routes/${copyId}`));
  log('routeId "abc"', await patch(A, 'abc', { name: 'x' }));
  log('scenario unknown', await patch(999999999, copyId, { name: 'x' }));
  log('colour #12ab9F', await patch(A, copyId, { color: '#12ab9F' }), (b) => b.color ?? b.message);
  const headBefore = (await call('GET', `/api/scenarios/${A}`)).body.head;
  await call('POST', `/api/scenarios/${A}/undo`);
  await call('POST', `/api/scenarios/${A}/redo`);
  console.log(`   after undo then redo of the last edit, the copy is ${JSON.stringify((({ shortName, color }) => ({ shortName, color }))((await call('GET', `/api/routes/${copyId}?s=${A}`)).body))} (head ${headBefore})`);

  console.log('## deletePattern');
  const del = (s, patternId) => edit(s, { kind: 'deletePattern', patternId });
  const pat = copy.patterns[copy.patterns.length - 1];
  log('pattern unknown', await del(A, 999999999));
  log('pattern "abc"', await del(A, 'abc'));
  log('pattern missing', await edit(A, { kind: 'deletePattern' }));
  log("other scenario deletes this scenario's copy's pattern", await del(Z, pat.id));
  const before = (await call('GET', `/api/routes/${copyId}?s=${A}`)).body.tripCount;
  log(`the copy's pattern ${pat.id} (${pat.tripCount} trips)`, await del(A, pat.id), (b) => b.summary ?? b.message);
  log('the same pattern again', await del(A, pat.id));
  const after = (await call('GET', `/api/routes/${copyId}?s=${A}`)).body.tripCount;
  const origAfter = (await call('GET', `/api/routes/${ferry.id}?s=${A}`)).body.tripCount;
  await call('POST', `/api/scenarios/${A}/undo`);
  const undone = (await call('GET', `/api/routes/${copyId}?s=${A}`)).body.tripCount;
  console.log(`   copy trips ${before} -> ${after} -> after undo ${undone}; original ${origAfter} (was ${orig.tripCount}); published line with no scenario ${(await call('GET', `/api/routes/${ferry.id}`)).body.tripCount}`);
  const pubPat = orig.patterns[0];
  log(`a published line's pattern ${pubPat.id} (${pubPat.tripCount} trips)`, await del(A, pubPat.id), (b) => b.summary ?? b.message);
  console.log(`   published line in the scenario now ${(await call('GET', `/api/routes/${ferry.id}?s=${A}`)).body.tripCount} trips; with no scenario ${(await call('GET', `/api/routes/${ferry.id}`)).body.tripCount}; in the other scenario ${(await call('GET', `/api/routes/${ferry.id}?s=${Z}`)).body.tripCount}`);
  await call('POST', `/api/scenarios/${A}/undo`);

  console.log('## stop search');
  const search = (q) => call('GET', `/api/baselines/${B}/stops/search?${q}`);
  const count = (b) => (Array.isArray(b) ? `${b.length} stops; first ${b[0]?.name ?? '-'}` : (b?.message ?? b));
  log('one letter', await search('q=c&mode=bus&near=151.2,-33.88'), count);
  log('no q', await search('mode=bus&near=151.2,-33.88'), count);
  log('q = %%', await search('q=%25%25&mode=bus&near=151.2,-33.88'), count);
  log('q = __', await search('q=__&mode=bus&near=151.2,-33.88'), count);
  log("q = '; drop table stops;--", await search(`q=${encodeURIComponent("'; drop table stops;--")}&mode=bus&near=151.2,-33.88`), count);
  log('q of 5,000 letters', await search(`q=${'a'.repeat(5000)}&mode=bus&near=151.2,-33.88`), count);
  log('near missing', await search('q=central&mode=bus'), count);
  log('near "abc"', await search('q=central&mode=bus&near=abc'), count);
  log('near out of range', await search('q=central&mode=bus&near=999,999'), count);
  log('mode unknown', await search('q=central&mode=teleport&near=151.2,-33.88'), count);
  log('mode missing', await search('q=central&near=151.2,-33.88'), count);
  log('central, bus', await search('q=central&mode=bus&near=151.2,-33.88'), count);
  log('central, train', await search('q=central&mode=train&near=151.2,-33.88'), count);
  log('scenario unknown', await search('q=central&mode=bus&near=151.2,-33.88&s=999999999'), count);
  log('day unknown', await call('GET', '/api/baselines/999999/stops/search?q=central&mode=bus&near=151.2,-33.88'), count);

  console.log('## sets of journeys');
  log('rename: id "abc"', await call('PATCH', '/api/demand/abc', { name: 'x' }));
  log('rename: id -1', await call('PATCH', '/api/demand/-1', { name: 'x' }));
  log('rename: id 1.5', await call('PATCH', '/api/demand/1.5', { name: 'x' }));
  log('rename: unknown id', await call('PATCH', '/api/demand/999999999', { name: 'x' }));
  log('rename: no body', await call('PATCH', '/api/demand/999999999'));
  log('rename: body not JSON', await call('PATCH', '/api/demand/999999999', 'not json'));
  log('delete: unknown id', await call('DELETE', '/api/demand/999999999?force=true'));
  log('delete: id "abc"', await call('DELETE', '/api/demand/abc?force=true'));
} finally {
  for (const s of [A, Z]) console.log(`cleanup: scenario ${s} deleted: ${(await call('DELETE', `/api/scenarios/${s}`)).status}`);
  console.log(`sets of journeys now: ${(await call('GET', '/api/demand')).body.length}`);
}
