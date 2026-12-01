// The wizard that sets up a simulation: four short steps, each with a sensible choice already
// made. Nothing starts until the last step. See docs/simulator-plan.md, section 7.1.
// This file holds the frame and what the steps share; each step is in a file of its own.
import { useEffect, useRef, useState } from 'react';
import { getJson } from '../../shared/api-client.ts';
import { useStore } from '../../app/store.ts';
import { follow } from '../SimPanel.tsx';
import { madeBy, refreshRuns, type SimArea, type SimBox, type SimFolder } from '../sim-api.ts';
import { AreaChoice } from './AreaChoice.tsx';
import { CheckStep } from './CheckStep.tsx';
import { CompareStep } from './CompareStep.tsx';
import { JourneysChoice } from './JourneysChoice.tsx';
import { KindStep } from './KindStep.tsx';
import { remember, remembered, type Remembered } from './remembered.ts';
import { startRun } from './start-run.ts';
import { BauTravel, ScenarioTravel } from './TravelStep.tsx';
import { useCoverage, useUnknownStops } from './use-coverage.ts';
import { useDemand } from './use-demand.ts';
import './wizard.css';

const STEPS = ['What to simulate', 'Who and where', 'How people travel', 'Check and run'];

export function SimWizard() {
  const open = useStore((s) => s.simScreen === 'wizard');
  const drawing = useStore((s) => s.simDrawing);
  if (!open) return null;
  // While a box is being dragged on the map the wizard steps aside, and comes back as it was.
  return (
    <div className="fleet-backdrop" style={drawing ? { display: 'none' } : undefined}>
      <Wizard />
    </div>
  );
}

