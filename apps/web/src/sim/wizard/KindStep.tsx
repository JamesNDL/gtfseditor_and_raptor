// The Simulate wizard's first step: the published timetable, or the scenario on screen.

export function KindStep({
  kind,
  setKind,
  scenarioId,
  scenarioName,
}: {
  kind: 'bau' | 'scenario';
  setKind: (kind: 'bau' | 'scenario') => void;
  scenarioId: number | null;
  scenarioName: string | null;
}) {
  return (
    <div className="sim-choices">
      <label className={`sim-choice${kind === 'bau' ? ' on' : ''}`}>
        <input type="radio" name="kind" checked={kind === 'bau'} onChange={() => setKind('bau')} />
        <div>
          <strong>The published timetable (BAU)</strong>
          <div className="muted small">
            Everyone travels between the stops in the journey data. Made once and kept: scenario
            runs are measured against it.
          </div>
        </div>
      </label>
      <label
        className={`sim-choice${kind === 'scenario' ? ' on' : ''}${scenarioId === null ? ' off' : ''}`}
      >
        <input
          type="radio"
          name="kind"
          checked={kind === 'scenario'}
          disabled={scenarioId === null}
          onChange={() => setKind('scenario')}
        />
        <div>
          <strong>The scenario on screen{scenarioName ? `: ${scenarioName}` : ''}</strong>
          <div className="muted small">
            {scenarioId === null
              ? 'Open a scenario first.'
              : 'The same people, sent through the scenario and compared with a BAU run you pick.'}
          </div>
        </div>
      </label>
    </div>
  );
}
