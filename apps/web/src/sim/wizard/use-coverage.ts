// What the Simulate wizard's last step warns about: how much of the journey data the run would
// cover, and the stops in it that the day's timetable does not have.
import { useEffect, useMemo, useState } from 'react';
import { getJson } from '../../shared/api-client.ts';
import type { Coverage, DemandSet, SimBox, SimRun } from '../sim-api.ts';

/** How many journey ends are inside the run's area and at stops with a service. */
export function useCoverage(args: {
  kind: 'bau' | 'scenario';
  chosenDemand: DemandSet | null;
  bau: SimRun | null;
  box: SimBox | null;
  walkMetres: number;
  scenarioId: number | null;
  baselineId: number;
}): Coverage | null {
  const { kind, chosenDemand, bau, box, walkMetres, scenarioId, baselineId } = args;
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const coverageUrl = useMemo(() => {
    const set = kind === 'bau' ? chosenDemand?.id : bau?.demandSetId;
    if (!set) return null;
    const area = kind === 'bau' ? box : (bau?.area ?? null);
    const walk = kind === 'bau' ? walkMetres : Number(bau?.settings.walkMetres ?? 500);
    return `/api/demand/${set}/coverage?baseline=${baselineId}&walk=${walk}${kind === 'scenario' && scenarioId !== null ? `&s=${scenarioId}` : ''}${
      area ? `&south=${area.south}&west=${area.west}&north=${area.north}&east=${area.east}` : ''
    }`;
  }, [
    kind,
    chosenDemand?.id,
    bau?.id,
    box?.south,
    box?.west,
    box?.north,
    box?.east,
    walkMetres,
    scenarioId,
    baselineId,
  ]);
  useEffect(() => {
    setCoverage(null);
    if (coverageUrl) getJson<Coverage>(coverageUrl).then(setCoverage, () => {});
  }, [coverageUrl]);
  return coverage;
}

/** The stops of a BAU run's journeys that are not in the day's timetable. */
export function useUnknownStops(args: {
  kind: 'bau' | 'scenario';
  chosenDemand: DemandSet | null;
  baselineId: number;
}): DemandSet['unknownStops'] | null {
  const { kind, chosenDemand, baselineId } = args;
  const [unknown, setUnknown] = useState<DemandSet['unknownStops'] | null>(null);
  useEffect(() => {
    setUnknown(null);
    if (kind === 'bau' && chosenDemand) {
      getJson<DemandSet>(`/api/demand/${chosenDemand.id}?baseline=${baselineId}`).then(
        (d) => setUnknown(d.unknownStops ?? null),
        () => {},
      );
    }
  }, [kind, chosenDemand?.id, baselineId]);
  return unknown;
}
