# Architecture: Duplicate a line and edit its stop patterns

| | |
|---|---|
| BRD | `docs/brd/duplicate-line.md`, **version 1.0** (Approved, 1 Dec 2026) |
| Status | **Approved** (1 Dec 2026, under the owner's instruction to approve without further questions) |
| Date | 1 Dec 2026 |
| Checked against | commit `792964b` (`master`) |
| System architecture | `docs/architecture/system.md` (decisions D42 to D48 come from this document) |

How the BRD's requirements fit the application: what goes where and what is stored. It describes design, not code. The words are the glossary's.

## 1. Decisions

The owner asked for the design to be decided without further questions (1 Dec 2026), so each was decided here and can be reopened. They are in the system decision log as D42 to D48.

| # | Question | Options considered | Chosen | Why |
|---|---|---|---|---|
| D42 | How a line is duplicated | A new edit kind that copies rows; "New line" fed with the old line's stops; a copy made in the browser from many edits | **A new edit kind, `duplicateLine`** | One edit, so one undo (FR-7). The engine already copies trips (`cloneTrips`), and scenario-owned lines and stop patterns already exist. "New line" would lose the real timetable. |
| D43 | How a stop pattern is deleted | A new edit kind that removes its trips; a flag on the stop pattern | **A new edit kind, `deletePattern`** | A stop pattern with no trips is already left out of every list, so removing the trips is the whole job. No stored flag, nothing new to undo. |
| D44 | Is renaming a line an edit that can be undone? (BRD Q1) | A plain change to the line's row, as renaming a scenario is; an edit, with names kept per edit in a new table | **A plain change, not an edit** | Lines are not copied per edit, so an undoable name needs a new table and every reader of a line's name changed to use it. Too much for a label. Only lines the scenario made can be renamed (FR-9), so no published data is touched. Renaming again puts it back. |
| D45 | Where the trip times choice lives (FR-17) | An option on `retime` in `packages/core`; a shift applied afterwards in the API | **An option on `retime`** | The rule is pure logic and is unit-tested there. `anchor: 'kept'` is today's behaviour and the default, so nothing else changes. |
| D46 | "Change the other direction to match" off by default (FR-18) | Change the web tool's starting state only; also change the API's default | **Web only** | The API keeps treating a missing `bothWays` as on, so closures, tests and any saved request behave as before (NFR-4). The web tool always sends the field. |
| D47 | Searching stops by name (FR-16) | A new API route with a plain name match; a search index; searching the map tiles in the browser | **A new route, plain `ilike`** | A day has about 100,000 stops; a name match with a limit of 20 is quick enough and needs no migration. The map tiles hold only what is on screen. |
| D48 | Moving and replacing stops in the list | Pure list functions in `packages/core` and native drag and drop; a drag-and-drop library | **Pure functions and native drag and drop** | No new dependency. The functions are unit-tested; the up and down buttons use the same function (FR-14). |

No migration is needed: every table and column used exists.

## 2. Design

### 2.1 Duplicate line (FR-1 to FR-8) — `duplicateLine`

Request: `{ kind: 'duplicateLine', routeId, name, offsetMins }`.

1. Checks: the line is on the scenario's day; the name, trimmed and cut to 40 characters, is not empty; `offsetMins` is a whole number from −120 to 120; the line has trips in the scenario; the earliest trip's start plus the offset is not before 0.
2. A new `routes` row owned by the scenario (`scenario_id`, `created_edit`), copying the original's agency, long name, description, route type, mode, colour, text colour and `vehicle_type_id`, with `short_name` the new name, `gtfs_id` `COPY-<scenario>-<seq>`, and `extra.copyOf` the original's id.
3. For each stop pattern of the original that has trips in the scenario: a new `patterns` row owned by the scenario on the new line, with the same direction, headsign, `stop_ids` and `shape_id`. Paths (`shapes`) are shared, not copied: a path is never changed once made.
4. Trips are copied with `cloneTrips` (`replace: false`, `keepVehicle: false`, the offset in seconds as the shift), then pointed at the new line and their new stop pattern. Their calls come across with the shift.
5. Vehicle type (FR-4): a copied trip whose original took its type from its vehicle day has that type written on the trip itself, since the copy gets a new vehicle day. A type set on the trip is copied with it; a type set on the line is copied to the new line.
6. `assignVehicles(..., 'fresh')` chains the copies onto new vehicles only, so none shares a vehicle day with the original (AC-FR-5.1). `settlePlatforms` moves copies off busy platforms.
7. The result carries `routeId` of the new line, which the web app opens (FR-8), and a summary such as "Duplicated B1 as B1C: 412 trips on 6 stop patterns, 5 min later; 14 vehicles added; 0 trips changed platform".

The ten-vehicle question (A1) comes from the engine with no new code.

### 2.2 Delete a stop pattern (FR-11) — `deletePattern`

Request: `{ kind: 'deletePattern', patternId }`. Finds the stop pattern's trips in the scenario, refuses if there are none ("No trips use that stop pattern any more"), and removes them with `removeTrips`. Summary: "Deleted the Wynyard → Mona Vale stop pattern of B1: 187 trips".

### 2.3 Rename a line (FR-9)

`PATCH /api/scenarios/:id/routes/:routeId` with `{ name }` sets `routes.short_name` where the line's `scenario_id` is that scenario; otherwise 400 "Only a line this scenario made can be renamed". `GET /api/routes/:id` gains `scenarioMade: boolean` so the panel knows whether to offer it.

### 2.4 Trip times choice (FR-17)

- `retime` (`packages/core/src/edits/reshape.ts`) gains `anchor?: 'kept' | 'start'`. With `'start'`, the first call leaves when the old first call left and times run forward from it. With `'kept'` (the default), nothing changes.
- `ReshapeBody` and `ReshapeOptions` gain `keepStart?: boolean`. The plan carries it. It has effect only when the plan's first stop is not the old first stop (`keptAt[0] !== 0`).
- The preview (`POST /api/reshape-preview`) gains `firstStop: { name: string; shiftSecs: number } | null`: null unless the first stop changed; `shiftSecs` is how much later (earlier if negative) the typical trip leaves the new first stop under `'kept'` than it left the old one. The same figure, with the sign turned, is how far later stops move under `'start'`, so one number serves both choices.
- With "Change the other direction to match" ticked, the same option is passed to the other direction's plan, where it has effect only if that direction's first stop changed too.

### 2.5 Stop search (FR-16)

`GET /api/baselines/:b/stops/search?q=&mode=&near=<lon>,<lat>&s=<scenario>` in a new file, `apps/api/src/scenarios/stop-search.ts`, registered from `scenarios/routes.ts`.

- `q` of at least two characters, matched anywhere in the name without regard to case.
- Road modes get stops (`location_type = 0`) whose `mode_ids` include the mode (this holds for stops the scenario added too: decision D50, 1 Dec, replaced "or that the scenario added"); other modes get stations (`location_type = 1`) that have a platform of the mode. A station picked for a train line is given a platform by the plan, as a clicked station is today.
- Deleted stops are left out with `stopVisible`.
- Ordered by distance from `near` when given, else by name; at most 20. Each result is the shape the map hands `pickStop` (`id`, `name`, `isStation`, `lon`, `lat`).

### 2.6 The web side

- `packages/core/src/edits/stop-list.ts` (new, with `stop-list.test.ts`): `moveItem(list, from, to)` and `replaceItem(list, at, item)`, both returning a new list and returning the same list when nothing changes.
- App store (`apps/web/src/app/store.ts`): `builder.reshape` gains `replacing: number | null` (the row being replaced) and `keepStart: boolean`. `startReshape` starts `bothWays` at false every time (D46).
- `apps/web/src/editing/builder.ts`: `pickStop` replaces the marked row when `replacing` is set, then clears the mark; `describePick` says "click to put it in place of <stop>".
- `ReshapePanel.tsx` is 317 lines today, over the limit, and this work adds to it, so it is split as part of the work:
  - `reshape/ReshapePanel.tsx`: the frame, options and buttons.
  - `reshape/use-reshape-preview.ts`: the preview request and its state.
  - `reshape/StopList.tsx`: the rows, with Remove, Replace, Move up, Move down and dragging.
  - `reshape/StopSearch.tsx`: the name box and results for a marked row.
  - `reshape/TripTimes.tsx`: the two choices of FR-17 with their figures.
- `RoutePanel.tsx` is 383 lines today. New parts go in their own files and are only mounted from it:
  - `inspector/DuplicateLineForm.tsx`: the button, the name and offset form.
  - `inspector/StopPatternList.tsx`: the Stop patterns tab's rows, which open Change route and delete (moved out of `RoutePanel.tsx`).
  - `inspector/LineName.tsx`: the rename control for a line the scenario made.
- Styles go in `apps/web/src/editing/editing.css` and the inspector's own CSS file.

```mermaid
flowchart LR
  RP[RoutePanel] --> DF[DuplicateLineForm] -->|duplicateLine| E[POST /edits]
  RP --> SP[StopPatternList] -->|deletePattern| E
  SP -->|startReshape| RS[ReshapePanel]
  RS --> SL[StopList] --> B[builder.ts pickStop]
  RS --> SS[StopSearch] -->|GET stops/search| API
  RS --> TT[TripTimes]
  RS -->|reshape, keepStart| E
```

## 3. Files to add or change

| File | Change |
|---|---|
| `packages/core/src/edits/reshape.ts`, `reshape.test.ts` | `anchor` on `retime` |
| `packages/core/src/edits/stop-list.ts`, `stop-list.test.ts` | New |
| `apps/api/src/scenarios/edits/duplicate-line.ts` | New: `editDuplicateLine`, `DuplicateLineBody` |
| `apps/api/src/scenarios/edits/delete-pattern.ts` | New: `editDeletePattern`, `DeletePatternBody` |
| `apps/api/src/scenarios/edits/registry.ts` | Two lines |
| `apps/api/src/scenarios/edits/reshape.ts`, `reshape/types.ts`, `reshape/plan.ts`, `reshape/apply.ts` | `keepStart` carried to `retime`; `typicalChange` and the first-stop figure |
| `apps/api/src/scenarios/routes.ts` | The preview's `firstStop`; the rename route; registers stop search. It is 408 lines today; the rename route goes in `stop-search.ts`'s neighbour `line-routes.ts` if adding it here would lengthen the file |
| `apps/api/src/scenarios/stop-search.ts` | New |
| `apps/api/src/network/inspector.ts` | `scenarioMade` on a line |
| `apps/web/src/…` | As in 2.6 |
| `apps/api/test/scenarios.e2e.mjs` (or a new `duplicate-line.e2e.mjs` beside it, run by the same runner), `apps/web/test/ui-smoke.mjs` | Tests of BRD section 5 |

## 4. Requirements to design

| Requirement | Where |
|---|---|
| FR-1 to FR-8 | 2.1; `DuplicateLineForm.tsx` |
| FR-9 | 2.3; `LineName.tsx` |
| FR-10, FR-11 | 2.2; `StopPatternList.tsx` |
| FR-12 | Unchanged code; existing tests |
| FR-13, FR-14 | `stop-list.ts`, `StopList.tsx` |
| FR-15 | `builder.ts`, `StopList.tsx` |
| FR-16 | 2.5; `StopSearch.tsx` |
| FR-17 | 2.4; `TripTimes.tsx` |
| FR-18 | D46; `startReshape` |
| FR-19 | Unchanged: the plan already takes any list (`keptIndexes` counts a moved stop as removed and added) |
| NFR-1 | `cloneTrips` and the row copies are single statements; measured once on a line of about 1,000 trips |
| NFR-2, NFR-3 | Labels and `aria-label`s on every new control; buttons for every drag |
| NFR-4 | D45 and D46 keep the defaults; the suites |

## 5. Issues and discrepancies

- **AI-5 (standards gap, existing).** `ReshapePanel.tsx` (317 lines), `RoutePanel.tsx` (383) and `scenarios/routes.ts` (408) are over the 300-line limit. This work splits the first, adds nothing to the second beyond mounting new parts (and moves the stop patterns list out of it), and does not lengthen the third. Bringing the last two under the limit is refactor work, not part of this ticket.

## 6. Risks and open questions

- A renamed line cannot be undone with Ctrl+Z (D44). The control says so in its tooltip.
- A duplicated rail line at offset 0 will move many trips to other platforms or leave clashes; the summary counts them.
- The fixture feed is small; NFR-1 can only be measured on the real feed, by hand.
- Dragging rows is not covered by the scripted browser test if native drag events prove hard to fake; the buttons cover the same function, and the function is unit-tested.

## 7. Change log

| Date | Change | Why |
|---|---|---|
| 1 Dec 2026 | Created, with D42 to D48 | BRD `duplicate-line` 1.0 |
