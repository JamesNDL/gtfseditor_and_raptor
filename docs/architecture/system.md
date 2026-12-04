# System architecture: GTFS Editor

| | |
|---|---|
| Status | Draft (awaiting the owner's approval) |
| Describes | The system as built, checked against commit `c33fbef` (22 Nov 2026); the road router and access analysis parts against `504fc45` (branch `feature/access-analysis`, 26 Nov 2026) |
| Source of truth for | How the parts fit together. Plans and progress stay in `PLAN.md`, `docs/router-plan.md` and `docs/simulator-plan.md`. |
| Navigation | `docs/codebase-map.md` |

This document was first written from the code, before any BRD existed. Where the plans and the code disagree, the code is described here and the disagreement is listed in section 11. Since then: BRDs live in `docs/brd/`, with one feature architecture document each in `docs/architecture/` (the first is `trustworthy-edits.md`), and the glossary is `docs/glossary.md`.

## 1. Purpose, scope and users

A visual editor for NSW public transport timetables (GTFS, the standard file format for timetables), with a passenger simulator. A user picks one service day of the published TfNSW timetable and does the following:

- Watches the vehicles move on a map.
- Inspects lines, trips, vehicles and stations, with timeline charts.
- Makes **scenarios**: copies of the day with changes. A change can retime trips, change frequencies, draw or reshape lines, add or delete stops, close a road or a line, or change vehicles and platforms. Every change can be undone.
- Sees **clashes** (impossible or doubtful results) with one-click fixes.
- Exports a scenario as a GTFS zip.
- Runs the **simulator**: sends a file of journeys (demand) through the published day or a scenario and compares the results.
- Runs an **access analysis**: over a drawn zone, times trips to chosen points of interest by public transport and by car, and maps the access ratio (BRD `access-analysis`).

Users: today, one owner and developer, on one Windows machine. There are no logins. The aim is a hosted service on AWS (not built).

Out of scope as built: journey planning in the web page, deployment, and authentication. Road routing is our own since the access analysis work (the journey router's road side, D16); before that an outside OSRM server was used.

## 2. Architectural drivers

- **Size of the data.** A weekday is about 59,000 trips. Whole-day vehicle animation is about 53 MB per weekday, sent to the browser as binary packs. Edits must stay interactive on tables this size.
- **Every edit can be undone and has no side effects on other scenarios.** This drives the copy-on-write scenario model (section 5.3).
- **Honest results.** The clash rules and the simulator's "honesty" outputs (made-up journeys labelled, people who gave up counted) aim to show only what the data supports.
- **Speed of the journey router.** A median of 8 ms for a single query, and bulk assignment of up to millions of journeys. This is why the router is a separate Java service with flat in-memory arrays.
- **A small machine.** The dev machine is low on memory. The Gradle daemon is limited to 512 MB, the router heap to 1 GB (768 MB before road routing), the road-only router to 512 MB, and the Docker router to 1 GB.
- **One developer.** Simple tooling: no build step for Node, no queues, no ORM.

## 3. System context

```mermaid
flowchart LR
  user([Planner in a browser])
  tfnsw[(TfNSW Open Data<br/>GTFS feed)]
  geofabrik[(Geofabrik<br/>OpenStreetMap extract)]
  ofm[(OpenFreeMap<br/>basemap tiles)]
  subgraph sys[GTFS Editor]
    web[Web app<br/>React, :5173]
    api[API<br/>Fastify, :3001]
    db[(Postgres + PostGIS<br/>:5433)]
    router[Journey router<br/>+ simulator + road router<br/>Java, :3002]
    files[(data/ folder<br/>feeds, packs, exports,<br/>demand, router files,<br/>OSM extract, road graph)]
  end
  user --> web
  web -- /api --> api
  web --> ofm
  api --> db
  api -- ROUTER_SERVICE_URL --> router
  api -- ROUTER_URL<br/>roads --> router
  router -- pulls export + water lines<br/>API_PUBLIC_URL --> api
  importer[Import and road-data CLIs<br/>packages/gtfs] --> tfnsw
  importer --> geofabrik
  importer --> db
  importer --> files
  api --> files
  router --> files
```

| Outside system | Used by | How | Notes |
|---|---|---|---|
| TfNSW Open Data GTFS | `packages/gtfs/src/feed/feed-cache.ts` | HTTPS, `API_KEY` | Downloaded once per feed version, checked by etag |
| Geofabrik (OpenStreetMap) | `packages/gtfs/src/cli/road-data.ts` (`npm run road:data`) | HTTPS download of `australia-latest.osm.pbf` | Only when `data/osm/` has no copy. Cut to the Opal area with osmium in Docker and built into the road graph. The data is © OpenStreetMap contributors (ODbL) and is credited wherever road results are shown. |
| OpenFreeMap | `apps/web/src/app/theme.ts` | Style URLs | Basemap only. Tile addresses say which part of the map is viewed (I9). |

The editor's road requests (`route`, `table`, `nearest` from `apps/api/src/routing/roads.ts`, through `ROUTER_URL`) used to go to the public OSRM demo server. Since the access analysis work they go to the journey router's road side, which answers them in OSRM's shape (D16), so no routing request leaves the machine. The owner's own `.env` must name `http://localhost:3002` for that; `.env.example` does. It still cannot be told a road is closed (A7 of BRD `access-analysis`), and `roads.ts` still sends at most two requests at a time.

## 4. Components

```mermaid
flowchart TB
  subgraph web[apps/web]
    app[App.tsx / store.ts]
    map[MapView.tsx<br/>MapLibre + deck.gl]
    insp[inspector/]
    tl[timeline/]
    simui[sim/]
    aaui[analysis/<br/>Access pane]
    scen[scenario-client.ts<br/>applyEdit, undo]
  end
  subgraph api[apps/api]
    server[server.ts + network/<br/>reads, tiles, packs]
    scenarios[scenarios/<br/>engine, routes, clash rules]
    editmods[scenarios/edits/<br/>one file per edit kind]
    geo[routing/<br/>roads.ts, tracks.ts, timings.ts]
    export[export/routes.ts]
    sim[sim/<br/>sim.ts, router-client.ts,<br/>timetables.ts, results-read.ts]
    analysis[analysis/<br/>places, analyses, runner,<br/>results, compare, export]
  end
  core[packages/core<br/>pure logic]
  gtfs[packages/gtfs<br/>import, schema, CLIs]
  subgraph router[services/router]
    rcore[router-core]
    rgtfs[router-gtfs]
    rsim[router-sim]
    rroad[router-road<br/>GraphHopper]
    rserver[router-server]
  end
  web --> server & scenarios & sim & analysis
  web --> core
  scenarios --> editmods --> geo
  scenarios --> core
  editmods --> core
  analysis --> core
  analysis -- timetables --> sim
  server --> gtfs
  sim --> rserver
  analysis -- journeys, roads --> rserver
  geo -- OSRM-shaped roads --> rserver
  rserver --> rcore & rgtfs & rsim & rroad
  rserver -- GET export --> export
```

| Part | Responsibility | Must not |
|---|---|---|
| `apps/web` | Everything the user sees. It holds one zustand store; the Access pane keeps its lists and results in small stores of its own (`apps/web/src/analysis/`). Vehicle animation, the clock and simulator loads are kept outside React for speed. Every change goes through `scenario-client.ts` `applyEdit`. | Decide whether an edit is valid, or work out clashes (both are done on the server). |
| `apps/api` | The HTTP API, the scenario edit engine, the clash rules, map tiles, export, the simulator back end that drives the router and keeps its results, and the access analysis (zones, points of interest, analyses run in the background, their results, comparison and export). | Import feeds (that is a CLI). |
| `packages/core` | Logic with no database or IO: vehicle-day chaining, the pack format, reshape geometry and timing, the delete-stop rule, waits, physical limits, time formatting, and the access analysis's grid, outline check, access ratio, summary, lines of equal ratio and comparison (`analysis/`). The types the web app and the API share (`api/`). Unit-tested. | Depend on anything. |
| `packages/gtfs` | Download, staging and import of a feed into a baseline; the database schema as numbered migrations (`sql/migrations/`); pack building; the audit, export-check and road-data CLIs. | Serve HTTP. |
| `services/router` | A Java RAPTOR journey router (an algorithm for public transport journey planning), the passenger simulator and the road router (drives on OpenStreetMap roads, with GraphHopper), behind an HTTP service. It loads timetables from the editor's GTFS export and the road graph from `data/router/road/opal`. | Read the editor's database. It only sees exported zips and its own road graph. |

The router's own modules are `router-core`, `router-gtfs`, `router-sim`, `router-server`, `router-road` (road routing for cars, the only module that uses GraphHopper) and `router-bench` (a placeholder). They are described in `services/router/README.md` and `docs/router-plan.md`. The same jar can run roads only (`ROUTER_ROAD=only`, `npm run router:road`, port 3003), for a machine short of memory.

## 5. Information architecture

### 5.1 Key entities

| Entity | Meaning | Stored in | Owner (who writes) |
|---|---|---|---|
| Feed | One downloaded TfNSW GTFS version | `data/feeds/`, `staging.*` | Import CLIs |
| Baseline | One **service date** of one feed, `unique(feed_id, service_date)`, with `day_type` | `baselines` | Importer only |
| Mode | Train, metro, light rail, ferry, bus, coach, school bus, with a rule set of rail, ferry or road | `modes`, `route_type_modes` | Schema seed |
| Route (line), Pattern (stopping pattern), Trip, Stop time, Stop (station, platform, stop), Shape | GTFS data for the day | `routes`, `patterns`, `trips`, `stop_times`, `stops`, `shapes` | Importer; scenarios add rows |
| Vehicle day | Trips chained into one vehicle's day, from the feed's run numbers or inferred | `vehicle_days`, `trips.vehicle_day_id` | Importer (`core/vehicle-days.ts`); scenarios add or change |
| Stay-aboard link | Passengers stay on through two trips of the same block | `stay_aboard_links` | Importer |
| Vehicle type | Capacity (seated and standing), with a placeholder flag and fleet size | `vehicle_types`, `mode_default_vehicle`, view `trip_vehicle` | Seed, import (train sets), user (Fleet screen) |
| Scenario | A baseline plus edits, with a `head` (the edit it is at) | `scenarios`, `scenario_edits` | API edit engine |
| Edit | One change: one of 19 kinds (shift, reshape, close, deleteStop, and so on) | `scenario_edits` (kind and summary only) and the rows it created or removed | API edit engine |
| Clash (conflict) | A doubtful result: platform, vehicle, speed, place, closure | Worked out on request, not stored. Clashes already in the feed are in `baseline_conflicts`. | `scenarios.ts` `conflictsIn` |
| Closure | An area or part of a line closed for some or all of the day | `scenario_closures` | `closures.ts` |
| Pack | Binary whole-day vehicle positions for one mode | `data/packs/<baseline>/<mode>.bin` | Importer (`import/packs.ts`) |
| Demand set | A CSV of journeys (`user_id`, `start_time`, `origin_stop`, `destination_stop`, …) | `demand_sets` plus `data/sim/demand/` | User uploads or made up by the router |
| Sim run | One simulator run: kind BAU (business as usual), scenario or capacity | `sim_runs`; results in the partitions `sim_journeys`, `sim_legs`, `sim_trip_loads`, `sim_stop_activity`; `sim_link_loads` | `sim.ts`, `sim-results.ts` |
| Timetable (router) | An exported day loaded into the router's memory under a named id, with a binary snapshot | Router memory, `data/router/snapshots/` | Router |
| Load state (router) | Passengers aboard per stop time, in memory, at most 8 per timetable | Router memory | Router |
| Road graph (router) | OpenStreetMap roads of the Opal area, built for cars, with `road-graph.json` saying what it was built from | `data/osm/opal.osm.pbf` (the cut extract); `data/router/road/opal/` (memory-mapped when served) | `npm run road:data` |
| Zone | A named outline drawn on the map, reused on any day | `analysis_zones` | `apps/api/src/analysis/places-routes.ts` |
| Point of interest | A named place to reach, reused on any day | `points_of_interest` | `places-routes.ts` |
| Access analysis | One run over a zone to some points of interest, on one timetable at one departure time, with its settings, state and progress, and copies of its zone (outline and hash) and points of interest | `analyses`, `analysis_pois` | `apps/api/src/analysis/create.ts`, `runner.ts` |
| Sample point | One grid point of an analysis, with its column and row | `analysis_points` | `create.ts` |
| Analysis result | One sample point and point of interest: status, public transport time and split, stored legs, drive, car time, access ratio | `analysis_results` | `run-drives.ts`, `run-journeys.ts` |

The terms above follow `docs/glossary.md` (started 23 Nov 2026), which is the place to look for what each one means.

### 5.2 Times and identifiers

- Times are **seconds from the start of the service day** and can pass 24:00. This is used everywhere: database, packs, router and demand files.
- Database ids are integers per baseline. GTFS ids are kept as text. Scenario rows get new ids, and edits answer with an `idMap` so the browser can follow them.

### 5.3 How scenarios store changes (copy-on-write)

```mermaid
flowchart LR
  B[Baseline rows<br/>scenario_id null] -->|edit clones a trip| C[Scenario rows<br/>scenario_id = S<br/>created_edit = n]
  B -->|edit hides a baseline trip| R[scenario_removed<br/>trip_id, edit_seq = n]
  C -->|later edit removes it| X[removed_edit = m]
```

- A row is **visible** in scenario S at head h if it is a baseline row not hidden by an edit at or before h, or a row of S with `created_edit <= h` that has not been removed by h. This is `visible()` in `apps/api/src/scenarios/scenarios.ts`.
- **Undo and redo move `head`.** A new edit after an undo deletes every row with `created_edit > head`, so the redo history is gone.
- **An edit changes only rows it made itself**, apart from the tag that removes an earlier row (`removed_edit`, or a `scenario_removed` row). An edit that needs to change an earlier row copies it first. The change list (D11) depends on this; see I7.
- Each edit runs in one transaction with `FOR UPDATE` on the scenario. An edit naming a trip that has since been replaced gets **409**. An edit that would add ten or more vehicles is rolled back and answers `needsConfirm`, and the browser resends it with `confirm: true`.
- **The stored rows are the source of truth.** `scenario_edits` keeps only each edit's kind and summary, so edits cannot be replayed. Rebasing a scenario onto a new feed is future work that will need its own design (decision D3).

### 5.4 Data flow and lifecycle

```mermaid
flowchart LR
  F[TfNSW zip] -->|feed:fetch| D[data/feeds]
  D -->|stage: COPY all-text| S[staging.*]
  S -->|import: one service date| BL[Baseline tables]
  BL -->|vehicle days, packs| P[data/packs]
  BL -->|edits| SC[Scenario rows]
  BL & SC -->|export.ts| Z[GTFS zip + editor_*.txt]
  Z -->|router pulls by URL| RT[Router timetable + snapshot]
  DM[Demand CSV] --> RT
  RT -->|sim job| RF[Result files .csv.gz]
  RF -->|sim.ts COPY| SR[sim_* partitions]
```

- **Feeds** stay in `data/feeds/` until deleted by hand.
- **Baselines** live until the same date is imported again. That **deletes the baseline and, by cascade, every scenario on it**, so the importer refuses a day with scenarios unless given `--replace` (I1, resolved).
- **Sim results** are kept per run. Archiving a run drops its journey and leg partitions.
- **The router's own zips and snapshots** are pruned when a newer version replaces them. Snapshots of zips loaded by path are never removed.
- **The whole `data/` folder** is gitignored and about 4 GB.

## 6. Interfaces

| Interface | Where defined | Notes |
|---|---|---|
| Editor HTTP API, `/api/*` | `apps/api/src/*.ts` (`register*Routes`) | About 90 routes. Almost every read takes `?s=<scenarioId>`. All changes go through `POST /api/scenarios/:id/edits`. The full list is in `docs/codebase-map.md`. |
| Map tiles | `GET /api/baselines/:b/tiles/:z/:x/:y` | Mapbox vector tiles from `map_lines` and `stops`, for the **baseline only**. What a scenario adds is drawn from GeoJSON routes. |
| Packs and waits | `GET /api/baselines/:b/packs/:mode`, `/waits` | Binary. Format in `packages/core/src/pack.ts`. |
| GTFS export | `GET /api/baselines/:b/export?s=&shapes=0&box=` | Standard GTFS plus `editor_vehicle_types.txt` and `editor_trip_vehicles.txt` |
| Router HTTP API, `/v1/*` | `services/router/router-server/.../RouterServer.java`; road endpoints in `RoadApi.java` | Timetables, journeys (single and bulk NDJSON), load states, demand check and generation, simulations, and `POST /v1/road/route` and `/v1/road/table`. Health says whether road routing is on. See `services/router/README.md`. |
| OSRM-shaped road requests | `services/router/router-server/.../OsrmApi.java`, at the router's root | `GET /route/v1/driving/…`, `/table/v1/driving/…`, `/nearest/v1/driving/…`, exactly as `apps/api/src/routing/roads.ts` sends them to `ROUTER_URL` (D16). Checked by `npm run test:roads`. |
| Access analysis API | `apps/api/src/analysis/` | `/api/analysis/zones`, `/api/analysis/pois`, `/api/analyses` (list, make, read, cancel, delete), and per analysis `points`, `lines`, `points/:seq`, `export/results.csv`, `export/points.geojson`, `export/lines.geojson`, plus `/api/analyses/compare`. Types shared with the web app in `packages/core/src/api/analysis.ts`. Listed in `docs/architecture/access-analysis.md` §4.4, §5.1, §5.3. |
| Demand file | `services/router/README.md`, simulator-plan §3.1 | CSV, gzip allowed |

## 7. Technology

- **Node ≥ 24.** TypeScript 7 is run directly with Node's type stripping. There is no build for the API or the CLIs, so imports use `.ts` extensions and only erasable syntax.
- **Web:** React 19, Vite 8, MapLibre GL, deck.gl 9, zustand, and hand-drawn canvas timelines.
- **API:** Fastify 5, postgres.js (no ORM; SQL in template strings), yazl, @fastify/compress.
- **Import:** postgres `COPY`, yauzl. DuckDB is used only for the audit and export-check.
- **Database:** PostgreSQL 17 with PostGIS 3.5, in Docker.
- **Router:** Java 25, Gradle 9 (Kotlin DSL), Javalin 7, Jackson, JUnit 6, compiled with `-Werror`.
- **Tooling:** npm workspaces, vitest, oxlint, Prettier. There is no CI.

## 8. Cross-cutting concerns

- **Security and privacy:**
  - There is no authentication and no CORS setting.
  - The API listens on `0.0.0.0`, and demand uploads have no size limit.
  - No routing request leaves the machine once `ROUTER_URL` names the journey router (D16; `.env.example` does). Before that, stop coordinates went to the public OSRM server. Basemap tile addresses still go to OpenFreeMap (I9).
  - This is acceptable for one person on one machine, and not for hosting (risk R1).
- **Errors:**
  - Each module throws `Error` with a `statusCode` through a local `fail()` helper. Fastify turns it into JSON, and there is no global handler.
  - 400 means bad input and 404 means not found.
  - 409 means a stale edit, a trip that would run backwards, or a sim run in the wrong state.
  - 503 means the router is down.
  - The router answers `{"error": …}`.
- **Logging:** Fastify's logger at `warn`, and a few `log.error` calls. The router uses slf4j-simple.
- **Configuration:** environment variables only, from `.env` at the repo root, plus the router's own `ROUTER_*` settings. `ROUTER_URL` is the road router and `ROUTER_SERVICE_URL` the journey router; both are usually the Java router on 3002, kept apart in the code so the road side can run on its own (3003). The list is in `docs/codebase-map.md`.
- **Validity (clash) rules:** SQL on the server only (`scenarios.ts` `conflictsIn`), using the limits in `packages/core/src/limits.ts`. Each list is capped (200, 60 and 2000). Guards against impossible edits live in each edit module.
- **Long-running work:**
  - Sim runs are in-process promises in the API (`drive()`), resumed when it starts. The router runs one simulation at a time in a queue.
  - Access analyses run the same way, one at a time (`apps/api/src/analysis/runner.ts`, D20), writing their results batch by batch, so one cut off by a restart carries on from the last batch.
  - Export streams through temporary staging tables.
  - The dev API restarts on any source change, which cuts off an export in progress.

## 9. Deployment and environments

- **Development only.** `docker compose up -d db` starts Postgres on port 5433. `npm run dev` starts the API (`node --watch`) and the web app (Vite). `npm run router:dev` starts the router with Gradle.
- `docker-compose.yml` also has a `router` service behind the `router` profile. Its image has not been rebuilt since the endpoints were added.
- There are no other environments and no CI. AWS and logins are planned (PLAN.md, remaining work item 6). The routing server is our own journey router (D16), so it needs no separate hosting.

## 10. Decision log

| # | Date | Decision | Options considered | Reason |
|---|---|---|---|---|
| D1 | before Nov 2026 (PLAN.md) | Scenarios are copy-on-write rows with a `head` pointer | An edit log replayed on read; copied rows | Fast reads on large tables; undo is a pointer move |
| D2 | before Nov 2026 (PLAN.md) | Clash rules run on the server only | Shared with the browser in `packages/core`; server only | One source of truth; the rules need the database. PLAN.md:46 records the change. |
| D3 | 22 Nov 2026 | The copied rows are the source of truth. Edits are not stored in a form that can be replayed, and rebasing onto a new feed is future work. | Store each edit's parameters now; accept as built | Owner accepted as built |
| D4 | Nov 2026 (router-plan) | The journey router is a separate Java service that reads the editor's GTFS export | In Node; a separate service | Speed targets; a clean boundary (the router never reads the database) |
| D5 | before Nov 2026 | Road paths come from an outside OSRM server. **Superseded by D16** (25 Nov 2026), built 26 Nov 2026. | Valhalla with OSM in the database (the original plan); OSRM API | Nothing to host yet. A routing server of our own is still planned. |
| D6 | 22 Nov 2026 | The vehicle catalogue ships with placeholders, and real NSW vehicle types remain the aim | Placeholders as the design; placeholders for now | Owner: the placeholders are as built and the aim stands |
| D7 | 22 Nov 2026 | Lint with oxlint, not ESLint | ESLint with typescript-eslint; oxlint; Biome | typescript-eslint does not support TypeScript 7 |
| D8 | 23 Nov 2026 | Organise code by feature folders: one folder per part of the product, plus `shared/`, with the conventions in `CLAUDE.md` and `docs/codebase-map.md` | By kind (`components/`, `hooks/`, `routes/`…); by feature | What changes together lives together, and it matches how `sim/`, `timeline/` and `inspector/` already work. By kind spreads one feature over five folders. Moved to in stages (`docs/refactor-plan.md` stage 2). |
| D9 | 23 Nov 2026 | Web and API share request and response types written once in `packages/core/src/api/` (A), with a schema library (B) for request bodies later | A: shared types; B: a schema library (such as Zod); C: a client generated from the API | A needs no new library and no build step. B, checking request bodies when the app runs, can be added route by route before hosting. |
| D10 | 23 Nov 2026 | Refactor stages 3 (split `scenarios.ts`) and 6 (numbered migrations) are done before the work in BRD `trustworthy-edits` | Split first; fixes first then split; build into today's files | That work lands almost entirely in `scenarios.ts`, and it needs schema changes. Details: `docs/architecture/trustworthy-edits.md` §1. |
| D11 | 23 Nov 2026 | An edit's change list is worked out on read from the rows the edit tagged (`created_edit`, `removed_edit`, `scenario_removed.edit_seq`, `cloned_from`). Only the reasons for estimates are stored (`scenario_edit_notes`). | Worked out on read; a full record at apply time; each edit kind writing its own | Covers every edit kind at once, adds almost no time to edits and stores no copy of the timetable. It depends on the rule in 5.3 that an edit changes only rows it made. |
| D12 | 23 Nov 2026 | `import --replace` runs as one database transaction; packs are written after the commit | One transaction; build beside the old day and swap | The smallest change, and Postgres keeps showing the old day to readers until the commit |
| D13 | 23 Nov 2026 | Coding standards gaps become tickets; all new code meets the standards in section 14 now | Tickets with strict new code; record only; fix all first | Fixes land without a week's delay, and the gaps stop growing |

Decisions D14 to D34 come from BRD `access-analysis` 1.0 and were taken by the architect on 25 Nov 2026 under the owner's delegation (the owner may reopen any). The full reasons are in `docs/architecture/access-analysis.md` §1. All are built (26 Nov 2026, branch `feature/access-analysis`), and D5 is superseded by D16.

| # | Date | Decision | Options considered | Reason |
|---|---|---|---|---|
| D14 | 25 Nov 2026 | Road routing is GraphHopper 11.1 embedded in `router-road` behind a `RoadRouter` interface: car profile, speed-up index on, no turn costs | GraphHopper embedded; OSRM in Docker; Valhalla in Docker | One Java service; licence and features checked in router-plan §14; the interface allows another engine later |
| D15 | 25 Nov 2026 | `ROUTER_ROAD` = `auto` (default), `on`, `off`, `only`; road-only is the same jar on port 3003 (`npm run router:road`, 512 MB); the graph is memory-mapped; the main router's heap goes to 1 GB | Always on; a setting; a separate service only | A5 and NFR-2 with no code change between the two ways of running |
| D16 | 25 Nov 2026 | The router answers `POST /v1/road/route`, `POST /v1/road/table`, and OSRM-shaped `route`, `table` and `nearest` at its root, so `ROUTER_URL=http://localhost:3002` needs no change to `roads.ts`; the code default for `ROUTER_URL` stays "unset means none" | Root OSRM paths; a prefix; a new client in `roads.ts` | FR-13 "no other change"; tests that unset `ROUTER_URL` stay unaffected. Supersedes D5 when built. |
| D17 | 25 Nov 2026 | Many drives at once are repeated speed-up-index routes over the thread pool; `/v1/road/table` replaces the planned `/v1/road/bulk` | Repeated routes; a one-to-many search on GraphHopper internals | No open-source matrix (router-plan §14); fast enough for NFR-1 |
| D18 | 25 Nov 2026 | Road data: Geofabrik Australia, cut to the Opal area box with osmium in a Docker image built from Debian's package, built by `npm run road:data` into `data/router/road/opal`; tests use a hand-made `.osm` file | Whole Australia; osmium cut; third-party osmium image | A quarter of the import memory; no stranger's image; tests need no `data/` |
| D19 | 25 Nov 2026 | A point more than 500 m from a road is "no road" | No limit; fixed; a setting (chosen, default 500) | BRD edge case |
| D20 | 25 Nov 2026 | An access analysis runs in the API process like sim runs: one at a time, resumed at start, results written per batch | In the API; on the router | Only the API sees both routers and the database; batches survive the dev API's restarts |
| D21 | 25 Nov 2026 | Public transport times come from `/v1/journeys/bulk` (capacity off, summary) in batches of 500, on a timetable loaded as sim runs load one, cut to a box round the zone and points of interest widened by 15 km; the router client and timetable loading move out of `sim.ts` first | Single requests; bulk; a simulation run | Speed and progress (NFR-1); reuse of tested code |
| D22 | 25 Nov 2026 | Car times: one `/v1/road/table` per point of interest per 1,000 sample points | One big table; single routes | Progress and cancel within seconds |
| D23 | 25 Nov 2026 | Public transport time is arrival minus the asked departure; the first wait counts as waiting | The journey's own duration | FR-11 "leaving at the departure time" |
| D24 | 25 Nov 2026 | Six new tables in `0010_access_analysis.sql`; 0002 to 0009 are left to `trustworthy-edits` | Next free number | Two branches add migrations at once; the runner allows gaps and refuses duplicates |
| D25 | 25 Nov 2026 | Zones and points of interest are global; an analysis copies them when made | Per baseline; global | Places do not change with the timetable; finished analyses never change |
| D26 | 25 Nov 2026 | Sample points are cell centres of a square grid in local metres from the zone's south-west corner, with the flat-earth factors of `roads.ts`; each keeps its column and row | Hexagons; round-coordinate grid | Deterministic; simple lines and comparison |
| D27 | 25 Nov 2026 | Lines and bands of equal ratio by our own marching triangles in `packages/core`, leaving out squares with a missing corner | d3-contour 4.0.2; marching squares | d3-contour cannot leave out missing values (FR-12); no library needed |
| D28 | 25 Nov 2026 | Lines are worked out by the API on request | In the browser | One place for the map and the export |
| D29 | 25 Nov 2026 | Web: an "Access" left pane in `apps/web/src/analysis/`, one app-store field, layers in `map/use-analysis-layers.ts` and `use-analysis-result-layers.ts` | A modal; a pane | Like the Simulation pane; `store.ts` and `MapView.tsx` barely grow |
| D30 | 25 Nov 2026 | Each pair's journey legs (summary) are stored at run time; the car path is asked for on click. Rides drawn as straight lines: superseded by D39 | Ask again on click; store | Reopening and sameness (FR-16, NFR-4) |
| D31 | 25 Nov 2026 | Two analyses compare when their copied zone outline and spacing are the same and both have the point of interest | Same zone id | Points must line up |
| D32 | 25 Nov 2026 | The fixture e2e runs analyses against a fake router written in Node | Skip without routers | Real coverage of the job with no Java |
| D33 | 25 Nov 2026 | Developers may run Gradle on the access analysis router tickets, one Gradle build at a time | Owner-run only | The owner asked for the epic to be built overnight |
| D34 | 25 Nov 2026 | Starting values: walk 800 m, longest journey 120 min, 3 changes, all modes but school buses, parking 5 min, traffic 1.0/1.4/1.2/1.4/1.0, spacing 250 m, lines at 1, 1.5, 2, 3, 4, departure 08:00 | | BRD Q1, Q2 and the router's settled walking rules |

Decisions D35 to D37 answer the owner's request of 26 Nov 2026 to make the Access pane feel like a map editor and to choose the map's look. The owner chose satellite from Esri World Imagery and full editing; the rest was decided by the developer under the owner's delegation (`docs/architecture/access-analysis.md` §12, "Map editor").

| # | Date | Decision | Options considered | Reason |
|---|---|---|---|---|
| D35 | 26 Nov 2026 | The basemap is chosen apart from the theme, for the whole app: Light (OpenFreeMap positron), Streets (liberty), Dark (dark) and Satellite (Esri World Imagery, no key, with Esri's Boundaries and Places labels over it and Esri's credit). It follows the theme until one is picked, and the pick is kept in the browser (`localStorage`, key `basemap`). The map is rebuilt on a change, as for the theme; the map's colours come from the basemap's tone (light set over Light and Streets, dark set over Dark and Satellite). Code: `apps/web/src/map/basemaps.ts`, `basemap-choice.ts`, `BasemapPicker.tsx` | Tied to the theme; a picker; Mapbox or MapTiler satellite (needs a key) | The owner could not see buildings (liberty draws them, with house numbers); Esri's imagery needs no key. Esri's terms want the credit shown, which the attribution does; heavy use would need an ArcGIS account |
| D36 | 26 Nov 2026 | The Access pane's zone and points of interest are made on the map: a tool bar floating beside the side panel (Draw zone, Place point of interest; Z, P, Escape, Backspace, Enter), and a name box on the map over what is to be named. The name box is a plain positioned div placed with `map.project` and moved as the map moves, not a MapLibre popup, so that it is ordinary React. The side panel keeps the lists (pick, tick, rename, delete) and a hint | Keep the side-panel forms; a MapLibre popup with a React portal; a positioned div | The owner found naming first and clicking after awkward; a div needs no portal and follows the app's styles |
| D37 | 26 Nov 2026 | A saved zone is reshaped in place: the picked zone shows corner handles (drag to move) and handles mid-side (drag to add a corner); the new outline is sent as `ring` in the zone's PATCH, checked by the same rules as a new zone, and a name alone still renames. Analyses keep their own copy (D25), so reshaping changes none. A pin is dragged to move it (the PATCH with `lon` and `lat` that already existed) | A new outline as a new zone; PATCH with `ring` | Full editing was asked for; no migration or change to how analyses store zones is needed |

Decision D38 answers FR-21 of BRD `access-analysis` 1.1 (arrive-by) on the journey router's side; the design was set by the coordinator and built by the developer (`docs/router-plan.md` §22). D39 is kept for the ride-paths work.

| # | Date | Decision | Options considered | Reason |
|---|---|---|---|---|
| D38 | 26 Nov 2026 | Arrive-by is a backward RAPTOR search in `router-core` (`BackwardSearch.java`) that finds the latest departure under the forward search's own rules (time to change, longest walk, most rides, kinds of vehicle, staying aboard a vehicle that runs on; loads not looked at), then the ordinary forward search from that departure, keeping its journeys that arrive in time. Requests give `arriveBy` in place of `depart` (exactly one), on `POST /v1/journeys` and per query in `/v1/journeys/bulk`; capacity must be off. Answers add `arriveBy` and `earlyWait` (arriveBy less the arrival) to each journey. In bulk, arrive-by queries that share their end, time and limits share one backward search | A binary search over forward searches; backward search with legs rebuilt from its own labels; backward search then a forward search from its answer | The backward search is the efficient many-to-one direction (one per point of interest); planning the journey forwards gives legs of exactly the forward shape with no second path-building code, and the forward search arriving in time checks the two searches against each other. Forward bulk does not share searches between queries, so sharing is new |
| D39 | 26 Nov 2026 | A picked sample point's rides follow their vehicles' paths. A run keeps each ride's trip id and its two stops' ids in the stored legs JSON (no migration); the point's detail looks up the trip in the analysis's day (its scenario's trips included) and cuts the trip's shape between the two stops (`packages/core` `ride-path.ts`: the feed's distances, else snapping every stop in order so loops are cut on the right pass). No shape, or one far from the stops: stop to stop. Rides stored before ids were kept find a trip of their line at the stored places and times; failing that, the straight line, marked "path not known". Walks stay straight. Supersedes D30's straight rides | Store the paths at run time; ask the router for the stops passed (`detail: legs`); look up on click | The owner saw straight lines where the bus goes. Paths are only needed for one point at a time, so storing about 2 KB more per pair is not worth it; trip rows are never changed once made (an edit adds new rows), so a lookup later gives the same path. The router's `position` is the place in the box-cut export, not `stop_sequence`, so it is not kept; times tell a loop's two calls apart |
| D40 | 26 Nov 2026 | Arrive-by analyses in the API and web app (FR-21). An analysis's settings JSON gains `timeMode` (`depart` or `arriveBy`); the time stays in `departSecs` in both modes, and settings saved before have no `timeMode` and read as `depart` (`withTimeMode`), so no data changes. Each pair's early wait goes in a new column, `analysis_results.early_wait_secs` (migration 0011, null for depart-at). The bulk query sends `arriveBy` in place of `depart`. The public transport time is arriveBy less the journey's departure; the wait is what is left after walks, rides and early wait; the longest journey applies to it; the traffic factor is that of the arrive-by time. Depart-at text now says "Depart 08:00" (names, list, legend). The export appends `time_mode` (`depart`, `arrive_by`), `time` and `early_wait_mins`. An arrive-by and a depart-at analysis are still comparable (D31 unchanged) and the comparison says how they differ | A separate `arriveBySecs` setting; renaming `departSecs` with a data migration; the early wait in the legs JSON or worked out from the legs; a `time_mode` column | One time field keeps old settings valid and every reader of the time (traffic factor, settings line) right for both modes with no data change; the name is documented. A column makes the early wait a plain read for the point detail and export, where deriving it from legs would mean the last leg's arrival, which walks do not store |
| D41 | 26 Nov 2026 | The setup's zone and point of interest lists show only the saved places near the map's view (a zone whose outline box overlaps it, a point inside it, with a quarter of the screen's size added on each side) plus the ones picked, with a count of those elsewhere and a Show all button. Places stay saved for reuse and belong to no analysis (D25 unchanged). The map's bounds after each move are kept in a small shared store (`shared/map-bounds.ts`); the filter is `analysis/setup/nearby-places.ts` | Places owned by one analysis (no reuse); a filter by distance from the picked zone; hiding them from the map only | The owner works on one area at a time ("I don't need Newcastle points and zones in my Dee Why analysis") and moves the map there to draw, so the screen is the best guide to the area; picked places stay listed so a pick never vanishes; Show all keeps every saved place reachable |

Decisions D42 to D48 come from BRD `duplicate-line` 1.0 (1 Dec 2026). The owner asked for the design to be decided without further questions; the options and reasons are in `docs/architecture/duplicate-line.md` §1.

| # | Date | Decision | Options considered | Reason |
|---|---|---|---|---|
| D42 | 1 Dec 2026 | Duplicating a line is one edit kind, `duplicateLine`: a new scenario-owned line and stop patterns, trips copied with `cloneTrips` and an offset, paths shared, vehicles from `assignVehicles(..., 'fresh')` | A new edit kind; "New line" fed the old stops; many edits from the browser | One undo; keeps the real timetable |
| D43 | 1 Dec 2026 | Deleting a stop pattern is one edit kind, `deletePattern`, that removes its trips | A new edit kind; a flag on the stop pattern | A stop pattern with no trips is already left out of every list |
| D44 | 1 Dec 2026 | Renaming a line is a plain change to its row (`PATCH /api/scenarios/:id/routes/:routeId`), not an edit, and only for lines the scenario made | A plain change; an edit with names kept per edit in a new table | Lines are not copied per edit; an undoable name is too much machinery for a label |
| D45 | 1 Dec 2026 | The trip times choice is `anchor: 'kept' \| 'start'` on `retime` in `packages/core`, sent as `keepStart` on a reshape; the preview returns one figure, `firstStop.shiftSecs` | An option on `retime`; a shift applied afterwards | Pure logic, unit-tested; the default is today's behaviour |
| D46 | 1 Dec 2026 | "Change the other direction to match" starts off in the web tool; the API still treats a missing `bothWays` as on | Web only; also the API's default | Closures, tests and old requests behave as before |
| D47 | 1 Dec 2026 | Stop search is `GET /api/baselines/:b/stops/search` with a plain name match, nearest first, at most 20 | A new route with `ilike`; a search index; the map tiles | Quick enough for one day's stops; no migration |
| D48 | 1 Dec 2026 | Moving and replacing stops are pure list functions in `packages/core/src/edits/stop-list.ts`; rows are dragged with native drag and drop, with buttons for the keyboard | Pure functions and native drag and drop; a library | No new dependency |
| D49 | 1 Dec 2026 | Recolouring a line follows D44: a plain change through the same route (`color` beside `name`), only for lines the open scenario made, with the text colour set to black or white to suit | The same route; an edit, so that published lines could be recoloured too | Asked for by the owner for duplicated lines; one rule for name and colour; published lines keep the feed's colours |
| D50 | 1 Dec 2026 | Stop search matches a stop the scenario added by its mode, as it does a published stop. Replaces the rule in the design (2.5) that any stop the scenario added is offered to a road line | By mode for all stops; every added stop offered | Found by the peer review of 1 Dec (F10) and agreed by the owner: added stops carry the mode they were added for, so the wider rule only offered train platforms to bus lines |
| D51 | 2 Dec 2026 | A new stretch next to a stop the line keeps is timed partly from the timetable: over the road it shares with the old stretch on that side of the stop (within 40 m for road lines, 60 m otherwise, and at least 200 m of it), the published time is kept in proportion; only the rest is estimated (`reshape/shared-road-time.ts`, `sharedLengthM` in core) | Share of the old path; nearness of the new path to the replaced stop; leave it and tell people to add then remove | Found by the owner: B1 sent on from Wynyard to Central came out 30 minutes longer, because the whole 7.6 km from Neutral Bay was timed at the speed of city buses. Nearness to the stop was tried first and missed the outbound case by 7 m; the shared road does not depend on which street the path takes at the end |
| D52 | 2 Dec 2026 | A reshape can work out the line's vehicles again in the same edit (`replan` on the body; `reshape/replan-after.ts`). The tick box in Change route is on each time | Part of the reshape edit; a second edit sent after it; fix the clashes one by one | Asked for by the owner: B1 sent to Central both ways left 179 vehicles whose next trip left before they arrived. One edit means one undo takes back the route and the vehicles together |
| D53 | 2 Dec 2026 | The path of a road line's route change can be steered: `via` points, each after a stop of the new list, which the router is sent through in order; and `likeOtherWay`, where a new stretch takes the other direction's path turned round if that passes within 250 m of both its ends. A stretch between two kept stops, once pulled, is timed as a way round (longer in proportion). Points are dropped when the stop list changes. The map side is `map/use-builder-path.ts`, which also took the drawing of the line being changed out of `MapView.tsx` | Points the router goes through; drawing the path freehand; only copying the other direction | Asked for by the owner: the router chose a longer way one way than the other. Points keep the path on real roads; the other direction's path is used as drawn, so one-way streets are not checked |
| D54 | 2 Dec 2026 | A day is brought in from the screen by running the import command (`packages/gtfs/src/cli/import.ts`) as a process of its own, one at a time, from `apps/api/src/feeds/`; its output is kept in memory as the progress the screen shows. The source is the latest TfNSW feed or a GTFS zip uploaded to `data/feeds/uploads/`. `--replace` is never passed, so a day that has scenarios is left alone | Spawn the command; import inside the API process; a job table in the database | Asked for by the owner. The command already fetches, refuses and rolls back, and is tested; a process of its own keeps its memory apart from the API's. The cost: if the API restarts mid-import (the development API does on any source change), the import is stopped with it and nothing is added; the screen then says the import was lost (corrected 2 Dec: this row first said the import carries on) |
| D55 | 2 Dec 2026 | Where a road line's new stretch keeps the published time over road it shares with the stretch it replaces (D51), the road beyond the shared part is timed by its drive: the road router's time between the stretch's two stops, less its time over the shared part of the old stretch, gives the speed (`restDriveSecs` in core, `routing/drive-time.ts`). Without a road router, or for other modes, that part is estimated as before | Speed of services nearby (as before); the drive made slower by how much slower the line's published trips are than the drive over the shared road | Asked for by the owner: B1 ended at Railway Square in place of Wynyard came out 15 minutes longer for 2.5 km and a 4 minute drive, because buses nearby stop every few hundred metres and the new road has no stops. The cost: the drive is the same all day and knows nothing of traffic, so it is on the quick side at busy times |
| D56 | 3 Dec 2026 | Change route can be for only some of a stop pattern's trips (`tripIds` on the `reshape` edit and its preview): the picked trips move to the new stop pattern and the rest stay. A rule (every Nth trip, between two times; `pickTrips` in core) only ticks trips on the screen and is not kept. With "the other direction", only the trip each picked trip's vehicle runs next is changed (`tripsRunNext`), on the one opposite stop pattern that matches best. Trips whose new stops another stop pattern of the line already runs the same way join that stop pattern and its path, unless the path was dragged (`patternToJoin`). "Copy" on a stop pattern opens Change route with no trip ticked | A stop pattern made first with no trips and trips given to it later; a rule that is kept and re-applied when trips are added or shifted; picking the return trips by hand | Asked for by the owner for B1: some buses to run a different way without copying the line. A stop pattern holds no times and one with no trips is not listed, so a copy exists once a trip runs it. A kept rule would move trips between stop patterns behind the owner's back. Following the vehicle keeps buses where their next trip starts. The cost: a stop pattern cannot be prepared with no trips, and return trips spread over several opposite stop patterns are only changed on one |
| D58 | 3 Dec 2026 | A scenario is copied by copying its rows, not by doing its changes again: one transaction sets aside a new id for every row the scenario owns (trips, stops, paths, lines, stop patterns, vehicles), copies the rows under those ids with each link between them pointed at the new row, and copies the stop times, removed trips, removed stops, closures and the list of changes (`apps/api/src/scenarios/copy.ts`). Links to published rows are kept. The whole list of changes is copied, undone ones included, with the same change numbers, so undo and redo work in the copy. GTFS ids and stop pattern keys, which must be the only ones of their kind in a day, get the mark `~c` and the copy's number at the end (an earlier copy's mark is taken off first). Every column of each table is copied, read from the database, so a column added later is copied too. Simulation runs and access analyses are not copied. The copy is named after the original with "copy" and is opened | Do each change again in a new scenario (slow, needs every request kept, and the road router can answer differently the second time); copy only the changes in force and drop the undone ones (the copy could not redo them); a scenario layered on another scenario (every query that asks what a scenario can see would have to follow the chain) | Asked for by the owner, to try a change on a copy and keep the original. Rows carry the change that made or removed them, so a row-for-row copy is exact at every point of undo and redo. The cost: a new column that points at a row a scenario owns has to be named in `copy.ts`; the fixture suites delete the original and then use the copy, which finds one that was missed |
| D59 | 4 Dec 2026 | Trips are moved to another stop pattern of their line by a new edit kind, `moveTrips` (`apps/api/src/scenarios/edits/move-trips.ts`), which writes the trips with Change route's own writer (`applyReshape`), joined to the stop pattern that is already there, so no stop pattern or path is made. Each trip is timed on its own (`moveTimes` in `packages/core/src/edits/move-trips.ts`): it keeps its time at the first stop it shares with the new stop pattern and its own run time on every stretch both run without a stop between; everywhere else it takes the run times and stop times of a donor, the trip of the new stop pattern that leaves that first shared stop nearest in time. Trips are grouped by the stops they really call at (stops run through are left out), not by their stop pattern, and stops are matched by station, so another platform of the same station is the same stop. The trips run next move to the stop pattern of the other direction that is the new one turned round (`mirrors`: the same stop, the same station, or within 150 m, in the opposite order); with none, they stay and the summary says why. The summary before the move is a dry run: `tryEdit` in `engine.ts` makes the move in a transaction, reads the trips and the clashes back, and rolls it all back, in a scenario that lasts only as long as the try when the published day is open. A clash is new when the same two trips did not clash the same way before. On the trip diagram, picked trips are a list of trip ids in the app store, kept apart from the move so that other actions can use them later | Send the `reshape` edit with the other stop pattern's stops and the picked trip ids (it takes one stop pattern's trips at a time, plans a path it then throws away, asks the road router for it, and times new stretches from all published trips by part of the day, not from the stop pattern's own trips); work the summary out without making the move (a second copy of the rules, which would drift from what Apply does, and no clashes); match stops by platform (a move between two stop patterns that use different platforms at one station read as a stop lost and a stop gained, and lost the trip's own times there) | BRD `move-trips-to-stop-pattern` 1.0 (Q1, Q2). The owner sees the same figures before and after Apply because they come from the same code. The cost: the summary takes as long as reading a scenario's clashes, about 1 to 2 seconds on a full day and about 3 in a scenario that already has changes (NFR-1 asks for 2); and a donor far away in time gives times from another part of the day, which the summary shows but does not warn about |
| D60 | 4 Dec 2026 | The results window's "How full" tab reads only `sim_trip_loads`, through three routes in a file of their own (`apps/api/src/sim/results-how-full.ts`, lent `pair`, `cached` and `lineOf` by `results-read.ts`). For one line the server sends every departure of both runs (trip, station, time, aboard, places, left behind) and the stations in order; the browser gathers them into the squares of the grid (`gridOf` in `packages/core/src/how-full.ts`), so the width of a column, the run shown and what a square stands for change with no request. The steps of the scale are in core and used by both sides: the server sends trips counted by step, not percentages cut up in SQL. Stations are put in order from the trips' own calls (`orderStations`: the longest trip first, others' stations placed after the one they come from), not by average position, which puts a short working's first stop at the start of the line. Two runs are set against each other by time slot at each station, never trip against trip. The grid is a canvas with the station names and hours as sticky HTML beside it, and the square under the pointer or the arrow keys is put into words in a strip that is read out | A table of squares in HTML (30,000 cells for a busy line by trip); the server sending finished squares (a request for each change of width or view); ordering stations by average position, as the line card does; a floating box by the pointer for a square's figures (nothing for the keyboard); the same four colours as the map (80% and 99% alike, 100% and 160% alike) | BRD `how-full-chart` 1.0. No table changed and nothing new is stored, so archived runs work. The cost: `sim_trip_loads` holds only trips that carried someone, so a trip that ran empty all day leaves blank squares; and the scale's eight steps are not the map's four |
| D61 | 4 Dec 2026 | The headline measures of how full are sums the server makes over `sim_trip_loads` for the network, one line (`?line=`) or the departures from one station (`?stop=`), in the hours asked for (`results/how-full/summary`, in `apps/api/src/sim/results-how-full-measures.ts`); the shares and the sentences are worked out from the sums by one module both sides use (`packages/core/src/how-full-measures.ts`), so the tiles and the words cannot disagree. Time aboard is counted stretch by stretch, each call with the next (a window over each trip's calls, kept to the trips of the line or the trips that call at the station). A station's own view reuses the line's grid with a row for each line in place of each station (`results/how-full/stops/:stop`), and takes the most waiting from `sim_stop_activity`. The hours are any two times: `range` in the results window's state, sent as the same `from` and `to` a part of the day sends, so every route and the map follow it with no change of their own | Work the measures out in the browser from departures (the whole network's would have to be sent); store them with the run (a table, and a stale answer when the hours change); a second grid component for stations; people left behind for a line or a station (the journeys do not say where it happened) | BRD `how-full-chart` 1.1. The cost: the network's measures take 2 to 5 seconds the first time on a big run, as every call is put in order to find the next; after that the answer is kept in memory |
| D62 | 4 Dec 2026 | A line can have a vehicle type of its own by default. A new table, `line_default_vehicle`, names a line by its mode and short name (a line has a new row in `routes` for each day imported) and the import sets `routes.vehicle_type_id` from it (`packages/gtfs/src/import/line-defaults.ts`); migration 0012 does the same for the days already in, and for the duplicates and closure parts scenarios had made of those lines. The view `trip_vehicle` already resolved a trip's type as trip, then vehicle day, then line, then mode, so nothing else changes and a type chosen in a scenario still wins. The first entry is the B1: a new type, the B-Line double-decker bus, 85 seated and 15 standing (the owner's figures, so not marked a placeholder) | Change the standard bus for every line (the B1 is the exception, not the rule); set the type on every B1 trip (39 thousand trips a day keep theirs null so that the line's applies, and trips a scenario adds would not get it); a `setVehicleType` edit in each scenario (the published day, which runs are compared against, would still be 65 places); write `B1` into the import's code (the next line would need code again) | Asked for by the owner on 4 Dec 2026. The cost: a published line's row is changed after import, which until now only happened at import; and adding a vehicle type changes every timetable's capacity version, so every earlier run shows as out of date though only runs that carry the B1 differ. There is no screen for the table yet: another line is a row added by hand |

## 11. Issues and discrepancies

### Open

| # | Found | Where | Who acts |
|---|---|---|---|
| I6 | Coding standards gaps (section 14): no check for unused variables or parameters; 20 uses of `any` and 32 `as never` casts; 28 files over 300 lines and no file length check. Decided by D13. | `tsconfig.base.json`, `.oxlintrc.json`, `apps/*/src`, `packages/*/src` | Project manager (tickets) |
| I7 | The copy-on-write rule "an edit changes only rows it made, apart from the tag that removes an earlier row" holds in the code sampled but is not enforced or written down in the code. D11 depends on it. | `apps/api/src/scenarios/` | Developer (a check for every edit kind, BRD `trustworthy-edits` step 3) |
| I8 | Java files over 300 lines (`RouterServer.java` 738 since the road endpoints were registered, `Simulations.java` 677, `JourneyApi.java` 659, `Timetables.java` 374). The new road files are all under 300. Section 14's short-file rule is written for TypeScript, and T-19's check covers only `apps/` and `packages/`. Should the rule and its check cover `services/router`? (access-analysis AAI-2) | `services/router/router-server/` | Owner |
| I9 | NFR-5 of `access-analysis` ("no coordinates sent outside the machine") is read as routing requests only; basemap tiles still come from OpenFreeMap, and their addresses say which part of the map is viewed (access-analysis AAI-5) | `apps/web/src/app/theme.ts` | Owner, then BA |

### Resolved: fixed in the code

| # | Found | Fixed | The fix |
|---|---|---|---|
| I2 | The file header said "nothing is written", but `buildLinkLoads` deletes from and inserts into `sim_link_loads`. | 23 Nov 2026 | The header of `apps/api/src/sim/results-read.ts` now says the file reads results and also writes the link loads. |
| I3 | Undo and redo did not check `editBusy`, so Ctrl+Z during an edit in flight was not refused. | 23 Nov 2026 | `step` in `apps/web/src/scenarios/scenario-client.ts` returns at once while `editBusy` is set, as `applyEdit` does, so the button and the keys send nothing until the edit lands. |
| I4 | Two strings said vehicle types are picked "while editing a scenario". | 23 Nov 2026 | `TripEditTools.tsx` and `FleetPanel.tsx` now say the pickers are there whenever a day is open, and the first change starts a scenario. |
| I1 | Re-importing a service date deleted that baseline and all its scenarios by cascade, with no warning. | 23 Nov 2026 | The importer refuses a day that has scenarios unless given `--replace`, and says how many it would delete. `npm run db:backup` and `db:restore` back up and restore the whole database. The cascade itself stays. |
| I5 | The importer wrote packs to `data/packs` relative to the working directory and ignored `PACKS_DIR`, which the API reads. | 23 Nov 2026 | `packsDir` in `packages/gtfs/src/import/packs.ts` now uses `PACKS_DIR`, otherwise the repo's `data/packs` found from the file's own location, as `server.ts` does. |

### Resolved: the docs are stale and the code is right (owner, 22 Nov 2026)

Each line below should be corrected in its document when that document is next edited.

| Doc line | Says | The code |
|---|---|---|
| PLAN.md:87, 95, 98 | Validity rules are shared with the browser and run in both places | Server only (`scenarios.ts` `conflictsIn`) |
| PLAN.md:96, 98 | `packages/gtfs` does import and export; the server does import | Export is `apps/api/src/export/routes.ts`; import is a CLI |
| PLAN.md:98 | The browser loads only what is on screen | Every mode's whole-day pack is loaded at start (`apps/web/src/app/App.tsx` (pack loading)) |
| PLAN.md:110, 139 | Import builds the network graph and run times per link | `tracks.ts` builds the graph in memory when first needed; `timings.ts` works out run times at edit time |
| PLAN.md:121-122 | OSM in the database; Valhalla | An outside OSRM server (`roads.ts`) |
| PLAN.md:135 | The edit log allows rebasing | Kind and summary only (D3) |
| PLAN.md:137 | Vehicle days include empty repositioning runs | Only `gap_count`; no deadhead rows |
| PLAN.md:147 | The catalogue ships with NSW defaults | Seven `DEFAULT-*` placeholders plus train types made at import (D6) |
| PLAN.md:30 | Five modules; "Phases 0 and 1 are built"; "the editor does not call it yet" | Six modules; phases 0 to 4 are built; `apps/api/src/sim/sim.ts` calls the router |
| PLAN.md:9; `router-bench/build.gradle.kts:1-2` | The demand generator is next (phase 5) | Built: `router-sim/.../DemandGenerator.java` |
| PLAN.md:46 | Dragging exists only on the trip diagram | All three charts drag (`PlatformView.tsx`, `VehicleView.tsx`) |
| PLAN.md:334, 348 | "Draw a new line" is in the left panel; the "Close a road or a line" button is on the map | Rail buttons "Draw a line" and "Close a road" (`LeftRail.tsx`) |
| `services/router/README.md:10` | "The editor does not call the service yet" | It does (simulator). Corrected 26 Nov 2026 (AA-25). |
| `services/router/README.md:364` | The "S1" label is missing | Typo. Corrected 26 Nov 2026 (AA-25). |
| `docs/router-plan.md:3` | The website's use of the router is not built | True only for journey planning (phase 7) |
| `docs/router-plan.md:198-200` | Walking links: 400 m, 1.2 m/s, cap of 40 | 500 m, 1.03 m/s, cap of 150 (`TransferSettings.java:50`); §18 already says so |
| `docs/router-plan.md:380` | `route(query, CapacityMode, loads)` | `route(Query, Preferences, Capacity)` (`Router.java:139`) |
| `docs/simulator-plan.md:3, 442` | Only the first two steps of §18 are built | All five tabs and the map layers are built (lines 684, 773) |

## 12. Risks, open questions and future direction

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| R1 | No authentication, an open bind and no upload limit | Fine locally; unsafe once hosted | Must be designed before any deployment (logins). Coordinates no longer go to a public routing server once `ROUTER_URL` names our router (D16). |
| R2 | Re-import cascades and deletes scenarios (I1) | Loss of work | Mitigated: the importer refuses without `--replace`, and `npm run db:backup` takes a whole-database backup first |
| R3 | Edits cannot be replayed (D3) | A new feed means scenarios cannot be carried over | Design rebasing when it is needed |
| R4 | The biggest files carry many concerns: `scenarios.ts` (edit engine, eleven edit kinds and the clash rules), `MapView.tsx` (about 2,000 lines) and `styles.css` (about 3,000 lines) | Changes are slow to review and easy to break | See the suggestions given with this document |
| R5 | The browser downloads all packs (about 53 MB for a weekday) | Slow first load on a poor connection | Load only the modes shown, or load packs by area (PLAN.md lists shrinking the vehicle data) |
| R6 | Sim jobs are in-process promises in the dev API, which restarts on every save | Runs are cut off while code is being edited. They resume at start, but the work is redone. | Run the API without `--watch` for long runs, or move jobs into the router queue alone |
| R7 | Every vehicle capacity is a placeholder | Capacity results in the simulator are not real | Real vehicle types (D6) |
| R8 | There is no CI | Regressions are found late | A small GitHub Actions job running lint, format and unit tests |

Open questions: the 16 router-plan questions (each has a default), and the delete-stop rule awaiting your confirmation (PLAN.md).

## 13. Change log

| Date | Change | Why |
|---|---|---|
| 22 Nov 2026 | First version, written from the code as built | No architecture document existed; requested by the owner. No BRD. |
| 23 Nov 2026 | I2, I3 and I4 fixed and moved to the resolved table (ticket T-4) | Small known issues from section 11 |
| 23 Nov 2026 | Added D8 (feature folders) and D9 (shared web and API types) | Decisions taken in `docs/refactor-plan.md`; recorded here before files move (ticket T-5) |
| 23 Nov 2026 | I1 resolved; R2 mitigated | Refactor ticket T-2: import guard and backup scripts |
| 23 Nov 2026 | I5 resolved: the importer honours `PACKS_DIR`. The importer also takes a feed on disk (`FEED_PATH`), and `npm run test:e2e:fixture` runs the scenario e2e suite on a small test feed. | Ticket T-3: e2e tests without the real data or the dev servers. |
| 23 Nov 2026 | File paths updated for the feature-folder moves | Stage 2 of `docs/refactor-plan.md` (tickets T-6, T-7) |
| 23 Nov 2026 | Added D10 to D13, the copy-on-write rule in 5.3, issues I6 and I7, and section 14 (project structure and coding standards); pointed to the glossary and BRDs | Design of BRD `trustworthy-edits` v1.0 (`docs/architecture/trustworthy-edits.md`) |
| 25 Nov 2026 | Added D14 to D34, marked D5 superseded by D16, added issues I8 and I9. The context and component sections are updated when the work is built (AA-25), not before. | Design of BRD `access-analysis` v1.0 (`docs/architecture/access-analysis.md`) |
| 26 Nov 2026 | Access analysis built: §1, §3 (OSRM replaced by the journey router's road side; Geofabrik added), §4 (`router-road`, `apps/api/src/analysis/`, `apps/web/src/analysis/`), §5.1 (road graph and the five analysis entities), §6 (road and analysis interfaces), §8 (privacy, configuration, long-running work), §9, R1, I8 updated; two stale README lines corrected | Epic close-out, ticket AA-25 (access-analysis AAI-6) |
| 26 Nov 2026 | Added D35 (basemap picker), D36 (the Access pane's map editor) and D37 (reshaping a zone with PATCH `ring`) | The owner's request for a map editor and map views (branch `feature/aa-map-editor`) |
| 26 Nov 2026 | Added D38 (arrive-by in the journey router: a backward search, then the forward search from its answer) | BRD `access-analysis` v1.1 FR-21 (branch `feature/aa-arrive-by-router`) |
| 26 Nov 2026 | Added D39 (rides along their vehicles' paths), superseding D30's straight rides | Owner's report that public transport directions showed straight lines |
| 26 Nov 2026 | Added D40 (arrive-by analyses in the API and web app: `timeMode` in the settings, the early wait column) | BRD `access-analysis` v1.1 FR-21 (branch `feature/aa-arrive-by-app`) |
| 26 Nov 2026 | Added D41 (the setup lists only the saved places near the map) | BRD `access-analysis` v1.2 FR-4, FR-5 (branch `feature/aa-nearby-places`) |
| 1 Dec 2026 | Added D42 to D48 (duplicate a line, delete a stop pattern, rename a line, the trip times choice, stop search, moving and replacing stops in Change route) | BRD `duplicate-line` 1.0 |
| 1 Dec 2026 | Added D49 (recolour a line) and D50 (stop search by mode for added stops) | The owner's request to recolour a duplicated line; peer review `docs/reviews/2026-12-01-merged-review.md` |
| 2 Dec 2026 | Added D51 (a replaced stop's new stretch keeps the published time over shared road) | Found by the owner on the B1 copy |
| 2 Dec 2026 | Added D52 (vehicles worked out again with a reshape) and D53 (steering the path of a route change) | Asked for by the owner while changing B1 |
| 2 Dec 2026 | Added D54 (days brought in from the screen) | Asked for by the owner |
| 2 Dec 2026 | Added D55 (road beyond a replaced stop timed by its drive) | Asked for by the owner |
| 3 Dec 2026 | Added D56 (Change route for only some trips; trips join a stop pattern that already runs the stops) | Asked for by the owner |
| 3 Dec 2026 | Added D58 (a scenario is copied row for row, with its list of changes) | Asked for by the owner |
| 4 Dec 2026 | Added D59 (trips moved to another stop pattern: the `moveTrips` edit, donor times, the dry-run summary, picked trips) | BRD `move-trips-to-stop-pattern` 1.0 |
| 4 Dec 2026 | Added D60 (the "How full" tab: departures sent whole and gathered in the browser, the scale in core, stations ordered from trips' calls) | BRD `how-full-chart` 1.0 |
| 4 Dec 2026 | Added D61 (the headline measures of how full, a station's own view, any two times) | BRD `how-full-chart` 1.1 |
| 4 Dec 2026 | Added D62 (a line's own default vehicle type; the B1's B-Line bus) | The owner's request |

## 14. Project structure and coding standards

This section is placed last so that the section numbers other documents cite stay as they are.

**Folder layout and rules.** The layout is by feature (D8). The target tree, the folder rules, the naming rules and what may import what are in `docs/codebase-map.md` ("Conventions that decide where code goes" and "Planned layout"); that is the single copy, kept current with every move. In short:
- one folder per part of the product, plus `shared/` (web) for what everything uses;
- a folder over about 10 to 15 files gets subfolders by sub-feature;
- no catch-all `utils`, `helpers`, `misc` or `common` folders;
- tests beside the file (`name.test.ts`), end-to-end tests in each package's `test/`;
- scripts are npm scripts that point at `packages/gtfs/src/cli/` or a package's `test/`, not loose files at the root.

**Where new things go.**

| If you are adding… | Put it in… |
|---|---|
| Logic with no database or IO | `packages/core/src/<area>/`, with a `.test.ts` beside it |
| A type shared by the web app and the API | `packages/core/src/api/` (D9) |
| An edit kind | `apps/api/src/scenarios/edits/<kind>.ts` and one line in the registry (after stage 3) |
| A clash rule | `apps/api/src/scenarios/clashes.ts` |
| An API route | the `routes.ts` of its feature folder under `apps/api/src/` |
| A schema change | a new numbered file in `packages/gtfs/sql/migrations/` (`NNNN_<what>.sql`, the next free number); never edit a merged one |
| A panel or component | its feature folder in `apps/web/src/`, with its CSS beside it |
| A map layer | a hook `apps/web/src/map/use-<thing>-layers.ts` called from `MapView.tsx` |
| A CLI | `packages/gtfs/src/cli/`, with an npm script |

**The four standards.** Use whichever is stricter of these and the project's own rules.
1. **Folders by purpose**, as above. Checked by review against `docs/codebase-map.md`; there is no automatic check.
2. **Short files.** Aim for under about 200 lines; over 300 is too long and is split by responsibility. Exempt: migrations, generated files, lock files and large fixture data. Not enforced yet: there are 28 files over 300 lines (I6), shrinking under refactor stages 3 and 5.
3. **Strong typing, no `any`.** TypeScript `strict` is on (`tsconfig.base.json`), and `tsconfig.node.json` also rejects imports Node can't run. `any`, `as never` and unexplained casts are not allowed in new code, and request bodies get real types (D9). Not enforced yet: 20 uses of `any` and 32 `as never` (I6). Java compiles with `-Xlint:all -Werror`.
4. **No unused code.** No unused imports, variables, parameters, functions, files or dependencies, and no commented-out code. Not enforced yet: `noUnusedLocals` and `noUnusedParameters` are off, and oxlint runs only its correctness rules (I6).

**Commands that check them:** `npm run typecheck`, `npm run lint`, `npm run format:check`, and `/verify` before each commit. Per D13, the tickets for I6 add `noUnusedLocals`, `noUnusedParameters`, oxlint's `no-explicit-any` and a file length check to these.
