import React from 'react';
import './HostTipActivityList.css';

export type HostTipActivityEntry = {
  id: string;
  playerName: string;
  amountCents: number | null;
  rail: string;
  status: string;
  createdAt: number;
  message: string;
};

type HostTipActivityListProps = {
  entries: HostTipActivityEntry[];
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
  return 'Paid by card';
}

function tipAmountLabel(amountCents: number | null): string {
  if (amountCents == null || !Number.isFinite(amountCents) || amountCents <= 0) return '';
  return `$${(amountCents / 100).toFixed(2)}`;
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
  const seen = new Set(prev.map((row) => row.id));
  const next = [...prev];
  for (const row of rows) {
    if (!row || seen.has(row.id)) continue;
    seen.add(row.id);
    next.push(row);
  }
  next.sort((a, b) => b.createdAt - a.createdAt);
  return next.slice(0, 100);
}

const HostTipActivityList: React.FC<HostTipActivityListProps> = ({ entries }) => {
  if (entries.length === 0) {
    return <p className="host-tip-activity-list__empty">No tips or tip-app opens yet tonight.</p>;
  }

  return (
    <ol className="host-tip-activity-list" aria-label="Tips tonight, newest first">
      {entries.map((entry) => (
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
        </li>
      ))}
    </ol>
  );
};

export default HostTipActivityList;
