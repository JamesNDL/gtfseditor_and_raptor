// End-to-end check of a line's own default vehicle type (migration 0012, decision D62): the
// B-Line bus and the B1's default are there, and the import's step gives a line named in
// line_default_vehicle its vehicle type without touching one that has a type already.
// The test feed has no B1, so the step is run here for its 389.
// Usage: node apps/api/test/line-default-vehicle.e2e.mjs   (run by `npm run test:e2e:fixture`)
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { lineDefaultsSql } from '../../../packages/gtfs/src/import/line-defaults.ts';
import { API, get, step } from './line-e2e-client.mjs';

const sql = postgres(process.env.DATABASE_URL ?? 'postgres://gtfs:gtfs@localhost:5433/gtfs_e2e', {
  max: 1,
  onnotice: () => {},
});
const [baseline] = await get('/api/baselines');
const routes = await get(`/api/baselines/${baseline.id}/routes`);
const line = routes.find((r) => r.shortName === '389');
assert.ok(line, 'the test feed has the 389');

try {
  const [bLine] = await sql`select * from vehicle_types where code = 'BUS-B-LINE'`;
  assert.ok(bLine, 'the B-Line bus is in the catalogue');
  assert.deepEqual(
    [bLine.seated, bLine.standing, bLine.mode_id, bLine.capacity_is_placeholder],
    [85, 15, 'bus', false],
  );
  const defaults = await sql`
    select d.mode_id, d.short_name, v.code from line_default_vehicle d join vehicle_types v on v.id = d.vehicle_type_id`;
  assert.deepEqual(
    defaults.map((d) => [d.mode_id, d.short_name, d.code]),
    [['bus', 'B1', 'BUS-B-LINE']],
    'the B1 runs it by default',
  );
  step("the B-Line bus holds 85 seated and 15 standing, and is the B1 line's default");

  const before = await get(`/api/routes/${line.id}`);
  assert.equal(before.vehicleTypes.length, 1);
  assert.equal(before.vehicleTypes[0].assumed, true, 'the 389 runs an assumed bus to begin with');
  const trips = before.vehicleTypes[0].trips;

  // Name the 389 as well, and run the import's step for the day.
  await sql`insert into line_default_vehicle (mode_id, short_name, vehicle_type_id) values ('bus', '389', ${bLine.id})`;
  await sql.unsafe(lineDefaultsSql(baseline.id));
  const after = await get(`/api/routes/${line.id}`);
  assert.deepEqual(
    after.vehicleTypes.map((v) => [v.name, v.seated, v.standing, v.assumed, v.trips]),
    [['B-Line double-decker bus', 85, 15, false, trips]],
    'every trip of the line now runs it, and it is no longer assumed',
  );
  assert.equal(
    after.hourly.reduce((sum, h) => sum + h.seated, 0),
    85 * trips,
    'the places offered follow',
  );
  const others = await sql`
    select count(*)::int as n from routes where baseline_id = ${baseline.id} and vehicle_type_id is not null and id <> ${line.id}`;
  assert.equal(others[0].n, 0, 'no other line is touched');
  step('the import step gives a line named in the table its vehicle type');

  // A line that has a vehicle type keeps it when the default changes.
  const [standard] = await sql`select id from vehicle_types where code = 'DEFAULT-BUS'`;
  await sql`update line_default_vehicle set vehicle_type_id = ${standard.id} where short_name = '389'`;
  await sql.unsafe(lineDefaultsSql(baseline.id));
  const [kept] = await sql`select vehicle_type_id from routes where id = ${line.id}`;
  assert.equal(kept.vehicle_type_id, bLine.id);
  step('a line that already has a vehicle type is left alone');

  const refused = await fetch(`${API}/api/vehicle-types/${bLine.id}`, { method: 'DELETE' });
  assert.equal(refused.status, 400, 'a vehicle type a line runs cannot be deleted');
  await sql`update routes set vehicle_type_id = null where id = ${line.id}`;
  const stillRefused = await fetch(`${API}/api/vehicle-types/${bLine.id}`, { method: 'DELETE' });
  assert.equal(stillRefused.status, 400, "nor one that is a line's default");
  step('the vehicle type cannot be deleted while a line or a default uses it');
} finally {
  await sql`update routes set vehicle_type_id = null where id = ${line.id}`;
  await sql`delete from line_default_vehicle where short_name = '389'`;
  await sql.end();
}
console.log('line default vehicle: all checks passed');
