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
| Status | In progress |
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

## Coverage

Every requirement, FR-1 to FR-19 and NFR-1 to NFR-4, is covered by DL-1.

## Change log

| Date | Change |
|---|---|
| 1 Dec 2026 | Created with one ticket, DL-1, from BRD 1.0 |
