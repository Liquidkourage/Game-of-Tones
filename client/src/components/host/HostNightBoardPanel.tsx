import React, { useRef, useState } from 'react';
import PlayerAvatar from '../PlayerAvatar';
import NightBoardPoster from '../NightBoardPoster';
import { downloadNightBoardPngFromElement } from '../../utils/downloadNightBoardPng';
import {
  defaultStageLabel,
  ladderIsActiveClient,
  type PatternPrizeStage,
} from '../../utils/patternPrizeLadder';

export type NightBoardWinner = {
  roundNumber: number;
  playerName: string;
  avatar?: string;
  prize?: string;
  roundName?: string;
  stageId?: string;
  stageLabel?: string;
};

export type NightBoardPlannedRound = {
  name: string;
  prize?: string;
  status: 'completed' | 'active' | 'planned' | 'unplanned';
  /** Local stamp when round completed (backup if server roundWinners not yet restored). */
  winnerName?: string;
  winnerAvatar?: string;
  /** Parallel prize stages for this round (config + live claimedBy when available). */
  patternPrizeLadder?: PatternPrizeStage[] | null;
};

type HostNightBoardPanelProps = {
  plannedRounds: NightBoardPlannedRound[];
  winners: NightBoardWinner[];
  showOnProjector: boolean;
  onToggleProjector: (visible: boolean) => void;
  className?: string;
  roomId?: string;
  venueTitle?: string;
  /** Live room ladder (claimedBy) when the active round is mid-play. */
  liveLadder?: PatternPrizeStage[] | null;
  liveRoundIndex?: number;
};

type BoardRow = {
  key: string;
  label: string;
  prize: string;
  winner: string;
  avatar: string;
  done: boolean;
};

function winnersForRound(winners: NightBoardWinner[], roundNumber: number): NightBoardWinner[] {
  return winners.filter((w) => Number(w.roundNumber) === roundNumber);
}

function stageWinnerFromLadder(
  stage: PatternPrizeStage,
  roundWinners: NightBoardWinner[],
): { name: string; avatar: string; prize: string } | null {
  if (stage.claimedBy?.playerName) {
    return {
      name: stage.claimedBy.playerName,
      avatar: stage.claimedBy.avatar || '',
      prize: (stage.prize || '').trim(),
    };
  }
  const fromBoard = roundWinners.find((w) => w.stageId && w.stageId === stage.id);
  if (fromBoard?.playerName) {
    return {
      name: fromBoard.playerName,
      avatar: fromBoard.avatar || '',
      prize: (fromBoard.prize || stage.prize || '').trim(),
    };
  }
  return null;
}

