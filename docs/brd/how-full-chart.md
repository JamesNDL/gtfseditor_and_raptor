# BRD: How full vehicles are, as a chart

| | |
|---|---|
| Date | 4 Dec 2026 |
| Status | **Approved** at 1.0; the changes of 1.1 (parts D and E) are built and wait for the owner's word |
| Version | 1.2 |
| Owner | Project owner |
| Source | The owner's request of 4 Dec 2026 ("a better way to visualise how full vehicles are, like a comparison chart") and answers the same day. The case in hand: the B1 was made more frequent, to see what that does |

**Glossary terms used** (`docs/glossary.md`): Call, Line, Mode, Part of the day, Scenario, Station, Stop, Stop pattern, Trip, Vehicle type.

**New terms** (added to the glossary on 4 Dec 2026; it had no entries for the simulator's results. "Run" went in as **Simulation run**, as the glossary already uses "run" for a trip and has *Run time*):

- **Simulation run** (also "run"): one go of the passenger simulator on one timetable (the published day or a scenario) with one set of journeys. Its results are kept until it is removed. *In code*: `sim_runs`.
- **Other run**: the run a run's results are set against in the results window; for a scenario's run, the run on the published day unless another is chosen. *In code*: `vs`.
- **Places**: how many passengers a vehicle holds, seated and standing together, from its vehicle type. *In code*: `capacity`. *Do not confuse with* "Who is affected" by place on the map, which the code calls `places`.
- **How full**: the passengers aboard a vehicle as it leaves a stop, as a share of its places. Over 100% can happen in a run made with capacity off.
- **Left behind**: a passenger who could not board because the vehicle was full. Only in runs made with capacity on.
- **Time slot**: a stretch of the clock (15, 30 or 60 minutes) that the how-full grid gathers departures into.
- **How-full grid**: the chart of one line in one direction with its stops down the side and time across, each square coloured by how full vehicles are as they leave that stop.

**Assumptions** (each is the default unless the owner says otherwise)

- A1. "How full" counts all places, seated and standing together. Seats alone are not shown: the results hold one number of places for each trip.
- A2. In the list of lines, a trip is counted by its fullest moment: a trip that is 105% full for one stretch is a trip "over 100%".
- A3. In the grid, a square's time is when vehicles leave that stop, not when their trips began. So a full train shows as a slanting streak down the grid, and 08:00 at Parramatta means 08:00 at Parramatta in both runs.
- A4. Trips are not matched between runs. The scenario's B1 has trips the published day does not, so the change is always slot against slot.
- A5. The grid shows every stop pattern of the line's direction together, stations in the order the line reaches them (as the line's getting on and off list does). A platform counts as its station.
- A6. The map and the trip diagrams keep their four steps of colour. Only this tab has the finer scale.
- A7. Nothing is saved: the tab reads the results a run already has. Nothing new is asked of the simulator or the journey router.

**Open questions**

- Q1. **Answered 4 Dec 2026: it has.** The Lines tab reads `sim_trip_loads` for archived runs already (only figures about people are refused), so this tab works for them too. (For the architect.) Whether a run whose journeys have been archived still has what this needs (`sim_trip_loads`). If not, the tab should say so in plain words, as the line card does for "where they went".
- Q2. (For the architect.) The exact steps and colours of the finer scale (FR-10), which must read in the light and dark versions and for people who do not see red and green apart.
- Q3. (For the owner, can wait.) Whether the grid should later be downloadable as a picture or a CSV. Out of scope here.

**Issues and discrepancies**

- I1 (open, small; for a developer). The last of today's four steps is labelled "over 100%" (`FULL_STEPS` in `apps/web/src/sim/results.ts`) but a vehicle at exactly 100% is put in it (`load < capacity` is the test for the step below, in the web app and in `results/vehicle-loads`). The line panel calls the same thing "at or over 100%". The label or the test should change so the two agree; FR-10 gives "full" and "over" their own steps in the new scale, which is one way to settle it.
- I2 (resolved 4 Dec 2026: the entries were added). The glossary had no entries for the simulator: run, places, left behind.
- I3 (open; for the owner to know). The results hold only trips that carried someone: a trip nobody rode all day is not in `sim_trip_loads` at all. So FR-9's "drawn as empty" holds for a vehicle that is empty at one stop of a trip that carried someone elsewhere, but a trip that ran empty from end to end leaves blanks, like no trip. Showing those would need the timetable the run was made on, which is not kept once a scenario changes.

