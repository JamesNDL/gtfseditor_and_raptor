// Asking the server to start the run the Simulate wizard has set up.
import { send, type DemandSet, type SimRun } from '../sim-api.ts';
import type { Remembered } from './remembered.ts';

/** Starts a BAU run of the chosen journeys, or a run of the scenario against the chosen BAU run. */
export function startRun(args: {
  kind: 'bau' | 'scenario';
  name: string;
  madeBy: string | undefined;
  baselineId: number;
  scenarioId: number | null;
  chosenDemand: DemandSet | null;
  bau: SimRun | null;
  folderId: number | null;
  c: Remembered;
}): Promise<SimRun> {
  const { kind, baselineId, scenarioId, chosenDemand, bau, folderId, c } = args;
  const common = { name: args.name, madeBy: args.madeBy };
  return kind === 'bau'
    ? send<SimRun>('POST', '/api/sim-runs', {
        ...common,
        baselineId,
        demandSetId: chosenDemand!.id,
        folderId,
        ...(c.area === 'all'
          ? {}
          : typeof c.area === 'number'
            ? { areaId: c.area }
            : { area: c.box }),
        settings: {
          walkMetres: c.walkMetres,
          changePenaltySecs: c.changeMin * 60,
          schoolBuses: c.schoolBuses,
          shareOneIn: c.share,
          capacity: c.capacity,
        },
      })
    : send<SimRun>('POST', `/api/sim-runs?s=${scenarioId}`, {
        ...common,
        bauRunId: bau!.id,
        settings: {
          switchThresholdSecs: c.thresholdMin * 60,
          giveUpSecs: c.giveUpMin === null ? null : c.giveUpMin * 60,
          capacity: c.capacity,
        },
      });
}
