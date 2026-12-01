# Plan: Duplicate a line and edit its stop patterns

| | |
|---|---|
| BRD | `docs/brd/duplicate-line.md`, version 1.0 (Approved, 1 Dec 2026) |
| Architecture | `docs/architecture/duplicate-line.md` (Approved, D42 to D48) |
| Test plan | None; the BRD's section 5 lists the tests |
| Tracker | This file. The owner asked for a single ticket, so there is no spreadsheet and no epic |

**Assumptions:** one ticket, one pull request, as the owner asked. No design pass ticket: the architecture answers every design question (D42 to D48). The close-out (codebase map, glossary marks, `PLAN.md`) is part of the ticket's definition of done.

**Issues and discrepancies:** none open. AI-5 in the architecture (three files over 300 lines) is existing refactor work, outside this ticket apart from the split of `ReshapePanel.tsx`.

## How to work a ticket

- Branch `feature/duplicate-line`; a pull request with `gh`; never commit to `master`.
- Tests first: write the failing tests from the acceptance criteria and commit them before the code.
- Rules in `CLAUDE.md`: no TS build step (explicit `.ts` imports, erasable syntax), logic with no database in `packages/core` with tests beside it, file names and folders as in "Where code goes", plain English and British spelling in UI text and commits.
- The dev machine is short on memory: do not run several heavy jobs at once.
- Light review: green suites and the owner's own check before merging.

## DL-1: Duplicate a line, open and delete its stop patterns, re-arrange and replace stops

| | |
|---|---|
| Type | Build |
| Priority | Must have |
| Size | L |
| Who | agent |
| Review tier | `review-light`: no production deploy, no IAM, no data deletion (deleting a stop pattern removes trips from a scenario and can be undone) |
| Status | In review |
| Requirements | FR-1 to FR-19, NFR-1 to NFR-4 |
| Depends on | Nothing |

**What and why.** The owner wants to make a variant of a line (a B1 that starts at Central rather than Wynyard) without changing the real line or drawing a new one from nothing. Add "Duplicate line" to the line panel, make the Stop patterns tab's rows open Change route and deletable, and let Change route move and replace stops.

**Acceptance criteria.** Every `AC-FR-*` and `AC-NFR-*` in the BRD's section 4.

**Tests.**

- Unit: `retime` with each anchor; `moveItem` and `replaceItem`.
- Fixture e2e (`npm run test:e2e:fixture`): duplicate a line, offsets and their limits, the original unchanged, undo and redo, rename, delete a stop pattern, a reshape with a stop replaced under each trip times choice, stop search.
- UI (`npm run test:ui`, needs dev servers): the BRD's main flow, steps 1 to 8.

### Agent brief

**Read first:** `CLAUDE.md`; `docs/brd/duplicate-line.md`; `docs/architecture/duplicate-line.md` §2 and §3; `apps/api/src/scenarios/engine.ts` (`cloneTrips`, `removeTrips`, `applyEdit`); `apps/api/src/scenarios/edits/registry.ts`, `delete-line.ts`, `create-line.ts`, `reshape.ts` and `reshape/`; `packages/core/src/edits/reshape.ts` (`retime`); `apps/web/src/editing/builder.ts`, `editing/reshape/ReshapePanel.tsx`, `inspector/RoutePanel.tsx`.

**Design already decided:**

- D42: edit kind `duplicateLine` `{ routeId, name, offsetMins }`. New scenario-owned `routes` row (`gtfs_id` `COPY-<scenario>-<seq>`, `extra.copyOf`), one new `patterns` row for each stop pattern with trips, paths shared, trips copied with `cloneTrips` (`replace: false`, `keepVehicle: false`), vehicle types kept, `assignVehicles(..., 'fresh')`, `settlePlatforms`. Name at most 40 characters; offset a whole number from −120 to 120; no trip before 0.
- D43: edit kind `deletePattern` `{ patternId }` removes the stop pattern's trips.
- D44: rename is `PATCH /api/scenarios/:id/routes/:routeId` `{ name }`, only for a line whose `scenario_id` is that scenario; not an edit. `GET /api/routes/:id` gains `scenarioMade`.
- D45: `retime` gains `anchor: 'kept' | 'start'` (default `'kept'`); a reshape takes `keepStart`; the preview returns `firstStop: { name, shiftSecs } | null`.
- D46: `bothWays` starts false in the web tool every time; the API default stays on.
- D47: `GET /api/baselines/:b/stops/search?q=&mode=&near=&s=` in `apps/api/src/scenarios/stop-search.ts`; at least two characters; at most 20; nearest first.
- D48: `packages/core/src/edits/stop-list.ts` (`moveItem`, `replaceItem`); native drag and drop; `builder.reshape` gains `replacing` and `keepStart`.
- Web files as in the architecture's §2.6.

