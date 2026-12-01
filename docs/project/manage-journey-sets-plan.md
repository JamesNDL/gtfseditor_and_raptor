# Manage sets of journeys

One ticket, asked for by the owner on 1 Dec 2026 and agreed in a short set of questions, without a BRD: the change is small.

## Why

Every upload and every made-up set adds a line to "Who is travelling" in the Simulate wizard. Nothing on screen could take one away or tell two of the same name apart, so the list only grew.

## MJ-1: Rename and delete sets of journeys from the wizard

Status: **In review** (light review: the owner's own check). Branch `feature/manage-journey-sets`.

What was agreed:

1. "Manage" beside the drop-down opens a list of every set, newest first. Each row shows the name, the journeys, whether it was made up or uploaded, when and by whom, and how many runs were made from it.
2. "Rename" on a row changes the set's name. An empty name is refused.
3. "Delete" on a row removes the set and its file for good, after asking. If runs were made from it, the question says how many; they keep their results and show "journeys removed", as before.
4. The drop-down names each set with when it was added and by whom.
5. Not asked for, so not built: hiding a set without deleting it, and downloading its CSV from the list.

Decided while building:

- The time of day is shown as well as the date. The owner's own sets showed why: two of the same name made on one day by one person still looked the same with the date alone.
- A set that is still being made cannot be deleted from the list; the router is writing its file.
- Deleting always sends `force=true`, because the list has already asked and said how many runs there are.
- The rename route is in its own file, `apps/api/src/sim/demand-rename.ts`: `sim.ts` is far over the length limit already.

Where it is: `apps/web/src/sim/wizard/JourneySets.tsx` (the list), `demand-label.ts` (the wording, unit-tested), `SimWizard.tsx` (the button and the drop-down), `apps/api/src/sim/demand-rename.ts` (`PATCH /api/demand/:id`).

Tests: `npm test`, `npm run typecheck`, `npm run lint` (no new warnings) and `npm run format:check` pass. A throwaway set, added straight to the dev database, was renamed and then deleted through the wizard in a headless browser: the list and the drop-down followed both times. The rename route's refusals (empty name, unknown set) were tried on the dev API.

Not checked:

- The new steps in `apps/api/test/sim.e2e.mjs` (rename through the API) and `apps/web/test/ui-smoke.mjs` (rename from "Manage") have not been run: both need the journey router, which was not started on this machine.
- Deleting a set that runs were made from was not tried through the screen (the throwaway set had none); its wording is unit-tested and the API side is as it was.
