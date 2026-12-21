import React from 'react';

export type HostFeatureFlagRow = {
  id: string;
  description: string;
  status: string;
  requested: boolean;
  active: boolean;
};

export type HostFeatureFlagView = {
  safeMode: { requested: boolean; active: boolean };
  flags: HostFeatureFlagRow[];
};

const FLAG_TITLES: Record<string, string> = {
  'tip-night': 'Tip thank-you',
  'virtual-players': 'Practice players',
};

export function readFeatureFlagView(raw: unknown): HostFeatureFlagView | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as { safeMode?: { requested?: unknown; active?: unknown }; flags?: unknown };
  if (!value.safeMode || !Array.isArray(value.flags)) return null;
  return {
    safeMode: {
      requested: value.safeMode.requested === true,
      active: value.safeMode.active === true,
    },
    flags: value.flags
      .filter((row): row is HostFeatureFlagRow => !!row && typeof (row as HostFeatureFlagRow).id === 'string')
      .map((row) => ({
        id: row.id,
        description: typeof row.description === 'string' ? row.description : '',
        status: typeof row.status === 'string' ? row.status : 'new',
        requested: row.requested === true,
        active: row.active === true,
      })),
  };
}

function appliesNextRound(requested: boolean, active: boolean): boolean {
  return requested !== active;
}

type HostLabsPanelProps = {
  view: HostFeatureFlagView | null;
  onFlag: (id: string, on: boolean) => void;
  onSafeMode: (on: boolean) => void;
};

const HostLabsPanel: React.FC<HostLabsPanelProps> = ({ view, onFlag, onSafeMode }) => {
  const safeRequested = view?.safeMode.requested === true;
  return (
    <section className="host-glass-panel host-settings-cockpit" aria-label="Labs">
      <div className="host-settings-cockpit__header">
        <h2 className="host-settings-cockpit__title">Labs</h2>
      </div>
      <p className="host-labs-lead">
        New features and safe mode. A change during a live round waits until the next round.
      </p>

      <div className="host-labs-row">
        <div className="host-labs-row__copy">
          <span className="host-labs-row__name">Safe mode</span>
          <span className="host-labs-row__detail">
            Use the original behavior for every experiment.
            {view && appliesNextRound(safeRequested, view.safeMode.active) ? ' Applies next round.' : ''}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          className={`host-labs-switch${safeRequested ? ' host-labs-switch--on' : ''}`}
          aria-checked={safeRequested}
          aria-label="Safe mode"
          disabled={!view}
          onClick={() => onSafeMode(!safeRequested)}
        >
          <span className="host-labs-switch__knob" />
        </button>
      </div>

      {view && view.flags.length === 0 ? (
        <p className="host-labs-empty">No experimental features right now.</p>
      ) : null}

      {view?.flags.map((flag) => (
        <div className="host-labs-row" key={flag.id}>
          <div className="host-labs-row__copy">
            <span className="host-labs-row__name">{FLAG_TITLES[flag.id] || flag.id}</span>
            <span className="host-labs-row__detail">
              {flag.description}
              {!safeRequested && appliesNextRound(flag.requested, flag.active) ? ' Applies next round.' : ''}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            className={`host-labs-switch${flag.requested ? ' host-labs-switch--on' : ''}`}
            aria-checked={flag.requested}
            aria-label={FLAG_TITLES[flag.id] || flag.id}
            onClick={() => onFlag(flag.id, !flag.requested)}
          >
            <span className="host-labs-switch__knob" />
          </button>
        </div>
      ))}
    </section>
  );
};

export default HostLabsPanel;