**Out of scope / don't touch:** the frequency editor; choosing stop patterns when duplicating; an offset per direction; renaming published lines; migrations (none needed); `services/router`; bringing `RoutePanel.tsx` and `scenarios/routes.ts` under 300 lines.

**Prove it:** `npm test`; `npm run typecheck`; `npm run lint`; `npm run format:check`; `npm run test:e2e:fixture` (needs `npm run db:up`). `npm run test:ui` and the NFR-1 timing need the dev servers and the real feed.

**Stop and ask:** anything that would need a migration; any change to what an existing edit kind does when sent as it is sent today; anything the architecture does not settle.

**Definition of done:** tests committed first and passing; the suites above green; `PLAN.md` "Where we are", `docs/codebase-map.md` and the glossary's "proposed" marks brought up to date; a pull request open for the owner's check.

### Closing note (1 Dec 2026)

**Built:** everything in the brief, on `feature/duplicate-line`. The failing tests were committed first (`7b7e146`), then the code (`34043e1`).

**Tests:** `npm test` (538 pass), `npm run typecheck`, `npm run lint` (no new warnings), `npm run format:check` and `npm run test:e2e:fixture` (scenario, duplicate line and analysis suites) all pass.

**Not done, for the owner's check:**

- `npm run test:ui` was run later on 1 Dec, twice, and passed both times (the journey router was not running, so its simulator step was skipped). The first run's screenshots showed two layout faults, since fixed: the Duplicate line form was squashed into the row of buttons, and the search box in a row being replaced was too narrow to read. Step 11b2 duplicates the line, opens a stop pattern from the tab, moves a stop with the arrows, marks one for replacing and calls it off, then undoes the copy. It has no check for dragging a row (AC-FR-13.1), for picking the replacement stop on the map or by name, for the trip times choice, or for "Delete" beside a stop pattern; the last three are covered through the API only.
- NFR-1 (a line of about 1,000 trips in 10 seconds) was not timed: it needs the real feed and the dev servers.
- AC-FR-16.1 "none of them deleted": the search uses `stopVisible`, as every other stop lookup does, but no test deletes a stop and then searches.

**Deviation to decide (for the BA):** the BRD says "with a scenario open" for Duplicate line and the Stop patterns tab (FR-1, FR-10, AC-FR-1.2). They were built to behave like their neighbours, "Change route" and "Delete line": shown whenever a day is open, and the first change starts a scenario by itself. Either the BRD's wording changes or the buttons are hidden until a scenario is open.

**Decisions made while building:**

- The reshape preview routes moved to `apps/api/src/scenarios/edits/reshape/routes.ts`, as closures' routes are, so `scenarios/routes.ts` got shorter (408 to 346 lines) rather than longer.
- The copy's `extra` holds only `copyOf`, not the original's `extra`, so a copy of a part of a line is not itself treated as a part.
- A stop picked to replace another may already be elsewhere on the line; the preview refuses it only if that puts the same stop twice in a row.

**File lengths:** `ReshapePanel.tsx` 265, `StopList.tsx` 144, `duplicate-line.ts` 101, `stop-search.ts` 66, the rest under 100; `RoutePanel.tsx` 379 (was 383) and `ui-smoke.mjs` remain over the limit, as before.

**For epic close-out:** the codebase map, glossary and `PLAN.md` were updated in this ticket, as its definition of done asked.

## Coverage

Every requirement, FR-1 to FR-19 and NFR-1 to NFR-4, is covered by DL-1.

## Change log

| Date | Change |
|---|---|
| 1 Dec 2026 | Created with one ticket, DL-1, from BRD 1.0 |

## Added after DL-1: recolour a line (1 Dec 2026)

Asked for by the owner once a copy could be made: it looked the same as its original on the map. A "Colour" box beside "Rename" recolours a line the scenario made. It follows decision D44, as a name does: a plain change, not an edit, so undo does not put the old colour back, and published lines are left alone. Not built: a colour box in the Duplicate line form, and recolouring a published line (that would have to be an edit).

Tests: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run test:e2e:fixture` pass. In a throwaway scenario a copied ferry line was recoloured through the panel in a headless browser: its badge, its line on the map and its vehicles took the colour, and the count of changes stayed at 1. The new step in `apps/web/test/ui-smoke.mjs` has not been run.
