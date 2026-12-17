import React, { useState, useEffect, useCallback } from 'react';
import './RoundPlanner.css';
import type { BingoPattern, PatternCompositeSpec, SavedCustomPattern } from '../patternDefinitions';
import RoundBucketSettings, { type RoundBucketBingoPatch } from './RoundBucketSettings';
import RoundBuilderPlaybackPanel from './RoundBuilderPlaybackPanel';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Play,
  Plus,
  Printer,
  Trash2,
  Music,
  RefreshCw,
} from 'lucide-react';
import {
  bingoColumnLetterForPlaylistName,
  remapIndexAfterMove,
} from '../utils/bingoColumnOrder';
import { canonicalPlaylistIdForMatch } from '../utils/effectiveBingoPoolPreview';
import { roundPoolLayout } from '../utils/poolSizeSettings';
import {
  applyPlaylistIdOrder,
  sortRoundPlaylistsByBingoColumns,
  ROUND_PLAYLIST_REORDER_MIME,
} from '../utils/roundPlaylistOrder';
import { playlistDisplayParts } from '../utils/roundPrintLabels';

/** Minimum unique tracks in the bingo pool for this round (matches save/PDF thresholds). */
function minBingoPoolTracksForRound(
  round: RoundPlannerRound,
  hostDefaultFreeSpace: boolean,
  playlistCount: number,
  listedOnSpotify: number,
  oneListRequireMin?: number | null,
): number {
  const layout = roundPoolLayout(round.poolLayout, playlistCount);
  const fs = round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : hostDefaultFreeSpace;
  if (layout === 'columns') return (round.savedMixSnapshot?.columnSongs ?? 15) * 5;
  if (round.savedMixSnapshot?.listSongMin) return round.savedMixSnapshot.listSongMin;
  if (round.savedMixSnapshot?.mixGeometry === '1x75') return 75;
  if (oneListRequireMin != null && oneListRequireMin > 0) return oneListRequireMin;
  if (playlistCount === 1 && round.bingoPattern === 'full_card' && listedOnSpotify >= 75) return 75;
  return fs ? 24 : 25;
}

export type RoundUpdateMeta = {
  reorder?: { from: number; to: number };
};

interface Playlist {
  id: string;
  name: string;
  tracks: number;
  /** Unique tracks loaded this session (from full playlist-tracks fetch). */
  tracksLoaded?: number;
  description?: string;
  catalog?: boolean;
  youtubeMusic?: boolean;
  appleMusic?: boolean;
}

export interface RoundPlannerRound {
  id: string;
  name: string;
  /** Virtual event-night rounds keep their identity/name when ordinary rounds are reordered. */
  kind?: 'standard' | 'leftovers' | 'requests';
  playlistIds: string[];
  playlistNames: string[];
  songCount: number;
  status: 'completed' | 'active' | 'planned' | 'unplanned';
  startedAt?: number;
  completedAt?: number;
  bingoPattern?: BingoPattern;
  customPatternMask?: string[];
  patternComposite?: PatternCompositeSpec;
  freeSpaceEnabled?: boolean;
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  linesRequired?: number;
  poolLayout?: 'columns' | 'one_list';
  savedMixSnapshot?: {
    savedAt: number;
    songs: readonly unknown[];
    mixGeometry: string;
    snippetLength?: number;
    randomStarts?: 'none' | 'early' | 'random';
    columnSongs?: number;
    listSongMin?: number;
  };
}

