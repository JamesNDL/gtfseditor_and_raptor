-- A line can have a vehicle type of its own by default (decision D62), asked for by the owner on
-- 4 Dec 2026 for the B1: 85 seated and 15 standing, where a bus is otherwise assumed to hold 45
-- and 20.
--
-- line_default_vehicle names a line by its mode and its short name, as a line has a new row in
-- `routes` for every day imported. The import gives each such line its vehicle type
-- (packages/gtfs/src/import/line-defaults.ts); this migration does the same for the days already
-- in. A trip still resolves trip, then vehicle day, then line, then mode default (the view
-- trip_vehicle), so a vehicle type chosen in a scenario still wins.
--
-- To take it back by hand: set routes.vehicle_type_id to null where it is the B-Line bus, drop
-- the table, delete the vehicle type 'BUS-B-LINE', and delete version 0012 from
-- schema_migrations. The runner has no down step.

-- The owner's figures, not a round-number placeholder.
insert into vehicle_types (code, name, mode_id, cars, seated, standing, capacity_is_placeholder)
values ('BUS-B-LINE', 'B-Line double-decker bus', 'bus', null, 85, 15, false)
on conflict (code) do nothing;

create table if not exists line_default_vehicle (
  mode_id text not null references modes,
  short_name text not null,
  vehicle_type_id int not null references vehicle_types,
  primary key (mode_id, short_name)
);

insert into line_default_vehicle (mode_id, short_name, vehicle_type_id)
select 'bus', 'B1', id from vehicle_types where code = 'BUS-B-LINE'
on conflict (mode_id, short_name) do nothing;

-- The published lines of the days already imported. One that has a vehicle type is left alone.
update routes r set vehicle_type_id = d.vehicle_type_id
from line_default_vehicle d
where r.scenario_id is null and r.vehicle_type_id is null
  and r.mode_id = d.mode_id and r.short_name = d.short_name;

-- Lines that scenarios made from them before now: duplicates (copyOf) and the parts a closure
-- cut them into (variantOf). Ones made from now on copy the line's vehicle type as they are made.
update routes c set vehicle_type_id = r.vehicle_type_id
from routes r join line_default_vehicle d on d.mode_id = r.mode_id and d.short_name = r.short_name
where c.scenario_id is not null and c.vehicle_type_id is null
  and r.scenario_id is null and r.vehicle_type_id = d.vehicle_type_id
  and r.id = coalesce((c.extra->>'copyOf')::bigint, (c.extra->>'variantOf')::bigint);
