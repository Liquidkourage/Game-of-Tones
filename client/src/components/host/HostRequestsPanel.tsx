import React, { useEffect, useState } from 'react';
import { Inbox, Trash2 } from 'lucide-react';
import PlayerAvatar from '../PlayerAvatar';

export type HostSongRequestRow = {
  id: string;
  playerName: string;
  avatar?: string;
  title: string;
  artist: string;
  submittedAt: number;
  status: 'pending' | 'approved' | 'rejected';
  resolvedSong?: { id: string; name: string; artist: string };
  fromHost?: boolean;
};

export type HostRequestTrackPicker = {
  requestId: string;
  tracks: Array<{
    id: string;
    name: string;
    artist: string;
    duration_ms?: number;
    explicit?: boolean;
    albumId?: string;
  }>;
};

export type HostRequestSearchQuery = {
  title: string;
  artist: string;
};

type HostRequestsPanelProps = {
  requests: HostSongRequestRow[];
  /** Unique resolved Spotify tracks in the virtual Requests pool. */
  poolTrackCount: number;
  /** Count of approved request rows (can exceed pool when duplicates). */
  approvalCount: number;
  pendingCount: number;
  busyRequestId: string | null;
  /** True while Spotify search is in flight for this request id. */
  searchingRequestId: string | null;
  trackPicker: HostRequestTrackPicker | null;
  maxSongRequestsPerPlayer: number;
  /** Live round — mid-show approvals do not enter the current call pool. */
  isLiveRound: boolean;
  onMaxSongRequestsPerPlayerChange: (next: number) => void;
  onHostAddRequest: (title: string, artist: string) => void | Promise<void>;
  onModerate: (
    request: HostSongRequestRow,
    status: 'approved' | 'rejected',
    searchQuery?: HostRequestSearchQuery,
  ) => void;
  onConfirmTrack: (
    request: HostSongRequestRow,
    track: {
      id: string;
      name: string;
      artist: string;
      duration_ms?: number;
      explicit?: boolean;
      albumId?: string;
    },
  ) => void;
  onCancelTrackPicker: () => void;
  onSearchAgain: (request: HostSongRequestRow, searchQuery: HostRequestSearchQuery) => void;
  onReopen: (request: HostSongRequestRow) => void;
  onRemove: (request: HostSongRequestRow) => void;
  onClearAll: () => void;
  onGoToRounds: () => void;
};

type MatchDraft = { title: string; artist: string };