function Wizard() {
  const baselineId = useStore((s) => s.baselineId)!;
  const scenarioId = useStore((s) => s.scenarioId);
  const scenarioName = useStore(
    (s) => s.scenarios.find((x) => x.id === s.scenarioId)?.name ?? null,
  );
  const runs = useStore((s) => s.simRuns);
  const drawnBox = useStore((s) => s.simBox);
  const set = useStore((s) => s.set);

  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<'bau' | 'scenario'>(scenarioId !== null ? 'scenario' : 'bau');
  const [c, setC] = useState<Remembered>(remembered);
  const choose = (patch: Partial<Remembered>) => setC((now) => ({ ...now, ...patch }));
  const [areas, setAreas] = useState<SimArea[]>([]);
  const [folders, setFolders] = useState<SimFolder[]>([]);
  const [routerUp, setRouterUp] = useState<{ router: boolean; message?: string } | null>(null);
  const [name, setName] = useState('');
  const [who, setWho] = useState(madeBy.get());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [areaName, setAreaName] = useState('');

  const close = () => set({ simScreen: null, simBox: null, simDrawing: false });
  const sets = useDemand({ baselineId, who, choose, setBusy, setError });
  const { demand } = sets;
  useEffect(() => {
    void getJson<SimArea[]>('/api/sim-areas').then(setAreas);
    void getJson<SimFolder[]>('/api/sim-folders').then(setFolders);
    void getJson<{ router: boolean; message?: string }>('/api/sim/status').then(setRouterUp);
    void refreshRuns();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === 'Escape' && !useStore.getState().simDrawing && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ready = demand.filter((d) => d.state === 'ready');
  const chosenDemand = ready.find((d) => d.id === c.demandId) ?? null;
  const box: SimBox | null =
    c.area === 'all'
      ? null
      : c.area === 'box'
        ? c.box
        : (areas.find((a) => a.id === c.area) ?? null);
  // BAU runs a scenario run may be measured against: finished, of this day, still in date.
  const bauRuns = runs.filter(
    (r) => r.kind === 'bau' && !r.plansRunId && r.state === 'done' && !r.outOfDate,
  );
  const bau = bauRuns.find((r) => r.id === c.bauRunId) ?? bauRuns[0] ?? null;

  // A box dragged on the map comes back through the store, when the dragging ends.
  const drawing = useStore((s) => s.simDrawing);
  const wasDrawing = useRef(false);
  useEffect(() => {
    if (wasDrawing.current && !drawing && drawnBox) choose({ area: 'box', box: drawnBox });
    wasDrawing.current = drawing;
  }, [drawing]);
  // The box in use is shown on the map behind the wizard.
  useEffect(() => {
    set({ simBox: kind === 'bau' ? box : (bau?.area ?? null) });
  }, [kind, box?.south, box?.west, box?.north, box?.east, bau?.id]);

  // What the last step warns about.
  const coverage = useCoverage({
    kind,
    chosenDemand,
    bau,
    box,
    walkMetres: c.walkMetres,
    scenarioId,
    baselineId,
  });
  const unknown = useUnknownStops({ kind, chosenDemand, baselineId });

  const suggested =
    kind === 'bau'
      ? box
        ? `BAU bounded ${box.name ?? 'to a box'}`
        : 'BAU, whole network'
      : `${scenarioName ?? 'Scenario'} against ${bau?.name ?? 'a BAU run'}`;
  const folderId = kind === 'scenario' ? (bau?.folderId ?? null) : c.folderId;
  const rates = runs
    .map((r) => r.planRate)
    .filter((n): n is number => typeof n === 'number' && n > 0);
  const insideShare =
    coverage && coverage.journeyEnds ? coverage.endsInside / coverage.journeyEnds : 1;
  const journeys =
    kind === 'bau'
      ? Math.round(((chosenDemand?.rows ?? 0) / c.share) * insideShare)
      : bau?.people
        ? bau.people.ok + bau.people.noJourney + bau.people.gaveUp + bau.people.stranded
        : 0;
  const canGo = [
    true,
    kind === 'bau' ? chosenDemand !== null && (c.area !== 'box' || c.box !== null) : bau !== null,
    true,
    routerUp?.router === true,
  ][step];

  const run = async () => {
    setBusy('Starting ...');
    setError(null);
    madeBy.set(who);
    remember(kind === 'scenario' ? { ...c, bauRunId: bau?.id ?? null } : c);
    try {
      const made = await startRun({
        kind,
        name: name.trim() || suggested,
        madeBy: who.trim() || undefined,
        baselineId,
        scenarioId,
        chosenDemand,
        bau,
        folderId,
        c,
      });
      follow.add(made.id);
      await refreshRuns();
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  };

  return (
    <section className="panel fleet sim-wizard" aria-label="New simulation">
      <header className="fleet-header">
        <div>
          <h2>New simulation</h2>
          <ol className="sim-steps">
            {STEPS.map((title, i) => (
              <li key={title} className={i === step ? 'on' : i < step ? 'done' : ''}>
                {i + 1}. {title}
              </li>
            ))}
          </ol>
        </div>
        <button className="icon-button" onClick={close} aria-label="Close">
          ✕
        </button>
      </header>

      <div className="fleet-scroll sim-step">
        {step === 0 && (
          <KindStep
            kind={kind}
            setKind={setKind}
            scenarioId={scenarioId}
            scenarioName={scenarioName}
          />
        )}
        {step === 1 && kind === 'bau' && (
          <>
            <JourneysChoice
              sets={sets}
              chosenDemand={chosenDemand}
              choose={choose}
              box={box}
              busy={busy}
            />
            <AreaChoice
              c={c}
              choose={choose}
              areas={areas}
              setAreas={setAreas}
              areaName={areaName}
              setAreaName={setAreaName}
              setError={setError}
              box={box}
              coverage={coverage}
              chosenDemand={chosenDemand}
              insideShare={insideShare}
            />
          </>
        )}
        {step === 1 && kind === 'scenario' && (
          <CompareStep bauRuns={bauRuns} bau={bau} choose={choose} setKind={setKind} />
        )}
        {step === 2 && kind === 'bau' && <BauTravel c={c} choose={choose} />}
        {step === 2 && kind === 'scenario' && <ScenarioTravel c={c} choose={choose} />}
        {step === 3 && (
          <CheckStep
            kind={kind}
            c={c}
            choose={choose}
            name={name}
            setName={setName}
            suggested={suggested}
            who={who}
            setWho={setWho}
            folders={folders}
            folderId={folderId}
            journeys={journeys}
            box={box}
            coverage={coverage}
            insideShare={insideShare}
            rates={rates}
            routerUp={routerUp}
            unknown={unknown}
          />
        )}
        {error && <p className="error-text small">{error}</p>}
      </div>

      <footer className="fleet-footer sim-footer">
        <button className="button" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </button>
        <span className="grow" />
        {step < 3 ? (
          <button className="button on" disabled={!canGo} onClick={() => setStep(step + 1)}>
            Next
          </button>
        ) : (
          <button
            className="button on"
            disabled={!canGo || busy !== null}
            onClick={() => void run()}
          >
            {busy ?? 'Run the simulation'}
          </button>
        )}
      </footer>
    </section>
  );
}
