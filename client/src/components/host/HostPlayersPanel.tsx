import React, { useState } from 'react';
import { Users, QrCode, Copy } from 'lucide-react';
import PlayerAvatar from '../PlayerAvatar';

export type HostPlayerRosterRow = {
  playerId: string;
  playerName: string;
  inPerson: boolean;
  isVirtual?: boolean;
  avatar?: string;
};

type HostPlayersPanelProps = {
  roomId: string;
  playerCardsCount: number;
  roster: HostPlayerRosterRow[];
  onOpenPlayerCards: () => void;
  onCopyJoinLink: () => void;
  onAddVirtualPlayers: (count: number) => void;
  onRemoveVirtualPlayers: () => void;
  practicePlayersOn: boolean;
};

const HostPlayersPanel: React.FC<HostPlayersPanelProps> = ({
  roomId,
  playerCardsCount,
  roster,
  onOpenPlayerCards,
  onCopyJoinLink,
  onAddVirtualPlayers,
  onRemoveVirtualPlayers,
  practicePlayersOn,
}) => {
  const [virtualCountToAdd, setVirtualCountToAdd] = useState(8);
  const virtualCount = roster.filter((player) => player.isVirtual).length;
  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${encodeURIComponent(roomId)}`
      : '';
  const qrSrc = joinUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(joinUrl)}`
    : '';

  return (
    <div className="host-players-workspace">
      <section className="host-glass-panel host-players-workspace__join">
        <h2 className="host-players-workspace__title">
          <QrCode className="host-players-workspace__title-icon" aria-hidden />
          Join room
        </h2>
        <div className="host-players-workspace__join-grid">
          {qrSrc ? (
            <img className="host-players-workspace__qr" src={qrSrc} alt="" width={160} height={160} />
          ) : null}
          <div className="host-players-workspace__urls">
            <p className="host-players-workspace__url-label">Player join</p>
            <code className="host-players-workspace__url">{joinUrl || '—'}</code>
            <button type="button" className="btn-secondary" onClick={onCopyJoinLink}>
              <Copy className="w-4 h-4" aria-hidden />
              Copy join link
            </button>
          </div>
        </div>
      </section>

      <section className="host-glass-panel host-players-workspace__roster">
        <div className="host-players-workspace__roster-head">
          <h2 className="host-players-workspace__title">
            <Users className="host-players-workspace__title-icon" aria-hidden />
            Roster
          </h2>
          {playerCardsCount > 0 ? (
            <button type="button" className="btn-primary host-r4-btn-primary" onClick={onOpenPlayerCards}>
              Player cards ({playerCardsCount})
            </button>
          ) : null}
        </div>
        {roster.length === 0 ? (
          <p className="host-players-workspace__empty">No players joined yet.</p>
        ) : (
          <ul className="host-players-workspace__list">
            {roster.map((p) => (
              <li key={p.playerId} className="host-players-workspace__row">
                <span
                  className="host-players-workspace__name"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}
                >
                  <PlayerAvatar avatar={p.avatar} name={p.playerName} size="sm" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.playerName}</span>
                </span>
                {p.isVirtual ? (
                  <span className="host-players-workspace__badge host-players-workspace__badge--virtual">
                    Virtual
                  </span>
                ) : p.inPerson ? (
                  <span className="host-players-workspace__badge host-players-workspace__badge--in-person">
                    In person
                  </span>
                ) : (
                  <span className="host-players-workspace__badge host-players-workspace__badge--online">
                    Online
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {practicePlayersOn || virtualCount > 0 ? (
      <section className="host-glass-panel host-players-workspace__virtual">
        <h2 className="host-players-workspace__title">Practice players</h2>
        <p className="host-players-workspace__virtual-copy">
          {practicePlayersOn
            ? 'These players have no phones. They get cards, mark songs this room has already called, and call bingo once.'
            : 'These practice players finish this round. They leave when the next round starts.'}
        </p>
        <div className="host-players-workspace__virtual-actions">
          <label className="host-players-workspace__virtual-count">
            How many
            <input
              type="number"
              min={1}
              max={24}
              inputMode="numeric"
              aria-label="How many virtual players to add"
              value={virtualCountToAdd}
              onChange={(event) => {
                const next = Math.round(Number(event.target.value));
                if (!Number.isFinite(next)) return;
                setVirtualCountToAdd(Math.min(24, Math.max(1, next)));
              }}
            />
          </label>
          <button
            type="button"
            className="btn-secondary"
            disabled={!practicePlayersOn}
            onClick={() => onAddVirtualPlayers(virtualCountToAdd)}
          >
            Add virtual players
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={onRemoveVirtualPlayers}
            disabled={virtualCount === 0}
          >
            Remove virtual players{virtualCount > 0 ? ` (${virtualCount})` : ''}
          </button>
        </div>
      </section>
      ) : null}
    </div>
  );
};

export default HostPlayersPanel;