interface RoundPlannerProps<TRound extends RoundPlannerRound = RoundPlannerRound> {
  rounds: TRound[];
  onUpdateRounds: (rounds: TRound[], meta?: RoundUpdateMeta) => void;
  playlists: Playlist[];
  currentRound: number;
  onStartRound: (roundIndex: number) => void;
  onSelectRoundForPrep?: (roundIndex: number) => void;
  /** Playlist-only sync for the current prep round (avoids resetting pattern/playback). */
  onSyncMixFromRound?: (roundIndex: number, roundOverride?: TRound) => void;
  onOpenConnection?: () => void;
  gameState: 'waiting' | 'playing' | 'ended';
  hostDefaultFreeSpace: boolean;
  /** When set, a one-list round must reach this many different songs. */
  oneListRequireMin?: number | null;
  savedCustomPatterns: SavedCustomPattern[];
  onUpdateRoundBingo: (roundIndex: number, patch: RoundBucketBingoPatch) => void;
  /** After rename/delete of a saved custom shape in Card setup. */
  onSavedCustomPatternsChange?: (next: SavedCustomPattern[]) => void;
  onSaveRound?: (roundIndex: number) => void;
  saveRoundBusy?: boolean;
  snapshotMeetsSave: (round: TRound) => boolean;
  onPrintPdf?: (roundIndex: number) => void;
  /** One zero-Wi-Fi PDF pack for every saved round. */
  onPrintAllPreShow?: () => void;
  /** Free watermarked 1-card preview (no credit). */
  onPreviewPrint?: () => void;
  savedRoundCount?: number;
  onCallSheet?: (roundIndex: number) => void;
  /** Full call order → Spotify for the focused round. */
  onExportCallOrderSpotify?: (roundIndex: number) => void;
  exportCallOrderSpotifyBusy?: boolean;
  onOpenComposite?: (roundIndex: number) => void;
  onNewCustomPattern?: (roundIndex: number) => void;
  onEditCustomPattern?: (roundIndex: number, pattern: SavedCustomPattern) => void;
  printablePdfLoading?: boolean;
  printableCardCount: number;
  onPrintableCardCountChange: (n: number) => void;
  /** Bingo cards tiled per Letter page in PDF exports (1 / 2 / 4 / 6 / 8). */
  printableCardsPerPage: number;
  onPrintableCardsPerPageChange: (n: number) => void;
  /** Offline pack: by-round or one sheet per player across all rounds. */
  printableCardPacking: 'by-round' | 'by-player';
  onPrintableCardPackingChange: (mode: 'by-round' | 'by-player') => void;
  /** Company logo behind the printed grid. Off saves ink. */
  printCardLogo: boolean;
  onPrintCardLogoChange: (on: boolean) => void;
  snippetLength: number;
  onSnippetLengthChange: (seconds: number) => void;
  randomStarts: 'none' | 'early' | 'random';
  onRandomStartsChange: (mode: 'none' | 'early' | 'random') => void;
  prepHints?: {
    spotifyNeeded: boolean;
    spotifyConnected: boolean;
    deviceNeeded: boolean;
    deviceSelected: boolean;
  };
  initialFocusedIndex?: number;
  /** Keeps host roundBuilderFocusIndex in sync when the user picks a bucket in the planner. */
  onFocusedRoundChange?: (roundIndex: number) => void;
  statusSummary?: { completed: number; active: number; planned: number; unplanned: number };
  /** Live bingo pool size for a round index (deduped / geometry). */
  poolTrackCountForRound?: (roundIndex: number) => number;
  /** @deprecated Use poolTrackCountForRound */
  focusedPoolTrackCount?: number;
  /** Host is reloading live round state — hide start/setup controls until hydrated. */
  hostControlsHydrating?: boolean;
  /** Setup cockpit: show playlist chips only, criteria controls only, or full planner. */
  setupSurface?: 'playlists' | 'criteria' | 'full';
  /** Hide round picker tabs when an external timeline selects the round. */
  hideRoundPicker?: boolean;
  /** Open a host-only track list peek for one assigned playlist. */
  onPeekPlaylist?: (playlist: Playlist) => void;
  /** Explicit refresh of one assigned playlist (title / description / tracks). */
  onRefreshPlaylist?: (playlist: Playlist) => void;
  refreshingPlaylistId?: string | null;
}

const MAX_ROUND_BUCKETS = 12;
const LEFTOVERS_PLAYLIST_ID = '__leftovers__';
const REQUESTS_PLAYLIST_ID = '__requests__';

function roundMetaKind(round: RoundPlannerRound): 'leftovers' | 'requests' | null {
  if (round.kind === 'leftovers' || round.playlistIds?.includes(LEFTOVERS_PLAYLIST_ID)) {
    return 'leftovers';
  }
  if (round.kind === 'requests' || round.playlistIds?.includes(REQUESTS_PLAYLIST_ID)) {
    return 'requests';
  }
  return null;
}

