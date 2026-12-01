# BRD: Duplicate a line and edit its stop patterns

| | |
|---|---|
| Date | 1 Dec 2026 |
| Status | **Approved** |
| Version | 1.0 |
| Owner | Project owner |
| Source | The owner's request of 1 Dec 2026 ("make it easier to change and modify services") and answers the same day |

**Glossary terms used** (`docs/glossary.md`): Baseline, Call, Clash, Edit, Line, Mode, Part of the day, Platform, Run time, Scenario, Station, Stop, Stop across the road, Stop pattern, Trip, Vehicle day, Vehicle type.

**New terms** (in the glossary, marked "proposed" until built): **Duplicate line**, **Change route**. The **Stop pattern** entry gains two rules (it can be opened in Change route and deleted).

**Assumptions**

- A1. Copied trips get vehicles of their own, worked out as for any new trips. If that adds ten or more vehicles the usual "Go ahead" question is asked first.
- A2. The copy keeps the original's mode, colour, operator, paths, run times, calls and vehicle types.
- A3. When a stop other than the first changes, today's rule stands: each trip keeps its times at the first stop it still shares with the old list, and the stops after a change move.
- A4. Deleting a line's last stop pattern leaves a line with no trips, as "Delete line" does today.
- A5. A duplicate of a duplicate, of a drawn line or of a part of a line works the same way.
- A6. "Choose each time" (FR-17) means both choices are shown with their figures whenever the first stop changes, with today's rule picked to start with.
- A7. Only lines the scenario made (duplicated or drawn) can be renamed. A published line keeps its name.
- A8. The offset is a whole number of minutes from 120 earlier to 120 later.

**Open questions**

- Q1. (For the architect.) Should renaming a line be an edit that can be undone? **Answered 1 Dec 2026 (decision D44): no.** It is a plain change to a line the scenario made, as renaming a scenario is; renaming again puts it back.

**Issues and discrepancies**

None found. The code, the glossary and `PLAN.md` agree on what "Change route" and "Duplicate" do today.

**Change log**

| Version | Date | What changed | Why | IDs | Approved by |
|---|---|---|---|---|---|
| 0.1 | 1 Dec 2026 | Created | The owner wants to make a variant of a line (a B1 that starts at Central rather than Wynyard) without changing the real line or drawing a new one stop by stop | Added FR-1 to FR-19, NFR-1 to NFR-4 | — |
| 1.0 | 1 Dec 2026 | Approved as written after the architect's pass (`docs/architecture/duplicate-line.md`, D42 to D48). Q1 answered by D44 | The owner asked on 1 Dec 2026 for it to be approved without a further review, once the architect had looked at it | None changed | Owner (standing instruction, 1 Dec 2026) |

---

## 1. Requirement of the feature

### What is being built

1. **Duplicate line**: a button on the line panel that copies a whole line, with every stop pattern and trip, as a separate new line in the scenario (part A).
2. **Stop patterns you can open and delete** from the line panel's "Stop patterns" tab (part B).
3. **A fuller Change route tool**: stops can be re-arranged and replaced as well as added and removed, on any line (part C).

### Users

The project owner, editing scenarios. There are no logins and no other roles.

### In scope

Everything in parts A to C, for every mode and for published, drawn, duplicated and split lines alike.

### Out of scope

- Choosing which stop patterns to copy when duplicating (delete the unwanted ones afterwards).
- A separate offset for each direction.
- Adding a brand-new stop pattern to a line from scratch.
- Renaming or recolouring a published line.
- Any change to the frequency editor.

### Functional requirements

**Part A: Duplicate line**

- **FR-1.** With a scenario open, the line panel of any line that has trips shows a "Duplicate line" button. It makes a new line in the scenario holding a copy of every stop pattern that has trips, in both directions, and a copy of every trip.
- **FR-2.** Before copying, it asks for the new line's name, filled in with the original's name followed by " copy" (B1 gives "B1 copy"). The name is needed and is at most 40 characters.
- **FR-3.** It also asks for an offset in whole minutes, 0 to start with, from 120 earlier to 120 later (A8). Every copied trip, in both directions, runs that much earlier or later than its original. An offset that would start a trip before the start of the service day is refused with the reason.
- **FR-4.** Each copied trip keeps its original's stop pattern, path, calls (stops, platforms, times plus the offset, pick-up and set-down rules) and vehicle type. The new line keeps the original's mode, colour and operator (A2).
- **FR-5.** Copied trips get vehicles of their own and are moved off a platform that is busy, by the rules that apply to any new trip (A1). The edit's summary says how many vehicles were added and how many trips changed platform.
- **FR-6.** The original line and its trips are not changed in any way.
- **FR-7.** Duplicating is one edit: one undo removes the new line and everything in it, and redo brings it back.
- **FR-8.** When the copy is made, the line panel shows the new line.
- **FR-9.** A line the scenario made (duplicated or drawn) can be renamed from its line panel. A published line cannot (A7).

