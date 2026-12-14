import React, { useMemo, useState } from 'react';
import type { CleanEditProposal } from '../../utils/cleanEditSwaps';

type CleanEditReviewProps = {
  proposals: CleanEditProposal[];
  roundLabel: string;
  rateLimited: boolean;
  busy: boolean;
  onCancel: () => void;
  onUse: (selected: CleanEditProposal[]) => void;
};

const CleanEditReview: React.FC<CleanEditReviewProps> = ({
  proposals,
  roundLabel,
  rateLimited,
  busy,
  onCancel,
  onUse,
}) => {
  const choosable = proposals.filter((row) => row.confidence !== 'none' && row.match);
  const missing = proposals.filter((row) => row.confidence === 'none');
  const initial = useMemo(
    () => new Set(choosable.filter((row) => row.confidence === 'high').map((row) => row.fromId)),
    [choosable],
  );
  const [checked, setChecked] = useState<Set<string>>(initial);

  const toggle = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clean-edit-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(4, 6, 16, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: 'min(640px, 100%)',
          maxHeight: 'min(80vh, 720px)',
          overflow: 'auto',
          background: '#161226',
          color: '#f4f0ff',
          borderRadius: 16,
          padding: 20,
          boxShadow: '0 18px 60px rgba(0,0,0,0.45)',
        }}
      >
        <h2 id="clean-edit-title" style={{ margin: '0 0 8px', fontSize: 22 }}>
          Clean recordings
        </h2>
        <p style={{ margin: '0 0 14px', lineHeight: 1.4 }}>
          {roundLabel ? `Checking ${roundLabel}. ` : ''}
          Checked songs replace the explicit version in this round. The card keeps the song name. The
          speaker plays the clean recording.
        </p>
        {choosable.length === 0 ? (
          <p>No clean recording turned up for the explicit songs in this round.</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {choosable.map((row) => (
              <li key={row.fromId}>
                <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minHeight: 44 }}>
                  <input
                    type="checkbox"
                    checked={checked.has(row.fromId)}
                    onChange={() => toggle(row.fromId)}
                    style={{ width: 22, height: 22, marginTop: 2 }}
                  />
                  <span>
                    <strong>
                      {row.fromName}
                      {row.fromArtist ? ` — ${row.fromArtist}` : ''}
                    </strong>
                    <span style={{ display: 'block', opacity: 0.8, fontSize: 14 }}>
                      {row.confidence === 'high' ? 'Solid match' : 'Check this one'}
                      {row.match ? ` · ${row.match.name}` : ''}
                      {row.source === 'pool' ? ' · already in this round' : ''}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {missing.length > 0 ? (
          <p style={{ marginTop: 14, opacity: 0.85 }}>
            Left as they are: {missing.map((row) => row.fromName).filter(Boolean).join(', ')}
            {rateLimited ? ' Spotify asked us to slow down, so some songs were not checked.' : ''}
          </p>
        ) : null}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" onClick={onCancel} disabled={busy} style={{ minHeight: 44, minWidth: 88 }}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || checked.size === 0}
            style={{ minHeight: 44, minWidth: 140 }}
            onClick={() => onUse(choosable.filter((row) => checked.has(row.fromId)))}
          >
            {busy ? 'Updating the round…' : `Use ${checked.size} selected`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CleanEditReview;