function RoundPlanner<TRound extends RoundPlannerRound>({
  rounds,
  onUpdateRounds,
  playlists,
  currentRound,
  onStartRound,
  onSelectRoundForPrep,
  onSyncMixFromRound,
  onOpenConnection,
  gameState,
  hostDefaultFreeSpace,
  oneListRequireMin = null,
  savedCustomPatterns,
  onUpdateRoundBingo,
  onSavedCustomPatternsChange,
  onSaveRound,
  saveRoundBusy,
  snapshotMeetsSave,
  onPrintPdf,
  onPrintAllPreShow,
  onPreviewPrint,
  savedRoundCount = 0,
  onCallSheet,
  onExportCallOrderSpotify,
  exportCallOrderSpotifyBusy = false,
  onOpenComposite,
  onNewCustomPattern,
  onEditCustomPattern,
  printablePdfLoading,
  printableCardCount,
  onPrintableCardCountChange,
  printableCardsPerPage,
  onPrintableCardsPerPageChange,
  printableCardPacking,
  onPrintableCardPackingChange,
  printCardLogo,
  onPrintCardLogoChange,
  snippetLength,
  onSnippetLengthChange,
  randomStarts,
  onRandomStartsChange,
  prepHints,
  initialFocusedIndex = 0,
  onFocusedRoundChange,
  statusSummary,
  poolTrackCountForRound,
  focusedPoolTrackCount = 0,
  hostControlsHydrating = false,
  setupSurface = 'full',
  hideRoundPicker = false,
  onPeekPlaylist,
  onRefreshPlaylist,
  refreshingPlaylistId = null,
}: RoundPlannerProps<TRound>) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [dragOverBucket, setDragOverBucket] = useState(false);
  const [dragChipIndex, setDragChipIndex] = useState<number | null>(null);
  const [dropChipIndex, setDropChipIndex] = useState<number | null>(null);
  const bucketDragDepthRef = React.useRef(0);
  const bucketDomId = React.useId().replace(/:/g, '');
  const onSelectRoundForPrepRef = React.useRef(onSelectRoundForPrep);
  onSelectRoundForPrepRef.current = onSelectRoundForPrep;
  const onSyncMixFromRoundRef = React.useRef(onSyncMixFromRound);
  onSyncMixFromRoundRef.current = onSyncMixFromRound;
  const onFocusedRoundChangeRef = React.useRef(onFocusedRoundChange);
  onFocusedRoundChangeRef.current = onFocusedRoundChange;
  const lastModalFocusRef = React.useRef<number | null>(null);

  const loadPrepForRound = useCallback(
    (roundIndex: number) => {
      if (gameState === 'playing' || !onSelectRoundForPrepRef.current) return;
      const round = rounds[roundIndex];
      if (!round || !(round.playlistIds || []).length) return;
      onSelectRoundForPrepRef.current(roundIndex);
    },
    [gameState, rounds],
  );

  const syncMixIfPrepRound = useCallback(
    (roundIndex: number, roundOverride?: TRound) => {
      if (gameState === 'playing') return;
      const round = roundOverride ?? rounds[roundIndex];
      if (!round || !(round.playlistIds || []).length) return;
      if (onSyncMixFromRoundRef.current) {
        onSyncMixFromRoundRef.current(roundIndex, roundOverride);
        return;
      }
      loadPrepForRound(roundIndex);
    },
    [gameState, loadPrepForRound, rounds],
  );

  const selectRound = useCallback(
    (roundIndex: number) => {
      const clamped = Math.min(Math.max(0, roundIndex), Math.max(0, rounds.length - 1));
      setFocusedIndex(clamped);
      onFocusedRoundChangeRef.current?.(clamped);
      loadPrepForRound(clamped);
    },
    [loadPrepForRound, rounds.length],
  );

  const loadPrepForRoundRef = React.useRef(loadPrepForRound);
  loadPrepForRoundRef.current = loadPrepForRound;

  /** Only follow parent initialFocusedIndex when that prop changes — not on every rounds[] update. */
  useEffect(() => {
    if (lastModalFocusRef.current === initialFocusedIndex) return;
    lastModalFocusRef.current = initialFocusedIndex;
    const next = Math.min(Math.max(0, initialFocusedIndex), Math.max(0, rounds.length - 1));
    setFocusedIndex(next);
    loadPrepForRoundRef.current(next);
  }, [initialFocusedIndex, rounds.length]);

  useEffect(() => {
    setFocusedIndex((i) => Math.min(i, Math.max(0, rounds.length - 1)));
  }, [rounds.length]);

  const ensureSequentialNumbering = (roundsToNumber: TRound[]) => {
    let standardIndex = 0;
    return roundsToNumber.map((round) => {
      const metaKind = roundMetaKind(round);
      if (metaKind) {
        return {
          ...round,
          kind: metaKind,
          name: metaKind === 'leftovers' ? 'Leftovers' : 'Requests',
        };
      }
      standardIndex += 1;
      return { ...round, kind: round.kind === 'standard' ? 'standard' : undefined, name: `Round ${standardIndex}` };
    }) as TRound[];
  };

  useEffect(() => {
    const normalized = ensureSequentialNumbering(rounds);
    const hasInconsistentNumbering = rounds.some(
      (round, index) =>
        round.name !== normalized[index]?.name || round.kind !== normalized[index]?.kind,
    );
    if (hasInconsistentNumbering) {
      onUpdateRounds(normalized);
    }
  }, [rounds, onUpdateRounds]);

  const addRound = () => {
    if (rounds.length >= MAX_ROUND_BUCKETS) return;
    const newRound = {
      id: `round-${Date.now()}`,
      name: `Round ${rounds.length + 1}`,
      playlistIds: [],
      playlistNames: [],
      songCount: 0,
      status: 'unplanned',
      bingoPattern: 'line' as BingoPattern,
    } as unknown as TRound;
    const updated = ensureSequentialNumbering([...rounds, newRound]);
    onUpdateRounds(updated);
    setFocusedIndex(updated.length - 1);
    // New bucket is empty — prep loads when playlists are added
  };

  const removeRound = (index: number) => {
    if (rounds.length <= 1) return;
    const updated = ensureSequentialNumbering(rounds.filter((_, i) => i !== index));
    onUpdateRounds(updated);
    setFocusedIndex((i) => Math.min(i, updated.length - 1));
  };

  const moveRound = (fromIndex: number, toIndex: number) => {
    if (gameState === 'playing') return;
    if (fromIndex < 0 || fromIndex >= rounds.length) return;
    if (toIndex < 0 || toIndex >= rounds.length) return;
    if (fromIndex === toIndex) return;
    const next = [...rounds];
    const [item] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, item);
    onUpdateRounds(ensureSequentialNumbering(next), { reorder: { from: fromIndex, to: toIndex } });
    setFocusedIndex((i) => remapIndexAfterMove(i, fromIndex, toIndex));
  };

  const setRoundPlaylistOrder = (roundIndex: number, orderedIds: string[]) => {
    const newRounds = [...rounds];
    const round = newRounds[roundIndex];
    if (!round) return;
    newRounds[roundIndex] = applyPlaylistIdOrder(round, orderedIds, playlists);
    onUpdateRounds(newRounds);
    if (roundIndex === focusedIndex) syncMixIfPrepRound(roundIndex);
  };

  const reorderPlaylistInRound = (roundIndex: number, fromIndex: number, toIndex: number) => {
    const round = rounds[roundIndex];
    if (!round) return;
    const ids = [...(round.playlistIds || [])];
    if (fromIndex < 0 || fromIndex >= ids.length || toIndex < 0 || toIndex >= ids.length) return;
    if (fromIndex === toIndex) return;
    const [id] = ids.splice(fromIndex, 1);
    ids.splice(toIndex, 0, id);
    setRoundPlaylistOrder(roundIndex, ids);
  };

  const sortFocusedRoundPlaylistsBingo = () => {
    const newRounds = [...rounds];
    const round = newRounds[focusedIndex];
    if (!round) return;
    newRounds[focusedIndex] = sortRoundPlaylistsByBingoColumns(round, playlists);
    onUpdateRounds(newRounds);
    syncMixIfPrepRound(focusedIndex);
  };

  const addPlaylistToRound = (roundIndex: number, playlistId: string) => {
    const pid = canonicalPlaylistIdForMatch(playlistId);
    const playlist = playlists.find((p) => canonicalPlaylistIdForMatch(p.id) === pid);
    if (!playlist) return;
    const newRounds = [...rounds];
    const round = newRounds[roundIndex];
    if (round.playlistIds.some((id) => canonicalPlaylistIdForMatch(id) === pid)) return;
    let updated = {
      ...round,
      playlistIds: [...round.playlistIds, playlist.id],
      playlistNames: [...round.playlistNames, playlist.name],
      songCount: round.songCount + playlist.tracks,
      status: round.status === 'unplanned' ? 'planned' : round.status,
    } as TRound;
    updated = sortRoundPlaylistsByBingoColumns(updated, playlists);
    newRounds[roundIndex] = updated;
    onUpdateRounds(newRounds);
    onFocusedRoundChangeRef.current?.(roundIndex);
    syncMixIfPrepRound(roundIndex, updated);
  };

  const removePlaylistFromRound = (roundIndex: number, playlistId: string) => {
    const newRounds = [...rounds];
    const round = newRounds[roundIndex];
    const playlistIndex = round.playlistIds.indexOf(playlistId);
    if (playlistIndex === -1) return;
    const playlist = playlists.find((p) => p.id === playlistId);
    const playlistTracks = playlist?.tracks || 0;
    newRounds[roundIndex] = {
      ...round,
      playlistIds: round.playlistIds.filter((id) => id !== playlistId),
      playlistNames: round.playlistNames.filter((_, i) => i !== playlistIndex),
      songCount: Math.max(0, round.songCount - playlistTracks),
      status: round.playlistIds.length === 1 ? 'unplanned' : round.status,
    };
    onUpdateRounds(newRounds);
    syncMixIfPrepRound(roundIndex, newRounds[roundIndex]);
  };

  const handleBucketDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    bucketDragDepthRef.current += 1;
    setDragOverBucket(true);
  };

  const handleBucketDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = dragChipIndex !== null ? 'move' : 'copy';
  };

  const handleBucketDragLeave = () => {
    bucketDragDepthRef.current -= 1;
    if (bucketDragDepthRef.current <= 0) {
      bucketDragDepthRef.current = 0;
      setDragOverBucket(false);
    }
  };

  const handleLibraryPlaylistDrop = (playlistId: string) => {
    if (playlistId && focusedIndex >= 0 && focusedIndex < rounds.length) {
      addPlaylistToRound(focusedIndex, playlistId);
    }
    bucketDragDepthRef.current = 0;
    setDragOverBucket(false);
    setDragChipIndex(null);
    setDropChipIndex(null);
  };

  const handleBucketDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const chipFromRaw = e.dataTransfer.getData(ROUND_PLAYLIST_REORDER_MIME);
    if (chipFromRaw !== '') {
      const from = Number(chipFromRaw);
      const to = dropChipIndex ?? from;
      if (Number.isFinite(from) && focusedIndex >= 0) {
        reorderPlaylistInRound(focusedIndex, from, to);
      }
    } else {
      handleLibraryPlaylistDrop(e.dataTransfer.getData('text/plain'));
      return;
    }
    bucketDragDepthRef.current = 0;
    setDragOverBucket(false);
    setDragChipIndex(null);
    setDropChipIndex(null);
  };

  // Tempo round rule: a round starts with exactly 1 playlist (Round Mix) or exactly 5 (Column mode).
  const canStartRound = (round: TRound) => {
    const n = (round.playlistIds || []).length;
    return (n === 1 || n === 5) && round.status !== 'completed';
  };

  const focused =
    focusedIndex >= 0 && focusedIndex < rounds.length ? rounds[focusedIndex] : null;

  if (!focused) {
    return (
      <div className="round-planner">
        <p className="round-planner__empty">No rounds yet.</p>
        <button type="button" className="round-planner-add" onClick={addRound}>
          <Plus className="w-4 h-4" aria-hidden />
          Add round
        </button>
      </div>
    );
  }

  const index = focusedIndex;
  const isLive = index === currentRound && gameState === 'playing';
  const isMixTarget = index === currentRound && gameState !== 'playing';
  const playlistIds = focused.playlistIds || [];
  const listedOnSpotify = Math.max(0, focused.songCount);
  const poolCount = Math.max(
    0,
    poolTrackCountForRound?.(focusedIndex) ?? (focusedPoolTrackCount > 0 ? focusedPoolTrackCount : 0),
  );
  const snapshotStaleAfterEdit =
    Boolean(focused.savedMixSnapshot?.songs?.length) &&
    poolCount > 0 &&
    poolCount !== focused.savedMixSnapshot!.songs.length;
  const focusedLayout = roundPoolLayout(focused.poolLayout, playlistIds.length);
  const playlistStructureOk =
    focusedLayout === 'columns' ? playlistIds.length === 5 : playlistIds.length >= 1 && playlistIds.length <= 12;
  const minRequired = minBingoPoolTracksForRound(
    focused,
    hostDefaultFreeSpace,
    playlistIds.length,
    listedOnSpotify,
    focused.savedMixSnapshot?.listSongMin != null ? null : oneListRequireMin,
  );
  const isInsufficient = poolCount > 0 && poolCount < minRequired;
  const roundPlaylistRows = playlistIds
    .map((id) =>
      playlists.find(
        (p) => canonicalPlaylistIdForMatch(p.id) === canonicalPlaylistIdForMatch(String(id)),
      ),
    )
    .filter((p): p is Playlist => !!p);
  const loadedTotal = roundPlaylistRows.reduce((n, p) => n + (p.tracksLoaded ?? 0), 0);
  const listedTotal = roundPlaylistRows.reduce((n, p) => n + Math.max(0, p.tracks || 0), 0);
  const fetchLooksComplete =
    roundPlaylistRows.length > 0 &&
    roundPlaylistRows.every((p) => (p.tracksLoaded ?? 0) > 0);
  const spotifyUnplayableGap =
    fetchLooksComplete && listedTotal > loadedTotal ? listedTotal - loadedTotal : 0;
  const wants1x75Pool =
    playlistIds.length === 1 &&
    (focused.savedMixSnapshot?.mixGeometry === '1x75' ||
      (focused.bingoPattern === 'full_card' && listedOnSpotify >= 75));

  const showPlaylists = setupSurface === 'playlists' || setupSurface === 'full';
  const showCriteria = setupSurface === 'criteria' || setupSurface === 'full';
  const showAdvanced = setupSurface === 'full';

  return (
    <div className={`round-planner${setupSurface !== 'full' ? ` round-planner--${setupSurface}` : ''}`}>
      {!hideRoundPicker ? (
      <div className="round-planner__picker" role="tablist" aria-label="Select round bucket">
        {rounds.slice(0, MAX_ROUND_BUCKETS).map((round, i) => {
          const hasPl = (round.playlistIds || []).length > 0;
          const saved = snapshotMeetsSave(round);
          const isPrepMix = i === currentRound && gameState !== 'playing' && hasPl;
          let cls = 'round-planner__picker-btn';
          if (i === focusedIndex) cls += ' round-planner__picker-btn--active';
          if (isPrepMix) cls += ' round-planner__picker-btn--mix';
          if (round.status === 'completed') cls += ' round-planner__picker-btn--done';
          else if (saved) cls += ' round-planner__picker-btn--saved';
          else if (hasPl) cls += ' round-planner__picker-btn--ready';
          return (
            <button
              key={round.id}
              type="button"
              role="tab"
              aria-selected={i === focusedIndex}
              className={cls}
              onClick={() => selectRound(i)}
              title={isPrepMix ? `${round.name} — synced to host mix` : round.name}
            >
              {roundMetaKind(round) === 'leftovers'
                ? 'L'
                : roundMetaKind(round) === 'requests'
                  ? 'R'
                  : round.name.replace(/^Round\s+/i, '')}
            </button>
          );
        })}
        {rounds.length < MAX_ROUND_BUCKETS ? (
          <button
            type="button"
            className="round-planner__picker-btn round-planner__picker-btn--add"
            onClick={addRound}
            title="Add round"
            aria-label="Add round"
          >
            <Plus className="w-4 h-4" aria-hidden />
          </button>
        ) : null}
      </div>
      ) : null}

      {!hideRoundPicker ? (
      <div className="round-planner__picker-nav">
        <button
          type="button"
          className="round-planner__picker-arrow"
          disabled={focusedIndex <= 0}
          aria-label="Previous round"
          onClick={() => selectRound(focusedIndex - 1)}
        >
          <ChevronLeft className="w-4 h-4" aria-hidden />
        </button>
        <span className="round-planner__picker-label">
          {focused.name}
          {isLive ? <span className="round-planner-badge round-planner-badge--active">Live</span> : null}
          {isMixTarget ? <span className="round-planner-badge round-planner-badge--prep">Mix</span> : null}
          {focused.status === 'completed' ? (
            <span className="round-planner-badge round-planner-badge--done">Done</span>
          ) : null}
        </span>
        <button
          type="button"
          className="round-planner__picker-arrow"
          disabled={focusedIndex >= rounds.length - 1}
          aria-label="Next round"
          onClick={() => selectRound(focusedIndex + 1)}
        >
          <ChevronRight className="w-4 h-4" aria-hidden />
        </button>
      </div>
      ) : hideRoundPicker ? (
        <div className="round-planner__setup-round-label">
          <span className="round-planner__picker-label">
            {focused.name}
            {isLive ? <span className="round-planner-badge round-planner-badge--active">Live</span> : null}
            {isMixTarget ? <span className="round-planner-badge round-planner-badge--prep">Mix</span> : null}
          </span>
        </div>
      ) : null}
      {showAdvanced && gameState !== 'playing' && rounds.length > 1 ? (
        <div className="round-planner__round-order">
          <span className="round-planner__round-order-label">Round order</span>
          <button
            type="button"
            className="round-planner-btn round-planner-btn--ghost"
            disabled={focusedIndex <= 0}
            aria-label="Move this round earlier in the event"
            title="Move round earlier"
            onClick={() => moveRound(focusedIndex, focusedIndex - 1)}
          >
            <ArrowUp className="w-3 h-3" aria-hidden />
            Earlier
          </button>
          <button
            type="button"
            className="round-planner-btn round-planner-btn--ghost"
            disabled={focusedIndex >= rounds.length - 1}
            aria-label="Move this round later in the event"
            title="Move round later"
            onClick={() => moveRound(focusedIndex, focusedIndex + 1)}
          >
            <ArrowDown className="w-3 h-3" aria-hidden />
            Later
          </button>
        </div>
      ) : null}

      {showAdvanced && statusSummary ? (
        <div className="round-planner__stats" aria-label="Event overview">
          <span className="round-planner__stat round-planner__stat--done">{statusSummary.completed} done</span>
          <span className="round-planner__stat round-planner__stat--active">{statusSummary.active} live</span>
          <span className="round-planner__stat">{statusSummary.planned} planned</span>
          <span className="round-planner__stat round-planner__stat--muted">{statusSummary.unplanned} empty</span>
        </div>
      ) : null}

      {/* Event actions (End/Reset round, Reset event, Clear prep cache) live on the Game tab now. */}

      <div className="round-planner__main">
      {showCriteria ? (
      <div className="round-planner__cards-pdf-row">
        <label className="round-planner__cards-pdf">
          Cards per PDF
          <input
            type="number"
            min={1}
            max={1000}
            value={printableCardCount}
            disabled={printablePdfLoading}
            onChange={(e) => onPrintableCardCountChange(Number(e.target.value))}
          />
        </label>
        {printableCardCount > 200 ? (
          <span className="round-planner__cards-pdf-warn" title="Large PDFs can be slow to build">
            Large export — may be slow
          </span>
        ) : null}
        <label className="round-planner__cards-pdf">
          Pack cards
          <select
            value={printableCardPacking}
            disabled={printablePdfLoading}
            onChange={(e) =>
              onPrintableCardPackingChange(
                e.target.value === 'by-player' ? 'by-player' : 'by-round',
              )
            }
            aria-label="How to pack bingo cards in the offline show pack"
            title="By player puts one player's card from every round on the same sheet"
          >
            <option value="by-round">By round</option>
            <option value="by-player">By player (all rounds)</option>
          </select>
        </label>
        <label className="round-planner__cards-pdf round-planner__cards-pdf--check">
          <input
            type="checkbox"
            checked={printCardLogo}
            disabled={printablePdfLoading}
            onChange={(e) => onPrintCardLogoChange(e.target.checked)}
            title="Leave this off to skip the logo behind the grid and save ink"
          />
          Company logo
        </label>
        {printableCardPacking === 'by-round' ? (
          <label className="round-planner__cards-pdf">
            Cards per page
            <select
              value={printableCardsPerPage}
              disabled={printablePdfLoading}
              onChange={(e) => onPrintableCardsPerPageChange(Number(e.target.value))}
              aria-label="Number of bingo cards per printed page"
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={6}>6</option>
              <option value={8}>8</option>
            </select>
          </label>
        ) : (
          <span className="round-planner__cards-pdf-hint">
            One sheet per player; grid auto-fits round count.
          </span>
        )}
        {onPreviewPrint ? (
          <button
            type="button"
            className="round-planner-btn round-planner-btn--ghost"
            disabled={printablePdfLoading}
            title="One watermarked sample card — no event credit"
            onClick={onPreviewPrint}
          >
            Preview card
          </button>
        ) : null}
        {onPrintAllPreShow ? (
          <button
            type="button"
            className="round-planner-btn round-planner-btn--secondary"
            disabled={printablePdfLoading || savedRoundCount < 1}
            title={
              savedRoundCount < 1
                ? 'Save at least one round to create an offline show pack'
                : 'One PDF: offline guide, projector cues, audio links, call sheets, and bingo cards'
            }
            onClick={onPrintAllPreShow}
          >
            <Printer className="w-3 h-3" aria-hidden />
            {printablePdfLoading ? 'Saving offline pack…' : `Save for offline play (${savedRoundCount})`}
          </button>
        ) : null}
        <span className="round-planner__offline-pack-help">
          Works without Wi-Fi — printables + track list for offline audio.
        </span>
      </div>
      ) : null}

      <div
        id={`round-planner-buckets-${bucketDomId}`}
        className={`round-planner-bucket round-planner-bucket--focused${
          isLive ? ' is-active' : ''
        }${dragOverBucket ? ' is-drag-over' : ''}${isInsufficient ? ' is-warn' : ''}`}
        onDragEnter={handleBucketDragEnter}
        onDragOver={handleBucketDragOver}
        onDragLeave={handleBucketDragLeave}
        onDrop={handleBucketDrop}
      >
        {showCriteria ? (
        <RoundBucketSettings
          round={focused}
          roundIndex={index}
          hostDefaultFreeSpace={hostDefaultFreeSpace}
          savedCustomPatterns={savedCustomPatterns}
          playlistCount={playlistIds.length}
          onUpdateBingo={onUpdateRoundBingo}
          onSavedCustomPatternsChange={onSavedCustomPatternsChange}
          onSaveRound={onSaveRound ? () => onSaveRound(index) : undefined}
          saveRoundBusy={saveRoundBusy}
          snapshotReady={snapshotMeetsSave(focused)}
          printablePdfLoading={printablePdfLoading}
          callSheetReady={snapshotMeetsSave(focused)}
          onPrintPdf={onPrintPdf ? () => onPrintPdf(index) : undefined}
          onCallSheet={onCallSheet ? () => onCallSheet(index) : undefined}
          onExportCallOrderSpotify={
            onExportCallOrderSpotify ? () => onExportCallOrderSpotify(index) : undefined
          }
          exportCallOrderSpotifyBusy={exportCallOrderSpotifyBusy}
          onOpenComposite={onOpenComposite ? () => onOpenComposite(index) : undefined}
          onNewCustomPattern={onNewCustomPattern}
          onEditCustomPattern={onEditCustomPattern}
          poolCount={poolCount}
          minRequired={minRequired}
          listedTotal={listedTotal}
          tracksLikelyLoading={isMixTarget && poolCount === 0 && !fetchLooksComplete}
        />
        ) : null}

        {showPlaylists ? (
        <div className="round-planner-bucket__drop">
          {playlistIds.length >= 2 && !isLive && focused.status !== 'completed' ? (
            <div className="round-planner-bucket__playlist-tools">
              <button
                type="button"
                className="round-planner-btn round-planner-btn--ghost"
                onClick={sortFocusedRoundPlaylistsBingo}
              >
                Sort B–O
              </button>
            </div>
          ) : null}
          {playlistIds.length === 0 ? (
            <div className={`round-planner-bucket__empty${dragOverBucket ? ' is-drag-over' : ''}`}>
              <Music className="w-4 h-4" aria-hidden />
              <span className="round-planner-bucket__empty-title">
                {dragOverBucket ? 'Drop to add' : 'Empty'}
              </span>
            </div>
          ) : (
            <div className="round-planner-bucket__chips">
              {playlistIds.map((playlistId, chipIndex) => {
                const playlist = playlists.find((p) => p.id === playlistId);
                if (!playlist) return null;
                const trackCount =
                  playlist.tracksLoaded != null && playlist.tracksLoaded > 0
                    ? playlist.tracksLoaded
                    : playlist.tracks;
                const { title: cleanName, poolSize } = playlistDisplayParts(
                  playlist.name,
                  trackCount,
                );
                const colLetter = bingoColumnLetterForPlaylistName(playlist.name);
                const canEditChips = !isLive && focused.status !== 'completed';
                const isDropTarget = dropChipIndex === chipIndex && dragChipIndex !== null;
                return (
                  <div
                    key={playlistId}
                    className={`round-planner-chip${poolSize ? ' round-planner-chip--pool' : ''}${isDropTarget ? ' round-planner-chip--drop-target' : ''}${
                      dragChipIndex === chipIndex ? ' round-planner-chip--dragging' : ''
                    }`}
                    draggable={canEditChips}
                    onDragStart={(e) => {
                      if (!canEditChips) return;
                      e.dataTransfer.setData('text/plain', playlistId);
                      e.dataTransfer.setData(ROUND_PLAYLIST_REORDER_MIME, String(chipIndex));
                      e.dataTransfer.effectAllowed = 'move';
                      setDragChipIndex(chipIndex);
                    }}
                    onDragEnd={() => {
                      setDragChipIndex(null);
                      setDropChipIndex(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (canEditChips && dragChipIndex !== null) {
                        e.dataTransfer.dropEffect = 'move';
                        setDropChipIndex(chipIndex);
                      } else {
                        e.dataTransfer.dropEffect = 'copy';
                        setDragOverBucket(true);
                      }
                    }}
                    onDragLeave={() => {
                      setDropChipIndex((cur) => (cur === chipIndex ? null : cur));
                    }}
                    onDrop={(e) => {
                      if (!canEditChips) return;
                      const fromRaw = e.dataTransfer.getData(ROUND_PLAYLIST_REORDER_MIME);
                      if (fromRaw === '') {
                        e.preventDefault();
                        handleLibraryPlaylistDrop(e.dataTransfer.getData('text/plain'));
                        return;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                      const from = Number(fromRaw);
                      if (Number.isFinite(from)) {
                        reorderPlaylistInRound(index, from, chipIndex);
                      }
                      bucketDragDepthRef.current = 0;
                      setDragOverBucket(false);
                      setDragChipIndex(null);
                      setDropChipIndex(null);
                    }}
                  >
                    {canEditChips ? (
                      <GripVertical className="round-planner-chip__grip" aria-hidden />
                    ) : null}
                    {colLetter ? (
                      <span className="round-planner-chip__col" title={`${colLetter} column (5×15)`}>
                        {colLetter}
                      </span>
                    ) : null}
                    {onPeekPlaylist ? (
                      <button
                        type="button"
                        className="round-planner-chip__name round-planner-chip__name--peek"
                        title={`View songs in ${cleanName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPeekPlaylist(playlist);
                        }}
                      >
                        {cleanName}
                      </button>
                    ) : (
                      <span className="round-planner-chip__name" title={cleanName}>
                        {cleanName}
                      </span>
                    )}
                    {poolSize ? (
                      <span className="round-planner-chip__count" aria-label={`${poolSize} song pool`}>
                        {poolSize}+
                      </span>
                    ) : null}
                    {canEditChips &&
                    onRefreshPlaylist &&
                    playlistId !== LEFTOVERS_PLAYLIST_ID &&
                    playlistId !== REQUESTS_PLAYLIST_ID ? (
                      <button
                        type="button"
                        className="round-planner-chip__refresh"
                        title={`Refresh ${cleanName} from source`}
                        aria-label={`Refresh ${cleanName}`}
                        disabled={!!refreshingPlaylistId}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRefreshPlaylist(playlist);
                        }}
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5${
                            refreshingPlaylistId === playlistId
                              ? ' round-planner-chip__refresh-spin'
                              : ''
                          }`}
                          aria-hidden
                        />
                      </button>
                    ) : null}
                    {canEditChips ? (
                      <button
                        type="button"
                        className="round-planner-chip__remove"
                        onClick={() => removePlaylistFromRound(index, playlistId)}
                        aria-label={`Remove ${cleanName}`}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                );
              })}
              {dragOverBucket ? (
                <div className="round-planner-bucket__drop-hint">
                  <Plus className="w-3 h-3" aria-hidden />
                  Drop to add
                </div>
              ) : null}
            </div>
          )}
        </div>
        ) : showCriteria && playlistIds.length > 0 ? (
          <div className="round-planner-bucket__playlist-readonly" aria-label="Assigned playlists">
            {playlistIds.map((playlistId) => {
              const playlist = playlists.find((p) => p.id === playlistId);
              if (!playlist) return null;
              const trackCount =
                playlist.tracksLoaded != null && playlist.tracksLoaded > 0
                  ? playlist.tracksLoaded
                  : playlist.tracks;
              const { title: cleanName, poolSize } = playlistDisplayParts(
                playlist.name,
                trackCount,
              );
              return onPeekPlaylist ? (
                <button
                  key={playlistId}
                  type="button"
                  className={`round-planner-bucket__playlist-readonly-chip round-planner-bucket__playlist-readonly-chip--peek${
                    poolSize ? ' round-planner-bucket__playlist-readonly-chip--pool' : ''
                  }`}
                  title={`View songs in ${cleanName}`}
                  onClick={() => onPeekPlaylist(playlist)}
                >
                  {cleanName}
                  {poolSize ? (
                    <span className="round-planner-chip__count" aria-label={`${poolSize} song pool`}>
                      {poolSize}+
                    </span>
                  ) : null}
                </button>
              ) : (
                <span
                  key={playlistId}
                  className={`round-planner-bucket__playlist-readonly-chip${
                    poolSize ? ' round-planner-bucket__playlist-readonly-chip--pool' : ''
                  }`}
                >
                  {cleanName}
                  {poolSize ? (
                    <span className="round-planner-chip__count" aria-label={`${poolSize} song pool`}>
                      {poolSize}+
                    </span>
                  ) : null}
                </span>
              );
            })}
          </div>
        ) : null}

        {focused.songCount > 0 || focusedPoolTrackCount > 0 ? (
          <div className="round-planner-bucket__meta">
            {playlistIds.length} playlist{playlistIds.length !== 1 ? 's' : ''}
            {focusedLayout === 'columns' ? (
              <span className="round-planner-bucket__meta-muted"> (Five columns)</span>
            ) : playlistIds.length > 12 ? (
              <span className="round-planner-bucket__meta-warn"> · one list allows up to 12 playlists</span>
            ) : playlistIds.length > 1 ? (
              <span className="round-planner-bucket__meta-muted"> (One list)</span>
            ) : null}
            {poolCount > 0 ? (
              <>
                {' '}
                · <strong>{poolCount}</strong> in bingo pool
              </>
            ) : null}
            {snapshotStaleAfterEdit ? (
              <span className="round-planner-bucket__meta-warn"> · playlists changed — Save round to lock</span>
            ) : null}
            {focused.songCount > 0 && poolCount !== focused.songCount ? (
              <span className="round-planner-bucket__meta-muted">
                {' '}
                · {focused.songCount} listed on Spotify (load playlists to refresh)
              </span>
            ) : focused.songCount > 0 && poolCount === 0 ? (
              <span> · {focused.songCount} listed on Spotify</span>
            ) : null}
            {poolCount > 0 && isInsufficient ? (
              <span className="round-planner-bucket__meta-warn">
                {' '}
                · need {minRequired - poolCount} more in pool
                {wants1x75Pool &&
                spotifyUnplayableGap > 0 &&
                spotifyUnplayableGap === listedOnSpotify - poolCount ? (
                  <span>
                    {' '}
                    ({spotifyUnplayableGap} listed on Spotify could not be loaded — removed or unavailable)
                  </span>
                ) : null}
              </span>
            ) : poolCount >= minRequired && playlistStructureOk ? (
              <span className="round-planner-bucket__meta-ok"> · ready</span>
            ) : null}
            {poolCount > 0 &&
            fetchLooksComplete &&
            spotifyUnplayableGap > 0 &&
            !wants1x75Pool &&
            playlistIds.length === 1 ? (
              <span className="round-planner-bucket__meta-muted">
                {' '}
                · {spotifyUnplayableGap} Spotify row{spotifyUnplayableGap !== 1 ? 's' : ''} not playable
                (removed or unavailable); {poolCount} usable for this pattern
              </span>
            ) : null}
            {poolCount > 0 && poolCount < focused.songCount && playlistIds.length === 5 ? (
              <span className="round-planner-bucket__meta-muted">
                {' '}
                · 5×15 uses 75 unique tracks across columns (duplicates across playlists are dropped)
              </span>
            ) : null}
          </div>
        ) : null}

        {showAdvanced ? (
        <div className="round-planner-bucket__actions">
          {!hostControlsHydrating && !isLive && focused.status !== 'completed' && canStartRound(focused) ? (
            <button
              type="button"
              className="round-planner-btn round-planner-btn--grow round-planner-btn--start"
              onClick={() => onStartRound(index)}
            >
              <Play className="w-3 h-3" aria-hidden />
              Start round
            </button>
          ) : null}
          {rounds.length > 1 && focused.status !== 'active' ? (
            <button
              type="button"
              className="round-planner-btn round-planner-btn--icon"
              onClick={() => removeRound(index)}
              aria-label={`Remove ${focused.name}`}
            >
              <Trash2 className="w-4 h-4" aria-hidden />
            </button>
          ) : null}
        </div>
        ) : null}
      </div>

      {showCriteria ? (
      <RoundBuilderPlaybackPanel
        snippetLength={snippetLength}
        onSnippetLengthChange={onSnippetLengthChange}
        randomStarts={randomStarts}
        onRandomStartsChange={onRandomStartsChange}
      />
      ) : null}
      </div>
    </div>
  );
}

export default RoundPlanner;