**Part B: Stop patterns tab**

- **FR-10.** With a scenario open, each row of the "Stop patterns" tab opens that stop pattern in Change route.
- **FR-11.** Each row has a "Delete" button. After a confirmation that names the number of trips, it takes every trip of that stop pattern out of the scenario as one edit that can be undone. The stop pattern then leaves the list, as any stop pattern with no trips does.

**Part C: Change route**

- **FR-12.** Adding a stop (by clicking it on the map: where it fits, at the start or at the end) and removing one work as they do today.
- **FR-13.** A stop can be moved to another place in the list by dragging its row.
- **FR-14.** A stop can be moved one place up or down with buttons on its row, which work from the keyboard.
- **FR-15.** A stop can be replaced: "Replace" on its row marks it, and the next stop clicked on the map takes its place at the same position. Until then the row shows that it is being replaced, and the replacement can be called off.
- **FR-16.** A marked stop can also be replaced by searching for a stop by name and picking one from the results. The results are stops of the scenario's day that suit the line's mode, leave out deleted stops, include stops the scenario added, and list the nearest to the marked stop first.
- **FR-17.** When the first stop of the list is no longer the stop pattern's first stop, the tool shows two choices with what each does to a typical trip, and applies the one picked (A6):
  - *Keep the times at the stops that have not changed*: trips leave the new first stop earlier or later (today's rule).
  - *Keep the time trips leave the first stop*: trips leave the new first stop when they left the old one, and every later stop is earlier or later.
- **FR-18.** "Change the other direction to match" stays, and is off to start with each time the tool is opened.
- **FR-19.** After every change to the list (add, remove, move, replace) the preview shows the new path on the map and says what the change does, as it does today. A stop that moved counts as one removed and one added.

### Non-functional requirements

- **NFR-1.** Duplicating a line of 1,000 trips takes no more than 10 seconds on the development machine.
- **NFR-2.** UI text is plain English with British spelling, and uses the glossary's words.
- **NFR-3.** Every new control can be reached and used from the keyboard and has a name a screen reader can read. Dragging always has a keyboard alternative (FR-14).
- **NFR-4.** Nothing that works today is lost: the existing suites pass, and a Change route edit sent without the new options behaves as before except for FR-18's starting state in the tool.

## 2. Why we are writing the feature

The owner wants to try variants of a line: a B1 that starts at Central rather than Wynyard, run beside the real B1. Today there are two ways and both are poor. Change route changes the real line, for every trip of the stop pattern. "New line" starts from nothing: every stop clicked one by one, and a flat frequency in place of the real timetable. Neither gives "the same service, with these stops different".

Change route also cannot swap one stop for another or change the order of stops, so a change of terminus is a remove, an add and a hope that "where it fits" puts the stop at the right end.

**Who benefits:** the owner, building scenarios for the simulator and the access analysis.

**Success:** the Central B1 can be made from the real B1 in under two minutes, with no stop clicked that the two lines share, and the real B1 is unchanged.

## 3. How the feature should work

### Main flow: a B1 that starts at Central

1. The owner opens a scenario and the B1 line panel, and clicks **Duplicate line**.
2. A small form asks for the name ("B1 copy") and the offset (0 minutes). The owner types "B1C" and 5, and clicks **Duplicate**.
3. If the copy needs ten or more vehicles, the usual question is shown; the owner clicks **Go ahead**.
4. The panel now shows B1C: the same stop patterns and trip count as B1, every trip 5 minutes later. B1 is as it was.
5. On the **Stop patterns** tab the owner clicks the Wynyard → Mona Vale row. Change route opens with that pattern's stops.
6. On the Wynyard row the owner clicks **Replace**, then clicks Central on the map (or types "Central" and picks it). Central takes Wynyard's place at the top of the list.
7. The preview draws the new path and shows the two choices for trip times, each with its figure (for example "trips leave Central about 6 min earlier" and "later stops about 6 min later"). The owner picks one.
8. The owner clicks **Change 187 trips**. The line panel shows B1C again.
9. The owner opens the Mona Vale → Wynyard pattern and replaces its last stop the same way. (Or ticks "Change the other direction to match" in step 7.)
10. A short working that is not wanted is removed with **Delete** on its row.

### Other flows

- **Re-arrange.** Dragging a row, or its up and down buttons, moves the stop. The preview follows.
- **Calling off a replacement.** "Cancel" on the marked row, or Escape, unmarks it. Clicking "Replace" on another row moves the mark.
- **Rename.** On a line the scenario made, the name on the line panel can be changed.

### Edge cases and errors

- The same stop twice in a row (after a move or a replacement) is refused by the preview with the reason, as today, and the button to apply is off.
- A list of fewer than two stops cannot be made: "Remove" is off at two stops, as today.
- Replacing a stop with the stop already there changes nothing.
- A station clicked for a train line is given a platform, as when adding today.
- A stop pattern whose trips have all gone since the panel was drawn: Delete and Change route say so and do nothing.
- Duplicating a line with no trips is not offered.
- An offset that takes a trip before the start of the service day is refused: "The earliest trip would start before the day does."
- A copied train or ferry trip with offset 0 wants the platform its original has; it is moved to a free one where there is one, and otherwise the clash is listed as for any edit. Clashes never block the edit.

### Data

- In: the line, the name, the offset; for Change route, the stop pattern, the new stop list, the trip times choice and the options that exist today.
- Out: a new line with its stop patterns and trips; or changed trips on one stop pattern; an entry in the scenario's list of edits with a summary in plain English.

## 4. Definition of done

**Part A**

- **AC-FR-1.1** Given a scenario and a line with trips in two directions and more than one stop pattern, when it is duplicated, then a new line exists with the same number of stop patterns that have trips, the same stop lists, and the same number of trips in each direction.
- **AC-FR-1.2** Given the published timetable with no scenario open, then "Duplicate line" is not shown; given a line with no trips, it is not shown.
- **AC-FR-2.1** Given the form, then the name box holds "<name> copy"; an empty name is refused; a name over 40 characters is cut to 40.
- **AC-FR-3.1** Given an offset of 5, then every copied trip's times at every call are 300 seconds after its original's. Given −5, 300 seconds before.
- **AC-FR-3.2** Given an offset that puts a trip before 00:00 of the service day, or outside −120 to 120, then nothing is changed and the reason is returned.
- **AC-FR-4.1** Given a copy, then each trip's calls match its original's in stop, platform, pick-up and set-down rules, and its vehicle type resolves to the same one.
- **AC-FR-4.2** Given a copy, then the new line's mode, colour and operator are the original's.
- **AC-FR-5.1** Given a copy, then every copied trip has a vehicle, none shares a vehicle day with a trip of the original, and the summary states the vehicles added.
- **AC-FR-5.2** Given a copy that would add ten or more vehicles sent without confirmation, then nothing is changed and the question is returned; sent again confirmed, it is applied.
- **AC-FR-6.1** Given a copy, then the original line's trips, times and vehicle days are identical to before.
- **AC-FR-7.1** Given a copy, when undone, then the new line is not listed and the scenario's trip count is as before; when redone, it is back.
- **AC-FR-8.1** Given the UI, when the copy is made, then the line panel shows the new line's name.
- **AC-FR-9.1** Given a line the scenario made, when renamed, then the line panel, the line list and the map show the new name. Given a published line, then no rename is offered and the API refuses one.

**Part B**

- **AC-FR-10.1** Given the Stop patterns tab in a scenario, when a row is clicked, then Change route opens with that pattern's stops in order.
- **AC-FR-11.1** Given a stop pattern with trips, when deleted and confirmed, then none of its trips is in the scenario, other stop patterns of the line keep theirs, and the row is gone.
- **AC-FR-11.2** Given that edit, when undone, then the trips and the row are back.

**Part C**

- **AC-FR-12.1** The existing checks of adding and removing a stop in Change route pass unchanged.
- **AC-FR-13.1** Given Change route, when a row is dragged to another place, then the list shows the new order and the preview is worked out for it.
- **AC-FR-14.1** Given a row, when "Move up" or "Move down" is pressed (by mouse or keyboard), then the stop moves one place; the first row has no way up and the last no way down.
- **AC-FR-15.1** Given a row marked with "Replace", when a stop is clicked on the map, then that stop is at the row's position, the old stop is not in the list, and the list is the same length.
- **AC-FR-15.2** Given a marked row, when the replacement is called off, then a map click adds a stop as usual.
- **AC-FR-16.1** Given a marked row and a name typed, then the results are stops whose names match, none of them deleted in the scenario, nearest to the marked stop first; picking one replaces the stop.
- **AC-FR-17.1** Given a list whose first stop changed, then the preview carries both choices with a figure each. Given a list whose first stop did not change, then no choice is shown.
- **AC-FR-17.2** Given "keep the times at the stops that have not changed", then each trip's times at the first unchanged stop are as before. Given "keep the time trips leave the first stop", then each trip's first departure is as before.
- **AC-FR-18.1** Given Change route just opened, then "Change the other direction to match" is not ticked, and applying changes only the opened stop pattern.
- **AC-FR-19.1** Given a move or a replacement, then the preview's path passes the stops in the new order and its wording counts the stops added and removed.

**Non-functional**

- **AC-NFR-1.1** Duplicating a line of about 1,000 trips on the real feed completes in 10 seconds or less (measured once by hand and recorded in the pull request).
- **AC-NFR-2.1** New UI text has been read against the glossary and `CLAUDE.md`'s writing style.
- **AC-NFR-3.1** Every new button has a text label or an `aria-label`, and re-arranging and replacing can be done with the keyboard alone.
- **AC-NFR-4.1** `npm test`, `npm run typecheck`, `npm run lint` and `npm run test:e2e:fixture` pass.

**Also done when:** the glossary entries are no longer marked "proposed"; `PLAN.md` "Where we are" and `docs/codebase-map.md` mention the new edit kinds and files.

## 5. Standards and tests the feature must pass

**Standards** (from `CLAUDE.md` and `docs/codebase-map.md`)

- Logic that needs no database goes in `packages/core` with unit tests beside it.
- Each edit kind is one file in `apps/api/src/scenarios/edits/` and one line in the registry.
- No TS build step: explicit `.ts` imports, erasable syntax only.
- File names, folders and import rules as in "Where code goes".
- Any schema change is a new numbered migration.

**Tests expected**

- *Unit* (`packages/core`): trip times with each choice of FR-17 (first stop replaced, a stop added before the first, first stop unchanged); moving a stop in a list; replacing a stop in a list.
- *End to end on the fixture* (`npm run test:e2e:fixture`, `apps/api/test/scenarios.e2e.mjs`): duplicate a line (AC-FR-1.1, 3.1, 3.2, 4.1, 4.2, 5.1, 6.1, 7.1); rename (AC-FR-9.1); delete a stop pattern (AC-FR-11.1, 11.2); a Change route edit with a stop replaced and one moved, with each trip times choice (AC-FR-17.2); stop search (AC-FR-16.1).
- *UI* (`npm run test:ui`, needs the dev servers): the main flow of section 3, at least steps 1 to 8.
- *Regression*: every existing suite named in AC-NFR-4.1.

## 6. Strategic fit, required changes and future-proofing

**Where it fits**

- Duplicate line and deleting a stop pattern are new edit kinds beside `deleteLine` and `createLine`. The engine already copies trips into scenario-owned rows (`cloneTrips`), gives new trips vehicles (`assignVehicles`) and platforms (`settlePlatforms`), and already holds scenario-owned lines and stop patterns (`routes.scenario_id`, `patterns.scenario_id`).
- Change route is the `reshape` edit kind. Its server side already takes any new stop list: a moved or replaced stop is a removal and an addition to it. The trip times choice is the one new rule, and belongs with `retime` in `packages/core/src/edits/reshape.ts`.
- The web side is `apps/web/src/editing/reshape/ReshapePanel.tsx`, `apps/web/src/editing/builder.ts` and `apps/web/src/inspector/RoutePanel.tsx`.

**Other changes needed**

- A way to search stops by name (there is none today; the search box at the top finds lines only).
- The line panel needs to know whether a line was made by the scenario (for rename).
- `docs/glossary.md`, `PLAN.md`, `docs/codebase-map.md`.

**Risks**

- A duplicated train line at offset 0 doubles every platform's use; many trips will change platform or clash. The summary must say so plainly.
- Duplicating a big line adds many vehicles. The "Go ahead" question covers it.
- Turning "Change the other direction to match" off by default changes a habit: an owner who forgets to tick it changes one direction only. The preview already says which direction changes.
- A renamed line, if renaming cannot be undone, would be the first change to a scenario outside the list of edits (Q1).

**Future needs heard, not built**

- Choosing stop patterns at duplicate time; an offset for each direction; a new stop pattern from scratch. None needs anything built now, beyond keeping the duplicate edit's request open to more fields.

**Phasing**

One piece of work. If it must be split: part C first (useful on its own), then A, then B.