const HostNightBoardPanel: React.FC<HostNightBoardPanelProps> = ({
  plannedRounds,
  winners,
  showOnProjector,
  onToggleProjector,
  className,
  roomId,
  venueTitle,
  liveLadder,
  liveRoundIndex,
}) => {
  const posterRef = useRef<HTMLDivElement>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const rows: BoardRow[] =
    plannedRounds.length > 0
      ? plannedRounds.flatMap((r, i) => {
          const roundNumber = i + 1;
          const roundWinners = winnersForRound(winners, roundNumber);
          const ladder =
            liveRoundIndex === i && ladderIsActiveClient(liveLadder)
              ? liveLadder!
              : ladderIsActiveClient(r.patternPrizeLadder)
                ? r.patternPrizeLadder!
                : null;

          if (ladder && ladder.length >= 2) {
            const roundName = r.name || `Round ${roundNumber}`;
            return ladder.map((stage) => {
              const claimed = stageWinnerFromLadder(stage, roundWinners);
              const stageLabel = defaultStageLabel(stage);
              return {
                key: `round-${roundNumber}-stage-${stage.id}`,
                label: `${roundName} · ${stageLabel}`,
                prize: (claimed?.prize || stage.prize || '').trim() || '—',
                winner: claimed?.name || '—',
                avatar: claimed?.avatar || '',
                done: Boolean(claimed),
              };
            });
          }

          const winner = roundWinners[0];
          const stampedName = r.winnerName?.trim() || '';
          const name = winner?.playerName?.trim() || stampedName || '—';
          const done =
            Boolean(winner) ||
            (r.status === 'completed' && Boolean(stampedName)) ||
            name !== '—';
          return [
            {
              key: `round-${roundNumber}`,
              label: r.name || `Round ${roundNumber}`,
              prize: (winner?.prize || r.prize || '').trim() || '—',
              winner: name,
              avatar: winner?.avatar || r.winnerAvatar || '',
              done,
            },
          ];
        })
      : winners.map((w, idx) => ({
          key: `winner-${w.roundNumber}-${w.stageId || idx}`,
          label: w.roundName || (w.stageLabel ? `Round ${w.roundNumber} · ${w.stageLabel}` : `Round ${w.roundNumber}`),
          prize: (w.prize || '').trim() || '—',
          winner: w.playerName || '—',
          avatar: w.avatar || '',
          done: true,
        }));

  const exportRows = rows
    .filter((r) => r.done && r.winner !== '—')
    .map((r) => ({
      roundLabel: r.label,
      prize: r.prize === '—' ? '' : r.prize,
      winner: r.winner,
    }));

  const saveImage = async () => {
    if (!exportRows.length || !posterRef.current) return;
    setExportBusy(true);
    setExportError(null);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const base = `tempo-night-board${roomId ? `-${roomId}` : ''}-${stamp}`;
      await downloadNightBoardPngFromElement(posterRef.current, base);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Could not save image');
    } finally {
      setExportBusy(false);
    }
  };

  if (rows.length === 0) return null;

  const dateLabel = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <section
      className={['host-night-board host-glass-panel', className].filter(Boolean).join(' ')}
      aria-label="Tonight's prize board"
    >
      <div className="host-night-board__header">
        <div>
          <h2 className="host-night-board__title">Tonight&apos;s board</h2>
          <p className="host-night-board__summary">Round · prize · winner</p>
        </div>
        <div className="host-night-board__actions">
          <label className="host-night-board__toggle">
            <input
              type="checkbox"
              className="host-control-checkbox"
              checked={showOnProjector}
              onChange={(e) => onToggleProjector(e.target.checked)}
            />
            <span>Show winners on projector</span>
          </label>
          <button
            type="button"
            className="btn-secondary host-night-board__save"
            disabled={!exportRows.length || exportBusy}
            onClick={() => void saveImage()}
            title={
              exportRows.length
                ? 'Download a PNG of tonight’s board for socials'
                : 'Add a round winner before saving'
            }
          >
            {exportBusy ? 'Saving…' : 'Save night board image'}
          </button>
        </div>
      </div>
      {exportError ? (
        <p className="host-night-board__export-error" role="alert">
          {exportError}
        </p>
      ) : null}
      <ul className="host-night-board__list">
        {rows.map((row) => (
          <li
            key={row.key}
            className={
              row.done ? 'host-night-board__row host-night-board__row--done' : 'host-night-board__row'
            }
          >
            <span className="host-night-board__round">{row.label}</span>
            <span className="host-night-board__prize">{row.prize}</span>
            <span
              className="host-night-board__winner"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              {row.winner !== '—' ? (
                <PlayerAvatar avatar={row.avatar} name={row.winner} size="sm" />
              ) : null}
              {row.winner}
            </span>
          </li>
        ))}
      </ul>

      {/* Off-screen Stories poster for html2canvas */}
      <div
        aria-hidden
        style={{
          position: 'fixed',
          left: -12000,
          top: 0,
          width: 1080,
          height: 1350,
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1,
          overflow: 'hidden',
        }}
      >
        <NightBoardPoster
          ref={posterRef}
          rows={exportRows.length ? exportRows : [{ roundLabel: '—', prize: '—', winner: '—' }]}
          roomId={roomId}
          venueTitle={venueTitle}
          dateLabel={dateLabel}
        />
      </div>
    </section>
  );
};

export default HostNightBoardPanel;
