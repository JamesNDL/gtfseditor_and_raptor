# Peer review: the code merged on 1 Dec 2026 (pull requests 16, 17 and 18)

| | |
|---|---|
| **Work reviewed** | DL-1 Duplicate a line and the fuller Change route (pull request 16); MJ-1 Rename and delete sets of journeys (17); Recolour a line the scenario made (18) |
| **Review tier** | All three were Light (the owner's own check). Reviewed because the owner asked. Pull request 17 puts a permanent delete on screen, so it was read as closely as a Full ticket. |
| **Date** | 1 Dec 2026 |
| **BRD** | `docs/brd/duplicate-line.md` 1.0 (DL-1). 17 and 18 have no BRD; they were checked against `docs/project/manage-journey-sets-plan.md` and the note at the end of `docs/project/duplicate-line-plan.md`. |
| **Code** | `792964b..1f5ac03` on `master` |
| **Where it was run** | This machine only (Windows 11, Node 26.13): the dev API on port 3001 against the local database, in throwaway scenarios that were deleted afterwards. Nothing was sent anywhere else. |
| **Verdict** | **Changes requested** |

**A caution about independence.** The same assistant wrote this code earlier in the day and ran this review. To get a read that was not coloured by that, the code was read in full by a separate reviewer that was given the diff and the requirements but not the author's reasoning. Its findings were then checked against the files (`evidence/spot-checks.txt`). The owner should still weigh the verdict knowing this.

## Summary

Nothing found loses data, lets one scenario change another's, or breaks a main flow. The verdict is "Changes requested" for three reasons:

1. **Replacing a stop has no automated test** (F1, Major). It is the heart of the owner's request ("start from Central rather than Wynyard"), and the tests would stay green if it replaced the wrong row.
2. **Coding standards** (F2 to F4, Major by the review rules): four source files that were already over 300 lines were made longer, one new test file is 381 lines, and two new files carry a double cast that is not needed.
3. **A handful of small faults** (F5 to F13, Minor), the most worth fixing being that "Delete" in the Manage list always overrides the server's own check.

Tests run: 68 bad-input checks (60 behaved as they should; 8 showed small faults, five under F9 and three under N1), four further checks (a copy outside its scenario and what is left when a scenario is deleted; the suites), three break-the-code checks (all caught by the tests), and the unit, typecheck, lint and format suites (all pass). Not run: `npm run test:ui`, `npm run test:sim`, and the speed target NFR-1.

## Charter and coverage

| Tried | Why |
|---|---|
| Bad and odd input to every new or changed route | New routes take names, numbers, colours and ids from the browser |
| One scenario reaching into another's lines and stop patterns | Rename, recolour and delete-pattern act on rows a scenario owns |
| Deleting: a stop pattern, then undo; what is left when a scenario is deleted | The change adds two ways to delete |
| Break the code and see if a test fails | To see whether the new tests protect anything |
| Full read of the code for faults, readability, standards and unused code | Every review |

Left out, with the reason: the browser suite (15 minutes and the machine had about 1 GB free; it passed twice earlier today before the last two pull requests, and the new steps added since have never run); the simulator suite (needs a loaded journey router); accessibility beyond labels; NFR-1 timing.

## Test log

The full output, one line per test, is in `evidence/attack-output.txt`; the script is `evidence/attack.mjs` (run it with the dev API up). Grouped here:

| Ref | What | Result |
|---|---|---|
| PR-T-001 to 003, 005 to 008, 012, 014 | Duplicate line: empty or missing name, offsets 1.5, 121, -121 and "abc", unknown line | **Pass**: refused with a plain message |
| PR-T-004, 009 to 011 | Duplicate line: name sent as a number; offset null, missing, or the text "5" | **Fail (Minor, F9)**: all accepted |
| PR-T-013 | Duplicate line: line id "abc" | **Fail (Note, N1)**: 500 with the database's own words. Older edit kinds do the same (`evidence/extra-checks.txt`). |
| PR-T-015 to 020 | Names with HTML, 200 letters, unicode; the same copy twice; a copy of a copy | **Pass**: HTML is stored as text and nothing on the page shows names unescaped; long name cut to 40; each copy is its own line |
| PR-T-021 to 026, 037 | Another scenario copying, renaming or recolouring this scenario's line; a published line renamed | **Pass**: refused |
| PR-T-027, 029 to 036, 038 | Rename and recolour: null name, colours "red", `#fff`, SQL text, a number, null, no body, id "abc" | **Pass** |
| PR-T-028 | Rename with the name sent as an object | **Fail (Minor, F9)**: stored as "[object Object]" |
| after 038 | Undo then redo of the last edit after a rename and recolour | **Pass**: name and colour stay, as decision D44 says |
| PR-T-039, 042 to 045 | Delete a stop pattern: unknown; another scenario's; the copy's (15 trips to 14, undo back to 15); again; a published line's (10 trips in the scenario, still 15 with no scenario and in the other scenario) | **Pass** |
| PR-T-040, 041 | Delete a stop pattern: id "abc" or missing | **Fail (Note, N1)**: 500, as above |
| PR-T-046 to 051 | Stop search: one letter, nothing, `%%`, `__`, SQL text, 5,000 letters | **Pass**: no stops, no error |
| PR-T-052 to 054 | Stop search with no place, a place of "abc", a place off the map | **Pass (Note, N2)**: answers, but in no useful order |
| PR-T-055 to 059 | Stop search: unknown mode, no mode, bus, train, unknown scenario | **Pass** |
| PR-T-060 | Stop search on a day that does not exist | **Pass (Note, N2)**: empty list rather than "not found" |
| PR-T-061 to 068 | Sets of journeys: rename and delete with ids "abc", -1, 1.5, unknown; no body; a body that is not JSON | **Pass** |
| PR-T-069 | A line one scenario made, in the published list and after its scenario is deleted | **Pass**: not in the published list; no rows left behind (`evidence/extra-checks.txt`) |
| PR-T-070 to 072 | Break the code: the first-stop choice ignored; text colour always white; a stop moved one place too far | **Pass**: 2, 1 and 3 tests failed (`evidence/mutations.txt`) |
| PR-T-073 | `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` from a clean tree | **Pass**: 547 tests; no type errors; no lint warning in a new file (`evidence/suites.txt`) |

Tests first: for each pull request the failing tests were committed before the code (`evidence/commits.txt`), and no test was weakened afterwards.

## Findings

### Major

**F1. Replacing a stop is not tested** (developer). `apps/web/src/editing/builder.ts:76-88`, the new branch in `pickStop`, decides which row is replaced and with what. `replaceItem` has unit tests, but the browser test only presses "Replace" and then "Cancel" (`apps/web/test/ui-smoke.mjs`, step 11b2). It never picks a stop on the map or from the search, never types in `StopSearch`, and never shows `TripTimes`. Covers FR-15, FR-16, FR-17. Wanted: a browser step that replaces the first stop by name and checks the row, the preview ("1 stop added, 1 removed") and the trip-times choice; or move the choice into a pure function with unit tests.

**F2. Files already too long were made longer** (developer; refactors to the project manager). The limit is 300 lines (`evidence/over-300.txt`):

| File | Before | Now |
|---|---|---|
| `apps/api/src/sim/sim.ts` | 1441 | 1444 |
| `apps/web/src/sim/wizard/SimWizard.tsx` | 830 | 837 |
| `apps/web/src/app/store.ts` | 335 | 339 |
| `packages/core/src/edits/reshape.ts` | 354 | 357 |
| `apps/web/test/ui-smoke.mjs` | 1566 | 1678 |
| `apps/api/test/sim.e2e.mjs` | 732 | 751 |

The growth is a few lines each, and two files went the right way (`apps/api/src/scenarios/routes.ts` 408 to 346, `RoutePanel.tsx` 383 to 382, both still over). All six were over before today, so the real fix is a refactor ticket for each, not a change to this work.

**F3. A new test file is over the limit** (developer). `apps/api/test/duplicate-line.e2e.mjs` is 381 lines. Split it by behaviour (duplicate; rename and recolour; delete a stop pattern; change route).

**F4. A double cast that is not needed** (developer). `apps/api/src/scenarios/edits/delete-pattern.ts:31` and `duplicate-line.ts:46`: `visible(tx as unknown as Sql, 't', sc)`. `engine.ts:45` says `export type Tx = Sql`, and every other edit calls `visible(tx, 't', sc)`. Copied from `delete-line.ts:17`, which was there before. Remove the cast and the import that exists only for it.

### Minor

**F5. "Delete" in the Manage list always overrides the server's check** (developer). `apps/web/src/sim/wizard/JourneySets.tsx:136` always sends `force=true`. The question shown comes from the run count as last loaded. If a run has been made from the set since (another tab), the owner is asked "Delete these journeys for good?" with no word of the run, and the server's refusal never fires. Send `force=true` only when the list has already said there are runs.

**F6. Deleting the chosen set leaves the wizard pointing at it** (developer). After a delete only the list is reloaded; the remembered choice in `SimWizard.tsx` keeps the old id (also in the browser's storage). Nothing breaks, as the choice falls back to none, but the drop-down has no matching line.

**F7. "Rename" and "Colour" are offered on another scenario's line** (developer). `apps/api/src/network/inspector.ts:20`: `(r.scenario_id is not null) as "scenarioMade"` is true for a line any scenario made. With such a line open under a different scenario the buttons show and the save is refused. No data is touched. Compare with the scenario in hand instead.

**F8. A lost connection is not handled when renaming or recolouring** (developer). `LineColour.tsx` and `LineName.tsx` call `fetch` with no catch: no message is shown and the colour box stays on the unsaved colour. The colour box also shows the old colour for a moment after a save, until the line is read again.

**F9. Names and offsets are not checked for type** (developer). `duplicate-line.ts:30` and `line-routes.ts:20` use `String(body.name ?? '')`, so an object becomes a line called "[object Object]" (PR-T-028) and a number is accepted (PR-T-004). An offset of null, nothing or the text "5" is accepted (PR-T-009 to 011). `demand-rename.ts` does it properly with `typeof`. The browser never sends these; this is about the API being strict.

**F10. Stop search offers stops of the wrong kind** (architect, then developer). `apps/api/src/scenarios/stop-search.ts:47`: for a road line, any stop the scenario added is offered, whatever its mode (`or … scenario_id is not null`). Added stops already carry their mode, so the extra clause only widens the match. It follows the design as written, so the architect should say which is meant.

**F11. Two tests check less than they seem to** (developer). `duplicate-line.e2e.mjs:319` checks only that `firstStop.shiftSecs` is a number; its sign decides whether the screen says "later" or "earlier". And `assert.equal(copy.color, line.color)` compares two values that both fall back to the mode's colour, so it may pass even if the colour were not copied.

**F12. Unused code brought in by this work** (developer; must be removed before approval):
- Exports nothing else uses: `FoundStop` (`stop-search.ts`), `PreviewSide` and `ReshapePreview` (`use-reshape-preview.ts`).
- `apps/api/src/scenarios/edits/reshape.ts:19-24` still re-exports `typicalChange`, `describeNewStretches`, `describeStops` and `planOtherWay`, which nothing imports through it since the preview routes moved; its comment still names "the preview routes".
- The class `stop-patterns` (`StopPatternList.tsx:23`) has no style rule.

**F13. Small readability points** (developer):
- A `div` inside a `button` (`StopPatternList.tsx:47` with `:28`): not allowed markup.
- The limits 40, 120 minutes and 120 letters are written out in two to four files each; `packages/core/src/limits.ts` is the place for them.
- `inspector.css`: `.inspector .actions { flex-wrap: wrap }` changes every button row in the panel but sits under the comment for the Duplicate line form.
- `StopList.tsx` takes its changes as props but also calls `pickStop` from the store directly.
- A fourth copy of the "tidy a stop's name" pattern (`delete-pattern.ts:11`).

### Notes

- **N1.** An id that is not a number gives a 500 with the database's own message, for the two new edit kinds and for the older ones alike (`evidence/extra-checks.txt`). Worth one fix for all edit kinds (architect).
- **N2.** Stop search takes a missing or nonsense place without complaint, and an unknown day gives an empty list.
- **N3.** `extra.copyOf` is written on a copied line and read by nothing. The design asked for it.
- **N4.** `use-reshape-preview.ts:73`: if the preview request fails outright, "Working it out ..." stays up. This was there before and was carried into the new file.
- **N5.** Recolouring has no decision number of its own; the code cites D44, which is about names.
- **N6.** The lint warnings in `SimWizard.tsx` and `api-client.ts` were there before today.

## Code readability

Read in full: every source file added or changed in the range (`evidence/changed-files.txt`). In short:

- **Readable?** Yes. Names use the glossary's words (stop pattern, Change route, set of journeys), messages are plain English, and the new files are short with one job each. `ReshapePanel.tsx` was split into four parts and is easier to follow than before.
- **One purpose per function?** Mostly. `editDuplicateLine` does five steps in 100 lines but reads top to bottom with a comment on each. The `pickStop` branch (F1) is the one piece that deserves to be its own function.
- **Well commented?** Yes: each new file has a header saying what it is for, and the comments say why (for example why a colour is saved on the browser's "change" and not on every "input"). One comment is out of date (F12).

## Coding standards

- **Folders:** every new file is where `CLAUDE.md` and the codebase map say it should be; no catch-all folders. Pass.
- **File length:** F2 and F3. All new source files are 150 lines or fewer (`evidence/line-counts.txt`).
- **Typing:** `npm run typecheck` passes for all four workspaces. No new `any`, `as never`, `@ts-ignore` or `!` (`evidence/type-escapes.txt`; lines 1126 and 563 there are an English "any" and SQL's `any()`; the `request!` was there before). Two new double casts: F4.
- **Migrations:** no schema change in the range; none needed. Pass.

## Not run

- `npm run test:ui`: the steps added in pull requests 17 and 18 (rename a set from "Manage"; recolour the copy) have never run. Run it with the dev servers and the journey router up.
- `npm run test:sim`: its new step (rename a set through the API) has never run. Needs the journey router with a timetable loaded.
- NFR-1: duplicating a line of about 1,000 trips within 10 seconds was not timed.
- Deleting a set of journeys that runs were made from, through the screen.

## Issues routed

Nothing has been raised in a tracker yet, and nothing was changed in the code: that waits for the owner's say. Proposed owners: developer for F1, F3 to F9, F11 to F13; architect for F10, N1 and N5; project manager for refactor tickets on the six long files in F2.

## Left on this machine

Two throwaway scenarios per run were made and deleted. Three core files were changed for the break-the-code checks and put back (`git status` shows none changed). The six sets of journeys are untouched.

## After the fixes (1 Dec 2026, branch `fix/review-1-dec`)

Written by the same assistant that made the fixes, so this is a record of what was done and run, not a second independent review.

| Finding | What was done |
|---|---|
| F1 | `replaceStop` in `packages/core/src/edits/stop-list.ts` now decides which row a picked stop replaces; seven unit tests; a browser step replaces the first stop by name and checks the row, the preview and the trip-times choice. |
| F2 | **Not done.** The six long files are as long as they were on `master`; none grew in this branch. Each needs a refactor ticket. |
| F3 | The end-to-end file is three suites (177, 117 and 205 lines) with a shared client (82). |
| F4 | Both casts removed. |
| F5, F6 | "Delete" sends `force=true` only when the list has said there are runs, and reads the list again after a refusal; a deleted set is not shown as chosen. |
| F7 | `scenarioMade` is true only for the open scenario's lines; checked end to end. |
| F8 | One helper sends a new name or colour and reports a lost connection; the colour box keeps the picked colour until the line is read again. |
| F9 | Names must be text and offsets whole numbers; a missing offset means none. Checked end to end. |
| F10 | Stop search matches added stops by mode (decision D50); checked end to end with an added bus stop, an added station and a deleted stop. |
| F11 | The preview's first-stop shift is checked against the way the trip then moves; a line's own colour is checked on a copy of a copy. |
| F12, F13 | Unused exports and re-exports removed; the class with no rule removed; spans inside the button; limits in `packages/core/src/limits.ts`; the comment moved. Not done: `StopList` still calls `pickStop` itself, and the stop-name tidying is still in four places. |
| N4 | A preview that cannot be reached now says so. |
| N1, N2, N3, N5 | N5 recorded as decision D49. The others are as they were. |

Run after the fixes: `npm test` (561 pass), `npm run typecheck`, `npm run lint` (no warning in a changed file that was not there before), `npm run format:check`, `npm run test:e2e:fixture` (all five suites pass) and `npm run test:ui`. The browser test was run twice: the first run passed the simulator steps (with the journey router up) and failed at the new replace step because the test picked the station of the stop already in the row, which rightly changes nothing; the test was corrected and the second run, without the simulator steps, passed in full.

Still not run: `npm run test:sim`, the NFR-1 timing, and deleting a set that has runs through the screen.