**Change log**

| Version | Date | What changed | Why | IDs | Approved by |
|---|---|---|---|---|---|
| 0.1 | 4 Dec 2026 | Created | How full vehicles are can be seen today only as colours on the map and trip diagrams at one moment, as one "fullest" figure for each line, and as a chart of one trip. None of these shows a whole line through the day, or one run against another | Added FR-1 to FR-21, NFR-1 to NFR-5 | — |
| 1.0 | 4 Dec 2026 | Approved as written; Q1 answered; the glossary terms added; I3 and "As built" added | The owner read the draft's summary and said "go build" | None changed | Owner, 4 Dec 2026 |
| 1.1 | 4 Dec 2026 | Added part D (headline measures, and the same in sentences that can be copied) and part E (any two times; a station's own view; finding a station by name). FR-19 changed: clicking a station opens its view, and "Show on the map" does what the click did | The owner, having used the grid: "I need some way to provide high level metrics to explain what the difference is in how full the vehicles are and how many left behind", and "for periods of time as well, for particular spots": crowding at Wynyard in the afternoon | Added FR-22 to FR-30; changed FR-19 | Asked for and answered by the owner, 4 Dec 2026; not yet read as written |
| 1.2 | 4 Dec 2026 | A square of several departures says how many of them were full or over. Choosing "every trip" while Both or Change is shown now shows this run alone, trip by trip; choosing Both or Change goes back to 15 minutes | The owner, using it: the square "just says the fullest was 100%", and "clicking every trip does nothing" (it was shown in 15-minute columns with a line saying why, which read as nothing happening) | Changed FR-12, FR-14, AC-FR-12.2, AC-FR-14.1 | Asked for by the owner, 4 Dec 2026; not yet read as written |

---

## 1. Requirement of the feature

### What is being built

A new tab, **How full**, in the simulation results window, with three parts:

- **Part A, the lines**: every line, fullest first, each with a bar of how full its trips get, this run beside the other run.
- **Part B, the grid**: for a line picked in part A, the how-full grid: stops down, time across, a coloured square for each. It can show this run, the other run, both, or the change between them.
- **Part C, the fullest stops**: the stations where vehicles leave fullest and where the most people are left behind.

### Users

The project owner, reading a run's results. No logins, no other roles.

### In scope

Parts A to C, for every mode, for runs on the published day and on scenarios, with or without another run to compare with.

### Out of scope

- Changing the colours of the map or the trip diagrams (A6).
- Seated against standing (A1).
- Several lines' grids side by side.
- A list of the fullest stretches between stops (the map's flow "coloured by how full" covers stretches).
- Downloading the charts (Q3).
- Any change to what the simulator works out.

### Functional requirements

**Part A: the lines**

- **FR-1.** The results window has a tab "How full". It follows the window's choices of other run and part of the day, and works in full screen.
- **FR-2.** The tab lists every line with a passenger in either run, for the part of the day chosen. Each row has the line's name and colour and a bar for this run, split by the share of its trips in each step of fullness (A2); with another run, a second bar for it beside the first.
- **FR-3.** Each row gives, for each run: trips with anyone aboard, trips full or over, the fullest any trip gets as a percentage, and passengers left behind. Where the two runs differ the row says so ("41 full, was 28").
- **FR-4.** The list can be sorted by: fullest first (the default: most trips full or over, then the highest percentage), biggest change against the other run, and name. A box narrows it by name.
- **FR-5.** Clicking a row, or pressing Enter on it, opens that line's grid. A way back to the list is always shown, and the list keeps its sort and place.

**Part B: the grid**

- **FR-6.** The grid is for one line and one direction, named by where the direction ends ("B1 to Wynyard"). A switch changes direction.
- **FR-7.** Rows are the line's stations in the order the direction reaches them (A5). The last station has no row, as nothing leaves it with passengers.
- **FR-8.** Columns are time, earliest on the left, with the hours marked. The width of a column can be chosen: every trip on its own, or time slots of 15 (the default), 30 or 60 minutes. With "every trip", columns are the trips in the order they set out, and a square is that trip at that stop.
- **FR-9.** A square is coloured by how full vehicles are on leaving that station in that slot. With more than one departure in the slot, a switch chooses between the fullest of them (the default) and all of them together (passengers aboard over places). A slot with no departure is blank; one whose vehicles carry nobody is drawn as empty, which is not the same as blank.
- **FR-10.** The scale has more steps than the four used elsewhere: empty, about five steps up to 100%, **full** (at 100%) and **over** (above 100%) as its own strong colour. A key beside the grid names each step.
- **FR-11.** A switch chooses what is shown: **This run**, **Other run**, **Both** (two grids, one above the other, on the same stops and the same time axis) and **Change**. With no other run, only this run is shown and the switch is not.
- **FR-12.** "Change" colours each square by this run's share of places taken less the other run's, in percentage points: one colour for fuller, another for less full, none for no change, in steps, with its own key. It uses time slots: choosing Change (or Both) when "every trip" was chosen goes to 15 minutes, and choosing "every trip" when Change or Both is shown goes to this run alone, with a line saying why (A4). A square with departures in one run only is marked as such, not coloured as a change.
- **FR-13.** A square where passengers were left behind carries a mark, in every view but Change.
- **FR-14.** Pointing at a square, or moving to it with the keyboard, shows: the station, the time or slot, how many departures, passengers aboard, places, the percentage, how many of several departures were full or over, and passengers left behind, for this run and, when there is one, the other run and the difference.
- **FR-15.** The station names and the time header stay in view while the grid is scrolled either way.
- **FR-16.** Above the grid, the line's figures from FR-3 are repeated for the direction shown, so the grid can be read without going back to the list.

**Part C: the fullest stops**

- **FR-17.** Under the list of lines (or beside it in full screen) is a list of stations, by default those where the most passengers are left behind, and when nobody is left behind anywhere, those with the most departures full or over.
- **FR-18.** Each station's row gives, for each run: passengers left behind, departures full or over, and its fullest departure (percentage, line and time).
- **FR-19.** Clicking a station shows it on the map and opens its panel, as clicking a station in other tabs does.

**Throughout**

- **FR-20.** Where vehicle capacities are placeholders or assumed, the tab says so in the words the results already use, on the list and on the grid.
- **FR-21.** While results load the tab says so; if they cannot be read it says why in plain words and leaves the rest of the window working. A line with trips but no passengers in the direction shown says "Nobody rode this direction" in place of an empty grid.

**Part D: headline measures** (added in 1.1)

- **FR-22.** A row of tiles gives the measures of how full vehicles are: at the top of the tab for the whole network, and above a line's grid for that line. Each tile has this run's figure and, with another run, what it was there and the change. The tiles: times a passenger was left behind; people left behind at least once (the network only); the share of the time passengers spend aboard that is in vehicles over 85% full; trips full or over at some stop, of the trips with anyone aboard; how full the vehicle of the average passenger is; and the share of the places offered that were used.
- **FR-23.** Time aboard is counted stretch by stretch: the passengers aboard on leaving a stop, for as long as the vehicle takes to reach the next. Pointing at a tile says how its figure is worked out.
- **FR-24.** Under the tiles the same is said in plain sentences ("Across the network, passengers were left behind by a full vehicle 1,240 times, 2,670 fewer than in the other run ..."), with a button that copies them.

**Part E: a time and a place** (added in 1.1)

- **FR-25.** "When" in the results window can be any two times ("Between two times ..."), as well as all day or a part of the day. Every tab and the map follow it, as they follow a part of the day.
- **FR-26.** Clicking a station in the list of stops opens that station's own view in the tab, with a way back and "Show on the map".
- **FR-27.** The station's view has the tiles and sentences of part D for the vehicles leaving it in the hours chosen. It counts departures in place of trips, and adds the most passengers waiting there at once.
- **FR-28.** Two charts show the station a quarter of an hour at a time, this run beside the other: passengers left behind, and the most waiting at once.
- **FR-29.** A grid like a line's has a row for each line and direction that leaves the station (the one that leaves most behind first) and time across, with the same switches for run, width of column and what a square stands for.
- **FR-30.** A box over the list of stops finds a stop or station by part of its name, however quiet it is; names that start with what was typed come first.

### Non-functional requirements

- **NFR-1.** On a real run of the whole day, the list (parts A and C) and a line's grid each show within 2 seconds, the first time, for a line of up to 1,000 trips; changing view, slot width or direction on a grid already loaded is immediate (under 0.2 seconds).
- **NFR-2.** Everything can be done from the keyboard: the list, the switches, and moving square to square with the arrow keys, with the figures of FR-14 read out.
- **NFR-3.** Colour is never the only sign: every square's figures are in FR-14, left behind has a mark, and the scales of FR-10 and FR-12 can be told apart by people who do not see red and green apart, in the light and dark versions.
- **NFR-4.** No change to the database's tables and nothing new stored for a run, unless the architect shows NFR-1 cannot be met without it.
- **NFR-5.** The words follow the interface: "how full", "places", "left behind", "this run", plain English, British spelling.

## 2. Why we are writing the feature

The owner changes a timetable (today: more B1 trips) and wants to see what it does to crowding. The results can say "B1's fullest trip was 131%, now 96%", and the map can colour vehicles at one moment, but neither answers the real questions: which trips were full, between which stops, for how long, and did the extra trips fix it everywhere or only move it. Answering them today means opening trips one at a time.

The grid puts a whole line's day on one screen, and "Change" puts the two runs' difference on one screen. The list of lines says where to look first, and what happened on the lines beside the one changed.

It has worked when the owner can say, for the B1 change, without opening a single trip: where and when it was over full before, whether it still is, and which other lines got fuller or emptier.

## 3. How the feature should work

**Main flow.** The owner opens the results of the B1 run, set against the published day, and picks "How full". The list shows B1 near the top: two bars, the published day's with a wide band of "over", the scenario's mostly without, and "3 full, was 19". They click B1. The grid opens for "B1 to Wynyard" in 15-minute slots, this run. They switch to "Both": the published day's grid above shows a dark streak from Mona Vale's departures at 06:45 through to Neutral Bay; below, the scenario's is paler. They switch to "Change": most of the morning is "less full", with two squares "fuller" at Dee Why around 08:00. Pointing at one: "Dee Why, 08:00 to 08:15: 5 departures, fullest 104% (was 88%), 12 left behind (was 0)". They change direction, then go back to the list and sort by biggest change to see which nearby lines lost passengers to the B1.

**Other flows.**

- A run with nothing to compare with: one bar for each line, the grid has no view switch.
- Part of the day chosen in the window: the list counts only trips in it and the grid shows only its hours.
- "Every trip": a line with 300 trips in the direction gives 300 narrow columns; the grid scrolls sideways (FR-15).
- A line the scenario made (a duplicate or a drawn line) has no trips in the published day: its other-run bar is empty and says "not in the other run"; Change marks every square as in one run only.

**Edge cases.**

- A line split into parts by a closure is listed as the results already list it in the Lines tab.
- A station that only some stop patterns call at has blanks in the slots when nothing called there.
- A trip running past midnight shows in columns past 24:00, labelled as the rest of the app labels them.
- Places of nought (no vehicle type known): the square shows passengers aboard and "places not known", in a neutral colour, and counts in no step.
- A direction whose stop patterns disagree on order (a loop, a branch): stations are placed by where trips reach them on average, as the line card does; the grid says when a line has branches so blanks are not read as empty vehicles.

**Errors.** As FR-21. If the run was made on a timetable that has since changed (the run is out of date), the tab still shows it, with the notice the results window already gives.

## 4. Definition of done

- **AC-FR-1.1** Given a finished run, when the results window opens, then a "How full" tab is there and opens parts A and C.
- **AC-FR-1.2** Given the tab is open, when the other run or the part of the day is changed in the window, then the list and any open grid change to match.
- **AC-FR-2.1** Given a line with 10 trips carrying passengers, 2 of them over 100% at their fullest, then its bar shows one fifth as "over".
- **AC-FR-2.2** Given another run is chosen, then each row has two bars on the same scale, labelled this run and other run.
- **AC-FR-3.1** Given a line with 41 trips full or over in this run and 28 in the other, then the row reads "41 full, was 28".
- **AC-FR-4.1** Given the default sort, then the line with the most trips full or over is first; given "name", the list is in name order; given "biggest change", the line whose count of full trips changed most is first.
- **AC-FR-5.1** Given the list is sorted by name and scrolled, when a line is opened and "back" is pressed, then the list is as it was.
- **AC-FR-6.1** Given a line with two directions, then the grid opens on one, named by its last station, and the switch shows the other.
- **AC-FR-7.1** Given the fixture's line, then the rows are its stations in travelling order, without the last.
- **AC-FR-8.1** Given 15-minute slots, then a trip leaving a station at 08:14 is in the 08:00 column of that station's row and one at 08:15 in the 08:15 column.
- **AC-FR-8.2** Given "every trip", then there is one column for each trip of the direction carrying passengers, in the order they set out.
- **AC-FR-9.1** Given two departures in a slot at 60% and 110%, then "fullest" colours the square as over, and "all together" colours it by total aboard over total places.
- **AC-FR-9.2** Given a slot with no departure and one with an empty vehicle, then the first is blank and the second is drawn as empty.
- **AC-FR-10.1** Given departures at 99%, 100% and 101%, then they take three different steps, and the key names each.
- **AC-FR-11.1** Given another run, then This run, Other run, Both and Change are offered; "Both" draws two grids whose columns line up.
- **AC-FR-11.2** Given no other run, then no view switch is shown.
- **AC-FR-12.1** Given a slot at 104% in this run and 88% in the other, then Change shows it as fuller by 16 points.
- **AC-FR-12.2** Given "every trip" and then Change, then the grid is in 15-minute slots. Given Change and then "every trip", then this run alone is shown trip by trip, with a line saying why.
- **AC-FR-12.3** Given a slot with departures in this run only, then Change marks it "only in this run".
- **AC-FR-13.1** Given a departure that left 12 behind, then its square carries the mark in This run, Other run and Both.
- **AC-FR-14.1** Given the pointer or the keyboard is on a square, then the station, slot, departures, aboard, places, percentage, how many were full or over, and left behind are shown for each run, with the difference.
- **AC-FR-15.1** Given a grid wider and taller than the window, when it is scrolled, then station names and hours stay in view.
- **AC-FR-16.1** Given a grid is open, then the direction's trips, trips full, fullest percentage and left behind are above it.
- **AC-FR-17.1** Given a run with passengers left behind, then the stations are listed with the most left behind first; given none, by departures full or over.
- **AC-FR-18.1** Given a station's row, then it gives left behind, departures full or over, and the fullest departure's percentage, line and time, for each run.
- **AC-FR-19.1** Given a station is clicked, then the map goes to it and its panel opens.
- **AC-FR-20.1** Given a run whose capacities are all placeholders, then the list and the grid carry the notice.
- **AC-FR-21.1** Given the server does not answer, then the tab says so and the other tabs still work.
- **AC-FR-21.2** Given a direction nobody rode, then the grid's place says "Nobody rode this direction".
- **AC-FR-22.1** Given a run set against another, then the top of the tab has the six tiles, each with what it was and the change; given a line is open, the same tiles for that line, without people left behind.
- **AC-FR-23.1** Given 1,000 passenger seconds of which 60 are in vehicles over 85% full, then the tile says 6%.
- **AC-FR-24.1** Given 1,240 times left behind against 3,910, then the sentence reads "1,240 times, 2,670 fewer than in the other run (3,910, down 68%)", and Copy puts the sentences on the clipboard.
- **AC-FR-25.1** Given "Between two times" and 15:00 to 19:00, then the lists, the grid, the tiles and the sentences count only those hours, and the sentences say "between 15:00 and 19:00".
- **AC-FR-26.1** Given a station is clicked in the list, then its view opens; "Show on the map" folds the window and opens the station on the map.
- **AC-FR-27.1** Given a station, then the tiles count departures ("3 of 40 departures full") and give the most waiting at once.
- **AC-FR-28.1** Given departures that left 3 and 4 behind between 15:00 and 15:15, then that quarter's bar is 7; quarters with nothing are shown empty, not skipped.
- **AC-FR-29.1** Given a station two lines leave, then the grid has a row for each line and direction, named by the line and where it goes.
- **AC-FR-30.1** Given "wynyard" is typed, then "Wynyard Station" is listed before "Woodville Rd At Wynyard St", whether or not anything left it full.
- **AC-NFR-1.1** On the real feed, a whole-day run: the list within 2 s and the grid of the line with the most trips within 2 s, measured and written down.
- **AC-NFR-1.2** Changing view, slot width or "fullest / all together" on a loaded grid makes no request to the server.
- **AC-NFR-2.1** With no mouse: open the tab, open a line, change each switch, move across squares and hear their figures.
- **AC-NFR-3.1** The scales pass a check for the common kinds of colour blindness in both versions of the interface.
- **AC-NFR-4.1** No new migration, or the architect's reason for one is written down.
- **AC-NFR-5.1** Every new word on screen is in the glossary's sense.

Also done only when: unit tests, typecheck, lint and format pass; the fixture end-to-end suite passes; the glossary, `PLAN.md`, `docs/codebase-map.md` and the decision log are updated; no existing tab changes what it shows.

## 5. Standards and tests the feature must pass

- The project's rules in `CLAUDE.md`: logic with no database in `packages/core` with tests beside it; the feature's code under `apps/web/src/sim/results/` and `apps/api/src/sim/`; no new file over 300 lines (`results-read.ts` and `SimResults.tsx` are long already: new routes and the new tab go in files of their own).
- **Unit tests** (core): putting departures into slots (edges, past midnight), the step of a share (99, 100, 101%, places of nought), fullest against all together, the change between runs (both, one only, neither), a trip's band by its fullest moment, ordering stations across stop patterns.
- **End-to-end** (fixture, `npm run test:e2e:fixture`): the new routes on a run of the test feed and on a scenario run with added trips; figures checked against `sim_trip_loads` by hand-worked numbers.
- **Browser check**: the tab driven in a headless browser on the fixture stack, in the manner of `npm run test:move-trips`, with screenshots of the list, the grid in each view and the dark version.
- **Real data**: NFR-1 timed on a whole-day run; the B1 scenario looked at by the owner.
- **Regression**: the existing sim suites and `npm run test:ui` where the servers allow; if not run, said so.

## 6. Strategic fit, required changes and future-proofing

- **Fit.** The results window already sets one run against another, by part of the day, with a tab for each view; this is one more tab. The data is already kept: `sim_trip_loads` has, for every call of every trip in a run, passengers aboard, places and left behind. `results/vehicle-loads` and `results/lines` read the same table.
- **Likely changes.** Two or three read-only routes (lines by step, one line's departures by station, fullest stations); a core module for slots, steps and change; the tab's components and CSS; `ResultsTab` and the window's tab bar. The grid of a big line is thousands of squares: the architect should choose between a canvas (as the timelines use) and a table, with NFR-2 in mind.
- **Sending departures, not squares.** If the server sends each departure (station, time, aboard, places, left behind) and the browser makes the slots, then width, view and "fullest / all together" need no new request (AC-NFR-1.2), and later views (a load profile along the line, a download) can use the same answer.
- **Risks.** A whole-day read of `sim_trip_loads` for the list may be slow on big runs (the Lines tab already groups it by trip; the same grouping with one more step should do). Stations in order across branching stop patterns can mislead; the edge case above is the guard. Placeholder capacities make every percentage soft; FR-20 keeps saying so.
- **Not to over-build.** One line at a time; no saved settings beyond what the window keeps; no new colours elsewhere.
- **Later, if wanted.** Grids of two lines together; seats against standing once vehicle types carry it into results; a download; the same grid for platforms at a station.
- **Phasing.** 1: the core module and the grid for one line (the B1 question is answered here). 2: the list of lines. 3: the fullest stops.

## As built (4 Dec 2026)

Built on the branch `feature/how-full-chart` (decision D60 in `docs/architecture/system.md`). What differs from the text above, and what was not checked:

- **FR-9, in part** (I3): a trip that carried nobody all day is not in the results, so its squares are blank, not "empty".
- **FR-7**: a row is a station that some trip leaves. A station where every trip ends has no row; one where only some trips end has a row for the trips that go on.
- **FR-11, FR-12**: "every trip" is for one run. Choosing it while Both or Change is shown goes to this run alone, with a line saying why; choosing Both or Change goes back to 15-minute columns. Two runs' trips do not line up, and AC-FR-11.1 asks that Both's columns do.
- **FR-14**: the figures of a square are shown in a strip above the grid, not in a box beside the pointer. In "every trip" columns the strip gives the run shown only.
- **FR-17 to FR-19**: the list holds the 60 fullest stations. A bus stop is listed by itself, so the stops either side of a road, which share a name, can both be there. Clicking one folds the window to its title bar, as choosing people does, so the map can be seen.
- **FR-3**: "Fullest" and "left behind" follow the part of the day chosen, as the Lines tab does: a trip counts for the calls it makes in those hours.
- **The line picked** is the one the Lines tab has open: picking a line in either tab picks it in both.
- **NFR-1, met where measured**: on the whole-network run (59,014 trips) the list answered in 0.7 s and the stops in 0.5 s the first time; a line's departures in 0.3 s (the metro, 215 trips each way); the grid was on screen within a second of the click. **Not tried: a line of 1,000 trips**; the widest grid drawn was 215 columns. Columns narrow to 3 pixels before the canvas would pass the browser's limit.
- **NFR-2, in part**: the list, the switches and the grid work from the keyboard (arrow keys move square to square, Shift moves four across), and the strip is read out as it changes. **Not tried with a screen reader.** With Both shown, the arrow keys move in the top grid; the strip gives both runs either way.
- **NFR-3, in part**: the blues up to full pass a check of their lightness steps in both versions, and full, over and the darkest blue are told apart under the common kinds of colour blindness (worst pair 13.9 where 8 is asked). The change scale (blue to red through grey) was **not** put through the check.
- **NFR-4, met**: no migration, nothing stored.
- **Tests**: unit tests in `packages/core/src/how-full.test.ts` and `apps/web/src/sim/results/how-full.test.ts`; a fixture suite `apps/api/test/how-full.e2e.mjs` on two runs made by hand, as the fixture cannot run the simulator (`how-full-seed.mjs`); a browser check, `npm run test:how-full`. Looked at in a browser on two real runs (the Newcastle crowding check and the whole network). **Not run: `npm run test:ui`, `test:sim` and `test:e2e`** (the dev servers and the journey router were down). The owner's B1 run has not been looked at with it.
- **I1 stands**: the map's and trip diagrams' top step is still labelled "over 100%" and still takes vehicles at exactly 100%.

## As built, version 1.1 (4 Dec 2026)

Parts D and E, on the branch `feature/how-full-measures` (decision D61).

- **FR-22**: "people left behind" is shown for the network only, and only while the run's journeys are kept (not for an archived run): it is counted from people's journeys, which do not say on which line or at which stop. Everywhere, "times left behind" is the count.
- **FR-22, places used**: a trip that carried nobody all day is not in a run's results (I3), so "places used" is of the trips that carried someone, and reads higher than it is. The tile says so.
- **FR-25**: the two times are typed as clock times; an end before the start is taken as past midnight (23:00 to 01:00).
- **FR-27, most waiting**: across several platforms or stands it is the most it can have been: each one's fullest moment in a quarter of an hour is recorded, but not whether they fall together. It is shown only for the station as a whole.
- **FR-29**: columns are 15, 30 or 60 minutes; "every trip" is not offered, as the rows are lines.
- **A station is what the feed groups**: "Wynyard Station" (found on the real Sydney run) is one station; a bus stop is usually on its own, so the stands of an interchange may be listed apart.
- **NFR-1, missed for the network on a big run**: the network's measures took 4.7 s the first time on the whole-network run (59,014 trips) and 2.0 s on the Sydney run; after that the answer is kept. A line's took 0.3 s and a station's 0.3 to 0.8 s. The tiles load on their own, so the lists and grids do not wait for them.
- **Tests**: unit tests (`how-full-measures.test.ts`, `how-full.test.ts`); the fixture suite checks every sum against the rows, stretch by stretch, for the network, a line and a station in chosen hours; the browser check opens a station found by name in 07:00 to 09:00. Looked at in a browser on the real Newcastle run (Newcastle Interchange, 15:00 to 19:00). **Not checked: the owner's Wynyard case with a run of the B1 change; typing in the two time boxes (the check sets the times directly); Copy's effect on the clipboard; a screen reader. Not run: `npm run test:ui`, `test:sim`, `test:e2e`.**
