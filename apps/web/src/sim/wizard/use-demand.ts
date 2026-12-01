// The sets of journeys the Simulate wizard offers: the list, kept fresh while one is being made,
// and uploading or making up a new one.
import { useEffect, useState } from 'react';
import { getJson } from '../../shared/api-client.ts';
import { send, type DemandSet, type SimBox } from '../sim-api.ts';
import type { Choose } from './remembered.ts';

export function useDemand(args: {
  baselineId: number;
  /** The name of whoever is using the wizard, recorded on a set they add. */
  who: string;
  choose: Choose;
  setBusy: (busy: string | null) => void;
  setError: (error: string | null) => void;
}) {
  const { baselineId, who, choose, setBusy, setError } = args;
  const [demand, setDemand] = useState<DemandSet[]>([]);
  const [makeUp, setMakeUp] = useState({ journeys: '20000', seed: '1' });
  const [managing, setManaging] = useState(false);

  const loadDemand = () => getJson<DemandSet[]>('/api/demand').then(setDemand);
  useEffect(() => {
    void loadDemand();
  }, []);
  // A set that is still being made is asked after until it is ready.
  const making = demand.some((d) => d.state === 'generating' || d.state === 'checking');
  useEffect(() => {
    if (!making) return;
    const timer = setInterval(() => void loadDemand(), 1500);
    return () => clearInterval(timer);
  }, [making]);

  const upload = async (file: File) => {
    setBusy('Checking the file ...');
    setError(null);
    try {
      const made = await send<DemandSet>(
        'POST',
        `/api/demand?name=${encodeURIComponent(file.name.replace(/\.(csv|gz)+$/g, ''))}&madeBy=${encodeURIComponent(who)}`,
        file,
        { 'content-type': file.name.endsWith('.gz') ? 'application/gzip' : 'text/csv' },
      );
      await loadDemand();
      choose({ demandId: made.id });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  };
  /** Makes up a set of journeys, inside `box` when there is one. */
  const generate = async (box: SimBox | null) => {
    setError(null);
    try {
      const made = await send<DemandSet>('POST', '/api/demand/generate', {
        baselineId,
        journeys: Number(makeUp.journeys),
        seed: Number(makeUp.seed),
        madeBy: who || undefined,
        ...(box ? { area: box } : {}),
      });
      await loadDemand();
      choose({ demandId: made.id });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return { demand, loadDemand, makeUp, setMakeUp, managing, setManaging, upload, generate };
}

/** The sets of journeys and what can be done with them, as `useDemand` gives them. */
export type Demand = ReturnType<typeof useDemand>;