const HostRequestsPanel: React.FC<HostRequestsPanelProps> = ({
  requests,
  poolTrackCount,
  approvalCount,
  pendingCount,
  busyRequestId,
  searchingRequestId,
  trackPicker,
  maxSongRequestsPerPlayer,
  isLiveRound,
  onMaxSongRequestsPerPlayerChange,
  onHostAddRequest,
  onModerate,
  onConfirmTrack,
  onCancelTrackPicker,
  onSearchAgain,
  onReopen,
  onRemove,
  onClearAll,
  onGoToRounds,
}) => {
  /** Queue only shows items that still need Approve / Reject. */
  const actionable = requests.filter((r) => r.status === 'pending').reverse();
  const done = requests
    .filter((r) => r.status === 'approved' || r.status === 'rejected')
    .slice()
    .reverse();
  const [hostTitle, setHostTitle] = useState('');
  const [hostArtist, setHostArtist] = useState('');
  const [hostAddBusy, setHostAddBusy] = useState(false);
  const [matchDrafts, setMatchDrafts] = useState<Record<string, MatchDraft>>({});

  useEffect(() => {
    setMatchDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const r of requests) {
        if (r.status !== 'pending') {
          if (next[r.id]) {
            delete next[r.id];
            changed = true;
          }
          continue;
        }
        if (!next[r.id]) {
          next[r.id] = { title: r.title, artist: r.artist || '' };
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!requests.some((r) => r.id === id && r.status === 'pending')) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [requests]);

  const draftFor = (request: HostSongRequestRow): MatchDraft =>
    matchDrafts[request.id] || { title: request.title, artist: request.artist || '' };

  const setDraft = (requestId: string, patch: Partial<MatchDraft>) => {
    setMatchDrafts((prev) => {
      const base = prev[requestId] || { title: '', artist: '' };
      return { ...prev, [requestId]: { ...base, ...patch } };
    });
  };

  const submitHostRequest = async () => {
    const title = hostTitle.trim();
    if (!title || hostAddBusy) return;
    setHostAddBusy(true);
    try {
      await onHostAddRequest(title, hostArtist.trim());
      setHostTitle('');
      setHostArtist('');
    } finally {
      setHostAddBusy(false);
    }
  };

  return (
    <div className="host-requests-workspace">
      <section className="host-glass-panel host-requests-workspace__summary">
        <div className="host-requests-workspace__head">
          <h2 className="host-requests-workspace__title">
            <Inbox className="host-requests-workspace__title-icon" aria-hidden />
            Song requests
          </h2>
          {requests.length > 0 ? (
            <button type="button" className="btn-secondary" onClick={onClearAll}>
              Clear all
            </button>
          ) : null}
        </div>
        <p className="host-requests-workspace__blurb">
          Pending items are in the queue. Approve matches a Spotify track into the virtual Requests
          pool — assign that pool on the Rounds tab for a Requests round.
          {isLiveRound ? (
            <>
              {' '}
              <strong>
                Live round: approvals wait for the next Requests round — they do not enter the current
                call pool.
              </strong>
            </>
          ) : (
            <> During a live round, approvals wait for the next Requests round; they do not enter the current call pool.</>
          )}
        </p>
        <p className="host-requests-workspace__blurb host-requests-workspace__blurb--hints">
          <strong>Reject</strong> keeps history and frees the player&apos;s slot · <strong>Remove</strong>{' '}
          deletes the row · <strong>Clear all</strong> empties the queue and Requests pool
        </p>
        <div className="host-requests-workspace__stats">
          <span>
            <strong>{poolTrackCount}</strong> in Requests pool
          </span>
          <span>
            <strong>{approvalCount}</strong> approval{approvalCount === 1 ? '' : 's'}
          </span>
          <span>
            <strong>{pendingCount}</strong> pending
          </span>
          <label className="host-requests-workspace__cap">
            Per-player limit
            <input
              type="number"
              min={1}
              max={20}
              value={maxSongRequestsPerPlayer}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (!Number.isFinite(n)) return;
                onMaxSongRequestsPerPlayerChange(Math.min(20, Math.max(1, n)));
              }}
            />
          </label>
          <button type="button" className="host-requests-workspace__link" onClick={onGoToRounds}>
            Open Rounds →
          </button>
        </div>
      </section>

      <section className="host-glass-panel host-requests-workspace__host-add" aria-label="Add a request as host">
        <h3 className="host-requests-workspace__subtitle">Add a request</h3>
        <p className="host-requests-workspace__blurb">
          Drop a title into the queue yourself (same moderation flow as player submissions).
        </p>
        <div className="host-requests-workspace__host-add-row">
          <input
            type="text"
            placeholder="Song title"
            value={hostTitle}
            onChange={(e) => setHostTitle(e.target.value)}
            maxLength={120}
          />
          <input
            type="text"
            placeholder="Artist (optional)"
            value={hostArtist}
            onChange={(e) => setHostArtist(e.target.value)}
            maxLength={120}
          />
          <button
            type="button"
            className="host-playlist-quick-add"
            disabled={!hostTitle.trim() || hostAddBusy}
            onClick={() => void submitHostRequest()}
          >
            {hostAddBusy ? 'Adding…' : 'Add to queue'}
          </button>
        </div>
      </section>

      <section className="host-glass-panel host-requests-workspace__queue" aria-label="Requests needing action">
        {actionable.length === 0 ? (
          <p className="host-requests-workspace__empty">
            Nothing waiting. Pool and approval counts are above; new player (or host) submissions appear
            here.
          </p>
        ) : (
          <ul className="host-requests-workspace__list">
            {actionable.map((request) => {
              const draft = draftFor(request);
              const busy = busyRequestId === request.id;
              const searching = searchingRequestId === request.id;
              return (
                <li key={request.id} className="host-requests-workspace__row">
                  <div className="host-requests-workspace__meta">
                    <strong>{request.title}</strong>
                    {request.artist ? <span>— {request.artist}</span> : null}
                    <span
                      className="host-requests-workspace__from"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      from <PlayerAvatar avatar={request.avatar} name={request.playerName} size="sm" />
                      {request.playerName}
                      {request.fromHost ? ' (host)' : ''}
                    </span>
                  </div>
                  <div className="host-requests-workspace__match-edit" aria-label="Spotify match query">
                    <label>
                      <span>Match title</span>
                      <input
                        type="text"
                        value={draft.title}
                        maxLength={120}
                        disabled={busy}
                        onChange={(e) => setDraft(request.id, { title: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>Match artist</span>
                      <input
                        type="text"
                        value={draft.artist}
                        maxLength={120}
                        disabled={busy}
                        placeholder="Optional"
                        onChange={(e) => setDraft(request.id, { artist: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="host-requests-workspace__actions">
                    <button
                      type="button"
                      className="host-playlist-quick-add"
                      disabled={busy || !draft.title.trim()}
                      onClick={() =>
                        onModerate(request, 'approved', {
                          title: draft.title.trim(),
                          artist: draft.artist.trim(),
                        })
                      }
                    >
                      {searching ? 'Searching…' : 'Find & approve'}
                    </button>
                    <button
                      type="button"
                      className="host-playlist-quick-add"
                      disabled={busy}
                      onClick={() => onModerate(request, 'rejected')}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="host-requests-workspace__remove"
                      disabled={busy}
                      title="Remove this request"
                      aria-label={`Remove request ${request.title}`}
                      onClick={() => onRemove(request)}
                    >
                      <Trash2 aria-hidden />
                      Remove
                    </button>
                  </div>
                  {trackPicker?.requestId === request.id ? (
                    <div className="host-requests-workspace__picker">
                      <span className="host-requests-workspace__picker-label">Pick the Spotify track:</span>
                      {trackPicker.tracks.map((track) => (
                        <button
                          key={track.id}
                          type="button"
                          className="host-playlist-quick-add"
                          disabled={busy}
                          onClick={() => onConfirmTrack(request, track)}
                        >
                          <strong>{track.name}</strong>
                          <span> — {track.artist}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className="host-playlist-quick-add"
                        disabled={busy || !draft.title.trim()}
                        onClick={() =>
                          onSearchAgain(request, {
                            title: draft.title.trim(),
                            artist: draft.artist.trim(),
                          })
                        }
                      >
                        {searching ? 'Searching…' : 'Search again'}
                      </button>
                      <button
                        type="button"
                        className="host-playlist-quick-add"
                        disabled={busy}
                        onClick={onCancelTrackPicker}
                      >
                        Cancel match
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {done.length > 0 ? (
        <section className="host-glass-panel host-requests-workspace__done" aria-label="Handled requests">
          <details className="host-requests-workspace__done-details">
            <summary className="host-requests-workspace__done-summary">
              Done ({done.length})
              <span className="host-requests-workspace__done-hint">Approved &amp; rejected — expand to review</span>
            </summary>
            <ul className="host-requests-workspace__list host-requests-workspace__list--done">
              {done.map((request) => (
                <li key={request.id} className="host-requests-workspace__row">
                  <div className="host-requests-workspace__meta">
                    <strong>{request.title}</strong>
                    {request.artist ? <span>— {request.artist}</span> : null}
                    <span
                      className="host-requests-workspace__from"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      from <PlayerAvatar avatar={request.avatar} name={request.playerName} size="sm" />
                      {request.playerName}
                      {request.fromHost ? ' (host)' : ''}
                    </span>
                  </div>
                  <div className="host-requests-workspace__actions">
                    <span
                      className={
                        request.status === 'approved'
                          ? 'host-requests-workspace__status host-requests-workspace__status--approved'
                          : 'host-requests-workspace__status host-requests-workspace__status--rejected'
                      }
                    >
                      {request.status === 'approved'
                        ? `Approved${request.resolvedSong ? ` as ${request.resolvedSong.name}` : ''}`
                        : 'Rejected'}
                    </span>
                    {request.status === 'rejected' ? (
                      <button
                        type="button"
                        className="host-playlist-quick-add"
                        disabled={busyRequestId === request.id}
                        onClick={() => onReopen(request)}
                      >
                        Try again
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="host-requests-workspace__remove"
                      disabled={busyRequestId === request.id}
                      title="Remove this request"
                      aria-label={`Remove request ${request.title}`}
                      onClick={() => onRemove(request)}
                    >
                      <Trash2 aria-hidden />
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}
    </div>
  );
};

export default HostRequestsPanel;
