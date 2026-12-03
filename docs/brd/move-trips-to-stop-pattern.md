# BRD: Move trips to another stop pattern

| | |
|---|---|
| Date | 4 Dec 2026 |
| Status | **Approved** |
| Version | 1.0 |
| Owner | Project owner |
| Source | The owner's request of 4 Dec 2026 ("an easier way to change a trip's stop pattern") and answers the same day |

**Glossary terms used** (`docs/glossary.md`): Call, Change route, Clash, Dwell, Edit, Line, Run time, Scenario, Stop, Stop pattern, Trip, Vehicle day.

**New terms** (added to the glossary on 4 Dec 2026):

- **Move trips** (to a stop pattern): to have one or more trips run another stop pattern their line already runs, in the same direction.
- **Picked trips**: the trips chosen on the trip diagram at one time, by Ctrl+click or by dragging a box.
- **Trip diagram**: the timeline that draws each trip of a line as a sloping line of time against stops. The interface already calls it this; the code calls it the stringline. The glossary has no entry for it.

**Assumptions**

- A1. Only stop patterns of the same line and the same direction are offered. To give a trip stops that no stop pattern runs, Change route is still the tool; this feature links to it and does not replace it.
- A2. A stop pattern is offered only if it has at least one trip in the scenario (the glossary's rule: one with no trips is not listed) and shares at least one stop with the trip's own.
- A3. Trips can be moved together only when they are of one line and one direction. They may run different stop patterns now.
- A4. A move is one edit, however many trips it holds: one undo takes it all back, the return trips included.
- A5. Moved trips keep their vehicles. Nothing is re-planned unless the owner ticks the box Change route already has for working the line's vehicles out again (D52).
- A6. The first change in a day with no scenario open starts one, as other trip edits do.
- A7. "The trip the same vehicle runs next" means what it means in Change route for some trips (D56): the next trip of the same vehicle day. It is moved to the stop pattern of its own direction that mirrors the chosen one, when the line has one; when it has none, the summary says so and that trip is left as it is.

**Open questions**

- Q1. **Answered 4 Dec 2026 (decision D59): they did not, so the move times each trip from a donor itself.** (For the architect.) FR-9 asks that the stretches a trip did not run before take their times from the new stop pattern's own trips. Change route today estimates new stretches, and it is not checked here whether trips that join an existing stop pattern (D56) already borrow that pattern's times. The architect should say what is there and what must change.
- Q2. **Answered 4 Dec 2026 (D59): a new edit kind, `moveTrips`, that writes trips with Change route's writer.** (For the architect.) Whether "moving" is a new edit kind or the existing `reshape` edit sent with trip ids and the other pattern's stops. The owner sees no difference; undo and the list of changes should read "Moved 3 trips to Central → Hornsby" either way.
- Q3. (For the owner, can wait.) Should the picked trips on the trip diagram later be usable for other things (move in time, delete, change vehicle type)? This BRD keeps them to moving stop pattern only; see "Out of scope".

**Issues and discrepancies**

- I1 (resolved 4 Dec 2026: the entry was added). The glossary had no entry for the trip diagram, though the interface and `PLAN.md` use the name and the code says "stringline". Proposed as a new entry above.
- None found between the code, the glossary and `PLAN.md` on what a stop pattern is or what Change route does.

**Change log**

| Version | Date | What changed | Why | IDs | Approved by |
|---|---|---|---|---|---|
| 0.1 | 4 Dec 2026 | Created | Moving one trip to another stop pattern takes about seven steps today, starts from the wrong place (the stop pattern, not the trip) and means finding the trip by its times in a long list | Added FR-1 to FR-18, NFR-1 to NFR-4 | — |
| 1.0 | 4 Dec 2026 | Approved as written; Q1 and Q2 answered by D59; the glossary terms added; "As built" added at the end | The owner read the draft's summary and said "go for it" | None changed | Owner, 4 Dec 2026 |

---

## 1. Requirement of the feature

### What is being built

A short way to move one or several trips to another stop pattern their line already runs, from three places:

1. **The trip panel** (part A): a "Stop pattern" row under "Edit this trip".
2. **The trip diagram** (part B): pick several trips, then choose a stop pattern for them.
3. **The line panel's "Stop patterns" tab** (part C): "Move trips here" on each stop pattern.

All three end in the same summary and the same edit (part D).

### Users

The project owner, editing scenarios. There are no logins and no other roles.

### In scope

Parts A to D, for every mode, and for published, drawn, duplicated and split lines alike.

### Out of scope

- Giving trips a list of stops no stop pattern runs. That stays in Change route; this feature offers a link to it (FR-3).
- Moving a trip to another line, or to a stop pattern of the other direction.
- Using the picked trips for anything else (moving in time, deleting, vehicle types). See Q3.
- Picking several trips on the platform chart or the vehicle chart.
- A stop pattern with no trips yet.
- Any change to how Change route itself works, beyond what Q1 turns up.

### Functional requirements

**Part A: from the trip panel**

- **FR-1.** With a day open, "Edit this trip" on the trip panel has a "Stop pattern" row. It names the stop pattern the trip runs (first stop → last stop, number of stops) and holds a list of the line's other stop patterns of the same direction (A1, A2), each shown the same way with its number of trips.
- **FR-2.** When the line has no other stop pattern to offer, the row says so in plain words and has no list.
- **FR-3.** The row has a link, "None of these: change the stops", that opens Change route on the trip's stop pattern with this trip alone ticked under "Which trips change".
- **FR-4.** Choosing a stop pattern from the list opens the summary of part D for that one trip. Nothing changes until "Apply".

**Part B: from the trip diagram**

- **FR-5.** On the trip diagram, Ctrl+click on a trip adds it to the picked trips, and Ctrl+click on a picked trip takes it out. A plain click opens one trip as it does today and clears the picked trips.
- **FR-6.** Shift+drag draws a box; every trip whose line passes through the box is added to the picked trips. A plain drag does what it does today.
- **FR-7.** Picked trips are drawn so they stand out from the rest. While any are picked, a bar on the diagram says how many ("3 trips picked") and holds "Stop pattern ..." and "Clear". Esc also clears them. They are cleared when another line or day is opened.
- **FR-8.** "Stop pattern ..." lists the stop patterns the picked trips can move to (A1 to A3) and, on a choice, opens the summary of part D. If the picked trips are of both directions, the bar asks the owner to pick trips of one direction and offers a button for each direction that keeps only those trips.

**Part C: from the Stop patterns tab**

- **FR-18.** While editing, each row of the line panel's "Stop patterns" tab has a "Move trips here" button beside "Copy" and "Delete". It is not shown when the line has no other stop pattern of that direction with trips.
- **FR-10.** It opens a list of the line's other trips of that direction, grouped under the stop pattern each runs now, in order of departure, each with its times and its vehicle. Trips are ticked by hand or by the rule Change route already has (every second, third ... trip, between two times), which can be run on one group at a time.
- **FR-11.** "Next" opens the summary of part D for the ticked trips. It is greyed out until at least one trip is ticked.

**Part D: the summary and the move**

- **FR-9.** A moved trip keeps its times at the first stop that both its old and its new stop pattern call at, and on every stretch the two share. It is never asked which times to keep. On the stretches it did not run before, its run times and dwells are those of the trip of the new stop pattern that leaves nearest to it in time (Q1).
- **FR-12.** Before anything changes, a summary shows: how many trips move and to which stop pattern; for each trip (or, above ten trips, the range across them) how many minutes longer or shorter it runs and how its first departure and last arrival move; the stops it gains and the stops it loses; and every clash the move would make, above all a vehicle that would leave on its next trip before it has arrived.
- **FR-13.** The summary has a tick box, off to start with, "Also move the trip each of these vehicles runs next" (A7). When ticked, the summary counts those trips too and names any that cannot be moved, with the reason.
- **FR-14.** The summary has the tick box Change route has for working the line's vehicles out again (A5), off to start with.
- **FR-15.** "Apply" makes the move as one edit (A4); "Cancel" leaves everything as it was, the picked or ticked trips included. A clash never stops "Apply" (the glossary's rule for clashes).
- **FR-16.** After "Apply", the list of changes names the edit in plain words ("Moved 3 trips to Central → Hornsby"), the trip panel of a moved trip shows its new stop pattern, and the trip diagram and the map draw the moved trips over their new stops. A stop pattern left with no trips drops out of the lists, as today.
- **FR-17.** A trip that already runs the chosen stop pattern is left out of the move without fuss, and the summary's count shows only the trips that will change. If none would change, "Apply" is greyed out and the summary says why.

### Non-functional requirements

- **NFR-1.** The summary for 50 trips appears within 2 seconds on the development machine, and "Apply" for 50 trips finishes within 5 seconds.
- **NFR-2.** Picking trips on the trip diagram does not slow it: a Ctrl+click is drawn within a tenth of a second on a line of 1,000 trips.
- **NFR-3.** Every new control can be reached and worked from the keyboard, has a plain-English label, and reads correctly in the light and dark versions of the interface.
- **NFR-4.** Interface text, documents and commit messages follow the project's writing style: plain English, British spelling.

---

## 2. Why we are writing the feature

Lines with branches, short workings and expresses run several stop patterns, and the owner often wants to turn one trip into another kind: an all-stops trip into an express, a full trip into a short working. On 3 Dec this became possible (Change route for some trips, D56), but only by a long road: open the line, find the stop pattern the trip runs, press "Copy", choose "Only some", find the trip by its times in a list of every trip of that stop pattern, tick it, choose "Give it the stops of another stop pattern", then apply. The owner is thinking "this trip should be an express", and the tool makes them start from the stop pattern.

Who benefits: the owner, on every scenario that changes the mix of services on a line.

Success: one trip is moved from its own panel in three clicks (choose, read the summary, Apply), and a peak's worth of trips in a handful, with the effect on vehicles seen before the change is made rather than after.

---

## 3. How the feature should work

### Main flow: one trip, from its panel

1. The owner clicks a trip on the map or a timeline. Its panel opens.
2. Under "Edit this trip", the "Stop pattern" row reads "Central → Hornsby, 22 stops" with a list beside it: "Central → Hornsby, 9 stops · 14 trips", "Central → Gordon, 13 stops · 6 trips".
3. The owner chooses the 9-stop one.
4. The summary opens: "Move 1 trip to Central → Hornsby (9 stops). Runs 11 min shorter: leaves Central 07:42 as now, reaches Hornsby 08:21, not 08:32. No longer calls at 13 stops (listed). No clashes." Two tick boxes, both off: the trip the vehicle runs next, and working the vehicles out again.
5. The owner presses "Apply". The trip is redrawn, its panel shows the new stop pattern, and the list of changes gains "Moved 1 trip to Central → Hornsby". Ctrl+Z puts it back.

### Several trips, from the trip diagram

1. With the line's trip diagram open, the owner holds Shift and drags a box over the morning peak, then Ctrl+clicks two trips to take them out.
2. The bar reads "12 trips picked · Stop pattern ... · Clear".
3. "Stop pattern ..." lists the stop patterns those trips can move to. The owner chooses one.
4. The summary gives the range ("Each runs 9 to 12 min shorter"), the stops gained and lost, and the clashes: "2 vehicles would leave on their next trip before they arrive" with the trips named.
5. The owner ticks "Also move the trip each of these vehicles runs next"; the summary now counts 23 trips and says one return trip cannot be moved because the other direction has no matching stop pattern.
6. "Apply" makes one edit.

### Several trips, from the Stop patterns tab

1. On the line panel's "Stop patterns" tab, the owner presses "Move trips here" on the express stop pattern.
2. A list opens of the line's other trips of that direction, under the stop pattern each runs. The owner sets the rule to every second trip between 06:30 and 09:00 on the all-stops group, presses "Tick these", and unticks one by hand.
3. "Next" opens the same summary; "Apply" makes the move.

### Alternative flows and edge cases

- **No other stop pattern.** The trip panel's row says "This line runs no other stop pattern in this direction" and keeps the link to Change route. "Move trips here" is not shown.
- **None fits.** "None of these: change the stops" opens Change route with the trip already ticked (FR-3).
- **Picked trips of both directions.** The bar asks for one direction and offers "Keep the 7 towards Hornsby" and "Keep the 5 towards Central" (FR-8).
- **Some picked trips already run the chosen stop pattern.** They are left out and the count says so (FR-17).
- **The new stop pattern starts or ends at a different stop** (a short working). The trip keeps its times at the first stop both call at (FR-9); the summary shows where it now starts and ends and at what times.
- **No shared stop.** Such a stop pattern is not offered (A2).
- **The scenario has changed underneath** (a trip was deleted in another tab between the summary and "Apply"). The move is refused with the reason in plain words, and nothing changes.
- **A big move.** If working the vehicles out again would add ten or more vehicles, the usual "Go ahead" question is asked.

### Errors

Every refusal says what was wrong and what to do, in the panel where the owner is, and changes nothing. A lost connection says so.

---

## 4. Definition of done

- **AC-FR-1.1** Given a trip of a line with three stop patterns in its direction, when its panel is open while editing, then the "Stop pattern" row names its own and lists the other two with their stop and trip counts, and none of the other direction.
- **AC-FR-2.1** Given a trip of a line with one stop pattern in its direction, then the row says there is no other and shows no list.
- **AC-FR-3.1** When "None of these: change the stops" is pressed, then Change route opens on the trip's stop pattern with "Only some" chosen and that trip alone ticked.
- **AC-FR-4.1** When a stop pattern is chosen from the list, then the summary opens and the trip's calls are unchanged until "Apply".
- **AC-FR-5.1** Given no picked trips, when three trips are Ctrl+clicked, then three are picked; when one of them is Ctrl+clicked again, then two are. A plain click on a trip then opens it and leaves none picked.
- **AC-FR-6.1** When a box is Shift+dragged over five trips, then exactly those five are added to the picked trips, and a plain drag behaves as before.
- **AC-FR-7.1** While trips are picked they are drawn differently and the bar shows the right count; "Clear", Esc, and opening another line each leave none picked.
- **AC-FR-8.1** Given picked trips of one direction that run two stop patterns, then "Stop pattern ..." lists the line's stop patterns of that direction and a choice opens the summary.
- **AC-FR-8.2** Given picked trips of both directions, then the bar offers a button for each direction, and pressing one keeps only those trips.
- **AC-FR-18.1** While editing, a stop pattern's row shows "Move trips here" when the line has another stop pattern of that direction with trips, and not otherwise.
- **AC-FR-10.1** "Move trips here" lists the line's other trips of that direction grouped by stop pattern, in order of departure; the rule ticks every second trip between two times within one group; boxes can then be changed by hand.
- **AC-FR-11.1** "Next" is greyed out with no trip ticked and opens the summary with one or more.
- **AC-FR-9.1** Given a trip moved from an all-stops to an express stop pattern with the same first stop, then its departure from the first stop is unchanged, and its times at later stops are earlier by the time saved.
- **AC-FR-9.2** Given a trip moved to a stop pattern that starts at a later stop, then its times at the first stop both call at are unchanged, and it is never asked which times to keep.
- **AC-FR-9.3** On a stretch the trip did not run before, its run time and dwell equal those of the new stop pattern's trip nearest in time.
- **AC-FR-12.1** The summary shows the number of trips, the stop pattern, the change in running time (each trip up to ten, a range above), the stops gained and lost, and each clash the move would make, and these match what "Apply" then does.
- **AC-FR-13.1** With "Also move the trip each of these vehicles runs next" ticked, the count includes those trips, and each is moved to the mirroring stop pattern of its direction; one with no mirroring stop pattern is named and left unchanged.
- **AC-FR-14.1** With the vehicles box ticked, after "Apply" no vehicle of the line leaves on a trip before it has arrived from its last.
- **AC-FR-15.1** "Apply" makes one entry in the list of changes; one undo restores every moved trip's calls, stop pattern and vehicle exactly, and redo moves them again. "Cancel" changes nothing.
- **AC-FR-15.2** A move that makes a clash can still be applied.
- **AC-FR-16.1** After "Apply" the list of changes reads "Moved N trips to A → B", the trip panel shows the new stop pattern, and the trip diagram and map draw the trips over the new stops. A stop pattern left with no trips is no longer listed.
- **AC-FR-17.1** Given five picked trips of which two already run the chosen stop pattern, then the summary counts three and only three change. Given all already run it, "Apply" is greyed out with the reason.
- **AC-NFR-1.1** On the real feed, the summary for 50 trips of a busy line appears in 2 seconds or less and "Apply" finishes in 5 seconds or less (measured once by hand and recorded in the pull request).
- **AC-NFR-2.1** On a line of about 1,000 trips, a Ctrl+click is drawn with no visible wait.
- **AC-NFR-3.1** Each new control is reached by Tab, worked by Enter or Space, has a label a screen reader speaks, and is legible in both versions of the interface.
- **AC-NFR-4.1** New interface text and documents are in plain English with British spelling.

Also needed before it is called done: `docs/glossary.md`, `docs/codebase-map.md` and `PLAN.md` are brought up to date; `npm test`, `npm run typecheck`, `npm run lint` and `npm run test:e2e:fixture` pass; an exported feed with moved trips still passes `npm run export:check`'s checks for those trips.

---

## 5. Standards and tests the feature must pass

**Standards** (from `CLAUDE.md` and `docs/codebase-map.md`): logic that needs no database goes in `packages/core` with unit tests beside it; new code follows the one-folder-per-feature layout, with no barrel files and no imports into another feature's subfolders; Node-side code uses erasable syntax and explicit `.ts` imports; a schema change, if any is needed, is a new numbered migration; oxlint and Prettier pass.

**Tests expected**

- *Unit* (`npm test`): which stop patterns can be offered for a set of trips (direction, shared stop, has trips); the first shared stop of two stop patterns; the times of a moved trip (same first stop, later first stop, earlier first stop, shorter and longer); which trips a box on the diagram touches; splitting picked trips by direction.
- *Fixture end-to-end* (`npm run test:e2e:fixture`): move one trip, move several from two stop patterns, move with the return trips, a trip that already runs the stop pattern, a stop pattern emptied by the move, undo and redo, refusal when a trip has gone. Each checks the calls against the expected times and that the summary matched what was applied.
- *Interface* (`npm run test:ui`, needs the dev servers): the trip panel flow end to end; Ctrl+click and a Shift+drag box on the trip diagram; "Move trips here" with the rule.
- *Regression*: Change route for all trips and for some trips (`some-trips.e2e.mjs`), copying a scenario that holds a move (`scenario-copy.e2e.mjs`), and export of moved trips.

---

## 6. Strategic fit, required changes, and future-proofing

**Fit.** The move itself is what Change route for some trips already does when the new stops match a stop pattern the line runs (`apps/api/src/scenarios/edits/reshape/some-trips.ts`, `patternToJoin`; decision D56). This feature is mostly three shorter roads into it and a summary before it, so it should reuse that edit's planning and applying rather than grow a second way to rebuild trips (Q2). The trip-ticking rule already lives in `packages/core/src/edits/trip-pick.ts` and its panel in `apps/web/src/editing/reshape/WhichTrips.tsx`.

**Other changes needed**

- The trip diagram learns to hold several picked trips (today the store has one highlighted trip). This is the largest new piece and touches the canvas drawing and its mouse handling.
- A read-only "what would this move do" request for the summary, so the figures shown are worked out by the same code that applies the move.
- The times rule of FR-9, if Q1 finds the joined trips do not already take the new stop pattern's times.
- Glossary: add **Move trips**, **Picked trips** and **Trip diagram**; add to **Stop pattern** that trips can be moved between a line's stop patterns; add to **Change route** that it can be opened from a trip with that trip ticked.

**Risks**

- Ctrl+click and Shift+drag must not get in the way of dragging a trip sideways to retime it, or of panning the diagram.
- Borrowing times from the nearest trip of the new stop pattern gives odd results when that trip is hours away (a peak-only express moved to at midnight). The summary shows the times, so the owner sees it; the architect may want a limit.
- `PLAN.md` notes that the new parts of the Change route panel from 3 Dec have not yet been looked at in a browser. This feature leans on them, so they should be checked first.

**Future-proofing.** Keep the picked trips as a general idea in the store (a set of trip ids for the open line), not something only this feature knows, so that Q3 (move, delete or re-type the picked trips) is a small step later. Do not build those actions now.

**Suggested phasing**

1. Part D and part A: the summary, the move, and the trip panel row. Useful on its own.
2. Part C: "Move trips here" on the Stop patterns tab.
3. Part B: picking several trips on the trip diagram.

---

## As built (4 Dec 2026)

All of parts A to D are built, on the branch `feature/move-trips-to-stop-pattern` (decision D59 in `docs/architecture/system.md`). Where it differs from the text above, and what has not been checked:

- **FR-8.** The choice of direction is asked in the summary, not on the bar: "Stop pattern ..." opens the summary, which says the trips are of both directions and has a "Keep the N ..." button for each. The picked trips on the diagram are cut down to match.
- **FR-9 and A2.** Stops are matched by station, not by platform, so a trip moved between two stop patterns that use different platforms at one station keeps its times there. The summary says "Another platform at ..." for those.
- **FR-12.** The summary also says how many trips already run the stop pattern and stay as they are, and lists at most 20 clashes with a count of the rest.
- **FR-13 and A7.** "Mirrors" is strict: the other direction's stop pattern must call at the same stops (the same stop, the same station, or a stop within 150 m) in the opposite order, and have a trip to take times from. On Sydney Trains a vehicle's next trip is often on another line; those are left, with the reason.
- **A stop pattern can be refused.** One whose trips all run through a stop, or say nothing of how far along the path each stop is, has no times or places to give a moved trip. The move says so and points to Change route. Not seen on the real feed.
- **NFR-1 is met in part.** On the real feed (T1, T9 and 333, 50 trips each), "Apply" took 0.1 s. The summary took 1 to 2 s on the published day or a scenario with no changes, and 2 to 3 s in a scenario that has changes: reading a scenario's clashes takes most of a second each time, and the summary reads them before and after.
- **NFR-2 was not measured** on a line of 1,000 trips. The diagram was driven with 96 trips (the test feed) only.
- **NFR-3.** The summary, the trip panel row and "Move trips here" work from the keyboard. Picking on the trip diagram needs a mouse, as everything on that chart does; "Move trips here" picks the same trips by keyboard.
- **Not run:** `npm run test:ui` and `npm run export:check` (both need the dev servers), so no exported feed with moved trips has been checked. The moved trips are ordinary scenario trips on a stop pattern and path that already exist.
- **Tests:** unit tests for the times, the mirror, the box and the sorting of trips; the fixture suite `move-trips.e2e.mjs`; and `npm run test:move-trips`, which drives all three ways in through a headless browser on a throwaway stack. Screenshots are in `docs/pr/move-trips/`.
