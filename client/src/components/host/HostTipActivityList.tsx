import React from 'react';
import './HostTipActivityList.css';

export type HostTipActivityEntry = {
  id: string;
  playerName: string;
  playerId: string | null;
  amountCents: number | null;
  rail: string;
  status: string;
  createdAt: number;
  message: string;
};

export type HostTipNightProgress = {
  goalCents: number;
  raisedCents: number;
};

export type HostTipGrantTarget = {
  playerId: string;
  cardAllowance: number;
  cardCeiling: number;
  requestAllowance: number;
  requestCeiling: number;
  nightPass: boolean;
};

type HostTipActivityListProps = {
  entries: HostTipActivityEntry[];
  extrasEnabled?: boolean;
  resolveGrantTarget?: (entry: HostTipActivityEntry) => HostTipGrantTarget | null;
  onGrantExtra?: (playerId: string, action: 'card' | 'requests' | 'pass') => void;
  onMarkReceived?: (tipId: string) => void;
  markingTipId?: string | null;
};

const tipTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function tipKindLabel(entry: HostTipActivityEntry): string {
  if (entry.status === 'opened') {
    if (entry.rail === 'cashapp') return 'Opened Cash App';
    if (entry.rail === 'paypal') return 'Opened PayPal';
    if (entry.rail === 'other') return 'Opened tip link';
    return 'Opened Venmo';
  }
  if (entry.status === 'received') {
    if (entry.rail === 'cashapp') return 'Received via Cash App';
    if (entry.rail === 'paypal') return 'Received via PayPal';
    if (entry.rail === 'other') return 'Received via tip link';
    return 'Received via Venmo';
  }
  return 'Paid by card';
}

function tipAmountLabel(amountCents: number | null): string {
  if (amountCents == null || !Number.isFinite(amountCents) || amountCents <= 0) return '';
  return `$${(amountCents / 100).toFixed(2)}`;
}

export function tipCountsTowardNightGoal(entry: HostTipActivityEntry): boolean {
  return entry.status === 'completed' || entry.status === 'received';
}

export function normalizeHostTipActivityEntry(raw: unknown): HostTipActivityEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = o.id != null ? String(o.id).trim() : '';
  if (!id) return null;
  const amountCents = Number(o.amountCents);
  const createdAt = Number(o.createdAt);
  const playerName =
    typeof o.playerName === 'string' && o.playerName.trim() ? o.playerName.trim() : 'A player';
  const playerId = typeof o.playerId === 'string' && o.playerId.trim() ? o.playerId.trim() : null;
  const rail = typeof o.rail === 'string' && o.rail.trim() ? o.rail.trim() : 'stripe';
  const status = typeof o.status === 'string' && o.status.trim() ? o.status.trim() : 'completed';
  const message =
    typeof o.message === 'string' && o.message.trim()
      ? o.message.trim()
      : status === 'opened'
        ? `${playerName} opened a tip link`
        : `${playerName} tipped you`;
  return {
    id,
    playerName,
    playerId,
    amountCents: Number.isFinite(amountCents) && amountCents > 0 ? amountCents : null,
    rail,
    status,
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    message,
  };
}

export function mergeHostTipActivity(
  prev: HostTipActivityEntry[],
  incoming: HostTipActivityEntry | HostTipActivityEntry[],
): HostTipActivityEntry[] {
  const rows = Array.isArray(incoming) ? incoming : [incoming];
  const next = [...prev];
  const indexById = new Map(next.map((row, i) => [row.id, i]));
  for (const row of rows) {
    if (!row) continue;
    const existing = indexById.get(row.id);
    if (existing == null) {
      indexById.set(row.id, next.length);
      next.push(row);
      continue;
    }
    next[existing] = { ...next[existing], ...row };
  }
  next.sort((a, b) => b.createdAt - a.createdAt);
  return next.slice(0, 100);
}

export function HostTipNightGoalBar({ goalCents, raisedCents }: HostTipNightProgress) {
  if (!Number.isFinite(goalCents) || goalCents <= 0) return null;
  const raised = Math.max(0, Number(raisedCents) || 0);
  const pct = Math.min(100, Math.round((raised / goalCents) * 100));
  return (
    <div className="host-tip-night-goal">
      <div className="host-tip-night-goal__copy">
        <strong>Night tip goal</strong>
        <span>
          {tipAmountLabel(raised) || '$0.00'} of {tipAmountLabel(goalCents)}
        </span>
      </div>
      <div
        className="host-tip-night-goal__bar"
        role="progressbar"
        aria-label="Night tip goal"
        aria-valuemin={0}
        aria-valuemax={goalCents}
        aria-valuenow={Math.min(raised, goalCents)}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const HostTipActivityList: React.FC<HostTipActivityListProps> = ({
  entries,
  extrasEnabled = false,
  resolveGrantTarget,
  onGrantExtra,
  onMarkReceived,
  markingTipId = null,
}) => {
  if (entries.length === 0) {
    return <p className="host-tip-activity-list__empty">No tips or tip-app opens yet tonight.</p>;
  }

  return (
    <ol className="host-tip-activity-list" aria-label="Tips tonight, newest first">
      {entries.map((entry) => {
        const confirmed = tipCountsTowardNightGoal(entry);
        const target = confirmed && resolveGrantTarget ? resolveGrantTarget(entry) : null;
        return (
          <li key={entry.id} className="host-tip-activity-list__item">
            <div className="host-tip-activity-list__meta">
              <strong>{entry.playerName}</strong>
              <time dateTime={new Date(entry.createdAt).toISOString()}>
                {tipTime.format(entry.createdAt)}
              </time>
            </div>
            <p className="host-tip-activity-list__detail">
              <span>{tipKindLabel(entry)}</span>
              {tipAmountLabel(entry.amountCents) ? (
                <span className="host-tip-activity-list__amount">{tipAmountLabel(entry.amountCents)}</span>
              ) : null}
            </p>
            {entry.status === 'opened' && onMarkReceived ? (
              <div className="host-tip-activity-list__actions">
                <button
                  type="button"
                  className="host-tip-activity-list__btn"
                  disabled={markingTipId === entry.id}
                  onClick={() => onMarkReceived(entry.id)}
                >
                  {markingTipId === entry.id ? 'Saving…' : 'Got it'}
                </button>
              </div>
            ) : null}
            {confirmed && extrasEnabled ? (
              target && onGrantExtra ? (
                <div className="host-tip-activity-list__actions">
                  <button
                    type="button"
                    className="host-tip-activity-list__btn"
                    disabled={target.cardAllowance >= target.cardCeiling}
                    onClick={() => onGrantExtra(target.playerId, 'card')}
                  >
                    Give extra card
                  </button>
                  <button
                    type="button"
                    className="host-tip-activity-list__btn"
                    disabled={target.requestAllowance >= target.requestCeiling}
                    onClick={() => onGrantExtra(target.playerId, 'requests')}
                  >
                    Give extra requests
                  </button>
                  <button
                    type="button"
                    className="host-tip-activity-list__btn"
                    disabled={target.nightPass}
                    onClick={() => onGrantExtra(target.playerId, 'pass')}
                  >
                    Give night pass
                  </button>
                </div>
              ) : (
                <p className="host-tip-activity-list__hint">They are not in the room right now.</p>
              )
            ) : null}
          </li>
        );
      })}
    </ol>
  );
};

export default HostTipActivityList;
