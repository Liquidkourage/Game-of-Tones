import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { TitleHoverPopLayer, useTitlePop } from './TitleHoverPop';
import { motion } from 'framer-motion';
import {
  Play,
  Pause,
  SkipForward,
  Music,
  Trophy,
  Plus,
  X,
  Gamepad2,
  Link2,
  Monitor,
  BookOpen,
  Image as ImageIcon,
  ListMusic,
  ListPlus,
  ListChecks,
  CalendarRange,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
  Users,
  Globe,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  PartyPopper,
  Flag,
  Pencil,
  Maximize2,
  AppWindow,
  Check,
  Sparkles,
  Radio,
  Printer,
  Save,
  Eraser,
  Settings,
  Settings2,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  RefreshCw,
} from 'lucide-react';
import io from 'socket.io-client';
import { API_BASE, SOCKET_URL, ENABLE_YOUTUBE_MUSIC, ENABLE_APPLE_MUSIC } from '../config';
import { hostFetch, getHostJwt, setHostJwt, clearHostJwt, apiOrigin, browserGoogleLoginUrl } from '../utils/hostFetch';
import {
  BingoPattern,
  BINGO_PATTERNS,
  getPatternDisplayName,
  getPatternHintLabel,
  getSavedCustomPatterns,
  PATTERN_OPTIONS,
  saveCustomPattern,
  updateCustomPattern,
  SavedCustomPattern,
  CompositeClausePreset,
  PatternCompositeSpec,
  COMPOSITE_CLAUSE_PRESETS,
  DEFAULT_COMPOSITE_SPEC,
  normalizePatternComposite,
  normalizeLinesRequired,
  hostPatternLegitProgress,
  clauseSupportsMatchVariants,
  describeCompositePatternAudienceSentence,
  type SavedCompositePattern,
  getSavedCompositePatterns,
  saveCompositePattern,
  deleteSavedCompositePattern,
} from '../patternDefinitions';
import {
  pullOrgSharedHostAssets,
  pushOrgSharedHostAssets,
  type OrgSharedPlaylistRef,
} from '../utils/orgSharedHostAssets';
import CustomPatternModal, {
  type CustomPatternSaveMode,
  type CustomPatternSavePayload,
} from './CustomPatternModal';
import CombinedPatternModal from './CombinedPatternModal';
import SongAliasModal from './SongAliasModal';
import RoundPlaylistTracksModal, { type RoundPeekTrack } from './RoundPlaylistTracksModal';
import {
  displayTitleForSong,
  displayArtistForSong,
  patchSquaresWithAlias,
  patchSquaresClearAlias,
  type SongAliases,
} from '../utils/songAliasDisplay';
import HostAcknowledgeModal, { type HostAckVariant } from './HostAcknowledgeModal';
import BingoPoolList from './BingoPoolList';
import {
  DEFAULT_PLAYLIST_TITLE_FLAGS,
  DEFAULT_BINGO_COLUMN_LETTERS,
  normalizeBingoColumnLetters,
  normalizeBingoWinPolicy,
  normalizeGameLayout,
  normalizeMaxPlayerBingoCards,
  loadHostPreferences,
  saveHostPreferences,
  sanitizeHostPreferences,
  type BingoWinPolicy,
  type GameLayout,
  type HostPreferencesV1,
} from '../utils/hostPreferences';
import { isSpotifyJamDevice, pickPreferredPlaybackDevice } from '../utils/spotifyDevices';
import { HostYoutubeMusicSection } from './HostYoutubeMusicSection';
import { HostYoutubeMusicPlaylistLibrary, type YoutubeMixPlaylistRow } from './HostYoutubeMusicPlaylistLibrary';
import { HostYoutubeIframePlayer, primeYoutubeHostPlaybackAudioUnlock } from './HostYoutubeIframePlayer';
import { HostAppleMusicSection } from './HostAppleMusicSection';
import HostSpotifyAppSetup from './HostSpotifyAppSetup';
import { HostAppleMusicPlaylistLibrary, type AppleMixPlaylistRow } from './HostAppleMusicPlaylistLibrary';
import { HostAppleMusicPlayer, type AppleHostPlayback, primeAppleMusicHostPlayback } from './HostAppleMusicPlayer';
import RoundPlanner from './RoundPlanner';
import { SpotifyExplicitBadge } from './SpotifyExplicitBadge';
import { cleanArtistName, cleanSongTitle } from '../utils/songTitleCleaner';
import { youtubeTrackDisplayFields, youtubeBingoSquareDisplay } from '../utils/youtubeTrackDisplay';
import {
  ladderIsActiveClient,
  normalizePatternPrizeLadder,
  openStagesSummary,
  verificationAwardLabel,
  verificationAwardPositions,
  type PatternPrizeStage,
} from '../utils/patternPrizeLadder';
import {
  buildPrintableBingoPdfBlob,
  clampPrintableCardCount,
  confirmLargePrintableExport,
  normalizeCardsPerPage,
  normalizePrintableCardPacking,
  type PrintableCard,
  type PrintableCardPacking,
  type PrintablePdfSection,
} from '../utils/printableBingoPdf';
import {
  buildOfflineShowPackPdfBlob,
  type OfflineShowPackRound,
} from '../utils/offlineShowPackPdf';
import {
  playlistDisplayParts,
  printablePlaylistLabelsFromNames,
  roundPatternLabelForPrint,
  roundPrintablePdfSubtitle,
} from '../utils/roundPrintLabels';
import { buildRoundCallSheetPdfBlob } from '../utils/printRoundCallSheetPdf';
import {
  normalizePublicDisplayTitleRevealMode,
  type PublicDisplayTitleRevealMode,
} from '../utils/publicDisplayTitleReveal';
import {
  canonicalPlaylistIdForMatch,
  computeEffectiveBingoPoolPreview,
  effectiveBingoPoolSongsForMix,
  type PoolPreviewOpts,
} from '../utils/effectiveBingoPoolPreview';
import {
  playlistCountAllowed,
  resolveColumnSongs,
  resolveListSongs,
  roundPoolLayout,
  type RoundPoolLayout,
} from '../utils/poolSizeSettings';
import {
  applyCleanEditProposals,
  loadRememberedCleanSwaps,
  saveRememberedCleanSwaps,
  type CleanEditProposal,
} from '../utils/cleanEditSwaps';
import { getYoutubeHostPlaybackChannelName } from '../utils/youtubeHostPlaybackChannel';
import { applyPlaylistIdOrder, sortRoundPlaylistsByBingoColumns } from '../utils/roundPlaylistOrder';
import { shuffleSongs } from '../utils/shuffleSongs';
import { previewFiveByFifteenPool } from '../utils/fiveByFifteenAssign';
import { validateSongTitle, validateSongTitleSync, getValidationMessage, getValidationColor } from '../utils/songTitleValidator';
import './HostView.css';
import './HostGlassTheme.css';
import HostGameDashboard from './HostGameDashboard';
import HostPlaylistAvailabilityWarnings, {
  buildPlaylistAvailabilityIssues,
} from './HostPlaylistAvailabilityWarnings';
import type { HostGlassNavId } from '../host/hostGlassNav';
import { HOST_GLASS_NAV_ITEMS, parseHostGlassNavTab } from '../host/hostGlassNav';
import { appendHostActivity, type HostActivityEntry } from '../host/hostActivityLog';
import {
  clearActiveHostRoom,
  hostRoomExpectsLiveRecovery,
  mergeHostGameStateFromRoomPayload,
  persistActiveHostRoomFromPayload,
  roomPayloadIndicatesLiveRound,
  shouldClearHostAwaitingLiveSync,
  writeActiveHostRoom,
} from '../utils/hostRoomRecovery';
import { acquireHostRoomSocket, scheduleReleaseHostRoomSocket } from '../utils/hostRoomSocket';
import HostPlayersPanel from './host/HostPlayersPanel';
import HostRequestsPanel from './host/HostRequestsPanel';
import HostSettingsPanel from './host/HostSettingsPanel';
import { readFeatureFlagView, type HostFeatureFlagView } from './host/HostLabsPanel';
import CleanEditReview from './host/CleanEditReview';
import HostPreShowChecklist, { type PreShowCheckItem } from './host/HostPreShowChecklist';
import HostRoundTimeline from './host/HostRoundTimeline';
import HostNightBoardPanel from './host/HostNightBoardPanel';
import HostPlayerFeedbackList, {
  type PlayerFeedbackEntry,
} from './host/HostPlayerFeedbackList';
import {
  mergeHostTipActivity,
  normalizeHostTipActivityEntry,
  tipCountsTowardNightGoal,
  type HostTipActivityEntry,
  type HostTipGrantTarget,
  type HostTipNightProgress,
} from './host/HostTipActivityList';
import PlayerAvatar from './PlayerAvatar';
import HostSubmodalPortal from './HostSubmodalPortal';
import HostSponsorScreenPanel, { type SponsorScreenConfig } from './host/HostSponsorScreenPanel';
import HostPoolQualityReport from './host/HostPoolQualityReport';
import HostGameLivePanel from './host/HostGameLivePanel';
import HostDisplayExtrasPanel from './host/HostDisplayExtrasPanel';
import type { HostSetupStep } from './host/HostSetupFlow';
import HostSetupStatusStrip from './host/HostSetupStatusStrip';
import HostGameModeBanner from './host/HostGameModeBanner';
import HostQuickBar from './host/HostQuickBar';
import HostSetupPlayStep from './host/HostSetupPlayStep';
import HostPlaylistRoundAssignMenu from './host/HostPlaylistRoundAssignMenu';
import HostSelectedRoundPanel from './host/HostSelectedRoundPanel';
import HostRoundsTabWorkspace from './host/HostRoundsTabWorkspace';
import HostSetupTabWorkspace from './host/HostSetupTabWorkspace';
import HostTutorial from './host/HostTutorial';
import { HOST_TUTORIAL_STEPS } from '../host/hostTutorialSteps';
import {
  isHostTutorialCompleted,
  isHostTutorialSuggestionDismissed,
  resetHostTutorialProgress,
  setHostTutorialCompleted,
  setHostTutorialSuggestionDismissed,
} from '../host/hostTutorialStorage';
import './host/HostSetupFlow.css';
import './host/HostSetupCockpit.css';
import './host/HostPlaylistLibrary.css';
import './host/HostRoundsTabWorkspace.css';
import './host/HostSetupTabWorkspace.css';
import './host/HostTutorial.css';
import './HostFormControls.css';

const MAX_CUSTOM_PATTERN_NAME_EMIT = 80;
const SPOTIFY_SKIP_AUTO_CONNECT_KEY = 'spotify_skip_auto_connect';
const HOST_FEEDBACK_LIMIT = 500;

type SongRequestEntry = {
  id: string;
  playerName: string;
  avatar?: string;
  title: string;
  artist: string;
  submittedAt: number;
  status: 'pending' | 'approved' | 'rejected';
  moderatedAt?: number;
  resolvedSong?: Song;
  fromHost?: boolean;
};

function normalizeSongRequestEntry(raw: any): SongRequestEntry | null {
  const id = typeof raw?.id === 'string' ? raw.id : '';
  const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
  const submittedAt = Number(raw?.submittedAt);
  const status =
    raw?.status === 'approved' || raw?.status === 'rejected' ? raw.status : 'pending';
  if (!id || !title || !Number.isFinite(submittedAt)) return null;
  const resolved = raw?.resolvedSong;
  const albumIdRaw =
    resolved?.albumId != null
      ? String(resolved.albumId).trim()
      : resolved?.spotifyContextAlbumId != null
        ? String(resolved.spotifyContextAlbumId).trim()
        : '';
  const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
  const resolvedSong =
    typeof resolved?.id === 'string' &&
    typeof resolved?.name === 'string' &&
    typeof resolved?.artist === 'string'
      ? {
          id: resolved.id,
          name: resolved.name,
          artist: resolved.artist,
          duration: Number.isFinite(Number(resolved.duration)) ? Number(resolved.duration) : undefined,
          explicit: resolved.explicit === true,
          ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
        }
      : undefined;
  return {
    id,
    playerName:
      typeof raw?.playerName === 'string' && raw.playerName.trim() ? raw.playerName.trim() : 'Player',
    avatar: typeof raw?.avatar === 'string' ? raw.avatar.trim() : '',
    title,
    artist: typeof raw?.artist === 'string' ? raw.artist.trim() : '',
    submittedAt,
    status,
    moderatedAt: Number.isFinite(Number(raw?.moderatedAt)) ? Number(raw.moderatedAt) : undefined,
    ...(resolvedSong ? { resolvedSong } : {}),
    ...(raw?.fromHost === true ? { fromHost: true } : {}),
  };
}

function mergeSongRequests(current: SongRequestEntry[], incoming: unknown): SongRequestEntry[] {
  const next = new Map(current.map((entry) => [entry.id, entry]));
  const rows = Array.isArray(incoming) ? incoming : [incoming];
  rows.forEach((raw) => {
    const entry = normalizeSongRequestEntry(raw);
    if (entry) next.set(entry.id, entry);
  });
  return Array.from(next.values())
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .slice(-500);
}

function hostFeedbackStorageKey(roomId: string): string {
  return `tempo-player-feedback-${roomId}`;
}

function normalizePlayerFeedbackEntry(raw: any): PlayerFeedbackEntry | null {
  const message = typeof raw?.message === 'string' ? raw.message.trim() : '';
  const submittedAt = Number(raw?.submittedAt);
  if (!message || !Number.isFinite(submittedAt) || submittedAt <= 0) return null;
  const playerName =
    typeof raw?.playerName === 'string' && raw.playerName.trim()
      ? raw.playerName.trim()
      : 'Player';
  return {
    id:
      typeof raw?.id === 'string' && raw.id
        ? raw.id
        : `${submittedAt}-${playerName}-${message}`,
    playerName,
    avatar: typeof raw?.avatar === 'string' ? raw.avatar.trim() : '',
    message,
    submittedAt,
  };
}

function mergePlayerFeedback(
  current: PlayerFeedbackEntry[],
  incoming: unknown,
): PlayerFeedbackEntry[] {
  const next = new Map(current.map((entry) => [entry.id, entry]));
  if (Array.isArray(incoming)) {
    incoming.forEach((raw) => {
      const entry = normalizePlayerFeedbackEntry(raw);
      if (entry) next.set(entry.id, entry);
    });
  } else {
    const entry = normalizePlayerFeedbackEntry(incoming);
    if (entry) next.set(entry.id, entry);
  }
  return Array.from(next.values())
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .slice(-HOST_FEEDBACK_LIMIT);
}

function readHostFeedback(roomId?: string): PlayerFeedbackEntry[] {
  if (!roomId) return [];
  try {
    return mergePlayerFeedback(
      [],
      JSON.parse(localStorage.getItem(hostFeedbackStorageKey(roomId)) || '[]'),
    );
  } catch {
    return [];
  }
}

function feedbackExportText(
  roomId: string | undefined,
  feedback: PlayerFeedbackEntry[],
): string {
  const lines = [
    'Tempo player feedback',
    `Room: ${roomId || 'unknown'}`,
    `Exported: ${new Date().toISOString()}`,
    `Messages: ${feedback.length}`,
    '',
  ];
  feedback.forEach((entry) => {
    lines.push(`[${new Date(entry.submittedAt).toISOString()}] ${entry.playerName}`);
    lines.push(entry.message, '');
  });
  return lines.join('\r\n');
}

function positionsKeyForMatch(arr: readonly string[]): string {
  return [...arr].sort().join(',');
}

/** Map server playback / finalized-order / mix-finalized rows to host `Song` list. */
function songsFromServerPlaybackPayload(order: unknown): Song[] {
  if (!Array.isArray(order)) return [];
  return order
    .map((o: any) => {
      const id = o?.id;
      if (id == null || String(id).trim() === '') return null;
      const durationRaw = o?.duration_ms ?? o?.duration;
      const durationNum = Number(durationRaw);
      const duration =
        Number.isFinite(durationNum) && durationNum > 0 ? durationNum : undefined;
      return {
        id: String(id),
        name: typeof o?.name === 'string' ? o.name : '',
        artist: typeof o?.artist === 'string' ? o.artist : '',
        ...(duration != null ? { duration } : {}),
        explicit: o?.explicit === true,
        youtubeMusic: o?.youtubeMusic === true,
        appleMusic: o?.appleMusic === true,
        sourcePlaylistId: o?.sourcePlaylistId != null ? String(o.sourcePlaylistId) : undefined,
        sourcePlaylistName: typeof o?.sourcePlaylistName === 'string' ? o.sourcePlaylistName : undefined,
        originPlaylistName:
          typeof o?.originPlaylistName === 'string' && o.originPlaylistName.trim() !== ''
            ? o.originPlaylistName.trim()
            : undefined,
        ...((() => {
          const albumIdRaw =
            o?.spotifyContextAlbumId != null
              ? String(o.spotifyContextAlbumId).trim()
              : o?.albumId != null
                ? String(o.albumId).trim()
                : '';
          const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : '';
          const ctxPlRaw =
            o?.spotifyContextPlaylistId != null ? String(o.spotifyContextPlaylistId).trim() : '';
          const spotifyContextPlaylistId = /^[A-Za-z0-9]{22}$/.test(ctxPlRaw) ? ctxPlRaw : '';
          return {
            ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
            ...(spotifyContextPlaylistId ? { spotifyContextPlaylistId } : {}),
          };
        })()),
      } as Song;
    })
    .filter((s): s is Song => s != null);
}

/** Match projector/player sync payloads so host refresh shows aliased titles immediately. */
function displayTitleFromSyncedSong(song: {
  name?: string;
  customSongName?: string | null;
} | null | undefined): string {
  if (!song) return '';
  const custom = song.customSongName;
  if (custom != null && String(custom).trim() !== '') return String(custom);
  return cleanSongTitle(String(song.name || ''));
}

function displayArtistFromSyncedSong(song: {
  artist?: string;
  customArtistName?: string | null;
} | null | undefined): string {
  if (!song) return '';
  const custom = song.customArtistName;
  if (custom != null && String(custom).trim() !== '') return cleanArtistName(String(custom));
  return typeof song.artist === 'string' ? cleanArtistName(song.artist) : '';
}

function normalizeSyncedSongForHost(song: any): Song | null {
  if (!song || typeof song !== 'object') return null;
  const id = song.id != null ? String(song.id).trim() : '';
  if (!id) return null;
  return {
    id,
    name: displayTitleFromSyncedSong(song),
    artist: displayArtistFromSyncedSong(song),
    ...(Number.isFinite(Number(song.duration_ms ?? song.duration)) &&
    Number(song.duration_ms ?? song.duration) > 0
      ? { duration: Number(song.duration_ms ?? song.duration) }
      : {}),
    explicit: song.explicit === true,
    youtubeMusic: song.youtubeMusic === true,
    sourcePlaylistId: song.sourcePlaylistId != null ? String(song.sourcePlaylistId) : undefined,
    sourcePlaylistName: typeof song.sourcePlaylistName === 'string' ? song.sourcePlaylistName : undefined,
    ...(song.cleanEditPlayback === 'album' ? { cleanEditPlayback: 'album' as const } : {}),
    ...(typeof song.spotifyTrackName === 'string' ? { spotifyTrackName: song.spotifyTrackName } : {}),
    ...(typeof song.spotifyTrackArtist === 'string' ? { spotifyTrackArtist: song.spotifyTrackArtist } : {}),
    ...(typeof song.albumId === 'string' ? { albumId: song.albumId, spotifyContextAlbumId: song.albumId } : {}),
    originPlaylistName:
      typeof song.originPlaylistName === 'string' && song.originPlaylistName.trim() !== ''
        ? song.originPlaylistName.trim()
        : undefined,
  };
}

function normalizeRoomGameStateForHost(gameState: unknown): 'waiting' | 'playing' | 'ended' {
  if (gameState === 'ended') return 'ended';
  if (gameState === 'playing' || gameState === 'paused_for_verification' || gameState === 'paused') {
    return 'playing';
  }
  return 'waiting';
}

/** Saved-pattern display name for server sync (projector / clients). Never empty when mask is set. */
function customPatternDisplayNameForEmit(
  mask: readonly string[],
  selected: SavedCustomPattern | null | undefined,
  savedList: SavedCustomPattern[],
  fallbackName?: string | null,
): string | undefined {
  if (!mask.length) return undefined;
  const key = positionsKeyForMatch(mask);
  const fromSelected =
    selected && positionsKeyForMatch(selected.positions) === key ? selected.name?.trim() : '';
  if (fromSelected) return fromSelected.slice(0, MAX_CUSTOM_PATTERN_NAME_EMIT);
  const hit = savedList.find((sp) => positionsKeyForMatch(sp.positions) === key);
  const n = hit?.name?.trim();
  if (n) return n.slice(0, MAX_CUSTOM_PATTERN_NAME_EMIT);
  const fb = typeof fallbackName === 'string' ? fallbackName.trim() : '';
  if (fb) return fb.slice(0, MAX_CUSTOM_PATTERN_NAME_EMIT);
  return 'Custom shape';
}

interface Playlist {
  id: string;
  name: string;
  tracks: number;
  description?: string;
  public?: boolean;
  collaborative?: boolean;
  owner?: string;
  /** Set after a full playlist-tracks fetch for this id in this session (Finalize / setlist build). */
  hasExplicitTracks?: boolean;
  /** Unique tracks loaded this session (may be less than Spotify list total until fetched). */
  tracksLoaded?: number;
  /** Rows dropped while loading — deleted/null on Spotify. */
  tracksRemoved?: number;
  /** Rows dropped — Spotify marked not playable in host market. */
  tracksUnplayable?: number;
  unplayableSamples?: Array<{ reason: string; name?: string; artist?: string }>;
  /** Track list loaded via server catalog token (LK-owned allowlisted playlists). */
  catalog?: boolean;
  /** User library via YouTube Music / YouTube Data API (playlist items are videos). */
  youtubeMusic?: boolean;
  /** User library via Apple Music / MusicKit (catalog song ids). */
  appleMusic?: boolean;
  /** Injected from org co-host shelf (always visible in Picks, not title-flag filtered). */
  orgShared?: boolean;
}

/** Default / allowed page sizes for Plan Rounds playlist library navigation. */
const PLAYLIST_LIBRARY_PAGE_SIZE_OPTIONS = [15, 25, 50] as const;
const PLAYLIST_LIBRARY_PAGE_SIZE_KEY = 'tempo_host_playlist_library_page_size';

function readPlaylistLibraryPageSize(): number {
  try {
    const raw = localStorage.getItem(PLAYLIST_LIBRARY_PAGE_SIZE_KEY);
    const n = raw != null ? parseInt(raw, 10) : NaN;
    if ((PLAYLIST_LIBRARY_PAGE_SIZE_OPTIONS as readonly number[]).includes(n)) return n;
  } catch {
    /* ignore */
  }
  return 25;
}

/** First letter bucket for A–Z jump (non A–Z → "#"). */
function playlistLibraryLetterBucket(name: unknown): string {
  const c = String(name || '')
    .trim()
    .charAt(0)
    .toUpperCase();
  if (c >= 'A' && c <= 'Z') return c;
  return '#';
}

/** Visible title used for name-sort + A–Z (respects Short names / title-flag strip). */
function playlistLibraryDisplayTitle(
  playlist: { name?: string; tracks?: number },
  stripPrefix: boolean,
  flags: string[],
): string {
  const raw = stripPrefix
    ? stripTitleFlagPrefix(String(playlist.name || ''), flags)
    : String(playlist.name || '');
  const { title } = playlistDisplayParts(raw, playlist.tracks ?? 0);
  return (title || playlist.name || '').trim();
}

/** In-process Web API 429 cool-down (from GET /api/spotify/status and error bodies). */
type WebApiQuarantineState =
  | { active: false }
  | {
      active: true;
      remainingSec: number;
      source?: string;
      sourceDescription?: string;
      spotifyRetryAfterSec: number | null;
      effectiveCooldownSec?: number;
      inProcessMaxCooldownSec?: number;
      spotifyRetryCapped?: boolean;
    };

function normalizeWebApiQuarantine(raw: unknown): WebApiQuarantineState {
  if (!raw || typeof raw !== 'object') return { active: false };
  const o = raw as Record<string, unknown>;
  if (o.active !== true) return { active: false };
  return {
    active: true,
    remainingSec: Math.max(0, typeof o.remainingSec === 'number' ? o.remainingSec : 0),
    source: typeof o.source === 'string' ? o.source : undefined,
    sourceDescription: typeof o.sourceDescription === 'string' ? o.sourceDescription : undefined,
    spotifyRetryAfterSec:
      typeof o.spotifyRetryAfterSec === 'number' && o.spotifyRetryAfterSec > 0 ? o.spotifyRetryAfterSec : null,
    effectiveCooldownSec: typeof o.effectiveCooldownSec === 'number' ? o.effectiveCooldownSec : undefined,
    inProcessMaxCooldownSec: typeof o.inProcessMaxCooldownSec === 'number' ? o.inProcessMaxCooldownSec : 900,
    spotifyRetryCapped: o.spotifyRetryCapped === true,
  };
}

const MAX_EVENT_ROUNDS = 12;

/** Host DOM toasts — stacked top-right so concurrent messages stay readable. */
const HOST_DOM_TOAST_STACK: HTMLDivElement[] = [];
const HOST_DOM_TOAST_BASE_TOP_PX = 20;
const HOST_DOM_TOAST_GAP_PX = 10;

function layoutHostDomToasts() {
  let top = HOST_DOM_TOAST_BASE_TOP_PX;
  for (const el of HOST_DOM_TOAST_STACK) {
    el.style.top = `${top}px`;
    top += el.offsetHeight + HOST_DOM_TOAST_GAP_PX;
  }
}

/** Non-blocking stand-in for window.alert so a notice cannot freeze the host screen. */
function hostNotice(message: unknown) {
  const text = String(message ?? '')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!text) return;
  const lower = text.toLowerCase();
  const type: 'info' | 'success' | 'warn' | 'error' =
    /fail|error|could not|couldn't|cannot|can't|not connected|not available|please /.test(lower)
      ? 'error'
      : /success|saved|created|ready|loaded/.test(lower)
        ? 'success'
        : 'warn';
  pushHostDomToast(text, type, text.length > 160 ? 7000 : 4500);
}

function pushHostDomToast(
  message: string,
  type: 'info' | 'success' | 'warn' | 'error' = 'info',
  durationMs = 3000,
) {
  const toast = document.createElement('div');
  const icons = { info: 'i', success: 'OK', warn: '!', error: '!' };
  const colors = {
    info: '#00aaff',
    success: '#00ff88',
    warn: '#ffaa00',
    error: '#ff4444',
  };

  toast.textContent = `${icons[type]} ${message}`;
  Object.assign(toast.style, {
    position: 'fixed',
    top: `${HOST_DOM_TOAST_BASE_TOP_PX}px`,
    right: '20px',
    maxWidth: 'min(420px, calc(100vw - 40px))',
    background: colors[type],
    color: type === 'warn' ? '#000' : '#fff',
    padding: '12px 20px',
    borderRadius: '8px',
    fontWeight: 'bold',
    fontSize: '14px',
    lineHeight: '1.35',
    zIndex: '10000',
    boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
    transition: 'top 0.2s ease, opacity 0.3s ease',
  });

  HOST_DOM_TOAST_STACK.push(toast);
  document.body.appendChild(toast);
  layoutHostDomToasts();

  window.setTimeout(() => {
    toast.style.opacity = '0';
    window.setTimeout(() => {
      const idx = HOST_DOM_TOAST_STACK.indexOf(toast);
      if (idx >= 0) HOST_DOM_TOAST_STACK.splice(idx, 1);
      try {
        toast.remove();
      } catch {
        /* already gone */
      }
      layoutHostDomToasts();
    }, 300);
  }, durationMs);
}

function ensureEventRoundNames(rounds: EventRound[]): EventRound[] {
  let standardIndex = 0;
  return rounds.map((round) => {
    const kind =
      round.kind === 'leftovers' || round.playlistIds?.includes(LEFTOVERS_PLAYLIST_ID)
        ? 'leftovers'
        : round.kind === 'requests' || round.playlistIds?.includes(REQUESTS_PLAYLIST_ID)
          ? 'requests'
          : 'standard';
    if (kind !== 'standard') {
      return { ...round, kind, name: kind === 'leftovers' ? 'Leftovers' : 'Requests' };
    }
    standardIndex += 1;
    return { ...round, kind: round.kind === 'standard' ? 'standard' : undefined, name: `Round ${standardIndex}` };
  });
}

interface Song {
  id: string;
  name: string;
  artist: string;
  duration?: number; // Make duration optional
  /** Spotify: track has explicit content */
  explicit?: boolean;
  /** Playback uses host YouTube iframe (video id in `id`). */
  youtubeMusic?: boolean;
  /** Playback uses host MusicKit JS (catalog song id in `id`). */
  appleMusic?: boolean;
  sourcePlaylistId?: string;
  sourcePlaylistName?: string;
  /** Original playlist before remapping into the night-wide Leftovers virtual playlist. */
  originPlaylistName?: string;
  /**
   * Real Spotify playlist id for Connect context_uri when sourcePlaylistId is virtual
   * (__requests__ / __leftovers__). Leftovers preserve the prior round’s playlist here.
   */
  spotifyContextPlaylistId?: string;
  /**
   * Spotify album id for Connect context_uri when no real playlist context exists
   * (Requests meta-round tracks approved from search).
   */
  albumId?: string;
  spotifyContextAlbumId?: string;
  /** Audience requester label(s) for Requests meta-round projector copy. */
  requestedBy?: string;
  requestedByNames?: string[];
  /** Full YouTube `snippet.title` when loaded from Data API; finalize reconciliation uses this. */
  youtubeRawTitle?: string;
  /** Canonical title/artist from optional iTunes pass + disk cache at finalize. */
  catalogDisplayVerified?: boolean;
  /** Play this clean edit from its album. The source playlist does not contain that recording. */
  cleanEditPlayback?: 'album';
  /** Spotify's title for the recording that actually plays, when the card keeps another name. */
  spotifyTrackName?: string;
  spotifyTrackArtist?: string;
  replacedExplicitId?: string;
}

interface EventRound {
  id: string;
  name: string;
  kind?: 'standard' | 'leftovers' | 'requests';
  playlistIds: string[];
  playlistNames: string[];
  songCount: number;
  status: 'completed' | 'active' | 'planned' | 'unplanned';
  startedAt?: number;
  completedAt?: number;
  /** Winning pattern for this round (live game + printable PDF free-space toggle when set). */
  bingoPattern?: BingoPattern;
  /** Required when `bingoPattern === 'custom'` (saved-pattern squares). */
  customPatternMask?: string[];
  /** Display name for custom shape (projector / host labels). */
  customPatternName?: string;
  /** Required when `bingoPattern === 'composite'` (AND/OR clauses). */
  patternComposite?: PatternCompositeSpec;
  /** When `bingoPattern === 'line'`: how many distinct rows/columns/diagonals must be complete (1–6). */
  linesRequired?: number;
  /** Custom pattern: allow the stored base mask and its logical inverse. */
  customMatchReverse?: boolean;
  /** Custom pattern: allow rotated placements when matching (stored per round). */
  customMatchAllowRotation?: boolean;
  /** Custom pattern: allow mirrored placements when matching (stored per round). */
  customMatchAllowMirror?: boolean;
  /** Custom pattern: painted shape may win at any translated placement on the 5×5. */
  customMatchAnywhere?: boolean;
  /** When set, overrides host-wide free-space for this round; omit to inherit the Bingo Pattern checkbox. */
  freeSpaceEnabled?: boolean;
  /** Frozen finalized subset for this round (tracks + gameplay knobs at save time). Enables offline PDF from snapshot. */
  savedMixSnapshot?: SavedRoundMixSnapshot;
  /** Stamped when the round completes: played ids + unplayed pool tracks. Feeds the night-wide Leftovers virtual playlist. */
  playRecap?: RoundPlayRecap;
  /** Optional prize label for this round (shown on projector + night winners board). */
  prize?: string;
  /** Parallel prize stages (≥2 enables multi-winner ladder for this round). null clears ladder mode. */
  patternPrizeLadder?: PatternPrizeStage[] | null;
  /** Stamped when this event round completes (survives refresh; pairs with server roundWinners). */
  winnerName?: string;
  winnerAvatar?: string;
  /**
   * columns = five playlists, one per card column.
   * one_list = blend every assigned playlist into one carousel pool.
   * Omitted: five playlists mean columns, anything else means one list.
   */
  poolLayout?: RoundPoolLayout;
}

interface RoundPlayRecap {
  playedSongIds: string[];
  /** Full call order with titles (for lists + Spotify playlist at round end). */
  playedSongs?: Array<{ id: string; name: string; artist: string }>;
  /** Finalized-pool tracks that were never called in this round. */
  leftoverSongs: Song[];
  /** Auto-created Spotify playlist of this round's played tracks (if connected). */
  spotifyPlayedPlaylistId?: string;
  spotifyPlayedPlaylistName?: string;
  spotifyPlayedPlaylistUrl?: string;
  /** Host-requested Spotify playlist of the full #1–N call/play order (not just played). */
  spotifyCallOrderPlaylistId?: string;
  spotifyCallOrderPlaylistName?: string;
  spotifyCallOrderPlaylistUrl?: string;
}

/** Spotify Web API track ids are 22 alphanumeric chars (not YouTube/Apple ids). */
function isLikelySpotifyTrackId(id: string): boolean {
  return /^[A-Za-z0-9]{22}$/.test(String(id || '').trim());
}

/** Preserve call order; drop non-Spotify / duplicate ids. */
function spotifyTrackIdsInPlayOrder(
  songs: Array<{ id?: string } | null | undefined>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const song of songs) {
    const id = String(song?.id || '').trim();
    if (!id || !isLikelySpotifyTrackId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function normalizePlayedSongEntry(
  raw: { id?: string; name?: string; artist?: string } | string,
): { id: string; name: string; artist: string } | null {
  if (typeof raw === 'string') {
    const id = raw.trim();
    return id ? { id, name: '', artist: '' } : null;
  }
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : '',
    artist: typeof raw.artist === 'string' ? raw.artist : '',
  };
}

/** Virtual library row built from completed rounds' unplayed tracks. Server-side `isInternalPlaylistId`
 *  (`__x__` ids) already skips Spotify fetches for it; tracks are sent embedded / via songList. */
const LEFTOVERS_PLAYLIST_ID = '__leftovers__';
const LEFTOVERS_PLAYLIST_NAME = 'Leftovers — unplayed tonight';
const REQUESTS_PLAYLIST_ID = '__requests__';
const REQUESTS_PLAYLIST_NAME = 'Requests — audience picks';

function isLeftoversPlaylistId(id: unknown): boolean {
  return String(id ?? '').trim() === LEFTOVERS_PLAYLIST_ID;
}

function isRequestsPlaylistId(id: unknown): boolean {
  return String(id ?? '').trim() === REQUESTS_PLAYLIST_ID;
}

function isMetaPlaylistId(id: unknown): boolean {
  return isLeftoversPlaylistId(id) || isRequestsPlaylistId(id);
}

/** Five columns need exactly 5 playlists. One list blends 1–12. */
function isValidRoundPlaylistCount(count: number, layout?: RoundPoolLayout | null): boolean {
  return playlistCountAllowed(count, roundPoolLayout(layout, count));
}

function roundPlaylistCountError(count: number, layout?: RoundPoolLayout | null): string {
  const resolved = roundPoolLayout(layout, count);
  if (resolved === 'columns') {
    return `Five columns needs exactly 5 playlists. This round has ${count}. Switch it to One list to blend a different number.`;
  }
  return `One list uses 1 to 12 playlists. This round has ${count}.`;
}

/** Mode-aware status line for assignment surfaces (structure only — track readiness is reported separately). */
function roundPlaylistStructureCopy(count: number, layout?: RoundPoolLayout | null): string {
  const resolved = roundPoolLayout(layout, count);
  if (count === 0) return 'Add playlists. Five columns needs 5. One list can blend 2 or more.';
  if (resolved === 'columns') return 'Five columns · one playlist per card column.';
  if (count === 1) return 'One list · this playlist is the whole round.';
  return `One list · ${count} playlists blended into one game.`;
}

/** Geometry implied by mix playlist layout when the snapshot was saved (informational + reload UX). */
type SavedMixGeometry = '5x15' | '1x75' | 'merged';

interface SavedRoundMixSnapshot {
  savedAt: number;
  /** Fisher–Yates order locked when Save round succeeds. Live playback and offline call lists use this sequence. */
  playOrder?: Song[];
  songs: Song[];
  mixGeometry: SavedMixGeometry;
  snippetLength: number;
  randomStarts: 'none' | 'early' | 'random';
  /** Playlist ids at save time — live pool UI ignores snapshot when this differs from the bucket. */
  playlistIdsAtSave?: string[];
  /** Layout locked at save. Missing on older snapshots. */
  poolLayout?: RoundPoolLayout;
  /** Songs per column locked at save. Missing means 15. */
  columnSongs?: number;
  /** One-list cap locked at save. Missing means 75. */
  listSongs?: number;
  /** One-list minimum locked at save. Missing means the card floor, so a short saved round is not forced to 75. */
  listSongMin?: number;
}

function poolSizePayloadForRound(
  round: EventRound | null | undefined,
  prefs: {
    columnSongs: number;
    columnSongsOff: boolean;
    listSongs: number;
    listSongsOff: boolean;
  },
  freeSpace: boolean,
): {
  poolLayout: RoundPoolLayout;
  columnSongSlots: number;
  listSongCap: number;
  listSongMin: number;
} {
  const count = round?.playlistIds?.length ?? 0;
  const snap = round?.savedMixSnapshot;
  const liveLayout = roundPoolLayout(round?.poolLayout, count);
  const liveColumn = resolveColumnSongs({ ...prefs, freeSpace });
  const liveList = resolveListSongs({ ...prefs, freeSpace });
  if (snap && (snap.columnSongs != null || snap.listSongs != null || snap.poolLayout)) {
    const slots = snap.columnSongs ?? 15;
    const cap = snap.listSongs ?? 75;
    const min = snap.listSongMin ?? (snap.mixGeometry === '1x75' ? cap : Math.min(cap, Math.max(24, snap.songs?.length || 25)));
    return {
      poolLayout: roundPoolLayout(snap.poolLayout ?? (snap.mixGeometry === '5x15' ? 'columns' : liveLayout), count),
      columnSongSlots: slots,
      listSongCap: cap,
      listSongMin: Math.min(cap, Math.max(24, min)),
    };
  }
  if (snap && (snap.mixGeometry === '5x15' || snap.mixGeometry === '1x75')) {
    return {
      poolLayout: snap.mixGeometry === '5x15' ? 'columns' : 'one_list',
      columnSongSlots: 15,
      listSongCap: 75,
      listSongMin: snap.mixGeometry === '1x75' ? 75 : Math.min(75, Math.max(24, snap.songs?.length || 25)),
    };
  }
  return {
    poolLayout: liveLayout,
    columnSongSlots: liveColumn.slots,
    listSongCap: liveList.cap,
    listSongMin: liveList.min,
  };
}

function livePoolSizeForRound(
  round: EventRound | null | undefined,
  prefs: {
    columnSongs: number;
    columnSongsOff: boolean;
    listSongs: number;
    listSongsOff: boolean;
  },
  freeSpace: boolean,
) {
  const count = round?.playlistIds?.length ?? 0;
  const column = resolveColumnSongs({ ...prefs, freeSpace });
  const list = resolveListSongs({ ...prefs, freeSpace });
  return {
    poolLayout: roundPoolLayout(round?.poolLayout, count),
    columnSongSlots: column.slots,
    listSongCap: list.cap,
    listSongMin: list.min,
  };
}

function poolPreviewOptsForRound(
  round: EventRound | null | undefined,
  prefs: {
    columnSongs: number;
    columnSongsOff: boolean;
    listSongs: number;
    listSongsOff: boolean;
  },
  freeSpace: boolean,
): PoolPreviewOpts {
  const size = poolSizePayloadForRound(round, prefs, freeSpace);
  return {
    poolLayout: size.poolLayout,
    columnSlots: size.columnSongSlots,
    listCap: size.listSongCap,
    listMin: size.listSongMin,
  };
}

function cloneSongForSnapshot(s: Song): Song {
  return {
    id: s.id,
    name: s.name,
    artist: s.artist,
    duration: s.duration,
    explicit: s.explicit,
    youtubeMusic: s.youtubeMusic,
    appleMusic: s.appleMusic,
    sourcePlaylistId: s.sourcePlaylistId,
    sourcePlaylistName: s.sourcePlaylistName,
    originPlaylistName: s.originPlaylistName,
    spotifyContextPlaylistId: s.spotifyContextPlaylistId,
    albumId: s.albumId,
    spotifyContextAlbumId: s.spotifyContextAlbumId,
    cleanEditPlayback: s.cleanEditPlayback,
    spotifyTrackName: s.spotifyTrackName,
    spotifyTrackArtist: s.spotifyTrackArtist,
    replacedExplicitId: s.replacedExplicitId,
    youtubeRawTitle: s.youtubeRawTitle,
    catalogDisplayVerified: s.catalogDisplayVerified,
  };
}

function shuffleSongsForLockedPlayOrder(songs: Song[]): Song[] {
  const shuffled = songs.map(cloneSongForSnapshot);
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function snapshotHasLockedPlayOrder(
  snapshot: SavedRoundMixSnapshot | null | undefined,
): snapshot is SavedRoundMixSnapshot & { playOrder: Song[] } {
  if (!snapshot?.songs?.length || !Array.isArray(snapshot.playOrder)) return false;
  if (snapshot.playOrder.length !== snapshot.songs.length) return false;
  const poolIds = new Set(snapshot.songs.map((song) => String(song.id || '').trim()).filter(Boolean));
  if (poolIds.size !== snapshot.songs.length) return false;
  const orderIds = snapshot.playOrder.map((song) => String(song.id || '').trim()).filter(Boolean);
  return orderIds.length === poolIds.size && new Set(orderIds).size === poolIds.size &&
    orderIds.every((id) => poolIds.has(id));
}

function playbackOrderForSnapshot(snapshot: SavedRoundMixSnapshot): Song[] {
  return snapshotHasLockedPlayOrder(snapshot) ? snapshot.playOrder : snapshot.songs;
}

function labelForCleanEditRound(round: EventRound): string {
  const names = (round.playlistNames || [])
    .map((name) => playlistDisplayParts(name).title)
    .filter(Boolean);
  return names.length ? `${round.name} · ${names.join(' · ')}` : round.name;
}

/** Normalize title/artist for night-wide leftovers dedup (same song, different Spotify ids). */
function normalizeTrackLabelForDedup(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^\s*got\s*[-–:]*\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function trackTitleArtistDedupKey(s: {
  id?: string;
  name?: string;
  artist?: string;
  customSongName?: string;
  customArtistName?: string;
}): string | null {
  const title = normalizeTrackLabelForDedup(s.customSongName || s.name || '');
  const artist = normalizeTrackLabelForDedup(s.customArtistName || s.artist || '');
  if (title && artist) return `${title}\0${artist}`;
  const id = String(s.id || '').trim();
  return id || null;
}

type TrackTitleArtistCollision = {
  title: string;
  artist: string;
  occurrences: Array<{
    id: string;
    playlistName: string;
    playlistId: string;
  }>;
};

/** Find Spotify rows that look like the same song but have different track ids. */
function findTrackTitleArtistCollisions(
  songs: Song[],
  playlists: Array<{ id: string; name: string }>,
): TrackTitleArtistCollision[] {
  const playlistNames = new Map(
    playlists.map((playlist) => [
      canonicalPlaylistIdForMatch(String(playlist.id)),
      playlist.name,
    ]),
  );
  const groups = new Map<
    string,
    {
      title: string;
      artist: string;
      occurrences: TrackTitleArtistCollision['occurrences'];
      seen: Set<string>;
    }
  >();

  for (const song of songs) {
    const id = String(song.id || '').trim();
    const key = trackTitleArtistDedupKey(song);
    if (!id || !key) continue;

    const playlistId = String(song.sourcePlaylistId || '').trim();
    const canonicalPlaylistId = playlistId
      ? canonicalPlaylistIdForMatch(playlistId)
      : '';
    const playlistName =
      song.sourcePlaylistName ||
      (canonicalPlaylistId ? playlistNames.get(canonicalPlaylistId) : '') ||
      'Unknown playlist';
    const occurrenceKey = `${id}\0${canonicalPlaylistId || playlistName}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        title: song.name || 'Unknown title',
        artist: song.artist || 'Unknown artist',
        occurrences: [],
        seen: new Set<string>(),
      };
      groups.set(key, group);
    }
    if (group.seen.has(occurrenceKey)) continue;
    group.seen.add(occurrenceKey);
    group.occurrences.push({ id, playlistName, playlistId });
  }

  return Array.from(groups.values())
    .filter((group) => new Set(group.occurrences.map((row) => row.id)).size > 1)
    .map(({ title, artist, occurrences }) => ({ title, artist, occurrences }))
    .sort((a, b) => `${a.artist}\0${a.title}`.localeCompare(`${b.artist}\0${b.title}`));
}

function confirmTrackTitleArtistCollisions(
  songs: Song[],
  playlists: Array<{ id: string; name: string }>,
): boolean {
  // 5×15 assign already prefers alternate tracks for same title+artist; only warn
  // about soft collisions that would still remain in the final 75.
  const poolForCheck: Song[] =
    playlists.length === 5 ? (previewFiveByFifteenPool(playlists, songs) as Song[]) : songs;
  const collisions = findTrackTitleArtistCollisions(poolForCheck, playlists);
  if (collisions.length === 0) return true;

  const maxShown = 12;
  const details = collisions.slice(0, maxShown).map((collision) => {
    const playlistCount = new Set(
      collision.occurrences.map((row) => row.playlistId || row.playlistName),
    ).size;
    const scope = playlistCount > 1 ? 'across playlists' : 'within one playlist';
    const rows = collision.occurrences
      .map((row) => `    • ${row.playlistName} — ID ${row.id}`)
      .join('\n');
    return `• ${collision.title} — ${collision.artist} (${scope})\n${rows}`;
  });
  if (collisions.length > maxShown) {
    details.push(`• …and ${collisions.length - maxShown} more collision(s)`);
  }

  return window.confirm(
    `Possible duplicate tracks found\n\n` +
      `These tracks have the same normalized title and artist but different IDs, ` +
      `and there weren’t enough alternate tracks to keep only one copy in the 5×15 pool.\n\n` +
      `${details.join('\n\n')}\n\n` +
      `Continue finalizing this mix?`,
  );
}

function buildPlayedAnywhereKeys(eventRounds: EventRound[], livePlayed: Song[]): Set<string> {
  const keys = new Set<string>();
  const addSong = (s: Song | null | undefined) => {
    if (!s) return;
    if (s.id) keys.add(`id:${s.id}`);
    const label = trackTitleArtistDedupKey(s);
    if (label) keys.add(`ta:${label}`);
  };
  for (const r of eventRounds) {
    const pool = r.savedMixSnapshot?.songs ?? [];
    for (const id of r.playRecap?.playedSongIds ?? []) {
      if (id) keys.add(`id:${id}`);
      addSong(pool.find((s) => s.id === id) ?? { id, name: '', artist: '' });
    }
  }
  for (const p of livePlayed) addSong(p);
  return keys;
}

function isTrackPlayedAnywhere(
  s: Song,
  playedKeys: Set<string>,
): boolean {
  if (s.id && playedKeys.has(`id:${s.id}`)) return true;
  const label = trackTitleArtistDedupKey(s);
  return !!(label && playedKeys.has(`ta:${label}`));
}

/** Round just transitioned to completed: record played ids + unplayed pool tracks for the Leftovers
 *  virtual playlist. Pool = first candidate containing the first played id (sanity), else first non-empty. */
function stampRoundPlayRecap(
  round: EventRound,
  playedRaw: Array<{ id: string; name?: string; artist?: string } | string>,
  poolCandidates: Array<Song[] | null | undefined>,
): EventRound {
  const parsed = playedRaw
    .map(normalizePlayedSongEntry)
    .filter((s): s is { id: string; name: string; artist: string } => s != null);
  const playedIds = parsed.map((s) => s.id);
  const pools = poolCandidates
    .map((p) => (Array.isArray(p) ? p : []))
    .filter((p) => p.length > 0);
  let pool = pools[0] ?? [];
  if (playedIds.length > 0) {
    const firstPlayed = playedIds[0];
    const containing = pools.find((p) => p.some((s) => s?.id === firstPlayed));
    if (containing) pool = containing;
  }
  const played = new Set(playedIds);
  const playedLabels = new Set<string>();
  const playedSongs = parsed.map((entry) => {
    const match = pool.find((s) => s?.id === entry.id);
    const row = {
      id: entry.id,
      name: entry.name || match?.name || '',
      artist: entry.artist || match?.artist || '',
    };
    const label = trackTitleArtistDedupKey(match ?? row);
    if (label) playedLabels.add(label);
    return row;
  });
  return {
    ...round,
    playRecap: {
      playedSongIds: [...playedIds],
      playedSongs,
      leftoverSongs: pool
        .filter((s) => {
          if (!s?.id || played.has(s.id)) return false;
          const label = trackTitleArtistDedupKey(s);
          if (label && playedLabels.has(label)) return false;
          return true;
        })
        .map(cloneSongForSnapshot),
    },
  };
}

function selectionPlaylistKey(playlists: Array<{ id: string }>): string {
  return [...playlists]
    .map((p) => String(p.id))
    .sort((a, b) => a.localeCompare(String(b)))
    .join('|');
}

/**
 * Reorder a mix to the round's stored playlistIds (B–O / chip order).
 * Selection UI keeps personal vs catalog in separate arrays and concatenating them
 * scrambles interleaved 5×15 column order vs host chips / projector.
 */
function orderPlaylistsByRoundIds<T extends { id: string }>(
  playlists: T[],
  playlistIds: string[] | null | undefined,
): T[] {
  const wanted = Array.isArray(playlistIds) ? playlistIds : [];
  if (!wanted.length || playlists.length === 0) return playlists;
  const roundIds = wanted.map((id) => canonicalPlaylistIdForMatch(String(id)));
  const playlistCanons = playlists.map((p) => canonicalPlaylistIdForMatch(String(p.id)));
  if (
    roundIds.length !== playlists.length ||
    !playlistCanons.every((id) => roundIds.includes(id))
  ) {
    return playlists;
  }
  const byCanon = new Map<string, T>();
  for (const p of playlists) {
    const k = canonicalPlaylistIdForMatch(String(p.id));
    if (!byCanon.has(k)) byCanon.set(k, p);
  }
  const ordered: T[] = [];
  for (const id of roundIds) {
    const row = byCanon.get(id);
    if (!row) return playlists;
    ordered.push(row);
  }
  return ordered.length === playlists.length ? ordered : playlists;
}

/** Stagger host playlist-tracks calls — multi-playlist mixes were bursting Spotify after OAuth reconnect. */
function delayMsBetweenPlaylistTrackFetches(index: number, total: number): number {
  if (index <= 0) return 0;
  const base = total >= 4 ? 950 : total >= 2 ? 750 : 550;
  const step = total >= 4 ? 320 : 220;
  return Math.min(4000, base + index * step);
}

/** Tracks assigned to this round's playlists, order preserved from the finalized playback pool. */
function songsForRoundFromFinalizedPool(round: EventRound, pool: Song[]): Song[] {
  const wantRaw = (round.playlistIds || []).map((id) => String(id).trim()).filter(Boolean);
  const want = new Set(wantRaw.map(canonicalPlaylistIdForMatch));
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const s of pool) {
    const pidRaw = s.sourcePlaylistId != null ? String(s.sourcePlaylistId).trim() : '';
    const pid = pidRaw ? canonicalPlaylistIdForMatch(pidRaw) : '';
    if (!want.has(pid)) continue;
    if (!s.id || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  // Single-playlist (1×75): pool may lack sourcePlaylistId on every track (legacy server emit); pool is already from this finalize.
  if (out.length === 0 && wantRaw.length === 1 && pool.length > 0) {
    const seenFb = new Set<string>();
    const fb: Song[] = [];
    for (const s of pool) {
      if (!s.id || seenFb.has(s.id)) continue;
      seenFb.add(s.id);
      fb.push(s);
    }
    return fb;
  }
  return out;
}

function deriveMixGeometryForSnapshot(
  playlists: Array<{ id: string }>,
  poolLen: number,
  layout?: RoundPoolLayout,
): SavedMixGeometry {
  const resolved = layout ?? roundPoolLayout(undefined, playlists.length);
  if (resolved === 'columns' && playlists.length === 5) return '5x15';
  if (resolved === 'one_list' && poolLen >= 24) return '1x75';
  return 'merged';
}

/** Same minimum track count as Save round / printable PDF eligibility for this round's free-center setting. */
function eventRoundSnapshotMeetsSaveThreshold(round: EventRound, hostDefaultFreeSpace: boolean): boolean {
  const fs = round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : hostDefaultFreeSpace;
  const n = round.savedMixSnapshot?.songs?.length ?? 0;
  if (n <= 0) return false;
  const layout = roundPoolLayout(
    round.savedMixSnapshot?.poolLayout ?? round.poolLayout,
    round.playlistIds?.length ?? 0,
  );
  if (layout === 'columns') return n >= (round.savedMixSnapshot?.columnSongs ?? 15) * 5;
  const min =
    round.savedMixSnapshot?.listSongMin ??
    (round.savedMixSnapshot?.mixGeometry === '1x75' ? 75 : fs ? 24 : 25);
  return n >= min;
}

/** Migrate stored JSON → EventRound[] (localStorage + Tempo cloud prep). */
function migrateRawEventRounds(raw: unknown): EventRound[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw.map((round: any) => {
    if (round.playlistId && !round.playlistIds) {
      return {
        ...round,
        playlistIds: round.playlistId ? [round.playlistId] : [],
        playlistNames: round.playlistName ? [round.playlistName] : [],
        playlistId: undefined,
        playlistName: undefined,
        bingoPattern: round.bingoPattern ?? 'line',
      };
    }
    return {
      ...round,
      playlistIds: round.playlistIds || [],
      playlistNames: round.playlistNames || [],
      bingoPattern: round.bingoPattern ?? 'line',
    };
  }) as EventRound[];
}

function promoteRoundStatusesAfterPrepLoad(rounds: EventRound[], hostFsDefault: boolean): EventRound[] {
  return rounds.map((r: EventRound) => {
    if (
      r.status !== 'active' &&
      r.status !== 'completed' &&
      (r.playlistIds || []).length > 0 &&
      eventRoundSnapshotMeetsSaveThreshold(r, hostFsDefault)
    ) {
      return r.status === 'unplanned' ? { ...r, status: 'planned' as const } : r;
    }
    return r;
  });
}

function readHostDefaultFreeSpaceFlag(): boolean {
  try {
    return localStorage.getItem('bingo-free-space') === '1';
  } catch {
    return false;
  }
}

function prepCloudAckStorageKey(roomId: string): string {
  return `event-rounds-cloud-ack-${roomId}`;
}

function readPrepCloudAckMs(roomId: string): number {
  try {
    const v = localStorage.getItem(prepCloudAckStorageKey(roomId));
    const n = v ? parseInt(v, 10) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function writePrepCloudAckMs(roomId: string, ms: number): void {
  try {
    localStorage.setItem(prepCloudAckStorageKey(roomId), String(ms));
  } catch {
    /* ignore */
  }
}

function clearPrepCloudAck(roomId: string): void {
  try {
    localStorage.removeItem(prepCloudAckStorageKey(roomId));
  } catch {
    /* ignore */
  }
}

/** Same playlist ids in the same order as the round bucket and current mix (column order matters for 5×15). */
function prepRoundPlaylistOrderMatchesMix(
  roundIds: string[] | undefined,
  mix: Array<{ id: string }>,
): boolean {
  const r = (roundIds || []).map((id) => String(id).trim()).filter(Boolean);
  const m = mix.map((p) => String(p.id).trim()).filter(Boolean);
  if (r.length !== m.length) return false;
  for (let i = 0; i < r.length; i++) {
    if (r[i] !== m[i]) return false;
  }
  return true;
}

function roundPlaylistIdsKey(ids: string[] | undefined): string {
  return (ids || [])
    .map((id) => canonicalPlaylistIdForMatch(String(id)))
    .filter(Boolean)
    .sort()
    .join(',');
}

function roundSnapshotMatchesCurrentPlaylists(round: EventRound): boolean {
  const snap = round.savedMixSnapshot;
  if (!snap?.songs?.length) return false;
  const atSave = snap.playlistIdsAtSave ?? [];
  if (atSave.length === 0) return false;
  return roundPlaylistIdsKey(atSave) === roundPlaylistIdsKey(round.playlistIds);
}

/** Playlist column order frozen at Save round — required for 5×15 printable card geometry. */
function playlistIdsForRoundExport(round: EventRound): string[] {
  const atSave = round.savedMixSnapshot?.playlistIdsAtSave;
  if (atSave?.length) return [...atSave];
  return [...(round.playlistIds || [])];
}

/** Stem playlist labels for printable PDF headers (5×15 columns or 1×75 title). */
function playlistStemPrintLabelsForRound(
  round: EventRound,
): { columnLabels?: string[]; singlePlaylistTitle?: string } {
  const ids = playlistIdsForRoundExport(round);
  const names = ids.map((id) => {
    const i = round.playlistIds.indexOf(id);
    return i >= 0 ? round.playlistNames[i] || '' : '';
  });
  return printablePlaylistLabelsFromNames(names);
}

/** Saved mix is tied to a specific playlist set — clear when buckets change after Save. */
function clearSnapshotIfPlaylistsChanged(next: EventRound, prev?: EventRound): EventRound {
  if (!prev?.savedMixSnapshot?.songs?.length) return next;
  if (roundPlaylistIdsKey(next.playlistIds) === roundPlaylistIdsKey(prev.playlistIds)) return next;
  const { savedMixSnapshot: _removed, ...rest } = next;
  return rest as EventRound;
}

interface Player {
  id: string;
  name: string;
  isHost: boolean;
  hasBingo: boolean;
}

interface Device {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  is_private_session: boolean;
  is_restricted: boolean;
  isJam?: boolean;
}

interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  currentSong: Song | null;
  queue: Song[];
  currentQueueIndex: number;
}

/** Center free space is never in the played-song list but counts as valid for verification UI. */
function isBingoFreeSpaceSquare(square: { isFreeSpace?: boolean; songId?: string } | null | undefined): boolean {
  return !!(square && (square.isFreeSpace || square.songId === '__FREE_SPACE__'));
}

/** Row-major 5×5 order for host grids — must match player card CSS grid (position `row-col`). */
function bingoSquaresInGridOrder<T extends { position?: string }>(
  squares: T[] | undefined | null,
): T[] {
  const list = squares ?? [];
  const out: T[] = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const pos = `${row}-${col}`;
      const sq = list.find((s) => s.position === pos);
      out.push((sq ?? ({ position: pos } as T)));
    }
  }
  return out;
}

/** Stable fingerprint for host player-card payloads so we detect mark changes, not only played-song count. */
function hostPlayerCardSnapshot(cardData: {
  card?: { squares?: Array<{ position?: string; marked?: boolean }> };
  cards?: Array<{ squares?: Array<{ position?: string; marked?: boolean }> }>;
  playedSongs?: string[];
  inPerson?: boolean;
  cardAllowance?: number;
  requestAllowance?: number;
  nightPass?: boolean;
  requestsUsed?: number;
}) {
  const played = [...(cardData.playedSongs || [])].sort().join(',');
  const cards =
    Array.isArray(cardData.cards) && cardData.cards.length > 0
      ? cardData.cards
      : cardData.card
        ? [cardData.card]
        : [];
  const marks = cards
    .map((c) =>
      (c?.squares || [])
        .map((s) => `${s.position ?? ''}:${s.marked ? 1 : 0}`)
        .sort()
        .join('|'),
    )
    .join('||');
  return `${cardData.inPerson === false ? '0' : '1'}#${played}#${marks}#${cardData.cardAllowance ?? ''}#${cardData.requestAllowance ?? ''}#${cardData.nightPass ? 1 : 0}#${cardData.requestsUsed ?? ''}`;
}

/** Remote/online join (?remote=1) — shown on host player cards and bingo verification. */
function mixRowsNeedHostSpotify(rows: Playlist[] | null): boolean {
  if (!rows || rows.length === 0) return false;
  return rows.some((p) => p.youtubeMusic !== true && p.appleMusic !== true && p.catalog !== true);
}

function OnlinePlayerBadge({ compact }: { compact?: boolean }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        marginLeft: 8,
        padding: compact ? '2px 7px' : '3px 9px',
        borderRadius: 999,
        fontSize: compact ? '0.68rem' : '0.75rem',
        fontWeight: 700,
        letterSpacing: '0.02em',
        color: '#7ec8ff',
        background: 'rgba(66, 153, 225, 0.18)',
        border: '1px solid rgba(126, 200, 255, 0.45)',
        verticalAlign: 'middle',
      }}
      title="Joined online (remote link)"
    >
      <Globe className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} aria-hidden />
      Online
    </span>
  );
}

/** Decode common HTML entities (Spotify descriptions often include &quot; &amp; &#39; etc.). */
function decodeHtmlEntities(raw: string): string {
  if (!raw || !/[&]/.test(raw)) return raw;
  // Prefer browser decode when available (named + numeric entities).
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.innerHTML = raw;
    return el.value;
  }
  return raw
    .replace(/&quot;/gi, '"')
    .replace(/&#0*34;/g, '"')
    .replace(/&apos;|&#0*39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : _;
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = parseInt(d, 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : _;
    });
}

/** Spotify may return HTML in playlist descriptions; strip tags + decode entities for display. */
function stripPlaylistDescriptionHtml(raw: string): string {
  const noTags = raw.replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(noTags).replace(/\s+/g, ' ').trim();
}

const ORG_SHARED_PLAYLIST_DESC = 'Shared by a co-host in your organization';

/** True when we already have a real setlist note (not empty / not org shelf placeholder). */
function playlistHasRealDescription(description: unknown): boolean {
  if (typeof description !== 'string') return false;
  const plain = stripPlaylistDescriptionHtml(description);
  return Boolean(plain) && plain !== ORG_SHARED_PLAYLIST_DESC;
}

/** Match public display: trim optional "GoT" playlist prefix for column headers (case-sensitive). */
function stripGotPlaylistPrefix(raw: string): string {
  return raw.replace(/^\s*GoT(?=$|[\s\-–—:])\s*[-–—:]*\s*/, '').trim();
}

/**
 * "Short" names: trim a leading title flag (e.g. "GoT - ", "Tempo: ") from a playlist name.
 * Case-sensitive so "GoT" does not strip the "Got" in "Gotta…".
 * Require end or whitespace/separator after the flag (don't eat into the next word).
 */
function stripTitleFlagPrefix(raw: string, flags: string[]): string {
  const name = String(raw || '').trim();
  const sorted = [...flags].sort((a, b) => b.length - a.length);
  for (const flag of sorted) {
    const f = flag.trim();
    if (!f) continue;
    if (!name.startsWith(f)) continue;
    const rest = name.slice(f.length);
    if (rest.length > 0 && !/^[\s\-–—:]/.test(rest)) continue;
    const stripped = rest.replace(/^\s*[-–—:]*\s*/, '').trim();
    return stripped || name;
  }
  return name;
}

/** After a full playlist-tracks fetch: playlist row shows E if any track is Spotify-explicit (no extra API). */
function applyPlaylistExplicitKnowledge(
  playlistId: string,
  tracks: Array<{ explicit?: boolean }>,
  setPlaylists: React.Dispatch<React.SetStateAction<Playlist[]>>,
  setSelectedPlaylists: React.Dispatch<React.SetStateAction<Playlist[]>>
) {
  const hasExplicit = tracks.some((t) => t.explicit === true);
  const merge = (prev: Playlist[]) =>
    prev.map((pl) =>
      String(pl.id) === String(playlistId) ? { ...pl, hasExplicitTracks: hasExplicit } : pl
    );
  setPlaylists(merge);
  setSelectedPlaylists(merge);
}

/** Persisted before Spotify/Google redirects so return URL without ?name= still shows the right host label. */
const HOST_DISPLAY_NAME_KEY = 'tempo_host_display_name';

/** When set this tab session, host UI may call Spotify Web API routes; cleared on Disconnect Spotify. */
const HOST_SPOTIFY_WEB_ENABLED_KEY = 'tempo_host_spotify_web_enabled';

function readHostSpotifyWebEnabled(): boolean {
  try {
    return sessionStorage.getItem(HOST_SPOTIFY_WEB_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHostSpotifyWebEnabled(enabled: boolean): void {
  try {
    if (enabled) sessionStorage.setItem(HOST_SPOTIFY_WEB_ENABLED_KEY, '1');
    else sessionStorage.removeItem(HOST_SPOTIFY_WEB_ENABLED_KEY);
  } catch {
    /* ignore */
  }
}

async function postSpotifyWebSessionStart(): Promise<boolean> {
  try {
    const r = await hostFetch(`${API_BASE || ''}/api/spotify/web-session/start`, { method: 'POST' });
    return r.ok;
  } catch {
    return false;
  }
}

/** Spotify playlist ids are strings; rounds/API may store numbers — normalize for Set lookups. */
function normalizeSpotifyPlaylistId(id: unknown): string {
  if (id == null || id === '') return '';
  return String(id).trim();
}

/** Host-configured title flags ("GoT, Game of Tones") → trimmed list for matching. */
function parsePlaylistTitleFlags(raw: string): string[] {
  return (raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True when a playlist title carries one of the host's flags (case-sensitive; auto-created "<flag> output" playlists excluded). */
function playlistMatchesTitleFlags(name: string, flags: string[]): boolean {
  if (flags.length === 0) return true;
  const title = name || '';
  if (flags.some((flag) => title.includes(`${flag} output`))) return false;
  return flags.some((flag) => title.includes(flag));
}

/** Picks/All library filter (same rules as visible playlist effect). YouTube/Apple Music playlists always pass through. */
function filterBasePlaylistsForMix(
  playlists: Playlist[],
  showAllPlaylists: boolean,
  titleFlags: string[],
): Playlist[] {
  const ytm = playlists.filter((p: Playlist) => !!p.youtubeMusic);
  const apple = playlists.filter((p: Playlist) => !!p.appleMusic);
  const rest = playlists.filter((p: Playlist) => !p.youtubeMusic && !p.appleMusic);
  const spotifyPart = showAllPlaylists
    ? rest
    : rest.filter(
        (p: Playlist) =>
          p.orgShared === true || playlistMatchesTitleFlags(p.name, titleFlags),
      );
  return [...spotifyPart, ...ytm, ...apple];
}

/** GoT label = eligibility tag for the shared Tempo Library (public playlists for all hosts). */
function isGotLabeledPlaylist(name: string): boolean {
  const nameLower = (name || '').toLowerCase();
  if (nameLower.includes('game of tones output') || nameLower.includes('gameoftones output')) {
    return false;
  }
  return (
    /^got\s*[-–:]*\s*/i.test(name || '') ||
    nameLower.includes('game of tones') ||
    nameLower.includes('gameoftones')
  );
}

const HostView: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const hostPlayerName = searchParams.get('name')?.trim() || 'Host';
  const titlePop = useTitlePop();

  useEffect(() => {
    if (!roomId) return;
    if (searchParams.get('name')?.trim()) return;
    try {
      const saved = sessionStorage.getItem(HOST_DISPLAY_NAME_KEY)?.trim();
      if (saved) {
        const next = new URLSearchParams(searchParams);
        next.set('name', saved);
        setSearchParams(next, { replace: true });
      }
    } catch {
      /* ignore */
    }
  }, [roomId, searchParams, setSearchParams]);
  const [clientId] = useState<string>(() => {
    try {
      const existing = localStorage.getItem('client_id');
      if (existing) return existing;
      const next = Math.random().toString(36).slice(2);
      localStorage.setItem('client_id', next);
      return next;
    } catch {
      return Math.random().toString(36).slice(2);
    }
  });
  const [socket, setSocket] = useState<any>(null);
  const [gameState, setGameState] = useState<'waiting' | 'playing' | 'ended'>('waiting');
  const gameStateRef = useRef<'waiting' | 'playing' | 'ended'>('waiting');
  const [hostAwaitingLiveSync, setHostAwaitingLiveSync] = useState(() => hostRoomExpectsLiveRecovery(roomId));
  const hostRoomHydrating =
    hostAwaitingLiveSync && gameState !== 'playing' && gameState !== 'ended';
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);
  useEffect(() => {
    setHostAwaitingLiveSync(hostRoomExpectsLiveRecovery(roomId));
  }, [roomId]);

  /** Authoritative in-memory room snapshot (same source as socket sync-state). Runs before socket connects. */
  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`${API_BASE || ''}/api/rooms/${encodeURIComponent(roomId)}`, {
          cache: 'no-store',
        });
        if (cancelled) return;
        if (!r.ok) {
          // Room may still exist server-side until the socket reconnects; keep the live-sync gate open.
          return;
        }
        const data = await r.json();
        const merged = mergeHostGameStateFromRoomPayload(gameStateRef.current, data);
        gameStateRef.current = merged;
        setGameState(merged);
        persistActiveHostRoomFromPayload(roomId, data);
        if (merged === 'playing') {
          setHostAwaitingLiveSync(false);
          setHostGlassNav('game');
        } else if (shouldClearHostAwaitingLiveSync(roomId, merged, data)) {
          setHostAwaitingLiveSync(false);
        }
      } catch {
        /* socket sync remains primary */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  /** YouTube Music playlists (API); merged into Playlist library table and Round planner. */
  const [youtubeMusicPlaylists, setYoutubeMusicPlaylists] = useState<Playlist[]>([]);
  /** Apple Music playlists (API); merged into Playlist library table and Round planner. */
  const [appleMusicPlaylists, setAppleMusicPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylists, setSelectedPlaylists] = useState<Playlist[]>([]);
  /** Official packs (server allowlist + catalog Spotify refresh token). */
  const [catalogPackOptions, setCatalogPackOptions] = useState<Playlist[]>([]);
  const [catalogPacksConfigured, setCatalogPacksConfigured] = useState(false);
  /** After first catalog /packs response attempt (success or failure). */
  const [catalogPacksProbeDone, setCatalogPacksProbeDone] = useState(false);
  /** True only when /packs returned 200 with success (then configured reflects server env). */
  const [catalogPacksFetchOk, setCatalogPacksFetchOk] = useState(false);
  /** Last /packs returned 401 (needs Google host session). */
  const [catalogPacksFetchUnauthorized, setCatalogPacksFetchUnauthorized] = useState(false);
  /** Server skipped prefix crawl (e.g. Spotify 429) — empty packs is not always “wrong prefix”. */
  const [catalogPrefixDiscoverySkipped, setCatalogPrefixDiscoverySkipped] = useState(false);
  const [catalogPacksRefreshing, setCatalogPacksRefreshing] = useState(false);
  /** Client-side countdown mirror of server manual-refresh cooldown (ms). */
  const [catalogPacksCooldownRemainingMs, setCatalogPacksCooldownRemainingMs] = useState(0);
  const [catalogPacksRefreshHint, setCatalogPacksRefreshHint] = useState<string | null>(null);
  const catalogPacksRefreshInFlightRef = useRef(false);
  const [selectedCatalogPlaylists, setSelectedCatalogPlaylists] = useState<Playlist[]>([]);
  /** Debounce catalog /packs so it doesn’t fire in the same burst as host GET /v1/me/playlists (reduces Spotify 429). */
  const catalogPacksLoadDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Personal selection first, then catalog-only ids (append). Dedupes by id.
   *  Note: interleaved B–O order is restored at finalize/Start via orderPlaylistsByRoundIds. */
  const mixPlaylistSelection = useMemo(() => {
    const out: Playlist[] = [...selectedPlaylists];
    const ids = new Set(selectedPlaylists.map((p) => p.id));
    for (const c of selectedCatalogPlaylists) {
      if (!ids.has(c.id)) {
        out.push({ ...c, catalog: true });
        ids.add(c.id);
      }
    }
    return out;
  }, [selectedPlaylists, selectedCatalogPlaylists]);

  const mixPlaylistSelectionRef = useRef(mixPlaylistSelection);
  useEffect(() => {
    mixPlaylistSelectionRef.current = mixPlaylistSelection;
  }, [mixPlaylistSelection]);

  /** Mix includes at least one playlist that uses the host Spotify token (not catalog-only or YouTube Music). */
  const mixNeedsHostSpotify = useMemo(
    () =>
      mixPlaylistSelection.some(
        (p) => p.youtubeMusic !== true && p.appleMusic !== true && p.catalog !== true
      ),
    [mixPlaylistSelection]
  );

  const playlistAvailabilityIssues = useMemo(
    () => buildPlaylistAvailabilityIssues(mixPlaylistSelection),
    [mixPlaylistSelection],
  );

  const [snippetLength, setSnippetLength] = useState(() => {
    const saved = localStorage.getItem('game-snippet-length');
    return saved ? parseInt(saved) : 30;
  });
  const [winners, setWinners] = useState<Player[]>([]);
  const [isSpotifyConnected, setIsSpotifyConnected] = useState(false);
  const [isSpotifyConnecting, setIsSpotifyConnecting] = useState(false);
  /** True while pushing a saved-round snapshot through finalize-mix (display + online cards). Blocks Start Game briefly. */
  const [savedRoundRoomSyncBusy, setSavedRoundRoomSyncBusy] = useState(false);
  const [finalizeMixBusy, setFinalizeMixBusy] = useState(false);
  const [finalizeMixElapsedSec, setFinalizeMixElapsedSec] = useState(0);
  /** Mirrors isSpotifyConnected for callbacks declared above sync effects (catalog schedule, socket reconnect). */
  const isSpotifyConnectedRef = useRef(false);
  const [pendingVerification, setPendingVerification] = useState<any>(null);
  const pendingVerificationRef = useRef<any>(null);
  pendingVerificationRef.current = pendingVerification;
  const [paperCardCode, setPaperCardCode] = useState('');
  const [paperCardBusy, setPaperCardBusy] = useState(false);
  /** Additional bingo claims waiting after the current verification modal (FIFO). */
  const [bingoVerificationBehindCount, setBingoVerificationBehindCount] = useState(0);
  const [displayPresence, setDisplayPresence] = useState<{
    connected: boolean;
    lastSeenAt: number | null;
    stale: boolean;
  }>({ connected: false, lastSeenAt: null, stale: false });
  const [markPlayedBusy, setMarkPlayedBusy] = useState(false);
  const bingoVerificationModalRef = useRef<HTMLDivElement | null>(null);
  const [gamePaused, setGamePaused] = useState(false);
  const [mixFinalized, setMixFinalized] = useState(false);
  /** Printable PDF export (physical daubers) — soft-warn at 200, hard max 1000. */
  const [printableCardCount, setPrintableCardCount] = useState(30);
  /** How many bingo cards to tile on each Letter page (1 / 2 / 4 / 6 / 8). */
  const [printableCardsPerPage, setPrintableCardsPerPage] = useState(1);
  /** Offline pack: pack cards by round (default) or one sheet per player across rounds. */
  const [printableCardPacking, setPrintableCardPacking] =
    useState<PrintableCardPacking>('by-round');
  const [saveRoundBusy, setSaveRoundBusy] = useState(false);
  const [saveAllRoundsBusy, setSaveAllRoundsBusy] = useState(false);
  const [saveAllRoundsProgress, setSaveAllRoundsProgress] = useState<string | null>(null);
  const [printablePdfLoading, setPrintablePdfLoading] = useState(false);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);
  /** Server served playlist list from DB (429/quarantine, or normal cache-first load without hitting Spotify). */
  const [spotifyListCacheInfo, setSpotifyListCacheInfo] = useState<string | null>(null);
  /** True while GET /api/spotify/playlists?refresh=1 is in flight (explicit host sync). */
  const [spotifyPlaylistsRefreshing, setSpotifyPlaylistsRefreshing] = useState(false);
  /** Spotify Web API 429 in-process quarantine (source, Retry-After, remaining). */
  const [webApiQuarantine, setWebApiQuarantine] = useState<WebApiQuarantineState>({ active: false });
  /** High-salience notice; blocks UI until the host dismisses (API / rate / failsafe). */
  const [hostAckNotification, setHostAckNotification] = useState<{
    id: string;
    title: string;
    message: string;
    variant: HostAckVariant;
  } | null>(null);
  const [playlistByLinkInput, setPlaylistByLinkInput] = useState('');
  const [playlistByLinkLoading, setPlaylistByLinkLoading] = useState(false);
  const [playlistByLinkError, setPlaylistByLinkError] = useState<string | null>(null);
  /** Plan Rounds library: which row is hovered (for description tooltip after on-demand fetch). */
  const [hoveredLibraryPlaylistId, setHoveredLibraryPlaylistId] = useState<string | null>(null);
  /** Spotify playlist ids we already tried GET /playlist-metadata for this session. */
  const playlistDescResolvedRef = useRef<Set<string>>(new Set());
  /** After any playlist-metadata 429, stop all note fetches for this browser session. */
  const playlistDescQuotaBlockedRef = useRef(false);
  const [playlistDescQuotaBlocked, setPlaylistDescQuotaBlocked] = useState(false);
  /** Single-flight note queue: click-to-load only (never row hover) — max 1 in flight, pending 1. */
  const playlistDescQueueRef = useRef<string[]>([]);
  const playlistDescQueuedSetRef = useRef<Set<string>>(new Set());
  const playlistDescIdByCanonRef = useRef<Map<string, string>>(new Map());
  const playlistDescActiveCanonRef = useRef<string | null>(null);
  const PLAYLIST_DESC_QUEUE_MAX = 1;
  /** From GET /api/spotify/playlists: Spotify PagingObject total (null = unknown / not loaded). */
  const [spotifyMyPlaylistsTotal, setSpotifyMyPlaylistsTotal] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const devicesRef = useRef<Device[]>([]);
  devicesRef.current = devices;
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const pendingRoomDeviceIdRef = useRef<string | null>(null);
  const connectionModalOpenedByUserRef = useRef(false);
  const connectionModalDismissedRef = useRef(false);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [spotifyJamActive, setSpotifyJamActive] = useState(false);
  const [venueSpotifyJamMode, setVenueSpotifyJamMode] = useState(false);
  /** Test mode: advance the call board without Spotify Connect player API calls. */
  const [simulateSpotifyPlayback, setSimulateSpotifyPlayback] = useState(false);
  const [featureFlags, setFeatureFlags] = useState<HostFeatureFlagView | null>(null);
  const featureFlagsRef = useRef<HostFeatureFlagView | null>(null);
  featureFlagsRef.current = featureFlags;
  /** Opt-in: auto-push "Played — …" Spotify playlists at round end (default off). */
  const [autoCreatePlayedSpotifyPlaylist, setAutoCreatePlayedSpotifyPlaylist] = useState(false);
  const autoCreatePlayedSpotifyPlaylistRef = useRef(false);
  useEffect(() => {
    autoCreatePlayedSpotifyPlaylistRef.current = autoCreatePlayedSpotifyPlaylist;
  }, [autoCreatePlayedSpotifyPlaylist]);
  const [activateDeviceBusy, setActivateDeviceBusy] = useState(false);

  const playbackDeviceNotInList = useMemo(() => {
    if (!mixNeedsHostSpotify || !isSpotifyConnected || isLoadingDevices) return false;
    if (!selectedDevice?.id) return true;
    if (devices.length === 0) return false;
    if (devices.some((d) => d.id === selectedDevice.id)) return false;
    if (venueSpotifyJamMode && devices.some((d) => isSpotifyJamDevice(d))) return false;
    return true;
  }, [
    mixNeedsHostSpotify,
    isSpotifyConnected,
    isLoadingDevices,
    selectedDevice,
    devices,
    venueSpotifyJamMode,
  ]);

  /** Selected device is online (in the list) but not Spotify's active playback target — honest readiness, not a blocker. */
  const selectedDeviceInactive = useMemo(() => {
    if (!mixNeedsHostSpotify || !isSpotifyConnected || isLoadingDevices) return false;
    if (!selectedDevice?.id) return false;
    const d = devices.find((x) => x.id === selectedDevice.id);
    return !!d && d.is_active === false;
  }, [mixNeedsHostSpotify, isSpotifyConnected, isLoadingDevices, selectedDevice, devices]);

  /** Spotify Web API recently returned transient 5xx errors while tokens are valid.
   *  Drives honest "connected, but API unavailable" status copy — never reconnect prompts. */
  const [spotifyApiOutage, setSpotifyApiOutage] = useState(false);
  const spotifyApiOutageTimerRef = useRef<NodeJS.Timeout | null>(null);
  const noteSpotifyApiOutage = useCallback(() => {
    setSpotifyApiOutage(true);
    if (spotifyApiOutageTimerRef.current) clearTimeout(spotifyApiOutageTimerRef.current);
    spotifyApiOutageTimerRef.current = setTimeout(() => setSpotifyApiOutage(false), 120000);
  }, []);
  useEffect(
    () => () => {
      if (spotifyApiOutageTimerRef.current) clearTimeout(spotifyApiOutageTimerRef.current);
    },
    [],
  );

  const selectablePlaybackDevices = useMemo(() => {
    if (venueSpotifyJamMode) {
      return devices.filter((d) => isSpotifyJamDevice(d));
    }
    return devices.filter((d) => !isSpotifyJamDevice(d));
  }, [devices, venueSpotifyJamMode]);

  const mixGameActionsBlocked = useMemo(
    () =>
      mixPlaylistSelection.length === 0 ||
      (!simulateSpotifyPlayback &&
        mixNeedsHostSpotify &&
        (!isSpotifyConnected || isSpotifyConnecting)) ||
      (!simulateSpotifyPlayback && mixNeedsHostSpotify && playbackDeviceNotInList) ||
      savedRoundRoomSyncBusy ||
      finalizeMixBusy,
    [
      mixPlaylistSelection.length,
      simulateSpotifyPlayback,
      mixNeedsHostSpotify,
      isSpotifyConnected,
      isSpotifyConnecting,
      playbackDeviceNotInList,
      savedRoundRoomSyncBusy,
      finalizeMixBusy,
    ]
  );

  useEffect(() => {
    if (!finalizeMixBusy) {
      setFinalizeMixElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setFinalizeMixElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [finalizeMixBusy]);

  const [randomStarts, setRandomStarts] = useState<'none' | 'early' | 'random'>(() => {
    const saved = localStorage.getItem('game-random-starts');
    return (saved as 'none' | 'early' | 'random') || 'none';
  });
  const [isStartingGame, setIsStartingGame] = useState(false);
  const [playbackTrackNumber, setPlaybackTrackNumber] = useState<number | null>(null);
  const [playbackTrackTotal, setPlaybackTrackTotal] = useState<number | null>(null);
  const [revealMode, setRevealMode] = useState<'off' | 'artist' | 'title' | 'full'>('off');
  const [pattern, setPattern] = useState<BingoPattern>('line');
  const [linesRequired, setLinesRequired] = useState(1);
  const [customMatchReverse, setCustomMatchReverse] = useState(false);
  const [customMatchAllowRotation, setCustomMatchAllowRotation] = useState(false);
  const [customMatchAllowMirror, setCustomMatchAllowMirror] = useState(false);
  const [customMatchAnywhere, setCustomMatchAnywhere] = useState(false);
  const [freeSpaceEnabled, setFreeSpaceEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bingo-free-space') === '1';
    } catch {
      return false;
    }
  });
  const [publicDisplayFontSize, setPublicDisplayFontSize] = useState<number>(1.0); // Multiplier for public display font sizes
  /** Matches server / public display: 5×15 BINGO columns vs 1×75 carousel vs mix/URL default. */
  const [publicDisplayCallListMode, setPublicDisplayCallListMode] = useState<'auto' | 'grouped' | '5x15'>('auto');
  /** Seconds between random letter reveals on the public display (server clamps 5–120). */
  const [letterRevealIntervalSec, setLetterRevealIntervalSec] = useState<number>(15);
  /** Projector: masked titles fill in by timed letters vs full at clip start/end. */
  const [publicDisplayTitleRevealMode, setPublicDisplayTitleRevealMode] =
    useState<PublicDisplayTitleRevealMode>('letter');
  /** Projector banner when a letter is revealed (letters still reveal when off). */
  const [publicDisplayLetterRevealToast, setPublicDisplayLetterRevealToast] = useState<boolean>(true);
  /** Five column letters for cards / call list headers (org-customizable: BINGO, TEMPO, TONES, …). */
  const [bingoColumnLetters, setBingoColumnLetters] = useState<string>(DEFAULT_BINGO_COLUMN_LETTERS);
  /** Cards dealt per player at round start (1–3); locked while live. */
  const [maxPlayerBingoCards, setMaxPlayerBingoCards] = useState(1);
  const [manualPlayerExtras, setManualPlayerExtras] = useState(false);
  const [bingoWinPolicy, setBingoWinPolicy] = useState<BingoWinPolicy>('any_round');
  const [oneWinPerRound, setOneWinPerRound] = useState(false);
  const [columnSongs, setColumnSongs] = useState(15);
  const [columnSongsOff, setColumnSongsOff] = useState(false);
  const [listSongs, setListSongs] = useState(75);
  const [listSongsOff, setListSongsOff] = useState(true);
  const [preferCleanRecordings, setPreferCleanRecordings] = useState(false);
  /** Printed cards include the company logo behind the grid unless the host turns this off. */
  const [printCardLogo, setPrintCardLogo] = useState(true);
  const [cleanEditBusy, setCleanEditBusy] = useState(false);
  const [cleanEditReview, setCleanEditReview] = useState<CleanEditProposal[] | null>(null);
  const [cleanEditRoundLabel, setCleanEditRoundLabel] = useState('');
  const cleanEditRoundIndexRef = useRef<number>(-1);
  const [cleanEditRateLimited, setCleanEditRateLimited] = useState(false);
  const [gameLayout, setGameLayout] = useState<GameLayout>('classic');

  // Handler to update public display font size
  const updatePublicDisplayFontSize = (newSize: number) => {
    const clampedSize = Math.max(0.5, Math.min(3.0, newSize));
    setPublicDisplayFontSize(clampedSize);
    if (socket && roomId) {
      socket.emit('set-public-display-font-size', { roomId, fontSize: clampedSize });
    }
  };
  const updatePublicDisplayCallListMode = (mode: 'auto' | 'grouped' | '5x15') => {
    setPublicDisplayCallListMode(mode);
    if (socket && roomId) {
      socket.emit('set-public-display-call-list-mode', { roomId, mode });
    }
  };
  const updatePublicDisplayLetterRevealInterval = (intervalSec: number) => {
    const clamped = Math.min(120, Math.max(5, Math.round(intervalSec)));
    setLetterRevealIntervalSec(clamped);
    if (socket && roomId) {
      socket.emit('set-public-display-letter-reveal-interval', { roomId, intervalSec: clamped });
    }
  };
  const updatePublicDisplayTitleRevealMode = (mode: PublicDisplayTitleRevealMode) => {
    setPublicDisplayTitleRevealMode(mode);
    if (socket && roomId) {
      socket.emit('set-public-display-title-reveal-mode', { roomId, mode });
    }
  };
  const updatePublicDisplayLetterRevealToast = (enabled: boolean) => {
    setPublicDisplayLetterRevealToast(enabled);
    if (socket && roomId) {
      socket.emit('set-public-display-letter-reveal-toast', { roomId, enabled });
    }
  };
  /** Raw text from the settings input is kept as-is locally; only valid 5-letter sets sync to the room. */
  const updateBingoColumnLetters = (raw: string) => {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    setBingoColumnLetters(cleaned);
    const valid = normalizeBingoColumnLetters(cleaned);
    if (valid && socket && roomId) {
      socket.emit('set-bingo-column-letters', { roomId, letters: valid });
    }
  };
  const updateMaxPlayerBingoCards = (raw: number) => {
    const next = normalizeMaxPlayerBingoCards(raw, 1);
    setMaxPlayerBingoCards(next);
    if (socket && roomId) {
      socket.emit('set-max-player-bingo-cards', { roomId, maxCards: next });
    }
  };
  const updateManualPlayerExtras = (enabled: boolean) => {
    setManualPlayerExtras(enabled);
    if (socket && roomId) {
      socket.emit('set-manual-player-extras', { roomId, enabled });
    }
  };
  const grantPlayerExtra = (playerId: string, action: 'card' | 'requests' | 'pass' | 'undo') => {
    if (!socket || !roomId) return;
    socket.emit('host-grant-player-extra', { roomId, playerId, action });
  };
  const resolveTipGrantTarget = (entry: HostTipActivityEntry): HostTipGrantTarget | null => {
    const clientId = typeof entry.playerId === 'string' ? entry.playerId.trim() : '';
    if (clientId) {
      for (const [playerId, data] of Array.from(playerCards.entries())) {
        if (typeof data?.clientId === 'string' && data.clientId === clientId) {
          return {
            playerId,
            cardAllowance: Number(data.cardAllowance) || 1,
            cardCeiling: Number(data.cardCeiling) || maxPlayerBingoCards,
            requestAllowance: Number(data.requestAllowance) || 1,
            requestCeiling: Number(data.requestCeiling) || maxSongRequestsPerPlayer,
            nightPass: data.nightPass === true,
          };
        }
      }
    }
    const name = String(entry.playerName || '').trim().toLowerCase();
    if (!name || name === 'a player') return null;
    const matches = Array.from(playerCards.entries()).filter(
      ([, data]) => String(data?.playerName || '').trim().toLowerCase() === name,
    );
    if (matches.length !== 1) return null;
    const [playerId, data] = matches[0];
    return {
      playerId,
      cardAllowance: Number(data.cardAllowance) || 1,
      cardCeiling: Number(data.cardCeiling) || maxPlayerBingoCards,
      requestAllowance: Number(data.requestAllowance) || 1,
      requestCeiling: Number(data.requestCeiling) || maxSongRequestsPerPlayer,
      nightPass: data.nightPass === true,
    };
  };
  const markTipReceived = async (tipId: string) => {
    if (!tipId) return;
    setMarkingTipId(tipId);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/org/tips/${encodeURIComponent(tipId)}/received`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data?.message || 'Could not mark that tip received', 'warn');
        return;
      }
      const tip = normalizeHostTipActivityEntry(data?.tip);
      if (tip) setHostTips((prev) => mergeHostTipActivity(prev, tip));
      if (Number.isFinite(Number(data?.raisedCents))) {
        setTipNight((prev) => ({ ...prev, raisedCents: Math.max(0, Number(data.raisedCents) || 0) }));
      }
    } catch {
      showToast('Could not mark that tip received', 'warn');
    } finally {
      setMarkingTipId(null);
    }
  };
  const updateBingoWinPolicy = (raw: BingoWinPolicy) => {
    const next = normalizeBingoWinPolicy(raw, 'any_round');
    setBingoWinPolicy(next);
    if (socket && roomId) {
      socket.emit('set-bingo-win-policy', { roomId, bingoWinPolicy: next });
    }
  };
  const updateOneWinPerRound = (next: boolean) => {
    setOneWinPerRound(next);
    if (socket && roomId) {
      socket.emit('set-bingo-win-policy', { roomId, oneWinPerRound: next });
    }
  };
  /** Letters as a 5-tuple for rendering (falls back to BINGO until input is 5 chars). */
  const bingoColumnLettersArr = useMemo<string[]>(() => {
    const valid = normalizeBingoColumnLetters(bingoColumnLetters) ?? DEFAULT_BINGO_COLUMN_LETTERS;
    return valid.split('');
  }, [bingoColumnLetters]);
  const [selectedCustomPattern, setSelectedCustomPattern] = useState<SavedCustomPattern | null>(null);
  const [savedCustomPatterns, setSavedCustomPatterns] = useState<SavedCustomPattern[]>([]);
  /** Spotify playlist id/name shelf shared with org co-hosts (merged into library list). */
  const [orgSharedPlaylistRefs, setOrgSharedPlaylistRefs] = useState<OrgSharedPlaylistRef[]>([]);
  const orgSharedAssetsHydratedRef = useRef(false);
  /** State twin of the ref so effects (e.g. playlist-ref upload) re-run after first org sync. */
  const [orgSharedAssetsReady, setOrgSharedAssetsReady] = useState(false);
  const orgSharedPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showCustomPatternModal, setShowCustomPatternModal] = useState<boolean>(false);
  /** When set, CustomPatternModal opens preloaded to overwrite this library id. */
  const [editingCustomPatternInitial, setEditingCustomPatternInitial] = useState<
    (CustomPatternSavePayload & { id: string }) | null
  >(null);
  const [combinedPatternModalOpen, setCombinedPatternModalOpen] = useState(false);
  
  // Song title editing
  const [showSongTitleModal, setShowSongTitleModal] = useState(false);
  /** Round planner: peek songs for one assigned playlist (cache-first; never shelf hydrate). */
  const [peekPlaylist, setPeekPlaylist] = useState<Playlist | null>(null);
  const [peekTracks, setPeekTracks] = useState<RoundPeekTrack[]>([]);
  const [peekLoading, setPeekLoading] = useState(false);
  const [peekRefreshing, setPeekRefreshing] = useState(false);
  const [peekError, setPeekError] = useState<string | null>(null);
  const [peekSourceNote, setPeekSourceNote] = useState<string | null>(null);
  const peekTracksGenRef = useRef(0);
  /** Per-playlist refresh from the rounds / selected-round list (explicit host action). */
  const [refreshingAssignedPlaylistId, setRefreshingAssignedPlaylistId] = useState<string | null>(
    null,
  );
  /** Five playlists: cross-playlist dedup leaves a column short of 15 unique tracks (precheck blocks finalize; server uses fallback). */
  const [fiveByFifteenInsufficientModal, setFiveByFifteenInsufficientModal] = useState<{
    variant: 'blocked' | 'fallback';
    warnings: string[];
  } | null>(null);
  const [editingSong, setEditingSong] = useState<{id: string, title: string, artist: string} | null>(null);
  const [songAliases, setSongAliases] = useState<SongAliases>({});
  const [showSetup, setShowSetup] = useState<boolean>(false);
  const [preQueueEnabled, setPreQueueEnabled] = useState<boolean>(false);
  const [preQueueWindow, setPreQueueWindow] = useState<number>(5);
  const [isProcessingVerification, setIsProcessingVerification] = useState<boolean>(false);
  /** Clears stuck "Processing..." if server never responds (e.g. silent verify-bingo failure) */
  const verificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [roundComplete, setRoundComplete] = useState<any>(null);
  const [roundWinners, setRoundWinners] = useState<Array<any>>([]);
  /** Live room prize ladder (claimedBy updates mid-round). */
  const [livePatternPrizeLadder, setLivePatternPrizeLadder] = useState<PatternPrizeStage[] | null>(
    null,
  );
  /** Rehydrate event-round winner lines from server roundWinners after restart/refresh. */
  useEffect(() => {
    if (!roomId || !Array.isArray(roundWinners) || roundWinners.length === 0) return;
    setEventRounds((prev) => {
      let changed = false;
      const next = prev.map((r, i) => {
        const w = roundWinners.find((x: any) => Number(x?.roundNumber) === i + 1);
        const name = typeof w?.playerName === 'string' ? w.playerName.trim() : '';
        if (!name) return r;
        const avatar = typeof w?.avatar === 'string' ? w.avatar : r.winnerAvatar;
        if (r.winnerName === name && (r.winnerAvatar || '') === (avatar || '')) return r;
        changed = true;
        return {
          ...r,
          winnerName: name,
          ...(avatar != null ? { winnerAvatar: avatar } : {}),
          ...(r.status === 'completed'
            ? {}
            : r.status === 'active'
              ? { status: 'completed' as const, completedAt: r.completedAt || Date.now() }
              : {}),
        };
      });
      if (!changed) return prev;
      try {
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [roundWinners, roomId]);
  /** Projector night winners board visibility (host toggle). */
  const [showNightBoard, setShowNightBoard] = useState(false);
  /** Game-tab Tonight accordion — user-controlled; auto-collapses once when a round goes live. */
  const [tonightOpen, setTonightOpen] = useState(true);
  const tonightWasPlayingRef = useRef(false);
  const [sponsorScreen, setSponsorScreen] = useState<SponsorScreenConfig>(() => {
    try {
      const raw = localStorage.getItem(`sponsor-screen-${roomId}`);
      if (!raw) {
        return { mediaUrl: '', text: '', qrUrl: '', mediaKind: 'image', visible: false };
      }
      const parsed = JSON.parse(raw);
      return {
        mediaUrl: typeof parsed.mediaUrl === 'string' ? parsed.mediaUrl : '',
        text: typeof parsed.text === 'string' ? parsed.text : '',
        qrUrl: typeof parsed.qrUrl === 'string' ? parsed.qrUrl : '',
        mediaKind: parsed.mediaKind === 'video' ? 'video' : 'image',
        visible: false,
      };
    } catch {
      return { mediaUrl: '', text: '', qrUrl: '', mediaKind: 'image', visible: false };
    }
  });
  const [stripGoTPrefix, setStripGoTPrefix] = useState<boolean>(true);
  const [customMask, setCustomMask] = useState<string[]>([]);
  const [customPattern, setCustomPattern] = useState<string[]>([]);
  const [patternComposite, setPatternComposite] = useState<PatternCompositeSpec>(
    () => normalizePatternComposite(DEFAULT_COMPOSITE_SPEC) ?? DEFAULT_COMPOSITE_SPEC,
  );
  const [compositePaintDraft, setCompositePaintDraft] = useState<string[]>([]);
  const [savedCompositePatterns, setSavedCompositePatterns] = useState<SavedCompositePattern[]>([]);
  const [compositeRecipeSaveName, setCompositeRecipeSaveName] = useState('');
  const [compositeRecipePickId, setCompositeRecipePickId] = useState('');
  const [editingMaskClauseIndex, setEditingMaskClauseIndex] = useState<number | null>(null);
  const [showSongList, setShowSongList] = useState(false);

  useEffect(() => {
    if (pattern !== 'composite') {
      setEditingMaskClauseIndex(null);
      setCompositePaintDraft([]);
    }
  }, [pattern]);

  useEffect(() => {
    if (combinedPatternModalOpen) {
      setSavedCustomPatterns(getSavedCustomPatterns());
    }
  }, [combinedPatternModalOpen]);

  const [playedInOrder, setPlayedInOrder] = useState<Array<{ id: string; name: string; artist: string }>>([]);
  /** Latest played list for round-completion recaps (completion sites run inside setState callbacks). */
  const playedInOrderRef = useRef(playedInOrder);
  playedInOrderRef.current = playedInOrder;
  /** Round-end playlist create status (round-complete modal + Settings). */
  const [roundPlayedPlaylistUi, setRoundPlayedPlaylistUi] = useState<{
    creating: boolean;
    count: number;
    playlistUrl?: string;
    playlistName?: string;
    error?: string;
    skippedReason?: string;
  } | null>(null);
  /** Full call-order → Spotify (opt-in; not auto at round end). */
  const [roundCallOrderPlaylistUi, setRoundCallOrderPlaylistUi] = useState<{
    creating: boolean;
    count: number;
    playlistUrl?: string;
    playlistName?: string;
    error?: string;
  } | null>(null);
  const playedPlaylistInFlightRef = useRef<Set<number>>(new Set());
  const callOrderPlaylistInFlightRef = useRef<Set<number>>(new Set());
  const ensurePlayedPlaylistForRoundRef = useRef<(roundIndex: number) => Promise<void>>(
    async () => undefined,
  );
  const [showRooms, setShowRooms] = useState<boolean>(false);
  const [rooms, setRooms] = useState<Array<any>>([]);
  const [playerCards, setPlayerCards] = useState<Map<string, any>>(new Map());
  const [joinedPlayersRoster, setJoinedPlayersRoster] = useState<
    Map<string, { playerName: string; inPerson: boolean; isVirtual?: boolean; avatar?: string }>
  >(new Map());
  const [playerCardsVersion, setPlayerCardsVersion] = useState<number>(0); // Force re-render trigger
  const [playerCardsFullscreen, setPlayerCardsFullscreen] = useState<boolean>(false);
  /** When overlay is open: false = centered modal, true = viewport-filling panel */
  const [playerCardsMaximized, setPlayerCardsMaximized] = useState<boolean>(false);
  const [showBingoPoolModal, setShowBingoPoolModal] = useState(false);
  const [hostGlassNav, setHostGlassNav] = useState<HostGlassNavId>(
    () => parseHostGlassNavTab(searchParams.get('tab')) ?? 'game',
  );
  const [hostSetupStep, setHostSetupStep] = useState<HostSetupStep>('playlist');
  /** Round prep restored on load (refresh/cloud) skips Build rounds; set once so we never bounce the host around afterwards. */
  const hostSetupStepAutoAdvancedRef = useRef(false);
  /** Host assigned a playlist this session — readiness came from interaction, not hydration, so stay on Build rounds. */
  const hostSetupUserAssignedRef = useRef(false);
  const [hostTutorialOpen, setHostTutorialOpen] = useState(false);
  const [hostTutorialStep, setHostTutorialStep] = useState(0);
  const [showTutorialSuggestion, setShowTutorialSuggestion] = useState(
    () => !isHostTutorialCompleted() && !isHostTutorialSuggestionDismissed(),
  );
  const [activityLog, setActivityLog] = useState<HostActivityEntry[]>([]);
  const [playerFeedback, setPlayerFeedback] = useState<PlayerFeedbackEntry[]>(() =>
    readHostFeedback(roomId),
  );
  const [hostTips, setHostTips] = useState<HostTipActivityEntry[]>([]);
  const [tipNight, setTipNight] = useState<HostTipNightProgress>({ goalCents: 0, raisedCents: 0 });
  const [markingTipId, setMarkingTipId] = useState<string | null>(null);
  const [showPlayerFeedbackModal, setShowPlayerFeedbackModal] = useState(false);
  const [songRequests, setSongRequests] = useState<SongRequestEntry[]>([]);
  const [maxSongRequestsPerPlayer, setMaxSongRequestsPerPlayer] = useState(5);
  const [requestModerationBusyId, setRequestModerationBusyId] = useState<string | null>(null);
  /** Set only while Spotify search runs for Find & approve / Search again. */
  const [requestSearchingId, setRequestSearchingId] = useState<string | null>(null);
  /** Spotify matches for a pending request — host picks when search returns more than one. */
  const [requestTrackPicker, setRequestTrackPicker] = useState<{
    requestId: string;
    tracks: Array<{
      id: string;
      name: string;
      artist: string;
      duration_ms?: number;
      explicit?: boolean;
      albumId?: string;
    }>;
  } | null>(null);
  const [youtubeMusicConnected, setYoutubeMusicConnected] = useState(false);
  const [youtubeStatusReady, setYoutubeStatusReady] = useState(false);
  const [appleMusicConnected, setAppleMusicConnected] = useState(false);
  const [appleStatusReady, setAppleStatusReady] = useState(false);
  const [canUndoSkip, setCanUndoSkip] = useState(false);
  const roundsPanelRef = useRef<HTMLElement>(null);
  const hostShellMainRef = useRef<HTMLDivElement>(null);
  const displaySettingsRef = useRef<HTMLDivElement>(null);
  /** 5�15 mode: playlist title per column (from `fiveby15-pool`, else five selected playlists). */
  const [bingoColumnPlaylistNames, setBingoColumnPlaylistNames] = useState<string[]>([]);
  const [roundBuilderFocusIndex, setRoundBuilderFocusIndex] = useState(0);
  const compositeEditRoundIndexRef = useRef(0);
  const [libraryPlaylistDragActive, setLibraryPlaylistDragActive] = useState(false);

  const onHostGlassNav = useCallback((id: HostGlassNavId) => {
    setHostGlassNav(id);
    hostShellMainRef.current?.scrollTo({ top: 0 });
    if (id === 'rounds') {
      setTimeout(() => {
        hostShellMainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }, 50);
    }
  }, []);

  const openPlaylistLibrary = useCallback(() => {
    onHostGlassNav('rounds');
  }, [onHostGlassNav]);

  /** Fresh rooms with no playlists assigned land on the Rounds tab (where rounds are built);
   *  the Game tab is the live/cockpit view once prep exists. One-shot at mount — never yanks
   *  the host off a tab they navigated to. Reads localStorage directly so it doesn't race
   *  the async round-prep hydration effects. */
  const hostInitialTabRoutedRef = useRef(false);
  useEffect(() => {
    if (!roomId || hostInitialTabRoutedRef.current) return;
    hostInitialTabRoutedRef.current = true;
    if (hostRoomExpectsLiveRecovery(roomId)) return;
    let anyPlaylists = false;
    try {
      const raw = localStorage.getItem(`event-rounds-${roomId}`);
      const rounds = raw ? JSON.parse(raw) : null;
      anyPlaylists =
        Array.isArray(rounds) &&
        rounds.some((r: any) => Array.isArray(r?.playlistIds) && r.playlistIds.length > 0);
    } catch {
      /* unreadable prep — treat as none */
    }
    if (!anyPlaylists) onHostGlassNav('rounds');
  }, [roomId, onHostGlassNav]);

  const openHostTutorial = useCallback((step = 0) => {
    resetHostTutorialProgress();
    setHostTutorialStep(step);
    setHostTutorialOpen(true);
  }, []);

  const closeHostTutorial = useCallback((finished: boolean) => {
    setHostTutorialOpen(false);
    if (finished) {
      setHostTutorialCompleted(true);
      setShowTutorialSuggestion(false);
    }
  }, []);

  useEffect(() => {
    if (!hostTutorialOpen) return;
    const step = HOST_TUTORIAL_STEPS[hostTutorialStep];
    if (!step) return;
    if (step.nav) onHostGlassNav(step.nav);
    if (step.setupStep) setHostSetupStep(step.setupStep);
  }, [hostTutorialOpen, hostTutorialStep, onHostGlassNav]);

  useEffect(() => {
    const tab = parseHostGlassNavTab(searchParams.get('tab'));
    if (!tab) return;
    onHostGlassNav(tab);
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, onHostGlassNav]);

  const hostNavIcons: Record<HostGlassNavId, React.ReactNode> = useMemo(
    () => ({
      game: <Gamepad2 aria-hidden />,
      rounds: <ListMusic aria-hidden />,
      setup: <Settings2 aria-hidden />,
      players: <Users aria-hidden />,
      requests: <Inbox aria-hidden />,
      display: <Monitor aria-hidden />,
      settings: <Settings aria-hidden />,
    }),
    [],
  );

  const openRoundBuilder = useCallback((focusIndex?: number) => {
    const idx =
      focusIndex !== undefined
        ? focusIndex
        : Math.max(0, currentRoundIndexRef.current >= 0 ? currentRoundIndexRef.current : 0);
    setRoundBuilderFocusIndex(idx);
    onHostGlassNav('rounds');
  }, [onHostGlassNav]);
  /** In-person + online: only in-person verified bingos end the round / prize */
  const [hybridInPersonPlusOnline, setHybridInPersonPlusOnline] = useState(false);
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const showConnectionModalScrollRef = useRef(showConnectionModal);
  showConnectionModalScrollRef.current = showConnectionModal;
  /** Server has YTM OAuth env; shows Connection UI even when REACT_APP_ENABLE_YOUTUBE_MUSIC was not set at client build time. */
  const [ytMusicServerConfigured, setYtMusicServerConfigured] = useState(false);
  /** Bump so HostYoutubeMusicPlaylistLibrary refetches after Google OAuth return (?youtube_music=connected). */
  const [ytMusicLibraryRefreshNonce, setYtMusicLibraryRefreshNonce] = useState(0);
  const showYoutubeMusicInConnectionModal = ENABLE_YOUTUBE_MUSIC || ytMusicServerConfigured;
  /** Server has Apple Music env; shows Connection UI even without client build flag. */
  const [appleMusicServerConfigured, setAppleMusicServerConfigured] = useState(false);
  const [appleMusicLibraryRefreshNonce, setAppleMusicLibraryRefreshNonce] = useState(0);
  const showAppleMusicInConnectionModal = ENABLE_APPLE_MUSIC || appleMusicServerConfigured;

  const hostPlaybackSystemsReady = useMemo(() => {
    if (isSpotifyConnected && (!mixNeedsHostSpotify || (!!selectedDevice?.id && !playbackDeviceNotInList))) {
      return true;
    }
    if (showYoutubeMusicInConnectionModal && youtubeMusicConnected) return true;
    if (showAppleMusicInConnectionModal && appleMusicConnected) return true;
    return false;
  }, [
    isSpotifyConnected,
    mixNeedsHostSpotify,
    selectedDevice,
    playbackDeviceNotInList,
    showYoutubeMusicInConnectionModal,
    youtubeMusicConnected,
    showAppleMusicInConnectionModal,
    appleMusicConnected,
  ]);

  /** Honest, host-facing playback readiness for the setup status strip. Distinguishes
   *  account connection, transient Spotify API outages, and device selected/active states. */
  const hostSetupPlaybackStatus = useMemo((): {
    status: 'ready' | 'api_unavailable' | 'device_inactive' | 'device_offline' | 'no_device' | 'not_connected';
    label: string;
    detail?: string;
  } => {
    const youtubeReady = showYoutubeMusicInConnectionModal && youtubeMusicConnected;
    const appleReady = showAppleMusicInConnectionModal && appleMusicConnected;
    if (!isSpotifyConnected) {
      if (appleReady) return { status: 'ready', label: 'Apple Music connected' };
      if (youtubeReady) return { status: 'ready', label: 'YouTube Music connected' };
      return {
        status: 'not_connected',
        label: 'Playback not connected',
        detail: 'Connect Spotify, YouTube Music, or Apple Music under Settings → Playback & connections.',
      };
    }
    if (spotifyApiOutage) {
      return {
        status: 'api_unavailable',
        label: 'Spotify connected · API temporarily unavailable',
        detail:
          'Your Spotify account is fine — Spotify’s API is having a moment. Cached tracks are used where possible; retry shortly. No need to reconnect.',
      };
    }
    if (mixNeedsHostSpotify && !selectedDevice?.id) {
      return {
        status: 'no_device',
        label: 'Spotify connected · pick a playback device',
        detail: 'Choose a playback device under Settings → Playback & connections.',
      };
    }
    if (mixNeedsHostSpotify && selectedDevice?.id && playbackDeviceNotInList) {
      return {
        status: 'device_offline',
        label: `Spotify connected · ${selectedDevice.name} offline`,
        detail: `Open Spotify on ${selectedDevice.name}, then refresh devices in Settings.`,
      };
    }
    if (selectedDeviceInactive && selectedDevice) {
      return {
        status: 'device_inactive',
        label: `Spotify connected · ${selectedDevice.name} idle`,
        detail: `${selectedDevice.name} is online but idle — Start Game activates it automatically. To activate now: Settings → Playback → Activate device.`,
      };
    }
    return { status: 'ready', label: 'Spotify connected' };
  }, [
    isSpotifyConnected,
    spotifyApiOutage,
    mixNeedsHostSpotify,
    selectedDevice,
    playbackDeviceNotInList,
    selectedDeviceInactive,
    showYoutubeMusicInConnectionModal,
    youtubeMusicConnected,
    showAppleMusicInConnectionModal,
    appleMusicConnected,
  ]);

  const dismissConnectionModal = useCallback(() => {
    if (!hostPlaybackSystemsReady) {
      connectionModalDismissedRef.current = true;
    }
    setShowConnectionModal(false);
  }, [hostPlaybackSystemsReady]);

  const [spotifyInitialCheckDone, setSpotifyInitialCheckDone] = useState(false);
  const initialConnectionPromptRef = useRef(false);
  const spotifyAutoConnectAttemptedRef = useRef(false);
  const prevSpotifyConnectedRef = useRef<boolean | undefined>(undefined);
  /** Google-linked host profile from server (`users` table via /api/auth/me). */
  const [hostAccount, setHostAccount] = useState<{
    id: number;
    email?: string | null;
    displayName?: string | null;
  } | null | undefined>(undefined);
  const hostPrefsHydratedRef = useRef(false);
  /** Bumped after each prefs hydration (localStorage, then DB) so the room push re-runs with fresh values. */
  const [hostPrefsHydrationNonce, setHostPrefsHydrationNonce] = useState(0);
  const hostPrefsPutTimerRef = useRef<number | null>(null);
  /** After /api/auth/me finishes (and optional hostToken → localStorage), socket can use Bearer + hostToken. */
  const [hostAuthBootstrapDone, setHostAuthBootstrapDone] = useState(false);

  // Pause position tracking
  const [pausePosition, setPausePosition] = useState<number>(0);
  const [isPausedByInterface, setIsPausedByInterface] = useState(false);

  // Round management state (see file-level `EventRound`)

  const [eventRounds, setEventRounds] = useState<EventRound[]>([
    {
      id: 'round-1',
      name: 'Round 1',
      playlistIds: [],
      playlistNames: [],
      songCount: 0,
      status: 'unplanned',
      bingoPattern: 'line',
    }
  ]);
  const eventRoundsRef = useRef(eventRounds);
  useEffect(() => {
    eventRoundsRef.current = eventRounds;
  }, [eventRounds]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await hostFetch(`${API_BASE || ''}/api/youtube/music/status?_=${Date.now()}`, {
          cache: 'no-store',
        });
        const data = (await r.json().catch(() => ({}))) as { configured?: boolean };
        if (!cancelled && data.configured === true) setYtMusicServerConfigured(true);
      } catch {
        /* ignore */
      }
      try {
        const r = await hostFetch(`${API_BASE || ''}/api/apple/music/status?_=${Date.now()}`, {
          cache: 'no-store',
        });
        const data = (await r.json().catch(() => ({}))) as { configured?: boolean };
        if (!cancelled && data.configured === true) setAppleMusicServerConfigured(true);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hostAuthBootstrapDone]);

  const [currentRoundIndex, setCurrentRoundIndex] = useState<number>(-1);
  const currentRoundIndexRef = useRef(currentRoundIndex);
  useEffect(() => {
    currentRoundIndexRef.current = currentRoundIndex;
  }, [currentRoundIndex]);

  /** Wait for Tempo cloud prep pull (or skip if not signed in) before autosaving PUTs. */
  const [prepCloudHydrated, setPrepCloudHydrated] = useState(false);
  const prepPutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPrepCloudHydrated(false);
  }, [roomId]);

  /** Dev / audit trail — console + in-app activity feed (Settings tab). */
  const addLog = useCallback((message: string, level: 'info' | 'warn' | 'error' = 'info') => {
    const line = `[TEMPO host] ${message}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
    setActivityLog((prev) => appendHostActivity(prev, message, level));
  }, []);

  useEffect(() => {
    setPlayerFeedback(readHostFeedback(roomId));
  }, [roomId]);

  useEffect(() => {
    setHostTips([]);
    setTipNight({ goalCents: 0, raisedCents: 0 });
    if (!roomId) return;
    let cancelled = false;
    void hostFetch(`${API_BASE || ''}/api/org/tips?roomId=${encodeURIComponent(roomId)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled || !Array.isArray(data?.tips)) return;
        const rows = data.tips
          .map((row: unknown) => normalizeHostTipActivityEntry(row))
          .filter((row: HostTipActivityEntry | null): row is HostTipActivityEntry => !!row);
        setHostTips((prev) => mergeHostTipActivity(prev, rows));
        setTipNight({
          goalCents: Math.max(0, Math.round(Number(data?.goalCents) || 0)),
          raisedCents: Math.max(0, Math.round(Number(data?.raisedCents) || 0)),
        });
      })
      .catch(() => {
        /* Tip list stays empty until a live tip arrives. */
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  useEffect(() => {
    if (!roomId) return;
    try {
      localStorage.setItem(hostFeedbackStorageKey(roomId), JSON.stringify(playerFeedback));
    } catch {
      /* Keep the in-memory export available when browser storage is unavailable. */
    }
  }, [roomId, playerFeedback]);

  // Show toast notification to host (stacked so concurrent toasts don't cover each other)
  const showToast = (message: string, type: 'info' | 'success' | 'warn' | 'error' = 'info') => {
    pushHostDomToast(message, type);
  };

  // Advanced playback states
  const [playbackState, setPlaybackState] = useState<PlaybackState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 100, // Always start at 100% volume
    playbackRate: 1,
    currentSong: null,
    queue: [],
    currentQueueIndex: 0
  });

  /** Server-driven YouTube snippet playback in this browser (audio for YTM rows). */
  const [youtubeHostPlayback, setYoutubeHostPlayback] = useState<{
    videoId: string;
    startMs: number;
    snippetSeconds: number;
  } | null>(null);
  /** Server-driven Apple Music / MusicKit snippet playback in this browser. */
  const [appleHostPlayback, setAppleHostPlayback] = useState<AppleHostPlayback>(null);

  const youtubePlaybackBcRef = useRef<BroadcastChannel | null>(null);
  const youtubeHostPlaybackBroadcastRef = useRef(youtubeHostPlayback);
  youtubeHostPlaybackBroadcastRef.current = youtubeHostPlayback;
  const youtubePlaybackVolumeRef = useRef(playbackState.volume);
  youtubePlaybackVolumeRef.current = playbackState.volume;
  const [youtubePlaybackPopupOpen, setYoutubePlaybackPopupOpen] = useState(false);
  const youtubePlaybackPopupRef = useRef<Window | null>(null);
  /** Last POPUP_ACTIVE ping from `/youtube-host-playback` — lets host hide corner player for manual tabs too. */
  const lastYtPopupPingRef = useRef(0);
  /** Corner iframe hidden while external playback window is active (popup or same-browser tab). */
  const [hideYoutubeCornerPlayer, setHideYoutubeCornerPlayer] = useState(false);

  const [isSeeking, setIsSeeking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [previousVolume, setPreviousVolume] = useState(100);
  const tempoVolumeRef = useRef({ muted: false, volume: 100, previous: 100 });
  tempoVolumeRef.current = {
    muted: isMuted,
    volume: playbackState.volume,
    previous: previousVolume,
  };
  const [songList, setSongList] = useState<Song[]>([]);
  const [finalizedOrder, setFinalizedOrder] = useState<Song[] | null>(null);
  const finalizedOrderRef = useRef<Song[] | null>(null);
  useEffect(() => {
    finalizedOrderRef.current = finalizedOrder;
  }, [finalizedOrder]);

  /** Sort-stable fingerprint of current Game-tab mix (same grouping rule as finalize — playlist ids sorted). */
  const mixPlaylistSelectionKeyRef = useRef('');
  useEffect(() => {
    mixPlaylistSelectionKeyRef.current = selectionPlaylistKey(mixPlaylistSelection);
  }, [mixPlaylistSelection]);

  /**
   * Playlist key for which `finalizedOrder` was produced. Without this, Save round #2 can reuse round #1's pool
   * when `ensureFinalizedOrderFromServer` sees a non-empty ref and skips waiting for the new finalize.
   */
  const finalizedOrderPlaylistKeyRef = useRef<string | null>(null);
  /** Tag the next `finalized-order` event while a finalize or replay is in flight. */
  const pendingFinalizePlaylistKeyRef = useRef<string | null>(null);

  // Playlists state
  const [visiblePlaylists, setVisiblePlaylists] = useState<Playlist[]>([]);
  const [playlistQuery, setPlaylistQuery] = useState('');
  /** false = only playlists matching the host's title flags; true = full Spotify library list. */
  const [showAllPlaylists, setShowAllPlaylists] = useState<boolean>(false);
  /** Host-configurable, comma-separated title flags for the picks/All toggle (saved per host account). */
  const [playlistTitleFlags, setPlaylistTitleFlags] = useState<string>(DEFAULT_PLAYLIST_TITLE_FLAGS);
  /** Inline title-flags editor in the library toolbar. */
  const [showTitleFlagsEditor, setShowTitleFlagsEditor] = useState<boolean>(false);
  /** Playlist table order: Spotify default, name, tracks, or a session shuffle. */
  const [playlistSort, setPlaylistSort] = useState<{
    key: 'none' | 'name' | 'tracks' | 'shuffle';
    dir: 'asc' | 'desc';
  }>({ key: 'none', dir: 'asc' });
  /** Stable Fisher–Yates id order while sort mode is `shuffle` (reshuffle replaces this). */
  const [playlistShuffleOrder, setPlaylistShuffleOrder] = useState<string[] | null>(null);
  /** Window start into the filtered library (letter jump pins that letter at row 1). */
  const [playlistLibraryStartIndex, setPlaylistLibraryStartIndex] = useState(0);
  const [playlistLibraryPageSize, setPlaylistLibraryPageSize] = useState(readPlaylistLibraryPageSize);
  /** Library source: host's own Spotify, shared Tempo Library (GoT-labeled catalog), or YouTube. */
  const [playlistLibrarySource, setPlaylistLibrarySource] = useState<
    'spotify' | 'tempo' | 'youtube' | 'apple'
  >('spotify');
  // const [playedInOrder, setPlayedInOrder] = useState<Array<{ id: string; name: string; artist: string }>>([]); // duplicate removed
  
  // Pause position tracking (duplicates removed below)
  // const [pausePosition, setPausePosition] = useState<number>(0);
  // const [isPausedByInterface, setIsPausedByInterface] = useState(false);

  // Pre-queue profiles (persisted locally)
  const [profiles, setProfiles] = useState<Array<{ name: string; snippet: number; random: boolean | 'none' | 'early' | 'random'; window: number }>>(() => {
    try {
      const raw = localStorage.getItem('prequeue_profiles_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(p => p && typeof p.name === 'string');
      return [];
    } catch {
      return [];
    }
  });
  const persistProfiles = (list: Array<{ name: string; snippet: number; random: boolean | 'none' | 'early' | 'random'; window: number }>) => {
    setProfiles(list as Array<{ name: string; snippet: number; random: boolean | 'none' | 'early' | 'random'; window: number }>);
    try { localStorage.setItem('prequeue_profiles_v1', JSON.stringify(list)); } catch {}
  };
  const saveCurrentAsProfile = () => {
    const name = prompt('Save profile as:');
    if (!name) return;
    const next = profiles.filter(p => p.name.toLowerCase() !== name.toLowerCase());
    next.push({ name, snippet: snippetLength, random: randomStarts, window: preQueueWindow });
    persistProfiles(next);
  };
  const applyProfile = (name: string) => {
    const p = profiles.find(x => x.name === name);
    if (!p) return;
    setSnippetLength(p.snippet);
    // Handle migration from old boolean values to new string values
    if (typeof p.random === 'boolean') {
      setRandomStarts(p.random ? 'random' : 'none');
    } else {
      setRandomStarts(p.random);
    }
    // Pre-queue removed, only snippet and random settings apply
  };
  const deleteProfile = (name: string) => {
    const next = profiles.filter(p => p.name !== name);
    persistProfiles(next);
  };

  const showHostAckNotification = useCallback(
    (p: { title: string; message: string; variant?: HostAckVariant; id?: string }) => {
      setHostAckNotification({
        id: p.id ?? `host-ack-${Date.now()}`,
        title: p.title,
        message: p.message,
        variant: p.variant ?? 'warning',
      });
    },
    []
  );

  const refreshSpotifyQuarantineFromStatus = useCallback(async () => {
    if (!readHostSpotifyWebEnabled()) return;
    try {
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/status?_=${Date.now()}`);
      if (!response.ok) return;
      const data = (await response.json()) as { webApiQuarantine?: unknown };
      if (data.webApiQuarantine != null) {
        setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!isSpotifyConnected) return;
    if (webApiQuarantine.active !== true) return;
    const id = window.setInterval(() => {
      void refreshSpotifyQuarantineFromStatus();
    }, 4000);
    return () => clearInterval(id);
  }, [isSpotifyConnected, webApiQuarantine.active, refreshSpotifyQuarantineFromStatus]);

  const openYoutubeHostPlaybackWindow = useCallback(() => {
    if (!roomId) return;
    const path = `/youtube-host-playback/${encodeURIComponent(roomId)}`;
    const url = `${window.location.origin}${path}`;
    const name = `ytPlayback_${roomId}_${Date.now()}`;
    const sw = typeof window.screen?.availWidth === 'number' ? window.screen.availWidth : 1280;
    const sh = typeof window.screen?.availHeight === 'number' ? window.screen.availHeight : 800;
    const ww = Math.min(940, Math.max(480, sw - 48));
    const wh = Math.min(780, Math.max(420, sh - 72));
    const left = Math.max(0, Math.round((sw - ww) / 2));
    const top = Math.max(0, Math.round((sh - wh) / 5));
    const features = `width=${ww},height=${wh},left=${left},top=${top},scrollbars=yes,resizable=yes`;

    const registerWindow = (win: Window | null): boolean => {
      if (!win) return false;
      try {
        if (win.closed) return false;
      } catch {
        return false;
      }
      youtubePlaybackPopupRef.current = win;
      setYoutubePlaybackPopupOpen(true);
      primeYoutubeHostPlaybackAudioUnlock();
      try {
        win.focus();
      } catch {
        /* ignore */
      }
      return true;
    };

    let win = window.open(url, name, features);
    let opened = registerWindow(win);
    if (!opened) {
      win = window.open(url, '_blank');
      opened = registerWindow(win);
    }

    if (!opened) {
      showToast(
        'Could not open playback (often blocked popups). Allow popups for this site and try again.',
        'warn'
      );
      addLog(`YouTube playback — open manually in a new tab: ${url}`, 'info');
      return;
    }

    window.setTimeout(() => {
      const cur = youtubePlaybackPopupRef.current;
      if (!cur || cur.closed) return;
      try {
        cur.focus();
      } catch {
        /* ignore */
      }
    }, 400);
  }, [roomId, showToast]);

  useEffect(() => {
    if (!roomId) return;
    const ch = new BroadcastChannel(getYoutubeHostPlaybackChannelName(roomId));
    youtubePlaybackBcRef.current = ch;
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data as { type?: string } | null;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'REQUEST_SYNC') {
        ch.postMessage({
          type: 'playback',
          payload: youtubeHostPlaybackBroadcastRef.current,
        });
        ch.postMessage({ type: 'volume', volume: youtubePlaybackVolumeRef.current });
        return;
      }
      if (d.type === 'POPUP_ACTIVE') {
        lastYtPopupPingRef.current = Date.now();
        setHideYoutubeCornerPlayer(true);
        ch.postMessage({
          type: 'playback',
          payload: youtubeHostPlaybackBroadcastRef.current,
        });
        ch.postMessage({ type: 'volume', volume: youtubePlaybackVolumeRef.current });
        return;
      }
      if (d.type === 'POPUP_CLOSING') {
        setHideYoutubeCornerPlayer(false);
      }
    };
    ch.addEventListener('message', onMessage);
    return () => {
      ch.removeEventListener('message', onMessage);
      ch.close();
      if (youtubePlaybackBcRef.current === ch) {
        youtubePlaybackBcRef.current = null;
      }
    };
  }, [roomId]);

  useEffect(() => {
    youtubePlaybackBcRef.current?.postMessage({
      type: 'playback',
      payload: youtubeHostPlayback,
    });
  }, [youtubeHostPlayback]);

  useEffect(() => {
    youtubePlaybackBcRef.current?.postMessage({
      type: 'volume',
      volume: playbackState.volume,
    });
  }, [playbackState.volume]);

  useEffect(() => {
    if (!youtubePlaybackPopupOpen) return;
    const id = window.setInterval(() => {
      const w = youtubePlaybackPopupRef.current;
      if (!w || w.closed) {
        youtubePlaybackPopupRef.current = null;
        setYoutubePlaybackPopupOpen(false);
      }
    }, 700);
    return () => clearInterval(id);
  }, [youtubePlaybackPopupOpen]);

  /** If the playback page dies without POPUP_CLOSING, restore the corner player after pings stop. */
  useEffect(() => {
    if (!hideYoutubeCornerPlayer) return;
    const id = window.setInterval(() => {
      const w = youtubePlaybackPopupRef.current;
      const openedPopupOk = w != null && !w.closed;
      const pingOk = Date.now() - lastYtPopupPingRef.current < 16000;
      if (openedPopupOk || pingOk) return;
      setHideYoutubeCornerPlayer(false);
      setYoutubePlaybackPopupOpen(false);
      youtubePlaybackPopupRef.current = null;
    }, 3000);
    return () => clearInterval(id);
  }, [hideYoutubeCornerPlayer]);

  useEffect(() => {
    if (!hostAckNotification) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [hostAckNotification]);

  /** Official packs — uses Google host session; safe to call whenever playlists refresh too (rail against stale bundles / bootstrap timing). */
  const loadCatalogPacks = useCallback(
    async (opts?: { forceRefresh?: boolean }) => {
      const forceRefresh = opts?.forceRefresh === true;
      if (forceRefresh && gameStateRef.current === 'playing') {
        addLog(
          'Catalog pack refresh is locked during a live round (protects Spotify rate limits).',
          'warn',
        );
        return;
      }
      if (forceRefresh) {
        if (catalogPacksRefreshInFlightRef.current) return;
        catalogPacksRefreshInFlightRef.current = true;
        setCatalogPacksRefreshing(true);
      }
      if (!readHostSpotifyWebEnabled()) {
        if (!forceRefresh) {
          setCatalogPacksProbeDone(true);
          setCatalogPacksFetchOk(false);
          setCatalogPacksConfigured(false);
          setCatalogPackOptions([]);
          setCatalogPacksFetchUnauthorized(false);
          setCatalogPrefixDiscoverySkipped(false);
        }
        if (forceRefresh) {
          catalogPacksRefreshInFlightRef.current = false;
          setCatalogPacksRefreshing(false);
        }
        return;
      }
      try {
        const url = forceRefresh
          ? `${API_BASE || ''}/api/spotify/catalog/packs?force=1`
          : `${API_BASE || ''}/api/spotify/catalog/packs`;
        const res = await hostFetch(url);
        if (!res.ok) {
          if (forceRefresh) {
            let warnMsg = 'Could not refresh official packs.';
            if (res.status === 429) {
              try {
                const d = (await res.json()) as { message?: string; retryAfterSec?: number };
                const retryMin =
                  typeof d.retryAfterSec === 'number' && d.retryAfterSec > 0
                    ? ` Try again in about ${Math.max(1, Math.ceil(d.retryAfterSec / 60))} min.`
                    : '';
                warnMsg = (d.message || 'Spotify is rate-limiting catalog requests.') + retryMin;
              } catch {
                warnMsg = 'Spotify is rate-limiting catalog requests. Wait and try again.';
              }
            }
            setCatalogPacksRefreshHint(warnMsg);
            showHostAckNotification({
              id: 'catalog-packs-refresh-failed',
              title: 'Official packs refresh',
              variant: 'warning',
              message: warnMsg,
            });
          } else {
            setCatalogPacksFetchOk(false);
            setCatalogPacksConfigured(false);
            setCatalogPackOptions([]);
            setCatalogPacksFetchUnauthorized(res.status === 401);
            setCatalogPrefixDiscoverySkipped(false);
          }
          return;
        }
        setCatalogPacksFetchUnauthorized(false);
        const data = (await res.json()) as {
          success?: boolean;
          configured?: boolean;
          packs?: Array<{ id: string; name: string; tracks: number; catalog?: boolean }>;
          catalogPrefixDiscoverySkipped?: boolean;
          refreshSkipped?: boolean;
          cooldownRemainingMs?: number;
          manualRefreshCooldownMs?: number;
          message?: string;
          refreshFailed?: boolean;
          catalogCacheStale?: boolean;
          manualRefresh?: boolean;
        };
        if (!data.success) {
          if (!forceRefresh) {
            setCatalogPacksFetchOk(false);
            setCatalogPacksConfigured(false);
            setCatalogPackOptions([]);
            setCatalogPrefixDiscoverySkipped(false);
          } else {
            showHostAckNotification({
              id: 'catalog-packs-refresh-failed',
              title: 'Official packs refresh',
              variant: 'warning',
              message: 'Could not refresh official packs.',
            });
          }
          return;
        }
        setCatalogPacksFetchOk(true);
        setCatalogPacksConfigured(data.configured === true);
        setCatalogPrefixDiscoverySkipped(data.catalogPrefixDiscoverySkipped === true);
        const packs = data.packs || [];
        setCatalogPackOptions(
          packs.map((row) => ({
            id: row.id,
            name: row.name || 'Catalog pack',
            tracks: Math.max(0, Number(row.tracks) || 0),
            catalog: true,
          })),
        );

        if (typeof data.cooldownRemainingMs === 'number' && data.cooldownRemainingMs > 0) {
          setCatalogPacksCooldownRemainingMs(Math.ceil(data.cooldownRemainingMs));
        } else if (
          forceRefresh &&
          data.manualRefresh === true &&
          typeof data.manualRefreshCooldownMs === 'number' &&
          data.manualRefreshCooldownMs > 0
        ) {
          setCatalogPacksCooldownRemainingMs(Math.ceil(data.manualRefreshCooldownMs));
        }

        if (data.refreshSkipped && data.message) {
          setCatalogPacksRefreshHint(data.message);
          showHostAckNotification({
            id: 'catalog-packs-refresh-cooldown',
            title: 'Official packs refresh',
            variant: 'warning',
            message: data.message,
          });
        } else if (data.refreshFailed && data.message) {
          setCatalogPacksRefreshHint(data.message);
          showHostAckNotification({
            id: 'catalog-packs-refresh-stale',
            title: 'Official packs refresh',
            variant: 'warning',
            message: data.message,
          });
        } else if (data.catalogPrefixDiscoverySkipped && data.message) {
          setCatalogPacksRefreshHint(data.message);
          showHostAckNotification({
            id: 'catalog-packs-prefix-skipped',
            title: 'Official packs refresh',
            variant: 'warning',
            message: data.message,
          });
        } else if (forceRefresh && data.manualRefresh) {
          setCatalogPacksRefreshHint(null);
          showHostAckNotification({
            id: 'catalog-packs-refresh-ok',
            title: 'Official packs refreshed',
            variant: 'info',
            message:
              packs.length > 0
                ? `Loaded ${packs.length} official pack${packs.length === 1 ? '' : 's'} from the catalog.`
                : 'Catalog refresh completed — no matching packs found yet.',
          });
        } else if (data.message) {
          setCatalogPacksRefreshHint(data.message);
        }
      } catch {
        if (!forceRefresh) {
          setCatalogPacksFetchOk(false);
          setCatalogPacksConfigured(false);
          setCatalogPackOptions([]);
          setCatalogPacksFetchUnauthorized(false);
          setCatalogPrefixDiscoverySkipped(false);
        } else {
          showHostAckNotification({
            id: 'catalog-packs-refresh-network',
            title: 'Official packs refresh',
            variant: 'warning',
            message: 'Network error while refreshing official packs. Showing the last loaded list.',
          });
        }
      } finally {
        if (!forceRefresh) {
          setCatalogPacksProbeDone(true);
        } else {
          catalogPacksRefreshInFlightRef.current = false;
          setCatalogPacksRefreshing(false);
          setCatalogPacksProbeDone(true);
        }
      }
    },
    [showHostAckNotification],
  );

  useEffect(() => {
    if (catalogPacksCooldownRemainingMs <= 0) return;
    const id = globalThis.setInterval(() => {
      setCatalogPacksCooldownRemainingMs((prev) => {
        const next = Math.max(0, prev - 1000);
        if (next <= 0) setCatalogPacksRefreshHint(null);
        return next;
      });
    }, 1000);
    return () => globalThis.clearInterval(id);
  }, [catalogPacksCooldownRemainingMs > 0]);

  /** Wait after host library Spotify traffic before hitting catalog (same app quota; catalog runs another full /me/playlists). */
  const scheduleCatalogPacksLoad = useCallback(
    (delayMs: number) => {
      if (catalogPacksLoadDebounceRef.current != null) {
        clearTimeout(catalogPacksLoadDebounceRef.current);
        catalogPacksLoadDebounceRef.current = null;
      }
      catalogPacksLoadDebounceRef.current = setTimeout(() => {
        catalogPacksLoadDebounceRef.current = null;
        if (!isSpotifyConnectedRef.current) return;
        void loadCatalogPacks();
      }, delayMs);
    },
    [loadCatalogPacks]
  );

  useEffect(() => {
    return () => {
      if (catalogPacksLoadDebounceRef.current != null) {
        clearTimeout(catalogPacksLoadDebounceRef.current);
        catalogPacksLoadDebounceRef.current = null;
      }
    };
  }, []);

  const loadPlaylists = useCallback(async (opts?: { forceRefresh?: boolean; retried429?: boolean }) => {
    const forceRefresh = opts?.forceRefresh === true;
    if (!readHostSpotifyWebEnabled()) return;
    if (forceRefresh) setSpotifyPlaylistsRefreshing(true);
    try {
      const assignedForQuery = eventRoundsRef.current
        .flatMap((r) => r.playlistIds || [])
        .map((id) => String(id))
        .filter(Boolean);
      const qs = new URLSearchParams();
      if (assignedForQuery.length > 0) {
        qs.set('assigned', assignedForQuery.join(','));
      }
      if (forceRefresh) {
        qs.set('refresh', '1');
      }
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/playlists?${qs.toString()}`);
      if (response.status === 401) {
        setSpotifyError('Spotify is not connected. Open Settings → Playback & connections to connect Spotify.');
        setSpotifyListCacheInfo(null);
        setPlaylists([]);
        setSpotifyMyPlaylistsTotal(null);
        return;
      }
      if (response.status === 429) {
        let retryMin = '';
        try {
          const d = (await response.json()) as {
            retryAfterSec?: number;
            message?: string;
            webApiQuarantine?: unknown;
          };
          if (d.webApiQuarantine != null) {
            setWebApiQuarantine(normalizeWebApiQuarantine(d.webApiQuarantine));
          }
          if (d && typeof d.retryAfterSec === 'number' && d.retryAfterSec > 0) {
            retryMin = ` (retry in about ${Math.max(1, Math.ceil(d.retryAfterSec / 60))} min)`;
            if (forceRefresh && !opts?.retried429 && d.retryAfterSec <= 90) {
              const waitSec = Math.max(1, Math.ceil(d.retryAfterSec));
              addLog(`Spotify asked for a ${waitSec}s wait. Refreshing the library after that.`, 'warn');
              window.setTimeout(() => {
                void loadPlaylists({ forceRefresh: true, retried429: true });
              }, waitSec * 1000);
              return;
            }
          }
        } catch {
          /* ignore */
        }
        setSpotifyMyPlaylistsTotal(null);
        setSpotifyListCacheInfo(null);
        setSpotifyError(null);
        showHostAckNotification({
          id: 'playlists-http-429',
          title: 'Spotify rate limit',
          variant: 'warning',
          message: `Spotify is rate-limiting this app right now${retryMin}. Wait, then tap Refresh Spotify library under Playlist library, or check your app in the Spotify Developer Dashboard (quota / usage).`,
        });
        return;
      }
      const data = (await response.json()) as {
        success?: boolean;
        playlists?: Playlist[];
        error?: string;
        spotifyListTotal?: number;
        retryAfterSec?: number;
        fromSpotifyListCache?: boolean;
        cacheMessage?: string;
        cacheUpdatedAt?: string;
        webApiQuarantine?: unknown;
      };

      if (data.webApiQuarantine != null) {
        setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
      }
      
      if (data.success) {
        if (data.fromSpotifyListCache) {
          const updated = data.cacheUpdatedAt ? new Date(String(data.cacheUpdatedAt)) : null;
          const formatted =
            updated && !Number.isNaN(updated.getTime())
              ? updated.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
              : '';
          setSpotifyListCacheInfo(
            formatted ? `Saved library • Last updated ${formatted}` : 'Saved library',
          );
        } else {
          setSpotifyListCacheInfo(null);
        }
        if (typeof data.spotifyListTotal === 'number') {
          setSpotifyMyPlaylistsTotal(data.spotifyListTotal);
        } else {
          setSpotifyMyPlaylistsTotal(null);
        }
        // Filter out temporary TEMPO playlists (store all others in state)
        const allPlaylists = (data.playlists || []).filter((playlist: Playlist) => 
          !playlist.name.startsWith('TEMPO')
        );

        setPlaylists((prev) => {
          // Playlist edited on Spotify (track total changed): drop "already loaded" so the next
          // setlist build refetches tracks instead of reusing a stale buffer (e.g. 72 after
          // the host fixed the playlist to 75).
          const prevById = new Map(
            prev.map((p) => [canonicalPlaylistIdForMatch(String(p.id)), p]),
          );
          for (const pl of allPlaylists) {
            const canon = canonicalPlaylistIdForMatch(String(pl.id));
            const was = prevById.get(canon);
            if (!was) continue;
            const prevListed = Math.max(0, Number(was.tracks) || 0);
            const nextListed = Math.max(0, Number(pl.tracks) || 0);
            if (prevListed > 0 && nextListed > 0 && prevListed !== nextListed) {
              fullyLoadedPlaylistIdsRef.current.delete(pl.id);
              fullyLoadedPlaylistIdsRef.current.delete(canon);
              playlistIdsNeedingTrackRefreshRef.current.add(pl.id);
              playlistIdsNeedingTrackRefreshRef.current.add(canon);
            }
          }
          // Merge org co-host playlist refs + round-assigned ids that aren't in this Spotify library.
          // Prefer live list rows, but keep hover-fetched Spotify descriptions when list returns null.
          const byId = new Map<string, Playlist>();
          for (const pl of allPlaylists) {
            const canon = canonicalPlaylistIdForMatch(String(pl.id));
            const was = prevById.get(canon);
            if (was && playlistHasRealDescription(was.description) && !playlistHasRealDescription(pl.description)) {
              byId.set(canon, { ...pl, description: was.description });
            } else {
              byId.set(canon, pl);
            }
          }
          const snapshotCounts = new Map<string, number>();
          for (const round of eventRoundsRef.current) {
            for (const song of round.savedMixSnapshot?.songs || []) {
              const pid = String(song.sourcePlaylistId || '').trim();
              if (!pid || pid.startsWith('__')) continue;
              const canon = canonicalPlaylistIdForMatch(pid);
              snapshotCounts.set(canon, (snapshotCounts.get(canon) || 0) + 1);
            }
          }
          const shelf: OrgSharedPlaylistRef[] = [
            ...orgSharedPlaylistRefs,
            ...eventRoundsRef.current.flatMap((round) => {
              const ids = round.playlistIds || [];
              const names = round.playlistNames || [];
              return ids.map((id, i) => {
                const pid = String(id);
                const canon = canonicalPlaylistIdForMatch(pid);
                return {
                  id: pid,
                  name: typeof names[i] === 'string' && names[i].trim() ? names[i].trim() : 'Team playlist',
                  tracks: snapshotCounts.get(canon) || 0,
                };
              });
            }),
          ];
          for (const ref of shelf) {
            const id = String(ref.id || '').trim();
            if (!id || id.startsWith('__')) continue;
            const canon = canonicalPlaylistIdForMatch(id);
            const snap = snapshotCounts.get(canon) || 0;
            const refTracks = typeof ref.tracks === 'number' ? ref.tracks : 0;
            const bestListed = Math.max(refTracks, snap);
            const existing = byId.get(canon);
            if (existing) {
              // Spotify library / list-cache sometimes lists other-host rows at tracks:0 —
              // never let that wipe a known shelf/snapshot count.
              const prevListed = Math.max(0, Number(existing.tracks) || 0);
              let next = existing;
              if (bestListed > prevListed && (existing.tracksLoaded == null || existing.tracksLoaded <= 0)) {
                next = { ...next, tracks: bestListed };
              }
              if (!existing.orgShared) {
                next = { ...next, orgShared: true };
              }
              if (next !== existing) byId.set(canon, next);
              continue;
            }
            byId.set(canon, {
              id,
              name: ref.name || 'Team playlist',
              tracks: bestListed,
              description: ORG_SHARED_PLAYLIST_DESC,
              orgShared: true,
            });
          }
          return Array.from(byId.values());
        });
        if (forceRefresh) {
          // Explicit library refresh: re-pull tracks for every playlist assigned to any
          // prep round (not only the current mix selection — Round 1 can sit assigned
          // while selection points elsewhere).
          const assignedCanon = new Set<string>();
          for (const round of eventRoundsRef.current) {
            for (const pid of round.playlistIds || []) {
              const c = canonicalPlaylistIdForMatch(String(pid));
              if (c) assignedCanon.add(c);
            }
          }
          for (const m of mixPlaylistSelectionRef.current) {
            const c = canonicalPlaylistIdForMatch(String(m.id));
            if (c) assignedCanon.add(c);
          }
          for (const pl of allPlaylists) {
            const canon = canonicalPlaylistIdForMatch(String(pl.id));
            if (!assignedCanon.has(canon)) continue;
            fullyLoadedPlaylistIdsRef.current.delete(pl.id);
            fullyLoadedPlaylistIdsRef.current.delete(canon);
            playlistIdsNeedingTrackRefreshRef.current.add(pl.id);
            playlistIdsNeedingTrackRefreshRef.current.add(canon);
          }
        }
        // Fresh library fetch: load Official packs shortly after (another GET /me/playlists on catalog token).
        // Stale/cache response: Spotify is already rate-limiting — defer catalog to avoid an immediate second burst (same app quota); Official packs still loads after cooldown.
        scheduleCatalogPacksLoad(data.fromSpotifyListCache === true ? 60_000 : 7500);
        // Reset to flagged picks by default when playlists are reloaded
        setShowAllPlaylists(false);
        // Don't set visiblePlaylists here - let the useEffect handle it to ensure consistency
      } else {
        setSpotifyMyPlaylistsTotal(null);
        console.error('Failed to load playlists:', data.error);
        if (data && data.error === 'spotify_rate_limited') {
          const ra = typeof data.retryAfterSec === 'number' ? data.retryAfterSec : null;
          const retryMin = ra != null && ra > 0 ? ` (retry in about ${Math.max(1, Math.ceil(ra / 60))} min)` : '';
          setSpotifyError(null);
          showHostAckNotification({
            id: 'playlists-spotify_rate_limited',
            title: 'Spotify rate limit',
            variant: 'warning',
            message: `Spotify is rate-limiting this app or the server is cooling down${retryMin}. Wait and tap Refresh, or check the Developer Dashboard.`,
          });
        } else if (data && data.error === 'spotify_upstream_unavailable') {
          // Transient Spotify outage — Spotify stays connected; do not show reconnect copy.
          setSpotifyError(null);
          noteSpotifyApiOutage();
          showHostAckNotification({
            id: 'playlists-spotify_upstream_unavailable',
            title: 'Spotify API temporarily unavailable',
            variant: 'warning',
            message:
              'Spotify is connected, but Spotify’s API is temporarily unavailable while loading your library. Your saved library is shown — try Refresh in a moment (no need to reconnect).',
          });
        }
      }
    } catch (error) {
      setSpotifyMyPlaylistsTotal(null);
      console.error('Error loading playlists:', error);
    } finally {
      if (forceRefresh) setSpotifyPlaylistsRefreshing(false);
    }
  }, [showHostAckNotification, scheduleCatalogPacksLoad, orgSharedPlaylistRefs]);

  const addPlaylistByLink = useCallback(async () => {
    setPlaylistByLinkError(null);
    const raw = playlistByLinkInput.trim();
    if (!raw) {
      setPlaylistByLinkError('Paste a playlist link or id.');
      return;
    }
    if (!readHostSpotifyWebEnabled()) {
      setPlaylistByLinkError('Connect Spotify from Connection first.');
      return;
    }
    setPlaylistByLinkLoading(true);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/spotify/playlist-lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urlOrId: raw }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        playlist?: Playlist;
        error?: string;
        message?: string;
        retryAfterSec?: number;
      };
      if (!res.ok) {
        if (res.status === 429) {
          const ra = typeof d.retryAfterSec === 'number' && d.retryAfterSec > 0 ? d.retryAfterSec : null;
          const wait =
            ra != null
              ? ` Try again in about ${Math.max(1, Math.ceil(ra / 60))} min (Spotify’s Retry-After: ${ra}s).`
              : ' Try again after cooldown.';
          setPlaylistByLinkError(null);
          showHostAckNotification({
            id: 'playlist-by-link-429',
            title: 'Spotify rate limit',
            variant: 'warning',
            message: `Spotify is rate-limiting playlist requests for this app right now, including a single link lookup — not a bad URL.${wait} Nothing in TEMPO can override Spotify’s wait window.`,
          });
        } else {
          setPlaylistByLinkError(
            d.message || d.error || `Could not add (${res.status})`
          );
        }
        return;
      }
      if (d.playlist && d.playlist.id) {
        const p = d.playlist;
        setPlaylists((prev) => {
          const m = new Map(prev.map((x) => [x.id, x]));
          m.set(p.id, p);
          return Array.from(m.values());
        });
        setPlaylistByLinkInput('');
        setShowAllPlaylists(true);
      }
    } catch (e) {
      setPlaylistByLinkError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setPlaylistByLinkLoading(false);
    }
  }, [playlistByLinkInput, showHostAckNotification]);

  /**
   * Plan Rounds: load Spotify setlist description — click-to-load only (never row hover).
   * A–Z / skim used to mouseEnter every row → many getPlaylistMetadataBrief → QUOTA_EXCEEDED.
   * Single-flight; pending capped at 1; any 429 kills note fetches for the rest of the session.
   */
  const ensurePlaylistDescriptionFromSpotify = useCallback((playlist: Playlist) => {
    if (!playlist || playlist.youtubeMusic || playlist.appleMusic || playlist.catalog) return;
    if (!readHostSpotifyWebEnabled()) return;
    if (playlistDescQuotaBlockedRef.current) return;
    if (gameStateRef.current === 'playing') return;
    const id = String(playlist.id || '').trim();
    if (!id || id.startsWith('__')) return;
    if (isLeftoversPlaylistId(id) || isRequestsPlaylistId(id)) return;
    const canon = canonicalPlaylistIdForMatch(id);
    if (playlistHasRealDescription(playlist.description)) {
      playlistDescResolvedRef.current.add(canon);
      return;
    }
    if (playlistDescResolvedRef.current.has(canon)) return;
    if (playlistDescQueuedSetRef.current.has(canon) || playlistDescActiveCanonRef.current === canon) {
      playlistDescIdByCanonRef.current.set(canon, id);
      return;
    }

    playlistDescIdByCanonRef.current.set(canon, id);
    // Keep only the newest explicit request (pending max 1).
    const q = playlistDescQueueRef.current.filter((c) => c !== canon);
    q.push(canon);
    while (q.length > PLAYLIST_DESC_QUEUE_MAX) {
      const dropped = q.shift();
      if (dropped) playlistDescQueuedSetRef.current.delete(dropped);
    }
    playlistDescQueueRef.current = q;
    playlistDescQueuedSetRef.current = new Set(q);

    const pump = async () => {
      if (playlistDescActiveCanonRef.current) return;
      if (playlistDescQuotaBlockedRef.current) {
        playlistDescQueueRef.current = [];
        playlistDescQueuedSetRef.current.clear();
        return;
      }
      if (gameStateRef.current === 'playing') {
        playlistDescQueueRef.current = [];
        playlistDescQueuedSetRef.current.clear();
        return;
      }
      const nextCanon = playlistDescQueueRef.current.shift();
      if (!nextCanon) return;
      playlistDescQueuedSetRef.current.delete(nextCanon);
      if (playlistDescResolvedRef.current.has(nextCanon)) {
        void pump();
        return;
      }
      const nextId = playlistDescIdByCanonRef.current.get(nextCanon) || nextCanon;
      playlistDescActiveCanonRef.current = nextCanon;
      try {
        const res = await hostFetch(
          `${API_BASE || ''}/api/spotify/playlist-metadata/${encodeURIComponent(nextId)}`,
        );
        if (!res.ok) {
          if (res.status === 429) {
            // Development Mode QUOTA_EXCEEDED can be multi-hour — stop all note traffic.
            playlistDescQuotaBlockedRef.current = true;
            setPlaylistDescQuotaBlocked(true);
            playlistDescQueueRef.current = [];
            playlistDescQueuedSetRef.current.clear();
            playlistDescResolvedRef.current.add(nextCanon);
            showHostAckNotification({
              id: 'playlist-note-429',
              title: 'Spotify quota — playlist notes paused',
              variant: 'warning',
              message:
                'Spotify returned QUOTA_EXCEEDED while loading a playlist note. Tempo will not fetch more notes this session. Library list and track caches still work; wait out Retry-After before notes again.',
            });
            return;
          }
          if (res.status === 401 || res.status === 403 || res.status === 404) {
            playlistDescResolvedRef.current.add(nextCanon);
          }
          return;
        }
        const d = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          playlist?: { id?: string; description?: string | null; name?: string; tracks?: number };
        };
        playlistDescResolvedRef.current.add(nextCanon);
        const desc =
          d.playlist && typeof d.playlist.description === 'string' ? d.playlist.description.trim() : '';
        if (!desc) return;
        setPlaylists((prev) =>
          prev.map((p) => {
            if (canonicalPlaylistIdForMatch(String(p.id)) !== nextCanon) return p;
            return {
              ...p,
              description: desc,
              ...(typeof d.playlist?.name === 'string' && d.playlist.name.trim()
                ? { name: d.playlist.name }
                : {}),
              ...(typeof d.playlist?.tracks === 'number' &&
              Number.isFinite(d.playlist.tracks) &&
              d.playlist.tracks >= 0 &&
              (p.tracksLoaded == null || p.tracksLoaded <= 0)
                ? { tracks: d.playlist.tracks }
                : {}),
            };
          }),
        );
      } catch {
        /* ignore — notes are best-effort */
      } finally {
        playlistDescActiveCanonRef.current = null;
        if (
          !playlistDescQuotaBlockedRef.current &&
          playlistDescQueueRef.current.length > 0
        ) {
          void pump();
        }
      }
    };

    void pump();
  }, [showHostAckNotification]);

  const parsedPlaylistTitleFlags = useMemo(
    () => parsePlaylistTitleFlags(playlistTitleFlags),
    [playlistTitleFlags],
  );

  /** Toggle label for the host's curated picks (first flag, e.g. "GoT"). */
  const playlistTitleFlagLabel = parsedPlaylistTitleFlags[0] ?? 'Flagged';

  /** "Short" names strip list: host flags plus the shared GoT label so Tempo Library names also shorten. */
  const titleFlagStripList = useMemo(
    () => Array.from(new Set([...parsedPlaylistTitleFlags, 'GoT', 'Game of Tones'])),
    [parsedPlaylistTitleFlags],
  );

  // Filter playlists by query (assigned playlists remain visible for reuse/caution UI)
  const filteredPlaylists = useMemo(() => {
    if (!playlistQuery) return visiblePlaylists;
    const q = playlistQuery.toLowerCase();
    return visiblePlaylists.filter((p) => {
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (p.owner || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [visiblePlaylists, playlistQuery]);

  const sortedFilteredPlaylists = useMemo(() => {
    const rows = [...filteredPlaylists];
    // Shuffle is applied after the library-source filter so we randomize what you are viewing.
    if (playlistSort.key === 'none' || playlistSort.key === 'shuffle') return rows;
    const m = playlistSort.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (playlistSort.key === 'tracks') {
        return (a.tracks - b.tracks) * m;
      }
      // Name sort follows visible titles (stripped GoT / flags), same as A–Z rail.
      return (
        playlistLibraryDisplayTitle(a, stripGoTPrefix, titleFlagStripList).localeCompare(
          playlistLibraryDisplayTitle(b, stripGoTPrefix, titleFlagStripList),
          undefined,
          { sensitivity: 'base' },
        ) * m
      );
    });
    return rows;
  }, [filteredPlaylists, playlistSort, stripGoTPrefix, titleFlagStripList]);

  const libraryTablePlaylists = useMemo(() => {
    let rows: Playlist[];
    if (playlistLibrarySource === 'youtube') {
      rows = sortedFilteredPlaylists.filter((p) => p.youtubeMusic);
    } else if (playlistLibrarySource === 'apple') {
      rows = sortedFilteredPlaylists.filter((p) => p.appleMusic);
    } else {
      // 'spotify' (My Spotify). The 'tempo' source renders the shared catalog list instead of this table.
      rows = sortedFilteredPlaylists.filter((p) => !p.youtubeMusic && !p.appleMusic && !p.catalog);
    }
    if (playlistSort.key !== 'shuffle' || !playlistShuffleOrder?.length) return rows;
    const byId = new Map(rows.map((p) => [String(p.id), p]));
    const ordered: Playlist[] = [];
    for (const id of playlistShuffleOrder) {
      const hit = byId.get(String(id));
      if (hit) {
        ordered.push(hit);
        byId.delete(String(id));
      }
    }
    ordered.push(...Array.from(byId.values()));
    return ordered;
  }, [sortedFilteredPlaylists, playlistLibrarySource, playlistSort.key, playlistShuffleOrder]);

  const playlistLibrarySortModeLabel = useMemo(() => {
    switch (playlistSort.key) {
      case 'name':
        return playlistSort.dir === 'asc' ? 'Name A→Z' : 'Name Z→A';
      case 'tracks':
        return playlistSort.dir === 'asc' ? 'Tracks ↑ (fewest first)' : 'Tracks ↓ (most first)';
      case 'shuffle':
        return 'Shuffled';
      default:
        return playlistLibrarySource === 'spotify'
          ? 'Spotify library order'
          : playlistLibrarySource === 'youtube'
            ? 'YouTube library order'
            : playlistLibrarySource === 'apple'
              ? 'Apple Music library order'
              : 'Default order';
    }
  }, [playlistSort, playlistLibrarySource]);

  const playlistLibrarySortModeHint = useMemo(() => {
    switch (playlistSort.key) {
      case 'name':
        return 'Alphabetical by the title shown in the list. A–Z rail jumps to that letter.';
      case 'tracks':
        return 'Ordered by listed track count. A–Z rail switches to Name A→Z.';
      case 'shuffle':
        return 'Random order for this session. Click Shuffled again to reshuffle. A–Z rail switches to Name A→Z.';
      default:
        return playlistLibrarySource === 'spotify'
          ? 'Same order as your Spotify library. A–Z rail switches to Name A→Z.'
          : 'Provider library order. A–Z rail switches to Name A→Z.';
    }
  }, [playlistSort.key, playlistLibrarySource]);

  /** Shared Tempo Library: catalog packs, strictly filtered by the GoT label (eligibility tag). */
  const tempoLibraryPacks = useMemo(() => {
    const gotOnly = catalogPackOptions.filter((p) => isGotLabeledPlaylist(p.name));
    const q = playlistQuery.trim().toLowerCase();
    if (!q) return gotOnly;
    return gotOnly.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q),
    );
  }, [catalogPackOptions, playlistQuery]);

  const playlistLibraryPageCount = useMemo(
    () => Math.max(1, Math.ceil(libraryTablePlaylists.length / playlistLibraryPageSize)),
    [libraryTablePlaylists.length, playlistLibraryPageSize],
  );

  const playlistLibraryStartClamped = useMemo(() => {
    if (libraryTablePlaylists.length === 0) return 0;
    return Math.min(
      Math.max(0, playlistLibraryStartIndex),
      libraryTablePlaylists.length - 1,
    );
  }, [playlistLibraryStartIndex, libraryTablePlaylists.length]);

  /** Approximate page number for the pager control (1-based). */
  const playlistLibraryPageClamped = useMemo(
    () =>
      Math.min(
        playlistLibraryPageCount - 1,
        Math.floor(playlistLibraryStartClamped / playlistLibraryPageSize),
      ),
    [playlistLibraryStartClamped, playlistLibraryPageSize, playlistLibraryPageCount],
  );

  const playlistLibraryCanPrev = playlistLibraryStartClamped > 0;
  const playlistLibraryCanNext =
    playlistLibraryStartClamped + playlistLibraryPageSize < libraryTablePlaylists.length;

  const paginatedPlaylists = useMemo(() => {
    return libraryTablePlaylists.slice(
      playlistLibraryStartClamped,
      playlistLibraryStartClamped + playlistLibraryPageSize,
    );
  }, [libraryTablePlaylists, playlistLibraryStartClamped, playlistLibraryPageSize]);

  const playlistLibraryPageRangeLabel = useMemo(() => {
    if (libraryTablePlaylists.length === 0) return '';
    const start = playlistLibraryStartClamped + 1;
    const end = Math.min(
      libraryTablePlaylists.length,
      playlistLibraryStartClamped + playlistLibraryPageSize,
    );
    return `${start}–${end} of ${libraryTablePlaylists.length}`;
  }, [libraryTablePlaylists.length, playlistLibraryStartClamped, playlistLibraryPageSize]);

  /**
   * A–Z index over an alphabetical copy of the current library (display titles).
   * Letter clicks force name↑ sort and pin that letter at the top row.
   */
  const playlistLibraryLetterIndex = useMemo(() => {
    const alpha = [...libraryTablePlaylists].sort((a, b) =>
      playlistLibraryDisplayTitle(a, stripGoTPrefix, titleFlagStripList).localeCompare(
        playlistLibraryDisplayTitle(b, stripGoTPrefix, titleFlagStripList),
        undefined,
        { sensitivity: 'base' },
      ),
    );
    const firstIndexByLetter = new Map<string, number>();
    alpha.forEach((p, i) => {
      const letter = playlistLibraryLetterBucket(
        playlistLibraryDisplayTitle(p, stripGoTPrefix, titleFlagStripList),
      );
      if (!firstIndexByLetter.has(letter)) firstIndexByLetter.set(letter, i);
    });
    return firstIndexByLetter;
  }, [libraryTablePlaylists, stripGoTPrefix, titleFlagStripList]);

  const jumpPlaylistLibraryToLetter = useCallback(
    (letter: string) => {
      const idx = playlistLibraryLetterIndex.get(letter);
      if (idx == null || idx < 0) return;
      // A→Z by display title, then put the first matching letter at row 1 (not mid-page).
      setPlaylistShuffleOrder(null);
      setPlaylistSort({ key: 'name', dir: 'asc' });
      setPlaylistLibraryStartIndex(idx);
    },
    [playlistLibraryLetterIndex],
  );

  const setPlaylistLibraryPageSizeAndPersist = useCallback((size: number) => {
    const next = (PLAYLIST_LIBRARY_PAGE_SIZE_OPTIONS as readonly number[]).includes(size)
      ? size
      : 25;
    setPlaylistLibraryPageSize(next);
    setPlaylistLibraryStartIndex(0);
    try {
      localStorage.setItem(PLAYLIST_LIBRARY_PAGE_SIZE_KEY, String(next));
    } catch {
      /* ignore */
    }
  }, []);

  const goPlaylistLibraryPageAligned = useCallback(
    (pageZeroBased: number) => {
      const page = Math.min(playlistLibraryPageCount - 1, Math.max(0, pageZeroBased));
      setPlaylistLibraryStartIndex(page * playlistLibraryPageSize);
    },
    [playlistLibraryPageCount, playlistLibraryPageSize],
  );

  const playlistLibrarySourceCounts = useMemo(() => {
    const spotify = sortedFilteredPlaylists.filter((p) => !p.youtubeMusic && !p.appleMusic && !p.catalog).length;
    const youtube = sortedFilteredPlaylists.filter((p) => p.youtubeMusic).length;
    const apple = sortedFilteredPlaylists.filter((p) => p.appleMusic).length;
    return { spotify, youtube, apple, tempo: tempoLibraryPacks.length };
  }, [sortedFilteredPlaylists, tempoLibraryPacks.length]);

  useEffect(() => {
    setPlaylistLibraryStartIndex(0);
  }, [
    playlistQuery,
    showAllPlaylists,
    parsedPlaylistTitleFlags,
    // Intentionally omit playlistSort — A–Z jump sets name↑ + start index together.
    playlistLibrarySource,
    playlistLibraryPageSize,
  ]);

  // Switching library source drops a shuffle that was built for a different row set.
  useEffect(() => {
    setPlaylistShuffleOrder(null);
    setPlaylistSort((prev) => (prev.key === 'shuffle' ? { key: 'none', dir: 'asc' } : prev));
  }, [playlistLibrarySource]);

  useEffect(() => {
    if (libraryTablePlaylists.length === 0) {
      setPlaylistLibraryStartIndex(0);
      return;
    }
    setPlaylistLibraryStartIndex((i) =>
      Math.min(Math.max(0, i), libraryTablePlaylists.length - 1),
    );
  }, [libraryTablePlaylists.length]);

  /** Spotify + YouTube + Apple Music rows so round buckets resolve dragged ids from either source. */
  const playlistsForRoundPlanner = useMemo(() => {
    const m = new Map<string, Playlist>();
    for (const p of playlists) {
      const id = normalizeSpotifyPlaylistId(p.id);
      if (id) m.set(id, p);
    }
    for (const p of youtubeMusicPlaylists) {
      const id = normalizeSpotifyPlaylistId(p.id);
      if (id) m.set(id, p);
    }
    for (const p of appleMusicPlaylists) {
      const id = normalizeSpotifyPlaylistId(p.id);
      if (id) m.set(id, p);
    }
    return Array.from(m.values());
  }, [playlists, youtubeMusicPlaylists, appleMusicPlaylists]);

  /** Shown when the library table has no rows (search or filter). */
  const playlistLibraryEmptyMessage = useMemo(() => {
    const q = playlistQuery.trim();
    if (q) return 'No playlists match your search.';
    const merged = [...playlists, ...youtubeMusicPlaylists, ...appleMusicPlaylists];
    if (merged.length === 0) {
      if (isSpotifyConnected && spotifyMyPlaylistsTotal === 0) {
        return 'Spotify reports 0 playlists for the connected account. Create playlists in Spotify or connect YouTube/Apple Music under Connection, then refresh.';
      }
      return 'No playlists loaded yet. Connect Spotify, YouTube Music, and/or Apple Music under Connection, then refresh your library.';
    }
    if (!showAllPlaylists && playlists.length > 0) {
      const flagged = playlists.filter((p) =>
        playlistMatchesTitleFlags(p.name, parsedPlaylistTitleFlags),
      );
      if (flagged.length === 0) {
        return `Spotify returned ${playlists.length} playlist(s), but none match your title flags (${
          parsedPlaylistTitleFlags.join(', ') || 'none set'
        }). Switch to "All", or change your flags under Saved host preferences.`;
      }
    }
    return 'No playlists in this view.';
  }, [
    playlistQuery,
    playlists,
    youtubeMusicPlaylists,
    appleMusicPlaylists,
    showAllPlaylists,
    parsedPlaylistTitleFlags,
    spotifyMyPlaylistsTotal,
    isSpotifyConnected,
  ]);

  const handleYoutubeMusicMixPlaylistsChange = useCallback((rows: YoutubeMixPlaylistRow[]) => {
    setYoutubeMusicPlaylists(rows);
  }, []);

  const handleAppleMusicMixPlaylistsChange = useCallback((rows: AppleMixPlaylistRow[]) => {
    setAppleMusicPlaylists(rows);
  }, []);

  /** Stable — HostAppleMusicSection must not get a new function every render (status refetch loop). */
  const handleAppleMusicConnectionChange = useCallback((connected: boolean) => {
    setAppleMusicConnected((prev) => (prev === connected ? prev : connected));
  }, []);

  const handleAppleMusicConnectedSuccess = useCallback(() => {
    connectionModalDismissedRef.current = false;
    setShowConnectionModal(false);
  }, []);

  const prevAppleConnectedForLibraryRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevAppleConnectedForLibraryRef.current === null) {
      prevAppleConnectedForLibraryRef.current = appleMusicConnected;
      return;
    }
    if (prevAppleConnectedForLibraryRef.current === appleMusicConnected) return;
    prevAppleConnectedForLibraryRef.current = appleMusicConnected;
    setAppleMusicLibraryRefreshNonce((n) => n + 1);
  }, [appleMusicConnected]);

  const togglePlaylistSort = useCallback((key: 'name' | 'tracks') => {
    setPlaylistShuffleOrder(null);
    setPlaylistSort((prev) => {
      if (prev.key !== key) return { key, dir: 'asc' };
      return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
    });
    setPlaylistLibraryStartIndex(0);
  }, []);

  const resetPlaylistLibrarySort = useCallback(() => {
    setPlaylistSort({ key: 'none', dir: 'asc' });
    setPlaylistShuffleOrder(null);
    setPlaylistLibraryStartIndex(0);
  }, []);

  /** Shuffle the playlists currently shown for this library source (My Spotify / YT / Apple). */
  const applyPlaylistLibraryShuffle = useCallback(() => {
    const sourceRows =
      playlistLibrarySource === 'youtube'
        ? filteredPlaylists.filter((p) => p.youtubeMusic)
        : playlistLibrarySource === 'apple'
          ? filteredPlaylists.filter((p) => p.appleMusic)
          : filteredPlaylists.filter((p) => !p.youtubeMusic && !p.appleMusic && !p.catalog);
    setPlaylistShuffleOrder(shuffleSongs(sourceRows.map((p) => String(p.id))));
    setPlaylistSort({ key: 'shuffle', dir: 'asc' });
    setPlaylistLibraryStartIndex(0);
  }, [filteredPlaylists, playlistLibrarySource]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await hostFetch(`${API_BASE || ''}/api/auth/me`);
        if (cancelled) return;
        if (!res.ok) {
          clearHostJwt();
          setHostAccount(null);
          return;
        }
        const data = (await res.json()) as {
          user?: { id: number; email?: string | null; displayName?: string | null } | null;
          hostToken?: string;
        };
        if (!data.user) {
          clearHostJwt();
          setHostAccount(null);
          return;
        }
        if (data.hostToken && typeof data.hostToken === 'string') setHostJwt(data.hostToken);
        setHostAccount(data.user);
      } catch {
        if (!cancelled) {
          clearHostJwt();
          setHostAccount(null);
        }
      } finally {
        if (!cancelled) setHostAuthBootstrapDone(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** After Spotify status is known: mark catalog as skipped without hitting Spotify when host has not connected Spotify. */
  useEffect(() => {
    if (!hostAuthBootstrapDone || !spotifyInitialCheckDone) return;
    if (isSpotifyConnected) return;
    setCatalogPacksProbeDone(true);
    setCatalogPacksFetchOk(false);
    setCatalogPacksConfigured(false);
    setCatalogPackOptions([]);
    setCatalogPacksFetchUnauthorized(false);
    setCatalogPrefixDiscoverySkipped(false);
  }, [hostAuthBootstrapDone, spotifyInitialCheckDone, isSpotifyConnected]);

  // Update visible playlists when library loads or filter mode changes (keep assigned rows visible)
  useEffect(() => {
    const merged = [...playlists, ...youtubeMusicPlaylists, ...appleMusicPlaylists];
    if (merged.length > 0) {
      const basePlaylists = filterBasePlaylistsForMix(merged, showAllPlaylists, parsedPlaylistTitleFlags);
      setVisiblePlaylists(
        basePlaylists.filter((p: Playlist) => normalizeSpotifyPlaylistId(p.id) !== ''),
      );
    } else {
      setVisiblePlaylists([]);
    }
  }, [playlists, youtubeMusicPlaylists, appleMusicPlaylists, showAllPlaylists, parsedPlaylistTitleFlags]);

  /** YouTube Music connection status (for auto-open connection when no system is linked). */
  useEffect(() => {
    if (!showYoutubeMusicInConnectionModal) {
      setYoutubeStatusReady(true);
      setYoutubeMusicConnected(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await hostFetch(`${API_BASE || ''}/api/youtube/music/status?_=${Date.now()}`, {
          cache: 'no-store',
        });
        const data = (await r.json().catch(() => ({}))) as { connected?: boolean };
        if (!cancelled) setYoutubeMusicConnected(!!data.connected);
      } catch {
        if (!cancelled) setYoutubeMusicConnected(false);
      } finally {
        if (!cancelled) setYoutubeStatusReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showYoutubeMusicInConnectionModal, ytMusicLibraryRefreshNonce]);

  /** Apple Music connection status. */
  useEffect(() => {
    if (!showAppleMusicInConnectionModal) {
      setAppleStatusReady(true);
      setAppleMusicConnected(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await hostFetch(`${API_BASE || ''}/api/apple/music/status?_=${Date.now()}`, {
          cache: 'no-store',
        });
        const data = (await r.json().catch(() => ({}))) as { connected?: boolean; configured?: boolean };
        if (!cancelled) {
          setAppleMusicConnected(!!data.connected);
          if (data.configured === true) setAppleMusicServerConfigured(true);
        }
      } catch {
        if (!cancelled) setAppleMusicConnected(false);
      } finally {
        if (!cancelled) setAppleStatusReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showAppleMusicInConnectionModal, appleMusicLibraryRefreshNonce]);

  /** Open connection modal until Spotify and/or YouTube/Apple is ready (unless host dismissed). */
  useEffect(() => {
    if (!spotifyInitialCheckDone) return;
    if (showYoutubeMusicInConnectionModal && !youtubeStatusReady) return;
    if (showAppleMusicInConnectionModal && !appleStatusReady) return;
    if (hostPlaybackSystemsReady) {
      connectionModalDismissedRef.current = false;
      return;
    }
    if (connectionModalDismissedRef.current) return;
    if (!initialConnectionPromptRef.current) {
      initialConnectionPromptRef.current = true;
    }
    setShowConnectionModal(true);
  }, [
    spotifyInitialCheckDone,
    youtubeStatusReady,
    showYoutubeMusicInConnectionModal,
    appleStatusReady,
    showAppleMusicInConnectionModal,
    hostPlaybackSystemsReady,
  ]);


  /** Spotify lost mid-show: reopen Connection; only auto-close after reconnect if host did not open it manually. */
  useEffect(() => {
    const prev = prevSpotifyConnectedRef.current;
    if (spotifyInitialCheckDone && prev === true && isSpotifyConnected === false) {
      connectionModalOpenedByUserRef.current = false;
      setShowConnectionModal(true);
    }
    if (
      prev === false &&
      isSpotifyConnected === true &&
      !connectionModalOpenedByUserRef.current
    ) {
      setShowConnectionModal(false);
    }
    prevSpotifyConnectedRef.current = isSpotifyConnected;
  }, [isSpotifyConnected, spotifyInitialCheckDone]);

  useEffect(() => {
    if (!showConnectionModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissConnectionModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showConnectionModal, dismissConnectionModal]);

  useEffect(() => {
    if (!showConnectionModal) return;
    const restoreTo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (!showConnectionModalScrollRef.current) {
        document.body.style.overflow = restoreTo;
      }
    };
  }, [showConnectionModal]);

  /** Collapse Tonight once when playback starts; leave it alone if the host re-opens it.
   *  Focused host layouts keep Tonight closed so the dashboard stays primary. */
  useEffect(() => {
    const playing = gameState === 'playing';
    const declutterLayout =
      gameLayout === 'compact' ||
      gameLayout === 'show_desk' ||
      gameLayout === 'focus' ||
      gameLayout === 'transport';
    if (declutterLayout) {
      setTonightOpen(false);
    } else if (playing && !tonightWasPlayingRef.current) {
      setTonightOpen(false);
    }
    if (!playing && !declutterLayout) {
      setTonightOpen(true);
    }
    tonightWasPlayingRef.current = playing;
  }, [gameState, gameLayout]);

  const refreshRooms = useCallback(async () => {
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/rooms`);
      const data = await res.json();
      setRooms(Array.isArray(data?.rooms) ? data.rooms : []);
    } catch {
      setRooms([]);
    }
  }, []);

  const syncVenueSpotifyJamModeToRoom = useCallback(
    (enabled: boolean) => {
      if (!socket || !roomId) return;
      try {
        socket.emit('set-venue-spotify-jam-mode', { roomId, venueSpotifyJamMode: enabled });
      } catch {
        /* ignore */
      }
    },
    [socket, roomId],
  );

  const syncSimulateSpotifyPlaybackToRoom = useCallback(
    (enabled: boolean) => {
      if (!socket || !roomId) return;
      try {
        socket.emit('set-simulate-spotify-playback', { roomId, enabled });
      } catch {
        /* ignore */
      }
    },
    [socket, roomId],
  );

  const syncSelectedPlaybackDeviceToRoom = useCallback(
    (device: Device | null) => {
      if (!socket || !roomId) return;
      try {
        socket.emit('set-selected-playback-device', {
          roomId,
          deviceId: device?.id ?? null,
          device: device
            ? { id: device.id, name: device.name, type: device.type || 'Computer' }
            : null,
        });
      } catch {
        /* ignore */
      }
    },
    [socket, roomId],
  );

  const loadDevices = useCallback(async (options?: { force?: boolean }) => {
    if (!readHostSpotifyWebEnabled()) return;
    const force = options?.force === true;
    const now = Date.now();
    if (!force && now - lastLoadDevicesAtRef.current < LOAD_DEVICES_MIN_GAP_MS) {
      return;
    }
    try {
      setIsLoadingDevices(true);
      console.log('Loading Spotify devices...');
      const refreshQuery = force ? '?refresh=1' : '';
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/devices${refreshQuery}`);
      if (response.status === 401) {
        console.warn('Spotify not connected (401) while loading devices');
        setIsSpotifyConnected(false);
        setIsSpotifyConnecting(false);
        setSpotifyError('Spotify is not connected. Open Settings → Playback & connections to connect Spotify.');
        setDevices([]);
        return;
      }
      const data = await response.json();
      
      if (data.devices) {
        setDevices(data.devices);
        setSpotifyJamActive(!!data.jamActive);
        console.log('Devices loaded:', data.devices.length, 'devices');
        console.log('Device details:', data.devices);
        if (data.currentDevice) {
          console.log('Current playback device:', data.currentDevice.name, data.currentDevice.id);
        }

        const pendingId = pendingRoomDeviceIdRef.current;
        const deviceList = data.devices as Device[];
        const picked = pickPreferredPlaybackDevice(deviceList, {
          pendingId: pendingId ?? undefined,
          savedId: data.savedDevice?.id,
          currentId: data.currentDevice?.id,
          venueJamMode: venueSpotifyJamMode,
        });
        if (pendingId && picked?.id === pendingId) {
          pendingRoomDeviceIdRef.current = null;
        }
        if (picked) {
          setSelectedDevice(picked);
          syncSelectedPlaybackDeviceToRoom(picked);
          console.log('Playback device selected:', picked.name);
        }
      } else {
        console.error('Failed to load devices:', data.error);
      }
    } catch (error) {
      console.error('Error loading devices:', error);
    } finally {
      lastLoadDevicesAtRef.current = Date.now();
      setIsLoadingDevices(false);
    }
  }, [syncSelectedPlaybackDeviceToRoom, venueSpotifyJamMode]);

  /** Transfer playback to the locked device (play=true keeps Windows Now Playing bound). */
  const activateSelectedDevice = useCallback(async () => {
    const d = selectedDevice;
    if (!d?.id || activateDeviceBusy) return;
    setActivateDeviceBusy(true);
    try {
      const r = await hostFetch(`${API_BASE || ''}/api/spotify/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: d.id, play: true }),
      });
      const data = (await r.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };
      if (r.ok && data.success) {
        showToast(`${d.name} is ready for Tempo.`, 'success');
        await loadDevices({ force: true });
      } else {
        showToast(
          data.error ||
            `Couldn't activate ${d.name}. Open Spotify on it, then tap Refresh devices.`,
          'warn',
        );
      }
    } catch {
      showToast(`Couldn't reach the server to activate ${d.name}.`, 'warn');
    } finally {
      setActivateDeviceBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showToast is stable enough (module-level DOM toast)
  }, [selectedDevice, activateDeviceBusy, loadDevices]);

  /** After YouTube Music OAuth redirect (?youtube_music=connected), strip param and refetch merged library playlists. */
  useEffect(() => {
    if (searchParams.get('youtube_music') !== 'connected') return;
    const next = new URLSearchParams(searchParams);
    next.delete('youtube_music');
    setSearchParams(next, { replace: true });
    setYtMusicLibraryRefreshNonce((n) => n + 1);
  }, [searchParams, setSearchParams]);

  /** After server-side Spotify OAuth redirect (?spotify=connected), refresh status and clean URL. */
  useEffect(() => {
    if (searchParams.get('spotify') !== 'connected') return;
    const ac = new AbortController();
    const next = new URLSearchParams(searchParams);
    next.delete('spotify');
    setSearchParams(next, { replace: true });

    const fetchStatus = async () => {
      const cacheBuster = Date.now();
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/status?_=${cacheBuster}`);
      const data = (await response.json()) as { connected?: boolean; webApiQuarantine?: unknown };
      if (data.webApiQuarantine != null) {
        setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
      }
      const ok = data.connected === true;
      writeHostSpotifyWebEnabled(ok);
      return ok;
    };

    let deviceRetryTimer: number | null = null;
    const refresh = async () => {
      try {
        // Give session + Spotify token propagation a moment after full-page redirect (avoids racing the socket effect's status check).
        await new Promise((r) => setTimeout(r, 750));
        if (ac.signal.aborted) return;
        let ok = await fetchStatus();
        if (!ok && !ac.signal.aborted) {
          await new Promise((r) => setTimeout(r, 1500));
          if (!ac.signal.aborted) ok = await fetchStatus();
        }
        if (ac.signal.aborted) return;
        if (ok) {
          try {
            sessionStorage.removeItem(SPOTIFY_SKIP_AUTO_CONNECT_KEY);
          } catch {
            /* ignore */
          }
          setIsSpotifyConnected(true);
          setIsSpotifyConnecting(false);
          setlistDebounceExtraAfterSpotifyConnectMsRef.current = 2400;
          await loadPlaylists();
          await new Promise((r) => setTimeout(r, 1500));
          await loadDevices();
          // Only force a second devices poll if the first returned empty (Connect cold-start).
          deviceRetryTimer = window.setTimeout(() => {
            if (ac.signal.aborted) return;
            if ((devicesRef.current?.length ?? 0) === 0) {
              void loadDevices({ force: true });
            }
          }, 4000);
        } else {
          setSpotifyError(
            'Spotify did not report connected yet. Wait a few seconds and use Connect Spotify again, or refresh the page.'
          );
        }
      } catch (e) {
        console.error('Post-Spotify OAuth refresh failed:', e);
      } finally {
        if (!ac.signal.aborted) setSpotifyInitialCheckDone(true);
      }
    };
    void refresh();
    return () => {
      if (deviceRetryTimer) clearTimeout(deviceRetryTimer);
      ac.abort();
    };
  }, [searchParams, setSearchParams, loadPlaylists, loadDevices]);

  const fetchPlaybackState = useCallback(async () => {
    if (!readHostSpotifyWebEnabled()) return;
    try {
      const resp = await hostFetch(`${API_BASE || ''}/api/spotify/current-playback`);
      if (!resp.ok) {
        if (resp.status >= 500) return; // ignore transient 5xx
        return;
      }
      const data = await resp.json();
      if (data.success && data.playbackState) {
        // Shuffle/repeat state removed - not used in UI
        // setShuffleEnabled(!!data.playbackState.shuffle_state);
        // const rep = (data.playbackState.repeat_state || 'off') as 'off' | 'track' | 'context';
        // setRepeatState(rep);
      }
    } catch (e) {
      // ignore
    }
  }, []);

  /** Back off host polling of /api/spotify/current-playback when server returns 429. */
  const spotifyPollBackoffUntilRef = useRef(0);
  /** Throttle getUserPlaylists on socket reconnect to avoid piling on Spotify (429) next to OAuth / status checks. */
  const lastLoadPlaylistsOnSocketReconnectAtRef = useRef(0);
  const lastLoadDevicesOnSocketReconnectAtRef = useRef(0);
  const lastLoadDevicesAtRef = useRef(0);
  const LOAD_DEVICES_MIN_GAP_MS = 12_000;
  /** Last non-empty list sent in finalize-mix (React state can lag right after setSongList / socket events). */
  const lastFinalizeMixSongListRef = useRef<Song[] | null>(null);
  /** Mirror songList for incremental setlist fetches (avoids refetching every playlist on each new selection). */
  const songListRef = useRef<Song[]>([]);
  /** Playlist ids we have already fully loaded track lists for. */
  const fullyLoadedPlaylistIdsRef = useRef<Set<string>>(new Set());
  /** Spotify playlist ids whose library `tracks` total changed — next setlist build must refetch with refresh=1. */
  const playlistIdsNeedingTrackRefreshRef = useRef<Set<string>>(new Set());
  /** Playlist id -> epoch ms until which auto track hydration is skipped after a Spotify 5xx (mirrors server cooldown; manual Refresh bypasses). */
  const playlistTracksUnavailableUntilRef = useRef<Map<string, number>>(new Map());
  /** Extra debounce once after Spotify OAuth / reconnect before setlist import (ms). */
  const setlistDebounceExtraAfterSpotifyConnectMsRef = useRef(0);
  const webApiQuarantineRef = useRef(webApiQuarantine);
  webApiQuarantineRef.current = webApiQuarantine;
  /** Bumped to cancel in-flight generateSongList from selection/debounce — does not invalidate Finalize Mix (see finalizeSetlistGenerationRef). */
  const setlistBuildGenerationRef = useRef(0);
  /** Finalize Mix builds use this alone so the 750ms debounced `generateSongList` cannot bump generation mid-fetch and yield an empty list + false rate-limit alert. */
  const finalizeSetlistGenerationRef = useRef(0);
  useEffect(() => {
    songListRef.current = songList;
  }, [songList]);
  const invalidateSetlistBuildCache = useCallback(() => {
    setlistBuildGenerationRef.current += 1;
    finalizeSetlistGenerationRef.current += 1;
    fullyLoadedPlaylistIdsRef.current.clear();
    // Do not clear playlistIdsNeedingTrackRefreshRef here — callers add ids after
    // invalidate (per-playlist refresh). Clearing wiped those flags immediately.
  }, []);

  /** Room-level finalize applies to one playlist mix — clear when switching to another round's prep. */
  const [finalizedMixPlaylistKey, setFinalizedMixPlaylistKey] = useState<string | null>(null);

  const clearPrepMixPlaybackState = useCallback(() => {
    setMixFinalized(false);
    setFinalizedMixPlaylistKey(null);
    setFinalizedOrder(null);
    finalizedOrderRef.current = null;
    finalizedOrderPlaylistKeyRef.current = null;
    pendingFinalizePlaylistKeyRef.current = null;
    lastFinalizePlaylistKeyRef.current = null;
    lastFinalizeMixSongListRef.current = null;
  }, []);

  /** Call log + now-playing UI for the prior round — reset when picking another round in prep. */
  const clearPrepRoundCallLogUi = useCallback(() => {
    setPlayedInOrder([]);
    setCurrentSong(null);
    setPlaybackTrackNumber(null);
    setPlaybackTrackTotal(null);
    setIsPlaying(false);
    setYoutubeHostPlayback(null);
      setAppleHostPlayback(null);
    setPlaybackState((prev) => ({
      ...prev,
      isPlaying: false,
      currentSong: null,
      duration: 0,
      currentTime: 0,
    }));
  }, []);

  const notifyServerPrepRoundSwitch = useCallback(() => {
    if (socket && roomId) {
      socket.emit('prep-select-round', { roomId });
    }
  }, [socket, roomId]);

  const applyLoadedTrackCountsFromSongs = useCallback((songs: Song[]) => {
    const perPlaylist = new Map<string, number>();
    const seenPerPlaylist = new Map<string, Set<string>>();
    for (const s of songs) {
      const pidRaw = s.sourcePlaylistId != null ? String(s.sourcePlaylistId).trim() : '';
      if (!pidRaw || !s.id) continue;
      const pid = canonicalPlaylistIdForMatch(pidRaw);
      let seen = seenPerPlaylist.get(pid);
      if (!seen) {
        seen = new Set();
        seenPerPlaylist.set(pid, seen);
      }
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      perPlaylist.set(pid, (perPlaylist.get(pid) ?? 0) + 1);
    }
    const merge = (prev: Playlist[]) =>
      prev.map((pl) => {
        const loaded = perPlaylist.get(canonicalPlaylistIdForMatch(pl.id));
        if (loaded == null) return pl;
        return { ...pl, tracksLoaded: loaded };
      });
    setPlaylists(merge);
    setSelectedPlaylists(merge);
    setSelectedCatalogPlaylists(merge);
  }, []);

  type PlaylistLoadStats = {
    removed?: number;
    unplayable?: number;
    samples?: Array<{ reason: string; name?: string; artist?: string }>;
  };

  const applyPlaylistLoadStats = useCallback((playlistId: string, stats: PlaylistLoadStats) => {
    const removed = stats.removed ?? 0;
    const unplayable = stats.unplayable ?? 0;
    const samples = Array.isArray(stats.samples) ? stats.samples.slice(0, 5) : [];
    const merge = (prev: Playlist[]) =>
      prev.map((pl) => {
        if (canonicalPlaylistIdForMatch(pl.id) !== canonicalPlaylistIdForMatch(playlistId)) {
          return pl;
        }
        return {
          ...pl,
          tracksRemoved: removed,
          tracksUnplayable: unplayable,
          unplayableSamples: samples,
        };
      });
    setPlaylists(merge);
    setSelectedPlaylists(merge);
    setSelectedCatalogPlaylists(merge);
  }, []);

  const disconnectSpotify = useCallback(async () => {
    try {
      try {
        sessionStorage.setItem(SPOTIFY_SKIP_AUTO_CONNECT_KEY, '1');
      } catch {
        /* ignore */
      }
      writeHostSpotifyWebEnabled(false);
      if (catalogPacksLoadDebounceRef.current != null) {
        clearTimeout(catalogPacksLoadDebounceRef.current);
        catalogPacksLoadDebounceRef.current = null;
      }
      await hostFetch(`${API_BASE || ''}/api/spotify/clear`, { method: 'POST' });
      setIsSpotifyConnected(false);
      setPlaylists([]);
      setSpotifyError(null);
      setWebApiQuarantine({ active: false });
      setSongList([]);
      invalidateSetlistBuildCache();
      setSelectedCatalogPlaylists([]);
    } catch (error) {
      console.error('Error disconnecting Spotify:', error);
    }
  }, [invalidateSetlistBuildCache]);

  useEffect(() => {
    isSpotifyConnectedRef.current = isSpotifyConnected;
  }, [isSpotifyConnected]);

  // Intentionally no pagehide -> /api/spotify/clear: it fired on bfcache/navigation, wiped DB tokens, and caused
  // constant disconnect/reconnect + extra Web API load. Use the header Disconnect control to clear tokens.

  const saveSelectedDevice = useCallback(async () => {
    if (!selectedDevice) {
      hostNotice('Please select a device first');
      return;
    }
    if (isSpotifyJamDevice(selectedDevice) && !venueSpotifyJamMode) {
      hostNotice('Enable “Venue uses Spotify Jam” in Connection before selecting a Jam session as the playback device.');
      return;
    }
    if (!readHostSpotifyWebEnabled()) {
      hostNotice('Connect Spotify from Connection first.');
      return;
    }

    try {
      console.log('Saving device:', selectedDevice.name);
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/save-device`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ device: selectedDevice, venueSpotifyJamMode }),
      });

      const data = await response.json();
      if (data.success) {
        console.log('Device saved successfully:', data.message);
        syncSelectedPlaybackDeviceToRoom(selectedDevice);
        hostNotice(`Device saved: ${selectedDevice.name}`);
      } else {
        console.error('Failed to save device:', data.error);
        hostNotice(data.message || data.error || 'Failed to save device');
      }
    } catch (error) {
      console.error('Error saving device:', error);
      hostNotice('Error saving device');
    }
  }, [selectedDevice, syncSelectedPlaybackDeviceToRoom, venueSpotifyJamMode]);

  /** Room socket handlers — refs so io() is not recreated when loadPlaylists / mix selection changes. */
  const loadPlaylistsSocketRef = useRef(loadPlaylists);
  loadPlaylistsSocketRef.current = loadPlaylists;
  const loadDevicesSocketRef = useRef(loadDevices);
  loadDevicesSocketRef.current = loadDevices;
  const disconnectSpotifySocketRef = useRef(disconnectSpotify);
  disconnectSpotifySocketRef.current = disconnectSpotify;
  const invalidateSetlistBuildCacheSocketRef = useRef(invalidateSetlistBuildCache);
  invalidateSetlistBuildCacheSocketRef.current = invalidateSetlistBuildCache;
  const showHostAckNotificationSocketRef = useRef(showHostAckNotification);
  showHostAckNotificationSocketRef.current = showHostAckNotification;
  const navigateSocketRef = useRef(navigate);
  navigateSocketRef.current = navigate;
  const spotifyStatusCheckInFlightRef = useRef(false);

  useEffect(() => {
    if (!hostAuthBootstrapDone) return;

    console.log('HostView useEffect triggered');
    console.log('Current window.location.pathname:', window.location.pathname);
    console.log('Current window.location.href:', window.location.href);
    console.log('Room ID from params:', roomId);

    // Load saved custom patterns
    setSavedCustomPatterns(getSavedCustomPatterns());
    setSavedCompositePatterns(getSavedCompositePatterns());
    
    // Initialize socket connection (shared per room; deferred release on unmount for Strict Mode remounts)
    const hostJwt = getHostJwt();
    const { socket: newSocket, gen: hostSocketGeneration } = acquireHostRoomSocket(roomId || '', () =>
      io(SOCKET_URL || undefined, {
        transports: ['websocket'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 20000,
        auth: { token: hostJwt || '' },
      }),
    );
    setSocket(newSocket);
    /** One retry if first host join failed host-secret check (e.g. JWT not ready yet). */
    let hostSecretRetryOnce = false;
    /**
     * Only one join-room as host per socket lifecycle until disconnect/reconnect.
     * Without this, `connect` + `if (already connected)` (and Strict Mode remount overlap) can emit twice;
     * the second join hits room_has_host and kicks the user home — feels like a loop and skips the reuse modal.
     */
    let hostJoinEmitted = false;
    /** Set below; reconnect calls this after reset so host re-enters the room socket. */
    let emitHostJoinImpl: () => void = () => {};

    // Auto-refresh host player-card *snapshot* only (debounced). Never sends recover:true —
    // recovery deals / playlist API must not ride join/song UI refreshes.
    let playerCardsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const schedulePlayerCardsRefresh = (delayMs = 500) => {
      if (!roomId) return;
      if (playerCardsRefreshTimer) clearTimeout(playerCardsRefreshTimer);
      playerCardsRefreshTimer = setTimeout(() => {
        playerCardsRefreshTimer = null;
        try {
          newSocket.emit('request-player-cards', { roomId });
        } catch {
          /* ignore */
        }
      }, delayMs);
    };

    // Socket event listeners
    const applyPlayersRoster = (
      players: Array<{
        playerId?: string;
        playerName?: string;
        inPerson?: boolean;
        isVirtual?: boolean;
        avatar?: string;
      }>,
    ) => {
      if (!Array.isArray(players)) return;
      setJoinedPlayersRoster(
        new Map(
          players
            .filter((p) => p?.playerId)
            .map((p) => [
              String(p.playerId),
              {
                playerName: p.playerName || 'Unknown',
                inPerson: p.inPerson !== false,
                isVirtual: p.isVirtual === true || String(p.playerId).startsWith('virtual:'),
                avatar: typeof p.avatar === 'string' ? p.avatar : '',
              },
            ]),
        ),
      );
    };

    newSocket.on('room-players-roster', (data: any) => {
      applyPlayersRoster(data?.players);
    });

    newSocket.on('player-joined', (data: any) => {
      console.log('Player joined:', data);
      if (!data?.isHost && data?.playerId) {
        setJoinedPlayersRoster((prev) => {
          const next = new Map(prev);
          next.set(String(data.playerId), {
            playerName: data.playerName || 'Unknown',
            inPerson: data.inPerson !== false,
            isVirtual: data.isVirtual === true || String(data.playerId).startsWith('virtual:'),
            avatar: typeof data.avatar === 'string' ? data.avatar : '',
          });
          return next;
        });
      }
      schedulePlayerCardsRefresh(450);
    });
    newSocket.on('player-feedback', (data: any) => {
      const feedback = normalizePlayerFeedbackEntry(data);
      if (!feedback) return;
      setPlayerFeedback((prev) => mergePlayerFeedback(prev, feedback));
      addLog(`Player feedback — ${feedback.playerName}: ${feedback.message}`, 'info');
      const toastMessage =
        feedback.message.length > 140
          ? `${feedback.message.slice(0, 137)}…`
          : feedback.message;
      showToast(`Feedback from ${feedback.playerName}: ${toastMessage}`, 'info');
    });
    newSocket.on('host-tip-received', (data: any) => {
      const tip = normalizeHostTipActivityEntry(data);
      const msg =
        (tip && tip.message) ||
        (typeof data?.message === 'string' && data.message.trim()
          ? data.message.trim()
          : 'Someone tipped you');
      if (tip) setHostTips((prev) => mergeHostTipActivity(prev, tip));
      const tipNightOn =
        featureFlagsRef.current?.flags.some((flag) => flag.id === 'tip-night' && flag.active) === true;
      if (tip && tipCountsTowardNightGoal(tip) && roomId && tipNightOn) {
        void hostFetch(`${API_BASE || ''}/api/org/tips?roomId=${encodeURIComponent(roomId)}`)
          .then(async (res) => {
            if (!res.ok) return;
            const data = await res.json().catch(() => ({}));
            if (Number.isFinite(Number(data?.raisedCents))) {
              setTipNight((prev) => ({
                goalCents: Math.max(0, Math.round(Number(data?.goalCents) || prev.goalCents)),
                raisedCents: Math.max(0, Math.round(Number(data.raisedCents) || 0)),
              }));
            }
          })
          .catch(() => {
            /* Keep the last known night total if the refresh fails. */
          });
      }
      const thanks = tip && tip.status !== 'opened' ? `Thanks — ${msg}` : msg;
      showToast(thanks, tip?.status === 'opened' ? 'info' : 'success');
      addLog(thanks, 'info');
    });
    newSocket.on('tip-jar', (data: any) => {
      const jar = data?.tipJar;
      if (!jar || typeof jar !== 'object') return;
      setTipNight({
        goalCents: Math.max(0, Math.round(Number(jar.nightGoalCents) || 0)),
        raisedCents: Math.max(0, Math.round(Number(jar.nightRaisedCents) || 0)),
      });
    });
    newSocket.on('song-request-updated', (data: any) => {
      const request = normalizeSongRequestEntry(data);
      if (!request) return;
      setSongRequests((prev) => mergeSongRequests(prev, request));
      if (request.status === 'pending') {
        showToast(
          `Song request from ${request.playerName}: ${request.title}${request.artist ? ` — ${request.artist}` : ''}`,
          'info',
        );
      }
    });
    newSocket.on('song-requests-cleared', () => setSongRequests([]));
    newSocket.on('max-song-requests-per-player-updated', (data: any) => {
      const n = Math.round(Number(data?.maxRequests));
      if (Number.isFinite(n) && n >= 1 && n <= 20) setMaxSongRequestsPerPlayer(n);
    });
    newSocket.on('song-request-removed', (data: any) => {
      const requestId = typeof data?.requestId === 'string' ? data.requestId : '';
      if (!requestId) return;
      setSongRequests((prev) => prev.filter((entry) => entry.id !== requestId));
      setRequestTrackPicker((prev) => (prev?.requestId === requestId ? null : prev));
    });
    newSocket.on('prequeue-updated', (data: any) => {
      setPreQueueEnabled(!!data?.enabled);
      if (typeof data?.window === 'number') setPreQueueWindow(data.window);
      addLog(`Pre-queue ${data?.enabled ? 'enabled' : 'disabled'} (window=${data?.window ?? preQueueWindow})`, 'info');
    });

    // Bingo verification: single handler (avoid duplicate listeners / double state updates)
    newSocket.on('host-card-check', (data: { paused?: boolean }) => {
      setGamePaused(!!data?.paused);
      if (data?.paused) addLog('Paused for a card check', 'info');
    });

    newSocket.on('printable-verify-result', (data: { ok?: boolean; queued?: boolean; message?: string }) => {
      setPaperCardBusy(false);
      const message = String(data?.message || (data?.ok ? 'Card verified.' : 'That card is not a bingo yet.'));
      addLog(message, data?.ok ? 'info' : 'warn');
      showHostAckNotificationSocketRef.current({
        title: data?.queued ? 'Card check' : 'Paper card',
        message,
        variant: data?.ok ? 'info' : 'warning',
      });
      if (data?.ok) setPaperCardCode('');
    });

    newSocket.on('bingo-verification-needed', (data: any) => {
      console.log('?? Bingo verification needed:', data?.playerName);
      setPendingVerification(data);
      setBingoVerificationBehindCount(Math.max(0, Number(data?.verificationQueueAheadCount) || 0));
      setGamePaused(true);
      addLog(`?? ${data.playerName} called BINGO - verification needed!`, 'warn');
      playHostAlertSound();
      schedulePlayerCardsRefresh(120);
    });

    newSocket.on('bingo-verification-queued', (data: any) => {
      const n = Math.max(0, Number(data?.waitingAhead) || 0);
      setBingoVerificationBehindCount(n);
      addLog(`${data?.playerName || 'Player'} bingo queued — ${n} waiting behind current verification`, 'warn');
    });

    newSocket.on('display-presence', (data: any) => {
      setDisplayPresence({
        connected: !!data?.connected,
        lastSeenAt: typeof data?.lastSeenAt === 'number' ? data.lastSeenAt : null,
        stale: !!data?.stale,
      });
    });

    newSocket.on('replay-snippet-result', (data: any) => {
      if (data?.ok) {
        addLog('New cut — same song, new snippet window', 'info');
        showToast('New cut', 'info');
        setGamePaused(false);
        setIsPlaying(true);
      } else {
        const why = typeof data?.error === 'string' ? data.error : '';
        const hint =
          why === 'not_playing'
            ? 'Game is not playing'
            : why === 'no_device'
              ? 'No Spotify device locked'
              : why === 'spotify_quarantined'
                ? 'Spotify rate-limited — wait a moment'
                : why === 'not_host'
                  ? 'Host session mismatch — refresh host'
                  : why === 'jam_not_found'
                    ? 'Venue Jam not found'
                    : 'Could not bump clip';
        addLog(`Bump failed${why ? `: ${why}` : ''}`, 'warn');
        showToast(hint, 'error');
      }
    });

    newSocket.on('undo-skip-result', (data: any) => {
      if (data?.ok) {
        setCanUndoSkip(false);
        addLog('Undid last skip', 'info');
        showToast('Undid last skip', 'info');
      } else {
        showToast('Cannot undo skip (window expired or playback busy)', 'warn');
      }
    });

    newSocket.on('mark-song-played-result', (data: any) => {
      setMarkPlayedBusy(false);
      if (!data?.ok) {
        showToast('Could not mark track as played', 'error');
        return;
      }
      const songId = data.songId as string | undefined;
      if (songId) {
        const title = getDisplaySongTitle(songId, data.songName || '');
        const artist = getDisplaySongArtist(songId, data.artistName || '');
        setPlayedInOrder((prev) => {
          if (prev.some((p) => p.id === songId)) return prev;
          return [...prev, { id: songId, name: title, artist }];
        });
      }
      addLog(data.added ? 'Marked current track as played' : 'Track was already marked played', 'info');
      showToast(data.added ? 'Marked as played' : 'Already marked played', 'info');
    });

    newSocket.on('song-marked-played', (data: any) => {
      const songId = data?.songId as string | undefined;
      if (!songId) return;
      const title = getDisplaySongTitle(songId, data.songName || '');
      const artist = getDisplaySongArtist(songId, data.artistName || '');
      setPlayedInOrder((prev) => {
        if (prev.some((p) => p.id === songId)) return prev;
        return [...prev, { id: songId, name: title, artist }];
      });
    });

    newSocket.on('bingo-verified', (data: any) => {
      if (verificationTimeoutRef.current) {
        clearTimeout(verificationTimeoutRef.current);
        verificationTimeoutRef.current = null;
      }
      console.log('Bingo verified:', data);
      setPendingVerification(null);
      setBingoVerificationBehindCount(0);
      setIsProcessingVerification(false);
      if (Array.isArray(data?.roundWinners)) setRoundWinners(data.roundWinners);
      if (Array.isArray(data?.patternPrizeLadder)) {
        setLivePatternPrizeLadder(normalizePatternPrizeLadder(data.patternPrizeLadder));
      }

      if (data.error === 'no_pending') {
        addLog(data.reason || 'No bingo claim was pending.', 'warn');
        setGamePaused(false);
        return;
      }
      if (data.error === 'player_not_found' || data.error === 'no_room' || data.error === 'not_host') {
        addLog(data.reason || 'Could not complete verification.', 'error');
        setGamePaused(false);
        return;
      }
      if (data.approved) {
        if (data.roundComplete) {
          setRoundComplete(data);
          setRoundPlayedPlaylistUi({
            creating: false,
            count: playedInOrderRef.current.length,
          });
          setRoundCallOrderPlaylistUi(null);
          setGamePaused(true);
          setIsPlaying(false);
          setCurrentSong(null);
          setGameState('waiting');
          gameStateRef.current = 'waiting';
          if (roomId) {
            writeActiveHostRoom({ roomId, gameState: 'waiting', updatedAt: Date.now() });
          }
          const completedRoundIndex = currentRoundIndexRef.current;
          const winnerName =
            typeof data.playerName === 'string' && data.playerName.trim()
              ? data.playerName.trim()
              : undefined;
          const winnerAvatar =
            typeof data.avatar === 'string' ? data.avatar : undefined;
          setEventRounds((prev) => {
            const cur = completedRoundIndex;
            if (cur < 0 || cur >= prev.length) return prev;
            const existing = prev[cur];
            if (existing.status === 'completed' && existing.winnerName) return prev;
            const next = [...prev];
            next[cur] = stampRoundPlayRecap(
              {
                ...existing,
                status: 'completed',
                completedAt: existing.completedAt || Date.now(),
                ...(winnerName ? { winnerName } : {}),
                ...(winnerAvatar != null ? { winnerAvatar } : {}),
              },
              playedInOrderRef.current,
              [finalizedOrderRef.current, existing.savedMixSnapshot?.songs],
            );
            try {
              localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
            } catch {
              /* ignore */
            }
            return next;
          });
          void ensurePlayedPlaylistForRoundRef.current(completedRoundIndex);
          addLog(`Round ${data.roundNumber} complete - ${data.playerName} wins!`, 'info');
          console.log('Round complete, showing options to host');
        } else if (data.gameEnded) {
          addLog(`Game ended - ${data.playerName} wins!`, 'info');
          setGameState('ended');
          setIsPlaying(false);
          setGamePaused(false);
        } else if (data.continued) {
          addLog(
            typeof data.message === 'string' && data.message.trim()
              ? data.message.trim()
              : `Bingo awarded to ${data.playerName} — round continues`,
            'info',
          );
          setGamePaused(false);
        } else {
          addLog(`Bingo approved for ${data.playerName}`, 'info');
        }
      } else {
        addLog(`Bingo rejected for ${data.playerName}: ${data.reason || 'Invalid pattern'}`, 'warn');
        setGamePaused(false);
      }
    });

    newSocket.on('game-started', (data: any) => {
      console.log('?? GAME-STARTED EVENT RECEIVED:', data);
      gameStateRef.current = 'playing';
      setGameState('playing');
      if (roomId) {
        writeActiveHostRoom({ roomId, gameState: 'playing', updatedAt: Date.now() });
      }
      setHostAwaitingLiveSync(false);
      console.log('?? SET GAME STATE TO PLAYING');
      setIsStartingGame(false);
      setBingoColumnPlaylistNames([]);
      setShowNightBoard(false);
      setSponsorScreen((prev) => ({ ...prev, visible: false }));
      if (Array.isArray(data?.roundWinners)) setRoundWinners(data.roundWinners);
      if (Array.isArray(data?.patternPrizeLadder)) {
        setLivePatternPrizeLadder(normalizePatternPrizeLadder(data.patternPrizeLadder));
      } else {
        setLivePatternPrizeLadder(null);
      }
      if (data?.sponsorScreen && typeof data.sponsorScreen === 'object') {
        const ss = data.sponsorScreen;
        setSponsorScreen({
          mediaUrl: typeof ss.mediaUrl === 'string' ? ss.mediaUrl : '',
          text: typeof ss.text === 'string' ? ss.text : '',
          qrUrl: typeof ss.qrUrl === 'string' ? ss.qrUrl : '',
          mediaKind: ss.mediaKind === 'video' ? 'video' : 'image',
          visible: false,
        });
      }
      addLog('Game started - state set to playing', 'info');
      setShowSongList(false);
      schedulePlayerCardsRefresh(800);
      const playback = songsFromServerPlaybackPayload(data?.playbackOrder);
      if (playback.length > 0) {
        finalizedOrderRef.current = playback;
        setFinalizedOrder(playback);
        setSongList(playback);
        applyLoadedTrackCountsFromSongs(playback);
        lastFinalizeMixSongListRef.current = playback;
        addLog(
          `Playback order (${playback.length} tracks, #1: ${playback[0]?.name || '?'})`,
          'info',
        );
      }
      if (roomId) {
        newSocket.emit('request-finalized-order', { roomId });
      }
    });

    // Receive playback order (same sequence as automatic playback / call numbers).
    newSocket.on('finalized-order', (data: any) => {
      try {
        const arr = songsFromServerPlaybackPayload(data?.order);
        if (arr.length > 0) {
          finalizedOrderRef.current = arr;
          setFinalizedOrder(arr);
          setSongList(arr);
          applyLoadedTrackCountsFromSongs(arr);
          lastFinalizeMixSongListRef.current = arr;
          finalizedOrderPlaylistKeyRef.current =
            pendingFinalizePlaylistKeyRef.current ?? mixPlaylistSelectionKeyRef.current;
          pendingFinalizePlaylistKeyRef.current = null;
          addLog(
            `Playback order (${arr.length} tracks, #1: ${arr[0]?.name || '?'})`,
            'info',
          );
        }
      } catch (e) {
        console.warn('Failed to parse finalized order:', e);
      }
    });

    newSocket.on('song-playing', (data: any) => {
      const snippetLengthSec =
        typeof data.snippetLength === 'number' && Number.isFinite(data.snippetLength)
          ? data.snippetLength
          : 30;
      const snippetDurationMs = Math.max(0, snippetLengthSec * 1000);
      const snippetElapsedMs =
        typeof data.snippetElapsedMs === 'number' && Number.isFinite(data.snippetElapsedMs)
          ? Math.min(snippetDurationMs, Math.max(0, data.snippetElapsedMs))
          : 0;
      const yt =
        data.youtubeMusic === true &&
        typeof data.youtubeVideoId === 'string' &&
        data.youtubeVideoId.length > 0;
      const apple =
        data.appleMusic === true &&
        typeof (data.appleSongId || data.songId) === 'string' &&
        String(data.appleSongId || data.songId).length > 0;
      if (yt) {
        setYoutubeHostPlayback({
          videoId: data.youtubeVideoId,
          startMs: typeof data.startMs === 'number' ? data.startMs : 0,
          snippetSeconds: snippetLengthSec,
        });
        setAppleHostPlayback(null);
      } else if (apple) {
        setAppleHostPlayback({
          songId: String(data.appleSongId || data.songId),
          startMs: typeof data.startMs === 'number' ? data.startMs : 0,
          snippetSeconds: snippetLengthSec,
        });
        setYoutubeHostPlayback(null);
      } else {
        setYoutubeHostPlayback(null);
        setAppleHostPlayback(null);
      }

      const ytf = youtubeTrackDisplayFields({
        name: data.songName,
        artist: data.artistName,
        youtubeMusic: data.youtubeMusic === true,
      });
      const displayTitleForUi = getDisplaySongTitle(data.songId, ytf.title);
      setCurrentSong({
        id: data.songId,
        name: displayTitleForUi,
        artist: ytf.artist,
        explicit: data.explicit === true,
      });
      lastSongEventAtRef.current = Date.now();
      setIsPlaying(true);
      setPlaybackState(prev => ({
        ...prev,
        isPlaying: true,
        currentSong: {
          id: data.songId,
          name: displayTitleForUi,
          artist: ytf.artist,
          explicit: data.explicit === true,
        },
        duration: snippetDurationMs,
        currentTime: snippetElapsedMs,
      }));
      setPlayedInOrder(prev => {
        if (prev.find(p => p.id === data.songId)) return prev; // prevent dupes
        return [...prev, { id: data.songId, name: displayTitleForUi, artist: ytf.artist }];
      });
      if (typeof data.playbackNumber === 'number' && data.playbackNumber > 0) {
        setPlaybackTrackNumber(data.playbackNumber);
      } else if (typeof data.currentIndex === 'number') {
        setPlaybackTrackNumber(data.currentIndex + 1);
      }
      if (typeof data.totalSongs === 'number' && data.totalSongs > 0) {
        setPlaybackTrackTotal(data.totalSongs);
      }

      // Reset pause tracking for new song
      setPausePosition(0);
      setIsPausedByInterface(false);
      
      console.log('Song playing:', data);
      addLog(
        `Now playing: ${displayTitleForUi}${ytf.artist ? ` — ${ytf.artist}` : ''}`,
        'info',
      );
      
      // Do not PUT /v1/me/player/volume on every song — ~75 calls/round burned shared
      // Spotify quota. Volume is set at Start / host slider / resume; Spotify keeps it.
      // Host card marks arrive via server `player-cards-update` on each call — do not
      // re-request (that used to run recovery deals and burn playlist API quota).
    });

    newSocket.on('final-song-started', (data: { songNumber?: number; totalSongs?: number; snippetSec?: number }) => {
      const n = data.songNumber ?? 75;
      const total = data.totalSongs ?? 75;
      const sec = data.snippetSec ?? 30;
      showHostAckNotificationSocketRef.current({
        title: 'Final song',
        message: `Song ${n} of ${total} finished. Playback stops now (${sec}s snippet complete).`,
        variant: 'warning',
      });
      playHostAlertSound();
    });

    // Handle bingo verification pending
    newSocket.on('bingo-verification-pending', (data: any) => {
      console.log('Bingo verification pending:', data.playerName);
        setGamePaused(true);
        // Play alert sound for host
        playHostAlertSound();
    });

    // Handle confirmed bingo wins (for winner tracking)
    newSocket.on('bingo-called', (data: any) => {
      // Only update winners list if this is a verified bingo
      if (data.verified && !data.awaitingVerification) {
        setWinners(prev => [...prev, data]);
        console.log('Bingo confirmed for:', data.playerName);
      }
      if (Array.isArray(data?.roundWinners)) setRoundWinners(data.roundWinners);
      if (Array.isArray(data?.patternPrizeLadder)) {
        setLivePatternPrizeLadder(normalizePatternPrizeLadder(data.patternPrizeLadder));
      }
    });

    // Handle round-complete event (sent to all clients)
    newSocket.on('round-complete', (data: any) => {
      console.log('Round complete event received:', data);
      if (data.roundWinners) {
        setRoundWinners(data.roundWinners);
      }
      // Match projector: card-only until host advances (reveal-winners-board).
      if (data.showNightBoard !== undefined) {
        setShowNightBoard(!!data.showNightBoard);
      } else {
        setShowNightBoard(false);
      }
      // Don't set roundComplete here - it's set by bingo-verified for host only
    });

    newSocket.on('night-board-visibility', (data: any) => {
      if (data?.visible !== undefined) setShowNightBoard(!!data.visible);
      if (Array.isArray(data?.roundWinners)) setRoundWinners(data.roundWinners);
    });

    newSocket.on('sponsor-screen-updated', (data: any) => {
      const ss = data?.sponsorScreen;
      if (!ss || typeof ss !== 'object') return;
      setSponsorScreen({
        mediaUrl: typeof ss.mediaUrl === 'string' ? ss.mediaUrl : '',
        text: typeof ss.text === 'string' ? ss.text : '',
        qrUrl: typeof ss.qrUrl === 'string' ? ss.qrUrl : '',
        mediaKind: ss.mediaKind === 'video' ? 'video' : 'image',
        visible: !!ss.visible,
      });
      if (typeof data?.error === 'string' && data.error.trim()) {
        addLog(data.error.trim(), 'warn');
      }
    });

    newSocket.on('game-resumed', () => {
      setGamePaused(false);
      // Sync volume after resume to ensure it matches interface
      setTimeout(() => {
        syncVolumeToSpotify();
      }, 500);
    });

    const patchHostPlayerCardEntry = (
      entry: any,
      songId: string,
      mode: 'set' | 'clear',
      title = '',
      artist = '',
    ) => {
      const list =
        Array.isArray(entry?.cards) && entry.cards.length > 0
          ? entry.cards
          : entry?.card
            ? [entry.card]
            : [];
      if (!list.length) return entry;
      const cards = list.map((card: any) => {
        if (!card?.squares) return card;
        const squares =
          mode === 'set'
            ? patchSquaresWithAlias(card.squares, songId, title, artist)
            : patchSquaresClearAlias(card.squares, songId);
        return { ...card, squares };
      });
      return { ...entry, card: cards[0], cards };
    };

    const patchHostPlayerCardsForAlias = (songId: string, title: string, artist: string) => {
      setPlayerCards((prev) => {
        const next = new Map(prev);
        Array.from(next.entries()).forEach(([pid, entry]) => {
          next.set(pid, patchHostPlayerCardEntry(entry, songId, 'set', title, artist));
        });
        return next;
      });
      setPlayerCardsVersion((v) => v + 1);
      setPendingVerification((pv: any) => {
        if (!pv?.playerCard?.squares) return pv;
        return {
          ...pv,
          playerCard: {
            ...pv.playerCard,
            squares: patchSquaresWithAlias(pv.playerCard.squares, songId, title, artist),
          },
        };
      });
    };

    const patchHostPlayerCardsClearAlias = (songId: string) => {
      setPlayerCards((prev) => {
        const next = new Map(prev);
        Array.from(next.entries()).forEach(([pid, entry]) => {
          next.set(pid, patchHostPlayerCardEntry(entry, songId, 'clear'));
        });
        return next;
      });
      setPlayerCardsVersion((v) => v + 1);
      setPendingVerification((pv: any) => {
        if (!pv?.playerCard?.squares) return pv;
        return {
          ...pv,
          playerCard: {
            ...pv.playerCard,
            squares: patchSquaresClearAlias(pv.playerCard.squares, songId),
          },
        };
      });
    };

    newSocket.on('song-alias-updated', (data: { songId: string; title: string; artist: string }) => {
      if (!data?.songId) return;
      setSongAliases((prev) => ({
        ...prev,
        [data.songId]: { title: data.title, artist: data.artist },
      }));
      patchHostPlayerCardsForAlias(data.songId, data.title, data.artist);
    });

    newSocket.on('song-alias-cleared', (data: { songId: string }) => {
      if (!data?.songId) return;
      setSongAliases((prev) => {
        const next = { ...prev };
        delete next[data.songId];
        return next;
      });
      patchHostPlayerCardsClearAlias(data.songId);
    });

    newSocket.on('all-song-aliases-response', (data: SongAliases) => {
      setSongAliases(data || {});
    });

    newSocket.on('song-alias-error', (data: { message?: string }) => {
      const msg = data?.message?.trim();
      if (msg) hostNotice(msg);
    });

    newSocket.on('game-ended', () => {
      setGamePaused(false);
      setIsPlaying(false);
      setGameState('ended');
      setYoutubeHostPlayback(null);
      setAppleHostPlayback(null);
      setPlaybackTrackNumber(null);
      setPlaybackTrackTotal(null);
    });

    newSocket.on('game-restarted', (data: any) => {
      console.log('Game restarted:', data);
      // Server is waiting again. Leave this tab on "playing" and the only play control
      // is Resume, which cannot start the round until a refresh reloads room state.
      gameStateRef.current = 'waiting';
      setGameState('waiting');
      setHostAwaitingLiveSync(false);
      setIsPausedByInterface(false);
      setPlayedInOrder([]);
      if (roomId) {
        writeActiveHostRoom({ roomId, gameState: 'waiting', updatedAt: Date.now() });
      }
      // Reset live-round host state. Keep night winners / board unless server says otherwise
      // (reset-game between rounds must not undo reveal-winners-board).
      setWinners([]);
      if (Array.isArray(data?.roundWinners)) {
        setRoundWinners(data.roundWinners);
      }
      if (data?.showNightBoard !== undefined) {
        setShowNightBoard(!!data.showNightBoard);
      }
      setRoundComplete(null);
      setIsPlaying(false);
      setGamePaused(false);
      setPendingVerification(null);
      setBingoVerificationBehindCount(0);
      setCurrentSong(null);
      setYoutubeHostPlayback(null);
      setAppleHostPlayback(null);
      setPlaybackTrackNumber(null);
      setPlaybackTrackTotal(null);
      addLog('Game restarted by host', 'info');
    });

    newSocket.on('song-replaced', (data: any) => {
      console.log('Song replaced:', data);
      // Update the song list with the new song
      setSongList(prev => {
        const newList = [...prev];
        const index = newList.findIndex(s => s.id === data.oldSongId);
        if (index !== -1) {
          newList[index] = data.newSong;
        }
        return newList;
      });
      
      // Update finalized order if it exists
      setFinalizedOrder(prev => {
        if (!prev) return prev;
        const newOrder = [...prev];
        const index = newOrder.findIndex(s => s.id === data.oldSongId);
        if (index !== -1) {
          newOrder[index] = data.newSong;
        }
        return newOrder;
      });
      
      addLog(`Song replaced: ${data.newSong.name} by ${data.newSong.artist}`, 'info');
    });

    // NEW: Handle next round reset (back to setup)
    newSocket.on('next-round-reset', (data: any) => {
      console.log('Next round reset to setup:', data);
      // CRITICAL: Clear round complete modal and pending verification
      setRoundComplete(null);
      setPendingVerification(null);
      setBingoVerificationBehindCount(0);
      setIsProcessingVerification(false);
      
      // Reset all game state
      setWinners([]);
      setGamePaused(false);
      setIsPlaying(false);
      setCurrentSong(null);
      setMixFinalized(false);
      lastFinalizePlaylistKeyRef.current = null;
      setPlaylists([]);
      setSelectedPlaylists([]);
      setSelectedCatalogPlaylists([]);
      setPattern('line');
      setRevealMode('off');
      setSongList([]);
      setFinalizedOrder([]);
      finalizedOrderPlaylistKeyRef.current = null;
      pendingFinalizePlaylistKeyRef.current = null;
      lastFinalizeMixSongListRef.current = null;
      invalidateSetlistBuildCacheSocketRef.current();
      
      // Preserve round winners history
      if (data.roundWinners) {
        setRoundWinners(data.roundWinners);
      }
      setShowNightBoard(false);
      
      addLog(`Round ${data.roundNumber} - Fresh setup ready! Select playlists to start.`, 'info');
      setHostSetupStep('playlist');
      console.log('? Host UI reset complete - ready for new round setup');
    });

    // NEW: Handle game session ended
    newSocket.on('game-session-ended', (data: any) => {
      console.log('Game session ended:', data);
      setRoundComplete(null);
      setGameState('ended');
      clearActiveHostRoom();
      setHostAwaitingLiveSync(false);
      setIsPlaying(false);
      void disconnectSpotifySocketRef.current();
      if (data.roundWinners) {
        setRoundWinners(data.roundWinners);
      }
      addLog(`Game session ended after ${data.totalRounds} rounds`, 'info');
    });

    newSocket.on('sync-state-response', (data: any) => {
      console.log('Sync state response:', data);
      const wasAlreadyPlaying = gameStateRef.current === 'playing';
      const merged = mergeHostGameStateFromRoomPayload(gameStateRef.current, data);
      gameStateRef.current = merged;
      setGameState(merged);
      if (roomId) {
        persistActiveHostRoomFromPayload(roomId, data);
      }
      if (merged === 'playing') {
        setHostAwaitingLiveSync(false);
        // Jump to Game only when entering a live game (load/reconnect) — mid-playback syncs
        // (e.g. each new track) must not yank the host off the tab they're working on.
        if (!wasAlreadyPlaying) setHostGlassNav('game');
      } else if (shouldClearHostAwaitingLiveSync(roomId, merged, data)) {
        setHostAwaitingLiveSync(false);
      }
      if (data.gameState) {
        addLog(`Synced game state to: ${data.gameState}`, 'info');
      }
      if (data.currentSong) {
        setCurrentSong(data.currentSong);
      }
      if (data.isPlaying !== undefined) {
        setIsPlaying(data.isPlaying);
      }
    });

    newSocket.on('player-left', (data: any) => {
      console.log('Player left:', data);
      if (data?.playerId) {
        setJoinedPlayersRoster((prev) => {
          const next = new Map(prev);
          next.delete(String(data.playerId));
          return next;
        });
      }
    });

    newSocket.on('hybrid-mode-updated', (data: any) => {
      if (typeof data?.hybridInPersonPlusOnline === 'boolean') {
        setHybridInPersonPlusOnline(data.hybridInPersonPlusOnline);
      }
    });

    newSocket.on('simulate-spotify-playback-updated', (data: any) => {
      if (typeof data?.simulateSpotifyPlayback === 'boolean') {
        setSimulateSpotifyPlayback(data.simulateSpotifyPlayback);
      }
    });

    newSocket.on('virtual-players-updated', (data: any) => {
      const message = typeof data?.message === 'string' ? data.message.trim() : '';
      if (!message) return;
      showToast(message, data?.ok === false ? 'error' : 'success');
    });

    newSocket.on('feature-flags', (data: any) => {
      const next = readFeatureFlagView(data);
      if (next) setFeatureFlags(next);
    });

    // Listen for pattern updates
    newSocket.on('pattern-updated', (data: any) => {
      if (data?.pattern) {
        const incomingPat = data.pattern === 'blackout' ? 'full_card' : data.pattern;
        setPattern(incomingPat);
        if (incomingPat === 'composite' && data.patternComposite != null) {
          const n = normalizePatternComposite(data.patternComposite);
          if (n) setPatternComposite(n);
        }
        if (incomingPat === 'line' && data.linesRequired != null) {
          setLinesRequired(normalizeLinesRequired(data.linesRequired));
        }
        if (incomingPat === 'custom') {
          setCustomMatchReverse(!!data.customMatchReverse);
          setCustomMatchAllowRotation(!!data.customMatchAllowRotation);
          setCustomMatchAllowMirror(!!data.customMatchAllowMirror);
          setCustomMatchAnywhere(!!data.customMatchAnywhere);
        }
        if (incomingPat !== 'custom') {
          setCustomMatchReverse(false);
          setCustomMatchAllowRotation(false);
          setCustomMatchAllowMirror(false);
          setCustomMatchAnywhere(false);
        }
        addLog(`Pattern updated to ${incomingPat}`, 'info');
      }
    });

    newSocket.on('public-display-font-size-updated', (data: any) => {
      if (typeof data?.fontSize === 'number') {
        setPublicDisplayFontSize(data.fontSize);
      }
    });

    newSocket.on('public-display-call-list-mode-updated', (data: any) => {
      const m = data?.mode;
      if (m === 'grouped' || m === '5x15' || m === 'auto') {
        setPublicDisplayCallListMode(m);
      }
    });

    newSocket.on('public-display-letter-reveal-interval-updated', (data: any) => {
      if (typeof data?.intervalSec === 'number' && Number.isFinite(data.intervalSec)) {
        const sec = Math.round(data.intervalSec);
        setLetterRevealIntervalSec(Math.min(120, Math.max(5, sec)));
      }
    });

    newSocket.on('public-display-title-reveal-mode-updated', (data: any) => {
      if (data?.mode !== undefined) {
        setPublicDisplayTitleRevealMode(normalizePublicDisplayTitleRevealMode(data.mode));
      }
    });

    newSocket.on('public-display-letter-reveal-toast-updated', (data: any) => {
      if (data?.enabled !== undefined) {
        setPublicDisplayLetterRevealToast(data.enabled !== false);
      }
    });

    newSocket.on('room-state', (payload: any) => {
      const wasAlreadyPlaying = gameStateRef.current === 'playing';
      const merged = mergeHostGameStateFromRoomPayload(gameStateRef.current, payload);
      gameStateRef.current = merged;
      setGameState(merged);
      if (roomId) {
        persistActiveHostRoomFromPayload(roomId, payload);
      }
      if (Array.isArray(payload?.playerFeedback)) {
        setPlayerFeedback((prev) => mergePlayerFeedback(prev, payload.playerFeedback));
      }
      if (Array.isArray(payload?.songRequests)) {
        setSongRequests((prev) => mergeSongRequests(prev, payload.songRequests));
      }
      if (payload?.tipJar && typeof payload.tipJar === 'object') {
        setTipNight({
          goalCents: Math.max(0, Math.round(Number(payload.tipJar.nightGoalCents) || 0)),
          raisedCents: Math.max(0, Math.round(Number(payload.tipJar.nightRaisedCents) || 0)),
        });
      }
      if (merged === 'playing') {
        setHostAwaitingLiveSync(false);
        // Server broadcasts room-state after every song start — only snap to the Game tab when
        // first entering a live game, never while the host is browsing another tab mid-playback.
        if (!wasAlreadyPlaying) setHostGlassNav('game');
      } else if (shouldClearHostAwaitingLiveSync(roomId, merged, payload)) {
        setHostAwaitingLiveSync(false);
      }
      if (payload?.isPlaying !== undefined) {
        setIsPlaying(!!payload.isPlaying);
      }
      if (payload?.bingoVerificationPending !== undefined || payload?.gameState !== undefined) {
        setGamePaused(
          payload?.bingoVerificationPending === true || payload?.gameState === 'paused_for_verification',
        );
      }
      const shouldHydrateLiveSnippetLength =
        payload?.isPlaying === true ||
        payload?.gameState === 'playing' ||
        payload?.gameState === 'paused_for_verification' ||
        payload?.gameState === 'paused' ||
        payload?.currentSong != null;
      if (shouldHydrateLiveSnippetLength && payload?.snippetLength !== undefined) {
        const nextSnippetLength = Number(payload.snippetLength);
        if (Number.isFinite(nextSnippetLength) && nextSnippetLength > 0) {
          setSnippetLength(Math.round(nextSnippetLength));
        }
      }
      if (shouldHydrateLiveSnippetLength && payload?.randomStarts !== undefined) {
        const rs = payload.randomStarts;
        if (rs === 'none' || rs === 'early' || rs === 'random') {
          setRandomStarts(rs);
        }
      }
      if (payload?.currentSong !== undefined) {
        const syncedSong = normalizeSyncedSongForHost(payload.currentSong);
        setCurrentSong(syncedSong);
        setPlaybackState((prev) => ({
          ...prev,
          isPlaying: payload?.isPlaying !== undefined ? !!payload.isPlaying : prev.isPlaying,
          currentSong: syncedSong,
          duration:
            syncedSong && typeof payload?.snippetLength === 'number'
              ? payload.snippetLength * 1000
              : syncedSong
                ? prev.duration
                : 0,
          currentTime: syncedSong ? prev.currentTime : 0,
        }));
        if (!syncedSong) {
          setYoutubeHostPlayback(null);
          setAppleHostPlayback(null);
        }
      }
      if (Array.isArray(payload?.winners)) {
        setWinners(payload.winners);
      }
      if (Array.isArray(payload?.roundWinners)) {
        setRoundWinners(payload.roundWinners);
      }
      if (Array.isArray(payload?.patternPrizeLadder)) {
        setLivePatternPrizeLadder(normalizePatternPrizeLadder(payload.patternPrizeLadder));
      } else if (Object.prototype.hasOwnProperty.call(payload || {}, 'patternPrizeLadder')) {
        setLivePatternPrizeLadder(null);
      }
      if (payload?.showNightBoard !== undefined) {
        setShowNightBoard(!!payload.showNightBoard);
      }
      if (payload?.sponsorScreen && typeof payload.sponsorScreen === 'object') {
        const ss = payload.sponsorScreen;
        setSponsorScreen({
          mediaUrl: typeof ss.mediaUrl === 'string' ? ss.mediaUrl : '',
          text: typeof ss.text === 'string' ? ss.text : '',
          qrUrl: typeof ss.qrUrl === 'string' ? ss.qrUrl : '',
          mediaKind: ss.mediaKind === 'video' ? 'video' : 'image',
          visible: !!ss.visible,
        });
      }
      if (payload?.mixFinalized !== undefined) {
        setMixFinalized(!!payload.mixFinalized);
      }
      if (typeof payload?.simulateSpotifyPlayback === 'boolean') {
        setSimulateSpotifyPlayback(payload.simulateSpotifyPlayback);
      }
      const nextFlags = readFeatureFlagView(payload?.featureFlags);
      if (nextFlags) setFeatureFlags(nextFlags);
      if (payload?.pattern) {
        const incomingPat = payload.pattern === 'blackout' ? 'full_card' : payload.pattern;
        setPattern(incomingPat);
        if (incomingPat === 'composite' && payload.patternComposite != null) {
          const normalized = normalizePatternComposite(payload.patternComposite);
          if (normalized) setPatternComposite(normalized);
        }
        if (incomingPat === 'line' && payload.linesRequired != null) {
          setLinesRequired(normalizeLinesRequired(payload.linesRequired));
        }
        if (incomingPat === 'custom') {
          setCustomMatchReverse(!!payload.customMatchReverse);
          setCustomMatchAllowRotation(!!payload.customMatchAllowRotation);
          setCustomMatchAllowMirror(!!payload.customMatchAllowMirror);
          setCustomMatchAnywhere(!!payload.customMatchAnywhere);
          if (Array.isArray(payload.customMask)) {
            const nextMask = payload.customMask.map((pos: any) => String(pos));
            setCustomMask(nextMask);
            setCustomPattern(nextMask);
          }
        } else {
          setCustomMatchReverse(false);
          setCustomMatchAllowRotation(false);
          setCustomMatchAllowMirror(false);
          setCustomMatchAnywhere(false);
          setCustomMask([]);
        }
      }
      if (Array.isArray(payload?.playlists)) {
        const syncedPlaylists = payload.playlists
          .map((playlist: any) => {
            const id = playlist?.id != null ? String(playlist.id).trim() : '';
            if (!id) return null;
            return {
              id,
              name: typeof playlist?.name === 'string' ? playlist.name : 'Playlist',
              tracks:
                typeof playlist?.tracks === 'number'
                  ? playlist.tracks
                  : typeof playlist?.trackCount === 'number'
                    ? playlist.trackCount
                    : 0,
              description: typeof playlist?.description === 'string' ? playlist.description : undefined,
              public: playlist?.public === true,
              collaborative: playlist?.collaborative === true,
              owner: typeof playlist?.owner === 'string' ? playlist.owner : undefined,
              hasExplicitTracks: playlist?.hasExplicitTracks === true,
              tracksLoaded: typeof playlist?.tracksLoaded === 'number' ? playlist.tracksLoaded : undefined,
              catalog: playlist?.catalog === true,
              youtubeMusic: playlist?.youtubeMusic === true,
            } as Playlist;
          })
          .filter((playlist: Playlist | null): playlist is Playlist => playlist != null);

        setSelectedPlaylists(syncedPlaylists.filter((playlist: Playlist) => !playlist.catalog));
        setSelectedCatalogPlaylists(
          syncedPlaylists.filter((playlist: Playlist) => playlist.catalog).map((playlist: Playlist) => ({
            ...playlist,
            catalog: true,
          })),
        );
        setPlaylists((prev) => {
          const merged = new Map(prev.map((playlist) => [normalizeSpotifyPlaylistId(playlist.id), playlist]));
          syncedPlaylists.forEach((playlist: Playlist) => {
            // Virtual meta-round rows render via their own pinned library row — never the Spotify list.
            if (isMetaPlaylistId(playlist.id)) return;
            const id = normalizeSpotifyPlaylistId(playlist.id);
            const existing = merged.get(id);
            merged.set(id, existing ? { ...existing, ...playlist } : playlist);
          });
          return Array.from(merged.values());
        });
        if (payload?.mixFinalized === true) {
          const syncedPlaylistKey = selectionPlaylistKey(syncedPlaylists);
          if (syncedPlaylistKey) {
            setFinalizedMixPlaylistKey(syncedPlaylistKey);
            finalizedOrderPlaylistKeyRef.current = syncedPlaylistKey;
          }
        }
      }
      if (Array.isArray(payload?.playedSongs)) {
        const detailedPlayedSongs = payload.playedSongs
          .map((song: any) => normalizeSyncedSongForHost(song))
          .filter((song: Song | null): song is Song => song != null);
        if (detailedPlayedSongs.length > 0) {
          const deduped = detailedPlayedSongs.filter(
            (song: Song, index: number, arr: Song[]) =>
              arr.findIndex((candidate: Song) => candidate.id === song.id) === index,
          );
          setPlayedInOrder(
            deduped.map(({ id, name, artist }: Song) => ({ id, name, artist })),
          );
        } else if (
          gameStateRef.current !== 'playing' &&
          ((typeof payload?.totalPlayedCount === 'number' && payload.totalPlayedCount === 0) ||
            (Array.isArray(payload?.playedSongIds) && payload.playedSongIds.length === 0))
        ) {
          setPlayedInOrder([]);
        }
      }
      if (typeof payload?.currentSongIndex === 'number' && Number.isFinite(payload.currentSongIndex)) {
        setPlaybackTrackNumber(payload.currentSongIndex + 1);
      } else if (payload?.currentSong == null) {
        setPlaybackTrackNumber(null);
      }
      if (typeof payload?.totalSongs === 'number' && Number.isFinite(payload.totalSongs) && payload.totalSongs > 0) {
        setPlaybackTrackTotal(payload.totalSongs);
      } else if (payload?.totalSongs === 0 || payload?.currentSong == null) {
        setPlaybackTrackTotal(null);
      }
      if (typeof payload?.selectedDeviceId === 'string' && payload.selectedDeviceId.trim() !== '') {
        pendingRoomDeviceIdRef.current = payload.selectedDeviceId.trim();
      }
      if (
        payload?.publicDisplayCallListMode === 'grouped' ||
        payload?.publicDisplayCallListMode === '5x15' ||
        payload?.publicDisplayCallListMode === 'auto'
      ) {
        setPublicDisplayCallListMode(payload.publicDisplayCallListMode);
      }
      if (typeof payload?.publicDisplayFontSize === 'number') {
        setPublicDisplayFontSize(payload.publicDisplayFontSize);
      }
      if (
        typeof payload?.letterRevealIntervalSec === 'number' &&
        Number.isFinite(payload.letterRevealIntervalSec)
      ) {
        const sec = Math.round(payload.letterRevealIntervalSec);
        setLetterRevealIntervalSec(Math.min(120, Math.max(5, sec)));
      }
      if (payload?.publicDisplayTitleRevealMode !== undefined) {
        setPublicDisplayTitleRevealMode(normalizePublicDisplayTitleRevealMode(payload.publicDisplayTitleRevealMode));
      }
      if (payload?.publicDisplayLetterRevealToast !== undefined) {
        setPublicDisplayLetterRevealToast(payload.publicDisplayLetterRevealToast !== false);
      }
      const roomLetters = normalizeBingoColumnLetters(payload?.bingoColumnLetters);
      if (roomLetters) {
        // Don't clobber a partial value the host is mid-typing in Settings.
        setBingoColumnLetters((prev) => (normalizeBingoColumnLetters(prev) ? roomLetters : prev));
      }
      if (payload?.maxPlayerBingoCards != null) {
        setMaxPlayerBingoCards(normalizeMaxPlayerBingoCards(payload.maxPlayerBingoCards, 1));
      }
      if (typeof payload?.manualPlayerExtras === 'boolean') {
        setManualPlayerExtras(payload.manualPlayerExtras);
      }
      if (payload?.maxSongRequestsPerPlayer != null) {
        const n = Math.round(Number(payload.maxSongRequestsPerPlayer));
        if (Number.isFinite(n) && n >= 1 && n <= 20) setMaxSongRequestsPerPlayer(n);
      }
      if (payload?.bingoWinPolicy != null) {
        setBingoWinPolicy(normalizeBingoWinPolicy(payload.bingoWinPolicy, 'any_round'));
      }
      if (typeof payload?.oneWinPerRound === 'boolean') {
        setOneWinPerRound(payload.oneWinPerRound);
      }
    });

    newSocket.on('max-player-bingo-cards-updated', (data: any) => {
      if (data?.maxCards != null) {
        setMaxPlayerBingoCards(normalizeMaxPlayerBingoCards(data.maxCards, 1));
      }
    });

    newSocket.on('manual-player-extras-updated', (data: any) => {
      if (typeof data?.enabled === 'boolean') setManualPlayerExtras(data.enabled);
    });

    newSocket.on('bingo-win-policy-updated', (data: any) => {
      if (data?.bingoWinPolicy != null) {
        setBingoWinPolicy(normalizeBingoWinPolicy(data.bingoWinPolicy, 'any_round'));
      }
      if (typeof data?.oneWinPerRound === 'boolean') {
        setOneWinPerRound(data.oneWinPerRound);
      }
    });

    newSocket.on('fiveby15-pool', (data: any) => {
      if (Array.isArray(data?.names) && data.names.length === 5) {
        setBingoColumnPlaylistNames(data.names);
      }
    });

    // Listen for player card updates
    newSocket.on('player-cards-update', (data: any) => {
      try {
        console.log('?? Received player-cards-update:', data);
        if (data && typeof data === 'object') {
          const newPlayerCards = new Map();
          Object.entries(data).forEach(([playerId, cardData]: [string, any]) => {
            const cardsList: any[] =
              Array.isArray(cardData?.cards) && cardData.cards.length > 0
                ? cardData.cards
                : cardData?.card
                  ? [cardData.card]
                  : [];
            if (cardData && (cardsList.length > 0 || cardData.manualPlayerExtras === true)) {
              console.log(`?? Host received player card for ${cardData.playerName}:`, {
                playedSongs: cardData.playedSongs,
                playedSongsLength: cardData.playedSongs?.length || 0,
                cardCount: cardsList.length,
                cardSquares: cardsList[0]?.squares?.length || 0,
              });
              newPlayerCards.set(playerId, {
                playerName: cardData.playerName || 'Unknown',
                clientId: typeof cardData.clientId === 'string' ? cardData.clientId : '',
                card: cardsList[0],
                cards: cardsList,
                playedSongs: cardData.playedSongs || [],
                inPerson: cardData.inPerson !== false,
                manualPlayerExtras: cardData.manualPlayerExtras === true,
                cardsHeld: Number(cardData.cardsHeld) || cardsList.length,
                cardAllowance: Number(cardData.cardAllowance) || cardsList.length || 1,
                cardCeiling: Number(cardData.cardCeiling) || 1,
                requestsUsed: Number(cardData.requestsUsed) || 0,
                requestAllowance: Number(cardData.requestAllowance) || 1,
                requestCeiling: Number(cardData.requestCeiling) || 1,
                nightPass: cardData.nightPass === true,
              });
            }
          });
          setPlayerCards((prev) => {
            let hasChanged =
              prev.size !== newPlayerCards.size ||
              Array.from(newPlayerCards.keys()).some((id) => {
                const old = prev.get(id);
                const updated = newPlayerCards.get(id);
                if (!old || !updated) return true;
                return hostPlayerCardSnapshot(old) !== hostPlayerCardSnapshot(updated);
              });
            if (!hasChanged) {
              const removed = Array.from(prev.keys()).some((id) => !newPlayerCards.has(id));
              if (removed) hasChanged = true;
            }
            if (!hasChanged) return prev;
            console.log('?? Updating playerCards map:', newPlayerCards.size, 'cards (was', prev.size, ')');
            if (prev.size === 0 && newPlayerCards.size > 0) {
              showToast(`Player cards loaded: ${newPlayerCards.size} players`, 'success');
            }
            setPlayerCardsVersion((v) => v + 1);
            return newPlayerCards;
          });

          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const element = document.querySelector('.player-cards-section');
              console.log('?? Post-update DOM check (.player-cards-section):', element ? 'FOUND' : 'NOT FOUND');
            });
          });
        } else {
          console.log('?? No valid player cards data received');
        }
      } catch (e) {
        console.warn('Failed to parse player cards:', e);
      }
    });

    newSocket.on('playback-update', (data: any) => {
      setPlaybackState(prev => ({
        ...prev,
        currentTime: data.currentTime,
        isPlaying: data.isPlaying,
        volume: data.volume
      }));
    });

    newSocket.on('queue-update', (data: any) => {
      setPlaybackState(prev => ({
        ...prev,
        queue: data.queue,
        currentQueueIndex: data.currentIndex
      }));
    });

    newSocket.on('error', (data: any) => {
      const msg = data?.message || 'Unknown server error';
      console.error('Socket error:', msg);
      setIsStartingGame(false);
      const lostHost =
        typeof msg === 'string' && msg.toLowerCase().includes('only the host can finalize');
      if (lostHost) {
        addLog(`Server error: ${msg}`, 'error');
        showToast(
          'Host session out of sync — re-joining the room. Try finalize again in a moment.',
          'warn',
        );
        hostJoinEmitted = false;
        emitHostJoinImpl();
        return;
      }
      hostNotice(`Server error: ${msg}`);
      addLog(`Server error: ${msg}`, 'error');
    });

    newSocket.on('connect_error', (err: any) => {
      console.error('Socket connect_error:', err?.message || err);
    });

    newSocket.on('disconnect', (reason: string) => {
      hostJoinEmitted = false;
      console.warn('Socket disconnected:', reason);
      if (reason !== 'io client disconnect') {
        showToast('Connection lost - reconnecting...', 'warn');
      }
    });
    newSocket.io.on('reconnect_attempt', (attempt) => {
      console.log(`Reconnecting socket (attempt ${attempt})...`);
    });
    newSocket.io.on('reconnect', () => {
      console.log('Socket reconnected. Refreshing Spotify status and devices.');
      hostJoinEmitted = false;
      emitHostJoinImpl();
      showToast('Connection restored', 'success');
      lastReconnectAtRef.current = Date.now();
      ignorePollingUntilRef.current = Date.now() + 15000; // ignore polling flips for 15s
      if (roomId && gameStateRef.current === 'playing') {
        const now = Date.now();
        if (now - lastResumePingAtRef.current > 10000) {
          lastResumePingAtRef.current = now;
          setTimeout(() => {
            // auto: true — the server ignores this nudge while the host has playback
            // deliberately paused, so a socket reconnect never un-pauses the room.
            try { newSocket.emit('resume-song', { roomId, auto: true }); } catch {}
          }, 500);
        }
      }
      void (async () => {
        try {
          const response = await hostFetch(`${API_BASE || ''}/api/spotify/status?_=${Date.now()}`);
          const data = (await response.json()) as { connected?: boolean; webApiQuarantine?: unknown };
          writeHostSpotifyWebEnabled(data.connected === true);
          if (data.webApiQuarantine != null) {
            setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
          }
          if (data.connected === true) {
            setIsSpotifyConnected(true);
            setIsSpotifyConnecting(false);
            const now = Date.now();
            if (now - lastLoadPlaylistsOnSocketReconnectAtRef.current > 90_000) {
              lastLoadPlaylistsOnSocketReconnectAtRef.current = now;
              await loadPlaylistsSocketRef.current();
            }
            if (now - lastLoadDevicesOnSocketReconnectAtRef.current > 60_000) {
              lastLoadDevicesOnSocketReconnectAtRef.current = now;
              await new Promise((r) => setTimeout(r, 1200));
              await loadDevicesSocketRef.current();
            }
            // No fetchPlaybackState here — lobby poll / live monitors already cover /me/player;
            // reconnect used to always hit it even though shuffle/repeat sync was removed.
          } else {
            setIsSpotifyConnected(false);
          }
        } catch (e) {
          console.warn('Reconnect Spotify status refresh failed:', e);
        }
        setTimeout(() => {
          schedulePlayerCardsRefresh(300);
        }, 1000);
      })();
    });
    newSocket.io.on('reconnect_error', (err: any) => {
      console.warn('Reconnection error:', err?.message || err);
    });

    newSocket.on('game-reset', () => {
      setIsPlaying(false);
      gameStateRef.current = 'waiting';
      setGameState('waiting');
      clearActiveHostRoom();
      setCurrentSong(null);
      setWinners([]);
      setMixFinalized(false);
      lastFinalizePlaylistKeyRef.current = null;
      finalizedOrderRef.current = [];
      setFinalizedOrder([]);
      setSongList([]);
      invalidateSetlistBuildCacheSocketRef.current();
      console.log('?? Game reset');
    });

    newSocket.on('playback-error', (data: any) => {
      const msg = data?.message || 'Playback error: Could not start on locked device.';
      const type = data?.type || 'general';
      const suggestions = data?.suggestions || [];
      
      console.error('Playback error:', msg);
      setSpotifyError(msg);
      addLog(`Playback error: ${msg}`, 'error');

      // Confirm flakiness / fail-open — non-blocking toast (not HostAck modal / alert).
      const softToastTypes = new Set([
        'spotify_not_playing',
        'spotify_not_playing_autoskip',
        'advance_exhausted',
        'advance_exhausted_autoskip',
        'audio_unconfirmed',
      ]);
      if (softToastTypes.has(type)) {
        pushHostDomToast(msg, 'warn', 5500);
        return;
      }
      
      if (type === 'restriction' && suggestions.length > 0) {
        const suggestionText = suggestions.map((s: string, i: number) => `${i + 1}. ${s}`).join('\n');
        hostNotice(`${msg}\n\nPossible solutions:\n${suggestionText}\n\nTip: Ensure Spotify is open and active on your chosen device, then use Transfer Playback in the Spotify app.`);
      } else {
        hostNotice(msg + '\n\nTip: Ensure Spotify is open and active on your chosen device, then use Transfer Playback in the Spotify app.');
      }
    });

    newSocket.on('spotify-failsafe', (data: any) => {
      const disconnected = data?.disconnected === true || data?.tokensCleared === true;
      const msg =
        data?.message ||
        (disconnected
          ? 'Spotify was disconnected due to very high API traffic. Reconnect from the host when you are ready.'
          : 'Tempo paused extra Spotify API traffic after a high-volume burst. Your connection is still intact.');
      console.warn('Spotify failsafe (server):', data);
      if (disconnected) {
        setIsSpotifyConnected(false);
        setSpotifyError(msg);
      }
      addLog(`Spotify failsafe: ${msg}`, disconnected ? 'error' : 'info');
      const detail =
        typeof data?.count30s === 'number' && data?.max != null
          ? `\n\n(Approx. ${data.count30s} Spotify API calls in 30s; protection threshold is ${data.max}.)`
          : '';
      showHostAckNotificationSocketRef.current({
        id: 'server-spotify-failsafe',
        title: disconnected ? 'Spotify disconnected (API protection)' : 'Spotify API cooling down',
        variant: disconnected ? 'error' : 'warning',
        message: `${msg}${detail}`,
      });
    });

    newSocket.on('spotify-api-quarantined', (data: any) => {
      const retrySec = Number(data?.retryAfterSec);
      const waitHint =
        Number.isFinite(retrySec) && retrySec > 0
          ? retrySec >= 3600
            ? ` (~${Math.round(retrySec / 3600)}h cooldown)`
            : ` (~${Math.round(retrySec / 60)} min cooldown)`
          : '';
      const msg =
        (typeof data?.message === 'string' && data.message) ||
        'Spotify rate-limited this host. Auto-advance paused — DJ from the Spotify app until the cooldown ends.';
      console.warn('Spotify API quarantined (server):', data);
      setSpotifyError(msg);
      addLog(`Spotify host quarantine${waitHint}: ${msg}`, 'error');
      showHostAckNotificationSocketRef.current({
        id: 'server-spotify-api-quarantined',
        title: `Spotify rate limit — auto-advance paused${waitHint}`,
        variant: 'error',
        message: `${msg}\n\nDo not spam Skip/Resume. Play from Spotify on the locked speaker. Bingo/cards still work.`,
      });
    });

    newSocket.on('playback-warning', (data: any) => {
      const msg = data?.message || 'Playback warning occurred';
      const type = data?.type || 'general';
      const suggestions = data?.suggestions || [];
      
      console.warn('Playback warning:', msg);
      addLog(`Playback warning: ${msg}`, 'warn');

      // Mid-show confirm flakiness — toast only (do not block host with HostAck modal).
      const softToastTypes = new Set([
        'spotify_not_playing',
        'spotify_not_playing_autoskip',
        'advance_exhausted',
        'advance_exhausted_autoskip',
        'audio_unconfirmed',
        'recording_swap',
      ]);
      if (softToastTypes.has(type)) {
        pushHostDomToast(msg, 'warn', 5500);
      } else {
        showHostAckNotificationSocketRef.current({
          id: `playback-warning-${type}`,
          title: 'Playback notice',
          variant: 'warning',
          message: msg,
        });
      }
      
      // Show helpful suggestions for restriction warnings
      if (type === 'restriction' && suggestions.length > 0) {
        const suggestionText = suggestions.map((s: string, i: number) => `${i + 1}. ${s}`).join('\n');
        console.log(`Restriction suggestions:\n${suggestionText}`);
      }
    });

    newSocket.on('playback-diagnostic', (diag: any) => {
      try {
        const payload = JSON.stringify(diag, null, 2);
        addLog(`Playback diagnostic: ${payload}`, 'warn');
        // Also print to console for devs
        console.log('?? Playback diagnostic', diag);
      } catch {}
    });

    // 5×15 insufficient columns after cross-playlist dedup — must not be silent (server falls back to non-column pool).
    newSocket.on('mode-warning', (data: any) => {
      const type = data?.type;
      const msg = data?.message || 'Mode warning occurred';
      const details = Array.isArray(data?.details) ? (data.details as string[]) : [];

      if (type === 'insufficient-unique-songs-5x15') {
        console.warn('5×15 mode-warning:', msg, details);
        addLog(`5×15 unavailable (fallback pool): ${msg}`, 'warn');
        details.forEach((detail: string) => addLog(`  ${detail}`, 'warn'));
        setFiveByFifteenInsufficientModal({
          variant: 'fallback',
          warnings: details.length > 0 ? details : [msg],
        });
        return;
      }

      console.warn('Mode warning:', msg);
      addLog(`Mode warning: ${msg}`, 'warn');
      details.forEach((detail: string) => addLog(`  ${detail}`, 'warn'));
      try {
        const toast = document.createElement('div');
        toast.textContent = msg;
        Object.assign(toast.style, {
          position: 'fixed', bottom: '14px', left: '14px', maxWidth: '70vw',
          background: 'rgba(255,193,7,0.1)', color: '#fff', border: '1px solid rgba(255,193,7,0.5)',
          padding: '10px 12px', borderRadius: '10px', zIndex: 9999, fontWeight: 700
        } as unknown as CSSStyleDeclaration);
        document.body.appendChild(toast);
        setTimeout(() => { try { document.body.removeChild(toast); } catch {} }, 5000);
      } catch {}
    });

    // Handle successful deduplication notifications
    newSocket.on('deduplication-success', (data: any) => {
      if (data?.totalDuplicatesRemoved > 0) {
        const msg = `Removed ${data.totalDuplicatesRemoved} duplicate songs across playlists for 5x15 mode`;
        console.log('Deduplication success:', msg);
        addLog(`? ${msg}`, 'info');
        if (data?.playlistDetails && Array.isArray(data.playlistDetails)) {
          data.playlistDetails.forEach((detail: any) => {
            if (detail.duplicatesRemoved > 0) {
              addLog(`  ${detail.name}: ${detail.originalCount} ? ${detail.finalCount} songs (${detail.duplicatesRemoved} duplicates removed)`, 'info');
            }
          });
        }
      }
    });

    // Acknowledge reveal events
    newSocket.on('call-revealed', (data: any) => {
      addLog(`Call revealed: ${data.hint || 'full'} ${data.songName ? '— ' + data.songName : ''} ${data.artistName ? '— ' + data.artistName : ''}`, 'info');
    });

    newSocket.on('host-join-denied', (data: any) => {
      console.warn('host-join-denied:', data);
      addLog(data.message || 'This room already has a host.', 'error');
      if (data.reason === 'host_not_approved') {
        try {
          sessionStorage.setItem('skip_prefill_host_nav', '1');
        } catch {
          /* ignore */
        }
        navigateSocketRef.current(`/?mode=host&auth_error=host_not_approved`);
        return;
      }
      if (data.reason === 'invalid_host_secret') {
        const jwt = getHostJwt();
        if (jwt && !hostSecretRetryOnce) {
          hostSecretRetryOnce = true;
          newSocket.emit('join-room', {
            roomId,
            playerName: hostPlayerName,
            isHost: true,
            clientId,
            hostSecret: '',
            hostToken: jwt,
            inPerson: true,
          });
          return;
        }
        try {
          sessionStorage.setItem('skip_prefill_host_nav', '1');
        } catch {
          /* ignore */
        }
        navigateSocketRef.current(`/?mode=host&prefillRoom=${encodeURIComponent(roomId || '')}`);
        return;
      }
      if (data.reason === 'not_room_owner') {
        try {
          sessionStorage.setItem('skip_prefill_host_nav', '1');
        } catch {
          /* ignore */
        }
        navigateSocketRef.current(`/?mode=host&prefillRoom=${encodeURIComponent(roomId || '')}`);
        return;
      }
      /** Room already has an active host socket (other tab, other device, or race). Never send the host UI to /player — that was confusing and looked like a random redirect. */
      if (data.reason === 'room_has_host') {
        try {
          sessionStorage.setItem('skip_prefill_host_nav', '1');
        } catch {
          /* ignore */
        }
        navigateSocketRef.current(`/?mode=host&prefillRoom=${encodeURIComponent(roomId || '')}`);
        return;
      }
      try {
        sessionStorage.setItem('skip_prefill_host_nav', '1');
      } catch {
        /* ignore */
      }
      if (roomId) {
        navigateSocketRef.current(`/?mode=host&prefillRoom=${encodeURIComponent(roomId || '')}`);
      } else {
        navigateSocketRef.current('/?mode=host');
      }
    });

    // Handle successful room join
    newSocket.on('room-joined', (data: any) => {
      console.log('Successfully joined room:', data);
      if (typeof data?.hybridInPersonPlusOnline === 'boolean') {
        setHybridInPersonPlusOnline(data.hybridInPersonPlusOnline);
      }
      const joinedFlags = readFeatureFlagView(data?.featureFlags);
      if (joinedFlags) setFeatureFlags(joinedFlags);
      addLog(`Joined room ${roomId} successfully`, 'info');
      if (roomId) {
        newSocket.emit('sync-state', { roomId });
        newSocket.emit('request-finalized-order', { roomId });
      }
    });

    // Join as host after the socket is connected so the handshake runs first; re-read JWT at emit time.
    const onConnectJoin = () => emitHostJoinImpl();
    emitHostJoinImpl = () => {
      if (!roomId || hostJoinEmitted) return;
      hostJoinEmitted = true;
      console.log('Joining room as host');
      newSocket.emit('join-room', {
        roomId,
        playerName: hostPlayerName,
        isHost: true,
        clientId,
        hostSecret: '',
        hostToken: getHostJwt() || '',
        inPerson: true,
      });
    };
    newSocket.on('connect', onConnectJoin);
    if (newSocket.connected) emitHostJoinImpl();

    // Check Spotify status and load playlists if connected
    const checkSpotifyStatus = async () => {
      if (spotifyStatusCheckInFlightRef.current) return;
      spotifyStatusCheckInFlightRef.current = true;
      try {
        // Returning from Spotify OAuth: dedicated effect handles status + loads (with delay/retry). Avoid duplicate API calls and false "not connected".
        try {
          if (new URLSearchParams(window.location.search).get('spotify') === 'connected') {
            return;
          }
        } catch {
          /* ignore */
        }
        console.log('Host view loaded, checking Spotify status...');
        // Add cache-busting parameter to force fresh request
        const cacheBuster = Date.now();
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/status?_=${cacheBuster}`);
        if (!response.ok) {
          console.warn('Spotify status HTTP', response.status);
          setIsSpotifyConnected(false);
          setIsSpotifyConnecting(false);
          return;
        }
        const data = (await response.json()) as { connected?: boolean; webApiQuarantine?: unknown };
        writeHostSpotifyWebEnabled(data.connected === true);
        if (data.webApiQuarantine != null) {
          setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
        }

        if (data.connected) {
          try {
            sessionStorage.removeItem(SPOTIFY_SKIP_AUTO_CONNECT_KEY);
          } catch {
            /* ignore */
          }
          console.log('Spotify already connected, loading playlists...');
          console.log('?? Status API returned connected=true, setting state to true');
          setIsSpotifyConnected(true);
          setIsSpotifyConnecting(false);
          await loadPlaylistsSocketRef.current();
          await new Promise((r) => setTimeout(r, 1500));
          await loadDevicesSocketRef.current();
          
          // Sync volume when Spotify connects to ensure it matches interface
          setTimeout(() => {
            syncVolumeToSpotify();
          }, 1000);
        } else {
          console.log('Spotify not connected');
          console.log('?? Status API returned connected=false, setting state to false');
          setIsSpotifyConnected(false);
          setIsSpotifyConnecting(false);
        }
      } catch (error) {
        console.error('Error checking Spotify status:', error);
        setIsSpotifyConnected(false);
        setIsSpotifyConnecting(false);
      } finally {
        spotifyStatusCheckInFlightRef.current = false;
        setSpotifyInitialCheckDone(true);
      }
    };

    checkSpotifyStatus();

    // Cleanup socket listeners; defer close so refresh/remount does not instantly drop a live server room
    return () => {
      newSocket.off('connect', onConnectJoin);
      if (playerCardsRefreshTimer) clearTimeout(playerCardsRefreshTimer);
      scheduleReleaseHostRoomSocket(hostSocketGeneration);
      spotifyStatusCheckInFlightRef.current = false;
      // Clear any pending volume timeout
      if (volumeTimeout) {
        clearTimeout(volumeTimeout);
      }
    };
  }, [hostAuthBootstrapDone, roomId, hostPlayerName, clientId]);

  useEffect(() => {
    spotifyAutoConnectAttemptedRef.current = false;
  }, [roomId]);

  const connectSpotify = useCallback(async () => {
    try {
      console.log('Initiating Spotify connection...');
      setIsSpotifyConnecting(true);
      setSpotifyError(null);
      const sessionOk = await postSpotifyWebSessionStart();
      if (!sessionOk) {
        writeHostSpotifyWebEnabled(false);
        setSpotifyError(
          'Could not start Spotify session on the server. Sign out and sign back in, then try Connect Spotify again.'
        );
        setIsSpotifyConnecting(false);
        return;
      }
      writeHostSpotifyWebEnabled(true);

      // Check if Spotify is already connected (with cache-busting)
      const cacheBuster = Date.now();
      const statusResponse = await hostFetch(`${API_BASE || ''}/api/spotify/status?_=${cacheBuster}`);
      const statusData = (await statusResponse.json()) as { connected?: boolean; webApiQuarantine?: unknown };
      if (statusData.webApiQuarantine != null) {
        setWebApiQuarantine(normalizeWebApiQuarantine(statusData.webApiQuarantine));
      }
      if (statusData.connected) {
        try {
          sessionStorage.removeItem(SPOTIFY_SKIP_AUTO_CONNECT_KEY);
        } catch {
          /* ignore */
        }
        console.log('Spotify already connected, loading playlists...');
        setIsSpotifyConnected(true);
        setIsSpotifyConnecting(false);
        await loadPlaylists();
        return;
      }
      
      // If not connected, initiate OAuth flow (server puts signed JWT in ?state= including roomId)
        const appOrigin =
          typeof window !== 'undefined' ? `&appOrigin=${encodeURIComponent(window.location.origin)}` : '';
        const response = await hostFetch(
        `${API_BASE || ''}/api/spotify/auth?roomId=${encodeURIComponent(roomId || '')}${appOrigin}`
      );
      const data = (await response.json().catch(() => ({}))) as {
        authUrl?: string;
        error?: string;
        message?: string;
        loginUrl?: string;
      };

      if (response.status === 401 || data.error === 'login_required') {
        try {
          const qs = new URLSearchParams();
          const n = searchParams.get('name');
          if (n) qs.set('name', n);
          const q = qs.toString();
          sessionStorage.setItem(
            'tempo_post_auth_return',
            `/host/${encodeURIComponent(roomId || '')}${q ? `?${q}` : ''}`
          );
          sessionStorage.setItem(HOST_DISPLAY_NAME_KEY, hostPlayerName);
        } catch {
          /* ignore */
        }
        window.location.href = browserGoogleLoginUrl();
        setIsSpotifyConnecting(false);
        return;
      }

      if (!response.ok) {
        setSpotifyError(
          data.message ||
            data.error ||
            `Could not start Spotify login (HTTP ${response.status}). Check server logs.`
        );
        setIsSpotifyConnecting(false);
        return;
      }

      if (data.authUrl) {
        if (!roomId) {
          setSpotifyError('Missing room code. Go back to home and start hosting again.');
          setIsSpotifyConnecting(false);
          return;
        }

        const returnUrl = `/host/${roomId}`;
        localStorage.setItem('spotify_return_url', returnUrl);
        try {
          sessionStorage.setItem('spotify_return_url', returnUrl);
        } catch {
          /* ignore */
        }
        localStorage.setItem('spotify_room_id', roomId);
        try {
          sessionStorage.setItem('spotify_room_id', roomId);
        } catch {
          /* ignore */
        }
        try {
          localStorage.setItem('spotify_oauth_pending_room', roomId);
          sessionStorage.setItem('spotify_oauth_pending_room', roomId);
        } catch {
          /* ignore */
        }
        try {
          sessionStorage.setItem(HOST_DISPLAY_NAME_KEY, hostPlayerName);
        } catch {
          /* ignore */
        }

        // Do not append &state= here — the server already set state to a signed JWT (room is inside it).
        window.location.href = data.authUrl;
      } else {
        console.error('Failed to get Spotify authorization URL', response.status, data);
        setSpotifyError(
          data.message ||
            data.error ||
            'Failed to get Spotify authorization URL. Please try again.'
        );
        setIsSpotifyConnecting(false);
      }
    } catch (error) {
      console.error('Error connecting to Spotify:', error);
      setSpotifyError('Failed to connect to Spotify. Please check your internet connection and try again.');
      setIsSpotifyConnecting(false);
    }
  }, [roomId, searchParams, hostPlayerName]);

  const connectSpotifyRef = useRef(connectSpotify);
  useEffect(() => {
    connectSpotifyRef.current = connectSpotify;
  }, [connectSpotify]);

  /** On host room load: start Spotify OAuth when tokens are missing (once per visit unless host disconnected). */
  useEffect(() => {
    if (!hostAuthBootstrapDone || !spotifyInitialCheckDone || !roomId) return;
    if (isSpotifyConnected || isSpotifyConnecting) return;
    if (showYoutubeMusicInConnectionModal && !mixNeedsHostSpotify) return;
    try {
      if (new URLSearchParams(window.location.search).get('spotify') === 'connected') return;
      if (sessionStorage.getItem(SPOTIFY_SKIP_AUTO_CONNECT_KEY) === '1') return;
    } catch {
      /* ignore */
    }
    if (spotifyAutoConnectAttemptedRef.current) return;
    spotifyAutoConnectAttemptedRef.current = true;
    initialConnectionPromptRef.current = true;
    void connectSpotifyRef.current();
  }, [
    hostAuthBootstrapDone,
    spotifyInitialCheckDone,
    roomId,
    isSpotifyConnected,
    isSpotifyConnecting,
    showYoutubeMusicInConnectionModal,
    mixNeedsHostSpotify,
  ]);

  /** True while finalizeMix is loading tracks or waiting on socket — blocks overlapping finalize (shared finalize generation ref) and debounced setlist rebuilds. */
  const finalizeMixInFlightRef = useRef(false);
  /** Shared promise so Save round + printable PDF await the same finalize instead of failing the second caller. */
  const finalizeMixPromiseRef = useRef<Promise<boolean> | null>(null);
  /** Playlist-id key last confirmed by server `mix-finalized` for this tab — avoids skipping refinalize after prep changes selection while `mixFinalized` stayed true. */
  const lastFinalizePlaylistKeyRef = useRef<string | null>(null);

  /**
   * Ensures `finalizedOrderRef` is populated from `finalized-order` (grace window for race after finalize,
   * then host-only replay via `request-finalized-order`).
   */
  const ensureFinalizedOrderFromServer = useCallback(
    async (expectedPlaylistKey: string | null): Promise<boolean> => {
      if (!socket || !roomId) return false;

      if (
        expectedPlaylistKey != null &&
        (finalizedOrderRef.current?.length ?? 0) > 0 &&
        finalizedOrderPlaylistKeyRef.current !== expectedPlaylistKey
      ) {
        finalizedOrderRef.current = null;
        finalizedOrderPlaylistKeyRef.current = null;
        setFinalizedOrder(null);
      }

      if (
        (finalizedOrderRef.current?.length ?? 0) > 0 &&
        (expectedPlaylistKey == null || finalizedOrderPlaylistKeyRef.current === expectedPlaylistKey)
      ) {
        return true;
      }

      const graceUntil = Date.now() + 500;
      while (Date.now() < graceUntil) {
        if (
          (finalizedOrderRef.current?.length ?? 0) > 0 &&
          (expectedPlaylistKey == null || finalizedOrderPlaylistKeyRef.current === expectedPlaylistKey)
        ) {
          return true;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      if (
        (finalizedOrderRef.current?.length ?? 0) > 0 &&
        (expectedPlaylistKey == null || finalizedOrderPlaylistKeyRef.current === expectedPlaylistKey)
      ) {
        return true;
      }

      pendingFinalizePlaylistKeyRef.current =
        expectedPlaylistKey ?? mixPlaylistSelectionKeyRef.current ?? null;
      socket.emit('request-finalized-order', { roomId });
      addLog('Requested finalized playback order from server…', 'info');
      const deadline = Date.now() + 16000;
      while (Date.now() < deadline) {
        if (
          (finalizedOrderRef.current?.length ?? 0) > 0 &&
          (expectedPlaylistKey == null || finalizedOrderPlaylistKeyRef.current === expectedPlaylistKey)
        ) {
          return true;
        }
        await new Promise((r) => setTimeout(r, 75));
      }
      return !!(
        (finalizedOrderRef.current?.length ?? 0) > 0 &&
        (expectedPlaylistKey == null || finalizedOrderPlaylistKeyRef.current === expectedPlaylistKey)
      );
    },
    [socket, roomId, addLog],
  );

  /** Returns true when server confirms mix-finalized (or already finalized on client). */
  const finalizeMix = async (opts?: {
    playlists?: Playlist[];
    /** Skip playlist fetch — use frozen Save-round order (must match `playlists` column assignment). */
    songListOverride?: Song[];
    /** Server free-center flag for this finalize (defaults to host free-center toggle). */
    freeSpace?: boolean;
    /** When loading a saved round — commit card identity so Start Game keeps dealt cards. */
    savedRoundId?: string;
    lockedPlayOrder?: Song[];
  }): Promise<boolean> => {
    let playlists = opts?.playlists ?? mixPlaylistSelection;
    /** Column alignment: when finalizing the prep round's selection, send playlists in the
     *  round's stored order (host-set / B–O order). Selection state keeps personal and catalog
     *  rows in separate arrays, which can scramble interleaved orders — and in 5-playlist
     *  column mode the order sent here maps to card columns. */
    if (!opts?.playlists) {
      const ridx = currentRoundIndexRef.current;
      const round = ridx >= 0 ? eventRoundsRef.current[ridx] : null;
      playlists = orderPlaylistsByRoundIds(playlists, round?.playlistIds);
    }
    if (!socket || playlists.length === 0) return false;
    const layoutRound =
      currentRoundIndexRef.current >= 0 ? eventRoundsRef.current[currentRoundIndexRef.current] : null;
    if (!isValidRoundPlaylistCount(playlists.length, layoutRound?.poolLayout)) {
      hostNotice(roundPlaylistCountError(playlists.length, layoutRound?.poolLayout));
      addLog(`Finalize blocked: ${playlists.length} playlists for this round's layout.`, 'warn');
      return false;
    }
    const activeRoundForFs =
      currentRoundIndexRef.current >= 0
        ? eventRoundsRef.current[currentRoundIndexRef.current]
        : null;
    const freeSpaceForPayload =
      opts?.freeSpace ??
      (activeRoundForFs?.freeSpaceEnabled !== undefined
        ? activeRoundForFs.freeSpaceEnabled
        : freeSpaceEnabled);

    const targetKey = selectionPlaylistKey(playlists);
    const uiKey = selectionPlaylistKey(mixPlaylistSelection);

    /**
     * Serialize finalize requests — never return another round's in-flight promise as "our"
     * result. (That caused Round 4 UI + Round 1 Extra Life cards: select R4 saw R1 in flight
     * and treated R1's success as R4 being ready.)
     */
    setFinalizeMixBusy(true);
    finalizeMixInFlightRef.current = true;
    if (finalizeMixPromiseRef.current) {
      addLog('Waiting for finalize already in progress…', 'info');
    }

    const run = async (): Promise<boolean> => {
      try {
        let listToSend: Song[];

        if (opts?.songListOverride && opts.songListOverride.length > 0) {
          addLog(
            opts.savedRoundId
              ? `Applying saved round (${opts.savedRoundId}) to the room (display + cards; reuse dealt grids when possible)…`
              : 'Applying saved round snapshot to the room (display + cards; reuse dealt grids when possible)…',
            'info',
          );
          listToSend = opts.songListOverride.map(cloneSongForSnapshot);
        } else if (
          mixFinalized &&
          targetKey === uiKey &&
          finalizedOrderRef.current &&
          finalizedOrderRef.current.length > 0 &&
          finalizedOrderPlaylistKeyRef.current === targetKey &&
          // Per-playlist refresh marks ids here — do not reuse a stale finalized pool.
          !playlists.some((p) => {
            const canon = canonicalPlaylistIdForMatch(String(p.id));
            return (
              playlistIdsNeedingTrackRefreshRef.current.has(p.id) ||
              playlistIdsNeedingTrackRefreshRef.current.has(canon)
            );
          })
        ) {
          addLog('Reshuffling finalized mix for a new pool order…', 'info');
          listToSend = finalizedOrderRef.current.map((s) => ({ ...s }));
        } else {
          addLog('Loading tracks from playlists before finalizing…', 'info');
          listToSend = await generateSongList({
            force: true,
            reason: 'finalize',
            playlists,
          });

          if (listToSend.length === 0) {
            hostNotice(
              'No songs could be loaded from your playlists. Check Spotify and/or YouTube Music under Connection, refresh your library, fix any disconnects, and wait out API rate limits before retrying.'
            );
            return false;
          }
        }

        if (listToSend.length === 0) {
          hostNotice('No tracks to finalize. Try Save round again or pick playlists.');
          return false;
        }

        const sizePrefs = { columnSongs, columnSongsOff, listSongs, listSongsOff };
        const finalizeSize = opts?.savedRoundId
          ? poolSizePayloadForRound(activeRoundForFs, sizePrefs, freeSpaceForPayload)
          : livePoolSizeForRound(activeRoundForFs, sizePrefs, freeSpaceForPayload);
        if (finalizeSize.poolLayout === 'columns') {
          const perListCounts = playlists.map((pl) => {
            const canon = canonicalPlaylistIdForMatch(String(pl.id));
            const n = listToSend.filter(
              (s) => canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')) === canon,
            ).length;
            return { name: pl.name, count: n };
          });
          const needSlots = finalizeSize.columnSongSlots;
          const trueShort = perListCounts.filter((p) => p.count < needSlots);
          if (trueShort.length > 0) {
            const warnings = trueShort.map(
              (p) =>
                `Playlist "${p.name}" has only ${p.count} track(s) in the mix (needs ${needSlots}). Reload playlists or check tags.`,
            );
            addLog(`Finalize blocked: each column playlist needs at least ${needSlots} tracks in the mix.`, 'error');
            warnings.forEach((line) => addLog(`  ${line}`, 'warn'));
            setFiveByFifteenInsufficientModal({ variant: 'blocked', warnings });
            return false;
          }
          if (
            !opts?.songListOverride &&
            !confirmTrackTitleArtistCollisions(listToSend, playlists)
          ) {
            addLog('Finalize cancelled after possible duplicate-track warning.', 'warn');
            return false;
          }
        }

        console.log('?? Finalizing mix with songList:', {
          length: listToSend.length,
          hasPlaylistInfo: listToSend.length > 0 ? !!listToSend[0]?.sourcePlaylistId : false,
          firstSong: listToSend.length > 0
            ? {
                id: listToSend[0].id,
                name: listToSend[0].name,
                sourcePlaylistId: listToSend[0].sourcePlaylistId,
                sourcePlaylistName: listToSend[0].sourcePlaylistName,
              }
            : null,
        });

        // Include current host-side songList ordering to enforce 1x75 pool deterministically
        console.log('?? Finalizing mix - Playlist order being sent to server:');
        playlists.forEach((p, i) => {
          console.log(
            `   ${i + 1}. ${p.name}${p.catalog ? ' (catalog)' : ''}${p.youtubeMusic ? ' (YouTube)' : ''}${p.appleMusic ? ' (Apple Music)' : ''} (will be column ${i})`
          );
        });

        return await new Promise<boolean>((resolve) => {
          const timeoutMs = 120000;
          const cleanup = () => {
            window.clearTimeout(t);
            socket.off('mix-finalized', onFinalized);
            socket.off('finalize-mix-failed', onFailed);
          };

          const t = window.setTimeout(() => {
            cleanup();
            console.warn('finalize-mix timed out');
            resolve(false);
          }, timeoutMs);

          const onFailed = (payload: { message?: string; code?: string }) => {
            cleanup();
            const msg =
              payload?.message ||
              'Finalize failed. Check playlist loading (YouTube Music / Spotify), connection, or wait if the service is rate-limiting.';
            if (payload?.code === 'not_host') {
              showToast(
                'Host session out of sync — re-joining. Try again in a moment.',
                'warn',
              );
            }
            showHostAckNotification({
              id: 'finalize-mix-failed',
              title: 'Could not finalize mix',
              variant: 'warning',
              message: msg,
            });
            resolve(false);
          };

          const onFinalized = (data: any) => {
            cleanup();
            console.log('Mix finalized:', data);
            pendingFinalizePlaylistKeyRef.current = null;
            const fk = selectionPlaylistKey(playlists);
            finalizedOrderPlaylistKeyRef.current = fk;
            lastFinalizePlaylistKeyRef.current = fk;
            setFinalizedMixPlaylistKey(fk);
            const finalizedSongs = songsFromServerPlaybackPayload(data?.songList);
            if (finalizedSongs.length > 0) {
              finalizedOrderRef.current = finalizedSongs;
              setFinalizedOrder(finalizedSongs);
              setSongList(finalizedSongs);
              applyLoadedTrackCountsFromSongs(finalizedSongs);
              lastFinalizeMixSongListRef.current = finalizedSongs;
            }
            setMixFinalized(true);
            setTimeout(() => {
              requestPlayerCards({ announce: true });
            }, 500);
            resolve(true);
          };

          pendingFinalizePlaylistKeyRef.current = selectionPlaylistKey(playlists);
          lastFinalizeMixSongListRef.current = listToSend;
          socket.on('mix-finalized', onFinalized);
          socket.on('finalize-mix-failed', onFailed);
          // Internal (virtual) playlists carry their tracks embedded — the server skips Spotify
          // for `__x__` ids and reads `songs` instead (see isInternalPlaylistId paths).
          const playlistsForServer = playlists.map((p) =>
            isMetaPlaylistId(p.id)
              ? {
                  ...p,
                  songs: listToSend
                    .filter(
                      (s) =>
                        canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')) ===
                        canonicalPlaylistIdForMatch(p.id),
                    )
                    .map(cloneSongForSnapshot),
                }
              : p,
          );
          const sizeForServer = finalizeSize;
          socket.emit('finalize-mix', {
            roomId: roomId,
            playlists: playlistsForServer,
            songList: listToSend,
            freeSpace: freeSpaceForPayload,
            poolLayout: sizeForServer.poolLayout,
            columnSongSlots: sizeForServer.columnSongSlots,
            listSongCap: sizeForServer.listSongCap,
            listSongMin: sizeForServer.listSongMin,
            ...(opts?.savedRoundId
              ? {
                  savedRoundId: opts.savedRoundId,
                  lockedPlayOrder: opts.lockedPlayOrder?.map(cloneSongForSnapshot),
                }
              : {}),
          });
        });
      } catch (error) {
        console.error('Error finalizing mix:', error);
        return false;
      }
    };

    const prev = finalizeMixPromiseRef.current;
    let p!: Promise<boolean>;
    p = (async (): Promise<boolean> => {
      if (prev) {
        try {
          await prev;
        } catch {
          /* prior finalize failure must not block the next round */
        }
      }
      try {
        return await run();
      } finally {
        if (finalizeMixPromiseRef.current === p) {
          finalizeMixPromiseRef.current = null;
          finalizeMixInFlightRef.current = false;
          setFinalizeMixBusy(false);
        }
      }
    })();
    finalizeMixPromiseRef.current = p;
    return p;
  };

  const fetchPrintableCardsFromServer = useCallback(
    (
      count: number,
      emitBody: Record<string, unknown>,
    ): Promise<{ cards: PrintableCard[]; freeSpace: boolean; logoUrl?: string }> => {
      if (!socket || !roomId) {
        return Promise.reject(new Error('Connect to the room first.'));
      }
      return new Promise((resolve, reject) => {
        let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined;
        const cleanup = () => {
          socket.off('printable-cards-result', onOk);
          socket.off('printable-cards-error', onErr);
          if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
        };
        const onOk = (payload: any) => {
          cleanup();
          const cards = Array.isArray(payload?.cards) ? payload.cards : [];
          if (cards.length === 0) {
            reject(new Error('No cards returned from server.'));
            return;
          }
          const logoUrl =
            payload?.venueBranding && typeof payload.venueBranding.logoUrl === 'string'
              ? payload.venueBranding.logoUrl
              : undefined;
          resolve({
            cards,
            freeSpace: !!payload?.freeSpace,
            logoUrl,
          });
        };
        const onErr = (payload: any) => {
          cleanup();
          let msg =
            typeof payload?.message === 'string'
              ? payload.message
              : 'Could not generate printable cards.';
          if (typeof payload?.orgPortalUrl === 'string' && payload.orgPortalUrl.trim()) {
            msg += `\n\nOpen Account: ${payload.orgPortalUrl.trim()}`;
          }
          reject(new Error(msg));
        };
        timeoutId = globalThis.setTimeout(() => {
          cleanup();
          reject(new Error('Timed out waiting for printable cards. Try again.'));
        }, 90000);
        socket.on('printable-cards-result', onOk);
        socket.on('printable-cards-error', onErr);
        socket.emit('request-printable-cards', { roomId, count, ...emitBody });
      });
    },
    [socket, roomId],
  );

  const handlePreviewPrintPdf = useCallback(() => {
    if (!socket || !roomId) return;
    void (async () => {
      setPrintablePdfLoading(true);
      try {
        let finalizedOk = mixFinalized;
        if (!finalizedOk) finalizedOk = await finalizeMix();
        if (!finalizedOk) return;
        const { cards, freeSpace, logoUrl } = await fetchPrintableCardsFromServer(1, { previewOnly: true });
        const blob = await buildPrintableBingoPdfBlob(cards, {
          freeSpace,
          logoUrl: printCardLogo ? logoUrl : undefined,
          previewWatermark: true,
          subtitle: 'Preview — watermarked sample',
          columnLetters: normalizeBingoColumnLetters(bingoColumnLetters) ?? undefined,
          cardsPerPage: normalizeCardsPerPage(printableCardsPerPage),
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tempo-preview-${roomId}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (e) {
        hostNotice(e instanceof Error ? e.message : 'Could not build preview PDF.');
      } finally {
        setPrintablePdfLoading(false);
      }
    })();
  }, [
    socket,
    roomId,
    mixFinalized,
    finalizeMix,
    fetchPrintableCardsFromServer,
    bingoColumnLetters,
    printableCardsPerPage,
    printCardLogo,
  ]);

  const requestPrintablePdfDownload = useCallback(
    (opts: {
      pdfSubtitle: string;
      fileSlug: string;
      freeSpace?: boolean;
      roundName?: string;
      patternLabel?: string;
      roomLabel?: string;
      columnLabels?: string[];
      singlePlaylistTitle?: string;
      roundExport?: {
        songs: Song[];
        mixGeometry: SavedMixGeometry;
        playlistIds: string[];
        freeSpace?: boolean;
      };
    }) => {
      if (!socket || !roomId) return;

      void (async () => {
        const useSnapshot = !!(opts.roundExport?.songs?.length);
        if (!useSnapshot) {
          let finalizedOk = mixFinalized;
          if (!finalizedOk) finalizedOk = await finalizeMix();
          if (!finalizedOk) return;
        }

        const count = clampPrintableCardCount(printableCardCount);
        if (!confirmLargePrintableExport(count)) return;
        setPrintablePdfLoading(true);
        try {
          const { cards, freeSpace, logoUrl } = await fetchPrintableCardsFromServer(count, {
            ...(opts.freeSpace !== undefined ? { freeSpace: opts.freeSpace } : {}),
            ...(useSnapshot && opts.roundExport
              ? {
                  roundExport: {
                    songs: opts.roundExport.songs.map(cloneSongForSnapshot),
                    mixGeometry: opts.roundExport.mixGeometry,
                    playlistIds: opts.roundExport.playlistIds,
                    freeSpace: opts.freeSpace,
                  },
                }
              : {}),
          });
          const blob = await buildPrintableBingoPdfBlob(cards, {
            freeSpace,
            subtitle: opts.pdfSubtitle,
            roundName: opts.roundName,
            patternLabel: opts.patternLabel,
            roomLabel: opts.roomLabel ?? `Room ${roomId}`,
            columnLabels: opts.columnLabels,
            singlePlaylistTitle: opts.singlePlaylistTitle,
            logoUrl: printCardLogo ? logoUrl : undefined,
            columnLetters: normalizeBingoColumnLetters(bingoColumnLetters) ?? undefined,
            cardsPerPage: normalizeCardsPerPage(printableCardsPerPage),
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          const slug = opts.fileSlug.replace(/[^\w\-]+/g, '_').slice(0, 72);
          a.download = `tempo-bingo-${slug}-${roomId}-${Date.now()}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        } catch (e) {
          console.error(e);
          hostNotice(e instanceof Error ? e.message : 'Could not build printable PDF.');
        } finally {
          setPrintablePdfLoading(false);
        }
      })();
    },
    [
      socket,
      roomId,
      mixFinalized,
      printableCardCount,
      printableCardsPerPage,
      printCardLogo,
      finalizeMix,
      fetchPrintableCardsFromServer,
      bingoColumnLetters,
    ],
  );

  const roundPrintMetaFor = useCallback(
    (round: EventRound) => ({
      roundName: round.name,
      roomLabel: `Room ${roomId}`,
      pattern: round.bingoPattern ?? 'line',
      linesRequired: round.linesRequired,
      patternComposite: round.patternComposite,
    }),
    [roomId],
  );

  /** Printable PDF from saved round snapshot (pre-show) — not the live room pool. */
  const handleDownloadRoundPrintablePdf = useCallback(
    (round: EventRound | undefined) => {
      if (!round) return;
      const ids = playlistIdsForRoundExport(round);
      if (ids.length === 0) return;
      if (!eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled)) {
        hostNotice(
          'Save this round first. Print PDF uses the frozen snapshot from Save round (same pool as the call sheet), not the current live mix.',
        );
        return;
      }
      const snap = round.savedMixSnapshot!;
      const fs = round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
      const meta = roundPrintMetaFor(round);
      const safeSlug = (round.name || 'round').replace(/[^\w\-]+/g, '_').slice(0, 48);
      requestPrintablePdfDownload({
        pdfSubtitle: roundPrintablePdfSubtitle(meta),
        fileSlug: safeSlug,
        freeSpace: fs,
        roundName: round.name,
        patternLabel: roundPatternLabelForPrint(meta),
        roomLabel: meta.roomLabel,
        ...playlistStemPrintLabelsForRound(round),
        roundExport: {
          songs: snap.songs,
          mixGeometry: snap.mixGeometry,
          playlistIds: ids,
          freeSpace: fs,
        },
      });
    },
    [requestPrintablePdfDownload, freeSpaceEnabled, roundPrintMetaFor],
  );

  /** One PDF for zero-Wi-Fi play: guide, cues, audio checklist, call sheets, and cards. */
  const handleSaveOfflineShowPack = useCallback(() => {
    if (!socket || !roomId) {
      hostNotice('Connect to the room first.');
      return;
    }
    const saved = eventRoundsRef.current.filter((r) =>
      eventRoundSnapshotMeetsSaveThreshold(r, freeSpaceEnabled),
    );
    if (saved.length === 0) {
      hostNotice('No saved rounds yet. Use Save round on each bucket you want in the offline pack.');
      return;
    }

    void (async () => {
      const count = clampPrintableCardCount(printableCardCount);
      if (!confirmLargePrintableExport(count)) return;
      setPrintablePdfLoading(true);
      try {
        const callSections = saved.map((round) => {
          const meta = roundPrintMetaFor(round);
          const snap = round.savedMixSnapshot!;
          return {
            roundName: round.name,
            roomLabel: `Room ${roomId}`,
            patternLabel: roundPatternLabelForPrint(meta),
            prize: round.prize,
            playOrderLocked: snapshotHasLockedPlayOrder(snap),
            tracks: playbackOrderForSnapshot(snap).map((s) => ({
              name: s.name,
              artist: s.artist,
            })),
          };
        });
        const cardSections: PrintablePdfSection[] = [];
        for (const round of saved) {
          const snap = round.savedMixSnapshot!;
          const fs =
            round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
          const meta = roundPrintMetaFor(round);
          const exportPlaylistIds = playlistIdsForRoundExport(round);
          const { cards, freeSpace, logoUrl } = await fetchPrintableCardsFromServer(count, {
            freeSpace: fs,
            roundExport: {
              songs: snap.songs.map(cloneSongForSnapshot),
              mixGeometry: snap.mixGeometry,
              playlistIds: exportPlaylistIds,
              freeSpace: fs,
            },
          });
          cardSections.push({
            cards,
            opts: {
              freeSpace,
              subtitle: roundPrintablePdfSubtitle(meta),
              roundName: round.name,
              patternLabel: roundPatternLabelForPrint(meta),
              roomLabel: meta.roomLabel,
              ...playlistStemPrintLabelsForRound(round),
              logoUrl: printCardLogo ? logoUrl : undefined,
              columnLetters: normalizeBingoColumnLetters(bingoColumnLetters) ?? undefined,
              cardsPerPage: normalizeCardsPerPage(printableCardsPerPage),
            },
          });
        }
        const packRounds: OfflineShowPackRound[] = saved.map((round) => {
          const snap = round.savedMixSnapshot!;
          const playlistIds = playlistIdsForRoundExport(round);
          const playlists = playlistIds.map((id) => {
            const currentIndex = round.playlistIds.indexOf(id);
            return {
              id,
              name: currentIndex >= 0 ? round.playlistNames[currentIndex] || id : id,
            };
          });
          return {
            roundName: round.name,
            patternLabel: roundPatternLabelForPrint(roundPrintMetaFor(round)),
            prize: round.prize,
            mixGeometry: snap.mixGeometry,
            playlists,
            playOrderLocked: snapshotHasLockedPlayOrder(snap),
            tracks: playbackOrderForSnapshot(snap).map((song) => ({
              id: song.id,
              name: song.name,
              artist: song.artist,
              youtubeMusic: song.youtubeMusic,
              appleMusic: song.appleMusic,
            })),
          };
        });
        const blob = await buildOfflineShowPackPdfBlob({
          roomLabel: `Room ${roomId}`,
          rounds: packRounds,
          callSections,
          cardSections,
          cardPacking: normalizePrintableCardPacking(printableCardPacking),
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const date = new Date().toISOString().slice(0, 10);
        a.download = `tempo-offline-pack-${roomId}-${date}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (e) {
        console.error(e);
        hostNotice(e instanceof Error ? e.message : 'Could not build offline show pack.');
      } finally {
        setPrintablePdfLoading(false);
      }
    })();
  }, [
    socket,
    roomId,
    freeSpaceEnabled,
    printableCardCount,
    printableCardsPerPage,
    printableCardPacking,
    printCardLogo,
    fetchPrintableCardsFromServer,
    roundPrintMetaFor,
    bingoColumnLetters,
  ]);

  const handleDownloadRoundCallSheetPdf = useCallback(
    (round: EventRound | undefined) => {
      if (!round) return;
      const snap = round.savedMixSnapshot;
      if (!eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled)) {
        hostNotice(
          'Save this round first so there is a snapshot with enough tracks. The call sheet uses the frozen playback order from Save round.',
        );
        return;
      }
      if (!snap?.songs?.length) {
        hostNotice('No snapshot songs found for this round. Save the round again and retry.');
        return;
      }
      try {
        const meta = roundPrintMetaFor(round);
        const blob = buildRoundCallSheetPdfBlob({
          roundName: round.name,
          roomLabel: `Room ${roomId}`,
          patternLabel: roundPatternLabelForPrint(meta),
          prize: round.prize,
          playOrderLocked: snapshotHasLockedPlayOrder(snap),
          tracks: playbackOrderForSnapshot(snap).map((s) => ({ name: s.name, artist: s.artist })),
        });
        const safeSlug = (round.name || 'round').replace(/[^\w\-]+/g, '_').slice(0, 48);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tempo-call-sheet-${safeSlug}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (e) {
        console.error(e);
        hostNotice('Could not build call sheet PDF. Try again or use a shorter round name.');
      }
    },
    [roomId, freeSpaceEnabled, roundPrintMetaFor],
  );

  const startGame = async (opts?: { roundOverride?: EventRound | null; playlistsOverride?: Playlist[] | null }) => {
    if (!socket) {
      console.error('Socket not connected');
      return false;
    }

    // Dashboard used to pass onClick={startGame}; a React click event is truthy and was
    // treated as roundOverride → playlist count 0 → silent early exit (alert) with no start-game emit.
    const startOpts =
      opts &&
      typeof opts === 'object' &&
      !('nativeEvent' in opts) &&
      !('preventDefault' in opts)
        ? opts
        : undefined;

    const roundForStart =
      startOpts?.roundOverride ??
      (currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length ? eventRounds[currentRoundIndex] : null);
    // Always prefer round playlistIds order for Start Game — mix UI personal/catalog split
    // otherwise scrambles 5×15 projector columns vs host chips.
    const playlistsForStart = orderPlaylistsByRoundIds(
      startOpts?.playlistsOverride && startOpts.playlistsOverride.length > 0
        ? startOpts.playlistsOverride
        : mixPlaylistSelection,
      roundForStart?.playlistIds,
    );
    const needsHostSpotifyForStart = playlistsForStart.some(
      (p) => p.youtubeMusic !== true && p.appleMusic !== true && p.catalog !== true,
    );

    if (needsHostSpotifyForStart && !isSpotifyConnected) {
      hostNotice('Spotify is not connected. Open Settings → Playback & connections and connect Spotify first.');
      return false;
    }

    const appleOnlyStart =
      playlistsForStart.length > 0 && playlistsForStart.every((p) => p.appleMusic === true);
    const hasAnyAppleStart = playlistsForStart.some((p) => p.appleMusic === true);
    if (hasAnyAppleStart && !appleOnlyStart) {
      hostNotice(
        'Apple Music v1 supports Apple-only rounds. Remove Spotify/YouTube playlists from this mix, or use those sources alone.',
      );
      return false;
    }
    if (appleOnlyStart && !appleMusicConnected) {
      hostNotice('Apple Music is not connected. Open Settings → Playback & connections and connect Apple Music first.');
      return false;
    }

    const freeSpaceForStart =
      roundForStart?.freeSpaceEnabled !== undefined
        ? roundForStart.freeSpaceEnabled
        : freeSpaceEnabled;
    const needSnapTracks = freeSpaceForStart ? 24 : 25;
    const savedSnapshot = roundForStart?.savedMixSnapshot;
    const snapPool = savedSnapshot?.songs;
    const lockedPlayOrder =
      savedSnapshot && snapshotHasLockedPlayOrder(savedSnapshot)
        ? savedSnapshot.playOrder.map(cloneSongForSnapshot)
        : undefined;
    const useSavedRoundPlayback =
      !!roundForStart && !!snapPool && snapPool.length >= needSnapTracks;

    if (!useSavedRoundPlayback && playlistsForStart.length === 0) {
      hostNotice('Please select at least one playlist or official catalog pack');
      return false;
    }

    // Tempo round rule: 1 playlist (Round Mix) or 5 (Column mode) — no other count may start.
    const startPlaylistCount = roundForStart
      ? roundForStart.playlistIds?.length ?? 0
      : playlistsForStart.length;
    if (!isValidRoundPlaylistCount(startPlaylistCount, roundForStart?.poolLayout)) {
      hostNotice(roundPlaylistCountError(startPlaylistCount, roundForStart?.poolLayout));
      return false;
    }

    if (!simulateSpotifyPlayback && needsHostSpotifyForStart && !selectedDevice) {
      connectionModalOpenedByUserRef.current = false;
      setShowConnectionModal(true);
      hostNotice(
        'Please select a Spotify playback device first.\n\nPick a device under Playback device in the Connection panel (also under Settings), or open Spotify on your target device and tap Refresh devices.'
      );
      return false;
    }

    if (!simulateSpotifyPlayback && needsHostSpotifyForStart && playbackDeviceNotInList) {
      connectionModalOpenedByUserRef.current = false;
      setShowConnectionModal(true);
      hostNotice(
        'Your selected Spotify device is not available right now. Open Spotify on that device, tap Refresh devices in Connection, and pick it again.'
      );
      return false;
    }

    if (!simulateSpotifyPlayback && needsHostSpotifyForStart && selectedDevice) {
      syncSelectedPlaybackDeviceToRoom(selectedDevice);
    }

    const resolveSongListForStart = () =>
      finalizedOrder && finalizedOrder.length > 0
        ? finalizedOrder
        : songList.length > 0
          ? songList
          : lastFinalizeMixSongListRef.current ?? [];

    if (!useSavedRoundPlayback && resolveSongListForStart().length === 0) {
      hostNotice(
        needsHostSpotifyForStart
          ? 'No songs loaded from playlists. Ensure Spotify is connected and playlists have tracks, then try again.'
          : 'No songs loaded. Connect YouTube or Apple Music under Settings if needed, load playlists, then try Show Playlists or Start Game again.'
      );
      return false;
    }

    try {
      if (!useSavedRoundPlayback && !mixFinalized) {
        addLog('Finalizing mix before start...', 'info');
        // Pass ordered playlists explicitly — default mix concat can scramble column order.
        // Use this round's Free center (not only the host default toggle).
        const ok = await finalizeMix({
          playlists: playlistsForStart,
          freeSpace: freeSpaceForStart,
        });
        if (!ok) {
          hostNotice(
            'Could not finalize the mix in time. Try Show Playlists, wait for the confirmation, then Start Game.'
          );
          return false;
        }
      }

      let songListForStart = useSavedRoundPlayback && snapPool
        ? snapPool.map(cloneSongForSnapshot)
        : resolveSongListForStart();

      if (songListForStart.length === 0) {
        hostNotice('No song pool is available. Refresh the page or load playlists again.');
        return false;
      }

      console.log('Starting game with playlists:', playlistsForStart);
      setIsStartingGame(true);

      let patternForStart: BingoPattern = roundForStart?.bingoPattern ?? pattern;
      let maskForStart: string[] =
        patternForStart === 'custom'
          ? roundForStart?.customPatternMask?.length
            ? roundForStart.customPatternMask
            : customMask.length > 0
              ? customMask
              : customPattern
          : [];
      let compositeForStart: PatternCompositeSpec | undefined;
      if (patternForStart === 'composite') {
        const spec =
          normalizePatternComposite(roundForStart?.patternComposite) ??
          normalizePatternComposite(patternComposite);
        if (!spec) {
          hostNotice(
            'This round uses a combined pattern but it could not be loaded. Configure Combined (AND/OR) in Round builder.',
          );
          setIsStartingGame(false);
          return false;
        }
        compositeForStart = spec;
      }

      if (patternForStart === 'custom' && maskForStart.length === 0) {
        hostNotice(
          'This round uses a custom pattern but no squares are saved. Choose a saved custom pattern (or draw one) in Round builder, then try Start Game again.',
        );
        setIsStartingGame(false);
        return false;
      }

      const customNameForStart =
        patternForStart === 'custom'
          ? customPatternDisplayNameForEmit(
              maskForStart,
              selectedCustomPattern,
              savedCustomPatterns,
              roundForStart?.customPatternName,
            ) || 'Custom shape'
          : '';

      if (patternForStart === 'custom' && maskForStart.length > 0) {
        socket.emit('set-pattern', {
          roomId,
          pattern: 'custom',
          customMask: maskForStart,
          customMatchReverse: !!(roundForStart?.customMatchReverse ?? customMatchReverse),
          customMatchAllowRotation: !!(roundForStart?.customMatchAllowRotation ?? customMatchAllowRotation),
          customMatchAllowMirror: !!(roundForStart?.customMatchAllowMirror ?? customMatchAllowMirror),
          customMatchAnywhere: !!(roundForStart?.customMatchAnywhere ?? customMatchAnywhere),
          customPatternName: customNameForStart,
        });
      } else if (patternForStart === 'composite' && compositeForStart) {
        socket.emit('set-pattern', { roomId, pattern: 'composite', patternComposite: compositeForStart });
      } else if (patternForStart === 'line') {
        socket.emit('set-pattern', {
          roomId,
          pattern: 'line',
          linesRequired: normalizeLinesRequired(roundForStart?.linesRequired ?? linesRequired),
        });
      } else {
        socket.emit('set-pattern', { roomId, pattern: patternForStart });
      }

      if (useSavedRoundPlayback) {
        addLog(
          lockedPlayOrder
            ? 'Starting game from saved round — using the play order locked at Save round'
            : 'Starting legacy saved round — server shuffles playback order once, then plays 1→N',
          'info',
        );
      } else if (mixFinalized) {
        addLog('Starting game — server shuffles playback order from your bingo pool, then plays 1→N', 'info');
      }

      // Prime MusicKit under the Start Game click so call #1 isn't blocked / raced on empty queue.
      if (appleOnlyStart) {
        try {
          await primeAppleMusicHostPlayback();
        } catch {
          /* ignore */
        }
      }

      const tempoSnap = tempoVolumeRef.current;
      const roundVolume = tempoSnap.muted ? tempoSnap.previous : tempoSnap.volume;
      if (tempoSnap.muted) {
        tempoVolumeRef.current = { muted: false, volume: roundVolume, previous: roundVolume };
        setIsMuted(false);
        setPlaybackState((prev) => ({ ...prev, volume: roundVolume }));
      }
      socket.emit('start-game', {
        roomId,
        tempoVolume: roundVolume,
        playlists: playlistsForStart,
        snippetLength,
        deviceId: needsHostSpotifyForStart && selectedDevice ? selectedDevice.id : undefined,
        songList: songListForStart,
        lockedPlayOrder,
        randomStarts,
        pattern: patternForStart,
        customMask: maskForStart,
        patternComposite: compositeForStart,
        linesRequired: normalizeLinesRequired(roundForStart?.linesRequired ?? linesRequired),
        customMatchReverse: !!(roundForStart?.customMatchReverse ?? customMatchReverse),
        customMatchAllowRotation: !!(roundForStart?.customMatchAllowRotation ?? customMatchAllowRotation),
        customMatchAllowMirror: !!(roundForStart?.customMatchAllowMirror ?? customMatchAllowMirror),
        customMatchAnywhere: !!(roundForStart?.customMatchAnywhere ?? customMatchAnywhere),
        ...(patternForStart === 'custom' ? { customPatternName: customNameForStart } : {}),
        freeSpace: freeSpaceForStart,
        savedRoundPlayback: useSavedRoundPlayback,
        savedRoundId: useSavedRoundPlayback ? roundForStart?.id : undefined,
        roundName: roundForStart?.name || `Round ${(currentRoundIndex ?? 0) + 1}`,
        prize: typeof roundForStart?.prize === 'string' ? roundForStart.prize.trim() : '',
        ...poolSizePayloadForRound(
          roundForStart,
          { columnSongs, columnSongsOff, listSongs, listSongsOff },
          !!freeSpaceForStart,
        ),
        ...(ladderIsActiveClient(roundForStart?.patternPrizeLadder)
          ? { patternPrizeLadder: roundForStart!.patternPrizeLadder }
          : {}),
      });

      if (ladderIsActiveClient(roundForStart?.patternPrizeLadder)) {
        socket.emit('set-pattern', {
          roomId,
          patternPrizeLadder: roundForStart!.patternPrizeLadder,
        });
      }
      
      // Safety timeout in case no response comes back
      setTimeout(() => setIsStartingGame(false), 8000);
      return true;
    } catch (error) {
      console.error('Error starting game:', error);
      setIsStartingGame(false);
      return false;
    }
  };

  const endGame = () => {
    if (!socket || !roomId) return;
    socket.emit('end-game', { roomId, stopPlayback: true });
    addLog('End game requested', 'info');
  };

  const requestPlayerCards = (opts?: { announce?: boolean }) => {
    if (!socket || !roomId) {
      console.log('? Cannot request player cards: socket or roomId missing', { socket: !!socket, roomId });
      if (opts?.announce) showToast('Cannot request cards - not connected', 'error');
      return;
    }
    console.log('?? Requesting player cards for room:', roomId);
    // Snapshot by default. Explicit announce (= host-initiated refresh) may recover missing deals
    // from the locked room pool — still no playlist API after finalize.
    socket.emit('request-player-cards', { roomId, recover: opts?.announce === true });
    if (opts?.announce) {
      showToast('Refreshing player cards…', 'info');
      addLog('Requested player cards', 'info');
    }
  };

  // Calculate win progress for a player's card based on actual patterns
  const calculateWinProgress = (
    card: any,
    currentPattern: string,
    playedSongs: string[] = [],
    compositeSpec?: PatternCompositeSpec | null,
  ) => {
    if (!card || !card.squares) {
      return { marked: 0, legitimate: 0, needed: 5, progress: 0, patternProgress: 0, totalNeeded: 5 };
    }

    let markedCount = 0;
    let legitimateMarkedCount = 0;

    card.squares.forEach((square: any) => {
      if (square.marked) {
        markedCount++;
        if (square.isFreeSpace || square.songId === '__FREE_SPACE__' || playedSongs.includes(square.songId)) {
          legitimateMarkedCount++;
        }
      }
    });

    const toward = hostPatternLegitProgress(card, currentPattern, playedSongs, {
      linesRequired,
      customMask: currentPattern === 'custom' ? customMask : undefined,
      customMatchReverse,
      customMatchAllowRotation,
      customMatchAllowMirror,
      customMatchAnywhere,
      patternComposite: currentPattern === 'composite' ? compositeSpec : undefined,
    });

    const needed = toward.winComplete ? 0 : Math.max(0, toward.total - toward.hit);

    return {
      marked: markedCount,
      legitimate: legitimateMarkedCount,
      needed,
      progress: toward.pct,
      patternProgress: toward.hit,
      totalNeeded: toward.total,
    };
  };

  const hostBingoColumnHeaders = useMemo(() => {
    if (bingoColumnPlaylistNames.length === 5) return bingoColumnPlaylistNames;
    if (selectedPlaylists.length === 5) return selectedPlaylists.map((p) => p.name);
    return [];
  }, [bingoColumnPlaylistNames, selectedPlaylists]);

  /** Shared player-card grid for inline host view and full-screen overlay (compact = inline strip). */
  const renderHostPlayerCardsGrid = (compact: boolean) => {
    const cellFont = compact ? '0.7rem' : '0.88rem';
    const innerMax = compact ? '300px' : 'min(400px, 38vw)';
    const labelMax = compact ? 12 : 20;
    const outerGridCols = compact
      ? 'repeat(auto-fit, minmax(320px, 1fr))'
      : 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))';

    return (
      <div
        key={`host-pc-grid-${playerCardsVersion}-${compact ? 'c' : 'fs'}`}
        style={{
          display: 'grid',
          gridTemplateColumns: outerGridCols,
          gap: compact ? 16 : 22
        }}
      >
        {Array.from(playerCards.entries()).map(([playerId, playerData]) => (
          <div
            key={playerId}
            style={{
              background: 'linear-gradient(135deg, #1a1a1a, #2a2a2a)',
              border: '1px solid rgba(0,255,136,0.3)',
              borderRadius: '12px',
              padding: compact ? '16px' : '18px',
              boxShadow: '0 4px 15px rgba(0,0,0,0.3)'
            }}
          >
            <div
              style={{
                fontWeight: 'bold',
                marginBottom: '8px',
                color: '#00ff88',
                fontSize: compact ? '1rem' : '1.15rem',
                textAlign: 'center',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexWrap: 'wrap',
                gap: 4,
              }}
            >
              <PlayerAvatar
                avatar={
                  playerData.avatar ||
                  joinedPlayersRoster.get(playerId)?.avatar ||
                  ''
                }
                name={playerData.playerName}
                size="sm"
              />
              <span>{playerData.playerName}</span>
              {(playerData.inPerson === false ||
                joinedPlayersRoster.get(playerId)?.inPerson === false) && (
                <OnlinePlayerBadge compact={compact} />
              )}
            </div>
            {Array.isArray(playerData.achievements) && playerData.achievements.length > 0 ? (
              <div
                className="host-player-achievement-strip"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 4,
                  marginBottom: 8,
                }}
              >
                {playerData.achievements.map((ach: { id?: string; title?: string }) => (
                  <span
                    key={ach.id || ach.title}
                    title={ach.id || ''}
                    style={{
                      display: 'inline-flex',
                      padding: '2px 8px',
                      borderRadius: 999,
                      fontSize: compact ? '0.65rem' : '0.72rem',
                      fontWeight: 700,
                      color: '#c5f0d8',
                      background: 'rgba(0, 255, 136, 0.1)',
                      border: '1px solid rgba(0, 255, 136, 0.35)',
                    }}
                  >
                    {ach.title || ach.id}
                  </span>
                ))}
              </div>
            ) : null}

            {manualPlayerExtras || playerData.manualPlayerExtras ? (
              <div className="host-player-extras">
                <div className="host-player-extras__status">
                  {playerData.nightPass ? 'Night pass · ' : ''}
                  Cards {Number(playerData.cardsHeld) || (Array.isArray(playerData.cards) ? playerData.cards.length : 0)}
                  {' / '}
                  {Number(playerData.cardAllowance) || 1}
                  {' · Requests '}
                  {Number(playerData.requestsUsed) || 0}
                  {' / '}
                  {Number(playerData.requestAllowance) || 1}
                </div>
                <div className="host-player-extras__actions">
                  <button
                    type="button"
                    className="host-player-extras__btn"
                    disabled={(Number(playerData.cardAllowance) || 1) >= (Number(playerData.cardCeiling) || maxPlayerBingoCards)}
                    onClick={() => grantPlayerExtra(playerId, 'card')}
                  >
                    Give extra card
                  </button>
                  <button
                    type="button"
                    className="host-player-extras__btn"
                    disabled={(Number(playerData.requestAllowance) || 1) >= (Number(playerData.requestCeiling) || maxSongRequestsPerPlayer)}
                    onClick={() => grantPlayerExtra(playerId, 'requests')}
                  >
                    Give extra requests
                  </button>
                  <button
                    type="button"
                    className="host-player-extras__btn"
                    disabled={playerData.nightPass === true}
                    onClick={() => grantPlayerExtra(playerId, 'pass')}
                  >
                    Give night pass
                  </button>
                  <button
                    type="button"
                    className="host-player-extras__btn"
                    onClick={() => grantPlayerExtra(playerId, 'undo')}
                  >
                    Undo grant
                  </button>
                </div>
              </div>
            ) : null}

            {(() => {
              const hostCards =
                Array.isArray(playerData.cards) && playerData.cards.length > 0
                  ? playerData.cards
                  : playerData.card
                    ? [playerData.card]
                    : [];
              if (!hostCards.length) {
                return (
                  <div style={{ color: '#8a9ba8', textAlign: 'center', marginBottom: 8 }}>
                    No card yet
                  </div>
                );
              }
              const progresses = hostCards.map((c: any) =>
                calculateWinProgress(
                  c,
                  pattern,
                  playerData.playedSongs || [],
                  pattern === 'composite' ? patternComposite : undefined,
                ),
              );
              const progress =
                progresses.length === 0
                  ? calculateWinProgress(
                      playerData.card,
                      pattern,
                      playerData.playedSongs || [],
                      pattern === 'composite' ? patternComposite : undefined,
                    )
                  : progresses.reduce((best: any, cur: any) =>
                      cur.needed < best.needed ||
                      (cur.needed === best.needed && cur.progress > best.progress)
                        ? cur
                        : best,
                    );
              const aggregateMarked = progresses.reduce((n: number, p: any) => n + (p.marked || 0), 0);
              const aggregateLegit = progresses.reduce(
                (n: number, p: any) => n + (p.legitimate || 0),
                0,
              );
              const progressColor =
                progress.needed === 0
                  ? '#00ff88'
                  : progress.needed <= 2
                    ? '#ffaa00'
                    : progress.progress >= 50
                      ? '#66ccff'
                      : '#888';
              const progressText =
                progress.needed === 0
                  ? 'BINGO!'
                  : progress.needed === 1
                    ? '1 more needed!'
                    : `${progress.needed} more needed`;
              const cheatingCount = aggregateMarked - aggregateLegit;
              const patternText =
                pattern === 'line' && linesRequired > 1
                  ? `${progress.patternProgress}/${progress.totalNeeded} lines (${progress.progress}%)`
                  : pattern === 'composite'
                    ? `${progress.progress}% combined pattern`
                    : `${progress.patternProgress}/${progress.totalNeeded} in pattern (${progress.progress}%)`;

              return (
                <div
                  style={{
                    marginBottom: '12px',
                    textAlign: 'center',
                    fontSize: compact ? '0.85rem' : '0.95rem'
                  }}
                >
                  <div
                    style={{
                      color: progressColor,
                      fontWeight: 600,
                      marginBottom: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    {progress.needed === 0 && <Trophy className="w-4 h-4" style={{ color: progressColor }} aria-hidden />}
                    {progressText}
                  </div>
                  {cheatingCount > 0 && (
                    <div
                      style={{
                        color: '#ff4444',
                        fontSize: '0.75rem',
                        fontWeight: 'bold',
                        marginBottom: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <AlertTriangle className="w-4 h-4" aria-hidden />
                      {cheatingCount} invalid mark{cheatingCount > 1 ? 's' : ''}
                    </div>
                  )}
                  <div
                    style={{
                      background: 'rgba(255,255,255,0.1)',
                      borderRadius: '8px',
                      height: '6px',
                      overflow: 'hidden',
                      margin: '0 auto',
                      maxWidth: compact ? '200px' : '260px'
                    }}
                  >
                    <div
                      style={{
                        background: progressColor,
                        height: '100%',
                        width: `${progress.progress}%`,
                        transition: 'width 0.3s ease'
                      }}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: compact ? '0.75rem' : '0.8rem',
                      color: '#b3b3b3',
                      marginTop: '2px'
                    }}
                  >
                    {patternText}
                    {aggregateMarked !== aggregateLegit && (
                      <span style={{ color: '#ff8888', marginLeft: '4px' }}>
                        ({aggregateMarked} total marked)
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}
            <div style={{ maxWidth: innerMax, margin: '0 auto', width: '100%' }}>
              {(Array.isArray(playerData.cards) && playerData.cards.length > 0
                ? playerData.cards
                : playerData.card
                  ? [playerData.card]
                  : []
              ).map((card: any, cardIdx: number, allCards: any[]) => (
                <div
                  key={card.cardId || card.id || `host-card-${cardIdx}`}
                  style={{ marginBottom: allCards.length > 1 ? 14 : 0 }}
                >
                  {allCards.length > 1 ? (
                    <div
                      style={{
                        textAlign: 'center',
                        fontSize: compact ? '0.72rem' : '0.8rem',
                        color: 'rgba(0,255,136,0.85)',
                        fontWeight: 700,
                        marginBottom: 6,
                        letterSpacing: '0.04em',
                      }}
                    >
                      Card {cardIdx + 1}/{allCards.length}
                    </div>
                  ) : null}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, 1fr)',
                      gap: '4px',
                      marginBottom: compact ? 3 : 4,
                    }}
                    aria-hidden
                  >
                    {bingoColumnLettersArr.map((letter, colIdx) => {
                      const raw = hostBingoColumnHeaders[colIdx] || '';
                      const playlistLabel = stripGotPlaylistPrefix(raw);
                      return (
                        <div
                          key={`${letter}-${colIdx}-${cardIdx}`}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            textAlign: 'center',
                            gap: compact ? 2 : 3,
                            minWidth: 0,
                            userSelect: 'none',
                          }}
                        >
                          <span
                            style={{
                              fontSize: compact ? '0.58rem' : '0.7rem',
                              fontWeight: 800,
                              letterSpacing: '0.06em',
                              color: 'rgba(0, 255, 163, 0.95)',
                              lineHeight: 1.1,
                            }}
                          >
                            {letter}
                          </span>
                          {playlistLabel ? (
                            <span
                              title={playlistLabel}
                              style={{
                                fontSize: compact ? '0.5rem' : '0.6rem',
                                fontWeight: 600,
                                lineHeight: 1.15,
                                color: 'rgba(220, 230, 240, 0.9)',
                                wordBreak: 'break-word',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical' as const,
                                overflow: 'hidden',
                                width: '100%',
                              }}
                            >
                              {playlistLabel}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, 1fr)',
                      gap: '4px',
                      aspectRatio: '1/1',
                    }}
                  >
                    {bingoSquaresInGridOrder(card.squares).map((square: any) => {
                      const isFree = !!(square.isFreeSpace || square.songId === '__FREE_SPACE__');
                      const isPlayed = (playerData.playedSongs || []).includes(square.songId);
                      const isMarked = square.marked;
                      const isLegitimate = isMarked && (isFree || isPlayed);

                      let bgColor: string;
                      let borderColor: string;
                      let textColor: string;
                      let icon: string;
                      let statusText: string;

                      if (isLegitimate) {
                        bgColor = 'linear-gradient(135deg, #00ff88, #00cc6d)';
                        borderColor = '#00ff88';
                        textColor = '#001a0d';
                        icon = '?';
                        statusText = isFree ? 'Free space' : 'Legitimate';
                      } else if (isMarked && !isFree && !isPlayed) {
                        bgColor = 'linear-gradient(135deg, #ff6b6b, #ff4757)';
                        borderColor = '#ff4757';
                        textColor = '#ffffff';
                        icon = '?';
                        statusText = 'Invalid - Not played yet!';
                      } else if (!isMarked && isPlayed) {
                        bgColor = 'linear-gradient(135deg, #4dabf7, #339af0)';
                        borderColor = '#339af0';
                        textColor = '#ffffff';
                        icon = '?';
                        statusText = 'Played but not marked';
                      } else {
                        bgColor = 'rgba(255,255,255,0.1)';
                        borderColor = 'rgba(255,255,255,0.3)';
                        textColor = '#ffffff';
                        icon = '';
                        statusText = 'Not played';
                      }

                      const cellVis = youtubeBingoSquareDisplay({
                        customSongName: square.customSongName,
                        customArtistName: square.customArtistName,
                        songName: square.songName,
                        artistName: square.artistName,
                        youtubeMusic: square.youtubeMusic === true,
                        youtubeRawTitle: square.youtubeRawTitle,
                        catalogDisplayVerified: square.catalogDisplayVerified === true,
                        isFreeSpace: isFree,
                      });
                      const cellTitle = `${cellVis.title}${cellVis.artist ? ` — ${cellVis.artist}` : ''}`;

                      return (
                        <div
                          key={`${card.cardId || cardIdx}-${square.position}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: bgColor,
                            border: `2px solid ${borderColor}`,
                            borderRadius: '8px',
                            padding: '4px',
                            fontSize: cellFont,
                            fontWeight: isMarked ? 700 : 400,
                            color: textColor,
                            textAlign: 'center',
                            lineHeight: 1.1,
                            overflow: 'hidden'
                          }}
                          title={`${cellTitle}\nStatus: ${statusText}`}
                          onMouseEnter={(e) => titlePop.show(e, cellVis.title, cellVis.artist)}
                          onMouseLeave={titlePop.hide}
                        >
                          {icon && <span style={{ marginRight: 2 }}>{icon}</span>}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {(() => {
                              const label = cellVis.title;
                              return label.length > labelMax ? label.substring(0, labelMax) + '...' : label;
                            })()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  useEffect(() => {
    if (!playerCardsFullscreen) {
      setPlayerCardsMaximized(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlayerCardsFullscreen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [playerCardsFullscreen]);

  useEffect(() => {
    if (!showBingoPoolModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowBingoPoolModal(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [showBingoPoolModal]);

  const openPlayerCardsModal = () => {
    setPlayerCardsMaximized(false);
    setPlayerCardsFullscreen(true);
  };

  const openPlayerCardsFullscreen = () => {
    setPlayerCardsMaximized(true);
    setPlayerCardsFullscreen(true);
  };

  const closePlayerCardsOverlay = () => {
    setPlayerCardsFullscreen(false);
    setPlayerCardsMaximized(false);
  };

  const resetDisplayLetters = () => {
    if (!socket || !roomId) return;
    socket.emit('display-reset-letters', { roomId });
    showToast('Resetting letters on public display...', 'info');
    addLog('Display letters reset', 'info');
  };

  const hostActivePatternLabel = useCallback(() => {
    const round = currentRoundIndex >= 0 ? eventRounds[currentRoundIndex] : null;
    const ladder =
      ladderIsActiveClient(livePatternPrizeLadder)
        ? livePatternPrizeLadder
        : ladderIsActiveClient(round?.patternPrizeLadder)
          ? round?.patternPrizeLadder
          : null;
    const openSummary = openStagesSummary(ladder);
    if (openSummary) return openSummary;
    return getPatternHintLabel(pattern, {
      linesRequired,
      patternComposite,
      customPatternName:
        customPatternDisplayNameForEmit(
          customMask.length ? customMask : customPattern,
          selectedCustomPattern,
          savedCustomPatterns,
          round?.customPatternName,
        ) || selectedCustomPattern?.name || round?.customPatternName || undefined,
      customMatchAnywhere,
    });
  }, [
    pattern,
    linesRequired,
    patternComposite,
    customMask,
    customPattern,
    selectedCustomPattern,
    savedCustomPatterns,
    customMatchAnywhere,
    currentRoundIndex,
    eventRounds,
    livePatternPrizeLadder,
  ]);

  const patchActiveRoundBingo = useCallback(
    (
      patch: Partial<
        Pick<
          EventRound,
          | 'bingoPattern'
          | 'customPatternMask'
          | 'customPatternName'
          | 'patternComposite'
          | 'freeSpaceEnabled'
          | 'linesRequired'
          | 'customMatchReverse'
          | 'customMatchAllowRotation'
          | 'customMatchAllowMirror'
          | 'customMatchAnywhere'
        >
      >,
    ) => {
      const idx = currentRoundIndexRef.current;
      if (idx < 0) return;
      setEventRounds((prev) => {
        if (idx >= prev.length) return prev;
        const r = prev[idx];
        let updated: EventRound = { ...r, ...patch };
        if (patch.bingoPattern != null && patch.bingoPattern !== 'custom' && patch.bingoPattern !== 'composite') {
          updated = {
            ...updated,
            customPatternMask: undefined,
            customPatternName: undefined,
            patternComposite: undefined,
          };
        }
        if (patch.bingoPattern != null && patch.bingoPattern !== 'line') {
          updated = { ...updated, linesRequired: undefined };
        }
        if (patch.bingoPattern != null && patch.bingoPattern !== 'custom') {
          updated = {
            ...updated,
            customMatchReverse: undefined,
            customMatchAllowRotation: undefined,
            customMatchAllowMirror: undefined,
            customMatchAnywhere: undefined,
            customPatternName: undefined,
          };
        }
        if (patch.bingoPattern === 'custom') {
          updated = { ...updated, patternComposite: undefined };
        }
        if (patch.bingoPattern === 'composite') {
          updated = { ...updated, customPatternMask: undefined, customPatternName: undefined };
          if (!updated.patternComposite) {
            const d = normalizePatternComposite(DEFAULT_COMPOSITE_SPEC);
            if (d) updated = { ...updated, patternComposite: d };
          }
        }
        const next = [...prev];
        next[idx] = updated;
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [roomId],
  );

  const applyRoundBingoToHost = useCallback(
    (round: EventRound, options?: { restorePlaybackFromSnapshot?: boolean }) => {
      const restorePlayback = options?.restorePlaybackFromSnapshot === true;
      let p = round.bingoPattern ?? 'line';
      let mask =
        p === 'custom' && round.customPatternMask && round.customPatternMask.length > 0
          ? round.customPatternMask
          : [];

      if (p === 'custom' && mask.length === 0) {
        p = 'line';
        mask = [];
      }

      let compositeSpec: PatternCompositeSpec | null = null;
      if (p === 'composite') {
        compositeSpec =
          normalizePatternComposite(round.patternComposite) ??
          normalizePatternComposite(DEFAULT_COMPOSITE_SPEC);
        if (!compositeSpec) p = 'line';
      }

      setPattern(p);
      setCustomPattern(mask);
      setCustomMask(mask);
      setLinesRequired(normalizeLinesRequired(round.linesRequired ?? 1));

      let matchedSaved: SavedCustomPattern | undefined;

      if (p === 'composite' && compositeSpec) {
        setPatternComposite(compositeSpec);
        setSelectedCustomPattern(null);
        setCustomMatchReverse(false);
        setCustomMatchAllowRotation(false);
        setCustomMatchAllowMirror(false);
        setCustomMatchAnywhere(false);
      } else if (p === 'custom' && mask.length > 0) {
        const norm = (arr: string[]) => [...arr].sort().join(',');
        const key = norm(mask);
        matchedSaved = savedCustomPatterns.find((sp) => norm(sp.positions) === key);
        setSelectedCustomPattern(matchedSaved ?? null);
        const rev = !!(round.customMatchReverse ?? matchedSaved?.matchReverse);
        const rot = !!(round.customMatchAllowRotation ?? matchedSaved?.matchAllowRotation);
        const mir = !!(round.customMatchAllowMirror ?? matchedSaved?.matchAllowMirror);
        const anyw = !!(round.customMatchAnywhere ?? matchedSaved?.matchAnywhere);
        setCustomMatchReverse(rev);
        setCustomMatchAllowRotation(rot);
        setCustomMatchAllowMirror(mir);
        setCustomMatchAnywhere(anyw);
      } else {
        setSelectedCustomPattern(null);
        setCustomMatchReverse(false);
        setCustomMatchAllowRotation(false);
        setCustomMatchAllowMirror(false);
        setCustomMatchAnywhere(false);
      }

      if (round.freeSpaceEnabled !== undefined) {
        setFreeSpaceEnabled(round.freeSpaceEnabled);
        try {
          localStorage.setItem('bingo-free-space', round.freeSpaceEnabled ? '1' : '0');
        } catch {
          /* ignore */
        }
      }

      if (restorePlayback && round.savedMixSnapshot) {
        const snap = round.savedMixSnapshot;
        const sl = snap.snippetLength;
        if (typeof sl === 'number' && Number.isFinite(sl) && sl > 0 && sl <= 120) {
          setSnippetLength(sl);
          try {
            localStorage.setItem('game-snippet-length', String(sl));
          } catch {
            /* ignore */
          }
        }
        const rs = snap.randomStarts;
        if (rs === 'none' || rs === 'early' || rs === 'random') {
          setRandomStarts(rs);
          try {
            localStorage.setItem('game-random-starts', rs);
          } catch {
            /* ignore */
          }
        }
      }

      if (socket && roomId) {
        if (p === 'composite' && compositeSpec) {
          socket.emit('set-pattern', { roomId, pattern: 'composite', patternComposite: compositeSpec });
        } else if (p === 'custom' && mask.length > 0) {
          socket.emit('set-pattern', {
            roomId,
            pattern: 'custom',
            customMask: mask,
            customMatchReverse: !!(round.customMatchReverse ?? matchedSaved?.matchReverse),
            customMatchAllowRotation: !!(round.customMatchAllowRotation ?? matchedSaved?.matchAllowRotation),
            customMatchAllowMirror: !!(round.customMatchAllowMirror ?? matchedSaved?.matchAllowMirror),
            customMatchAnywhere: !!(round.customMatchAnywhere ?? matchedSaved?.matchAnywhere),
            customPatternName:
              customPatternDisplayNameForEmit(mask, matchedSaved ?? null, savedCustomPatterns) ?? '',
          });
        } else if (p === 'line') {
          socket.emit('set-pattern', {
            roomId,
            pattern: 'line',
            linesRequired: normalizeLinesRequired(round.linesRequired ?? 1),
          });
        } else {
          socket.emit('set-pattern', { roomId, pattern: p });
        }
      }
    },
    [socket, roomId, savedCustomPatterns],
  );

  useEffect(() => {
    if (currentRoundIndex < 0) return;
    const r = eventRoundsRef.current[currentRoundIndex];
    if (!r) return;
    applyRoundBingoToHost(r, { restorePlaybackFromSnapshot: true });
  }, [currentRoundIndex, applyRoundBingoToHost]);

  // Round management functions



  const resetEvent = () => {
    if (
      window.confirm(
        'Reset entire event?\n\n' +
          '• Ends the game if playing\n' +
          '• Clears mix selection & finalized pool in this tab\n' +
          '• Clears Leftovers (night-wide unplayed recap)\n' +
          '• Clears audience song requests\n' +
          '• Rounds with a valid Save round snapshot keep playlists + snapshot\n' +
          '• All other rounds: buckets emptied (draft prep discarded)\n' +
          '• Every round returns to unplanned\n\n' +
          'This cannot be undone. Continue?',
      )
    ) {
      // End current game if running
      if (gameState === 'playing') {
        endGame();
      }

      const resetRounds: EventRound[] = eventRounds.map((round) => {
        if (eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled)) {
          const snapLen = round.savedMixSnapshot!.songs.length;
          const kept = (round.playlistIds || [])
            .map((id, i) => ({
              id: String(id),
              name: String(round.playlistNames?.[i] ?? ''),
            }))
            .filter((p) => !isMetaPlaylistId(p.id));
          const { playRecap: _dropRecap, ...withoutRecap } = round;
          return {
            ...withoutRecap,
            playlistIds: kept.map((p) => p.id),
            playlistNames: kept.map((p) => p.name),
            status: 'unplanned' as const,
            startedAt: undefined,
            completedAt: undefined,
            songCount: snapLen,
            playRecap: undefined,
          };
        }
        return {
          id: round.id,
          name: round.name,
          playlistIds: [],
          playlistNames: [],
          songCount: 0,
          status: 'unplanned' as const,
          bingoPattern: round.bingoPattern ?? 'line',
          startedAt: undefined,
          completedAt: undefined,
        };
      });

      // Update rounds and reset current round index
      setEventRounds(resetRounds);
      setCurrentRoundIndex(-1);
      setPlayedInOrder([]);
      setRoundWinners([]);
      setRoundComplete(null);
      setSongRequests([]);
      socket?.emit('clear-song-requests', { roomId });

      // Save to localStorage
      if (roomId) {
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(resetRounds));
      }

      // Clear selected playlists and reset game state
      setSelectedPlaylists([]);
      setSelectedCatalogPlaylists([]);
      clearPrepMixPlaybackState();
      setSongList([]);
      invalidateSetlistBuildCache();
      setGameState('waiting');

      addLog('Event reset — leftovers and requests cleared; saved-round snapshots kept; unsaved buckets cleared', 'info');
    }
  };

  /** Browser-only: wipe `event-rounds-<roomId>` and UI prep state for a clean save/load test (snapshots + buckets). */
  const clearRoomRoundPrepStorage = () => {
    if (!roomId) return;
    if (
      !window.confirm(
        'Clear ALL saved round prep for THIS ROOM on THIS browser?\n\n' +
          '• Deletes localStorage event-rounds (round buckets + Save-round snapshots)\n' +
          '• Clears cloud-sync marker so the next load can restore from your Tempo account if you’re signed in\n' +
          '• Leaves one empty Round 1\n' +
          '• Clears mix selection & finalized pool in this tab\n' +
          '• Ends the live game if playing\n\n' +
          'Does not remove playlists from Spotify/YouTube. Cannot be undone.',
      )
    ) {
      return;
    }

    if (gameState === 'playing') {
      endGame();
    }

    try {
      localStorage.removeItem(`event-rounds-${roomId}`);
      clearPrepCloudAck(roomId);
    } catch {
      /* ignore */
    }

    const fresh: EventRound[] = [
      {
        id: `round-${Date.now()}`,
        name: 'Round 1',
        playlistIds: [],
        playlistNames: [],
        songCount: 0,
        status: 'unplanned',
        bingoPattern: 'line',
      },
    ];
    setEventRounds(fresh);
    setCurrentRoundIndex(-1);
    setSelectedPlaylists([]);
    setSelectedCatalogPlaylists([]);
    clearPrepMixPlaybackState();
    setSongList([]);
    invalidateSetlistBuildCache();
    setGameState('waiting');
    setCurrentSong(null);
    setWinners([]);
    setRoundComplete(null);
    setRoundWinners([]);
    showToast('Prep cache cleared — fresh Round 1 (this browser)', 'success');
    addLog('Cleared room round prep storage (localStorage + UI)', 'info');
  };

  const updatePattern = (next: BingoPattern) => {
    if (next === 'composite') {
      const spec = normalizePatternComposite(patternComposite) ?? normalizePatternComposite(DEFAULT_COMPOSITE_SPEC);
      if (!spec) return;
      setPatternComposite(spec);
      setPattern('composite');
      setSelectedCustomPattern(null);
      setCustomPattern([]);
      setCustomMask([]);
      setCustomMatchReverse(false);
      setCustomMatchAllowRotation(false);
      setCustomMatchAllowMirror(false);
      setCustomMatchAnywhere(false);
      patchActiveRoundBingo({
        bingoPattern: 'composite',
        patternComposite: spec,
        customPatternMask: undefined,
      });
      if (socket && roomId) {
        socket.emit('set-pattern', { roomId, pattern: 'composite', patternComposite: spec });
        addLog(`Pattern set to Combined (${spec.op.toUpperCase()})`, 'info');
      }
      return;
    }

    setPattern(next);
    if (next !== 'custom') {
      setSelectedCustomPattern(null);
      setCustomPattern([]);
      setCustomMask([]);
      setCustomMatchReverse(false);
      setCustomMatchAllowRotation(false);
      setCustomMatchAllowMirror(false);
      setCustomMatchAnywhere(false);
    }
    patchActiveRoundBingo({
      bingoPattern: next,
      ...(next !== 'custom' ? { customPatternMask: undefined } : {}),
      patternComposite: undefined,
      ...(next === 'line' ? { linesRequired: normalizeLinesRequired(linesRequired) } : {}),
      ...(next === 'custom'
        ? {
            customMatchReverse,
            customMatchAllowRotation,
            customMatchAllowMirror,
            customMatchAnywhere,
          }
        : {}),
    });
    if (socket && roomId) {
      socket.emit('set-pattern', {
        roomId,
        pattern: next,
        customMask: next === 'custom' ? customMask : undefined,
        ...(next === 'line' ? { linesRequired: normalizeLinesRequired(linesRequired) } : {}),
        ...(next === 'custom'
          ? {
              customMatchReverse,
              customMatchAllowRotation,
              customMatchAllowMirror,
              customMatchAnywhere,
              customPatternName:
                customPatternDisplayNameForEmit(customMask, selectedCustomPattern, savedCustomPatterns) ?? '',
            }
          : {}),
      });
      addLog(`Pattern set to ${next}`, 'info');
    }
  };

  const handleCustomPatternSelect = (customPatternObj: SavedCustomPattern) => {
    setSelectedCustomPattern(customPatternObj);
    setPattern('custom');
    setCustomPattern(customPatternObj.positions);
    setCustomMask(customPatternObj.positions);
    const rev = customPatternObj.matchReverse === true;
    const rot = customPatternObj.matchAllowRotation === true;
    const mir = customPatternObj.matchAllowMirror === true;
    const anyw = customPatternObj.matchAnywhere === true;
    setCustomMatchReverse(rev);
    setCustomMatchAllowRotation(rot);
    setCustomMatchAllowMirror(mir);
    setCustomMatchAnywhere(anyw);
    const customName =
      customPatternDisplayNameForEmit(
        customPatternObj.positions,
        customPatternObj,
        savedCustomPatterns,
      ) || customPatternObj.name || 'Custom shape';
    patchActiveRoundBingo({
      bingoPattern: 'custom',
      customPatternMask: customPatternObj.positions,
      customPatternName: customName,
      patternComposite: undefined,
      customMatchReverse: rev,
      customMatchAllowRotation: rot,
      customMatchAllowMirror: mir,
      customMatchAnywhere: anyw,
    });
    if (socket && roomId) {
      socket.emit('set-pattern', {
        roomId,
        pattern: 'custom',
        customMask: customPatternObj.positions,
        customMatchReverse: rev,
        customMatchAllowRotation: rot,
        customMatchAllowMirror: mir,
        customMatchAnywhere: anyw,
        customPatternName: customName,
      });
      addLog(`Custom pattern set to ${customName}`, 'info');
    }
  };

  const handleNewCustomPattern = useCallback((roundIndex: number) => {
    compositeEditRoundIndexRef.current = roundIndex;
    setEditingCustomPatternInitial(null);
    setShowCustomPatternModal(true);
  }, []);

  const handleEditCustomPattern = useCallback((roundIndex: number, pattern: SavedCustomPattern) => {
    compositeEditRoundIndexRef.current = roundIndex;
    setEditingCustomPatternInitial({
      id: pattern.id,
      name: pattern.name,
      positions: [...pattern.positions],
      ...(pattern.matchReverse === true ? { matchReverse: true as const } : {}),
      ...(pattern.matchAllowRotation === true ? { matchAllowRotation: true as const } : {}),
      ...(pattern.matchAllowMirror === true ? { matchAllowMirror: true as const } : {}),
      ...(pattern.matchAnywhere === true ? { matchAnywhere: true as const } : {}),
    });
    setShowCustomPatternModal(true);
  }, []);

  const closeCustomPatternModal = useCallback(() => {
    setShowCustomPatternModal(false);
    setEditingCustomPatternInitial(null);
  }, []);

  const handleSaveCustomPattern = (patternData: CustomPatternSavePayload, mode: CustomPatternSaveMode) => {
    const overwriteId =
      mode === 'update' && editingCustomPatternInitial?.id
        ? editingCustomPatternInitial.id
        : null;
    const savedPattern = overwriteId
      ? updateCustomPattern(overwriteId, patternData)
      : saveCustomPattern(patternData);
    if (!savedPattern) {
      hostNotice(overwriteId ? 'Could not update that saved shape.' : 'Could not save pattern.');
      return;
    }
    setSavedCustomPatterns(getSavedCustomPatterns());
    void pushOrgSharedHostAssets({ mode: 'merge' });
    const idx = compositeEditRoundIndexRef.current;
    const rev = savedPattern.matchReverse === true;
    const rot = savedPattern.matchAllowRotation === true;
    const mir = savedPattern.matchAllowMirror === true;
    const anyw = savedPattern.matchAnywhere === true;
    const customName =
      customPatternDisplayNameForEmit(
        savedPattern.positions,
        savedPattern,
        getSavedCustomPatterns(),
      ) || savedPattern.name || 'Custom shape';
    handleUpdateRoundBingoFields(idx, {
      bingoPattern: 'custom',
      customPatternMask: [...savedPattern.positions],
      customPatternName: customName,
      patternComposite: undefined,
      customMatchReverse: rev,
      customMatchAllowRotation: rot,
      customMatchAllowMirror: mir,
      customMatchAnywhere: anyw,
    });
    if (idx === currentRoundIndexRef.current) {
      setSelectedCustomPattern(savedPattern);
      setPattern('custom');
      setCustomPattern(savedPattern.positions);
      setCustomMask(savedPattern.positions);
      setCustomMatchReverse(rev);
      setCustomMatchAllowRotation(rot);
      setCustomMatchAllowMirror(mir);
      setCustomMatchAnywhere(anyw);
      if (socket && roomId) {
        socket.emit('set-pattern', {
          roomId,
          pattern: 'custom',
          customMask: savedPattern.positions,
          customMatchReverse: rev,
          customMatchAllowRotation: rot,
          customMatchAllowMirror: mir,
          customMatchAnywhere: anyw,
          customPatternName: customName,
        });
      }
      addLog(
        overwriteId
          ? `Custom pattern updated: ${savedPattern.name}`
          : `Custom pattern set to ${savedPattern.name}`,
        'info',
      );
    }
    closeCustomPatternModal();
  };

  const handleEditSongAlias = (song: { id: string; title: string; artist: string }) => {
    setEditingSong(song);
    setShowSongTitleModal(true);
  };

  const handleSaveSongAlias = (songId: string, title: string, artist: string) => {
    if (socket && roomId) {
      socket.emit('set-song-alias', { roomId, songId, title, artist });
    }
  };

  const handleClearSongAlias = (songId: string) => {
    if (socket && roomId) {
      socket.emit('clear-song-alias', { roomId, songId });
    }
  };

  const playbackSettingsSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (playbackSettingsSyncTimerRef.current) {
        clearTimeout(playbackSettingsSyncTimerRef.current);
        playbackSettingsSyncTimerRef.current = null;
      }
    };
  }, []);

  const syncLivePlaybackSettingsToServer = useCallback(
    (patch: { snippetLength?: number; randomStarts?: 'none' | 'early' | 'random' }) => {
      if (!socket || !roomId) return;
      const gs = gameStateRef.current;
      if (gs !== 'playing') return;
      try {
        socket.emit('set-playback-settings', { roomId, ...patch });
      } catch {
        /* ignore */
      }
    },
    [socket, roomId],
  );

  const handleSnippetLengthChange = useCallback(
    (seconds: number) => {
      const n = Math.min(120, Math.max(5, Math.round(seconds)));
      setSnippetLength(n);
      if (playbackSettingsSyncTimerRef.current) {
        clearTimeout(playbackSettingsSyncTimerRef.current);
      }
      playbackSettingsSyncTimerRef.current = setTimeout(() => {
        playbackSettingsSyncTimerRef.current = null;
        syncLivePlaybackSettingsToServer({ snippetLength: n });
      }, 200);
    },
    [syncLivePlaybackSettingsToServer],
  );

  const handleRandomStartsChange = useCallback(
    (mode: 'none' | 'early' | 'random') => {
      setRandomStarts(mode);
      syncLivePlaybackSettingsToServer({ randomStarts: mode });
    },
    [syncLivePlaybackSettingsToServer],
  );

  const getDisplaySongTitle = (songId: string, originalTitle: string) =>
    displayTitleForSong(songId, originalTitle, songAliases);

  const getDisplaySongArtist = (songId: string, originalArtist: string) =>
    displayArtistForSong(songId, originalArtist, songAliases);

  const playSong = async (song: Song) => {
    if (!socket) {
      console.error('Socket not connected');
      return;
    }

    try {
      // If we're already playing this song, justResume
      if (isPlaying && currentSong?.id === song.id) {
        socket.emit('resume-song', { roomId });
        setIsPlaying(true);
        setPlaybackState(prev => ({ ...prev, isPlaying: true }));
        console.log('Resumed song via socket');
      } else {
        // Check if we were paused by the interface and need toResume from exact position
        if (isPausedByInterface && currentSong?.id === song.id) {
          console.log(`??? Resuming from exact pause position: ${pausePosition}ms`);
          socket.emit('resume-song', { 
            roomId, 
            resumePosition: pausePosition 
          });
          setIsPlaying(true);
          setPlaybackState(prev => ({ 
            ...prev, 
            isPlaying: true,
            currentTime: pausePosition 
          }));
          setIsPausedByInterface(false);
        } else {
          // For new songs or external changes, justResume normally
          socket.emit('resume-song', { roomId });
          setIsPlaying(true);
          setPlaybackState(prev => ({ ...prev, isPlaying: true }));
          console.log('Started/resumed song via socket');
        }
      }
    } catch (error) {
      console.error('Error playing song:', error);
    }
  };

  const pauseSong = async () => {
    try {
      if (socket) {
        if (isPlaying) {
          // Pause the song
          setPausePosition(playbackState.currentTime);
          setIsPausedByInterface(true);
          
          socket.emit('pause-song', { roomId });
          setIsPlaying(false);
          setPlaybackState(prev => ({ ...prev, isPlaying: false }));
          console.log(`?? Paused song at position: ${playbackState.currentTime}ms`);
        } else {
          // Resume the song
          if (isPausedByInterface && currentSong) {
            console.log(`?? Resuming from exact pause position: ${pausePosition}ms`);
            socket.emit('resume-song', { 
              roomId, 
              resumePosition: pausePosition 
            });
            setIsPlaying(true);
            setPlaybackState(prev => ({ 
              ...prev, 
              isPlaying: true,
              currentTime: pausePosition 
            }));
            setIsPausedByInterface(false);
          } else {
            // Resume normally
            socket.emit('resume-song', { roomId });
            setIsPlaying(true);
            setPlaybackState(prev => ({ ...prev, isPlaying: true }));
            console.log('?? Resumed song');
          }
        }
      }
    } catch (error) {
      console.error('Error pausing/resuming song:', error);
    }
  };

  const skipSong = async () => {
    try {
      if (socket) {
        socket.emit('skip-song', { roomId });
        setCanUndoSkip(true);
        window.setTimeout(() => setCanUndoSkip(false), 15000);
        console.log('Skipped to next track via socket');
      }
    } catch (error) {
      console.error('Error skipping song:', error);
    }
  };

  const undoLastSkip = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('undo-skip-song', { roomId });
  }, [socket, roomId]);

  const replayCurrentClip = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('replay-current-snippet', { roomId });
  }, [socket, roomId]);

  const markCurrentSongPlayed = useCallback(() => {
    if (!socket || !roomId || !currentSong?.id) return;
    setMarkPlayedBusy(true);
    socket.emit('mark-current-song-played', { roomId });
  }, [socket, roomId, currentSong?.id]);

  const openBingoVerification = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    bingoVerificationModalRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    playHostAlertSound();
  }, []);

  const bingoVerificationCount = pendingVerification ? 1 + bingoVerificationBehindCount : 0;


  // Host alert sound for bingo calls
  const playHostAlertSound = () => {
    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      // Urgent attention-getting sound
      const playNote = (freq: number, startTime: number, duration: number) => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.connect(gain);
        gain.connect(audioContext.destination);
        
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.4, startTime);
        gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
        
        osc.start(startTime);
        osc.stop(startTime + duration);
      };
      
      const now = audioContext.currentTime;
      // Attention-getting pattern
      playNote(800, now, 0.15);
      playNote(1000, now + 0.2, 0.15);
      playNote(800, now + 0.4, 0.15);
    } catch (error) {
      console.log('Audio not supported');
    }
  };

  const handleVerifyBingo = (approved: boolean, reason?: string) => {
    if (!pendingVerification) {
      console.error('No pending verification to process');
      addLog('Error: No bingo verification pending', 'error');
      return;
    }
    
    if (!socket) {
      console.error('Socket not connected');
      addLog('Error: Connection lost - please refresh page', 'error');
      return;
    }
    
    console.log(`Sending verification: ${approved ? 'APPROVED' : 'REJECTED'} for ${pendingVerification.playerName}`);
    addLog(`${approved ? 'Approving' : 'Rejecting'} ${pendingVerification.playerName}'s bingo`, 'info');
    
    setIsProcessingVerification(true);
    
    if (verificationTimeoutRef.current) {
      clearTimeout(verificationTimeoutRef.current);
      verificationTimeoutRef.current = null;
    }
    socket.emit('verify-bingo', {
      roomId,
      playerId: pendingVerification.playerId,
      playerName: pendingVerification.playerName,
      approved,
      reason: reason || (approved ? 'Valid pattern' : 'Invalid pattern')
    });
    verificationTimeoutRef.current = setTimeout(() => {
      verificationTimeoutRef.current = null;
      addLog('Verification still waiting — claim left on screen', 'warn');
      showToast(
        'Still waiting for the server. This bingo claim stays up until you approve or reject it.',
        'warn',
      );
      setIsProcessingVerification(false);
    }, 15000);
  };

  // Removed handleContinueOrEnd - games now end automatically on first verified bingo

  // NEW: Multi-round system handlers
  const handleStartNextRound = () => {
    if (!socket || !roomId) {
      console.error('?? Cannot start next round: socket or roomId missing', { socket: !!socket, roomId });
      addLog('Error: Cannot start next round - connection issue', 'error');
      return;
    }
    
    const confirmed = window.confirm(
      'Start next round with fresh setup?\n\n' +
      'This will:\n' +
      '• Keep all players connected\n' +
      '• Keep Spotify connection\n' +
      '• Reset to setup screen for new playlists/pattern\n' +
      '• Clear all bingo cards\n\n' +
      'Click OK to proceed.'
    );
    
    if (confirmed) {
      console.log('?? Starting next round with full reset for room:', roomId);
      try {
        socket.emit('start-next-round', { roomId, fullReset: true });
        addLog(`Starting fresh round setup...`, 'info');
        // Optimistically close modal (will be confirmed by next-round-reset event)
        setRoundComplete(null);
      } catch (error) {
        console.error('? Error starting next round:', error);
        addLog('Error starting next round - please try again', 'error');
      }
    }
  };

  const handleEndGameSession = () => {
    if (!socket) return;
    
    const confirmed = window.confirm(
      'Are you sure you want to end the entire game session?\n\n' +
      'This will permanently end the game for all players.'
    );
    
    if (confirmed) {
      console.log('Ending game session...');
      socket.emit('end-game-session', { roomId });
      addLog('Ending game session', 'info');
    }
  };

  /** Close round-complete celebration and reveal Tonight's winners on the projector. */
  const revealWinnersBoardAfterRound = useCallback(() => {
    if (!socket || !roomId) return;
    setShowNightBoard(true);
    socket.emit('reveal-winners-board', { roomId });
  }, [socket, roomId]);

  /**
   * After a round is stamped with playRecap: show the played list and, when Spotify is
   * connected, auto-create a permanent "GOT — Played …" playlist in call order.
   */
  const ensurePlayedPlaylistForRound = useCallback(
    async (roundIndex: number) => {
      if (roundIndex < 0) return;
      // Let setEventRounds commit so eventRoundsRef has the stamped playRecap.
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      });

      const round = eventRoundsRef.current[roundIndex];
      if (!round) return;

      const songs =
        round.playRecap?.playedSongs && round.playRecap.playedSongs.length > 0
          ? round.playRecap.playedSongs
          : playedInOrderRef.current.map((s) => ({
              id: s.id,
              name: s.name,
              artist: s.artist,
            }));

      if (round.playRecap?.spotifyPlayedPlaylistUrl || round.playRecap?.spotifyPlayedPlaylistId) {
        const url =
          round.playRecap.spotifyPlayedPlaylistUrl ||
          `https://open.spotify.com/playlist/${round.playRecap.spotifyPlayedPlaylistId}`;
        setRoundPlayedPlaylistUi({
          creating: false,
          count: songs.length,
          playlistUrl: url,
          playlistName: round.playRecap.spotifyPlayedPlaylistName,
        });
        return;
      }

      if (songs.length === 0) {
        setRoundPlayedPlaylistUi({
          creating: false,
          count: 0,
          skippedReason: 'No songs were recorded as played this round.',
        });
        return;
      }

      const spotifyIds = Array.from(
        new Set(songs.map((s) => s.id).filter((id) => isLikelySpotifyTrackId(id))),
      );

      const autoSpotify = autoCreatePlayedSpotifyPlaylistRef.current;
      setRoundPlayedPlaylistUi({
        creating: false,
        count: songs.length,
        skippedReason:
          spotifyIds.length === 0
            ? 'Played list saved. Spotify playlist skipped (no Spotify track ids — e.g. YouTube/Apple night).'
            : !autoSpotify
              ? 'Played list saved. Auto Spotify playlist is off — turn it on in Settings, or use Round call order → Spotify.'
              : !readHostSpotifyWebEnabled() || !isSpotifyConnectedRef.current
                ? 'Played list saved. Connect Spotify to auto-create a playlist.'
                : undefined,
      });

      if (spotifyIds.length === 0) return;
      if (!autoSpotify) return;
      if (!readHostSpotifyWebEnabled() || !isSpotifyConnectedRef.current) return;
      if (playedPlaylistInFlightRef.current.has(roundIndex)) return;
      playedPlaylistInFlightRef.current.add(roundIndex);

      setRoundPlayedPlaylistUi({
        creating: true,
        count: songs.length,
      });

      const playlistName = `Played — ${round.name || `Round ${roundIndex + 1}`} — ${roomId || 'room'}`;
      try {
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/create-output-playlist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: playlistName,
            trackIds: spotifyIds,
            description: `Songs played in call order — ${round.name || `Round ${roundIndex + 1}`} — Room ${roomId}`,
          }),
        });
        const data = await response.json();
        if (!response.ok || !data?.success) {
          throw new Error(data?.error || data?.message || 'Failed to create played playlist');
        }
        const playlistUrl =
          typeof data.playlistUrl === 'string' && data.playlistUrl
            ? data.playlistUrl
            : `https://open.spotify.com/playlist/${data.playlistId}`;
        setEventRounds((prev) => {
          if (roundIndex < 0 || roundIndex >= prev.length) return prev;
          const next = [...prev];
          const r = next[roundIndex];
          const baseRecap = r.playRecap ?? {
            playedSongIds: songs.map((s) => s.id),
            playedSongs: songs,
            leftoverSongs: [],
          };
          next[roundIndex] = {
            ...r,
            playRecap: {
              ...baseRecap,
              spotifyPlayedPlaylistId: data.playlistId,
              spotifyPlayedPlaylistName: data.playlistName || playlistName,
              spotifyPlayedPlaylistUrl: playlistUrl,
            },
          };
          try {
            if (roomId) localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        });
        setRoundPlayedPlaylistUi({
          creating: false,
          count: songs.length,
          playlistUrl,
          playlistName: data.playlistName || playlistName,
        });
        addLog(
          `Created Spotify playlist of ${spotifyIds.length} played song${spotifyIds.length === 1 ? '' : 's'}: ${data.playlistName || playlistName}`,
          'info',
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        setRoundPlayedPlaylistUi({
          creating: false,
          count: songs.length,
          error: message,
        });
        addLog(`Could not create played playlist: ${message}`, 'warn');
      } finally {
        playedPlaylistInFlightRef.current.delete(roundIndex);
      }
    },
    [roomId, addLog],
  );
  ensurePlayedPlaylistForRoundRef.current = ensurePlayedPlaylistForRound;

  /** Resolve full #1–N call order for a round (saved playOrder preferred, else live finalized list). */
  const resolveRoundCallOrderSongs = useCallback(
    (round: EventRound | null | undefined): Array<{ id: string; name: string; artist: string }> => {
      if (!round) return [];
      const snap = round.savedMixSnapshot;
      if (snap?.songs?.length) {
        return playbackOrderForSnapshot(snap).map((s) => ({
          id: String(s.id || ''),
          name: s.name || '',
          artist: s.artist || '',
        }));
      }
      const live = finalizedOrderRef.current;
      if (live && live.length > 0) {
        return live.map((s) => ({
          id: String(s.id || ''),
          name: s.name || '',
          artist: s.artist || '',
        }));
      }
      return [];
    },
    [],
  );

  /**
   * Create a Spotify playlist of the round's full call/play order (#1–N), not just songs that played.
   * Opt-in (button) — played-only export remains the automatic round-end path.
   */
  const createRoundCallOrderSpotifyPlaylist = useCallback(
    async (roundIndex: number) => {
      if (roundIndex < 0) return;
      const round = eventRoundsRef.current[roundIndex];
      if (!round) {
        showToast('No round selected.', 'warn');
        return;
      }

      if (round.playRecap?.spotifyCallOrderPlaylistUrl || round.playRecap?.spotifyCallOrderPlaylistId) {
        const url =
          round.playRecap.spotifyCallOrderPlaylistUrl ||
          `https://open.spotify.com/playlist/${round.playRecap.spotifyCallOrderPlaylistId}`;
        setRoundCallOrderPlaylistUi({
          creating: false,
          count: resolveRoundCallOrderSongs(round).length,
          playlistUrl: url,
          playlistName: round.playRecap.spotifyCallOrderPlaylistName,
        });
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }

      const songs = resolveRoundCallOrderSongs(round);
      if (songs.length === 0) {
        hostNotice(
          'No call-order songs for this round yet. Save the round (or finalize the mix) so the #1–N list is locked, then try again.',
        );
        return;
      }

      const spotifyIds = spotifyTrackIdsInPlayOrder(songs);
      if (spotifyIds.length === 0) {
        hostNotice(
          'This call order has no Spotify track ids (e.g. YouTube/Apple night). Use the call sheet PDF instead.',
        );
        return;
      }
      if (!readHostSpotifyWebEnabled() || !isSpotifyConnectedRef.current) {
        hostNotice('Connect Spotify from Connection first.');
        return;
      }
      if (callOrderPlaylistInFlightRef.current.has(roundIndex)) return;
      callOrderPlaylistInFlightRef.current.add(roundIndex);

      const defaultName = `Call order — ${round.name || `Round ${roundIndex + 1}`} — ${roomId || 'room'}`;
      const playlistName =
        prompt('Name for the full call-order Spotify playlist:', defaultName)?.trim() || '';
      if (!playlistName) {
        callOrderPlaylistInFlightRef.current.delete(roundIndex);
        return;
      }

      setRoundCallOrderPlaylistUi({ creating: true, count: spotifyIds.length });
      try {
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/create-output-playlist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: playlistName,
            trackIds: spotifyIds,
            description: `Full call order (#1–${spotifyIds.length}) — ${round.name || `Round ${roundIndex + 1}`} — Room ${roomId}`,
          }),
        });
        const data = await response.json();
        if (!response.ok || !data?.success) {
          throw new Error(data?.error || data?.message || 'Failed to create call-order playlist');
        }
        const playlistUrl =
          typeof data.playlistUrl === 'string' && data.playlistUrl
            ? data.playlistUrl
            : `https://open.spotify.com/playlist/${data.playlistId}`;
        setEventRounds((prev) => {
          if (roundIndex < 0 || roundIndex >= prev.length) return prev;
          const next = [...prev];
          const r = next[roundIndex];
          const baseRecap = r.playRecap ?? {
            playedSongIds: [],
            playedSongs: [],
            leftoverSongs: [],
          };
          next[roundIndex] = {
            ...r,
            playRecap: {
              ...baseRecap,
              spotifyCallOrderPlaylistId: data.playlistId,
              spotifyCallOrderPlaylistName: data.playlistName || playlistName,
              spotifyCallOrderPlaylistUrl: playlistUrl,
            },
          };
          try {
            if (roomId) localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        });
        setRoundCallOrderPlaylistUi({
          creating: false,
          count: spotifyIds.length,
          playlistUrl,
          playlistName: data.playlistName || playlistName,
        });
        addLog(
          `Created Spotify call-order playlist (${spotifyIds.length} songs): ${data.playlistName || playlistName}`,
          'info',
        );
        showToast(`Call order → Spotify (${spotifyIds.length} tracks)`, 'success');
        if (playlistUrl) window.open(playlistUrl, '_blank', 'noopener,noreferrer');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        setRoundCallOrderPlaylistUi({
          creating: false,
          count: spotifyIds.length,
          error: message,
        });
        addLog(`Could not create call-order playlist: ${message}`, 'warn');
        hostNotice(`Failed to create playlist: ${message}`);
      } finally {
        callOrderPlaylistInFlightRef.current.delete(roundIndex);
      }
    },
    [roomId, addLog, showToast, resolveRoundCallOrderSongs],
  );

  /** Aggregate tonight's played tracks (completed rounds + current call log) into one Spotify playlist. */
  const createTonightPlayedPlaylist = useCallback(async () => {
    const seen = new Set<string>();
    const songs: Array<{ id: string; name: string; artist: string }> = [];
    for (const round of eventRoundsRef.current) {
      const rows =
        round.playRecap?.playedSongs && round.playRecap.playedSongs.length > 0
          ? round.playRecap.playedSongs
          : (round.playRecap?.playedSongIds || []).map((id) => ({ id, name: '', artist: '' }));
      for (const row of rows) {
        if (!row?.id || seen.has(row.id)) continue;
        seen.add(row.id);
        songs.push({
          id: row.id,
          name: row.name || '',
          artist: row.artist || '',
        });
      }
    }
    for (const row of playedInOrderRef.current) {
      if (!row?.id || seen.has(row.id)) continue;
      seen.add(row.id);
      songs.push(row);
    }

    if (songs.length === 0) {
      hostNotice('No played songs recorded yet tonight.');
      return;
    }

    const spotifyIds = Array.from(
      new Set(songs.map((s) => s.id).filter((id) => isLikelySpotifyTrackId(id))),
    );
    if (spotifyIds.length === 0) {
      const lines = songs
        .map((s, i) => `${i + 1}. ${s.name || s.id}${s.artist ? ` — ${s.artist}` : ''}`)
        .join('\n');
      try {
        await navigator.clipboard.writeText(lines);
        hostNotice(
          `Saved ${songs.length} played song(s) to the clipboard (no Spotify track ids to playlist).`,
        );
      } catch {
        hostNotice(`Played tonight (${songs.length}):\n\n${lines}`);
      }
      return;
    }

    if (!readHostSpotifyWebEnabled() || !isSpotifyConnectedRef.current) {
      hostNotice('Connect Spotify from Connection first.');
      return;
    }

    const playlistName =
      prompt(
        'Name for tonight’s played playlist:',
        `Played tonight — ${roomId || 'room'} — ${new Date().toLocaleDateString()}`,
      ) || '';
    if (!playlistName.trim()) return;

    try {
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/create-output-playlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: playlistName.trim(),
          trackIds: spotifyIds,
          description: `All songs played tonight — Room ${roomId} — ${songs.length} unique calls`,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.error || data?.message || 'Failed to create playlist');
      }
      const playlistUrl =
        typeof data.playlistUrl === 'string' && data.playlistUrl
          ? data.playlistUrl
          : `https://open.spotify.com/playlist/${data.playlistId}`;
      addLog(
        `Created tonight’s played playlist: ${data.playlistName} (${spotifyIds.length} songs)`,
        'info',
      );
      hostNotice(
        `Created playlist: ${data.playlistName}\n${spotifyIds.length} Spotify tracks\n\n${playlistUrl}`,
      );
      if (playlistUrl) {
        window.open(playlistUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      addLog(`Failed to create tonight’s played playlist: ${message}`, 'error');
      hostNotice(`Failed to create playlist: ${message}`);
    }
  }, [roomId, addLog]);

  /** Close round-complete celebration without starting the next round or ending the session. */
  const dismissRoundCompleteModal = useCallback(() => {
    revealWinnersBoardAfterRound();
    setEventRounds((prev) => {
      const cur = currentRoundIndexRef.current;
      if (cur < 0 || cur >= prev.length || prev[cur].status === 'completed') return prev;
      const next = [...prev];
      next[cur] = stampRoundPlayRecap(
        { ...next[cur], status: 'completed', completedAt: Date.now() },
        playedInOrderRef.current,
        [finalizedOrderRef.current, next[cur].savedMixSnapshot?.songs],
      );
      try {
        if (roomId) localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    void ensurePlayedPlaylistForRound(currentRoundIndexRef.current);
    setRoundComplete(null);
    setGamePaused(true);
    gameStateRef.current = 'waiting';
    setGameState('waiting');
    showToast('Round marked complete — winners list is on the projector until you set the next round.', 'info');
    addLog('Round complete modal dismissed — winners board revealed', 'info');
  }, [revealWinnersBoardAfterRound, showToast, addLog, roomId, ensurePlayedPlaylistForRound]);





  const selectPlaylist = (playlist: Playlist) => {
    setSelectedPlaylists(prev => {
      const isSelected = prev.find(p => p.id === playlist.id);
      if (isSelected) {
        return prev.filter(p => p.id !== playlist.id);
      } else {
        return [...prev, playlist];
      }
    });
  };

  // Generate and shuffle song list from selected playlists. Only fetches tracks for newly selected playlists (avoids re-downloading the whole library on each click). Use { force: true } to refetch all.
  /** Night-wide Leftovers pool: every completed round's unplayed finalized-pool tracks, minus anything
   *  played anywhere tonight (including the live round). Live-updating until a round using it is finalized. */
  const leftoverPoolSongs = useMemo<Song[]>(() => {
    const playedKeys = buildPlayedAnywhereKeys(eventRounds, playedInOrder);
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const r of eventRounds) {
      for (const s of r.playRecap?.leftoverSongs ?? []) {
        if (!s?.id || isTrackPlayedAnywhere(s, playedKeys)) continue;
        const label = trackTitleArtistDedupKey(s);
        const seenKey = label ? `ta:${label}` : `id:${s.id}`;
        if (seen.has(seenKey)) continue;
        seen.add(seenKey);
        const existingOrigin =
          typeof s.originPlaylistName === 'string' ? s.originPlaylistName.trim() : '';
        const fromSource =
          typeof s.sourcePlaylistName === 'string' ? s.sourcePlaylistName.trim() : '';
        const originPlaylistName =
          existingOrigin ||
          (fromSource && fromSource !== LEFTOVERS_PLAYLIST_NAME ? fromSource : undefined);
        const priorPid = s.sourcePlaylistId != null ? String(s.sourcePlaylistId).trim() : '';
        const existingCtx =
          s.spotifyContextPlaylistId != null ? String(s.spotifyContextPlaylistId).trim() : '';
        const spotifyContextPlaylistId = /^[A-Za-z0-9]{22}$/.test(existingCtx)
          ? existingCtx
          : /^[A-Za-z0-9]{22}$/.test(priorPid) && !isMetaPlaylistId(priorPid)
            ? priorPid
            : undefined;
        out.push({
          ...s,
          ...(originPlaylistName ? { originPlaylistName } : {}),
          ...(spotifyContextPlaylistId ? { spotifyContextPlaylistId } : {}),
          sourcePlaylistId: LEFTOVERS_PLAYLIST_ID,
          sourcePlaylistName: LEFTOVERS_PLAYLIST_NAME,
        });
      }
    }
    return out;
  }, [eventRounds, playedInOrder]);
  const leftoverPoolSongsRef = useRef(leftoverPoolSongs);
  leftoverPoolSongsRef.current = leftoverPoolSongs;

  /** Virtual library row for the leftovers pool — always present (like Requests), even at 0 tracks. */
  const leftoversVirtualPlaylist = useMemo<Playlist>(
    () => ({
      id: LEFTOVERS_PLAYLIST_ID,
      name: LEFTOVERS_PLAYLIST_NAME,
      tracks: leftoverPoolSongs.length,
      description:
        'Virtual playlist — tracks from earlier rounds tonight that were never played. Updates live until you finalize a round with it.',
    }),
    [leftoverPoolSongs.length],
  );

  /** Approved requests resolve to playable Spotify tracks and form the Requests virtual playlist. */
  const requestPoolSongs = useMemo<Song[]>(() => {
    const byId = new Map<string, Song>();
    for (const request of songRequests) {
      if (request.status !== 'approved' || !request.resolvedSong?.id) continue;
      const songId = request.resolvedSong.id;
      const requester =
        typeof request.playerName === 'string' && request.playerName.trim()
          ? request.playerName.trim()
          : 'Player';
      const existing = byId.get(songId);
      if (existing) {
        const names = Array.isArray(existing.requestedByNames)
          ? existing.requestedByNames.slice()
          : existing.requestedBy
            ? [existing.requestedBy]
            : [];
        if (!names.some((n) => n.toLowerCase() === requester.toLowerCase())) names.push(requester);
        const requestedBy =
          names.length === 1
            ? names[0]
            : names.length === 2
              ? `${names[0]} & ${names[1]}`
              : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
        byId.set(songId, { ...existing, requestedBy, requestedByNames: names });
        continue;
      }
      byId.set(songId, {
        ...request.resolvedSong,
        sourcePlaylistId: REQUESTS_PLAYLIST_ID,
        sourcePlaylistName: REQUESTS_PLAYLIST_NAME,
        requestedBy: requester,
        requestedByNames: [requester],
      });
    }
    return Array.from(byId.values());
  }, [songRequests]);
  const requestPoolSongsRef = useRef(requestPoolSongs);
  requestPoolSongsRef.current = requestPoolSongs;

  const loadPeekPlaylistTracks = useCallback(
    async (playlist: Playlist, opts?: { refresh?: boolean }) => {
      const gen = ++peekTracksGenRef.current;
      const refresh = opts?.refresh === true;
      if (refresh) setPeekRefreshing(true);
      else {
        setPeekLoading(true);
        setPeekTracks([]);
        setPeekSourceNote(null);
      }
      setPeekError(null);

      const finish = (tracks: RoundPeekTrack[], note: string | null, err: string | null) => {
        if (gen !== peekTracksGenRef.current) return;
        setPeekTracks(tracks);
        setPeekSourceNote(note);
        setPeekError(err);
        setPeekLoading(false);
        setPeekRefreshing(false);
      };

      if (isLeftoversPlaylistId(playlist.id)) {
        const tracks = leftoverPoolSongsRef.current.map((s) => ({
          name: s.name || 'Untitled',
          artist: s.artist || '—',
        }));
        finish(tracks, tracks.length ? 'From completed-round leftovers' : null, null);
        return;
      }
      if (isRequestsPlaylistId(playlist.id)) {
        const tracks = requestPoolSongsRef.current.map((s) => ({
          name: s.name || 'Untitled',
          artist: s.artist || '—',
        }));
        finish(tracks, tracks.length ? 'Approved requests' : null, null);
        return;
      }

      try {
        const qs = new URLSearchParams();
        if (playlist.name) qs.set('playlistName', playlist.name);
        if (refresh) qs.set('refresh', '1');
        const q = qs.toString();
        const catalog = playlist.catalog === true;
        const yt = playlist.youtubeMusic === true;
        const apple = playlist.appleMusic === true;
        const url = yt
          ? `${API_BASE || ''}/api/youtube/music/playlist/${encodeURIComponent(playlist.id)}/items${q ? `?${q}` : ''}`
          : apple
            ? `${API_BASE || ''}/api/apple/music/playlist/${encodeURIComponent(playlist.id)}/tracks${q ? `?${q}` : ''}`
            : catalog
              ? `${API_BASE || ''}/api/spotify/catalog/playlist/${encodeURIComponent(playlist.id)}/tracks${q ? `?${q}` : ''}`
              : `${API_BASE || ''}/api/spotify/playlist-tracks/${encodeURIComponent(playlist.id)}${q ? `?${q}` : ''}`;
        const response = await hostFetch(url, { cache: 'no-store' });
        let data: {
          success?: boolean;
          tracks?: Song[];
          error?: string;
          message?: string;
          fromOrgTeammateCache?: boolean;
          fromOrgPrepSnapshot?: boolean;
          fromAdminHostCache?: boolean;
          fromAdminPrepSnapshot?: boolean;
          cacheMessage?: string;
        } = {};
        try {
          data = (await response.json()) as typeof data;
        } catch {
          finish([], null, `Failed to load tracks (${response.status}).`);
          return;
        }
        if (gen !== peekTracksGenRef.current) return;
        if (!response.ok && !data.success) {
          finish(
            [],
            null,
            data.message || data.error || `Failed to load tracks (${response.status}).`,
          );
          return;
        }
        const tracks = (Array.isArray(data.tracks) ? data.tracks : []).map((s) => ({
          name: (s?.name || '').trim() || 'Untitled',
          artist: (s?.artist || '').trim() || '—',
        }));
        let note: string | null = null;
        if (data.fromOrgPrepSnapshot || data.fromAdminPrepSnapshot) note = 'From prep snapshot';
        else if (data.fromOrgTeammateCache || data.fromAdminHostCache) note = 'From host track cache';
        else if (typeof data.cacheMessage === 'string' && data.cacheMessage.trim()) {
          note = data.cacheMessage.trim();
        } else if (refresh) {
          note = yt || apple ? 'Refreshed' : 'Refreshed from Spotify';
        }
        finish(tracks, note, null);
      } catch (e) {
        finish([], null, e instanceof Error ? e.message : 'Failed to load tracks.');
      }
    },
    [],
  );

  const handlePeekPlaylist = useCallback(
    (playlist: Playlist) => {
      setPeekPlaylist(playlist);
      void loadPeekPlaylistTracks(playlist, { refresh: false });
    },
    [loadPeekPlaylistTracks],
  );

  const requestsVirtualPlaylist = useMemo<Playlist>(
    () => ({
      id: REQUESTS_PLAYLIST_ID,
      name: REQUESTS_PLAYLIST_NAME,
      tracks: requestPoolSongs.length,
      description:
        'Virtual playlist — audience requests approved by the host and matched to Spotify tracks.',
    }),
    [requestPoolSongs.length],
  );

  useEffect(() => {
    setEventRounds((current) => {
      let changed = false;
      const next = current.map((round) => {
        if (!round.playlistIds?.includes(REQUESTS_PLAYLIST_ID) || round.savedMixSnapshot?.songs?.length) {
          return round;
        }
        const playlistIndex = round.playlistIds.indexOf(REQUESTS_PLAYLIST_ID);
        const names = [...round.playlistNames];
        if (names[playlistIndex] !== REQUESTS_PLAYLIST_NAME) {
          names[playlistIndex] = REQUESTS_PLAYLIST_NAME;
          changed = true;
        }
        if (round.songCount !== requestPoolSongs.length) changed = true;
        return {
          ...round,
          kind: 'requests' as const,
          name: 'Requests',
          playlistNames: names,
          songCount: requestPoolSongs.length,
        };
      });
      if (!changed) return current;
      try {
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* keep room state in memory */
      }
      return next;
    });
  }, [requestPoolSongs.length, roomId]);

  useEffect(() => {
    setEventRounds((current) => {
      let changed = false;
      const next = current.map((round) => {
        if (!round.playlistIds?.includes(LEFTOVERS_PLAYLIST_ID) || round.savedMixSnapshot?.songs?.length) {
          return round;
        }
        const playlistIndex = round.playlistIds.indexOf(LEFTOVERS_PLAYLIST_ID);
        const names = [...round.playlistNames];
        if (names[playlistIndex] !== LEFTOVERS_PLAYLIST_NAME) {
          names[playlistIndex] = LEFTOVERS_PLAYLIST_NAME;
          changed = true;
        }
        if (round.songCount !== leftoverPoolSongs.length) changed = true;
        return {
          ...round,
          kind: 'leftovers' as const,
          name: 'Leftovers',
          playlistNames: names,
          songCount: leftoverPoolSongs.length,
        };
      });
      if (!changed) return current;
      try {
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* keep room state in memory */
      }
      return next;
    });
  }, [leftoverPoolSongs.length, roomId]);

  /** Approve/reject anytime — grows the Requests pool for later; never rebuilds the live deck
   *  (see requestPoolSongs → generateSongList effect, which no-ops while playing). */
  const emitModerateSongRequest = useCallback(
    async (
      request: SongRequestEntry,
      status: 'approved' | 'rejected' | 'pending',
      resolvedSong?: Song,
      titleArtist?: { title?: string; artist?: string },
    ) => {
      if (!socket || !roomId) throw new Error('Not connected');
      await new Promise<void>((resolve, reject) => {
        socket.emit(
          'moderate-song-request',
          {
            roomId,
            requestId: request.id,
            status,
            resolvedSong,
            ...(typeof titleArtist?.title === 'string' ? { title: titleArtist.title } : {}),
            ...(typeof titleArtist?.artist === 'string' ? { artist: titleArtist.artist } : {}),
          },
          (result: { ok?: boolean } | undefined) =>
            result?.ok ? resolve() : reject(new Error('Request moderation failed')),
        );
      });
    },
    [socket, roomId],
  );

  const songFromSearchHit = (match: {
    id: string;
    name: string;
    artist: string;
    duration_ms?: number;
    explicit?: boolean;
    albumId?: string;
  }): Song => {
    const albumIdRaw = match.albumId != null ? String(match.albumId).trim() : '';
    const albumId = /^[A-Za-z0-9]{22}$/.test(albumIdRaw) ? albumIdRaw : undefined;
    return {
      id: match.id,
      name: match.name,
      artist: match.artist,
      duration: Number.isFinite(Number(match.duration_ms))
        ? Math.round(Number(match.duration_ms) / 1000)
        : undefined,
      explicit: match.explicit === true,
      ...(albumId ? { albumId, spotifyContextAlbumId: albumId } : {}),
    };
  };

  const explainSongRequestSearchFailure = (response: Response, data: any): string => {
    const code = String(data?.code || data?.error || '');
    if (response.status === 401 || code === 'spotify_unauthorized' || code === 'Spotify not connected') {
      return 'Spotify is not connected. Reconnect Spotify, then approve again.';
    }
    if (response.status === 429 || code === 'spotify_quarantine') {
      return 'Spotify is rate-limited right now. Wait a bit, then approve again.';
    }
    if (code === 'live_show_api_locked') {
      return 'Spotify search is temporarily locked. Try again in a moment.';
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }
    return `Spotify search failed (HTTP ${response.status}).`;
  };

  const searchSongRequestTracks = useCallback(
    async (request: SongRequestEntry, searchQuery?: { title: string; artist: string }) => {
      const title = (searchQuery?.title ?? request.title).trim();
      const artist = (searchQuery?.artist ?? request.artist ?? '').trim();
      const query = [title, artist].filter(Boolean).join(' ');
      // purpose=song_request bypasses the mid-show library lock (still paced / quarantine-aware).
      const response = await hostFetch(
        `${API_BASE || ''}/api/spotify/search-tracks?q=${encodeURIComponent(query)}&limit=5&purpose=song_request`,
        { cache: 'no-store' },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showToast(explainSongRequestSearchFailure(response, data), 'warn');
        return null;
      }
      const tracks = Array.isArray(data?.tracks)
        ? data.tracks.filter(
            (t: any) =>
              t &&
              typeof t.id === 'string' &&
              typeof t.name === 'string' &&
              typeof t.artist === 'string',
          )
        : [];
      return { tracks, title, artist };
    },
    [showToast],
  );

  const moderateSongRequest = useCallback(
    async (
      request: SongRequestEntry,
      status: 'approved' | 'rejected',
      searchQuery?: { title: string; artist: string },
    ) => {
      if (!socket || !roomId || requestModerationBusyId) return;
      setRequestModerationBusyId(request.id);
      if (status !== 'approved') {
        setRequestTrackPicker((prev) => (prev?.requestId === request.id ? null : prev));
      }
      try {
        if (status === 'rejected') {
          await emitModerateSongRequest(request, 'rejected');
          showToast(`Rejected “${request.title}”.`, 'info');
          return;
        }

        if (!isSpotifyConnected) {
          showToast('Connect Spotify before approving a request so it can be played.', 'warn');
          return;
        }

        setRequestSearchingId(request.id);
        const found = await searchSongRequestTracks(request, searchQuery);
        if (!found) return;

        const { tracks, title, artist } = found;
        if (tracks.length === 0) {
          showToast(
            `No Spotify match for “${title}”. Edit the match title/artist above and search again, or reject.`,
            'warn',
          );
          return;
        }

        if (tracks.length > 1) {
          setRequestTrackPicker({ requestId: request.id, tracks });
          showToast(`Pick the Spotify track for “${title}”.`, 'info');
          return;
        }

        const resolvedSong = songFromSearchHit(tracks[0]);
        await emitModerateSongRequest(request, 'approved', resolvedSong, { title, artist });
        setRequestTrackPicker(null);
        showToast(`Approved “${resolvedSong.name}” for Requests.`, 'success');
      } catch (error) {
        console.error('Song request moderation failed:', error);
        showToast('Could not update that request. Try again.', 'error');
      } finally {
        setRequestSearchingId(null);
        setRequestModerationBusyId(null);
      }
    },
    [
      socket,
      roomId,
      requestModerationBusyId,
      isSpotifyConnected,
      showToast,
      emitModerateSongRequest,
      searchSongRequestTracks,
    ],
  );

  const searchAgainSongRequest = useCallback(
    async (request: SongRequestEntry, searchQuery: { title: string; artist: string }) => {
      if (!socket || !roomId || requestModerationBusyId) return;
      if (!isSpotifyConnected) {
        showToast('Connect Spotify before searching.', 'warn');
        return;
      }
      setRequestModerationBusyId(request.id);
      setRequestSearchingId(request.id);
      try {
        const found = await searchSongRequestTracks(request, searchQuery);
        if (!found) return;
        const { tracks, title } = found;
        if (tracks.length === 0) {
          showToast(
            `No Spotify match for “${title}”. Edit the match fields and try Search again.`,
            'warn',
          );
          return;
        }
        if (tracks.length === 1) {
          const resolvedSong = songFromSearchHit(tracks[0]);
          await emitModerateSongRequest(request, 'approved', resolvedSong, searchQuery);
          setRequestTrackPicker(null);
          showToast(`Approved “${resolvedSong.name}” for Requests.`, 'success');
          return;
        }
        setRequestTrackPicker({ requestId: request.id, tracks });
        showToast(`Pick the Spotify track for “${title}”.`, 'info');
      } catch (error) {
        console.error('Song request search again failed:', error);
        showToast('Could not search Spotify. Try again.', 'error');
      } finally {
        setRequestSearchingId(null);
        setRequestModerationBusyId(null);
      }
    },
    [
      socket,
      roomId,
      requestModerationBusyId,
      isSpotifyConnected,
      showToast,
      searchSongRequestTracks,
      emitModerateSongRequest,
    ],
  );

  const reopenSongRequest = useCallback(
    async (request: SongRequestEntry) => {
      if (!socket || !roomId || requestModerationBusyId) return;
      if (request.status !== 'rejected') return;
      setRequestModerationBusyId(request.id);
      try {
        await emitModerateSongRequest(request, 'pending');
        showToast(`“${request.title}” is back in the queue.`, 'info');
      } catch (error) {
        console.error('Song request reopen failed:', error);
        showToast('Could not reopen that request. Try again.', 'error');
      } finally {
        setRequestModerationBusyId(null);
      }
    },
    [socket, roomId, requestModerationBusyId, emitModerateSongRequest, showToast],
  );

  const confirmSongRequestTrack = useCallback(
    async (
      request: SongRequestEntry,
      match: {
        id: string;
        name: string;
        artist: string;
        duration_ms?: number;
        explicit?: boolean;
      },
    ) => {
      if (!socket || !roomId || requestModerationBusyId) return;
      setRequestModerationBusyId(request.id);
      try {
        const resolvedSong = songFromSearchHit(match);
        await emitModerateSongRequest(request, 'approved', resolvedSong);
        setRequestTrackPicker(null);
        showToast(`Approved “${resolvedSong.name}” for Requests.`, 'success');
      } catch (error) {
        console.error('Song request track confirm failed:', error);
        showToast('Could not update that request. Try again.', 'error');
      } finally {
        setRequestModerationBusyId(null);
      }
    },
    [socket, roomId, requestModerationBusyId, showToast, emitModerateSongRequest],
  );

  const removeSongRequest = useCallback(
    async (request: SongRequestEntry) => {
      if (!socket || !roomId || requestModerationBusyId) return;
      setRequestModerationBusyId(request.id);
      setRequestTrackPicker((prev) => (prev?.requestId === request.id ? null : prev));
      try {
        await new Promise<void>((resolve, reject) => {
          socket.emit(
            'remove-song-request',
            { roomId, requestId: request.id },
            (result: { ok?: boolean } | undefined) =>
              result?.ok ? resolve() : reject(new Error('Remove request failed')),
          );
        });
        setSongRequests((prev) => prev.filter((entry) => entry.id !== request.id));
        showToast(`Removed “${request.title}”.`, 'info');
      } catch (error) {
        console.error('Song request remove failed:', error);
        showToast('Could not remove that request. Try again.', 'error');
      } finally {
        setRequestModerationBusyId(null);
      }
    },
    [socket, roomId, requestModerationBusyId, showToast],
  );

  const clearAllSongRequests = useCallback(() => {
    if (!socket || !roomId) return;
    if (
      !window.confirm(
        'Clear all song requests in this room? Approved tracks will leave the Requests pool.',
      )
    ) {
      return;
    }
    setSongRequests([]);
    setRequestTrackPicker(null);
    socket.emit('clear-song-requests', { roomId });
    showToast('All song requests cleared.', 'info');
  }, [socket, roomId, showToast]);

  const updateMaxSongRequestsPerPlayer = useCallback(
    (next: number) => {
      const n = Math.min(20, Math.max(1, Math.round(Number(next)) || 5));
      setMaxSongRequestsPerPlayer(n);
      if (socket && roomId) {
        socket.emit('set-max-song-requests-per-player', { roomId, maxRequests: n });
      }
    },
    [socket, roomId],
  );

  const hostAddSongRequest = useCallback(
    async (title: string, artist: string) => {
      if (!socket || !roomId || !title.trim()) return;
      await new Promise<void>((resolve) => {
        socket.emit(
          'host-song-request',
          { roomId, title: title.trim(), artist: artist.trim() },
          (result: { ok?: boolean; request?: unknown } | undefined) => {
            if (result?.ok && result.request) {
              setSongRequests((prev) => mergeSongRequests(prev, result.request));
              showToast('Request added to the queue.', 'info');
            } else {
              showToast('Could not add that request.', 'error');
            }
            resolve();
          },
        );
      });
    },
    [socket, roomId, showToast],
  );

  const generateSongList = useCallback(
    async (opts?: {
      force?: boolean;
      reason?: 'selection' | 'finalize';
      playlists?: Playlist[];
    }): Promise<Song[]> => {
      const rows = opts?.playlists ?? mixPlaylistSelection;
      const rowsNeedHostSpotify = rows.some(
        (p) => p.youtubeMusic !== true && p.appleMusic !== true && p.catalog !== true
      );

      if (rows.length === 0) {
        fullyLoadedPlaylistIdsRef.current.clear();
        setSongList([]);
        return [];
      }

      // Defense in depth: selection rebuilds must not paginate Spotify mid-round
      // (live lock blocks Web API, but still wastes host HTTP + error storms).
      if (opts?.reason === 'selection' && gameStateRef.current === 'playing') {
        return songListRef.current;
      }

      if (rowsNeedHostSpotify && !isSpotifyConnected) {
        console.warn('Cannot generate song list: Spotify not connected for selected playlists');
        setSongList([]);
        fullyLoadedPlaylistIdsRef.current.clear();
        return [];
      }

      if (opts?.force) {
        fullyLoadedPlaylistIdsRef.current.clear();
      }
      const genRef =
        opts?.reason === 'finalize' ? finalizeSetlistGenerationRef : setlistBuildGenerationRef;
      genRef.current += 1;
      const myBuild = genRef.current;

      const selectedIds = new Set(rows.map((p) => p.id));
      Array.from(fullyLoadedPlaylistIdsRef.current).forEach((id) => {
        if (!selectedIds.has(id)) {
          fullyLoadedPlaylistIdsRef.current.delete(id);
        }
      });

      // Leftovers virtual rows are never "kept" — they are rebuilt fresh from the recap pool
      // each build (live-updating), and never marked fully loaded.
      const kept: Song[] = opts?.force
        ? []
        : songListRef.current.filter(
            (s) =>
              s.sourcePlaylistId &&
              selectedIds.has(s.sourcePlaylistId) &&
              !isMetaPlaylistId(s.sourcePlaylistId)
          );

      /** Spotify ids that must bypass server/client track cache (playlist was edited / library refresh). */
      const forceTrackRefreshIds = new Set<string>();
      for (const p of rows) {
        const canon = canonicalPlaylistIdForMatch(String(p.id));
        if (
          playlistIdsNeedingTrackRefreshRef.current.has(p.id) ||
          playlistIdsNeedingTrackRefreshRef.current.has(canon)
        ) {
          fullyLoadedPlaylistIdsRef.current.delete(p.id);
          fullyLoadedPlaylistIdsRef.current.delete(canon);
          forceTrackRefreshIds.add(p.id);
          forceTrackRefreshIds.add(canon);
        }
      }

      let toFetch = rows.filter((p) => !fullyLoadedPlaylistIdsRef.current.has(p.id));

      // Ref says every selected playlist was fetched, but we have no tracks in memory (reconnect, room
      // lifecycle, etc.). Refetch instead of returning [] with no network calls — avoids Finalize Mix alert.
      if (toFetch.length === 0 && kept.length === 0 && rows.length > 0) {
        fullyLoadedPlaylistIdsRef.current.clear();
        toFetch = rows.filter((p) => !fullyLoadedPlaylistIdsRef.current.has(p.id));
      }

      /** Multi-playlist mixes (5×15): same track may appear once per column playlist — do not collapse by id only. */
      const allowSameTrackAcrossPlaylists = rows.length > 1;

      const dedupeAndShuffle = (songs: Song[]) => {
        const seen = new Set<string>();
        const uniqueSongs = songs.filter((song) => {
          if (!song?.id) return false;
          const pid = canonicalPlaylistIdForMatch(String(song.sourcePlaylistId || ''));
          const key =
            allowSameTrackAcrossPlaylists && pid ? `${pid}::${song.id}` : song.id;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const shuffledSongs = [...uniqueSongs];
        for (let i = shuffledSongs.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffledSongs[i], shuffledSongs[j]] = [shuffledSongs[j], shuffledSongs[i]];
        }
        return shuffledSongs;
      };

      if (genRef.current !== myBuild) {
        return [];
      }

      if (toFetch.length === 0) {
        if (kept.length === 0) {
          setSongList([]);
          return [];
        }
        const shuffledSongs = dedupeAndShuffle(kept);
        if (genRef.current !== myBuild) {
          return [];
        }
        setSongList(shuffledSongs);
        applyLoadedTrackCountsFromSongs(shuffledSongs);
        console.log(`Setlist: ${shuffledSongs.length} songs (reused already-loaded tracks)`);
        return shuffledSongs;
      }

      try {
        let allSongs: Song[] = [...kept];

        const needsHostSpotifyApi = toFetch.some(
          (p) => !p.youtubeMusic && !p.appleMusic && p.catalog !== true && !isMetaPlaylistId(p.id),
        );
        if (needsHostSpotifyApi && !readHostSpotifyWebEnabled()) {
          setSongList([]);
          return [];
        }
        if (needsHostSpotifyApi && webApiQuarantineRef.current.active === true) {
          if (kept.length > 0) {
            const shuffledSongs = dedupeAndShuffle(kept);
            if (genRef.current !== myBuild) return [];
            setSongList(shuffledSongs);
            applyLoadedTrackCountsFromSongs(shuffledSongs);
            return shuffledSongs;
          }
          showHostAckNotification({
            id: 'setlist-skipped-quarantine',
            title: 'Spotify rate limit',
            variant: 'warning',
            message:
              'TEMPO is pausing Spotify track imports after a recent rate limit. Wait for cooldown, then change your mix selection or tap Refresh on a playlist.',
          });
          setSongList([]);
          return [];
        }

        let skippedForUpstreamCooldown = 0;
        for (let i = 0; i < toFetch.length; i++) {
          if (genRef.current !== myBuild) {
            return [];
          }
          const playlist = toFetch[i];
          // Leftovers virtual playlist: tracks come from completed-round recaps in memory — no API call.
          if (isLeftoversPlaylistId(playlist.id)) {
            allSongs.push(...leftoverPoolSongsRef.current.map((s) => ({ ...s })));
            continue;
          }
          if (isRequestsPlaylistId(playlist.id)) {
            allSongs.push(...requestPoolSongsRef.current.map((s) => ({ ...s })));
            continue;
          }
          // Recent Spotify 5xx for this playlist: skip auto-rehydration until the cooldown
          // passes (stable warning instead of a request/banner loop). Manual Refresh (force)
          // bypasses this; the server still enforces its own org+playlist cooldown.
          if (!opts?.force && playlist.catalog !== true && playlist.youtubeMusic !== true && playlist.appleMusic !== true) {
            const unavailableUntil = playlistTracksUnavailableUntilRef.current.get(playlist.id) || 0;
            if (unavailableUntil > Date.now()) {
              skippedForUpstreamCooldown += 1;
              continue;
            }
          }
          const gapMs = delayMsBetweenPlaylistTrackFetches(i, toFetch.length);
          if (gapMs > 0) {
            await new Promise((r) => setTimeout(r, gapMs));
          }
          const qs = new URLSearchParams();
          if (playlist.name) qs.set('playlistName', playlist.name);
          const forceTrackRefresh =
            opts?.force === true ||
            forceTrackRefreshIds.has(playlist.id) ||
            forceTrackRefreshIds.has(canonicalPlaylistIdForMatch(String(playlist.id)));
          if (forceTrackRefresh) qs.set('refresh', '1');
          const q = qs.toString();
          const catalog = playlist.catalog === true;
          const yt = playlist.youtubeMusic === true;
          const apple = playlist.appleMusic === true;
          const url = yt
            ? `${API_BASE || ''}/api/youtube/music/playlist/${encodeURIComponent(playlist.id)}/items${q ? `?${q}` : ''}`
            : apple
            ? `${API_BASE || ''}/api/apple/music/playlist/${encodeURIComponent(playlist.id)}/tracks${q ? `?${q}` : ''}`
            : catalog
            ? `${API_BASE || ''}/api/spotify/catalog/playlist/${encodeURIComponent(playlist.id)}/tracks${q ? `?${q}` : ''}`
            : `${API_BASE || ''}/api/spotify/playlist-tracks/${encodeURIComponent(playlist.id)}${q ? `?${q}` : ''}`;
          const response = await hostFetch(url, { cache: 'no-store' });
          let data: {
            success?: boolean;
            tracks?: Song[];
            loadStats?: PlaylistLoadStats;
            webApiQuarantine?: unknown;
            error?: string;
            message?: string;
            retryAfterSec?: number;
            upstreamUnavailable?: boolean;
            cacheMessage?: string;
            fromOrgTeammateCache?: boolean;
            fromOrgPrepSnapshot?: boolean;
            fromAdminHostCache?: boolean;
            fromAdminPrepSnapshot?: boolean;
          } = {};
          try {
            data = (await response.json()) as typeof data;
          } catch {
            addLog(
              `Failed to load tracks for ${playlist.name || playlist.id} (${response.status}${catalog ? ', Tempo Library' : ''}).`,
              'warn',
            );
            continue;
          }
          if (!response.ok && !data.success) {
            const privateNoSnap = data.error === 'org_playlist_private_no_snapshot';
            addLog(
              privateNoSnap
                ? `${playlist.name || playlist.id}: private on another Spotify account — Tempo has no saved snapshot/cache yet. Ask that host to open or save the round once.`
                : `Failed to load tracks for ${playlist.name || playlist.id}: ${data.message || data.error || response.status}${catalog ? ' (Tempo Library)' : ''}.`,
              'warn',
            );
          }

          if (genRef.current !== myBuild) {
            return [];
          }
          if (data.webApiQuarantine != null) {
            setWebApiQuarantine(normalizeWebApiQuarantine(data.webApiQuarantine));
          }
          if (response.status === 429) {
            showHostAckNotification({
              id: 'setlist-playlist-tracks-429',
              title: 'Spotify rate limit',
              variant: 'warning',
              message:
                'Stopped importing playlist tracks — Spotify is rate-limiting. Loaded tracks are kept; wait and retry.',
            });
            break;
          }
          if (response.status === 503 && data.error === 'spotify_upstream_unavailable') {
            // Transient Spotify outage, not an auth problem — Spotify stays connected, no reconnect prompt.
            // Remember the cooldown so this playlist is not auto-refetched in a loop.
            const waitSec =
              typeof data.retryAfterSec === 'number' && data.retryAfterSec > 0 ? data.retryAfterSec : 45;
            playlistTracksUnavailableUntilRef.current.set(playlist.id, Date.now() + waitSec * 1000);
            noteSpotifyApiOutage();
            showHostAckNotification({
              id: 'setlist-playlist-tracks-503',
              title: 'Spotify API temporarily unavailable',
              variant: 'warning',
              message:
                'Spotify is connected, but Spotify’s API is temporarily unavailable while loading playlist tracks. Cached tracks are used where possible — try again in a moment (no need to reconnect).',
            });
            continue;
          }
          if (data.success && data.tracks && data.upstreamUnavailable) {
            showHostAckNotification({
              id: 'setlist-playlist-tracks-stale-cache',
              title: 'Using cached tracks',
              variant: 'warning',
              message: data.cacheMessage || 'Using cached tracks because Spotify is temporarily unavailable.',
            });
          }
          if (
            data.success &&
            data.tracks &&
            (data.fromOrgTeammateCache ||
              data.fromOrgPrepSnapshot ||
              data.fromAdminHostCache ||
              data.fromAdminPrepSnapshot) &&
            data.cacheMessage
          ) {
            addLog(`${playlist.name || playlist.id}: ${data.cacheMessage}`, 'info');
          }
          if (data.success && data.tracks) {
            const plCanon = canonicalPlaylistIdForMatch(playlist.id);
            const rows = (
              yt
                ? data.tracks.map((t) => ({ ...t, youtubeMusic: true as const }))
                : apple
                  ? data.tracks.map((t) => ({ ...t, appleMusic: true as const }))
                  : data.tracks
            ).map(
              (t) => ({
                ...t,
                sourcePlaylistId:
                  t.sourcePlaylistId != null && String(t.sourcePlaylistId).trim() !== ''
                    ? t.sourcePlaylistId
                    : plCanon,
                sourcePlaylistName:
                  typeof t.sourcePlaylistName === 'string' && t.sourcePlaylistName.trim() !== ''
                    ? t.sourcePlaylistName
                    : playlist.name,
              }),
            );
            allSongs.push(...rows);
            fullyLoadedPlaylistIdsRef.current.add(playlist.id);
            playlistTracksUnavailableUntilRef.current.delete(playlist.id);
            playlistIdsNeedingTrackRefreshRef.current.delete(playlist.id);
            playlistIdsNeedingTrackRefreshRef.current.delete(plCanon);
            if (!catalog && !yt && !apple) {
              applyPlaylistExplicitKnowledge(playlist.id, data.tracks, setPlaylists, setSelectedPlaylists);
            }
            if (!catalog && !yt && !apple && data.loadStats) {
              applyPlaylistLoadStats(playlist.id, data.loadStats);
            }
          }
        }

        if (skippedForUpstreamCooldown > 0) {
          noteSpotifyApiOutage();
          showHostAckNotification({
            id: 'setlist-playlist-tracks-503',
            title: 'Spotify API temporarily unavailable',
            variant: 'warning',
            message: `Spotify is connected, but Spotify’s API is temporarily unavailable for ${skippedForUpstreamCooldown} playlist${
              skippedForUpstreamCooldown !== 1 ? 's' : ''
            }. TEMPO will retry automatically on the next build — or tap Refresh to retry now.`,
          });
        }

        const shuffledSongs = dedupeAndShuffle(allSongs);
        if (genRef.current !== myBuild) {
          return [];
        }
        setSongList(shuffledSongs);
        applyLoadedTrackCountsFromSongs(shuffledSongs);
        console.log(`Generated ${shuffledSongs.length} shuffled songs (fetched ${toFetch.length} playlist(s), reused ${kept.length} track(s) from buffer)`);
        return shuffledSongs;
      } catch (error) {
        console.error('Error generating song list:', error);
        return [];
      }
    },
    [mixPlaylistSelection, isSpotifyConnected, setPlaylists, setSelectedPlaylists, applyLoadedTrackCountsFromSongs, applyPlaylistLoadStats]
  );

  /** Always latest generateSongList — debounced effect must not depend on this callback (identity churn retriggers → duplicate playlist-tracks waves). */
  const generateSongListRef = useRef(generateSongList);
  generateSongListRef.current = generateSongList;

  /** Stable when the same playlist IDs are selected but selection arrays are replaced (socket / state sync). */
  const playlistSelectionKey = useMemo(
    () =>
      [...mixPlaylistSelection]
        .map((p) => p.id)
        .sort((a, b) => String(a).localeCompare(String(b)))
        .join('|'),
    [mixPlaylistSelection]
  );

  /** Live round: skip rebuild so mid-round approve only grows the Requests bucket for later. */
  useEffect(() => {
    if (gameStateRef.current === 'playing') return;
    if (!mixPlaylistSelection.some((playlist) => isRequestsPlaylistId(playlist.id))) return;
    void generateSongListRef.current({
      reason: 'selection',
      playlists: mixPlaylistSelection,
    });
  }, [requestPoolSongs.length, playlistSelectionKey]);

  useEffect(() => {
    if (gameStateRef.current === 'playing') return;
    if (!mixPlaylistSelection.some((playlist) => isLeftoversPlaylistId(playlist.id))) return;
    void generateSongListRef.current({
      reason: 'selection',
      playlists: mixPlaylistSelection,
    });
  }, [leftoverPoolSongs.length, playlistSelectionKey]);

  // Advanced playback functions
  const [volumeTimeout, setVolumeTimeout] = useState<NodeJS.Timeout | null>(null);

  // Function to fetch current Spotify volume
  const fetchCurrentVolume = useCallback(async () => {
    if (!readHostSpotifyWebEnabled()) return;
    try {
      const resp = await hostFetch(`${API_BASE || ''}/api/spotify/current-playback`);
      if (!resp.ok) return;
      const data = await resp.json();
        if (data.success && data.playbackState) {
        const spotifyVolume = (data.playbackState.device?.volume_percent ?? 100) as number;
          setPlaybackState(prev => ({ ...prev, volume: spotifyVolume }));
          console.log(`?? Synced volume from Spotify: ${spotifyVolume}%`);
        }
    } catch {
      // ignore
    }
  }, []);

  // Function to ensure Spotify volume matches interface volume
  const syncVolumeToSpotify = useCallback(async () => {
    if (!readHostSpotifyWebEnabled()) return;
    if (!selectedDevice?.id) return;
    
    try {
      const snap = tempoVolumeRef.current;
      if (snap.muted) return;
      const currentVolume = snap.volume;
      console.log(`?? Syncing interface volume (${currentVolume}%) to Spotify`);
      
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/volume`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          volume: currentVolume,
          deviceId: selectedDevice.id,
          roomId: roomId
        })
      });
      
      if (response.ok) {
        console.log(`? Volume synced to Spotify: ${currentVolume}%`);
      } else {
        console.warn('?? Failed to sync volume to Spotify');
      }
    } catch (error) {
      console.error('Error syncing volume to Spotify:', error);
    }
  }, [selectedDevice?.id, roomId]);

  const transferToSelectedDevice = useCallback(async () => {
    if (!selectedDevice) {
      hostNotice('Please select a device first');
      return;
    }
    if (!readHostSpotifyWebEnabled()) {
      hostNotice('Connect Spotify from Connection first.');
      return;
    }
    try {
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: selectedDevice.id, play: true }),
      });
      if (response.ok) {
        console.log('? Transferred playback to selected device');
        await fetchPlaybackState();
        // NudgeResume to ensure correct track/context
        if (socket && roomId) {
          socket.emit('resume-song', { roomId });
        }
      } else {
        let msg = 'Failed to transfer playback';
        try {
          const err = await response.json();
          if (err?.error) msg = String(err.error);
        } catch {}
        console.error('? Failed to transfer playback:', msg);
        hostNotice(`Transfer failed: ${msg}`);
      }
    } catch (e) {
      console.error('? Error transferring playback:', e);
    }
  }, [selectedDevice, fetchPlaybackState]);

  const recoverPlayback = useCallback(async () => {
    try {
      if (!selectedDevice?.id) {
        hostNotice('Select a Spotify device first');
        return;
      }
      if (!readHostSpotifyWebEnabled()) return;
      // Regain control — transfer(play=true) keeps Windows Now Playing bound.
      await hostFetch(`${API_BASE || ''}/api/spotify/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: selectedDevice.id, play: true }),
      });
    } catch {}
    try {
      await fetchPlaybackState();
      if (socket && roomId) {
        // NudgeResume if host believes a song is active
        socket.emit('resume-song', { roomId });
      }
    } catch {}
  }, [selectedDevice?.id, fetchPlaybackState, socket, roomId]);

  // Manual resume game if stuck in paused state (recovery for missed verification modal)
  const handleManualResumeGame = useCallback(() => {
    if (!socket || !roomId) return;
    
    const confirmed = window.confirm(
      'Resume the game?\n\n' +
      'This will resume playback if the game is paused for verification.\n' +
      'Use this if you missed a bingo verification modal.'
    );
    
    if (confirmed) {
      socket.emit('manual-resume-game', { roomId });
      setPendingVerification(null); // Clear any stuck verification state
      setGamePaused(false);
      addLog('Manually resuming game', 'info');
    }
  }, [socket, roomId]);

  const gamePausedRef = useRef(gamePaused);
  gamePausedRef.current = gamePaused;

  useEffect(() => {
    const blockMiddleDrag = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    };
    const onMiddleClick = (event: MouseEvent) => {
      if (event.button !== 1) return;
      if (!document.hasFocus()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, a, button, label')) return;
      if (!socket || !roomId || gameStateRef.current !== 'playing') return;
      event.preventDefault();
      if (!gamePausedRef.current) {
        socket.emit('host-manual-card-pause', { roomId });
        return;
      }
      if (!pendingVerificationRef.current) {
        socket.emit('resume-song', { roomId });
        addLog('Resumed after the card check', 'info');
      }
    };
    window.addEventListener('mousedown', blockMiddleDrag);
    window.addEventListener('auxclick', onMiddleClick);
    return () => {
      window.removeEventListener('mousedown', blockMiddleDrag);
      window.removeEventListener('auxclick', onMiddleClick);
    };
  }, [socket, roomId, addLog]);

  const submitPaperCardCode = useCallback(() => {
    if (!socket || !roomId || paperCardBusy) return;
    const code = paperCardCode.trim();
    if (!code) return;
    setPaperCardBusy(true);
    socket.emit('verify-printable-card', { roomId, code });
    window.setTimeout(() => setPaperCardBusy(false), 8000);
  }, [socket, roomId, paperCardBusy, paperCardCode]);


  // Debounced volume change with strict synchronization
  const handleVolumeChange = useCallback(async (newVolume: number) => {
    // Clear any existing timeout
    if (volumeTimeout) {
      clearTimeout(volumeTimeout);
    }

    // Set local state immediately for responsive UI
    setPlaybackState(prev => ({ ...prev, volume: newVolume }));
    setIsMuted(false);
    
    // Don't persist volume to localStorage - always default to 100%

    // Debounce the actual volume change to prevent rapid API calls
    const timeout = setTimeout(async () => {
      try {
        if (!readHostSpotifyWebEnabled()) return;
        console.log(`?? Setting volume to ${newVolume}% on Spotify`);
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/volume`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ 
            volume: newVolume,
            deviceId: selectedDevice?.id,
            roomId: roomId
          })
        });
        
        if (response.ok) {
          // Don't fetch current volume - trust our local state
          console.log(`? Volume set to ${newVolume}% successfully`);
        } else {
          console.error('Failed to set volume, reverting to Spotify state');
          fetchCurrentVolume(); // Only revert on error
        }
      } catch (error) {
        console.error('Error setting volume:', error);
        fetchCurrentVolume(); // Revert to actual Spotify volume
      }
    }, 100); // 100ms debounce

    setVolumeTimeout(timeout);
  }, [selectedDevice?.id, volumeTimeout, fetchCurrentVolume, roomId]);

  const handleMuteToggle = useCallback(async () => {
    if (isMuted) {
      // Unmute - restore previous volume
      setPlaybackState(prev => ({ ...prev, volume: previousVolume }));
      setIsMuted(false);
      
      try {
        if (!readHostSpotifyWebEnabled()) return;
        console.log(`?? Unmuting, setting volume to ${previousVolume}%`);
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/volume`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ 
            volume: previousVolume,
            deviceId: selectedDevice?.id,
            roomId: roomId
          })
        });
        
        if (response.ok) {
          // Don't fetch current volume - trust our local state
          console.log(`? Unmuted to ${previousVolume}% successfully`);
        } else {
          console.error('Failed to unmute, reverting to Spotify state');
          fetchCurrentVolume();
        }
      } catch (error) {
        console.error('Error unmuting:', error);
        fetchCurrentVolume();
      }
    } else {
      // Mute - save current volume and set to 0
      setPreviousVolume(playbackState.volume);
      setPlaybackState(prev => ({ ...prev, volume: 0 }));
      setIsMuted(true);
      
      try {
        if (!readHostSpotifyWebEnabled()) return;
        console.log(`?? Muting, setting volume to 0%`);
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/volume`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ 
            volume: 0,
            deviceId: selectedDevice?.id,
            roomId: roomId,
            ephemeral: true,
          })
        });
        
        if (response.ok) {
          // Don't fetch current volume - trust our local state
          console.log(`? Muted successfully`);
        } else {
          console.error('Failed to mute, reverting to Spotify state');
          fetchCurrentVolume();
        }
      } catch (error) {
        console.error('Error muting:', error);
        fetchCurrentVolume();
      }
    }
  }, [isMuted, previousVolume, playbackState.volume, selectedDevice?.id, fetchCurrentVolume, roomId]);

  const handleSeek = useCallback(async (newTime: number) => {
    setPlaybackState(prev => ({ ...prev, currentTime: newTime }));
    
    if (!readHostSpotifyWebEnabled()) return;
    try {
        const response = await hostFetch(`${API_BASE || ''}/api/spotify/seek`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          position: newTime,
          deviceId: selectedDevice?.id 
        })
      });
      
      if (!response.ok) {
        console.error('Failed to seek');
      }
    } catch (error) {
      console.error('Error seeking:', error);
    }
  }, [selectedDevice?.id]);

  const handleSkipToNext = useCallback(() => {
    if (socket) {
      socket.emit('skip-song', { roomId });
    }
  }, [socket, roomId]);

  const handleSkipToPrevious = useCallback(() => {
    if (socket) {
      // Send current playback position to determine if we should restart current song or go to previous
      const currentPosition = playbackState.currentTime;
      socket.emit('previous-song', { 
        roomId, 
        currentPosition: currentPosition 
      });
      console.log(`Previous button clicked at position: ${currentPosition}ms`);
    }
  }, [socket, roomId, playbackState.currentTime]);

  const setNightBoardVisible = useCallback(
    (visible: boolean) => {
      setShowNightBoard(visible);
      if (socket && roomId) {
        socket.emit('set-night-board-visible', { roomId, visible });
      }
    },
    [socket, roomId],
  );

  const dismissPublicWinnerPopup = useCallback(() => {
    if (!socket || !roomId) {
      showToast('Display is not connected yet.', 'error');
      return;
    }
    setShowNightBoard(false);
    socket.emit('dismiss-public-winner', { roomId });
    showToast('Winner overlays cleared on the projector.', 'info');
    addLog('Public winner overlays dismissed from Display controls', 'info');
  }, [socket, roomId, showToast, addLog]);

  const roundBuilderFocusIndexRef = useRef(roundBuilderFocusIndex);
  useEffect(() => {
    roundBuilderFocusIndexRef.current = roundBuilderFocusIndex;
  }, [roundBuilderFocusIndex]);

  /** Keep projector Round · prize in sync whenever the call list can show (not only Start Game). */
  const syncRoundDisplayMeta = useCallback(() => {
    if (!socket || !roomId) return;
    const rounds = eventRoundsRef.current;
    if (!rounds.length) return;
    // currentRoundIndex is often -1 during prep — fall back to focused / first round.
    // Never emit blanks in that case or we wipe Round + prize off the projector.
    let idx = currentRoundIndexRef.current;
    if (idx < 0 || idx >= rounds.length) {
      const focus = roundBuilderFocusIndexRef.current;
      idx = focus >= 0 && focus < rounds.length ? focus : 0;
    }
    const r = rounds[idx];
    if (!r) return;
    socket.emit('set-round-display-meta', {
      roomId,
      roundName: r.name || `Round ${idx + 1}`,
      prize: typeof r.prize === 'string' ? r.prize.trim() : '',
      playlistNames: (r.playlistNames || []).slice(0, 12),
      poolLayout: roundPoolLayout(r.poolLayout, (r.playlistIds || []).length),
      patternPrizeLadder: ladderIsActiveClient(r.patternPrizeLadder) ? r.patternPrizeLadder : null,
    });
  }, [socket, roomId]);

  const displayMetaRoundIndex =
    currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
      ? currentRoundIndex
      : roundBuilderFocusIndex >= 0 && roundBuilderFocusIndex < eventRounds.length
        ? roundBuilderFocusIndex
        : eventRounds.length > 0
          ? 0
          : -1;
  const activeRoundDisplayPrize =
    displayMetaRoundIndex >= 0 ? eventRounds[displayMetaRoundIndex]?.prize ?? '' : '';
  const activeRoundDisplayName =
    displayMetaRoundIndex >= 0 ? eventRounds[displayMetaRoundIndex]?.name ?? '' : '';
  const activeRoundDisplayPlaylistNames =
    displayMetaRoundIndex >= 0
      ? (eventRounds[displayMetaRoundIndex]?.playlistNames || []).slice(0, 12).join('\0')
      : '';
  const activeRoundDisplayLayout =
    displayMetaRoundIndex >= 0
      ? roundPoolLayout(
          eventRounds[displayMetaRoundIndex]?.poolLayout,
          eventRounds[displayMetaRoundIndex]?.playlistIds?.length ?? 0,
        )
      : '';
  const activeRoundDisplayLadderKey =
    displayMetaRoundIndex >= 0
      ? JSON.stringify(eventRounds[displayMetaRoundIndex]?.patternPrizeLadder ?? null)
      : '';

  useEffect(() => {
    if (!socket || !roomId) return;
    const t = window.setTimeout(() => syncRoundDisplayMeta(), 200);
    return () => window.clearTimeout(t);
  }, [
    socket,
    roomId,
    displayMetaRoundIndex,
    activeRoundDisplayName,
    activeRoundDisplayPrize,
    activeRoundDisplayPlaylistNames,
    activeRoundDisplayLayout,
    activeRoundDisplayLadderKey,
    syncRoundDisplayMeta,
  ]);

  const saveSponsorScreenConfig = useCallback(
    (next: Omit<SponsorScreenConfig, 'visible'>) => {
      const merged: SponsorScreenConfig = {
        ...next,
        visible: sponsorScreen.visible,
      };
      setSponsorScreen(merged);
      try {
        localStorage.setItem(
          `sponsor-screen-${roomId}`,
          JSON.stringify({
            mediaUrl: merged.mediaUrl,
            text: merged.text,
            qrUrl: merged.qrUrl,
            mediaKind: merged.mediaKind,
          }),
        );
      } catch {
        /* ignore */
      }
      if (socket && roomId) {
        socket.emit('set-sponsor-screen', { roomId, ...next });
      }
    },
    [socket, roomId, sponsorScreen.visible],
  );

  const setSponsorScreenVisible = useCallback(
    (visible: boolean) => {
      // Host maps live + verify-pause → 'playing'; waiting/ended (incl. after bingo) can show.
      if (visible && gameState === 'playing') {
        addLog('Sponsor screen can only be shown between rounds.', 'warn');
        return;
      }
      setSponsorScreen((prev) => ({ ...prev, visible }));
      if (socket && roomId) {
        socket.emit('set-sponsor-screen-visible', { roomId, visible });
      }
    },
    [socket, roomId, gameState, addLog],
  );

  // Push local draft to server once on connect so projector has config even before Show.
  useEffect(() => {
    if (!socket || !roomId) return;
    if (!sponsorScreen.mediaUrl && !sponsorScreen.text && !sponsorScreen.qrUrl) return;
    socket.emit('set-sponsor-screen', {
      roomId,
      mediaUrl: sponsorScreen.mediaUrl,
      text: sponsorScreen.text,
      qrUrl: sponsorScreen.qrUrl,
      mediaKind: sponsorScreen.mediaKind,
    });
    // Only on socket/room ready — not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, roomId]);

  // Bingo verification functions
  const approveBingo = useCallback(async () => {
    if (!socket || !pendingVerification) return;
    if (verificationTimeoutRef.current) {
      clearTimeout(verificationTimeoutRef.current);
      verificationTimeoutRef.current = null;
    }
    setIsProcessingVerification(true);
    socket.emit('verify-bingo', {
      roomId,
      playerId: pendingVerification.playerId,
      playerName: pendingVerification.playerName,
      approved: true
    });
    verificationTimeoutRef.current = setTimeout(() => {
      verificationTimeoutRef.current = null;
      addLog('Approve still waiting — claim left on screen', 'warn');
      showToast(
        'Still waiting for the server. This bingo claim stays up until you approve or reject it.',
        'warn',
      );
      setIsProcessingVerification(false);
    }, 15000);
  }, [socket, roomId, pendingVerification, addLog]);

  const rejectBingo = useCallback(async () => {
    if (!socket || !pendingVerification) return;
    if (verificationTimeoutRef.current) {
      clearTimeout(verificationTimeoutRef.current);
      verificationTimeoutRef.current = null;
    }
    setIsProcessingVerification(true);
    socket.emit('verify-bingo', {
      roomId,
      playerId: pendingVerification.playerId,
      playerName: pendingVerification.playerName,
      approved: false,
      reason: 'Invalid bingo pattern',
    });
    verificationTimeoutRef.current = setTimeout(() => {
      verificationTimeoutRef.current = null;
      addLog('Reject still waiting — claim left on screen', 'warn');
      showToast(
        'Still waiting for the server. This bingo claim stays up until you approve or reject it.',
        'warn',
      );
      setIsProcessingVerification(false);
    }, 15000);
  }, [socket, roomId, pendingVerification, addLog]);

  /** Award the bingo, DQ that card, and keep the same round playing. */
  const approveBingoAndContinue = useCallback(() => {
    if (!socket || !pendingVerification) return;
    if (verificationTimeoutRef.current) {
      clearTimeout(verificationTimeoutRef.current);
      verificationTimeoutRef.current = null;
    }
    setIsProcessingVerification(true);
    socket.emit('verify-bingo', {
      roomId,
      playerId: pendingVerification.playerId,
      playerName: pendingVerification.playerName,
      approved: true,
      continueRound: true,
    });
    verificationTimeoutRef.current = setTimeout(() => {
      verificationTimeoutRef.current = null;
      addLog('Award & continue still waiting — claim left on screen', 'warn');
      showToast(
        'Still waiting for the server. This bingo claim stays up until you approve or reject it.',
        'warn',
      );
      setIsProcessingVerification(false);
    }, 15000);
  }, [socket, roomId, pendingVerification, addLog]);

  // Create output playlist
  const createOutputPlaylist = useCallback(async () => {
    if (!songList || songList.length === 0) {
      hostNotice('No songs available to create playlist. Please finalize a mix first.');
      return;
    }

    const playlistName = prompt('Enter a name for your output playlist:', `Bingo ${roomId} - ${new Date().toLocaleDateString()}`);
    if (!playlistName) return;

    if (!readHostSpotifyWebEnabled()) {
      hostNotice('Connect Spotify from Connection first.');
      return;
    }

    try {
      const trackIds = songList.map(song => song.id);
      const response = await hostFetch(`${API_BASE || ''}/api/spotify/create-output-playlist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: playlistName,
          trackIds: trackIds,
          description: `TEMPO output — Room ${roomId} — ${mixPlaylistSelection.map(p => p.name).join(', ')}`
        }),
      });

      const data = await response.json();
      
      if (data.success) {
        addLog(`? Created output playlist: ${data.playlistName} (${data.trackCount} songs)`, 'info');
        hostNotice(`Successfully created playlist: ${data.playlistName}\n\nIt will appear in your Spotify library under "Game Of Tones Output" playlists.`);
      } else {
        throw new Error(data.error || 'Failed to create playlist');
      }
    } catch (error) {
      console.error('Error creating output playlist:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      addLog(`? Failed to create output playlist: ${errorMessage}`, 'error');
      hostNotice(`Failed to create playlist: ${errorMessage}`);
    }
  }, [songList, roomId, mixPlaylistSelection, addLog]);

  // Format time helper
  const formatTime = (milliseconds: number) => {
    const seconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  // Progress tracking for time slider
  useEffect(() => {
    if (!isPlaying || !currentSong) return;
    
    const interval = setInterval(() => {
      setPlaybackState(prev => ({
        ...prev,
        currentTime: Math.min(prev.currentTime + 1000, prev.duration)
      }));
    }, 1000);
    
    return () => clearInterval(interval);
  }, [isPlaying, currentSong]);

  // DISABLED: Periodic volume synchronization to preserve user's volume setting
  // useEffect(() => {
  //   if (!isPlaying || !currentSong) return;
  //   const volumeSyncInterval = setInterval(() => {
  //     // Only sync volume every 15s to reduce noise
  //     fetchCurrentVolume();
  //   }, 15000);
  //   return () => clearInterval(volumeSyncInterval);
  // }, [isPlaying, currentSong, fetchCurrentVolume]);

  // Periodic playback state synchronization (lobby / between rounds only — never mid-show)
  useEffect(() => {
    if (!currentSong) return;
    if (gameState === 'playing') return;
    const playbackSyncInterval = setInterval(async () => {
      try {
        if (!isSpotifyConnectedRef.current) return;
        if (!readHostSpotifyWebEnabled()) return;
        if (gameStateRef.current === 'playing') return;
        if (Date.now() < spotifyPollBackoffUntilRef.current) return;
        const resp = await hostFetch(`${API_BASE || ''}/api/spotify/current-playback`);
        if (resp.status === 429) {
          let j: { retryAfterSec?: number } = {};
          try {
            j = (await resp.json()) as { retryAfterSec?: number };
          } catch {
            /* ignore */
          }
          const ra = Number(j.retryAfterSec);
          const sec = Number.isFinite(ra) && ra > 0 ? Math.min(86400, ra) : 3600;
          spotifyPollBackoffUntilRef.current = Date.now() + sec * 1000;
          return;
        }
        if (!resp.ok) {
          if (resp.status >= 500) return; // ignore 5xx
          return;
        }
        const data = await resp.json();
          if (data.success && data.playbackState) {
          const spotifyIsPlaying = !!data.playbackState.is_playing;
          // Shuffle/repeat state removed - not used in UI
          // setShuffleEnabled(!!data.playbackState.shuffle_state);
          // const rep = (data.playbackState.repeat_state || 'off') as 'off' | 'track' | 'context';
          // setRepeatState(rep);
          // Guards: ignore polling false near reconnect or a recent song event
          const now = Date.now();
          if (!spotifyIsPlaying) {
            if (now < ignorePollingUntilRef.current) return;
            if (now - lastSongEventAtRef.current < 15000) return;
          }
            if (spotifyIsPlaying !== isPlaying) {
              console.log(`?? Spotify playback state changed: ${spotifyIsPlaying}, updating interface`);
              setIsPlaying(spotifyIsPlaying);
            setPlaybackState(prev => ({ ...prev, isPlaying: spotifyIsPlaying }));
              if (spotifyIsPlaying && isPausedByInterface) {
                console.log('?? SpotifyResumed externally, clearing pause tracking');
                setIsPausedByInterface(false);
                setPausePosition(0);
              }
            }
          }
      } catch {
        // ignore
      }
    }, 120_000); // 120s: minimize /me/player via /api/spotify/current-playback (was 60s)
    return () => clearInterval(playbackSyncInterval);
  }, [currentSong, gameState, isPlaying, isPausedByInterface]);

  // Build master setlist when selection changes. Debounced: ticking several playlists in a row = one import wave.
  // Depends on playlistSelectionKey + Spotify connectivity gates + mixNeedsHostSpotify — NOT generateSongList — so callback identity churn does not reschedule this effect (was causing 3× identical playlist-tracks bursts).
  // Live round: never rebuild — Spotify reconnect / selection identity churn must not hit playlist-tracks mid-show.
  useEffect(() => {
    if (gameStateRef.current === 'playing') return;
    const extra = setlistDebounceExtraAfterSpotifyConnectMsRef.current;
    setlistDebounceExtraAfterSpotifyConnectMsRef.current = 0;
    const debounceMs = 750 + (extra > 0 ? extra : 0);
    const t = window.setTimeout(() => {
      if (finalizeMixInFlightRef.current) return;
      if (gameStateRef.current === 'playing') return;
      void generateSongListRef.current({ reason: 'selection' });
    }, debounceMs);
    return () => window.clearTimeout(t);
  }, [playlistSelectionKey, isSpotifyConnected, mixNeedsHostSpotify]);

  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = React.useRef<string | null>(null);
  const lastReconnectAtRef = React.useRef<number>(0);
  const lastResumePingAtRef = React.useRef<number>(0);
  const lastForegroundResyncAtRef = React.useRef<number>(0);
  const ignorePollingUntilRef = React.useRef<number>(0);
  const lastSongEventAtRef = React.useRef<number>(0);

  useEffect(() => {
    // Ensure a single audio element exists
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = 'auto';
      audioRef.current.crossOrigin = 'anonymous';
      audioRef.current.volume = 1.0;
    }
  }, []);

  const resyncHostRoomState = useCallback(() => {
    if (!socket || !roomId) return;
    if (hostRoomExpectsLiveRecovery(roomId)) {
      setHostAwaitingLiveSync(true);
    }
    try {
      socket.emit('sync-state', { roomId });
      socket.emit('request-finalized-order', { roomId });
      socket.emit('request-player-cards', { roomId });
    } catch {
      /* ignore */
    }
  }, [socket, roomId]);

  useEffect(() => {
    if (!socket || !roomId) return;

    const resyncFromForeground = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastForegroundResyncAtRef.current < 4000) return;
      lastForegroundResyncAtRef.current = now;
      ignorePollingUntilRef.current = now + 8000;

      if (hostRoomExpectsLiveRecovery(roomId)) {
        setHostAwaitingLiveSync(true);
      }
      try {
        socket.emit('sync-state', { roomId });
        socket.emit('request-finalized-order', { roomId });
        socket.emit('request-player-cards', { roomId });
        // Do not resume-song here — server transfer+resume causes ~0.5s Spotify blips when the
        // host tab regains focus even though Connect playback never paused. Use play if truly paused.
      } catch {
        /* ignore */
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      resyncFromForeground();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resyncFromForeground();
      }
    };

    window.addEventListener('focus', resyncFromForeground);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', resyncFromForeground);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [socket, roomId]);

  // When a new song starts via socket, prefetch preview if available
  useEffect(() => {
    if (!currentSong) return;
    const handlePrefetch = async () => {
      try {
        // previewUrl is delivered on song-playing payload via server
        const previewUrl = (currentSong as any).previewUrl as string | undefined;
        if (previewUrl) {
          audioUrlRef.current = previewUrl;
          if (audioRef.current) {
            audioRef.current.src = previewUrl;
            await audioRef.current.load?.();
          }
        } else {
          audioUrlRef.current = null;
        }
      } catch {}
    };
    handlePrefetch();
  }, [currentSong]);

  // Early-fail guard on the host (client-side): if playback hasn't advanced soon after start, play preview
  useEffect(() => {
    if (!isPlaying || !currentSong) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      if (cancelled) return;
      if (!readHostSpotifyWebEnabled()) return;
      try {
        const resp = await hostFetch(`${API_BASE || ''}/api/spotify/current-playback`);
        if (!resp.ok) return;
        const data = await resp.json();
        const progress = Number(data?.playbackState?.progress_ms || 0);
        const is_sp_playing = !!data?.playbackState?.is_playing;
        if ((!is_sp_playing || progress < 1000) && audioRef.current && audioUrlRef.current) {
          console.warn('?? Spotify stall detected on host; playing preview fallback');
          try { await audioRef.current.play(); } catch {}
        }
      } catch {}
    }, 4000);
    return () => { cancelled = true; clearTimeout(t); };
  }, [isPlaying, currentSong]);

  // Round management functions
  const handleUpdateRounds = useCallback(
    (newRounds: EventRound[], meta?: { reorder?: { from: number; to: number } }) => {
      setEventRounds((prev) => {
        const next = newRounds.map((r, i) => clearSnapshotIfPlaylistsChanged(r, prev[i]));
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
        } catch (error) {
          console.warn('Failed to save rounds to localStorage:', error);
        }
        return next;
      });
      if (meta?.reorder) {
        const { from, to } = meta.reorder;
        setCurrentRoundIndex((cur) => {
          if (cur < 0) return cur;
          if (cur === from) return to;
          if (from < to && cur > from && cur <= to) return cur - 1;
          if (from > to && cur >= to && cur < from) return cur + 1;
          return cur;
        });
        setRoundBuilderFocusIndex((cur) => {
          if (cur < 0) return cur;
          if (cur === from) return to;
          if (from < to && cur > from && cur <= to) return cur - 1;
          if (from > to && cur >= to && cur < from) return cur + 1;
          return cur;
        });
      }
    },
    [roomId],
  );

  const handleUpdateRoundBingoFields = useCallback(
    (
      roundIndex: number,
      patch: Partial<
        Pick<
          EventRound,
          | 'bingoPattern'
          | 'customPatternMask'
          | 'customPatternName'
          | 'patternComposite'
          | 'freeSpaceEnabled'
          | 'linesRequired'
          | 'customMatchReverse'
          | 'customMatchAllowRotation'
          | 'customMatchAllowMirror'
          | 'customMatchAnywhere'
          | 'prize'
          | 'patternPrizeLadder'
          | 'poolLayout'
        >
      >,
    ) => {
      const prizeOnlyPatch =
        Object.keys(patch).length === 1 && Object.prototype.hasOwnProperty.call(patch, 'prize');
      const ladderOnlyPatch =
        Object.keys(patch).length === 1 &&
        Object.prototype.hasOwnProperty.call(patch, 'patternPrizeLadder');
      // Live round pattern/cards stay fixed mid-show; future rounds remain editable.
      if (
        gameStateRef.current === 'playing' &&
        roundIndex === currentRoundIndexRef.current &&
        !prizeOnlyPatch &&
        !ladderOnlyPatch
      ) {
        showToast(
          'Live round settings are locked — pick another round to edit its pattern. The live mix stays put.',
          'info',
        );
        return;
      }
      setEventRounds((prev) => {
        const r = prev[roundIndex];
        if (!r) return prev;
        let updated: EventRound = { ...r, ...patch };
        if (patch.poolLayout && patch.poolLayout !== r.poolLayout) {
          updated = { ...updated, savedMixSnapshot: undefined };
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'prize')) {
          // Don't trim while typing — trailing spaces are needed to enter the next word.
          const nextPrize =
            typeof patch.prize === 'string' ? patch.prize.slice(0, 120) : '';
          updated = { ...updated, prize: nextPrize || undefined };
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'patternPrizeLadder')) {
          const ladder = normalizePatternPrizeLadder(patch.patternPrizeLadder);
          updated = {
            ...updated,
            patternPrizeLadder: ladder && ladder.length >= 2 ? ladder : undefined,
          };
        }
        if (patch.bingoPattern != null && patch.bingoPattern !== 'custom' && patch.bingoPattern !== 'composite') {
          updated = {
            ...updated,
            customPatternMask: undefined,
            customPatternName: undefined,
            patternComposite: undefined,
          };
        }
        if (patch.bingoPattern != null && patch.bingoPattern !== 'line') {
          updated = { ...updated, linesRequired: undefined };
        }
        if (patch.bingoPattern != null && patch.bingoPattern !== 'custom') {
          updated = {
            ...updated,
            customMatchReverse: undefined,
            customMatchAllowRotation: undefined,
            customMatchAllowMirror: undefined,
            customMatchAnywhere: undefined,
            customPatternName: undefined,
          };
        }
        if (patch.bingoPattern === 'custom') {
          updated = { ...updated, patternComposite: undefined };
        }
        if (patch.bingoPattern === 'composite') {
          updated = { ...updated, customPatternMask: undefined, customPatternName: undefined };
          if (!updated.patternComposite) {
            const d = normalizePatternComposite(DEFAULT_COMPOSITE_SPEC);
            if (d) updated = { ...updated, patternComposite: d };
          }
        }
        const next = [...prev];
        next[roundIndex] = updated;
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        if (roundIndex === currentRoundIndexRef.current && !prizeOnlyPatch) {
          applyRoundBingoToHost(updated);
        }
        return next;
      });
    },
    [roomId, applyRoundBingoToHost, showToast],
  );

  const openCompositeForRound = useCallback((roundIndex: number) => {
    if (
      gameStateRef.current === 'playing' &&
      roundIndex === currentRoundIndexRef.current
    ) {
      showToast(
        'Live round settings are locked — pick another round to edit its pattern. The live mix stays put.',
        'info',
      );
      return;
    }
    compositeEditRoundIndexRef.current = roundIndex;
    const r = eventRoundsRef.current[roundIndex];
    const spec =
      normalizePatternComposite(r?.patternComposite) ??
      normalizePatternComposite(DEFAULT_COMPOSITE_SPEC);
    if (spec) setPatternComposite(spec);
    setCombinedPatternModalOpen(true);
  }, [showToast]);

  const commitPatternComposite = useCallback(
    (next: PatternCompositeSpec) => {
      const n = normalizePatternComposite(next);
      if (!n) return;
      const idx = compositeEditRoundIndexRef.current;
      if (
        gameStateRef.current === 'playing' &&
        idx === currentRoundIndexRef.current
      ) {
        showToast(
          'Live round settings are locked — pick another round to edit its pattern. The live mix stays put.',
          'info',
        );
        return;
      }
      handleUpdateRoundBingoFields(idx, {
        bingoPattern: 'composite',
        patternComposite: n,
        customPatternMask: undefined,
      });
      if (idx === currentRoundIndexRef.current) {
        setPatternComposite(n);
        setPattern('composite');
      }
    },
    [handleUpdateRoundBingoFields, showToast],
  );

  /**
   * Resolve round playlistIds → mix rows in stored order (B–O column order for 5×15).
   * Prefer Tempo Library (catalog) when the same Spotify id appears in both libraries so
   * tracks load via the catalog endpoint — personal+catalog mixes were losing catalog packs
   * (or fetching them as personal) when ids overlapped or URI forms differed.
   */
  const resolveMixPlaylistRowsForRound = useCallback(
    (round: EventRound): Playlist[] | null => {
      const wanted = round.playlistIds || [];
      if (!wanted.length) return null;

      const merged: Playlist[] = [];
      const missing: string[] = [];

      for (let i = 0; i < wanted.length; i++) {
        const rawId = wanted[i];
        if (isLeftoversPlaylistId(rawId)) {
          merged.push(leftoversVirtualPlaylist);
          continue;
        }
        if (isRequestsPlaylistId(rawId)) {
          merged.push(requestsVirtualPlaylist);
          continue;
        }
        const canon = canonicalPlaylistIdForMatch(String(rawId));
        const fromCatalog = catalogPackOptions.find(
          (p) => canonicalPlaylistIdForMatch(String(p.id)) === canon,
        );
        if (fromCatalog) {
          merged.push({ ...fromCatalog, catalog: true });
          continue;
        }
        const fromLibrary = playlistsForRoundPlanner.find(
          (p) => canonicalPlaylistIdForMatch(String(p.id)) === canon,
        );
        if (fromLibrary) {
          merged.push(
            fromLibrary.catalog === true ? { ...fromLibrary, catalog: true } : fromLibrary,
          );
          continue;
        }
        missing.push((round.playlistNames || [])[i] || String(rawId));
      }

      if (missing.length > 0) {
        console.warn(
          '[resolveMixPlaylistRowsForRound] unresolved playlist(s) for',
          round.name,
          missing,
        );
        return null;
      }
      return merged;
    },
    [playlistsForRoundPlanner, catalogPackOptions, leftoversVirtualPlaylist, requestsVirtualPlaylist],
  );

  /** Load a round's playlists into the host mix selection (finalize / Save round use this list). Does not change round status. */
  const applyRoundPlaylistsToMixSelection = useCallback(
    (round: EventRound) => {
      const merged = resolveMixPlaylistRowsForRound(round);
      if (!merged) return false;
      const libraryRows = merged.filter((p) => p.catalog !== true);
      const catalogRows = merged.filter((p) => p.catalog === true);
      setSelectedPlaylists(libraryRows);
      setSelectedCatalogPlaylists(catalogRows);
      return true;
    },
    [resolveMixPlaylistRowsForRound],
  );

  /** Sync mix + fetch tracks for this round. Pass roundOverride right after add/remove — ref lags one commit. */
  const syncMixFromRound = useCallback(
    (roundIndex: number, roundOverride?: EventRound) => {
      const round = roundOverride ?? eventRoundsRef.current[roundIndex];
      if (!round || !(round.playlistIds || []).length) return;
      setRoundBuilderFocusIndex(roundIndex);
      applyRoundPlaylistsToMixSelection(round);
      const merged = resolveMixPlaylistRowsForRound(round);
      if (merged?.length) {
        void generateSongListRef.current({ reason: 'selection', playlists: merged });
      }
    },
    [applyRoundPlaylistsToMixSelection, resolveMixPlaylistRowsForRound],
  );

  /** Resolve a library, YouTube, or catalog pack row for round bucket add/remove. */
  const resolvePlaylistForRoundAssign = useCallback(
    (playlistId: string): Playlist | undefined => {
      if (isLeftoversPlaylistId(playlistId)) {
        return leftoversVirtualPlaylist;
      }
      if (isRequestsPlaylistId(playlistId)) {
        return requestsVirtualPlaylist;
      }
      const canon = canonicalPlaylistIdForMatch(String(playlistId));
      const fromLibrary = playlistsForRoundPlanner.find(
        (p) => canonicalPlaylistIdForMatch(String(p.id)) === canon,
      );
      if (fromLibrary) return fromLibrary;
      const fromCatalog = catalogPackOptions.find(
        (p) => canonicalPlaylistIdForMatch(String(p.id)) === canon,
      );
      return fromCatalog ? { ...fromCatalog, catalog: true } : undefined;
    },
    [playlistsForRoundPlanner, catalogPackOptions, leftoversVirtualPlaylist, requestsVirtualPlaylist],
  );

  /**
   * Explicit host action: refresh one assigned playlist’s title / description / track list
   * from Spotify (or YT/Apple). Never used for shelf auto-hydrate.
   */
  const refreshRoundAssignedPlaylist = useCallback(
    async (playlistId: string) => {
      const playlist = resolvePlaylistForRoundAssign(playlistId);
      if (!playlist) {
        showToast('That playlist is not in your library.', 'error');
        return;
      }
      if (isLeftoversPlaylistId(playlist.id) || isRequestsPlaylistId(playlist.id)) {
        showToast('Virtual round playlists refresh from tonight’s game, not Spotify.', 'info');
        return;
      }
      if (refreshingAssignedPlaylistId) return;

      const id = String(playlist.id);
      const canon = canonicalPlaylistIdForMatch(id);
      setRefreshingAssignedPlaylistId(id);

      const yt = playlist.youtubeMusic === true;
      const apple = playlist.appleMusic === true;
      const catalog = playlist.catalog === true;

      try {
        let nextName = playlist.name;
        let nextDescription =
          typeof playlist.description === 'string' ? playlist.description : undefined;
        let nextListedTracks =
          typeof playlist.tracks === 'number' && Number.isFinite(playlist.tracks)
            ? playlist.tracks
            : 0;
        let tracksLoaded = 0;

        // 1) Metadata (Spotify / catalog) — title, description, listed total.
        if (!yt && !apple) {
          const metaRes = await hostFetch(
            `${API_BASE || ''}/api/spotify/playlist-metadata/${encodeURIComponent(id)}?allowLive=1`,
            { cache: 'no-store' },
          );
          const metaJson = (await metaRes.json().catch(() => ({}))) as {
            success?: boolean;
            playlist?: {
              id?: string;
              name?: string;
              description?: string | null;
              tracks?: number;
            };
            message?: string;
            error?: string;
          };
          if (!metaRes.ok) {
            throw new Error(
              metaJson.message ||
                metaJson.error ||
                `Could not refresh playlist details (${metaRes.status}).`,
            );
          }
          if (metaJson.playlist) {
            if (typeof metaJson.playlist.name === 'string' && metaJson.playlist.name.trim()) {
              nextName = metaJson.playlist.name.trim();
            }
            if (typeof metaJson.playlist.description === 'string') {
              nextDescription = metaJson.playlist.description;
            }
            if (
              typeof metaJson.playlist.tracks === 'number' &&
              Number.isFinite(metaJson.playlist.tracks) &&
              metaJson.playlist.tracks >= 0
            ) {
              nextListedTracks = metaJson.playlist.tracks;
            }
            playlistDescResolvedRef.current.add(canon);
          }
        }

        // 2) Full track list with refresh=1 (bypass Tempo track cache).
        // allowLive lets this one playlist load while another round is playing.
        const qs = new URLSearchParams();
        if (nextName) qs.set('playlistName', nextName);
        qs.set('refresh', '1');
        qs.set('allowLive', '1');
        const q = qs.toString();
        const tracksUrl = yt
          ? `${API_BASE || ''}/api/youtube/music/playlist/${encodeURIComponent(id)}/items?${q}`
          : apple
            ? `${API_BASE || ''}/api/apple/music/playlist/${encodeURIComponent(id)}/tracks?${q}`
            : catalog
              ? `${API_BASE || ''}/api/spotify/catalog/playlist/${encodeURIComponent(id)}/tracks?${q}`
              : `${API_BASE || ''}/api/spotify/playlist-tracks/${encodeURIComponent(id)}?${q}`;
        const tracksRes = await hostFetch(tracksUrl, { cache: 'no-store' });
        const tracksJson = (await tracksRes.json().catch(() => ({}))) as {
          success?: boolean;
          tracks?: Song[];
          message?: string;
          error?: string;
          fromTracksCache?: boolean;
          stale?: boolean;
          upstreamUnavailable?: boolean;
          fromOrgTeammateCache?: boolean;
          fromOrgPrepSnapshot?: boolean;
          fromAdminHostCache?: boolean;
          fromAdminPrepSnapshot?: boolean;
          cacheMessage?: string;
          loadStats?: PlaylistLoadStats;
        };
        if (!tracksRes.ok && !tracksJson.success) {
          throw new Error(
            tracksJson.message ||
              tracksJson.error ||
              `Could not refresh tracks (${tracksRes.status}).`,
          );
        }
        const songs = Array.isArray(tracksJson.tracks) ? tracksJson.tracks : [];
        const fromOrgShare =
          tracksJson.fromOrgTeammateCache === true ||
          tracksJson.fromOrgPrepSnapshot === true ||
          tracksJson.fromAdminHostCache === true ||
          tracksJson.fromAdminPrepSnapshot === true;
        // Own Tempo DB / upstream-unavailable soft responses: keep going if we got tracks,
        // but never replace a working mix with an empty list.
        if (songs.length === 0) {
          throw new Error(
            tracksJson.cacheMessage ||
              'Spotify returned no playable tracks for this playlist (or Tempo has no co-host cache). Check playlist access, then try again.',
          );
        }
        tracksLoaded = songs.length;
        if (tracksLoaded > 0) {
          nextListedTracks = Math.max(nextListedTracks, tracksLoaded);
        }

        const patchPlaylist = (p: Playlist): Playlist => {
          if (canonicalPlaylistIdForMatch(String(p.id)) !== canon) return p;
          return {
            ...p,
            name: nextName,
            ...(nextDescription !== undefined ? { description: nextDescription } : {}),
            tracks: nextListedTracks,
            tracksLoaded: tracksLoaded > 0 ? tracksLoaded : p.tracksLoaded,
            hasExplicitTracks: tracksLoaded > 0 ? true : p.hasExplicitTracks,
          };
        };

        setPlaylists((prev) => prev.map(patchPlaylist));
        setSelectedPlaylists((prev) => prev.map(patchPlaylist));
        if (!yt && !apple && !catalog && tracksJson.loadStats) {
          applyPlaylistLoadStats(id, tracksJson.loadStats);
        }
        // Put fetched tracks into the prep mix (only when non-empty — never wipe to 0).
        setSongList((prev) => {
          const others = (Array.isArray(prev) ? prev : []).filter(
            (s) => canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')) !== canon,
          );
          const tagged = songs.map((t) => ({
            ...t,
            sourcePlaylistId:
              t.sourcePlaylistId != null && String(t.sourcePlaylistId).trim() !== ''
                ? t.sourcePlaylistId
                : canon,
            sourcePlaylistName:
              typeof t.sourcePlaylistName === 'string' && t.sourcePlaylistName.trim() !== ''
                ? t.sourcePlaylistName
                : nextName,
          }));
          return [...others, ...tagged];
        });
        if (fromOrgShare) {
          showToast(
            tracksJson.cacheMessage ||
              `“${nextName}” isn’t readable on this Spotify account — using a co-host’s cached tracks (${tracksLoaded}). Ask that host to refresh/save if the list changed.`,
            'info',
          );
        } else if (tracksJson.fromTracksCache || tracksJson.stale || tracksJson.upstreamUnavailable) {
          showToast(
            tracksJson.cacheMessage ||
              `Loaded ${tracksLoaded} cached tracks for “${nextName}” (live Spotify list unavailable).`,
            'info',
          );
        }

        // Keep round bucket labels / song counts in sync with the refreshed library row.
        setEventRounds((prev) => {
          let changed = false;
          const next = prev.map((round) => {
            const ids = round.playlistIds || [];
            const idx = ids.findIndex((pid) => canonicalPlaylistIdForMatch(String(pid)) === canon);
            if (idx < 0) return round;
            changed = true;
            const names = [...(round.playlistNames || [])];
            names[idx] = nextName;
            let songCount = 0;
            for (const pid of ids) {
              if (canonicalPlaylistIdForMatch(String(pid)) === canon) {
                songCount += nextListedTracks;
                continue;
              }
              const pl = resolvePlaylistForRoundAssign(String(pid));
              songCount += Math.max(
                0,
                Number(
                  pl?.tracksLoaded != null && pl.tracksLoaded > 0 ? pl.tracksLoaded : pl?.tracks,
                ) || 0,
              );
            }
            const updated: EventRound = {
              ...round,
              playlistNames: names,
              songCount,
            };
            if (round.savedMixSnapshot?.songs?.length) {
              const { savedMixSnapshot: _drop, ...rest } = updated;
              return rest as EventRound;
            }
            return updated;
          });
          if (!changed) return prev;
          try {
            localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
          } catch {
            /* keep memory */
          }
          return next;
        });

        invalidateSetlistBuildCache();
        playlistIdsNeedingTrackRefreshRef.current.add(id);
        playlistIdsNeedingTrackRefreshRef.current.add(canon);
        // Same playlist ids → finalizeMix would reuse the prior finalizedOrder (e.g. 14
        // tracks) and Save round would still fail. Drop that pool so Save reloads tracks.
        clearPrepMixPlaybackState();
        setSongList([]);

        const sourceLabel = yt ? 'YouTube Music' : apple ? 'Apple Music' : 'Spotify';
        if (!fromOrgShare && !tracksJson.fromTracksCache && !tracksJson.stale && !tracksJson.upstreamUnavailable) {
          showToast(
            `Refreshed “${nextName}” from ${sourceLabel}${
              tracksLoaded > 0 ? ` · ${tracksLoaded} tracks` : ''
            }. Re-save the round if it was already saved.`,
            'success',
          );
        }
        addLog(`Refreshed playlist ${id} (${nextName}) from ${sourceLabel}`, 'info');
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not refresh playlist.';
        showToast(msg, 'error');
        addLog(`Playlist refresh failed (${playlistId}): ${msg}`, 'error');
      } finally {
        setRefreshingAssignedPlaylistId(null);
      }
    },
    [
      resolvePlaylistForRoundAssign,
      showToast,
      refreshingAssignedPlaylistId,
      roomId,
      invalidateSetlistBuildCache,
      clearPrepMixPlaybackState,
      applyPlaylistLoadStats,
      addLog,
    ],
  );

  /** During live play, only the round currently being played is locked — all other rounds stay fully editable. */
  const roundLockedForLivePlay = useCallback((roundIndex: number) => {
    return gameStateRef.current === 'playing' && roundIndex === currentRoundIndexRef.current;
  }, []);

  /** Same behavior as dragging a library row into a round bucket (RoundPlanner drop). */
  const addPlaylistToRoundBucket = useCallback(
    (roundIndex: number, playlistId: string) => {
      if (roundLockedForLivePlay(roundIndex)) {
        showToast('That round is live — end the round before changing its playlists. Other rounds stay editable.', 'info');
        return;
      }
      const playlist = resolvePlaylistForRoundAssign(playlistId);
      if (!playlist) return;
      hostSetupUserAssignedRef.current = true;
      const prev = eventRoundsRef.current;
      if (roundIndex < 0 || roundIndex >= prev.length) return;
      const round = prev[roundIndex];
      const newPid = canonicalPlaylistIdForMatch(playlist.id);
      if (round.playlistIds.some((id) => canonicalPlaylistIdForMatch(id) === newPid)) return;
      if (isRequestsPlaylistId(playlist.id)) {
        const existingRequestsRound = prev.findIndex(
          (candidate, index) =>
            index !== roundIndex &&
            (candidate.kind === 'requests' ||
              candidate.playlistIds?.includes(REQUESTS_PLAYLIST_ID)),
        );
        if (existingRequestsRound >= 0) {
          showToast('Requests is already assigned to another round.', 'info');
          return;
        }
        if (round.playlistIds.length > 0) {
          showToast('Requests is a dedicated meta-round. Add it to an empty round.', 'info');
          return;
        }
      }
      if (isLeftoversPlaylistId(playlist.id)) {
        const existingLeftoversRound = prev.findIndex(
          (candidate, index) =>
            index !== roundIndex &&
            (candidate.kind === 'leftovers' ||
              candidate.playlistIds?.includes(LEFTOVERS_PLAYLIST_ID)),
        );
        if (existingLeftoversRound >= 0) {
          showToast('Leftovers is already assigned to another round.', 'info');
          return;
        }
        if (round.playlistIds.length > 0) {
          showToast('Leftovers is a dedicated meta-round. Add it to an empty round.', 'info');
          return;
        }
      }
      const addLayout = roundPoolLayout(round.poolLayout, round.playlistIds?.length ?? 0);
      const maxPlaylists = addLayout === 'columns' ? 5 : 12;
      if ((round.playlistIds?.length ?? 0) >= maxPlaylists) {
        showToast(
          addLayout === 'columns'
            ? 'Five columns uses 5 playlists. Switch this round to One list to blend more.'
            : 'This round already has 12 playlists.',
          'info',
        );
        return;
      }

      const tracks = Math.max(0, Number(playlist.tracks) || 0);
      let updated: EventRound = {
        ...round,
        ...(isLeftoversPlaylistId(playlist.id)
          ? { kind: 'leftovers' as const, name: 'Leftovers' }
          : isRequestsPlaylistId(playlist.id)
            ? { kind: 'requests' as const, name: 'Requests' }
            : {}),
        playlistIds: [...round.playlistIds, playlist.id],
        playlistNames: [...round.playlistNames, playlist.name],
        songCount: round.songCount + tracks,
        status: round.status === 'unplanned' ? 'planned' : round.status,
      };
      if (roundPoolLayout(updated.poolLayout, updated.playlistIds.length) === 'columns') {
        updated = sortRoundPlaylistsByBingoColumns(updated, playlistsForRoundPlanner);
      }
      updated = clearSnapshotIfPlaylistsChanged(updated, round);

      setEventRounds((cur) => {
        if (roundIndex < 0 || roundIndex >= cur.length) return cur;
        const newRounds = [...cur];
        newRounds[roundIndex] = updated;
        const normalized = ensureEventRoundNames(newRounds);
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(normalized));
        } catch (error) {
          console.warn('Failed to save rounds to localStorage:', error);
        }
        return normalized;
      });
      syncMixFromRound(roundIndex, updated);
      // Fresh room: currentRoundIndex starts at -1, and setup readiness (Next on Build
      // rounds) requires a valid prep round. First assignment claims the pointer.
      if (gameStateRef.current !== 'playing') {
        const cur = currentRoundIndexRef.current;
        if (cur < 0 || cur >= prev.length) {
          setCurrentRoundIndex(roundIndex);
        }
      }
    },
    [resolvePlaylistForRoundAssign, playlistsForRoundPlanner, roomId, syncMixFromRound, roundLockedForLivePlay, showToast],
  );

  const removePlaylistFromRoundBucket = useCallback(
    (roundIndex: number, playlistId: string) => {
      if (roundLockedForLivePlay(roundIndex)) {
        showToast('That round is live — end the round before changing its playlists. Other rounds stay editable.', 'info');
        return;
      }
      const prev = eventRoundsRef.current;
      if (roundIndex < 0 || roundIndex >= prev.length) return;
      const round = prev[roundIndex];
      const canon = canonicalPlaylistIdForMatch(String(playlistId));
      const playlistIndex = round.playlistIds.findIndex(
        (id) => canonicalPlaylistIdForMatch(String(id)) === canon,
      );
      if (playlistIndex === -1) return;

      const playlist = resolvePlaylistForRoundAssign(playlistId);
      const playlistTracks = Math.max(0, Number(playlist?.tracks) || 0);
      let updated: EventRound = {
        ...round,
        playlistIds: round.playlistIds.filter((_, i) => i !== playlistIndex),
        playlistNames: round.playlistNames.filter((_, i) => i !== playlistIndex),
        songCount: Math.max(0, round.songCount - playlistTracks),
        status: round.playlistIds.length === 1 ? 'unplanned' : round.status,
      };
      if (isMetaPlaylistId(playlistId)) {
        updated.kind = undefined;
      }
      updated = clearSnapshotIfPlaylistsChanged(updated, round);

      setEventRounds((cur) => {
        if (roundIndex < 0 || roundIndex >= cur.length) return cur;
        const newRounds = [...cur];
        newRounds[roundIndex] = updated;
        const normalized = ensureEventRoundNames(newRounds);
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(normalized));
        } catch (error) {
          console.warn('Failed to save rounds to localStorage:', error);
        }
        return normalized;
      });
      if (updated.playlistIds.length > 0) {
        syncMixFromRound(roundIndex, updated);
      }
    },
    [resolvePlaylistForRoundAssign, roomId, syncMixFromRound, roundLockedForLivePlay, showToast],
  );

  const reorderPlaylistsInRoundBucket = useCallback(
    (roundIndex: number, fromIndex: number, toIndex: number) => {
      if (roundLockedForLivePlay(roundIndex)) {
        showToast('That round is live — end the round before changing its playlists. Other rounds stay editable.', 'info');
        return;
      }
      const prev = eventRoundsRef.current;
      if (roundIndex < 0 || roundIndex >= prev.length) return;
      const round = prev[roundIndex];
      const ids = [...(round.playlistIds || [])];
      if (fromIndex < 0 || fromIndex >= ids.length || toIndex < 0 || toIndex >= ids.length) return;
      if (fromIndex === toIndex) return;
      const [id] = ids.splice(fromIndex, 1);
      ids.splice(toIndex, 0, id);
      let updated = applyPlaylistIdOrder(round, ids, playlistsForRoundPlanner);
      updated = clearSnapshotIfPlaylistsChanged(updated, round);

      setEventRounds((cur) => {
        if (roundIndex < 0 || roundIndex >= cur.length) return cur;
        const newRounds = [...cur];
        newRounds[roundIndex] = updated;
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(newRounds));
        } catch (error) {
          console.warn('Failed to save rounds to localStorage:', error);
        }
        return newRounds;
      });
      syncMixFromRound(roundIndex, updated);
    },
    [playlistsForRoundPlanner, roomId, syncMixFromRound, roundLockedForLivePlay, showToast],
  );

  const handleFocusRoundForLibrary = useCallback((roundIndex: number) => {
    // During live play, currentRoundIndex is the live round pointer — browsing rounds for
    // prep must not move it (it drives round-complete bookkeeping and the live dashboard).
    if (gameStateRef.current !== 'playing') setCurrentRoundIndex(roundIndex);
    setRoundBuilderFocusIndex(roundIndex);
  }, []);

  /** Round shown in the selected-round details panel on the Rounds tab (falls back to Round 1). Uses the prep focus index so browsing/editing rounds mid-game never tracks or moves the live round pointer. */
  const selectedRoundForPanel = useMemo(() => {
    if (eventRounds.length === 0) return null;
    const idx =
      roundBuilderFocusIndex >= 0 && roundBuilderFocusIndex < eventRounds.length
        ? roundBuilderFocusIndex
        : currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
          ? currentRoundIndex
          : 0;
    const round = eventRounds[idx];
    const ids = round.playlistIds || [];
    const names = round.playlistNames || [];
    return {
      index: idx,
      name: round.name,
      status: round.status,
      songCount: round.songCount ?? 0,
      playlists: ids.map((id, i) => {
        const rawId = String(id);
        const playlist = resolvePlaylistForRoundAssign(rawId);
        return {
          id: rawId,
          name: stripTitleFlagPrefix(String(names[i] ?? id), titleFlagStripList),
          trackCount: (() => {
            if (!playlist) return undefined;
            return playlist.tracksLoaded != null && playlist.tracksLoaded > 0
              ? playlist.tracksLoaded
              : playlist.tracks;
          })(),
          canRefresh: !isLeftoversPlaylistId(rawId) && !isRequestsPlaylistId(rawId),
        };
      }),
    };
  }, [
    eventRounds,
    roundBuilderFocusIndex,
    currentRoundIndex,
    titleFlagStripList,
    playlistsForRoundPlanner,
    resolvePlaylistForRoundAssign,
  ]);

  /** Pick a round for advance prep: sync mix + pattern/snippet UI without marking rounds active/completed or leaving Manager. */
  const handleSelectRoundForPrep = useCallback(
    (roundIndex: number) => {
      const cur = currentRoundIndexRef.current;
      const curRound = cur >= 0 ? eventRoundsRef.current[cur] : null;
      // After bingo approve / Back to host, the finished round is completed while the room may
      // still briefly look "playing" — allow switching prep when that round is already done.
      const betweenRoundsAfterBingo = curRound?.status === 'completed';
      if (gameState === 'playing' && !betweenRoundsAfterBingo) {
        hostNotice('End or pause the live game before switching which round you are prepping.');
        return;
      }
      const round = eventRoundsRef.current[roundIndex];
      if (!round || !(round.playlistIds || []).length) {
        hostNotice('Add playlists to this round first.');
        return;
      }
      const ok = applyRoundPlaylistsToMixSelection(round);
      if (!ok) {
        hostNotice(
          'No playlists from this round matched your library. Use Connection to refresh, or re-drag playlists from the library into this bucket.',
        );
        return;
      }
      const mixRows = resolveMixPlaylistRowsForRound(round);
      const switchingRound = roundIndex !== currentRoundIndexRef.current;
      const hasSavedSnapshot =
        eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled) &&
        Boolean(round.savedMixSnapshot?.songs?.length);

      if (switchingRound) {
        clearPrepRoundCallLogUi();
        notifyServerPrepRoundSwitch();
        if (!hasSavedSnapshot) {
          clearPrepMixPlaybackState();
        }
        applyRoundBingoToHost(round, { restorePlaybackFromSnapshot: true });
        setCurrentRoundIndex(roundIndex);
        setRoundBuilderFocusIndex(roundIndex);
        const playlistNames = round.playlistNames.join(', ');
        showToast(`${round.name} — mix loaded for prep (${playlistNames})`, 'success');
        addLog(`Prep select ${round.name}: ${playlistNames}`, 'info');
      } else {
        setCurrentRoundIndex(roundIndex);
        setRoundBuilderFocusIndex(roundIndex);
      }

      if (
        hasSavedSnapshot &&
        mixRows &&
        socket &&
        roomId
      ) {
        void (async () => {
          setSavedRoundRoomSyncBusy(true);
          try {
            const pending = finalizeMixPromiseRef.current;
            if (pending) await pending;
            const fs =
              round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
            const snap = round.savedMixSnapshot!;
            await finalizeMix({
              playlists: mixRows,
              songListOverride: snap.songs.map(cloneSongForSnapshot),
              freeSpace: fs,
              savedRoundId: round.id,
              lockedPlayOrder: snapshotHasLockedPlayOrder(snap)
                ? snap.playOrder.map(cloneSongForSnapshot)
                : undefined,
            });
          } finally {
            setSavedRoundRoomSyncBusy(false);
          }
        })();
      }
    },
    [
      gameState,
      applyRoundPlaylistsToMixSelection,
      resolveMixPlaylistRowsForRound,
      applyRoundBingoToHost,
      clearPrepMixPlaybackState,
      clearPrepRoundCallLogUi,
      notifyServerPrepRoundSwitch,
      showToast,
      addLog,
      socket,
      roomId,
      freeSpaceEnabled,
      finalizeMix,
    ],
  );

  /**
   * Select a round for editing settings (pattern, free space, prize, …).
   * During a live round: focus only — do not swap the mix / finalize / emit set-pattern.
   * Between rounds / waiting: full prep select (loads mix + bingo UI).
   */
  const handleSelectRoundForSettings = useCallback(
    (roundIndex: number) => {
      const cur = currentRoundIndexRef.current;
      const curRound = cur >= 0 ? eventRoundsRef.current[cur] : null;
      const betweenRoundsAfterBingo = curRound?.status === 'completed';
      const liveLocked =
        gameStateRef.current === 'playing' && !betweenRoundsAfterBingo;

      if (liveLocked) {
        if (roundIndex < 0 || roundIndex >= eventRoundsRef.current.length) return;
        const prevFocus = roundBuilderFocusIndexRef.current;
        setRoundBuilderFocusIndex(roundIndex);
        if (roundIndex === prevFocus) return;
        const name = eventRoundsRef.current[roundIndex]?.name ?? `Round ${roundIndex + 1}`;
        if (roundIndex === cur) {
          showToast(`${name} — back to live round settings (mix unchanged)`, 'info');
        } else {
          showToast(
            `${name} settings — live mix stays on ${curRound?.name ?? 'the current round'}`,
            'info',
          );
        }
        return;
      }

      handleSelectRoundForPrep(roundIndex);
    },
    [handleSelectRoundForPrep, showToast],
  );

  /** After reload / restore, pull the active round's playlists into the mix when the mix is still empty. */
  useEffect(() => {
    if (!roomId) return;
    if (currentRoundIndex < 0 || currentRoundIndex >= eventRounds.length) return;
    if (mixPlaylistSelection.length > 0) return;
    const round = eventRounds[currentRoundIndex];
    if (!round || !(round.playlistIds || []).length) return;
    applyRoundPlaylistsToMixSelection(round);
  }, [
    roomId,
    currentRoundIndex,
    eventRounds,
    mixPlaylistSelection.length,
    applyRoundPlaylistsToMixSelection,
  ]);

  const handleSaveRoundAtIndex = async (roundIndex: number): Promise<boolean> => {
    if (!socket || !roomId) {
      hostNotice('Connect to the room first.');
      return false;
    }
    const round0 = eventRoundsRef.current[roundIndex];
    if (!round0 || !(round0.playlistIds || []).length) {
      hostNotice('Assign at least one playlist to this round before saving.');
      return false;
    }
    const savePlaylistCount = (round0.playlistIds || []).length;
    if (!isValidRoundPlaylistCount(savePlaylistCount, round0.poolLayout)) {
      hostNotice(roundPlaylistCountError(savePlaylistCount, round0.poolLayout));
      return false;
    }

    const mixRows = resolveMixPlaylistRowsForRound(round0);
    if (!mixRows || mixRows.length !== (round0.playlistIds || []).length) {
      hostNotice(
        `Could not resolve all playlists for ${round0.name} (${mixRows?.length ?? 0} of ${(round0.playlistIds || []).length}). Open Rounds → Tempo Library (refresh if needed), confirm each pack is still listed, then re-add any missing playlist to this round and Save again.`,
      );
      addLog(
        `Save round blocked: unresolved playlists for ${round0.name} (resolved ${mixRows?.length ?? 0}/${(round0.playlistIds || []).length}).`,
        'warn',
      );
      return false;
    }

    /** Live show: snapshot to local prep only — never finalize-mix (would replace cards + projector mid-round). */
    const isLiveRound = gameState === 'playing';
    const liveRoundIndex = currentRoundIndexRef.current;

    let restoreLiveHostMix: (() => void) | null = null;
    if (isLiveRound) {
      const liveRound =
        liveRoundIndex >= 0 ? eventRoundsRef.current[liveRoundIndex] : null;
      const liveMixSnapshot = mixPlaylistSelectionRef.current.map((p) => ({ ...p }));
      const liveSongListSnapshot = songListRef.current.map(cloneSongForSnapshot);
      const liveFinalizedSnapshot = finalizedOrderRef.current?.map(cloneSongForSnapshot) ?? null;
      restoreLiveHostMix = () => {
        if (liveRound) {
          applyRoundPlaylistsToMixSelection(liveRound);
        } else if (liveMixSnapshot.length > 0) {
          setSelectedPlaylists(liveMixSnapshot.filter((p) => p.catalog !== true));
          setSelectedCatalogPlaylists(liveMixSnapshot.filter((p) => p.catalog === true));
        }
        setSongList(liveSongListSnapshot);
        if (liveFinalizedSnapshot && liveFinalizedSnapshot.length > 0) {
          finalizedOrderRef.current = liveFinalizedSnapshot;
          setFinalizedOrder(liveFinalizedSnapshot);
        }
      };
    } else {
      applyRoundPlaylistsToMixSelection(round0);
    }

    const blockIfFivePlaylistsTooShort = (listToSend: Song[]): boolean => {
      const saveLayout = roundPoolLayout(round0.poolLayout, mixRows.length);
      if (saveLayout !== 'columns' || mixRows.length !== 5) return true;
      const needSlots = resolveColumnSongs({ columnSongs, columnSongsOff, freeSpace: round0.freeSpaceEnabled ?? freeSpaceEnabled }).slots;
      const perListCounts = mixRows.map((pl) => {
        const canon = canonicalPlaylistIdForMatch(String(pl.id));
        const n = listToSend.filter(
          (s) => canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')) === canon,
        ).length;
        return { name: pl.name, count: n };
      });
      const trueShort = perListCounts.filter((p) => p.count < needSlots);
      if (trueShort.length === 0) return true;
      const warnings = trueShort.map(
        (p) =>
          `Playlist "${p.name}" has only ${p.count} track(s) in the mix (needs ${needSlots}). Reload playlists or check tags.`,
      );
      addLog(`Save round blocked: each column playlist needs at least ${needSlots} tracks in the mix.`, 'error');
      warnings.forEach((line) => addLog(`  ${line}`, 'warn'));
      setFiveByFifteenInsufficientModal({ variant: 'blocked', warnings });
      return false;
    };

    setSaveRoundBusy(true);
    try {
      let pool: Song[];

      if (isLiveRound) {
        addLog(
          `Saving ${round0.name} locally only — live round in progress (room, player cards, and projector unchanged).`,
          'info',
        );
        /**
         * Prefer the already-finalized live pool when this round's playlist ids are present on it.
         * Re-fetching via generateSongList during a busy late-join / Start Game window often fails
         * or hangs even though the server already has a valid 75-track pool (Round 5 Wizard of Oz case).
         */
        const livePoolCandidates = [
          ...(finalizedOrderRef.current || []),
          ...(songListRef.current || []),
        ];
        const fromLivePool = songsForRoundFromFinalizedPool(round0, livePoolCandidates);
        const livePoolHasColumns =
          mixRows.length !== 5 ||
          mixRows.every((pl) => {
            const canon = canonicalPlaylistIdForMatch(String(pl.id));
            return (
              fromLivePool.filter(
                (s) => canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')) === canon,
              ).length >= 15
            );
          });
        let listToSend: Song[] = [];
        if (fromLivePool.length > 0 && livePoolHasColumns) {
          listToSend = fromLivePool.map(cloneSongForSnapshot);
          addLog(
            `Save round: using live finalized pool (${listToSend.length} tracks) — skipped playlist re-fetch.`,
            'info',
          );
        } else {
          listToSend = await generateSongList({
            force: true,
            reason: 'finalize',
            playlists: mixRows,
          });
          if (listToSend.length === 0) {
            hostNotice(
              'No songs could be loaded from this round\'s playlists. Check Spotify / YouTube under Connection, then try Save round again.',
            );
            addLog('Save round: no tracks loaded (live/local path).', 'warn');
            return false;
          }
          if (!blockIfFivePlaylistsTooShort(listToSend)) return false;
          if (
            mixRows.length === 5 &&
            !confirmTrackTitleArtistCollisions(listToSend, mixRows)
          ) {
            addLog('Save round cancelled after possible duplicate-track warning.', 'warn');
            return false;
          }
        }
        pool = listToSend.map(cloneSongForSnapshot);
      } else {
        const ok = await finalizeMix({ playlists: mixRows });
        if (!ok) {
          addLog('Save round: finalize did not complete.', 'warn');
          return false;
        }

        const saveMixKey = selectionPlaylistKey(mixRows);
        const orderReady = await ensureFinalizedOrderFromServer(saveMixKey);
        const fo = finalizedOrderRef.current;
        if (!orderReady || !fo || fo.length === 0) {
          hostNotice(
            'The server did not send the finalized playback order in time. Wait until you see “Finalized order received” in the activity log, or tap Finalize mix again, then Save round. Saved rounds must match projector/host playback order, not the longer prep list.',
          );
          addLog('Save round: no finalized playback order after replay request.', 'warn');
          return false;
        }
        pool = fo.map(cloneSongForSnapshot);
      }

      const r = eventRoundsRef.current[roundIndex];
      if (!r) return false;

      const roundScoped = songsForRoundFromFinalizedPool(r, pool).map(cloneSongForSnapshot);
      const savePrefs = { columnSongs, columnSongsOff, listSongs, listSongsOff };
      const saveFree = r.freeSpaceEnabled !== undefined ? r.freeSpaceEnabled : freeSpaceEnabled;
      const { songs: filtered, mode: poolMode } = effectiveBingoPoolSongsForMix(
        mixRows,
        roundScoped.length > 0 ? roundScoped : pool,
        poolPreviewOptsForRound(r, savePrefs, saveFree),
      );
      const filteredSongs = filtered.map((s) => {
        const full =
          roundScoped.find((x) => x.id === s.id) || pool.find((x) => x.id === s.id);
        return cloneSongForSnapshot(full || (s as Song));
      });
      const fs = saveFree;
      const saveSize = livePoolSizeForRound(r, savePrefs, fs);
      const need = saveSize.poolLayout === 'columns' ? saveSize.columnSongSlots * 5 : saveSize.listSongMin;
      if (saveSize.poolLayout === 'columns' && poolMode !== '5x15') {
        hostNotice('Each column still needs enough unique songs. Add tracks or switch this round to One list.');
        return false;
      }
      if (filteredSongs.length < need) {
        const stalePoolHint =
          !isLiveRound && pool.length > 0 && filteredSongs.length === 0
            ? ' The finalized playback pool still looked like a different mix — tap Show Playlists once on the host screen, then Save round again.'
            : '';
        const transientHint =
          filteredSongs.length === 0
            ? ' If Spotify is temporarily unavailable, cached tracks are used when possible — wait a moment and try Save again (no need to reconnect Spotify).'
            : '';
        hostNotice(
          `Only ${filteredSongs.length} of ${need} card-ready tracks loaded for this round. Spotify-listed playlist totals only count once tracks are loaded and deduped.${stalePoolHint}${transientHint} Add playlists or save again after tracks finish loading.`,
        );
        return false;
      }

      const snap: SavedRoundMixSnapshot = {
        savedAt: Date.now(),
        songs: filteredSongs,
        playOrder: shuffleSongsForLockedPlayOrder(filteredSongs),
        mixGeometry:
          poolMode === '5x15' ? '5x15' : poolMode === '1x75' ? '1x75' : deriveMixGeometryForSnapshot(mixRows, filteredSongs.length, saveSize.poolLayout),
        snippetLength,
        randomStarts,
        playlistIdsAtSave: [...(r.playlistIds || [])],
        poolLayout: saveSize.poolLayout,
        columnSongs: saveSize.columnSongSlots,
        listSongs: saveSize.listSongCap,
        listSongMin: saveSize.listSongMin,
      };

      setEventRounds((prev) => {
        if (roundIndex < 0 || roundIndex >= prev.length) return prev;
        const next = [...prev];
        next[roundIndex] = {
          ...next[roundIndex],
          savedMixSnapshot: snap,
          songCount: filteredSongs.length,
          status: next[roundIndex].status === 'active' ? 'active' : 'planned',
        };
        try {
          localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      if (!isLiveRound || roundIndex === liveRoundIndex) {
        setCurrentRoundIndex(roundIndex);
      }
      const liveNote = isLiveRound ? ' — local prep; live round unchanged' : '';
      showToast(`Saved ${r.name} — ${filteredSongs.length} tracks (${snap.mixGeometry})${liveNote}`, 'success');
      addLog(
        `Round snapshot saved: ${r.name}, ${filteredSongs.length} tracks${isLiveRound ? ' (local only, live room untouched)' : ''}`,
        'info',
      );
      return true;
    } finally {
      if (isLiveRound) {
        restoreLiveHostMix?.();
      }
      setSaveRoundBusy(false);
    }
  };

  /** Rounds tab "Save all & go to Game": snapshot every round that needs it (valid 1-or-5
   *  playlist count, not completed, not already saved for the same playlists), then return
   *  to the Game tab. Rounds with invalid counts are skipped with a warning; if any save
   *  fails we stay on the Rounds tab so the host can see what went wrong. */
  const handleSaveAllAndReturnToGame = async () => {
    if (saveAllRoundsBusy || saveRoundBusy) return;

    const isSnapshotCurrent = (r: EventRound | undefined): boolean =>
      !!r &&
      eventRoundSnapshotMeetsSaveThreshold(r, freeSpaceEnabled) &&
      JSON.stringify(r.savedMixSnapshot?.playlistIdsAtSave || []) ===
        JSON.stringify(r.playlistIds || []);

    const rounds = eventRoundsRef.current;
    const eligible: number[] = [];
    const needsFix: string[] = [];
    rounds.forEach((r, i) => {
      // Leftovers / Requests are live meta buckets — not Save-round snapshots. Skip quietly.
      if (
        r.kind === 'leftovers' ||
        r.kind === 'requests' ||
        (r.playlistIds || []).some((id) => isMetaPlaylistId(id))
      ) {
        return;
      }
      const n = (r.playlistIds || []).length;
      if (r.status === 'completed' || n === 0) return;
      if (!isValidRoundPlaylistCount(n, r.poolLayout)) {
        needsFix.push(`${r.name} (${n} playlists)`);
        return;
      }
      if (isSnapshotCurrent(r)) return;
      eligible.push(i);
    });

    if (eligible.length === 0) {
      if (needsFix.length > 0) {
        showToast(`Fix the playlist count before saving: ${needsFix.join(', ')}`, 'warn');
        return;
      }
      onHostGlassNav('game');
      return;
    }

    const wasLive = gameStateRef.current === 'playing';
    const priorRoundIndex = currentRoundIndexRef.current;

    setSaveAllRoundsBusy(true);
    const failed: string[] = [];
    try {
      for (const idx of eligible) {
        const name = eventRoundsRef.current[idx]?.name || `Round ${idx + 1}`;
        setSaveAllRoundsProgress(`Saving ${name}…`);
        const saved = await handleSaveRoundAtIndex(idx);
        if (!saved) failed.push(name);
      }
    } finally {
      setSaveAllRoundsBusy(false);
      setSaveAllRoundsProgress(null);
    }

    /** Single-round save leaves currentRoundIndex on the saved round; after a batch, restore
     *  the host's prior round so the Game tab doesn't open on the last round saved. */
    if (!wasLive) {
      const restoreIdx =
        priorRoundIndex >= 0
          ? priorRoundIndex
          : eventRoundsRef.current.findIndex(
              (r) => r.status !== 'completed' && (r.playlistIds || []).length > 0,
            );
      if (restoreIdx >= 0 && restoreIdx < eventRoundsRef.current.length) {
        setCurrentRoundIndex(restoreIdx);
        applyRoundPlaylistsToMixSelection(eventRoundsRef.current[restoreIdx]);
      }
    }

    const savedCount = eligible.length - failed.length;
    if (failed.length > 0) {
      showToast(
        `Saved ${savedCount} of ${eligible.length} rounds — could not save ${failed.join(', ')}.`,
        'warn',
      );
      return;
    }
    if (needsFix.length > 0) {
      showToast(
        `Saved ${savedCount} round${savedCount === 1 ? '' : 's'} — skipped ${needsFix.join(', ')} (playlist count does not match that round’s layout).`,
        'warn',
      );
    } else {
      showToast(`Saved ${savedCount} round${savedCount === 1 ? '' : 's'}.`, 'success');
    }
    onHostGlassNav('game');
  };

  const handleStartRound = useCallback((roundIndex: number) => {
    const round = eventRounds[roundIndex];
    if (!round || round.playlistIds.length === 0) {
      hostNotice('Please select at least one playlist for this round first.');
      return;
    }
    if (!isValidRoundPlaylistCount(round.playlistIds.length, round.poolLayout)) {
      hostNotice(roundPlaylistCountError(round.playlistIds.length, round.poolLayout));
      return;
    }

    const mixRowsForRound = resolveMixPlaylistRowsForRound(round);
    if (mixRowsNeedHostSpotify(mixRowsForRound)) {
      if (!isSpotifyConnected) {
        connectionModalOpenedByUserRef.current = false;
        setShowConnectionModal(true);
        showToast('Connect Spotify in Connection before starting this round.', 'warn');
        addLog(`${round.name}: blocked — Spotify not connected`, 'warn');
        return;
      }
      if (webApiQuarantine.active) {
        showHostAckNotification({
          id: 'round-start-quarantine',
          title: 'Spotify API cooldown',
          variant: 'warning',
          message:
            'Spotify is in a short cooldown after rate limits. Wait for the timer, then refresh Connection before Start round.',
        });
        return;
      }
    }

    // Mark current round as completed if it exists (recap only on the transition — an
    // already-completed round keeps the played/leftover recap stamped when it finished).
    const updatedRounds = [...eventRounds];
    const prevRoundIndexForPlaylist =
      currentRoundIndex >= 0 &&
      currentRoundIndex < updatedRounds.length &&
      updatedRounds[currentRoundIndex].status !== 'completed'
        ? currentRoundIndex
        : -1;
    if (currentRoundIndex >= 0 && currentRoundIndex < updatedRounds.length) {
      const prevRound = updatedRounds[currentRoundIndex];
      updatedRounds[currentRoundIndex] =
        prevRound.status === 'completed'
          ? prevRound
          : stampRoundPlayRecap(
              { ...prevRound, status: 'completed', completedAt: Date.now() },
              playedInOrderRef.current,
              [finalizedOrderRef.current, prevRound.savedMixSnapshot?.songs],
            );
    }

    updatedRounds[roundIndex] = {
      ...updatedRounds[roundIndex],
      status: 'active',
      startedAt: Date.now(),
    };
    setEventRounds(updatedRounds);
    if (prevRoundIndexForPlaylist >= 0) {
      void ensurePlayedPlaylistForRound(prevRoundIndexForPlaylist);
    }
    setCurrentRoundIndex(roundIndex);

    clearPrepRoundCallLogUi();
    notifyServerPrepRoundSwitch();

    const loaded = applyRoundPlaylistsToMixSelection(round);
    if (loaded) {
      const playlistNames = round.playlistNames.join(', ');
      addLog(`Started ${round.name}: ${playlistNames}`, 'info');
    }

    applyRoundBingoToHost(round, { restorePlaybackFromSnapshot: true });
    const mixRows = resolveMixPlaylistRowsForRound(round);
    const hasSavedSnapshot =
      eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled) &&
      Boolean(round.savedMixSnapshot?.songs?.length);
    const roundMixKey = mixRows ? selectionPlaylistKey(mixRows) : '';
    const cardsAlreadyDealtForRound =
      Boolean(roundMixKey) &&
      mixFinalized &&
      finalizedMixPlaylistKey === roundMixKey &&
      lastFinalizePlaylistKeyRef.current === roundMixKey;

    if (
      loaded &&
      mixRows &&
      socket &&
      roomId &&
      hasSavedSnapshot &&
      !cardsAlreadyDealtForRound
    ) {
      void (async () => {
        setSavedRoundRoomSyncBusy(true);
        try {
          const pending = finalizeMixPromiseRef.current;
          if (pending) await pending;
          const fs =
            round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
          const snap = round.savedMixSnapshot!;
          await finalizeMix({
            playlists: mixRows,
            songListOverride: snap.songs.map(cloneSongForSnapshot),
            freeSpace: fs,
            savedRoundId: round.id,
            lockedPlayOrder: snapshotHasLockedPlayOrder(snap)
              ? snap.playOrder.map(cloneSongForSnapshot)
              : undefined,
          });
        } finally {
          setSavedRoundRoomSyncBusy(false);
        }
      })();
    } else if (loaded && cardsAlreadyDealtForRound) {
      addLog(`${round.name}: Start round — keeping player cards from prep load`, 'info');
    }

    // Store updated rounds
    try {
      localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(updatedRounds));
    } catch (error) {
      console.warn('Failed to save rounds to localStorage:', error);
    }

  }, [
    eventRounds,
    currentRoundIndex,
    applyRoundPlaylistsToMixSelection,
    applyRoundBingoToHost,
    resolveMixPlaylistRowsForRound,
    roomId,
    addLog,
    socket,
    freeSpaceEnabled,
    finalizeMix,
    mixFinalized,
    clearPrepRoundCallLogUi,
    notifyServerPrepRoundSwitch,
    finalizedMixPlaylistKey,
    isSpotifyConnected,
    webApiQuarantine.active,
    showToast,
    showHostAckNotification,
    resolveMixPlaylistRowsForRound,
    ensurePlayedPlaylistForRound,
  ]);

  // Advanced round management functions
  const jumpToRound = useCallback((roundIndex: number) => {
    if (roundIndex >= 0 && roundIndex < eventRounds.length) {
      const round = eventRounds[roundIndex];
      if (round.status !== 'completed' && (round.playlistIds || []).length > 0) {
        handleStartRound(roundIndex);
        addLog(`Jumped to ${round.name}`, 'info');
      }
    }
  }, [eventRounds, handleStartRound]);

  const completeCurrentRound = useCallback(() => {
    setEventRounds((prev) => {
      const cur = currentRoundIndexRef.current;
      if (cur < 0 || cur >= prev.length) return prev;
      if (prev[cur].status === 'completed') return prev;
      const next = [...prev];
      next[cur] = stampRoundPlayRecap(
        { ...next[cur], status: 'completed', completedAt: Date.now() },
        playedInOrderRef.current,
        [finalizedOrderRef.current, next[cur].savedMixSnapshot?.songs],
      );
      try {
        if (roomId) localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      addLog(`Completed ${next[cur].name}`, 'info');
      return next;
    });
    void ensurePlayedPlaylistForRound(currentRoundIndexRef.current);
  }, [roomId, addLog, ensurePlayedPlaylistForRound]);

  const emitRoundPlaybackReset = useCallback(() => {
    if (!socket || !roomId) return false;
    socket.emit('reset-game', { roomId, stopPlayback: true });
    return true;
  }, [socket, roomId]);

  /** Restart Round: keep card assignments + mix; only clear marks/progress/playback. */
  const emitRoundRestartKeepCards = useCallback(() => {
    if (!socket || !roomId) return false;
    socket.emit('restart-game', { roomId, stopPlayback: true });
    return true;
  }, [socket, roomId]);

  const handleRestartRound = useCallback(() => {
    if (
      !window.confirm(
        'Restart this round?\n\nStops playback and clears card progress. The same saved round and player card assignments stay active — use Start Game when ready.',
      )
    ) {
      return;
    }
    if (!emitRoundRestartKeepCards()) {
      showToast('Not connected — cannot restart round', 'error');
      return;
    }
    setRoundComplete(null);
    setRoundWinners([]);
    addLog('Restart round requested (cards kept)', 'info');
  }, [emitRoundRestartKeepCards, addLog, showToast]);

  const handleEndRound = useCallback(() => {
    if (
      !window.confirm(
        'End this round?\n\nStops playback, clears cards, and marks the round complete.',
      )
    ) {
      return;
    }
    if (!emitRoundPlaybackReset()) {
      showToast('Not connected — cannot end round', 'error');
      return;
    }
    completeCurrentRound();
    addLog('Round ended by host', 'info');
  }, [emitRoundPlaybackReset, completeCurrentRound, addLog, showToast]);

  const resetCurrentRound = handleRestartRound;

  const getNextPlannedRound = useCallback(() => {
    const rounds = eventRoundsRef.current;
    if (!rounds.length) return -1;

    const isPlannedRound = (round: EventRound | undefined) =>
      !!round &&
      round.status === 'planned' &&
      isValidRoundPlaylistCount((round.playlistIds || []).length, round.poolLayout);

    const cur = currentRoundIndexRef.current;
    if (cur >= 0) {
      for (let i = cur + 1; i < rounds.length; i += 1) {
        if (isPlannedRound(rounds[i])) return i;
      }
    }

    return rounds.findIndex((round) => isPlannedRound(round));
  }, []);

  const requestGameResetAck = useCallback(async () => {
    if (!socket || !roomId) return false;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const cleanup = () => {
        socket.off('game-reset', onReset);
        window.clearTimeout(timeoutId);
      };
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };
      const onReset = () => finish(true);
      const timeoutId = window.setTimeout(() => finish(false), 12000);

      socket.on('game-reset', onReset);
      socket.emit('reset-game', { roomId, stopPlayback: true });
    });
  }, [socket, roomId]);

  const waitForGameStartedAck = useCallback(async () => {
    if (!socket) return false;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const cleanup = () => {
        socket.off('game-started', onStarted);
        window.clearTimeout(timeoutId);
      };
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };
      const onStarted = () => finish(true);
      const timeoutId = window.setTimeout(() => finish(false), 20000);

      socket.on('game-started', onStarted);
    });
  }, [socket]);

  /** After bingo (or host end): finish current round, load next planned mix, do not Start Game. */
  const handlePrepareNextPlannedRound = useCallback(async () => {
    const nextIndex = getNextPlannedRound();
    if (nextIndex < 0) {
      showToast('No planned round with playlists found.', 'info');
      return;
    }
    const round = eventRoundsRef.current[nextIndex];
    // Wait for reset to finish before revealing the board — otherwise game-restarted
    // can land after reveal-winners-board and snuff the list.
    const resetOk = await requestGameResetAck();
    if (!resetOk) {
      showToast('Not connected — cannot advance rounds', 'error');
      return;
    }
    revealWinnersBoardAfterRound();
    completeCurrentRound();
    jumpToRound(nextIndex);
    setRoundComplete(null);
    setPendingVerification(null);
    setGamePaused(true);
    gameStateRef.current = 'waiting';
    setGameState('waiting');
    setHostGlassNav('game');
    showToast(
      `${round?.name || 'Next round'} ready — winners list stays up until you Set round / Start Game.`,
      'success',
    );
    addLog(`Advanced to ${round?.name || 'next round'} for prep (no auto-start)`, 'info');
  }, [
    getNextPlannedRound,
    requestGameResetAck,
    revealWinnersBoardAfterRound,
    completeCurrentRound,
    jumpToRound,
    showToast,
    addLog,
  ]);

  const handleStartNextPlannedRound = useCallback(async () => {
    const nextIndex = getNextPlannedRound();
    if (nextIndex < 0) {
      handleStartNextRound();
      return;
    }

    const round = eventRoundsRef.current[nextIndex];
    if (!round || !(round.playlistIds || []).length) {
      hostNotice('Add playlists to the next round first.');
      return;
    }

    const mixRows = resolveMixPlaylistRowsForRound(round);
    if (!mixRows) {
      hostNotice(
        'No playlists from the next planned round matched your library. Use Connection to refresh, or re-drag playlists from the library into that bucket.',
      );
      return;
    }

    const freeSpaceForRound =
      round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
    const needsSnapshotTracks = freeSpaceForRound ? 24 : 25;
    const hasSavedSnapshot = Boolean(
      round.savedMixSnapshot?.songs?.length && round.savedMixSnapshot.songs.length >= needsSnapshotTracks,
    );
    if (!hasSavedSnapshot) {
      jumpToRound(nextIndex);
      setRoundComplete(null);
      showToast('Loaded the next planned round for prep. Save the round to enable one-click auto start.', 'info');
      addLog(`Loaded ${round.name} for prep — save the round snapshot to auto-start it next time`, 'warn');
      return;
    }

    const confirmed = window.confirm(
      `Start "${round.name}" now?\n\nThis clears the finished round, loads that round's saved mix, and begins playback.`,
    );
    if (!confirmed) return;

    const needsHostSpotifyForRound = mixRows.some((p) => p.youtubeMusic !== true && p.appleMusic !== true && p.catalog !== true);
    const appleOnlyRound = mixRows.length > 0 && mixRows.every((p) => p.appleMusic === true);
    const hasAnyAppleRound = mixRows.some((p) => p.appleMusic === true);
    if (hasAnyAppleRound && !appleOnlyRound) {
      hostNotice(
        'Apple Music v1 supports Apple-only rounds. Remove Spotify/YouTube playlists from this mix, or use those sources alone.',
      );
      return;
    }
    if (appleOnlyRound && !appleMusicConnected) {
      hostNotice('Apple Music is not connected. Open Settings → Playback & connections and connect Apple Music first.');
      return;
    }
    if (!simulateSpotifyPlayback && needsHostSpotifyForRound && !isSpotifyConnected) {
      hostNotice('Spotify is not connected. Open Settings → Playback & connections and connect Spotify first.');
      return;
    }
    if (!simulateSpotifyPlayback && needsHostSpotifyForRound && !selectedDevice) {
      connectionModalOpenedByUserRef.current = false;
      setShowConnectionModal(true);
      hostNotice(
        'Please select a Spotify playback device first.\n\nPick a device under Playback device in the Connection panel (also under Settings), or open Spotify on your target device and tap Refresh devices.',
      );
      return;
    }
    if (!simulateSpotifyPlayback && needsHostSpotifyForRound && playbackDeviceNotInList) {
      connectionModalOpenedByUserRef.current = false;
      setShowConnectionModal(true);
      hostNotice(
        'Your selected Spotify device is not available right now. Open Spotify on that device, tap Refresh devices in Connection, and pick it again.',
      );
      return;
    }

    const loaded = applyRoundPlaylistsToMixSelection(round);
    if (!loaded) {
      hostNotice(
        'No playlists from the next planned round matched your library. Use Connection to refresh, or re-drag playlists from the library into that bucket.',
      );
      return;
    }

    applyRoundBingoToHost(round, { restorePlaybackFromSnapshot: true });
    setRoundBuilderFocusIndex(nextIndex);
    setCurrentRoundIndex(nextIndex);
    const prevIndexForPlaylist = currentRoundIndexRef.current;
    setEventRounds((prev) => {
      const now = Date.now();
      const next = [...prev];
      const prevIndex = prevIndexForPlaylist;
      if (prevIndex >= 0 && prevIndex < next.length && prevIndex !== nextIndex) {
        next[prevIndex] =
          next[prevIndex].status === 'completed'
            ? next[prevIndex]
            : stampRoundPlayRecap(
                { ...next[prevIndex], status: 'completed', completedAt: now },
                playedInOrderRef.current,
                [finalizedOrderRef.current, next[prevIndex].savedMixSnapshot?.songs],
              );
      }
      if (nextIndex >= 0 && nextIndex < next.length) {
        next[nextIndex] = {
          ...next[nextIndex],
          status: 'active',
          startedAt: now,
          completedAt: undefined,
        };
      }
      try {
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    if (
      prevIndexForPlaylist >= 0 &&
      prevIndexForPlaylist !== nextIndex
    ) {
      void ensurePlayedPlaylistForRound(prevIndexForPlaylist);
    }

    addLog(`Advancing to ${round.name}...`, 'info');
    const resetOk = await requestGameResetAck();
    if (!resetOk) {
      showToast('Timed out while clearing the finished round. Try again.', 'error');
      addLog('Timed out waiting for room reset before starting next planned round', 'error');
      return;
    }

    const liveAck = waitForGameStartedAck();
    const started = await startGame({ roundOverride: round, playlistsOverride: mixRows });
    if (!started) return;

    const liveOk = await liveAck;
    if (!liveOk) {
      showToast('Start Game was sent but the room did not confirm playback. Check host + projector, then retry.', 'error');
      addLog('Timed out waiting for game-started after advancing to next planned round', 'error');
      return;
    }

    setRoundComplete(null);
    addLog(`Started ${round.name}`, 'info');
  }, [
    addLog,
    applyRoundBingoToHost,
    applyRoundPlaylistsToMixSelection,
    appleMusicConnected,
    ensurePlayedPlaylistForRound,
    freeSpaceEnabled,
    getNextPlannedRound,
    handleStartNextRound,
    isSpotifyConnected,
    jumpToRound,
    playbackDeviceNotInList,
    requestGameResetAck,
    resolveMixPlaylistRowsForRound,
    roomId,
    selectedDevice,
    showToast,
    startGame,
    waitForGameStartedAck,
  ]);

  const getRoundStatusSummary = useCallback(() => {
    const completed = eventRounds.filter(r => r.status === 'completed').length;
    const active = eventRounds.filter(r => r.status === 'active').length;
    const planned = eventRounds.filter(r => r.status === 'planned' && (r.playlistIds || []).length > 0).length;
    const unplanned = eventRounds.filter(r => r.status === 'unplanned' || (r.playlistIds || []).length === 0).length;
    
    return { completed, active, planned, unplanned, total: eventRounds.length };
  }, [eventRounds]);

  // Load rounds from localStorage on component mount (browser-local; cloud may overlay after auth).
  useEffect(() => {
    if (!roomId) return;

    try {
      const savedRounds = localStorage.getItem(`event-rounds-${roomId}`);
      if (!savedRounds) return;
      const parsed = JSON.parse(savedRounds);
      const migratedRounds = migrateRawEventRounds(parsed);
      if (migratedRounds.length === 0) return;

      const hostFsDefault = readHostDefaultFreeSpaceFlag();
      const withPromotedStatus = promoteRoundStatusesAfterPrepLoad(migratedRounds, hostFsDefault);

      setEventRounds(withPromotedStatus);
      localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(withPromotedStatus));

      let pickIdx = withPromotedStatus.findIndex((r: EventRound) => r.status === 'active');
      if (pickIdx < 0) {
        pickIdx = withPromotedStatus.findIndex(
          (r: EventRound) =>
            (r.playlistIds || []).length > 0 &&
            eventRoundSnapshotMeetsSaveThreshold(r, hostFsDefault),
        );
      }
      if (pickIdx < 0) {
        // Planned-but-unsaved rounds still count as prep — without this, a refresh
        // resets the pointer and Step 1 pretends nothing was assigned.
        pickIdx = withPromotedStatus.findIndex(
          (r: EventRound) => (r.playlistIds || []).length > 0,
        );
      }
      if (pickIdx >= 0) {
        setCurrentRoundIndex(pickIdx);
      }
    } catch (error) {
      console.warn('Failed to load rounds from localStorage:', error);
    }
  }, [roomId]);

  /** Signed-in hosts: pull newer prep from API (Postgres) so site-data clears can be recovered. */
  useEffect(() => {
    if (!roomId) return;

    if (!hostAccount?.id || !getHostJwt()) {
      setPrepCloudHydrated(true);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const r = await hostFetch(
          `${API_BASE || ''}/api/host/rooms/${encodeURIComponent(roomId)}/prep`,
          { cache: 'no-store' },
        );
        if (cancelled) return;

        if (r.status === 404 || r.status === 503 || !r.ok) {
          setPrepCloudHydrated(true);
          return;
        }

        const data = (await r.json()) as {
          rounds?: unknown;
          currentRoundIndex?: number;
          updatedAt?: string;
          shared?: boolean;
          sourceHostEmail?: string | null;
          sourceHostDisplayName?: string | null;
        };

        const serverTs = data.updatedAt ? Date.parse(data.updatedAt) : NaN;
        const ack = readPrepCloudAckMs(roomId);
        const localRaw = localStorage.getItem(`event-rounds-${roomId}`);
        let hasLocalPrep = false;
        if (localRaw) {
          try {
            const a = JSON.parse(localRaw);
            hasLocalPrep = Array.isArray(a) && a.length > 0;
          } catch {
            hasLocalPrep = false;
          }
        }

        if (!Number.isFinite(serverTs) || serverTs <= ack) {
          setPrepCloudHydrated(true);
          return;
        }

        /** Avoid overwriting unsynced local prep when the host signs in mid-session (ack never set). */
        if (ack === 0 && hasLocalPrep) {
          setPrepCloudHydrated(true);
          return;
        }

        const migrated = migrateRawEventRounds(data.rounds);
        if (migrated.length === 0) {
          setPrepCloudHydrated(true);
          return;
        }

        const hostFsDefault = readHostDefaultFreeSpaceFlag();
        const withPromoted = promoteRoundStatusesAfterPrepLoad(migrated, hostFsDefault);

        if (cancelled) return;
        setEventRounds(withPromoted);
        localStorage.setItem(`event-rounds-${roomId}`, JSON.stringify(withPromoted));

        let pickIdx =
          typeof data.currentRoundIndex === 'number' ? data.currentRoundIndex : -1;
        if (pickIdx < 0 || pickIdx >= withPromoted.length) {
          pickIdx = withPromoted.findIndex((rr: EventRound) => rr.status === 'active');
        }
        if (pickIdx < 0) {
          pickIdx = withPromoted.findIndex(
            (rr: EventRound) =>
              (rr.playlistIds || []).length > 0 &&
              eventRoundSnapshotMeetsSaveThreshold(rr, hostFsDefault),
          );
        }
        if (pickIdx < 0) {
          pickIdx = withPromoted.findIndex(
            (rr: EventRound) => (rr.playlistIds || []).length > 0,
          );
        }
        if (pickIdx >= 0) {
          setCurrentRoundIndex(pickIdx);
        }

        writePrepCloudAckMs(roomId, serverTs);
        if (data.shared) {
          const who =
            (typeof data.sourceHostDisplayName === 'string' && data.sourceHostDisplayName.trim()) ||
            (typeof data.sourceHostEmail === 'string' && data.sourceHostEmail.trim()) ||
            'a co-host';
          addLog(`Restored round prep shared by ${who} (org team cloud backup).`, 'info');
        } else {
          addLog('Restored round prep from your Tempo account (cloud backup).', 'info');
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setPrepCloudHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [roomId, hostAccount?.id, addLog]);

  /** Org co-hosts: pull shared patterns/playlists (server also harvests defs from teammate room prep). */
  useEffect(() => {
    if (!hostAccount?.id || !getHostJwt()) {
      orgSharedAssetsHydratedRef.current = false;
      setOrgSharedAssetsReady(false);
      return;
    }
    let cancelled = false;
    orgSharedAssetsHydratedRef.current = false;
    setOrgSharedAssetsReady(false);
    void (async () => {
      // Ensure localStorage libraries are in React state before merge/push.
      setSavedCustomPatterns(getSavedCustomPatterns());
      setSavedCompositePatterns(getSavedCompositePatterns());

      const pulled = await pullOrgSharedHostAssets();
      if (cancelled) return;
      if (pulled.ok) {
        setSavedCustomPatterns(pulled.assets.customPatterns);
        setSavedCompositePatterns(pulled.assets.compositePatterns);
        setOrgSharedPlaylistRefs(pulled.assets.playlistRefs);
        const nCustom = pulled.assets.customPatterns.length;
        const nComposite = pulled.assets.compositePatterns.length;
        const nPl = pulled.assets.playlistRefs.length;
        addLog(
          `Synced org shelf: ${nCustom} custom pattern(s), ${nComposite} combined recipe(s), ${nPl} team playlist(s).`,
          'info',
        );
      } else if (pulled.reason === 'no_org') {
        addLog(
          'Org pattern/playlist sharing needs a Tempo organization — create or join one under Admin, then hard-refresh.',
          'warn',
        );
      } else if (pulled.reason === 'unauthorized') {
        addLog('Sign in with Google (host account) to sync patterns and playlists with co-hosts.', 'warn');
      }

      // Publish this device's localStorage library so teammates pick it up (merge; no deletes).
      const pushed = await pushOrgSharedHostAssets({ mode: 'merge' });
      if (!cancelled && pulled.ok && !pushed) {
        addLog('Could not upload this browser’s patterns to the org shelf (will retry on next save).', 'warn');
      }
      if (!cancelled) {
        orgSharedAssetsHydratedRef.current = true;
        setOrgSharedAssetsReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hostAccount?.id, addLog]);

  /** After local pattern library changes, push full lists to the org shelf (deletes included). */
  useEffect(() => {
    if (!hostAccount?.id || !getHostJwt() || !orgSharedAssetsHydratedRef.current) return;
    if (orgSharedPushTimerRef.current) clearTimeout(orgSharedPushTimerRef.current);
    orgSharedPushTimerRef.current = setTimeout(() => {
      void pushOrgSharedHostAssets({ mode: 'replace' });
    }, 900);
    return () => {
      if (orgSharedPushTimerRef.current) clearTimeout(orgSharedPushTimerRef.current);
    };
  }, [savedCustomPatterns, savedCompositePatterns, hostAccount?.id]);

  /** Push round-assigned playlist ids to the org shelf once prep is ready (merge). */
  useEffect(() => {
    if (!hostAccount?.id || !getHostJwt() || !prepCloudHydrated || !orgSharedAssetsReady) {
      return;
    }
    const refs: OrgSharedPlaylistRef[] = [];
    for (const round of eventRounds) {
      const ids = round.playlistIds || [];
      const names = round.playlistNames || [];
      const snapshotCounts = new Map<string, number>();
      for (const song of round.savedMixSnapshot?.songs || []) {
        const pid = String(song.sourcePlaylistId || '').trim();
        if (!pid || pid.startsWith('__')) continue;
        snapshotCounts.set(pid, (snapshotCounts.get(pid) || 0) + 1);
      }
      for (let i = 0; i < ids.length; i++) {
        const id = String(ids[i] || '').trim();
        if (!id || id.startsWith('__')) continue;
        const canon = canonicalPlaylistIdForMatch(id);
        const fromSnap = snapshotCounts.get(id) || snapshotCounts.get(canon) || 0;
        refs.push({
          id,
          name: typeof names[i] === 'string' && names[i].trim() ? names[i].trim() : 'Team playlist',
          tracks: fromSnap,
          updatedAt: Date.now(),
        });
      }
    }
    if (refs.length === 0) return;
    void pushOrgSharedHostAssets({ mode: 'merge', playlistRefs: refs, includePatterns: false });
  }, [eventRounds, prepCloudHydrated, orgSharedAssetsReady, hostAccount?.id]);

  /**
   * Inject org playlist refs into the visible library without waiting for another Spotify list fetch.
   * HARD BAN: do not batch-fetch Spotify here for tracks:0 shelf rows (Oct 2026 429).
   * Counts stay DB/snapshot; live Spotify only when the host selects/refreshes a playlist.
   */
  useEffect(() => {
    if (orgSharedPlaylistRefs.length === 0) return;
    // Prefer counts from this room's saved-round snapshots when shelf still says 0.
    const snapshotCounts = new Map<string, number>();
    for (const round of eventRoundsRef.current) {
      for (const song of round.savedMixSnapshot?.songs || []) {
        const pid = String(song.sourcePlaylistId || '').trim();
        if (!pid || pid.startsWith('__')) continue;
        const canon = canonicalPlaylistIdForMatch(pid);
        snapshotCounts.set(canon, (snapshotCounts.get(canon) || 0) + 1);
      }
    }
    setPlaylists((prev) => {
      const byId = new Map(prev.map((p) => [canonicalPlaylistIdForMatch(String(p.id)), { ...p }]));
      let changed = false;
      for (const ref of orgSharedPlaylistRefs) {
        const id = String(ref.id || '').trim();
        if (!id || id.startsWith('__')) continue;
        const canon = canonicalPlaylistIdForMatch(id);
        const existing = byId.get(canon);
        const snapCount = snapshotCounts.get(canon) || 0;
        const refTracks = typeof ref.tracks === 'number' ? ref.tracks : 0;
        const bestListed = Math.max(refTracks, snapCount);
        if (existing) {
          let next = existing;
          if (!existing.orgShared) {
            next = { ...next, orgShared: true };
          }
          const prevListed = Math.max(0, Number(existing.tracks) || 0);
          if (bestListed > prevListed && (existing.tracksLoaded == null || existing.tracksLoaded <= 0)) {
            next = { ...next, tracks: bestListed };
          }
          if (next !== existing) {
            byId.set(canon, next);
            changed = true;
          }
          continue;
        }
        byId.set(canon, {
          id,
          name: ref.name || 'Team playlist',
          tracks: bestListed,
          description: 'Shared by a co-host in your organization',
          orgShared: true,
        });
        changed = true;
      }
      return changed ? Array.from(byId.values()) : prev;
    });
  }, [orgSharedPlaylistRefs]);

  /** Load saved host defaults: localStorage immediately, then the DB copy (cross-device source of truth). */
  useEffect(() => {
    if (!hostAccount?.id) return;
    const hostId = hostAccount.id;
    hostPrefsHydratedRef.current = false;
    const apply = (p: Partial<HostPreferencesV1>) => {
      if (p.snippetLength != null) setSnippetLength(p.snippetLength);
      if (p.randomStarts != null) setRandomStarts(p.randomStarts);
      if (p.publicDisplayFontSize != null) setPublicDisplayFontSize(p.publicDisplayFontSize);
      if (p.publicDisplayTitleRevealMode != null) {
        setPublicDisplayTitleRevealMode(p.publicDisplayTitleRevealMode);
      }
      if (p.letterRevealIntervalSec != null) setLetterRevealIntervalSec(p.letterRevealIntervalSec);
      if (p.publicDisplayLetterRevealToast != null) {
        setPublicDisplayLetterRevealToast(p.publicDisplayLetterRevealToast);
      }
      if (p.freeSpaceEnabled != null) setFreeSpaceEnabled(p.freeSpaceEnabled);
      if (p.venueSpotifyJamMode != null) setVenueSpotifyJamMode(p.venueSpotifyJamMode);
      if (p.autoCreatePlayedSpotifyPlaylist != null) {
        setAutoCreatePlayedSpotifyPlaylist(p.autoCreatePlayedSpotifyPlaylist);
      }
      if (p.playlistTitleFlags != null) setPlaylistTitleFlags(p.playlistTitleFlags);
      if (p.bingoColumnLetters != null) setBingoColumnLetters(p.bingoColumnLetters);
      if (p.maxPlayerBingoCards != null) setMaxPlayerBingoCards(p.maxPlayerBingoCards);
      if (p.bingoWinPolicy != null) setBingoWinPolicy(p.bingoWinPolicy);
      if (typeof p.oneWinPerRound === 'boolean') setOneWinPerRound(p.oneWinPerRound);
      if (p.columnSongs != null) setColumnSongs(p.columnSongs);
      if (typeof p.columnSongsOff === 'boolean') setColumnSongsOff(p.columnSongsOff);
      if (p.listSongs != null) setListSongs(p.listSongs);
      if (typeof p.listSongsOff === 'boolean') setListSongsOff(p.listSongsOff);
      if (typeof p.preferCleanRecordings === 'boolean') setPreferCleanRecordings(p.preferCleanRecordings);
      if (typeof p.printCardLogo === 'boolean') setPrintCardLogo(p.printCardLogo);
      if (p.gameLayout != null) setGameLayout(p.gameLayout);
    };
    apply(loadHostPreferences(hostId));
    hostPrefsHydratedRef.current = true;
    setHostPrefsHydrationNonce((n) => n + 1);

    let cancelled = false;
    if (getHostJwt()) {
      void (async () => {
        try {
          const r = await hostFetch(`${API_BASE || ''}/api/host/preferences`);
          if (!r.ok || cancelled) return;
          const d = (await r.json()) as { preferences?: unknown };
          const serverPrefs = sanitizeHostPreferences(d?.preferences);
          if (cancelled || Object.values(serverPrefs).every((v) => v == null)) return;
          apply(serverPrefs);
          saveHostPreferences(hostId, serverPrefs);
          setHostPrefsHydrationNonce((n) => n + 1);
        } catch {
          /* offline or server without DB — localStorage copy stands */
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [hostAccount?.id]);

  /** Persist host defaults whenever controls change (localStorage cache + debounced DB save). */
  useEffect(() => {
    if (!hostAccount?.id || !hostPrefsHydratedRef.current) return;
    const prefs = {
      snippetLength,
      randomStarts,
      publicDisplayFontSize,
      publicDisplayTitleRevealMode,
      letterRevealIntervalSec,
      publicDisplayLetterRevealToast,
      freeSpaceEnabled,
      venueSpotifyJamMode,
      autoCreatePlayedSpotifyPlaylist,
      playlistTitleFlags,
      bingoColumnLetters: normalizeBingoColumnLetters(bingoColumnLetters) ?? DEFAULT_BINGO_COLUMN_LETTERS,
      maxPlayerBingoCards,
      bingoWinPolicy,
      oneWinPerRound,
      columnSongs,
      columnSongsOff,
      listSongs,
      listSongsOff,
      preferCleanRecordings,
      printCardLogo,
      gameLayout,
    };
    saveHostPreferences(hostAccount.id, prefs);
    try {
      localStorage.setItem('game-snippet-length', String(snippetLength));
      localStorage.setItem('game-random-starts', randomStarts);
      localStorage.setItem('bingo-free-space', freeSpaceEnabled ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (getHostJwt()) {
      if (hostPrefsPutTimerRef.current) window.clearTimeout(hostPrefsPutTimerRef.current);
      hostPrefsPutTimerRef.current = window.setTimeout(() => {
        hostPrefsPutTimerRef.current = null;
        void (async () => {
          try {
            await hostFetch(`${API_BASE || ''}/api/host/preferences`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ preferences: { v: 1, ...prefs } }),
            });
          } catch {
            /* offline — localStorage copy stands, retried on next change */
          }
        })();
      }, 1200);
    }
    return () => {
      if (hostPrefsPutTimerRef.current) {
        window.clearTimeout(hostPrefsPutTimerRef.current);
        hostPrefsPutTimerRef.current = null;
      }
    };
  }, [
    hostAccount?.id,
    snippetLength,
    randomStarts,
    publicDisplayFontSize,
    publicDisplayTitleRevealMode,
    letterRevealIntervalSec,
    publicDisplayLetterRevealToast,
    freeSpaceEnabled,
    venueSpotifyJamMode,
    autoCreatePlayedSpotifyPlaylist,
    playlistTitleFlags,
    bingoColumnLetters,
    maxPlayerBingoCards,
    bingoWinPolicy,
    oneWinPerRound,
    columnSongs,
    columnSongsOff,
    listSongs,
    listSongsOff,
    preferCleanRecordings,
    printCardLogo,
    gameLayout,
  ]);

  const songsForNextRoundCleanEdit = useCallback((): { round: EventRound | null; songs: Song[] } => {
    const index = currentRoundIndexRef.current;
    const rounds = eventRoundsRef.current;
    const round = index >= 0 && index < rounds.length ? rounds[index] : null;
    if (!round) return { round: null, songs: [] };
    if (round.savedMixSnapshot?.songs?.length && roundSnapshotMatchesCurrentPlaylists(round)) {
      return {
        round,
        songs: playbackOrderForSnapshot(round.savedMixSnapshot).filter((song) => song && song.id),
      };
    }
    const roundKey = selectionPlaylistKey((round.playlistIds || []).map((id) => ({ id })));
    const loaded = finalizedOrderRef.current;
    if (loaded && loaded.length > 0 && finalizedOrderPlaylistKeyRef.current === roundKey) {
      return { round, songs: loaded.filter((song) => song && song.id) };
    }
    return { round, songs: [] };
  }, []);

  const findCleanRecordings = useCallback(() => {
    if (!socket || !roomId) {
      showToast('Open a room first.', 'info');
      return;
    }
    const { round, songs } = songsForNextRoundCleanEdit();
    if (!round) {
      showToast('Set a round as next before looking for clean recordings.', 'info');
      return;
    }
    if (!songs.length) {
      showToast(
        `${labelForCleanEditRound(round)} is next, but that mix is not loaded. Set it as next again, then try the check.`,
        'info',
      );
      return;
    }
    if (!songs.some((song) => song.explicit === true)) {
      showToast(`${round.name} has no explicit songs to swap.`, 'info');
      return;
    }
    setCleanEditBusy(true);
    const onFound = (payload: {
      ok?: boolean;
      message?: string;
      proposals?: CleanEditProposal[];
      rateLimited?: boolean;
    }) => {
      window.clearTimeout(timeoutId);
      setCleanEditBusy(false);
      if (!payload?.ok) {
        showToast(payload?.message || 'Could not look up clean recordings.', 'warn');
        return;
      }
      const remembered = hostAccount?.id ? loadRememberedCleanSwaps(hostAccount.id) : {};
      const proposals = (payload.proposals || []).map((row) => {
        const prior = remembered[row.fromId];
        if (row.confidence === 'none' && prior?.match) {
          return { ...prior, fromName: row.fromName, fromArtist: row.fromArtist, confidence: 'high' as const };
        }
        return row;
      });
      setCleanEditRateLimited(payload.rateLimited === true);
      cleanEditRoundIndexRef.current = currentRoundIndexRef.current;
      setCleanEditRoundLabel(round ? labelForCleanEditRound(round) : '');
      setCleanEditReview(proposals);
    };
    const timeoutId = window.setTimeout(() => {
      socket.off('clean-edits-found', onFound);
      setCleanEditBusy((busy) => {
        if (busy) showToast('The clean-recording lookup took too long. Try again in a moment.', 'warn');
        return false;
      });
    }, 45000);
    socket.once('clean-edits-found', onFound);
    socket.emit('find-clean-edits', {
      roomId,
      songs: songs.map((song) => ({
        id: song.id,
        name: song.name,
        artist: song.artist,
        explicit: song.explicit === true,
        duration_ms: song.duration,
      })),
    });
  }, [socket, roomId, songsForNextRoundCleanEdit, hostAccount?.id, showToast]);

  const useCleanRecordings = useCallback(
    async (selected: CleanEditProposal[]) => {
      if (currentRoundIndexRef.current !== cleanEditRoundIndexRef.current) {
        setCleanEditReview(null);
        showToast('That check was for a different round. Nothing was changed.', 'info');
        return;
      }
      const { songs: base } = songsForNextRoundCleanEdit();
      if (!base.length) {
        showToast('That round’s songs are not loaded. Nothing was changed.', 'warn');
        return;
      }
      const swapped = applyCleanEditProposals(base, selected);
      if (hostAccount?.id) {
        const remembered = loadRememberedCleanSwaps(hostAccount.id);
        for (const row of selected) {
          if (row.match) remembered[row.fromId] = row;
        }
        saveRememberedCleanSwaps(hostAccount.id, remembered);
      }
      const roundIndex = currentRoundIndexRef.current;
      const round = roundIndex >= 0 ? eventRoundsRef.current[roundIndex] : null;
      const lockedOrder = round?.savedMixSnapshot
        ? applyCleanEditProposals(round.savedMixSnapshot.playOrder || round.savedMixSnapshot.songs, selected)
        : null;
      if (round?.savedMixSnapshot && lockedOrder) {
        const snapSongs = applyCleanEditProposals(round.savedMixSnapshot.songs, selected);
        setEventRounds((prev) => {
          if (roundIndex < 0 || roundIndex >= prev.length || !prev[roundIndex]?.savedMixSnapshot) return prev;
          const next = [...prev];
          next[roundIndex] = {
            ...next[roundIndex],
            songCount: snapSongs.length,
            savedMixSnapshot: {
              ...next[roundIndex].savedMixSnapshot!,
              songs: snapSongs,
              playOrder: lockedOrder,
            },
          };
          return next;
        });
      }
      setCleanEditBusy(true);
      const ok = await finalizeMix({
        songListOverride: swapped,
        ...(round?.savedMixSnapshot && round.id && lockedOrder
          ? { savedRoundId: round.id, lockedPlayOrder: lockedOrder }
          : {}),
      });
      setCleanEditBusy(false);
      if (ok) {
        setCleanEditReview(null);
        showToast(
          `Using ${selected.length} clean recording${selected.length === 1 ? '' : 's'} in this round.`,
          'info',
        );
      } else {
        showToast('Those clean recordings were not applied. This round is unchanged.', 'warn');
      }
    },
    [songsForNextRoundCleanEdit, hostAccount?.id, finalizeMix, showToast],
  );

  useEffect(() => {
    setCleanEditReview(null);
  }, [currentRoundIndex]);

  /** Sync venue Jam mode to server when pref or socket changes. */
  useEffect(() => {
    if (!socket || !roomId || !hostPrefsHydratedRef.current) return;
    syncVenueSpotifyJamModeToRoom(venueSpotifyJamMode);
  }, [socket, roomId, venueSpotifyJamMode, syncVenueSpotifyJamModeToRoom]);

  /** Sync simulate-playback flag to the room (test mode; not a host preference). */
  useEffect(() => {
    if (!socket || !roomId) return;
    syncSimulateSpotifyPlaybackToRoom(simulateSpotifyPlayback);
  }, [socket, roomId, simulateSpotifyPlayback, syncSimulateSpotifyPlaybackToRoom]);

  /** Re-pick playback device when venue Jam mode toggles. */
  useEffect(() => {
    if (!readHostSpotifyWebEnabled() || devices.length === 0) return;
    const picked = pickPreferredPlaybackDevice(devices, { venueJamMode: venueSpotifyJamMode });
    if (picked && picked.id !== selectedDevice?.id) {
      setSelectedDevice(picked);
      syncSelectedPlaybackDeviceToRoom(picked);
    }
  }, [venueSpotifyJamMode]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: only on mode toggle

  /**
   * Push loaded prefs to the room once socket is ready, and again after each prefs hydration
   * (nonce). Read saved prefs from storage instead of state: this effect's closure can predate
   * the hydration setState (same commit), and pushing the stale defaults (15s letter reveal)
   * to the room made the room-state echo overwrite the host's saved values.
   */
  useEffect(() => {
    if (!socket || !roomId || !hostAccount?.id || !hostPrefsHydratedRef.current) return;
    const saved = loadHostPreferences(hostAccount.id);
    updatePublicDisplayFontSize(saved.publicDisplayFontSize ?? publicDisplayFontSize);
    updatePublicDisplayTitleRevealMode(saved.publicDisplayTitleRevealMode ?? publicDisplayTitleRevealMode);
    updatePublicDisplayLetterRevealInterval(saved.letterRevealIntervalSec ?? letterRevealIntervalSec);
    updatePublicDisplayLetterRevealToast(saved.publicDisplayLetterRevealToast ?? publicDisplayLetterRevealToast);
    updateBingoColumnLetters(saved.bingoColumnLetters ?? bingoColumnLetters);
    updateMaxPlayerBingoCards(saved.maxPlayerBingoCards ?? maxPlayerBingoCards);
    updateBingoWinPolicy(saved.bingoWinPolicy ?? bingoWinPolicy);
    updateOneWinPerRound(saved.oneWinPerRound ?? oneWinPerRound);
    updatePublicDisplayCallListMode('auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- room sync after socket ready / prefs hydrate
  }, [socket, roomId, hostAccount?.id, hostPrefsHydrationNonce]);

  /** Autosave prep to Tempo account (debounced). */
  useEffect(() => {
    if (!roomId || !prepCloudHydrated || !hostAccount?.id || !getHostJwt()) return;

    if (prepPutTimerRef.current) {
      window.clearTimeout(prepPutTimerRef.current);
      prepPutTimerRef.current = null;
    }

    prepPutTimerRef.current = window.setTimeout(() => {
      prepPutTimerRef.current = null;
      void (async () => {
        try {
          const r = await hostFetch(`${API_BASE || ''}/api/host/rooms/${encodeURIComponent(roomId)}/prep`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rounds: eventRounds,
              currentRoundIndex,
            }),
          });
          if (r.ok) {
            const d = (await r.json()) as { updatedAt?: string };
            const ts = d.updatedAt ? Date.parse(d.updatedAt) : NaN;
            if (Number.isFinite(ts)) writePrepCloudAckMs(roomId, ts);
          } else {
            console.warn(
              `[host prep PUT] ${r.status} for room ${roomId} (${eventRounds.length} rounds)`,
            );
            addLog(
              `Cloud prep sync failed (${r.status}). Round snapshots may stay local-only until this succeeds.`,
              'warn',
            );
          }
        } catch (err) {
          console.warn('[host prep PUT] network error:', err);
          addLog('Cloud prep sync failed (network). Round snapshots may stay local-only.', 'warn');
        }
      })();
    }, 1000);

    return () => {
      if (prepPutTimerRef.current) {
        window.clearTimeout(prepPutTimerRef.current);
        prepPutTimerRef.current = null;
      }
    };
  }, [eventRounds, currentRoundIndex, roomId, hostAccount?.id, prepCloudHydrated]);

  /** Tracks shown in the host bingo pool list (finalized server order, or pre-finalize 1×75/5×15 preview). */
  const bingoPoolPreview = useMemo(() => {
    const round = currentRoundIndex >= 0 ? eventRounds[currentRoundIndex] : null;
    const fs = round?.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
    return computeEffectiveBingoPoolPreview(
      mixPlaylistSelection,
      songList,
      poolPreviewOptsForRound(round, { columnSongs, columnSongsOff, listSongs, listSongsOff }, fs),
    );
  }, [
    mixPlaylistSelection,
    songList,
    currentRoundIndex,
    eventRounds,
    freeSpaceEnabled,
    columnSongs,
    columnSongsOff,
    listSongs,
    listSongsOff,
  ]);

  const finalizedPoolSongs: Song[] = useMemo(() => {
    const ridx = currentRoundIndex;
    const activeRound = ridx >= 0 && ridx < eventRounds.length ? eventRounds[ridx] : null;
    const snapshotMatchesPrep =
      activeRound &&
      mixPlaylistSelection.length > 0 &&
      prepRoundPlaylistOrderMatchesMix(activeRound.playlistIds, mixPlaylistSelection) &&
      eventRoundSnapshotMeetsSaveThreshold(activeRound, freeSpaceEnabled) &&
      roundSnapshotMatchesCurrentPlaylists(activeRound) &&
      (activeRound.savedMixSnapshot?.songs?.length ?? 0) > 0;
    const snapshotSongs = snapshotMatchesPrep ? activeRound!.savedMixSnapshot!.songs : null;

    if (finalizedOrder && finalizedOrder.length > 0) {
      return finalizedOrder;
    }
    if (snapshotSongs?.length && !mixFinalized) {
      return snapshotSongs;
    }
    if (mixFinalized) {
      return [];
    }
    if (!songList.length || mixPlaylistSelection.length === 0) {
      return songList;
    }
    return bingoPoolPreview.pool as Song[];
  }, [
    mixFinalized,
    finalizedOrder,
    songList,
    mixPlaylistSelection,
    bingoPoolPreview,
    currentRoundIndex,
    eventRounds,
    freeSpaceEnabled,
    gameState,
    currentSong,
  ]);

  /** Tracks already played in pool order (for bingo pool checkmarks). */
  const bingoPoolPlayedSongIds = useMemo(() => {
    const set = new Set<string>();
    const curId = currentSong?.id;
    const curIdx = curId ? finalizedPoolSongs.findIndex((s) => s.id === curId) : -1;
    if (curIdx > 0) {
      for (let i = 0; i < curIdx; i++) set.add(finalizedPoolSongs[i].id);
    }
    for (const p of playedInOrder) set.add(p.id);
    return set;
  }, [finalizedPoolSongs, currentSong?.id, playedInOrder]);

  const bingoPoolUiShowsPreFinalizeSubset =
    !mixFinalized && songList.length > 0 && finalizedPoolSongs.length < songList.length;

  const hasFinalizedSongPool = finalizedPoolSongs.length > 0;
  /** Server said mix is finalized but this UI has no tracks (e.g. client fetches got 429; rare timing). */
  const showFinalizedButEmptyPool = mixFinalized && finalizedPoolSongs.length === 0;

  const bingoPoolSectionTitle = mixFinalized
    ? gameState === 'playing'
      ? `Playback order (${finalizedPoolSongs.length} songs)`
      : `Bingo pool (${finalizedPoolSongs.length} songs)`
    : `Bingo pool (${finalizedPoolSongs.length} songs)`;

  const currentPrepRoundForFinalizeUi =
    currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
      ? eventRounds[currentRoundIndex]
      : undefined;
  const prepRoundPlaylistsMatchMix =
    currentPrepRoundForFinalizeUi == null ||
    prepRoundPlaylistOrderMatchesMix(currentPrepRoundForFinalizeUi.playlistIds, mixPlaylistSelection);
  /** Active round has a usable snapshot and the mix still matches that round's playlist bucket — hide manual Finalize. */
  const savedRoundSnapshotMakesFinalizeRedundant =
    currentPrepRoundForFinalizeUi != null &&
    eventRoundSnapshotMeetsSaveThreshold(currentPrepRoundForFinalizeUi, freeSpaceEnabled) &&
    prepRoundPlaylistsMatchMix &&
    roundSnapshotMatchesCurrentPlaylists(currentPrepRoundForFinalizeUi);

  const hostActiveRoundSummary = useMemo(() => {
    const round =
      currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
        ? eventRounds[currentRoundIndex]
        : null;
    const playlistNames =
      round?.playlistNames?.length
        ? round.playlistNames
        : mixPlaylistSelection.map((p) => p.name);
    const poolCount = finalizedPoolSongs.length;
    const playedCount = playedInOrder.length;
    const remainingCount = Math.max(0, poolCount - playedCount);
    const percentComplete =
      poolCount > 0 ? Math.min(100, Math.round((playedCount / poolCount) * 100)) : 0;
    const roundStatus = round?.status ?? null;
    const roundStatusLabel = (() => {
      switch (roundStatus) {
        case 'active':
          return 'Live';
        case 'completed':
          return 'Completed';
        case 'planned':
          return 'Planned';
        case 'unplanned':
          return 'Draft';
        default:
          return gameState === 'playing' ? 'Live' : gameState === 'ended' ? 'Ended' : '—';
      }
    })();
    const titleRevealLabel =
      publicDisplayTitleRevealMode === 'letter'
        ? `By letter (${letterRevealIntervalSec}s)`
        : publicDisplayTitleRevealMode === 'track_start'
          ? 'Title at clip start'
          : 'Title at clip end';
    const randomStartsLabel =
      randomStarts === 'random'
        ? 'Random start'
        : randomStarts === 'early'
          ? 'Early random'
          : 'Fixed start';
    const playersOnlineCount = Array.from(playerCards.entries()).filter(
      ([id, d]) => d.inPerson === false || joinedPlayersRoster.get(id)?.inPerson === false,
    ).length;
    const lastPlayed =
      playedInOrder.length > 0 ? playedInOrder[playedInOrder.length - 1] : null;
    return {
      roundName: round?.name ?? null,
      roundStatus,
      roundStatusLabel,
      playlistNames,
      patternLabel: hostActivePatternLabel(),
      poolCount,
      playedCount,
      remainingCount,
      percentComplete,
      titleRevealLabel,
      randomStartsLabel,
      mixFinalized,
      savedRound: Boolean(round?.savedMixSnapshot?.songs?.length),
      playersOnlineCount,
      winnersCount: winners.length,
      lastPlayed: lastPlayed
        ? { name: getDisplaySongTitle(lastPlayed.id, lastPlayed.name), artist: lastPlayed.artist }
        : null,
    };
  }, [
    currentRoundIndex,
    eventRounds,
    mixPlaylistSelection,
    pattern,
    finalizedPoolSongs.length,
    playedInOrder,
    mixFinalized,
    gameState,
    publicDisplayTitleRevealMode,
    letterRevealIntervalSec,
    randomStarts,
    playerCards,
    joinedPlayersRoster,
    winners.length,
    getDisplaySongTitle,
    hostActivePatternLabel,
  ]);

  const showPrimaryFinalizeMixButton =
    !mixFinalized && !savedRoundSnapshotMakesFinalizeRedundant && mixPlaylistSelection.length > 0;
  /** Round builder saved this round — host screen is go-live only (no mix/finalize/PDF chrome). */
  const gameTabRoundBuilderReady = savedRoundSnapshotMakesFinalizeRedundant;

  const mixFinalizedForCurrentPrep = useMemo(() => {
    if (!mixFinalized || gameTabRoundBuilderReady) return false;
    const prepKey = selectionPlaylistKey(mixPlaylistSelection);
    if (!prepKey || !finalizedMixPlaylistKey) return false;
    return finalizedMixPlaylistKey === prepKey;
  }, [mixFinalized, gameTabRoundBuilderReady, mixPlaylistSelection, finalizedMixPlaylistKey]);

  /** Saved round or finalized mix for this round's playlists — one host-facing "ready" state. */
  const prepRoundReadyForGoLive = gameTabRoundBuilderReady || mixFinalizedForCurrentPrep;

  /** Step 3 "Set round": make sure the room has this round's cards (saved rounds may not have
   *  been applied to the room yet), then swap the projector from splash to the call list —
   *  column headers show this round's playlists. Start Game / playback are untouched. */
  const handleSetRoundOnDisplay = async () => {
    if (!socket || !roomId) return;
    const ridx = currentRoundIndexRef.current;
    const round =
      ridx >= 0 && ridx < eventRoundsRef.current.length ? eventRoundsRef.current[ridx] : null;

    const mixRows = round ? resolveMixPlaylistRowsForRound(round) : null;
    const roundMixKey = mixRows ? selectionPlaylistKey(mixRows) : '';
    const cardsDealt =
      Boolean(roundMixKey) && mixFinalized && finalizedMixPlaylistKey === roundMixKey;
    const hasSnapshot =
      !!round &&
      eventRoundSnapshotMeetsSaveThreshold(round, freeSpaceEnabled) &&
      Boolean(round.savedMixSnapshot?.songs?.length);

    if (!cardsDealt && hasSnapshot && mixRows && round) {
      setSavedRoundRoomSyncBusy(true);
      try {
        const pending = finalizeMixPromiseRef.current;
        if (pending) await pending;
        const fs =
          round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
        const snap = round.savedMixSnapshot!;
        const ok = await finalizeMix({
          playlists: mixRows,
          songListOverride: snap.songs.map(cloneSongForSnapshot),
          freeSpace: fs,
          savedRoundId: round.id,
          lockedPlayOrder: snapshotHasLockedPlayOrder(snap)
            ? snap.playOrder.map(cloneSongForSnapshot)
            : undefined,
        });
        if (!ok) {
          showToast('Could not push cards to the room — try again or use Build song pool.', 'warn');
          return;
        }
      } finally {
        setSavedRoundRoomSyncBusy(false);
      }
    } else if (!cardsDealt && !hasSnapshot && !mixFinalized) {
      showToast('Build the song pool (or save the round) before setting the round.', 'warn');
      return;
    }

    socket.emit('display-set-round', { roomId });
    showToast('Round set — cards are out and the projector shows the call list.', 'success');
  };

  const setupRoundPlaylistCount =
    currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
      ? eventRounds[currentRoundIndex]?.playlistIds?.length ?? 0
      : 0;

  const setupPlaylistReady =
    mixPlaylistSelection.length > 0 &&
    currentRoundIndex >= 0 &&
    isValidRoundPlaylistCount(
      setupRoundPlaylistCount,
      currentRoundIndex >= 0 ? eventRounds[currentRoundIndex]?.poolLayout : undefined,
    );

  /** Round building lives on the Rounds tab — the cockpit's Step 1 only manages music for
   *  rounds that already exist; with zero prep it points to Rounds instead. */
  const anyRoundHasPlaylists = eventRounds.some((r) => (r.playlistIds?.length ?? 0) > 0);

  /** Why Next is blocked on Build rounds — mode-aware (0 vs 2–4 vs 6+ playlists). */
  /** Round prep already exists when the cockpit loads (refresh / cloud restore): skip the
   *  "build your first round" step and land on the next actionable one. Runs once, and never
   *  when readiness came from this session's own assignments — no yanking the library away. */
  useEffect(() => {
    if (hostSetupStepAutoAdvancedRef.current || hostSetupUserAssignedRef.current) return;
    if (gameState !== 'waiting') return;
    if (!setupPlaylistReady) return;
    hostSetupStepAutoAdvancedRef.current = true;
    if (prepRoundReadyForGoLive) {
      onHostGlassNav('game');
      setHostSetupStep('play');
    } else {
      onHostGlassNav('setup');
      setHostSetupStep('criteria');
    }
  }, [gameState, setupPlaylistReady, prepRoundReadyForGoLive, onHostGlassNav]);

  /** Classic keeps the prep cockpit. Other host layouts use the Game dashboard in waiting too. */
  const showHostSetupCockpit =
    gameState === 'waiting' &&
    !hostRoomHydrating &&
    hostGlassNav === 'game' &&
    gameLayout === 'classic';
  const showGameDashboard =
    hostGlassNav === 'game' &&
    !hostRoomHydrating &&
    (gameState !== 'waiting' || gameLayout !== 'classic');
  const moveRoundLockedIndex = gameState === 'playing' ? currentRoundIndex : null;

  /** Game tab mode banner: same anchor in prep / live / between-rounds states. */
  const gameModeBannerMode: 'prep' | 'live' | 'ended' =
    gameState === 'playing' ? 'live' : gameState === 'ended' ? 'ended' : 'prep';
  const gameModeBannerHint = (() => {
    if (gameState === 'playing') {
      if (bingoVerificationCount > 0) return 'Bingo waiting — verify below.';
      return '';
    }
    if (gameState === 'ended') {
      return getNextPlannedRound() >= 0 ? 'Start the next round when ready.' : 'Build another round, or wrap up.';
    }
    if (!anyRoundHasPlaylists) return 'Add music on Rounds to get started.';
    if (!prepRoundReadyForGoLive) return 'Finish Setup, then start from the bar below.';
    return '';
  })();

  const getBingoPoolTrackCountForRound = useCallback(
    (roundIndex: number) => {
      if (roundIndex < 0 || roundIndex >= eventRounds.length) return 0;
      const round = eventRounds[roundIndex];
      if (!round?.playlistIds?.length) return 0;
      const mixRows = resolveMixPlaylistRowsForRound(round);
      if (!mixRows?.length) return 0;

      const songsForRound =
        songList.length > 0
          ? songList.filter((s) =>
              mixRows.some(
                (pl) =>
                  canonicalPlaylistIdForMatch(pl.id) ===
                  canonicalPlaylistIdForMatch(String(s.sourcePlaylistId || '')),
              ),
            )
          : [];

      if (songsForRound.length > 0) {
        const fs = round.freeSpaceEnabled !== undefined ? round.freeSpaceEnabled : freeSpaceEnabled;
        return computeEffectiveBingoPoolPreview(
          mixRows,
          songsForRound,
          poolPreviewOptsForRound(round, { columnSongs, columnSongsOff, listSongs, listSongsOff }, fs),
        ).pool.length;
      }
      return 0;
    },
    [eventRounds, resolveMixPlaylistRowsForRound, songList, freeSpaceEnabled, columnSongs, columnSongsOff, listSongs, listSongsOff],
  );

  const webApiQuarantineBannerText = useMemo(() => {
    if (webApiQuarantine.active !== true) return null;
    const q = webApiQuarantine;
    const rem = q.remainingSec;
    const remPart =
      rem >= 120
        ? `~${Math.ceil(rem / 60)} min`
        : rem >= 60
          ? `${Math.floor(rem / 60)}m ${rem % 60}s`
          : `${rem}s`;
    const cap = q.inProcessMaxCooldownSec ?? 480;
    const parts: string[] = [
      `Spotify is rate limiting the Web API (HTTP 429). You are not expected to “come back in 12 hours”—TEMPO only spaces out requests on this server (at most ~${Math.ceil(cap / 60)} min between back-off windows), and full playlist data is cached briefly after the first load so finalizing a mix does not re-download the same tracks from Spotify.`,
      `You can often still run a show using the library you already loaded, “Add by link” for a playlist, and device playback while Spotify cools off.`,
      `This burst: ${q.sourceDescription || q.source || 'Spotify Web API'}. Current spacing: ~${remPart}.`,
    ];
    if (q.spotifyRetryAfterSec != null && q.spotifyRetryAfterSec > 0) {
      const s = q.spotifyRetryAfterSec;
      const hours = s / 3600;
      const human =
        hours >= 1
          ? `~${hours.toFixed(1)} h (Spotify’s Retry-After — ${s.toLocaleString()}s)`
          : s >= 60
            ? `~${Math.ceil(s / 60)} min (${s}s)`
            : `${s}s`;
      parts.push(
        `Spotify’s Retry-After can look extreme (${human}). TEMPO does not sleep for that long; the host is not “frozen” for 12+ hours. If API calls still fail, check your app in the Spotify Developer Dashboard and avoid hammering Refresh on the library.`
      );
    } else if (q.spotifyRetryCapped) {
      parts.push(
        `Spotify’s suggested wait was longer than TEMPO’s spacing cap; you may still get 429s from Spotify until their throttling eases.`
      );
    }
    return parts.join(' ');
  }, [webApiQuarantine]);

  const playbackDeviceContent = isSpotifyConnected ? (
    <>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
        }}
      >
        <h3
          style={{
            fontSize: '1.05rem',
            color: '#00ff88',
            margin: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Music className="w-5 h-5" aria-hidden />
          Playback device
        </h3>
        <button type="button" className="disconnect-btn btn" onClick={() => void disconnectSpotify()}>
          Disconnect
        </button>
      </div>
      <label
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
          marginBottom: 12,
          fontSize: '0.88rem',
          color: 'rgba(255,255,255,0.88)',
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={venueSpotifyJamMode}
          onChange={(e) => setVenueSpotifyJamMode(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          <strong>Venue uses Spotify Jam</strong>
        </span>
      </label>
      <label
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
          marginBottom: 12,
          fontSize: '0.88rem',
          color: 'rgba(255,255,255,0.88)',
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={simulateSpotifyPlayback}
          onChange={(e) => setSimulateSpotifyPlayback(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          <strong>Simulate Spotify playback</strong>
          <span style={{ display: 'block', opacity: 0.75, marginTop: 2, fontSize: '0.82rem' }}>
            Test rounds without Connect play/pause — call board advances on the snippet timer only.
          </span>
        </span>
      </label>
      {venueSpotifyJamMode && !spotifyJamActive && devices.length > 0 && (
        <p style={{ marginBottom: 12, fontSize: '0.82rem', color: '#ffb347', lineHeight: 1.45 }}>
          Jam mode is on but no active Jam session was found. Start Jam on the venue speaker, then tap{' '}
          <strong>Refresh devices</strong>.
        </p>
      )}
      {spotifyJamActive && !venueSpotifyJamMode && (
        <p style={{ marginBottom: 12, fontSize: '0.82rem', color: '#ffb347', lineHeight: 1.45 }}>
          Spotify Jam is active. If the show must run through Jam, enable <strong>Venue uses Spotify Jam</strong> above.
        </p>
      )}
      {spotifyJamActive && venueSpotifyJamMode && (
        <p style={{ marginBottom: 12, fontSize: '0.82rem', color: '#8fd9a8', lineHeight: 1.45 }}>
          Jam session detected — Tempo will route playback through it and will not fight the venue speaker.
        </p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <select
          aria-label="Spotify playback device"
          value={selectedDevice?.id ?? ''}
          onChange={(e) => {
            const id = e.target.value;
            const d = selectablePlaybackDevices.find((x) => x.id === id) ?? null;
            if (d && isSpotifyJamDevice(d) && !venueSpotifyJamMode) return;
            setSelectedDevice(d);
            syncSelectedPlaybackDeviceToRoom(d);
          }}
          style={{
            flex: '1 1 220px',
            minWidth: 200,
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid rgba(255,255,255,0.25)',
            background: 'rgba(0,0,0,0.35)',
            color: '#fff',
            fontSize: '0.95rem',
          }}
        >
          <option value="">Select a device</option>
          {selectablePlaybackDevices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {isSpotifyJamDevice(d) ? ' (Jam)' : ''}
              {d.is_active ? ' (active)' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void loadDevices({ force: true })}
          disabled={isLoadingDevices}
        >
          {isLoadingDevices ? 'Refreshing…' : 'Refresh devices'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => saveSelectedDevice()}
          disabled={!selectedDevice}
          title="Remember this device for next time"
        >
          Save as default
        </button>
      </div>
      {devices.length === 0 && !isLoadingDevices && (
        <p style={{ marginTop: 10, fontSize: '0.8rem', color: '#ffb347' }}>
          No devices found. Open Spotify on phone or desktop (or the Spotify Web Player in a browser), start
          playback once so the app is active, then tap Refresh devices. Spotify Premium is required for
          playback control on some setups.
        </p>
      )}
      {playbackDeviceNotInList && selectedDevice && (
        <p style={{ marginTop: 10, fontSize: '0.8rem', color: '#ff8a8a', fontWeight: 600 }}>
          Selected device “{selectedDevice.name}” is not online. Refresh devices, open Spotify on that device,
          then select it again before Start Game.
        </p>
      )}
      {!playbackDeviceNotInList && selectedDeviceInactive && selectedDevice && (
        <div
          style={{
            marginTop: 10,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <p style={{ margin: 0, flex: '1 1 260px', fontSize: '0.8rem', color: '#ffb347', fontWeight: 600 }}>
            “{selectedDevice.name}” is online but not Spotify&apos;s active device. Start Game
            transfers playback to it automatically — or activate it now to be sure.
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void activateSelectedDevice()}
            disabled={activateDeviceBusy}
          >
            {activateDeviceBusy ? 'Activating…' : 'Activate device'}
          </button>
        </div>
      )}
    </>
  ) : null;

  /** Spotify connect + LED + playback / Disconnect � shown in connection modal. */
  const hostConnectionPanel = (
    <motion.div
      className="host-spotify-playback-unified"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.2 }}
    >
      <div className="host-spotify-playback-unified__grid">
        <div className="spotify-section spotify-section--unified">
          {!isSpotifyConnected ? (
            <>
              <h2 className="spotify-section__title">
                <Music className="w-6 h-6" style={{ color: '#1ed760' }} aria-hidden />
                Spotify Connection
              </h2>
              <HostSpotifyAppSetup />
              <div className="spotify-connection-section">
                {spotifyError && (
                  <div className="spotify-error">
                    <p>{spotifyError}</p>
                  </div>
                )}
                <button
                  className="spotify-connect-btn btn"
                  type="button"
                  onClick={() => {
                    setSpotifyError(null);
                    connectSpotify();
                  }}
                  disabled={isSpotifyConnecting}
                >
                  <Music className="btn-icon spotify-btn-icon" aria-hidden />
                  {isSpotifyConnecting
                    ? 'Connecting...'
                    : spotifyError
                      ? 'Try again'
                      : 'Connect Spotify'}
                </button>
              </div>
            </>
          ) : (
            <div
              className="spotify-connection-led"
              role="status"
              title="Spotify connected"
              aria-label="Spotify connected"
            >
              <span className="spotify-connection-led__dot" aria-hidden />
              <span className="spotify-connection-led__label">Connection</span>
            </div>
          )}
        </div>
        {isSpotifyConnected && (
          <div className="playback-device-section playback-device-section--unified">{playbackDeviceContent}</div>
        )}
      </div>
      <p
        className="spotify-attribution"
        style={{
          fontSize: '0.72rem',
          color: 'rgba(200, 210, 220, 0.78)',
          marginTop: 14,
          lineHeight: 1.45,
        }}
      >
        Music metadata and playback control use the{' '}
        <a
          href="https://developer.spotify.com/documentation/web-api"
          target="_blank"
          rel="noreferrer"
          style={{ color: 'inherit', textDecoration: 'underline' }}
        >
          Spotify Web API
        </a>
        . Spotify® is a trademark of Spotify AB. See the{' '}
        <a
          href="https://developer.spotify.com/terms"
          target="_blank"
          rel="noreferrer"
          style={{ color: 'inherit', textDecoration: 'underline' }}
        >
          Spotify Developer Terms
        </a>
        .
      </p>
      {showYoutubeMusicInConnectionModal ? <HostYoutubeMusicSection roomId={roomId || ''} /> : null}
      {showAppleMusicInConnectionModal ? (
        <HostAppleMusicSection
          roomId={roomId || ''}
          onConnectionChange={handleAppleMusicConnectionChange}
          onConnectedSuccess={handleAppleMusicConnectedSuccess}
        />
      ) : null}
    </motion.div>
  );

  const renderHostRoundPlanner = useCallback(
    (setupSurface: 'playlists' | 'criteria' | 'full' = 'full') => (
      <RoundPlanner<EventRound>
        rounds={eventRounds}
        onUpdateRounds={handleUpdateRounds}
        playlists={[
          ...playlistsForRoundPlanner,
          requestsVirtualPlaylist,
          leftoversVirtualPlaylist,
        ]}
        currentRound={currentRoundIndex}
        onStartRound={handleStartRound}
        onSelectRoundForPrep={handleSelectRoundForPrep}
        onSyncMixFromRound={syncMixFromRound}
        onOpenConnection={() => setShowConnectionModal(true)}
        gameState={gameState}
        hostDefaultFreeSpace={freeSpaceEnabled}
        oneListRequireMin={listSongsOff ? null : listSongs}
        savedCustomPatterns={savedCustomPatterns}
        onUpdateRoundBingo={handleUpdateRoundBingoFields}
        onSavedCustomPatternsChange={(next) => {
          setSavedCustomPatterns(next);
          setSelectedCustomPattern((cur) => {
            if (!cur) return null;
            return next.find((p) => p.id === cur.id) ?? null;
          });
        }}
        onSaveRound={(idx) => void handleSaveRoundAtIndex(idx)}
        saveRoundBusy={saveRoundBusy}
        snapshotMeetsSave={(r) => eventRoundSnapshotMeetsSaveThreshold(r, freeSpaceEnabled)}
        onPrintPdf={(idx) => handleDownloadRoundPrintablePdf(eventRoundsRef.current[idx])}
        onPrintAllPreShow={handleSaveOfflineShowPack}
        onPreviewPrint={handlePreviewPrintPdf}
        savedRoundCount={eventRounds.filter((r) =>
          eventRoundSnapshotMeetsSaveThreshold(r, freeSpaceEnabled),
        ).length}
        onCallSheet={(idx) => handleDownloadRoundCallSheetPdf(eventRoundsRef.current[idx])}
        onExportCallOrderSpotify={(idx) => void createRoundCallOrderSpotifyPlaylist(idx)}
        exportCallOrderSpotifyBusy={!!roundCallOrderPlaylistUi?.creating}
        onOpenComposite={openCompositeForRound}
        onNewCustomPattern={handleNewCustomPattern}
        onEditCustomPattern={handleEditCustomPattern}
        printablePdfLoading={printablePdfLoading}
        printableCardCount={printableCardCount}
        onPrintableCardCountChange={(n) => setPrintableCardCount(clampPrintableCardCount(n))}
        printableCardsPerPage={printableCardsPerPage}
        onPrintableCardsPerPageChange={setPrintableCardsPerPage}
        printableCardPacking={printableCardPacking}
        onPrintableCardPackingChange={setPrintableCardPacking}
        printCardLogo={printCardLogo}
        onPrintCardLogoChange={setPrintCardLogo}
        snippetLength={snippetLength}
        onSnippetLengthChange={handleSnippetLengthChange}
        randomStarts={randomStarts}
        onRandomStartsChange={handleRandomStartsChange}
        initialFocusedIndex={roundBuilderFocusIndex}
        onFocusedRoundChange={setRoundBuilderFocusIndex}
        prepHints={{
          spotifyNeeded: mixNeedsHostSpotify,
          spotifyConnected: isSpotifyConnected,
          deviceNeeded: mixNeedsHostSpotify,
          deviceSelected: !!selectedDevice,
        }}
        statusSummary={getRoundStatusSummary()}
        hostControlsHydrating={hostRoomHydrating}
        poolTrackCountForRound={getBingoPoolTrackCountForRound}
        setupSurface={setupSurface}
        hideRoundPicker={setupSurface !== 'full'}
        onPeekPlaylist={handlePeekPlaylist}
        onRefreshPlaylist={(playlist) => {
          void refreshRoundAssignedPlaylist(playlist.id);
        }}
        refreshingPlaylistId={refreshingAssignedPlaylistId}
      />
    ),
    [
      eventRounds,
      handleUpdateRounds,
      playlistsForRoundPlanner,
      requestsVirtualPlaylist,
      leftoversVirtualPlaylist,
      currentRoundIndex,
      handleStartRound,
      handleSelectRoundForPrep,
      syncMixFromRound,
      gameState,
      freeSpaceEnabled,
      savedCustomPatterns,
      handleUpdateRoundBingoFields,
      saveRoundBusy,
      handleDownloadRoundPrintablePdf,
      handleSaveOfflineShowPack,
      handlePreviewPrintPdf,
      handleDownloadRoundCallSheetPdf,
      createRoundCallOrderSpotifyPlaylist,
      roundCallOrderPlaylistUi?.creating,
      openCompositeForRound,
      handleNewCustomPattern,
      handleEditCustomPattern,
      printablePdfLoading,
      printableCardCount,
      printableCardsPerPage,
      printableCardPacking,
      printCardLogo,
      snippetLength,
      handleSnippetLengthChange,
      randomStarts,
      handleRandomStartsChange,
      roundBuilderFocusIndex,
      mixNeedsHostSpotify,
      isSpotifyConnected,
      selectedDevice,
      getRoundStatusSummary,
      hostRoomHydrating,
      getBingoPoolTrackCountForRound,
      handlePeekPlaylist,
      refreshRoundAssignedPlaylist,
      refreshingAssignedPlaylistId,
    ],
  );

  const hostRoundPlanner = renderHostRoundPlanner('full');

  /** One-click "Add to <round>" target for library rows: the round being prepped (Game tab Step 1)
   *  or the round focused in the Rounds tab. Keeps the obvious action obvious — no dropdown needed. */
  const libraryQuickAssignRound = useMemo(() => {
    if (eventRounds.length === 0) return null;
    const idx =
      hostGlassNav === 'rounds' && selectedRoundForPanel
        ? selectedRoundForPanel.index
        : currentRoundIndex >= 0 && currentRoundIndex < eventRounds.length
          ? currentRoundIndex
          : 0;
    const round = eventRounds[idx];
    if (!round) return null;
    return {
      index: idx,
      name: round.name,
      canonicalIds: (round.playlistIds || []).map((id) => canonicalPlaylistIdForMatch(String(id))),
    };
  }, [eventRounds, hostGlassNav, selectedRoundForPanel, currentRoundIndex]);

  /** Double-click a library row = the quick-assign "Add to <round>" action (same target round).
   *  Already-assigned playlists get an info toast instead of a silent no-op. Double-clicks that
   *  land on the row's own controls (Mix checkbox, quick-add button, round menu) are ignored so
   *  they don't fight those controls' click handlers. */
  const handleLibraryPlaylistDoubleClick = useCallback(
    (e: React.MouseEvent, playlistId: string) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, a, select')) return;
      if (!libraryQuickAssignRound) return;
      window.getSelection()?.removeAllRanges();
      const canon = canonicalPlaylistIdForMatch(String(playlistId));
      if (libraryQuickAssignRound.canonicalIds.includes(canon)) {
        showToast(`Already in ${libraryQuickAssignRound.name}.`, 'info');
        return;
      }
      addPlaylistToRoundBucket(libraryQuickAssignRound.index, playlistId);
    },
    [libraryQuickAssignRound, addPlaylistToRoundBucket],
  );

  /** Tempo Library tab: shared catalog playlists, restricted to the GoT label (eligibility tag for all hosts). */
  const tempoLibrarySection = (
    <div className="host-playlist-round-modal__catalog host-tempo-library">
      <div
        className="host-playlist-round-modal__catalog-head"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <p
          style={{ margin: 0, fontSize: '0.8rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}
        >
          Public playlists available to every host, filtered to the GoT label.
        </p>
        {catalogPacksConfigured ? (
          <button
            type="button"
            className="btn-secondary host-playlist-library-toolbar__icon-btn"
            disabled={
              catalogPacksRefreshing ||
              catalogPacksCooldownRemainingMs > 0 ||
              !catalogPacksFetchOk
            }
            aria-label={
              catalogPacksRefreshing
                ? 'Refreshing Tempo Library'
                : catalogPacksCooldownRemainingMs > 0
                  ? 'Tempo Library refresh on cooldown'
                  : 'Refresh Tempo Library'
            }
            title={
              catalogPacksCooldownRemainingMs > 0
                ? `Refresh available in ${Math.max(1, Math.ceil(catalogPacksCooldownRemainingMs / 60000))} min`
                : 'Refresh Tempo Library from the shared catalog (uses Spotify API quota; 5 min cooldown)'
            }
            onClick={() => void loadCatalogPacks({ forceRefresh: true })}
          >
            <RotateCcw
              className={`w-4 h-4${catalogPacksRefreshing ? ' host-playlist-library-toolbar__spin' : ''}`}
              aria-hidden
            />
          </button>
        ) : null}
      </div>
      {catalogPacksRefreshHint || catalogPacksCooldownRemainingMs > 0 ? (
        <p
          style={{
            margin: '8px 0 0',
            fontSize: '0.74rem',
            color: 'rgba(255,255,255,0.55)',
            lineHeight: 1.45,
          }}
          role="status"
        >
          {catalogPacksRefreshHint ||
            `Tempo Library refresh available in ${Math.max(1, Math.ceil(catalogPacksCooldownRemainingMs / 60000))} min.`}
        </p>
      ) : null}
      <div
        style={{
          marginTop: 10,
          padding: '12px 14px',
          borderRadius: 10,
          border: '1px solid rgba(120, 180, 255, 0.35)',
          background: 'rgba(60, 120, 200, 0.12)',
        }}
      >
        {!catalogPacksProbeDone ? (
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}>
            Contacting server…
          </p>
        ) : !catalogPacksFetchOk ? (
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}>
            {catalogPacksFetchUnauthorized ? (
              <>
                Host session required — sign in with <strong style={{ color: '#c8dcff' }}>Google</strong> as
                host, then retry <strong style={{ color: '#c8dcff' }}>Refresh</strong> on your library (or reload).
              </>
            ) : (
              <>
                Couldn&apos;t load the Tempo Library (network or server error). Reload the page or use{' '}
                <strong style={{ color: '#c8dcff' }}>Retry loading playlists</strong> if Spotify failed.
              </>
            )}
          </p>
        ) : !catalogPacksConfigured ? (
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}>
            <strong style={{ color: '#c8dcff' }}>Not enabled on this server.</strong> Set{' '}
            <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_SPOTIFY_REFRESH_TOKEN</code> plus{' '}
            <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLIST_NAME_PREFIX</code> or{' '}
            <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLIST_IDS</code> /{' '}
            <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLISTS_JSON</code> on the API host (e.g.
            Railway), then redeploy. <strong style={{ color: '#c8dcff' }}>My Spotify</strong> is only your
            personal library — it is not the shared Tempo Library.
          </p>
        ) : (
          <>
            {tempoLibraryPacks.length > 0 ? (
              <div className="host-catalog-pack-list">
                {tempoLibraryPacks.map((pack) => {
                  const packCanon = canonicalPlaylistIdForMatch(String(pack.id));
                  const inQuickRound = Boolean(
                    libraryQuickAssignRound?.canonicalIds.includes(packCanon),
                  );
                  const rawDisplayName = stripGoTPrefix
                    ? stripTitleFlagPrefix(pack.name, titleFlagStripList)
                    : pack.name;
                  const { title: displayName, poolSize } = playlistDisplayParts(
                    rawDisplayName,
                    pack.tracks,
                  );
                  const needsForPool = pack.tracks >= 50 && pack.tracks < 75 ? 75 - pack.tracks : 0;
                  return (
                    <div
                      key={pack.id}
                      className={`host-catalog-pack-row${poolSize ? ' host-catalog-pack-row--pool' : ''}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        fontSize: '0.88rem',
                        flexWrap: 'wrap',
                      }}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', pack.id);
                        e.dataTransfer.effectAllowed = 'copy';
                        setLibraryPlaylistDragActive(true);
                      }}
                      onDragEnd={() => setLibraryPlaylistDragActive(false)}
                      onDoubleClick={(e) => handleLibraryPlaylistDoubleClick(e, pack.id)}
                    >
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          cursor: libraryQuickAssignRound ? 'pointer' : 'default',
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={inQuickRound}
                          disabled={!libraryQuickAssignRound}
                          aria-label={
                            libraryQuickAssignRound
                              ? `${inQuickRound ? 'Remove from' : 'Add to'} ${libraryQuickAssignRound.name}: ${pack.name}`
                              : `Assign ${pack.name} to a round`
                          }
                          onChange={() => {
                            if (!libraryQuickAssignRound) return;
                            if (inQuickRound) {
                              removePlaylistFromRoundBucket(libraryQuickAssignRound.index, pack.id);
                            } else {
                              addPlaylistToRoundBucket(libraryQuickAssignRound.index, pack.id);
                            }
                          }}
                        />
                        <span
                          style={{
                            color: '#fff',
                            flex: 1,
                            minWidth: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <button
                            type="button"
                            className="host-playlist-library-name-peek"
                            title={`View songs in ${displayName}`}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handlePeekPlaylist(pack);
                            }}
                          >
                            {displayName}
                          </button>
                          {poolSize ? (
                            <span className="host-playlist-pool-size-chip" aria-label={`${poolSize} song pool`}>
                              {poolSize}+
                            </span>
                          ) : null}
                        </span>
                        <span style={{ color: '#8899aa', fontSize: '0.78rem', flexShrink: 0 }}>
                          {pack.tracks} songs
                        </span>
                        {needsForPool ? (
                          <span
                            className="host-playlist-pool-nudge"
                            title={`${needsForPool} more songs needed for a 75+ pool`}
                          >
                            Need {needsForPool} for 75+
                          </span>
                        ) : null}
                      </label>
                      <HostPlaylistRoundAssignMenu
                        playlistId={pack.id}
                        playlistName={rawDisplayName}
                        rounds={eventRounds}
                        onAssign={(roundIndex) => addPlaylistToRoundBucket(roundIndex, pack.id)}
                        onUnassign={(roundIndex) =>
                          removePlaylistFromRoundBucket(roundIndex, pack.id)
                        }
                      />
                    </div>
                  );
                })}
              </div>
            ) : playlistQuery.trim() ? (
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}>
                No Tempo Library playlists match your search.
              </p>
            ) : catalogPackOptions.length > 0 ? (
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }}>
                The catalog returned {catalogPackOptions.length} playlist(s), but none carry the{' '}
                <strong style={{ color: '#c8dcff' }}>GoT</strong> label, so none are eligible for the shared
                Tempo Library.
              </p>
            ) : catalogPrefixDiscoverySkipped ? (
              <p
                style={{
                  margin: 0,
                  fontSize: '0.78rem',
                  color: 'rgba(255,255,255,0.65)',
                  lineHeight: 1.5,
                }}
              >
                <strong style={{ color: '#ffc857' }}>Spotify blocked catalog discovery</strong> (rate limit /
                quarantine on the Web API). Tempo could not list playlists for the{' '}
                <strong style={{ color: '#c8dcff' }}>catalog</strong> token, so{' '}
                <strong style={{ color: '#c8dcff' }}>prefix-based packs</strong> won&apos;t appear until Spotify
                accepts <code style={{ fontSize: '0.72rem' }}>GET /v1/me/playlists</code> again. This is the same
                quota pressure as the library warning if host and catalog share one Spotify app.{' '}
                <strong style={{ color: '#c8dcff' }}>Workarounds:</strong> set{' '}
                <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLIST_IDS</code> or{' '}
                <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLISTS_JSON</code> (no listing call); or use
                a <strong style={{ color: '#c8dcff' }}>second Spotify Developer app</strong> for catalog (
                <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_SPOTIFY_CLIENT_ID</code>
                ). Refresh the Tempo Library after cooldown.
              </p>
            ) : (
              <p
                style={{
                  margin: 0,
                  fontSize: '0.78rem',
                  color: 'rgba(255,255,255,0.65)',
                  lineHeight: 1.5,
                }}
              >
                No shared playlists matched yet. If you use{' '}
                <strong style={{ color: '#c8dcff' }}>TEMPO_CATALOG_PLAYLIST_NAME_PREFIX</strong>, playlist
                titles on the <strong style={{ color: '#c8dcff' }}>catalog</strong> Spotify account must{' '}
                <strong style={{ color: '#c8dcff' }}>start with that exact prefix</strong> (e.g.{' '}
                <code style={{ fontSize: '0.72rem' }}>GoT Friday Hits</code>, not{' '}
                <code style={{ fontSize: '0.72rem' }}>TEMPO — …</code>
                ). Or set{' '}
                <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLIST_IDS</code> /{' '}
                <code style={{ fontSize: '0.72rem' }}>TEMPO_CATALOG_PLAYLISTS_JSON</code>. New matches can take
                up to the prefix cache window unless the server restarts.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );

  /** Canonical playlist id -> number of rounds it's assigned to (drives the assigned chip on library rows). */
  const playlistAssignedRoundCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const round of eventRounds) {
      for (const id of round.playlistIds || []) {
        const canon = canonicalPlaylistIdForMatch(String(id));
        counts.set(canon, (counts.get(canon) || 0) + 1);
      }
    }
    return counts;
  }, [eventRounds]);

  const playlistRoundBuilderBody = (
              <div className="host-playlist-round-modal-root host-playlist-library-inline">
          <motion.div
                    className="playlists-section host-playlist-library-panel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
                    transition={{ delay: 0.2 }}
                  >
                    <div className="host-playlist-library-toolbar host-playlist-library-toolbar--single">
                      <div
                        className="host-playlist-library-toolbar__sources"
                        role="tablist"
                        aria-label="Playlist source"
                      >
                        {(
                          [
                            ['spotify', 'My Spotify', playlistLibrarySourceCounts.spotify, 'Playlists from your connected Spotify account'],
                            ['tempo', 'Tempo Library', playlistLibrarySourceCounts.tempo, 'Shared GoT-labeled playlists available to all hosts'],
                            ['youtube', 'YouTube', playlistLibrarySourceCounts.youtube, 'YouTube Music playlists'],
                            ['apple', 'Apple Music', playlistLibrarySourceCounts.apple, 'Apple Music library playlists'],
                          ] as const
                        ).map(([id, label, count, hint]) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={playlistLibrarySource === id}
                            title={`${hint} (${count})`}
                            className={
                              playlistLibrarySource === id
                                ? 'host-playlist-library-toolbar__tab host-playlist-library-toolbar__tab--active'
                                : 'host-playlist-library-toolbar__tab'
                            }
                            onClick={() => setPlaylistLibrarySource(id)}
                          >
                            {label}
                            <span className="host-playlist-library-toolbar__tab-count" aria-hidden>
                              {count}
                            </span>
                          </button>
                        ))}
                      </div>
                      {playlistLibrarySource === 'spotify' ? (
                        <div
                          role="group"
                          aria-label="My Spotify scope"
                          className="host-playlist-library-toolbar__scope"
                        >
                          <button
                            type="button"
                            className={!showAllPlaylists ? 'is-active' : ''}
                            title={`Only playlists whose titles match your flags (${
                              parsedPlaylistTitleFlags.join(', ') || 'none set'
                            }) — edit flags under Saved host preferences`}
                            onClick={() => {
                              setShowAllPlaylists(false);
                              setPlaylistQuery('');
                            }}
                          >
                            {playlistTitleFlagLabel}
                          </button>
                          <button
                            type="button"
                            className={showAllPlaylists ? 'is-active' : ''}
                            title="Your full Spotify library"
                            onClick={() => {
                              setShowAllPlaylists(true);
                              setPlaylistQuery('');
                            }}
                          >
                            All
                          </button>
                          <button
                            type="button"
                            className="host-playlist-library-toolbar__flags-edit"
                            aria-expanded={showTitleFlagsEditor}
                            aria-label="Edit playlist title flags"
                            title={`Edit your title flags (currently: ${playlistTitleFlags || 'none set'})`}
                            onClick={() => setShowTitleFlagsEditor((v) => !v)}
                          >
                            <Settings className="w-3.5 h-3.5" aria-hidden />
                          </button>
                        </div>
                      ) : null}
                      <input
                        type="search"
                        className="host-playlist-library-toolbar__search"
                        placeholder="Search…"
                        value={playlistQuery}
                        onChange={(e) => setPlaylistQuery(e.target.value)}
                      />
                      <label
                        className="host-playlist-library-toolbar__short-names"
                        title={`Hide title flag prefix on playlist names (${titleFlagStripList.join(', ')})`}
                      >
                        <input
                          type="checkbox"
                          checked={stripGoTPrefix}
                          onChange={(e) => setStripGoTPrefix(e.target.checked)}
                        />
                        <span className="host-playlist-library-toolbar__short-names-label">Short</span>
                      </label>
                      {isSpotifyConnected ? (
                        <button
                          type="button"
                          className="btn-secondary host-playlist-library-toolbar__icon-btn"
                          disabled={spotifyPlaylistsRefreshing || playlistByLinkLoading}
                          aria-label={
                            spotifyPlaylistsRefreshing
                              ? 'Syncing Spotify playlists'
                              : 'Refresh Spotify playlists'
                          }
                          title="Refresh from Spotify (uses API quota)"
                          onClick={() => {
                            invalidateSetlistBuildCache();
                            // Drop stale finalized pool before library sync — same playlist
                            // ids must not keep a pre-edit 14-track finalize.
                            clearPrepMixPlaybackState();
                            setSongList([]);
                            void loadPlaylists({ forceRefresh: true }).then(() => {
                              void generateSongListRef.current({ force: true, reason: 'selection' });
                            });
                          }}
                        >
                          <RotateCcw
                            className={`w-4 h-4${spotifyPlaylistsRefreshing ? ' host-playlist-library-toolbar__spin' : ''}`}
                            aria-hidden
                          />
                        </button>
                      ) : null}
                    </div>
                    {showTitleFlagsEditor && playlistLibrarySource === 'spotify' ? (
                      <div className="host-playlist-library-flags-editor" role="group" aria-label="Playlist title flags">
                        <label className="host-playlist-library-flags-editor__field">
                          <span className="host-playlist-library-flags-editor__label">Title flags</span>
                          <input
                            type="text"
                            value={playlistTitleFlags}
                            maxLength={200}
                            placeholder={DEFAULT_PLAYLIST_TITLE_FLAGS}
                            onChange={(e) => setPlaylistTitleFlags(e.target.value)}
                          />
                        </label>
                        <span className="host-playlist-library-flags-editor__hint">
                          Comma-separated. Playlists whose titles contain a flag show under the
                          &ldquo;{playlistTitleFlagLabel}&rdquo; toggle. Saved to your host account.
                        </span>
                        <button
                          type="button"
                          className="btn-secondary host-playlist-library-flags-editor__done"
                          onClick={() => setShowTitleFlagsEditor(false)}
                        >
                          Done
                        </button>
                      </div>
                    ) : null}
                    {(spotifyError || spotifyListCacheInfo) && (
                      <div className="host-playlist-library-alerts">
                        {spotifyListCacheInfo ? (
                          <p className="host-playlist-library-alerts__cache" role="status">
                            {spotifyListCacheInfo}
                          </p>
                        ) : null}
                        {spotifyError ? (
                          <div className="host-playlist-library-alerts__error" role="alert">
                            <p>{spotifyError}</p>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ fontSize: '0.82rem' }}
                              onClick={() => {
                                setSpotifyError(null);
                                invalidateSetlistBuildCache();
                                void loadPlaylists({ forceRefresh: true }).then(() => {
                                  void generateSongListRef.current({ force: true, reason: 'selection' });
                                });
                              }}
                            >
                              Retry
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}
                    <div className="host-playlist-library-table-zone">
                    <h3 className="host-playlist-library-table-zone__title">
                      {playlistLibrarySource === 'tempo'
                        ? 'Tempo Library — shared playlists for all hosts'
                        : playlistLibrarySource === 'youtube'
                          ? 'YouTube playlists'
                          : playlistLibrarySource === 'apple'
                            ? 'Apple Music playlists'
                          : 'My Spotify playlists'}
                      {playlistLibrarySource !== 'tempo' ? (
                        <span className="host-playlist-library-table-zone__sort-chip">
                          {playlistLibrarySortModeLabel}
                        </span>
                      ) : null}
                    </h3>
                    {playlistLibrarySource === 'tempo' ? (
                      tempoLibrarySection
                    ) : (
                        <div className="host-playlist-library-table">
                      <div
                        className="host-playlist-library-sort-bar"
                        role="group"
                        aria-label="Playlist list sort"
                      >
                        <span className="host-playlist-library-sort-bar__label">Sort</span>
                        <div className="host-playlist-library-sort-bar__options">
                          <button
                            type="button"
                            className={
                              playlistSort.key === 'none'
                                ? 'host-playlist-library-sort-bar__btn is-active'
                                : 'host-playlist-library-sort-bar__btn'
                            }
                            aria-pressed={playlistSort.key === 'none'}
                            title={
                              playlistLibrarySource === 'spotify'
                                ? 'Restore Spotify library order'
                                : 'Restore library order'
                            }
                            onClick={resetPlaylistLibrarySort}
                          >
                            {playlistLibrarySource === 'spotify' ? 'Spotify order' : 'Library order'}
                          </button>
                          <button
                            type="button"
                            className={
                              playlistSort.key === 'name'
                                ? 'host-playlist-library-sort-bar__btn is-active'
                                : 'host-playlist-library-sort-bar__btn'
                            }
                            aria-pressed={playlistSort.key === 'name'}
                            title="Sort by display title (click again to reverse)"
                            onClick={() => togglePlaylistSort('name')}
                          >
                            Name
                            {playlistSort.key === 'name'
                              ? playlistSort.dir === 'asc'
                                ? ' A→Z'
                                : ' Z→A'
                              : ''}
                          </button>
                          <button
                            type="button"
                            className={
                              playlistSort.key === 'tracks'
                                ? 'host-playlist-library-sort-bar__btn is-active'
                                : 'host-playlist-library-sort-bar__btn'
                            }
                            aria-pressed={playlistSort.key === 'tracks'}
                            title="Sort by track count (click again to reverse)"
                            onClick={() => togglePlaylistSort('tracks')}
                          >
                            Tracks
                            {playlistSort.key === 'tracks'
                              ? playlistSort.dir === 'asc'
                                ? ' ↑'
                                : ' ↓'
                              : ''}
                          </button>
                          <button
                            type="button"
                            className={
                              playlistSort.key === 'shuffle'
                                ? 'host-playlist-library-sort-bar__btn is-active'
                                : 'host-playlist-library-sort-bar__btn'
                            }
                            aria-pressed={playlistSort.key === 'shuffle'}
                            title={
                              playlistSort.key === 'shuffle'
                                ? 'Reshuffle this list'
                                : 'Shuffle this list into a random order'
                            }
                            onClick={applyPlaylistLibraryShuffle}
                          >
                            {playlistSort.key === 'shuffle' ? 'Shuffled · again' : 'Shuffled'}
                          </button>
                        </div>
                        <p className="host-playlist-library-sort-bar__hint" aria-live="polite">
                          <strong>{playlistLibrarySortModeLabel}.</strong> {playlistLibrarySortModeHint}
                        </p>
                      </div>
                      <div className="host-playlist-library-table-head">
                      <div className="host-playlist-library-table-head__cols">
                        <span style={{ width: 18, textAlign: 'center' }} title="Include in game mix">Mix</span>
                        <button
                          type="button"
                          className="host-playlist-sort-btn"
                          onClick={() => togglePlaylistSort('name')}
                          aria-sort={
                            playlistSort.key === 'name'
                              ? playlistSort.dir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : 'none'
                          }
                          title="Sort by playlist name"
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            color: 'inherit',
                            font: 'inherit',
                            letterSpacing: 'inherit',
                            textTransform: 'inherit',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          Playlist
                          {playlistSort.key === 'name' && (
                            <span style={{ color: '#00ff88', fontSize: '0.75rem' }} aria-hidden>
                              {playlistSort.dir === 'asc' ? '↑' : '↓'}
                            </span>
                          )}
                          {playlistSort.key === 'shuffle' && (
                            <span style={{ color: '#00ff88', fontSize: '0.75rem' }} aria-hidden>
                              ⇄
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="host-playlist-sort-btn"
                          onClick={() => togglePlaylistSort('tracks')}
                          aria-sort={
                            playlistSort.key === 'tracks'
                              ? playlistSort.dir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : 'none'
                          }
                          title="Sort by track count"
                          style={{
                            minWidth: 72,
                            textAlign: 'right',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            color: 'inherit',
                            font: 'inherit',
                            letterSpacing: 'inherit',
                            textTransform: 'inherit',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: 4,
                          }}
                        >
                          Tracks
                          {playlistSort.key === 'tracks' && (
                            <span style={{ color: '#00ff88', fontSize: '0.75rem' }} aria-hidden>
                              {playlistSort.dir === 'asc' ? '↑' : '↓'}
                            </span>
                          )}
                        </button>
                        <span style={{ minWidth: 72, textAlign: 'right' }}>
                          {playlistSort.key !== 'none' && (
                            <button
                              type="button"
                              onClick={resetPlaylistLibrarySort}
                              className="host-playlist-sort-reset"
                              title={
                                playlistLibrarySource === 'spotify'
                                  ? 'Restore Spotify library order'
                                  : 'Restore library order'
                              }
                              style={{
                                fontSize: '0.62rem',
                                textTransform: 'none',
                                letterSpacing: '0.02em',
                                background: 'rgba(255,255,255,0.08)',
                                border: '1px solid rgba(255,255,255,0.15)',
                                borderRadius: 6,
                                padding: '3px 8px',
                                cursor: 'pointer',
                                color: '#c8c8c8',
                              }}
                            >
                              Default order
                            </button>
                          )}
                        </span>
                      </div>
                      {libraryTablePlaylists.length > 0 ? (
                        <nav
                          className="host-playlist-library-table-head__pager"
                          aria-label="Playlist pages"
                        >
                          <label
                            className="host-playlist-library-table-head__pager-size"
                            title="Rows per page"
                          >
                            <span className="host-playlist-library-table-head__pager-size-label">Rows</span>
                            <select
                              className="host-playlist-library-table-head__pager-select"
                              value={playlistLibraryPageSize}
                              aria-label="Playlists per page"
                              onChange={(e) =>
                                setPlaylistLibraryPageSizeAndPersist(parseInt(e.target.value, 10))
                              }
                            >
                              {PLAYLIST_LIBRARY_PAGE_SIZE_OPTIONS.map((n) => (
                                <option key={n} value={n}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="host-playlist-library-table-head__pager-btn"
                            disabled={!playlistLibraryCanPrev}
                            aria-label="First page"
                            onClick={() => setPlaylistLibraryStartIndex(0)}
                          >
                            «
                          </button>
                          <button
                            type="button"
                            className="host-playlist-library-table-head__pager-btn"
                            disabled={!playlistLibraryCanPrev}
                            aria-label="Previous page"
                            onClick={() =>
                              setPlaylistLibraryStartIndex((i) =>
                                Math.max(0, i - playlistLibraryPageSize),
                              )
                            }
                          >
                            ‹
                          </button>
                          <label className="host-playlist-library-table-head__pager-goto">
                            <span className="sr-only">Page</span>
                            <input
                              type="number"
                              className="host-playlist-library-table-head__pager-input"
                              min={1}
                              max={playlistLibraryPageCount}
                              value={playlistLibraryPageClamped + 1}
                              aria-label={`Page number, ${playlistLibraryPageRangeLabel}`}
                              title={playlistLibraryPageRangeLabel}
                              onChange={(e) => {
                                const raw = parseInt(e.target.value, 10);
                                if (!Number.isFinite(raw)) return;
                                const page = Math.min(
                                  playlistLibraryPageCount,
                                  Math.max(1, raw),
                                );
                                goPlaylistLibraryPageAligned(page - 1);
                              }}
                            />
                            <span className="host-playlist-library-table-head__pager-label">
                              / {playlistLibraryPageCount}
                            </span>
                          </label>
                          <button
                            type="button"
                            className="host-playlist-library-table-head__pager-btn"
                            disabled={!playlistLibraryCanNext}
                            aria-label="Next page"
                            onClick={() =>
                              setPlaylistLibraryStartIndex((i) => {
                                const next = i + playlistLibraryPageSize;
                                const maxStart = Math.max(
                                  0,
                                  libraryTablePlaylists.length - playlistLibraryPageSize,
                                );
                                return Math.min(next, Math.max(i, maxStart));
                              })
                            }
                          >
                            ›
                          </button>
                          <button
                            type="button"
                            className="host-playlist-library-table-head__pager-btn"
                            disabled={!playlistLibraryCanNext}
                            aria-label="Last page"
                            onClick={() =>
                              setPlaylistLibraryStartIndex(
                                Math.max(0, libraryTablePlaylists.length - playlistLibraryPageSize),
                              )
                            }
                          >
                            »
                          </button>
                        </nav>
                      ) : null}
                      </div>
                      {libraryTablePlaylists.length > PLAYLIST_LIBRARY_PAGE_SIZE_OPTIONS[0] ? (
                        <div
                          className="host-playlist-library-az"
                          role="navigation"
                          aria-label="Jump to playlist letter"
                        >
                          <span className="host-playlist-library-az__range" aria-live="polite">
                            {playlistLibraryPageRangeLabel}
                          </span>
                          <div className="host-playlist-library-az__letters">
                            {(['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')] as string[]).map(
                              (letter) => {
                                const enabled = playlistLibraryLetterIndex.has(letter);
                                return (
                                  <button
                                    key={letter}
                                    type="button"
                                    className={
                                      enabled
                                        ? 'host-playlist-library-az__btn'
                                        : 'host-playlist-library-az__btn host-playlist-library-az__btn--empty'
                                    }
                                    disabled={!enabled}
                                    aria-label={
                                      enabled
                                        ? `Jump to playlists starting with ${letter === '#' ? 'a number or symbol' : letter}`
                                        : undefined
                                    }
                                    onClick={() => jumpPlaylistLibraryToLetter(letter)}
                                  >
                                    {letter}
                                  </button>
                                );
                              },
                            )}
                          </div>
                        </div>
                      ) : null}
                      <div className="host-playlist-library-table__rows">
                      <div
                        className="host-playlist-library-row host-playlist-library-row--virtual"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', REQUESTS_PLAYLIST_ID);
                          e.dataTransfer.effectAllowed = 'copy';
                          setLibraryPlaylistDragActive(true);
                        }}
                        onDragEnd={() => setLibraryPlaylistDragActive(false)}
                        onDoubleClick={(e) => handleLibraryPlaylistDoubleClick(e, REQUESTS_PLAYLIST_ID)}
                      >
                        <span
                          className={
                            (playlistAssignedRoundCounts.get(REQUESTS_PLAYLIST_ID) || 0) > 0
                              ? 'host-playlist-assigned-chip host-playlist-assigned-chip--on'
                              : 'host-playlist-assigned-chip host-playlist-assigned-chip--off'
                          }
                          aria-hidden
                        >
                          {(playlistAssignedRoundCounts.get(REQUESTS_PLAYLIST_ID) || 0) > 0 ? (
                            <Check aria-hidden />
                          ) : null}
                        </span>
                        <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="host-playlist-library-name-peek host-playlist-library-name-peek--virtual"
                              title="View approved request songs"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handlePeekPlaylist(requestsVirtualPlaylist);
                              }}
                            >
                              {REQUESTS_PLAYLIST_NAME}
                            </button>
                            <span className="host-playlist-virtual-badge">Virtual</span>
                          </span>
                          <span className="host-playlist-desc">
                            Moderate submissions on the Requests tab. Drag here to assign a Requests round.
                          </span>
                        </span>
                        <span style={{ fontSize: '0.8rem', color: '#c9a6ff', paddingTop: 3 }}>
                          {requestPoolSongs.length} approved ·{' '}
                          {songRequests.filter((request) => request.status === 'pending').length} pending
                        </span>
                        <button
                          type="button"
                          className="host-playlist-quick-add"
                          onClick={() => onHostGlassNav('requests')}
                        >
                          Open Requests
                        </button>
                        {libraryQuickAssignRound ? (
                          <button
                            type="button"
                            className={
                              libraryQuickAssignRound.canonicalIds.includes(REQUESTS_PLAYLIST_ID)
                                ? 'host-playlist-quick-add host-playlist-quick-add--added'
                                : 'host-playlist-quick-add'
                            }
                            onClick={() =>
                              libraryQuickAssignRound.canonicalIds.includes(REQUESTS_PLAYLIST_ID)
                                ? removePlaylistFromRoundBucket(
                                    libraryQuickAssignRound.index,
                                    REQUESTS_PLAYLIST_ID,
                                  )
                                : addPlaylistToRoundBucket(
                                    libraryQuickAssignRound.index,
                                    REQUESTS_PLAYLIST_ID,
                                  )
                            }
                          >
                            {libraryQuickAssignRound.canonicalIds.includes(REQUESTS_PLAYLIST_ID)
                              ? 'Added'
                              : `Add to ${libraryQuickAssignRound.name}`}
                          </button>
                        ) : null}
                      </div>
                      {(() => {
                        const assignedRoundCount =
                          playlistAssignedRoundCounts.get(LEFTOVERS_PLAYLIST_ID) || 0;
                        const count = leftoversVirtualPlaylist.tracks;
                        return (
                          <div
                            className="host-playlist-library-row host-playlist-library-row--virtual"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', LEFTOVERS_PLAYLIST_ID);
                              e.dataTransfer.effectAllowed = 'copy';
                              setLibraryPlaylistDragActive(true);
                            }}
                            onDragEnd={() => setLibraryPlaylistDragActive(false)}
                            onDoubleClick={(e) => handleLibraryPlaylistDoubleClick(e, LEFTOVERS_PLAYLIST_ID)}
                          >
                            <span
                              className={
                                assignedRoundCount > 0
                                  ? 'host-playlist-assigned-chip host-playlist-assigned-chip--on'
                                  : 'host-playlist-assigned-chip host-playlist-assigned-chip--off'
                              }
                              title={
                                assignedRoundCount > 0
                                  ? `Assigned to ${assignedRoundCount} round${assignedRoundCount !== 1 ? 's' : ''}`
                                  : undefined
                              }
                              aria-hidden={assignedRoundCount === 0 || undefined}
                            >
                              {assignedRoundCount > 0 ? <Check aria-hidden /> : null}
                            </span>
                            <span
                              style={{
                                flex: 1,
                                minWidth: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                alignItems: 'flex-start',
                              }}
                            >
                              <span
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: 8,
                                  fontSize: '0.9rem',
                                  color: count >= 15 ? '#c9a6ff' : '#fff',
                                }}
                              >
                                <button
                                  type="button"
                                  className="host-playlist-library-name-peek host-playlist-library-name-peek--virtual"
                                  title="View leftover songs"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handlePeekPlaylist(leftoversVirtualPlaylist);
                                  }}
                                >
                                  {LEFTOVERS_PLAYLIST_NAME}
                                </button>
                                <span
                                  className="host-playlist-virtual-badge"
                                  title="Built from completed rounds — not a Spotify playlist"
                                >
                                  Virtual
                                </span>
                              </span>
                              <span
                                className="host-playlist-desc"
                                title="Every track from earlier rounds' pools that was never played tonight. Refreshes live as rounds finish — the mix locks in when you finalize/save a round with it."
                              >
                                {count === 0
                                  ? 'Fills as rounds finish with unplayed tracks. Dedicated meta-round — add to an empty bucket.'
                                  : 'Unplayed tracks from tonight\u2019s finished rounds. Updates live until you finalize.'}
                              </span>
                            </span>
                            <span
                              style={{
                                fontSize: '0.8rem',
                                opacity: 0.85,
                                color: count >= 15 ? '#c9a6ff' : '#b3b3b3',
                                flexShrink: 0,
                                paddingTop: 2,
                                textAlign: 'right',
                              }}
                            >
                              {count} unplayed
                            </span>
                            <span
                              role="presentation"
                              className="host-playlist-library-row__assign"
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              {(() => {
                                if (!libraryQuickAssignRound) return null;
                                const inQuickRound =
                                  libraryQuickAssignRound.canonicalIds.includes(LEFTOVERS_PLAYLIST_ID);
                                return (
                                  <button
                                    type="button"
                                    className={
                                      inQuickRound
                                        ? 'host-playlist-quick-add host-playlist-quick-add--added'
                                        : 'host-playlist-quick-add'
                                    }
                                    onClick={() =>
                                      inQuickRound
                                        ? removePlaylistFromRoundBucket(
                                            libraryQuickAssignRound.index,
                                            LEFTOVERS_PLAYLIST_ID,
                                          )
                                        : addPlaylistToRoundBucket(
                                            libraryQuickAssignRound.index,
                                            LEFTOVERS_PLAYLIST_ID,
                                          )
                                    }
                                    title={
                                      inQuickRound
                                        ? `Remove from ${libraryQuickAssignRound.name}`
                                        : `Add to ${libraryQuickAssignRound.name}`
                                    }
                                  >
                                    {inQuickRound ? (
                                      <>
                                        <Check className="w-3.5 h-3.5" aria-hidden />
                                        Added
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3.5 h-3.5" aria-hidden />
                                        Add to {libraryQuickAssignRound.name}
                                      </>
                                    )}
                                  </button>
                                );
                              })()}
                              {eventRounds.length > 1 ? (
                                <HostPlaylistRoundAssignMenu
                                  playlistId={LEFTOVERS_PLAYLIST_ID}
                                  playlistName={LEFTOVERS_PLAYLIST_NAME}
                                  rounds={eventRounds}
                                  onAssign={(roundIndex) =>
                                    addPlaylistToRoundBucket(roundIndex, LEFTOVERS_PLAYLIST_ID)
                                  }
                                  onUnassign={(roundIndex) =>
                                    removePlaylistFromRoundBucket(roundIndex, LEFTOVERS_PLAYLIST_ID)
                                  }
                                />
                              ) : null}
                            </span>
                            {count < (columnSongsOff ? 5 : columnSongs) ? (
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  color: '#ffb347',
                                  whiteSpace: 'nowrap',
                                  padding: '4px 8px',
                                  borderRadius: 6,
                                  border: '1px solid rgba(255,179,71,0.35)',
                                  background: 'rgba(255,179,71,0.08)',
                                  flexShrink: 0,
                                  paddingTop: 6,
                                }}
                                title={`Need at least ${columnSongsOff ? 5 : columnSongs} unplayed tracks for a column — finish more rounds first`}
                              >
                                Need {columnSongsOff ? 5 : columnSongs}+
                              </span>
                            ) : null}
                          </div>
                        );
                      })()}
                      {libraryTablePlaylists.length === 0 ? (
                          <div className="host-playlist-library-table__empty">
                            {playlistLibrarySource === 'youtube'
                              ? 'No YouTube playlists loaded — connect under Connection, then refresh in More options.'
                              : playlistLibrarySource === 'apple'
                                ? 'No Apple Music playlists loaded — connect under Connection, then refresh in More options.'
                              : playlistLibraryEmptyMessage}
                        </div>
                        ) : (
                          paginatedPlaylists.map((p) => {
                          const assignedRoundCount =
                            playlistAssignedRoundCounts.get(canonicalPlaylistIdForMatch(p.id)) || 0;
                          const listedCount = Math.max(0, Number(p.tracks) || 0);
                          const loadedCount =
                            p.tracksLoaded != null && p.tracksLoaded > 0 ? p.tracksLoaded : null;
                          const trackCount = loadedCount ?? listedCount;
                          const availGap = (p.tracksRemoved ?? 0) + (p.tracksUnplayable ?? 0);
                          const columnNeed = columnSongsOff ? 5 : columnSongs;
                          const listCap = listSongsOff ? 75 : listSongs;
                          const isInsufficient = trackCount < columnNeed;
                          const isAcceptable = trackCount >= columnNeed;
                          const rawDisplayName = stripGoTPrefix
                            ? stripTitleFlagPrefix(p.name, titleFlagStripList)
                            : p.name;
                          const { title: displayName, poolSize } = playlistDisplayParts(
                            rawDisplayName,
                            trackCount,
                          );
                          const needsForPool =
                            !listSongsOff && trackCount >= Math.max(columnNeed, listCap - 25) && trackCount < listCap
                              ? listCap - trackCount
                              : 0;
                          
                          const plainDesc = p.description
                            ? stripPlaylistDescriptionHtml(p.description)
                            : '';
                          const showDescTooltip =
                            Boolean(plainDesc) &&
                            hoveredLibraryPlaylistId != null &&
                            canonicalPlaylistIdForMatch(String(hoveredLibraryPlaylistId)) ===
                              canonicalPlaylistIdForMatch(String(p.id));

                          return (
                            <div
                              key={p.id}
                              className={
                                [
                                  'host-playlist-library-row',
                                  isAcceptable ? 'host-playlist-library-row--ok' : '',
                                  poolSize ? 'host-playlist-library-row--pool' : '',
                                ].filter(Boolean).join(' ')
                              }
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', p.id);
                                e.dataTransfer.effectAllowed = 'copy';
                                setLibraryPlaylistDragActive(true);
                              }}
                              onDragEnd={() => setLibraryPlaylistDragActive(false)}
                              onMouseDown={(e) => e.currentTarget.style.cursor = 'grabbing'}
                              onMouseUp={(e) => e.currentTarget.style.cursor = 'grab'}
                              onDoubleClick={(e) => handleLibraryPlaylistDoubleClick(e, p.id)}
                              onMouseEnter={() => setHoveredLibraryPlaylistId(p.id)}
                              onMouseLeave={() =>
                                setHoveredLibraryPlaylistId((cur) => (cur === p.id ? null : cur))
                              }
                            >
                              <span
                                className={
                                  assignedRoundCount > 0
                                    ? 'host-playlist-assigned-chip host-playlist-assigned-chip--on'
                                    : 'host-playlist-assigned-chip host-playlist-assigned-chip--off'
                                }
                                title={
                                  assignedRoundCount > 0
                                    ? `Assigned to ${assignedRoundCount} round${assignedRoundCount !== 1 ? 's' : ''}`
                                    : undefined
                                }
                                aria-label={
                                  assignedRoundCount > 0
                                    ? `${p.name || 'Playlist'} assigned to ${assignedRoundCount} round${
                                        assignedRoundCount !== 1 ? 's' : ''
                                      }`
                                    : undefined
                                }
                                aria-hidden={assignedRoundCount === 0 || undefined}
                              >
                                {assignedRoundCount > 0 ? (
                                  <>
                                    <Check aria-hidden />
                                    {assignedRoundCount > 1 ? (
                                      <span className="host-playlist-assigned-chip__count">
                                        ×{assignedRoundCount}
                                      </span>
                                    ) : null}
                                  </>
                                ) : null}
                              </span>
                              <span style={{ 
                                flex: 1, 
                                minWidth: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                alignItems: 'flex-start',
                              }}>
                                <span
                                  style={{
                                    position: 'relative',
                                    display: 'flex',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                    fontSize: '0.9rem',
                                    color: isAcceptable ? '#00ff88' : '#fff',
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="host-playlist-library-name-peek"
                                    title={`View songs in ${displayName}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      handlePeekPlaylist(p);
                                    }}
                                  >
                                    {displayName}
                                  </button>
                                  {plainDesc ? (
                                    <span
                                      className="host-playlist-desc-hint"
                                      aria-label={`Playlist description: ${plainDesc}`}
                                    >
                                      note
                                    </span>
                                  ) : !p.youtubeMusic &&
                                    !p.appleMusic &&
                                    !p.catalog &&
                                    !playlistDescQuotaBlocked ? (
                                    <button
                                      type="button"
                                      className="host-playlist-desc-hint host-playlist-desc-hint--load"
                                      title="Load Spotify playlist description (one API call)"
                                      aria-label={`Load description for ${displayName}`}
                                      onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        ensurePlaylistDescriptionFromSpotify(p);
                                      }}
                                      onMouseDown={(e) => e.stopPropagation()}
                                    >
                                      note?
                                    </button>
                                  ) : null}
                                  {poolSize ? (
                                    <span
                                      className="host-playlist-pool-size-chip"
                                      aria-label={`${poolSize} song pool`}
                                    >
                                      {poolSize}+
                                    </span>
                                  ) : null}
                                  {p.youtubeMusic ? (
                                    <span
                                      style={{
                                        fontSize: '0.7rem',
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        background: 'rgba(255, 68, 68, 0.18)',
                                        color: '#ffb4b4',
                                        border: '1px solid rgba(255, 68, 68, 0.35)',
                                      }}
                                      title="YouTube Music playlist (items are videos)"
                                    >
                                      YT
                                    </span>
                                  ) : null}
                                  {!p.youtubeMusic &&
                                    parsedPlaylistTitleFlags.length > 0 &&
                                    playlistMatchesTitleFlags(p.name, parsedPlaylistTitleFlags) && (
                                      <span
                                        style={{
                                          fontSize: '0.7rem',
                                          padding: '2px 6px',
                                          borderRadius: '4px',
                                          background: 'rgba(0, 255, 136, 0.2)',
                                          color: '#00ff88',
                                          border: '1px solid rgba(0, 255, 136, 0.3)',
                                        }}
                                        title={`Matches your title flags (${parsedPlaylistTitleFlags.join(', ')})`}
                                      >
                                        {playlistTitleFlagLabel}
                                      </span>
                                    )}
                                  {showDescTooltip ? (
                                    <span className="host-playlist-desc-tooltip" role="tooltip">
                                      {plainDesc}
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                              <span
                                style={{
                                  fontSize: '0.8rem',
                                  opacity: 0.7,
                                  color: isAcceptable ? '#00ff88' : '#b3b3b3',
                                  flexShrink: 0,
                                  paddingTop: 2,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-end',
                                  gap: 4,
                                  textAlign: 'right',
                                }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                                  {!p.youtubeMusic && p.hasExplicitTracks === true && (
                                    <SpotifyExplicitBadge size="sm" title="This playlist includes at least one Spotify explicit track" />
                                  )}
                                  <span title={
                                    loadedCount != null && loadedCount !== listedCount
                                      ? `${loadedCount} unique tracks loaded this session · ${listedCount} listed on Spotify`
                                      : undefined
                                  }>
                                    {loadedCount != null && loadedCount !== listedCount ? (
                                      <>
                                        {loadedCount} loaded
                                        <span style={{ opacity: 0.65, marginLeft: 4 }}>
                                          · {listedCount} listed
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        {trackCount} {p.youtubeMusic ? 'videos' : 'songs'}
                                      </>
                                    )}
                                  </span>
                                </span>
                                {availGap > 0 && !p.youtubeMusic && !p.catalog ? (
                                  <span className="host-playlist-library-row__avail-warn" title="Excluded from Tempo pool">
                                    {p.tracksUnplayable ? `${p.tracksUnplayable} unavailable` : null}
                                    {p.tracksUnplayable && p.tracksRemoved ? ' · ' : null}
                                    {p.tracksRemoved ? `${p.tracksRemoved} removed` : null}
                                  </span>
                                ) : null}
                              </span>
                              <span
                                role="presentation"
                                className="host-playlist-library-row__assign"
                                onMouseDown={(e) => e.stopPropagation()}
                              >
                                {(() => {
                                  if (!libraryQuickAssignRound) return null;
                                  const inQuickRound = libraryQuickAssignRound.canonicalIds.includes(
                                    canonicalPlaylistIdForMatch(p.id),
                                  );
                                  return (
                                    <button
                                      type="button"
                                      className={
                                        inQuickRound
                                          ? 'host-playlist-quick-add host-playlist-quick-add--added'
                                          : 'host-playlist-quick-add'
                                      }
                                      onClick={() =>
                                        inQuickRound
                                          ? removePlaylistFromRoundBucket(libraryQuickAssignRound.index, p.id)
                                          : addPlaylistToRoundBucket(libraryQuickAssignRound.index, p.id)
                                      }
                                      title={
                                        inQuickRound
                                          ? `Remove from ${libraryQuickAssignRound.name}`
                                          : `Add to ${libraryQuickAssignRound.name}`
                                      }
                                    >
                                      {inQuickRound ? (
                                        <>
                                          <Check className="w-3.5 h-3.5" aria-hidden />
                                          Added
                                        </>
                                      ) : (
                                        <>
                                          <Plus className="w-3.5 h-3.5" aria-hidden />
                                          Add to {libraryQuickAssignRound.name}
                                        </>
                                      )}
                                    </button>
                                  );
                                })()}
                                {eventRounds.length > 1 ? (
                                  <HostPlaylistRoundAssignMenu
                                    playlistId={p.id}
                                    playlistName={rawDisplayName}
                                    rounds={eventRounds}
                                    onAssign={(roundIndex) => addPlaylistToRoundBucket(roundIndex, p.id)}
                                    onUnassign={(roundIndex) =>
                                      removePlaylistFromRoundBucket(roundIndex, p.id)
                                    }
                                  />
                                ) : null}
                              </span>
                              {isInsufficient && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    color: '#ffb347',
                                    whiteSpace: 'nowrap',
                                    padding: '4px 8px',
                                    borderRadius: 6,
                                    border: '1px solid rgba(255,179,71,0.35)',
                                    background: 'rgba(255,179,71,0.08)',
                                    flexShrink: 0,
                                    paddingTop: 6,
                                  }}
                                  title={
                                    p.youtubeMusic
                                      ? `Need at least ${columnNeed} videos for a column`
                                      : `Need at least ${columnNeed} tracks for a column; add songs in Spotify`
                                  }
                                >
                                  Need {columnSongsOff ? 5 : columnSongs}+
                                </span>
                              )}
                              {needsForPool ? (
                                <span
                                  className="host-playlist-pool-nudge"
                                  title={`${needsForPool} more songs needed for a ${listCap}-song one-list round`}
                                >
                                  Need {needsForPool} for 75+
                                </span>
                              ) : null}
                            </div>
                          );
                        })
                        )}
                      </div>
                        </div>
                    )}
                    </div>
                    <div className="host-playlist-round-modal__tools">
                      <h3 className="host-playlist-round-modal__tools-title">More options</h3>
                      <div className="host-playlist-round-modal__tools-body">
                    <HostYoutubeMusicPlaylistLibrary
                      hostSessionReady={hostAuthBootstrapDone}
                      refreshNonce={ytMusicLibraryRefreshNonce}
                      onMixPlaylistsChange={handleYoutubeMusicMixPlaylistsChange}
                    />
                    <HostAppleMusicPlaylistLibrary
                      hostSessionReady={hostAuthBootstrapDone}
                      refreshNonce={appleMusicLibraryRefreshNonce}
                      onMixPlaylistsChange={handleAppleMusicMixPlaylistsChange}
                    />
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 12,
                        maxWidth: 720,
                        padding: '12px 14px',
                        borderRadius: 10,
                        border: '1px solid rgba(0,255,136,0.25)',
                        background: 'rgba(0,255,136,0.06)',
                      }}
                    >
                      <span style={{ fontSize: '0.82rem', color: '#c8d8d0', fontWeight: 600 }}>Add by link</span>
                      <input
                        type="text"
                        value={playlistByLinkInput}
                        onChange={(e) => setPlaylistByLinkInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void addPlaylistByLink();
                        }}
                        placeholder="https://open.spotify.com/playlist/… or id"
                        disabled={!isSpotifyConnected || playlistByLinkLoading}
                        style={{
                          flex: '1 1 220px',
                          minWidth: 180,
                          padding: '10px 12px',
                          borderRadius: 8,
                          border: '1px solid rgba(255,255,255,0.2)',
                          background: 'rgba(0,0,0,0.35)',
                          color: '#fff',
                        }}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}
                        disabled={!isSpotifyConnected || playlistByLinkLoading}
                        onClick={() => void addPlaylistByLink()}
                      >
                        {playlistByLinkLoading ? 'Adding…' : 'Add playlist'}
                      </button>
                    </div>
                    {playlistByLinkError ? (
                      <p style={{ fontSize: '0.82rem', color: '#ff9e6e', margin: '0 0 10px' }}>{playlistByLinkError}</p>
                    ) : null}
                    <div className="host-manager-playlist-export" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        onClick={createOutputPlaylist}
                        disabled={!songList || songList.length === 0 || isSpotifyConnecting}
                        className="btn-secondary"
                        style={{
                          backgroundColor: '#6b46c1',
                          borderColor: '#8b5cf6',
                          color: 'white',
                          fontSize: '0.85rem',
                          padding: '8px 14px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <ListPlus className="w-4 h-4" aria-hidden />
                        Create output playlist
                      </button>
                      <button
                        type="button"
                        onClick={() => void createTonightPlayedPlaylist()}
                        disabled={isSpotifyConnecting}
                        className="btn-secondary"
                        style={{
                          backgroundColor: '#0f766e',
                          borderColor: '#14b8a6',
                          color: 'white',
                          fontSize: '0.85rem',
                          padding: '8px 14px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                        title="Songs called tonight, in order — creates a Spotify playlist when connected"
                      >
                        <ListPlus className="w-4 h-4" aria-hidden />
                        Tonight’s played → Spotify
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const idx =
                            roundBuilderFocusIndex >= 0 &&
                            roundBuilderFocusIndex < eventRounds.length
                              ? roundBuilderFocusIndex
                              : currentRoundIndex;
                          void createRoundCallOrderSpotifyPlaylist(idx);
                        }}
                        disabled={
                          isSpotifyConnecting ||
                          !!roundCallOrderPlaylistUi?.creating ||
                          eventRounds.length === 0
                        }
                        className="btn-secondary"
                        style={{
                          backgroundColor: '#1d4ed8',
                          borderColor: '#3b82f6',
                          color: 'white',
                          fontSize: '0.85rem',
                          padding: '8px 14px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                        title="Full #1–N call order for the focused round (saved snapshot), including songs that never played"
                      >
                        <ListPlus className="w-4 h-4" aria-hidden />
                        Round call order → Spotify
                      </button>
                    </div>
                      </div>
                    </div>

                  </motion.div>
            </div>
  );

  const formatDisplaySyncAge = (lastSeenAt: number | null): string => {
    if (lastSeenAt == null) return 'never';
    const sec = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 1000));
    if (sec < 5) return 'just now';
    if (sec < 60) return `${sec}s ago`;
    return `${Math.floor(sec / 60)}m ago`;
  };

  const displaySyncLabel = formatDisplaySyncAge(displayPresence.lastSeenAt);

  const hostPlayerRoster = useMemo(() => {
    const rows: Array<{
      playerId: string;
      playerName: string;
      inPerson: boolean;
      isVirtual?: boolean;
      avatar?: string;
    }> = [];
    const seen = new Set<string>();
    for (const [playerId, d] of Array.from(joinedPlayersRoster.entries())) {
      seen.add(playerId);
      rows.push({
        playerId,
        playerName: d.playerName,
        inPerson: d.inPerson,
        isVirtual: d.isVirtual === true || playerId.startsWith('virtual:'),
        avatar: d.avatar || '',
      });
    }
    for (const [playerId, card] of Array.from(playerCards.entries())) {
      if (seen.has(playerId)) continue;
      rows.push({
        playerId,
        playerName: String(card?.playerName || 'Player'),
        inPerson: card?.inPerson !== false,
        isVirtual: playerId.startsWith('virtual:'),
        avatar: typeof card?.avatar === 'string' ? card.avatar : '',
      });
    }
    return rows;
  }, [joinedPlayersRoster, playerCards]);

  const preShowChecklistItems = useMemo((): PreShowCheckItem[] => {
    const items: PreShowCheckItem[] = [
      {
        id: 'connection',
        label: 'Playback connected (Spotify and/or YouTube)',
        ok: hostPlaybackSystemsReady,
        warn: !hostPlaybackSystemsReady,
        detail: hostPlaybackSystemsReady ? undefined : 'Open Settings → Playback & connections',
      },
      ...(mixNeedsHostSpotify && isSpotifyConnected
        ? [
            {
              id: 'device',
              label: 'Spotify device ready',
              /** Idle-but-online is not a warning: Start Game transfers playback automatically.
               *  Only offline / unselected devices need host action. */
              ok: !!selectedDevice?.id && !playbackDeviceNotInList,
              warn: !!selectedDevice?.id && playbackDeviceNotInList,
              detail: !selectedDevice?.id
                ? 'Pick a device in Connection'
                : playbackDeviceNotInList
                  ? `${selectedDevice.name} is offline — refresh devices`
                  : selectedDeviceInactive
                    ? `${selectedDevice.name} (idle — activates at Start Game)`
                    : selectedDevice.name,
            } satisfies PreShowCheckItem,
          ]
        : []),
      {
        id: 'display',
        label: 'Projector display connected',
        ok: displayPresence.connected && !displayPresence.stale,
        warn: displayPresence.connected && displayPresence.stale,
        detail: displayPresence.connected ? displaySyncLabel : 'Open /display/' + roomId,
      },
      {
        id: 'mix',
        label: 'Bingo pool built for this round',
        ok: hasFinalizedSongPool || mixFinalized,
        detail: hasFinalizedSongPool ? `${finalizedPoolSongs.length} tracks` : 'Use Show playlists on Game',
      },
      {
        id: 'round',
        label: 'Active round playlist count matches its layout',
        ok:
          currentRoundIndex >= 0 &&
          isValidRoundPlaylistCount(
            eventRounds[currentRoundIndex]?.playlistIds?.length ?? 0,
            eventRounds[currentRoundIndex]?.poolLayout,
          ),
        detail:
          currentRoundIndex >= 0
            ? roundPlaylistStructureCopy(
                eventRounds[currentRoundIndex]?.playlistIds?.length ?? 0,
                eventRounds[currentRoundIndex]?.poolLayout,
              )
            : undefined,
      },
    ];
    return items;
  }, [
    hostPlaybackSystemsReady,
    mixNeedsHostSpotify,
    isSpotifyConnected,
    selectedDevice,
    playbackDeviceNotInList,
    selectedDeviceInactive,
    displayPresence,
    displaySyncLabel,
    hasFinalizedSongPool,
    mixFinalized,
    finalizedPoolSongs.length,
    currentRoundIndex,
    eventRounds,
    roomId,
  ]);

  const roundTimelineRows = useMemo(
    () =>
      eventRounds.map((r, index) => ({
        index,
        name: r.name,
        status: r.status,
        playlistCount: r.playlistIds?.length ?? 0,
        songCount: (() => {
          if (index !== currentRoundIndex) return r.songCount ?? 0;
          const loaded = getBingoPoolTrackCountForRound(index);
          return loaded > 0 ? loaded : r.songCount ?? 0;
        })(),
        poolLayout: r.poolLayout,
        playlistNames: (r.playlistNames || []).map((n) =>
          stripTitleFlagPrefix(String(n || ''), titleFlagStripList),
        ),
        saved: Boolean(r.savedMixSnapshot?.songs?.length),
        /** Live / next-up pointer (Start Game). */
        isCurrent: index === currentRoundIndex,
        /** Settings/library focus — can diverge from live pointer mid-show. */
        isSelected: index === roundBuilderFocusIndex,
        prize: typeof r.prize === 'string' && r.prize.trim() ? r.prize.trim() : undefined,
      })),
    [eventRounds, currentRoundIndex, roundBuilderFocusIndex, titleFlagStripList, getBingoPoolTrackCountForRound],
  );

  const roundTimelineSummary = useMemo(() => {
    const completed = eventRounds.filter((r) => r.status === 'completed').length;
    const active = eventRounds.filter((r) => r.status === 'active').length;
    const planned = eventRounds.filter(
      (r) => r.status === 'planned' && (r.playlistIds || []).length > 0,
    ).length;
    const draft = eventRounds.filter(
      (r) => r.status === 'unplanned' || (r.playlistIds || []).length === 0,
    ).length;
    const total = eventRounds.length;
    const parts: string[] = [];
    if (active > 0) parts.push(`${active} live`);
    if (planned > 0) parts.push(`${planned} planned`);
    if (completed > 0) parts.push(`${completed} done`);
    if (draft > 0) parts.push(`${draft} draft`);
    if (parts.length === 0) return `${total} round${total === 1 ? '' : 's'}`;
    return `${parts.join(' · ')} · ${total} total`;
  }, [eventRounds]);

  const callLogRows = useMemo(
    () =>
      playedInOrder.map((s, i) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
        index: i + 1,
      })),
    [playedInOrder],
  );

  const handleAddRound = useCallback(() => {
    if (eventRounds.length >= MAX_EVENT_ROUNDS) return;
    const newRound: EventRound = {
      id: `round-${Date.now()}`,
      name: `Round ${eventRounds.length + 1}`,
      playlistIds: [],
      playlistNames: [],
      songCount: 0,
      status: 'unplanned',
      bingoPattern: 'line',
    };
    const updated = ensureEventRoundNames([...eventRounds, newRound]);
    handleUpdateRounds(updated);
    const newIndex = updated.length - 1;
    // Mid-game, currentRoundIndex is the live round pointer — only move the prep focus.
    if (gameState !== 'playing') setCurrentRoundIndex(newIndex);
    setRoundBuilderFocusIndex(newIndex);
    addLog(`Added ${newRound.name}`, 'info');
  }, [eventRounds, gameState, handleUpdateRounds, addLog]);

  const handleAddMetaRound = useCallback(
    (kind: 'leftovers' | 'requests') => {
      if (eventRounds.length >= MAX_EVENT_ROUNDS) return;
      const playlistId = kind === 'leftovers' ? LEFTOVERS_PLAYLIST_ID : REQUESTS_PLAYLIST_ID;
      const playlistName = kind === 'leftovers' ? LEFTOVERS_PLAYLIST_NAME : REQUESTS_PLAYLIST_NAME;
      const existingIndex = eventRounds.findIndex(
        (round) => round.kind === kind || round.playlistIds?.includes(playlistId),
      );
      if (existingIndex >= 0) {
        setRoundBuilderFocusIndex(existingIndex);
        if (gameState !== 'playing') setCurrentRoundIndex(existingIndex);
        showToast(`${kind === 'leftovers' ? 'Leftovers' : 'Requests'} is already on the timeline.`, 'info');
        return;
      }
      const songCount =
        kind === 'leftovers' ? leftoverPoolSongs.length : requestPoolSongs.length;
      const newRound: EventRound = {
        id: `${kind}-${Date.now()}`,
        kind,
        name: kind === 'leftovers' ? 'Leftovers' : 'Requests',
        playlistIds: [playlistId],
        playlistNames: [playlistName],
        songCount,
        status: 'planned',
        bingoPattern: 'line',
      };
      const updated = ensureEventRoundNames([...eventRounds, newRound]);
      handleUpdateRounds(updated);
      const newIndex = updated.length - 1;
      if (gameState !== 'playing') setCurrentRoundIndex(newIndex);
      setRoundBuilderFocusIndex(newIndex);
      syncMixFromRound(newIndex, updated[newIndex]);
      addLog(`Added ${newRound.name} meta-round`, 'info');
    },
    [
      eventRounds,
      gameState,
      leftoverPoolSongs.length,
      requestPoolSongs.length,
      handleUpdateRounds,
      syncMixFromRound,
      addLog,
      showToast,
    ],
  );

  const handleMoveRound = useCallback(
    (fromIndex: number, toIndex: number) => {
      const rounds = eventRoundsRef.current;
      if (fromIndex < 0 || fromIndex >= rounds.length) return;
      if (toIndex < 0 || toIndex >= rounds.length) return;
      if (fromIndex === toIndex) return;
      if (gameState === 'playing' && fromIndex === currentRoundIndexRef.current) {
        showToast('That round is live — end the round before moving it. Other rounds can be reordered.', 'info');
        return;
      }
      const next = [...rounds];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      const normalized = ensureEventRoundNames(next);
      handleUpdateRounds(normalized, { reorder: { from: fromIndex, to: toIndex } });
      addLog(`Moved ${item.name} ${toIndex < fromIndex ? 'earlier' : 'later'}`, 'info');
    },
    [gameState, handleUpdateRounds, addLog, showToast],
  );

  const handleRemoveRound = useCallback(
    (roundIndex: number) => {
      if (gameState === 'playing' && roundIndex === currentRoundIndex) {
        showToast('That round is live — end the round before deleting it. Other rounds can be deleted.', 'info');
        return;
      }
      if (eventRounds.length <= 1) return;
      const round = eventRounds[roundIndex];
      if (!round) return;
      const hasContent =
        (round.playlistIds?.length ?? 0) > 0 || Boolean(round.savedMixSnapshot?.songs?.length);
      if (
        hasContent &&
        !window.confirm(`Delete ${round.name}? Its playlist assignments and saved mix will be removed.`)
      ) {
        return;
      }
      const updated = ensureEventRoundNames(eventRounds.filter((_, i) => i !== roundIndex));
      handleUpdateRounds(updated);
      const clampToUpdated = (cur: number) => {
        const next = cur > roundIndex ? cur - 1 : cur;
        return Math.max(0, Math.min(next, updated.length - 1));
      };
      setCurrentRoundIndex(clampToUpdated);
      setRoundBuilderFocusIndex(clampToUpdated);
      addLog(`Deleted ${round.name}`, 'info');
    },
    [eventRounds, gameState, currentRoundIndex, handleUpdateRounds, addLog, showToast],
  );

  const handleExportEventRecap = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      roomId,
      gameState,
      rounds: eventRounds,
      winners,
      roundWinners,
      playedInOrder,
      currentRoundIndex,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tempo-recap-${roomId}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('Exported event recap JSON', 'info');
  }, [roomId, gameState, eventRounds, winners, roundWinners, playedInOrder, currentRoundIndex, addLog]);

  const handleDownloadPlayerFeedback = useCallback(() => {
    if (playerFeedback.length === 0) return;
    const blob = new Blob([feedbackExportText(roomId, playerFeedback)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tempo-feedback-${roomId || 'room'}-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    addLog(`Downloaded ${playerFeedback.length} player feedback message(s)`, 'info');
  }, [roomId, playerFeedback, addLog]);

  const handleCopyPlayerFeedback = useCallback(() => {
    if (playerFeedback.length === 0) return;
    void navigator.clipboard.writeText(feedbackExportText(roomId, playerFeedback)).then(
      () => showToast(`Copied ${playerFeedback.length} feedback message(s)`, 'success'),
      () => showToast('Could not copy player feedback', 'error'),
    );
  }, [roomId, playerFeedback]);

  const handleAddVirtualPlayers = useCallback(
    (count: number) => {
      if (!socket || !roomId) {
        showToast('Open a room first.', 'error');
        return;
      }
      socket.emit('host-add-virtual-players', { roomId, count });
    },
    [socket, roomId],
  );

  const handleRemoveVirtualPlayers = useCallback(() => {
    if (!socket || !roomId) {
      showToast('Open a room first.', 'error');
      return;
    }
    socket.emit('host-remove-virtual-players', { roomId });
  }, [socket, roomId]);

  const handleFeatureFlag = useCallback(
    (id: string, on: boolean) => {
      if (!socket || !roomId) return;
      socket.emit('host-set-feature-flag', { roomId, id, on });
    },
    [socket, roomId],
  );

  const handleFeatureSafeMode = useCallback(
    (on: boolean) => {
      if (!socket || !roomId) return;
      socket.emit('host-set-feature-safe-mode', { roomId, on });
    },
    [socket, roomId],
  );

  const handleCopyJoinLink = useCallback(() => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomId || '')}`;
    void navigator.clipboard.writeText(url).then(
      () => showToast('Join link copied', 'success'),
      () => showToast('Could not copy link', 'error'),
    );
  }, [roomId]);

  const publicDisplayUrl = roomId
    ? `${window.location.origin}/display/${encodeURIComponent(roomId)}`
    : '';

  const handleCopyDisplayLink = useCallback(() => {
    if (!publicDisplayUrl) return;
    void navigator.clipboard.writeText(publicDisplayUrl).then(
      () => showToast('Display link copied', 'success'),
      () => showToast('Could not copy link', 'error'),
    );
  }, [publicDisplayUrl]);

  return (
    <div
      className="host-view host-glass-theme"
      data-game-layout={gameLayout}
      data-game-live={gameState === 'playing' ? 'true' : 'false'}
    >
      <div className="host-view__bg" aria-hidden />
      {!hideYoutubeCornerPlayer ? (
        <HostYoutubeIframePlayer
          videoId={youtubeHostPlayback?.videoId ?? null}
          startSeconds={(youtubeHostPlayback?.startMs ?? 0) / 1000}
          snippetSeconds={youtubeHostPlayback?.snippetSeconds ?? snippetLength}
          volume={playbackState.volume}
        />
      ) : null}
      <HostAppleMusicPlayer
        playback={appleHostPlayback}
        volume={playbackState.volume}
        isPlaying={isPlaying}
      />
      <HostAcknowledgeModal
        open={hostAckNotification != null}
        title={hostAckNotification?.title ?? ''}
        message={hostAckNotification?.message ?? ''}
        variant={hostAckNotification?.variant ?? 'warning'}
        acknowledgeLabel="OK"
        onAcknowledge={() => setHostAckNotification(null)}
      />
      <HostAcknowledgeModal
        open={fiveByFifteenInsufficientModal != null}
        title={
          fiveByFifteenInsufficientModal?.variant === 'blocked'
            ? 'Cannot finalize as 5×15'
            : '5×15 mode unavailable'
        }
        message={
          fiveByFifteenInsufficientModal?.variant === 'blocked'
            ? 'Each of the five playlists must contribute 15 unique tracks after removing duplicate songs across all five columns (same rule as the live game). Adjust your playlists and try Finalize mix again.'
            : 'The mix was finalized, but this room could not enter true 5×15 column mode. Cards and playback are using a fallback layout instead of five fixed B–O columns. Fix the issues below and finalize again before starting if you need strict 5×15.'
        }
        variant={fiveByFifteenInsufficientModal?.variant === 'blocked' ? 'error' : 'warning'}
        detailBullets={fiveByFifteenInsufficientModal?.warnings}
        acknowledgeLabel="OK"
        onAcknowledge={() => setFiveByFifteenInsufficientModal(null)}
      />
      <TitleHoverPopLayer pop={titlePop.pop} />
      <motion.div 
        className="host-container"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{ minHeight: 0 }}
      >
        <div className="host-shell">
          <nav className="host-sidebar host-glass-panel" aria-label="Host navigation">
            {HOST_GLASS_NAV_ITEMS.map((item) => {
              const pendingRequests =
                item.id === 'requests'
                  ? songRequests.filter((r) => r.status === 'pending').length
                  : 0;
              return (
              <button
                key={item.id}
                type="button"
                className={
                  hostGlassNav === item.id
                    ? 'host-sidebar__btn host-sidebar__btn--active'
                    : 'host-sidebar__btn'
                }
                aria-current={hostGlassNav === item.id ? 'page' : undefined}
                aria-label={
                  pendingRequests > 0
                    ? `${item.label}, ${pendingRequests} waiting`
                    : item.label
                }
                onClick={() => onHostGlassNav(item.id)}
              >
                {hostNavIcons[item.id]}
                <span>{item.label}</span>
                {pendingRequests > 0 ? (
                  <span className="host-sidebar__chip" aria-hidden>
                    {pendingRequests > 99 ? '99+' : pendingRequests}
                  </span>
                ) : null}
              </button>
              );
            })}
          </nav>
          <div className="host-shell__main" ref={hostShellMainRef}>
        {/* Header */}
        <div className="host-header host-header--r4">
          <div className="host-header__brand">
            <h1 className="host-header__title">
              <Gamepad2 className="host-header__icon" aria-hidden />
              <span className="host-header__title-text">
                <span className="host-header__app">TEMPO</span>
                <span className="host-header__role">Host</span>
              </span>
            </h1>
            <p className="host-header__room-pill">
              {gameState === 'playing' ? (
                <span className="host-header__live-dot" aria-hidden />
              ) : null}
              Room <strong>{roomId}</strong>
              <span className="host-header__state">
                {gameState === 'playing'
                  ? ' · Live'
                  : gameState === 'ended'
                    ? ' · Ended'
                    : ' · Setup'}
              </span>
              {simulateSpotifyPlayback ? (
                <span
                  className="host-header__state"
                  style={{ color: '#ffb347', fontWeight: 700 }}
                  title="Spotify Connect player calls are skipped"
                >
                  {' '}
                  · Simulated playback
                </span>
              ) : null}
            </p>
          </div>
          <div className="room-info host-header__toolbar">
            <button
              type="button"
              className="btn-secondary host-connection-toolbar-btn"
              onClick={() => openHostTutorial(0)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
              title="Guided host training"
            >
              <BookOpen className="w-4 h-4" aria-hidden />
              Guide
            </button>
            {hostAccount ? (
              <span
                className="host-account-chip"
                title={
                  [hostAccount.displayName, hostAccount.email].filter(Boolean).join(' · ') ||
                  `Host account #${hostAccount.id}`
                }
              >
                {hostAccount.displayName?.trim() ||
                  hostAccount.email?.split('@')[0]?.trim() ||
                  `Account #${hostAccount.id}`}
              </span>
            ) : hostAccount === null ? (
              <span className="host-account-chip host-account-chip--muted" title="Sign in from home (Google) to link a host account.">
                No Tempo account linked
              </span>
            ) : null}
          </div>
        </div>

        {isSpotifyConnected && webApiQuarantine.active && webApiQuarantineBannerText ? (
          <div
            role="status"
            aria-live="polite"
            className="host-spotify-quarantine-banner"
            style={{
              margin: '0 0 0',
              padding: '12px 18px',
              borderRadius: 10,
              background: 'rgba(255, 193, 7, 0.1)',
              border: '1px solid rgba(255, 193, 7, 0.42)',
              color: 'rgba(255, 240, 210, 0.98)',
              fontSize: '0.88rem',
              lineHeight: 1.55,
            }}
          >
            <strong style={{ color: '#ffc14a', display: 'block', marginBottom: 6 }}>Spotify is rate limiting</strong>
            {webApiQuarantineBannerText}
          </div>
        ) : null}

        {showTutorialSuggestion && !hostTutorialOpen ? (
          <div className="host-tutorial-suggest" role="status">
            <span>New to hosting? Take the guided tour.</span>
            <div className="host-tutorial-suggest__actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setHostTutorialSuggestionDismissed();
                  setShowTutorialSuggestion(false);
                }}
              >
                Dismiss
              </button>
              <button type="button" className="btn-primary" onClick={() => openHostTutorial(0)}>
                Start guide
              </button>
            </div>
          </div>
        ) : null}

        {/* Main Content */}
        <div className="host-content host-content--dashboard" style={{ paddingBottom: '20px' }}>
          <div className="tab-content host-unified host-glass-workspace">
            {hostGlassNav === 'game' && !hostRoomHydrating ? (
              <HostGameModeBanner
                mode={gameModeBannerMode}
                roundName={
                  hostActiveRoundSummary.roundName ??
                  (currentRoundIndex >= 0 ? `Round ${currentRoundIndex + 1}` : 'No round selected')
                }
                roundPosition={currentRoundIndex >= 0 ? currentRoundIndex + 1 : null}
                roundTotal={eventRounds.length}
                hint={gameModeBannerHint}
                paused={gamePaused}
              />
            ) : null}

            {showHostSetupCockpit && hostGlassNav === 'game' ? (
              <div className="host-setup-cockpit">
                <HostSetupStatusStrip
                  roomId={roomId || ''}
                  gameState={gameState}
                  playback={hostSetupPlaybackStatus}
                  onOpenConnection={() => onHostGlassNav('settings')}
                  displayConnected={displayPresence.connected}
                  displayStale={displayPresence.stale}
                  displaySyncLabel={displaySyncLabel}
                  displayUrl={publicDisplayUrl}
                  playerCount={hostPlayerRoster.length}
                  onCopyJoinLink={handleCopyJoinLink}
                />
                <div data-host-tutorial="next-round">
                  <HostRoundTimeline
                    className="host-round-timeline--cockpit"
                    rounds={roundTimelineRows}
                    summary={roundTimelineSummary}
                    emptyHint="Add music on the Rounds tab — your round will show up here."
                    columnLetters={bingoColumnLettersArr}
                    onSelectRound={handleSelectRoundForSettings}
                    onMoveRound={handleMoveRound}
                    moveRoundLockedIndex={moveRoundLockedIndex}
                    onSetNextRound={handleSelectRoundForPrep}
                  />
                </div>
                <div className="host-setup-flow__panel host-glass-panel" data-host-tutorial="play">
                  <HostSetupPlayStep
                    roomId={roomId ?? null}
                    roundName={hostActiveRoundSummary.roundName}
                    playlistNames={hostActiveRoundSummary.playlistNames}
                    patternLabel={hostActiveRoundSummary.patternLabel}
                    snippetLength={snippetLength}
                    randomStartsLabel={hostActiveRoundSummary.randomStartsLabel}
                    titleRevealLabel={hostActiveRoundSummary.titleRevealLabel}
                    poolCount={hostActiveRoundSummary.poolCount}
                    prepRoundReadyForGoLive={prepRoundReadyForGoLive}
                    showPrimaryFinalizeMixButton={showPrimaryFinalizeMixButton}
                    mixGameActionsBlocked={mixGameActionsBlocked}
                    finalizeMixBusy={finalizeMixBusy}
                    finalizeMixElapsedSec={finalizeMixElapsedSec}
                    playlistAvailabilityIssues={playlistAvailabilityIssues}
                    preShowChecklistItems={preShowChecklistItems}
                    onFinalizeMix={() => void finalizeMix()}
                    hasFinalizedSongPool={hasFinalizedSongPool}
                    onOpenPool={() => setShowBingoPoolModal(true)}
                  />
                </div>
              </div>
            ) : null}

            {hostGlassNav === 'setup' ? (
              <HostSetupTabWorkspace
                rounds={roundTimelineRows}
                roundSummary={roundTimelineSummary}
                columnLetters={bingoColumnLettersArr}
                onSelectRound={handleSelectRoundForSettings}
                onMoveRound={handleMoveRound}
                moveRoundLockedIndex={moveRoundLockedIndex}
                onSetNextRound={handleSelectRoundForPrep}
                playlistReady={setupPlaylistReady}
                prepRoundReadyForGoLive={prepRoundReadyForGoLive}
                onGoToRounds={() => onHostGlassNav('rounds')}
                onGoToGame={() => onHostGlassNav('game')}
                liveSettingsHint={
                  gameState === 'playing' &&
                  roundBuilderFocusIndex !== currentRoundIndex &&
                  roundBuilderFocusIndex >= 0 &&
                  currentRoundIndex >= 0
                    ? `Editing ${eventRounds[roundBuilderFocusIndex]?.name ?? 'this round'} — live mix stays on ${eventRounds[currentRoundIndex]?.name ?? 'the current round'}.`
                    : gameState === 'playing'
                      ? 'Pick another round above to edit its pattern without changing the live mix.'
                      : null
                }
              >
                <div className="host-rounds-panel__planner">{renderHostRoundPlanner('criteria')}</div>
              </HostSetupTabWorkspace>
            ) : null}

            {showGameDashboard ? (
              <>
                <details
                  className="host-game-tonight host-glass-panel"
                  open={
                    gameLayout === 'classic' ? tonightOpen : false
                  }
                  onToggle={(e) => {
                    if (gameLayout !== 'classic') {
                      e.preventDefault();
                      setTonightOpen(false);
                      return;
                    }
                    setTonightOpen(e.currentTarget.open);
                  }}
                  data-host-tutorial="next-round"
                >
                  <summary className="host-game-tonight__summary">
                    Tonight
                    {hostActiveRoundSummary.roundName ? (
                      <span className="host-game-tonight__summary-meta">
                        · {hostActiveRoundSummary.roundName}
                        {hostActiveRoundSummary.playedCount != null &&
                        hostActiveRoundSummary.poolCount != null
                          ? ` · ${hostActiveRoundSummary.playedCount}/${hostActiveRoundSummary.poolCount}`
                          : ''}
                      </span>
                    ) : null}
                  </summary>
                  <div className="host-game-tonight__body">
                    <HostRoundTimeline
                      className="host-round-timeline--game host-game-tonight__nested"
                      rounds={roundTimelineRows}
                      summary={roundTimelineSummary}
                      onSelectRound={handleSelectRoundForSettings}
                      onMoveRound={handleMoveRound}
                      moveRoundLockedIndex={moveRoundLockedIndex}
                      onSetNextRound={handleSelectRoundForPrep}
                      columnLetters={bingoColumnLettersArr}
                    />
                    {(eventRounds.length > 0 || roundWinners.length > 0) && (
                      <HostNightBoardPanel
                        className="host-game-tonight__nested"
                        plannedRounds={eventRounds.map((r) => ({
                          name: r.name,
                          prize: r.prize,
                          status: r.status,
                          winnerName: r.winnerName,
                          winnerAvatar: r.winnerAvatar,
                          patternPrizeLadder: r.patternPrizeLadder,
                        }))}
                        winners={roundWinners}
                        liveLadder={livePatternPrizeLadder}
                        liveRoundIndex={currentRoundIndex}
                        showOnProjector={showNightBoard}
                        onToggleProjector={setNightBoardVisible}
                        roomId={roomId || undefined}
                      />
                    )}
                  </div>
                </details>
                {gameLayout === 'show_desk' &&
                gameState === 'playing' &&
                bingoVerificationCount > 0 ? (
                  <div
                    className="host-game-verify-slot host-game-verify-slot--desk"
                    data-host-tutorial="bingo-verify"
                  >
                    <HostGameLivePanel
                      bingoVerificationCount={bingoVerificationCount}
                      pendingPlayerName={pendingVerification?.playerName ?? null}
                      onOpenBingoVerification={openBingoVerification}
                    />
                  </div>
                ) : null}
                  <HostGameDashboard
                    gameState={gameState}
                    gameLayout={gameLayout}
                    currentSong={currentSong}
                    gamePaused={gamePaused}
                    pendingVerification={pendingVerification}
                    onReplayClip={replayCurrentClip}
                    onMarkPlayed={markCurrentSongPlayed}
                    markPlayedBusy={markPlayedBusy}
                    isPlaying={isPlaying}
                    isMuted={isMuted}
                    playbackState={playbackState}
                    playbackTrackNumber={playbackTrackNumber}
                    playbackTrackTotal={playbackTrackTotal}
                    snippetLength={snippetLength}
                    roundName={hostActiveRoundSummary.roundName}
                    patternLabel={hostActiveRoundSummary.patternLabel}
                    poolCount={hostActiveRoundSummary.poolCount}
                    playedCount={hostActiveRoundSummary.playedCount}
                    remainingCount={hostActiveRoundSummary.remainingCount}
                    percentComplete={hostActiveRoundSummary.percentComplete}
                    roundStatus={hostActiveRoundSummary.roundStatus}
                    roundStatusLabel={hostActiveRoundSummary.roundStatusLabel}
                    titleRevealLabel={hostActiveRoundSummary.titleRevealLabel}
                    randomStartsLabel={hostActiveRoundSummary.randomStartsLabel}
                    mixFinalized={hostActiveRoundSummary.mixFinalized}
                    savedRound={hostActiveRoundSummary.savedRound}
                    playersOnlineCount={hostActiveRoundSummary.playersOnlineCount}
                    winnersCount={hostActiveRoundSummary.winnersCount}
                    lastPlayed={hostActiveRoundSummary.lastPlayed}
                    playlistNames={hostActiveRoundSummary.playlistNames}
                    poolSongs={finalizedPoolSongs}
                    playlistAvailabilityIssues={playlistAvailabilityIssues}
                    prepRoundReadyForGoLive={prepRoundReadyForGoLive}
                    showPrimaryFinalizeMixButton={showPrimaryFinalizeMixButton}
                    mixGameActionsBlocked={mixGameActionsBlocked}
                    finalizeMixBusy={finalizeMixBusy}
                    finalizeMixElapsedSec={finalizeMixElapsedSec}
                    savedRoundRoomSyncBusy={savedRoundRoomSyncBusy}
                    isSpotifyConnecting={isSpotifyConnecting}
                    mixNeedsHostSpotify={mixNeedsHostSpotify}
                    gameTabRoundBuilderReady={gameTabRoundBuilderReady}
                    hasFinalizedSongPool={hasFinalizedSongPool}
                    playerCardsCount={playerCards.size}
                    onPause={pauseSong}
                    onSkip={skipSong}
                    onMuteToggle={handleMuteToggle}
                    onVolumeChange={handleVolumeChange}
                    setIsMuted={setIsMuted}
                    setPlaybackVolume={(v) => setPlaybackState((prev) => ({ ...prev, volume: v }))}
                    onStartGame={() => void startGame()}
                    onFinalizeMix={() => void finalizeMix()}
                    onOpenLibrary={openPlaylistLibrary}
                    onOpenPool={() => setShowBingoPoolModal(true)}
                    onOpenPlayerCards={openPlayerCardsModal}
                    onResetDisplayLetters={resetDisplayLetters}
                    onResumeGame={handleManualResumeGame}
                    getDisplaySongTitle={getDisplaySongTitle}
                    getDisplaySongArtist={getDisplaySongArtist}
                    callLog={callLogRows}
                    canUndoSkip={canUndoSkip}
                    onUndoSkip={undoLastSkip}
                    hostRoomHydrating={hostRoomHydrating}
                    onResyncRoomState={resyncHostRoomState}
                  />

                {!showHostSetupCockpit &&
                gameState === 'waiting' &&
                  !hostRoomHydrating &&
                  !currentSong &&
                  !hasFinalizedSongPool &&
                  !gameTabRoundBuilderReady ? (
                  <div className="host-r4-alert host-glass-panel">
                    <p className="host-r4-alert__title">No song mix yet</p>
                    <p className="host-r4-alert__body">
                      {mixPlaylistSelection.length === 0
                        ? 'Add playlists on Rounds, then connect playback under Settings if needed.'
                        : 'Build the song pool, then start from the bar below.'}
                    </p>
                  </div>
                ) : null}

                {!showHostSetupCockpit && showFinalizedButEmptyPool ? (
                  <div className="host-r4-alert host-r4-alert--warn host-glass-panel" role="alert">
                    <p className="host-r4-alert__title">Mix finalized, but no track list in this view</p>
                    <p className="host-r4-alert__body">
                      Spotify may have rate limited playlist fetches. Try Refresh in Library, wait a few minutes, or
                      reload this page.
                    </p>
                  </div>
                ) : null}

                {gameLayout !== 'show_desk' &&
                gameState === 'playing' &&
                bingoVerificationCount > 0 ? (
                  <div data-host-tutorial="bingo-verify">
                  <HostGameLivePanel
                    bingoVerificationCount={bingoVerificationCount}
                    pendingPlayerName={pendingVerification?.playerName ?? null}
                    onOpenBingoVerification={openBingoVerification}
                  />
                  </div>
                ) : gameLayout === 'show_desk' &&
                  gameState === 'playing' &&
                  bingoVerificationCount > 0 ? null : (
                  <div data-host-tutorial="bingo-verify" className="host-tutorial-anchor" aria-hidden />
                )}
              </>
            ) : null}

            {hostGlassNav === 'game' && !hostRoomHydrating ? (
              <HostQuickBar
                gameState={gameState}
                gameLayout={gameLayout}
                canRejectBingo={!!pendingVerification && !isProcessingVerification}
                canResume={gamePaused || !!pendingVerification}
                transportLocked={!!pendingVerification || isProcessingVerification}
                feedbackCount={playerFeedback.length}
                hasNextPlanned={getNextPlannedRound() >= 0}
                prepRoundReadyForGoLive={prepRoundReadyForGoLive}
                mixGameActionsBlocked={mixGameActionsBlocked}
                startGameLabel={
                  savedRoundRoomSyncBusy
                    ? 'Syncing…'
                    : isSpotifyConnecting && mixNeedsHostSpotify
                      ? 'Connecting Spotify…'
                      : 'Start game'
                }
                onSetRound={() => void handleSetRoundOnDisplay()}
                onResetSplash={() => {
                  socket?.emit('display-show-splash', { roomId });
                  showToast('Projector back on the splash screen.', 'info');
                }}
                onStartGame={() => void startGame()}
                onRejectBingo={() => void rejectBingo()}
                onResume={handleManualResumeGame}
                onRedoLastCall={handleSkipToPrevious}
                onOpenFeedback={() => setShowPlayerFeedbackModal(true)}
                onEndRound={handleEndRound}
                onResetCurrentRound={resetCurrentRound}
                onStartNextPlanned={handlePrepareNextPlannedRound}
                onResetEvent={resetEvent}
                onClearPrepCache={clearRoomRoundPrepStorage}
                hasFinalizedSongPool={hasFinalizedSongPool}
                onOpenPool={() => setShowBingoPoolModal(true)}
                onBump={replayCurrentClip}
                onMarkPlayed={markCurrentSongPlayed}
                markPlayedBusy={markPlayedBusy}
                canBumpOrMark={!!currentSong && gameState === 'playing'}
              />
            ) : null}

            {hostGlassNav === 'players' && roomId ? (
              <div data-host-tutorial="players">
                <HostPlayersPanel
                  roomId={roomId}
                  playerCardsCount={playerCards.size}
                  roster={hostPlayerRoster}
                  onOpenPlayerCards={openPlayerCardsModal}
                  onCopyJoinLink={handleCopyJoinLink}
                  onAddVirtualPlayers={handleAddVirtualPlayers}
                  onRemoveVirtualPlayers={handleRemoveVirtualPlayers}
                  practicePlayersOn={
                    featureFlags?.flags.some((flag) => flag.id === 'virtual-players' && flag.active) === true
                  }
                />
              </div>
            ) : null}

            {hostGlassNav === 'requests' && roomId ? (
              <div data-host-tutorial="requests">
                <HostRequestsPanel
                  requests={songRequests}
                  poolTrackCount={requestPoolSongs.length}
                  approvalCount={songRequests.filter((r) => r.status === 'approved').length}
                  pendingCount={songRequests.filter((r) => r.status === 'pending').length}
                  busyRequestId={requestModerationBusyId}
                  searchingRequestId={requestSearchingId}
                  trackPicker={requestTrackPicker}
                  maxSongRequestsPerPlayer={maxSongRequestsPerPlayer}
                  isLiveRound={gameState === 'playing'}
                  onMaxSongRequestsPerPlayerChange={updateMaxSongRequestsPerPlayer}
                  onHostAddRequest={hostAddSongRequest}
                  onModerate={(request, status, searchQuery) =>
                    void moderateSongRequest(request, status, searchQuery)
                  }
                  onConfirmTrack={(request, track) => void confirmSongRequestTrack(request, track)}
                  onCancelTrackPicker={() => setRequestTrackPicker(null)}
                  onSearchAgain={(request, searchQuery) =>
                    void searchAgainSongRequest(request, searchQuery)
                  }
                  onReopen={(request) => void reopenSongRequest(request)}
                  onRemove={(request) => void removeSongRequest(request)}
                  onClearAll={clearAllSongRequests}
                  onGoToRounds={() => onHostGlassNav('rounds')}
                />
              </div>
            ) : null}

            {hostGlassNav === 'settings' ? (
              <div>
              <HostSettingsPanel
                connectionPanel={hostConnectionPanel}
                roomId={roomId ?? null}
                activityEntries={activityLog}
                onExportEventRecap={handleExportEventRecap}
                playerFeedback={playerFeedback}
                onDownloadPlayerFeedback={handleDownloadPlayerFeedback}
                onCopyPlayerFeedback={handleCopyPlayerFeedback}
                tipEntries={hostTips}
                tipNight={tipNight}
                extrasEnabled={manualPlayerExtras}
                tipNightActive={
                  featureFlags?.flags.some((flag) => flag.id === 'tip-night' && flag.active) !== false
                }
                resolveTipGrantTarget={resolveTipGrantTarget}
                onGrantTipExtra={grantPlayerExtra}
                onMarkTipReceived={markTipReceived}
                markingTipId={markingTipId}
                hybridInPersonPlusOnline={hybridInPersonPlusOnline}
                onHybridChange={(v) => {
                  setHybridInPersonPlusOnline(v);
                  try {
                    socket?.emit('set-hybrid-mode', { roomId, hybridInPersonPlusOnline: v });
                  } catch {
                    /* ignore */
                  }
                }}
                bingoWinPolicy={bingoWinPolicy}
                onBingoWinPolicyChange={updateBingoWinPolicy}
                oneWinPerRound={oneWinPerRound}
                onOneWinPerRoundChange={updateOneWinPerRound}
                columnSongs={columnSongs}
                onColumnSongsChange={(n) => setColumnSongs(Math.min(15, Math.max(5, Math.round(n) || 15)))}
                columnSongsOff={columnSongsOff}
                onColumnSongsOffChange={setColumnSongsOff}
                listSongs={listSongs}
                onListSongsChange={(n) => setListSongs(Math.min(75, Math.max(25, Math.round(n) || 75)))}
                listSongsOff={listSongsOff}
                onListSongsOffChange={setListSongsOff}
                snippetLength={snippetLength}
                onSnippetLengthChange={handleSnippetLengthChange}
                randomStarts={randomStarts}
                onRandomStartsChange={handleRandomStartsChange}
                playlistTitleFlags={playlistTitleFlags}
                onPlaylistTitleFlagsChange={setPlaylistTitleFlags}
                publicDisplayTitleRevealMode={publicDisplayTitleRevealMode}
                onTitleRevealModeChange={(raw) =>
                  updatePublicDisplayTitleRevealMode(normalizePublicDisplayTitleRevealMode(raw))
                }
                letterRevealIntervalSec={letterRevealIntervalSec}
                onLetterRevealIntervalChange={updatePublicDisplayLetterRevealInterval}
                publicDisplayLetterRevealToast={publicDisplayLetterRevealToast}
                onLetterRevealToastChange={updatePublicDisplayLetterRevealToast}
                bingoColumnLetters={bingoColumnLetters}
                onBingoColumnLettersChange={updateBingoColumnLetters}
                maxPlayerBingoCards={maxPlayerBingoCards}
                onMaxPlayerBingoCardsChange={updateMaxPlayerBingoCards}
                maxPlayerBingoCardsLocked={gameState === 'playing' || gamePaused}
                manualPlayerExtras={manualPlayerExtras}
                onManualPlayerExtrasChange={updateManualPlayerExtras}
                gameLayout={gameLayout}
                onGameLayoutChange={(v) => setGameLayout(normalizeGameLayout(v))}
                autoCreatePlayedSpotifyPlaylist={autoCreatePlayedSpotifyPlaylist}
                onAutoCreatePlayedSpotifyPlaylistChange={setAutoCreatePlayedSpotifyPlaylist}
                preferCleanRecordings={preferCleanRecordings}
                onPreferCleanRecordingsChange={setPreferCleanRecordings}
                onFindCleanRecordings={findCleanRecordings}
                findCleanBusy={cleanEditBusy}
                findCleanDisabled={!roomId}
                featureFlags={featureFlags}
                onFeatureFlag={handleFeatureFlag}
                onFeatureSafeMode={handleFeatureSafeMode}
              />
              {cleanEditReview ? (
                <CleanEditReview
                  proposals={cleanEditReview}
                  roundLabel={cleanEditRoundLabel}
                  rateLimited={cleanEditRateLimited}
                  busy={cleanEditBusy}
                  onCancel={() => setCleanEditReview(null)}
                  onUse={(selected) => void useCleanRecordings(selected)}
                />
              ) : null}
              </div>
            ) : null}

            {hostGlassNav === 'rounds' ? (
              <HostRoundsTabWorkspace
                timeline={
                  <HostRoundTimeline
                    className="host-round-timeline--rounds-tab"
                    rounds={roundTimelineRows}
                    summary={roundTimelineSummary}
                    onSelectRound={handleFocusRoundForLibrary}
                    onAddRound={handleAddRound}
                    canAddRound={eventRounds.length < MAX_EVENT_ROUNDS}
                    onAddLeftoversRound={() => handleAddMetaRound('leftovers')}
                    canAddLeftoversRound={
                      eventRounds.length < MAX_EVENT_ROUNDS &&
                      !eventRounds.some(
                        (round) =>
                          round.kind === 'leftovers' ||
                          round.playlistIds?.includes(LEFTOVERS_PLAYLIST_ID),
                      )
                    }
                    onAddRequestsRound={() => handleAddMetaRound('requests')}
                    canAddRequestsRound={
                      eventRounds.length < MAX_EVENT_ROUNDS &&
                      !eventRounds.some(
                        (round) =>
                          round.kind === 'requests' ||
                          round.playlistIds?.includes(REQUESTS_PLAYLIST_ID),
                      )
                    }
                    onRemoveRound={handleRemoveRound}
                    canRemoveRound={eventRounds.length > 1}
                    onMoveRound={handleMoveRound}
                    moveRoundLockedIndex={moveRoundLockedIndex}
                    onSetNextRound={handleSelectRoundForPrep}
                    onDropPlaylist={addPlaylistToRoundBucket}
                    dropTargetsActive={libraryPlaylistDragActive}
                    columnLetters={bingoColumnLettersArr}
                  />
                }
                library={<div data-host-tutorial="playlist">{playlistRoundBuilderBody}</div>}
                summary={
                  selectedRoundForPanel ? (
                    <HostSelectedRoundPanel
                      roundName={selectedRoundForPanel.name}
                      status={selectedRoundForPanel.status}
                      songCount={selectedRoundForPanel.songCount}
                      playlists={selectedRoundForPanel.playlists}
                      poolLayout={eventRounds[selectedRoundForPanel.index]?.poolLayout}
                      canEdit={
                        !(gameState === 'playing' && selectedRoundForPanel.index === currentRoundIndex)
                      }
                      isNextRound={selectedRoundForPanel.index === currentRoundIndex}
                      onSetNextRound={() =>
                        handleSelectRoundForPrep(selectedRoundForPanel.index)
                      }
                      canSetNextRound={
                        !(
                          gameState === 'playing' &&
                          eventRounds[currentRoundIndex]?.status !== 'completed'
                        )
                      }
                      onRemovePlaylist={(playlistId) =>
                        removePlaylistFromRoundBucket(selectedRoundForPanel.index, playlistId)
                      }
                      onRefreshPlaylist={(playlistId) => {
                        void refreshRoundAssignedPlaylist(playlistId);
                      }}
                      refreshingPlaylistId={refreshingAssignedPlaylistId}
                      onDropPlaylist={(playlistId) =>
                        addPlaylistToRoundBucket(selectedRoundForPanel.index, playlistId)
                      }
                      onReorderPlaylists={(fromIndex, toIndex) =>
                        reorderPlaylistsInRoundBucket(
                          selectedRoundForPanel.index,
                          fromIndex,
                          toIndex,
                        )
                      }
                      columnLetters={bingoColumnLettersArr}
                      dropTargetActive={libraryPlaylistDragActive}
                    />
                  ) : null
                }
                footer={
                  <div className="host-rounds-tab-workspace__footer-row">
                    <p className="host-rounds-tab-workspace__continue" role="status">
                      {saveAllRoundsProgress ? (
                        saveAllRoundsProgress
                      ) : gameState === 'waiting' ? (
                        <>
                          Assign playlists here, then set patterns on the{' '}
                          <strong>Setup</strong> tab and start on <strong>Game</strong>.
                        </>
                      ) : (
                        <>
                          Prep changes here save locally — the live round is untouched until you
                          start it.
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      className="btn-primary host-rounds-tab-workspace__save-all"
                      onClick={() => void handleSaveAllAndReturnToGame()}
                      disabled={saveAllRoundsBusy || saveRoundBusy}
                    >
                      {saveAllRoundsBusy ? 'Saving rounds…' : 'Save all & go to Game'}
                    </button>
                  </div>
                }
                advanced={
                  gameState !== 'waiting' ? (
                    <>
                      <details className="host-setup-advanced-details host-glass-panel">
                        <summary>Pool quality report</summary>
                        <HostPoolQualityReport
                          songs={finalizedPoolSongs.length > 0 ? finalizedPoolSongs : songList}
                          playlistCount={mixPlaylistSelection.length}
                          mixFinalized={mixFinalized}
                        />
                      </details>
                      <details className="host-setup-advanced-details host-glass-panel">
                        <summary>Full round planner</summary>
                        <div className="host-rounds-panel__planner">{hostRoundPlanner}</div>
                      </details>
                    </>
                  ) : null
                }
              />
            ) : null}

            {hostGlassNav === 'display' && (
              <div
                ref={displaySettingsRef}
                className="host-display-workspace"
                data-host-tutorial="display"
              >
                <section className="host-glass-panel host-display-cockpit" aria-label="Projector controls">
                  <div className="host-display-cockpit__header">
                    <h2 className="host-display-cockpit__title">
                      <Monitor className="w-5 h-5" aria-hidden />
                      Projector
                    </h2>
                    <span
                      className={
                        displayPresence.connected
                          ? displayPresence.stale
                            ? 'host-display-cockpit__status is-stale'
                            : 'host-display-cockpit__status is-ok'
                          : 'host-display-cockpit__status is-off'
                      }
                    >
                      {displayPresence.connected
                        ? displayPresence.stale
                          ? `Stale · ${displaySyncLabel}`
                          : `Live · ${displaySyncLabel}`
                        : 'Not connected'}
                    </span>
                  </div>

                  <div className="host-display-cockpit__link-row">
                    <code className="host-display-cockpit__url">{publicDisplayUrl || '—'}</code>
                    <div className="host-display-cockpit__actions">
                      <button type="button" className="btn-secondary" onClick={handleCopyDisplayLink}>
                        <Copy className="w-4 h-4" aria-hidden />
                        Copy
                      </button>
                      {publicDisplayUrl ? (
                        <a className="btn-primary" href={publicDisplayUrl} target="_blank" rel="noreferrer">
                          <ExternalLink className="w-4 h-4" aria-hidden />
                          Open
                        </a>
                      ) : null}
                    </div>
                  </div>

                  <div className="host-display-cockpit__row">
                    <span className="host-display-cockpit__label">Screen</span>
                    <div className="host-display-cockpit__actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => socket?.emit('display-show-splash', { roomId })}
                      >
                        <ImageIcon className="w-4 h-4" aria-hidden />
                        Splash
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => socket?.emit('display-show-call-list', { roomId })}
                      >
                        <ListMusic className="w-4 h-4" aria-hidden />
                        Call list
                      </button>
                      {showYoutubeMusicInConnectionModal ? (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={openYoutubeHostPlaybackWindow}
                          title={
                            hideYoutubeCornerPlayer
                              ? 'Dedicated playback window is active'
                              : 'Open dedicated YouTube playback window'
                          }
                        >
                          <AppWindow className="w-4 h-4" aria-hidden />
                          YouTube window
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="host-display-cockpit__row">
                    <span className="host-display-cockpit__label">Title size</span>
                    <div className="host-display-cockpit__font">
                      <button
                        type="button"
                        className="host-display-cockpit__font-btn"
                        onClick={() => updatePublicDisplayFontSize(publicDisplayFontSize - 0.1)}
                        disabled={publicDisplayFontSize <= 0.5}
                        aria-label="Decrease title size"
                      >
                        −
                      </button>
                      <div className="host-display-cockpit__font-value" aria-live="polite">
                        {(publicDisplayFontSize * 100).toFixed(0)}%
                      </div>
                      <button
                        type="button"
                        className="host-display-cockpit__font-btn"
                        onClick={() => updatePublicDisplayFontSize(publicDisplayFontSize + 0.1)}
                        disabled={publicDisplayFontSize >= 3.0}
                        aria-label="Increase title size"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="btn-secondary host-display-cockpit__font-reset"
                        onClick={() => updatePublicDisplayFontSize(1)}
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="host-display-cockpit__row">
                    <span className="host-display-cockpit__label">
                      <Trophy className="w-4 h-4" aria-hidden />
                      Winners
                    </span>
                    <div className="host-display-cockpit__actions">
                      <button
                        type="button"
                        className="btn-secondary host-display-cockpit__dismiss-winner"
                        onClick={dismissPublicWinnerPopup}
                        title="Hide the winner card and Tonight's winners list on the projector"
                      >
                        <X className="w-4 h-4" aria-hidden />
                        Hide winners
                      </button>
                      <label className="host-display-cockpit__toggle">
                        <input
                          type="checkbox"
                          className="host-control-checkbox"
                          checked={showNightBoard}
                          onChange={(e) => setNightBoardVisible(e.target.checked)}
                        />
                        <span>Show board</span>
                      </label>
                    </div>
                  </div>
                </section>

                <details className="host-glass-panel host-display-more">
                  <summary className="host-display-more__summary">Sponsor screen</summary>
                  <div className="host-display-more__body">
                    <HostSponsorScreenPanel
                      config={sponsorScreen}
                      canShow={gameState !== 'playing'}
                      onSave={saveSponsorScreenConfig}
                      onSetVisible={setSponsorScreenVisible}
                      className="host-display-more__nested"
                    />
                  </div>
                </details>

                <details className="host-glass-panel host-display-more">
                  <summary className="host-display-more__summary">Diagnostics &amp; presets</summary>
                  <div className="host-display-more__body">
                    <HostDisplayExtrasPanel
                      displayConnected={displayPresence.connected}
                      displayStale={displayPresence.stale}
                      displaySyncLabel={displaySyncLabel}
                      publicDisplayCallListMode={publicDisplayCallListMode}
                      publicDisplayFontSize={publicDisplayFontSize}
                      publicDisplayTitleRevealMode={publicDisplayTitleRevealMode}
                      letterRevealIntervalSec={letterRevealIntervalSec}
                      publicDisplayLetterRevealToast={publicDisplayLetterRevealToast}
                      onApplyPreset={(p) => {
                        updatePublicDisplayFontSize(p.publicDisplayFontSize);
                        updatePublicDisplayTitleRevealMode(p.publicDisplayTitleRevealMode);
                        updatePublicDisplayLetterRevealInterval(p.letterRevealIntervalSec);
                        if (p.publicDisplayLetterRevealToast != null) {
                          updatePublicDisplayLetterRevealToast(p.publicDisplayLetterRevealToast);
                        }
                        addLog(`Applied display preset "${p.name}"`, 'info');
                      }}
                    />
                  </div>
                </details>
              </div>
            )}

          </div>
        </div>
          </div>
        </div>


      </motion.div>

      {showConnectionModal && (
        <div
          className="host-connection-modal-backdrop"
          onClick={dismissConnectionModal}
          role="presentation"
        >
          <div
            className="host-connection-modal host-glass-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="host-connection-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="host-connection-modal__header">
              <h2 id="host-connection-modal-title" className="host-glass-modal__title">
                {showYoutubeMusicInConnectionModal ? 'Playback & connections' : 'Spotify & device'}
              </h2>
              <button
                type="button"
                className="host-connection-modal__close"
                aria-label="Close"
                onClick={dismissConnectionModal}
              >
                <X className="w-5 h-5" aria-hidden />
              </button>
            </div>
            <div className="host-connection-modal__body">{hostConnectionPanel}</div>
          </div>
        </div>
      )}
      {showBingoPoolModal && hasFinalizedSongPool && (
        <div
          className="host-connection-modal-backdrop"
          onClick={() => setShowBingoPoolModal(false)}
          role="presentation"
        >
          <div
            className="host-connection-modal host-glass-modal host-connection-modal--bingo-pool host-bingo-pool-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="host-bingo-pool-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="host-connection-modal__header">
              <h2 id="host-bingo-pool-modal-title" className="host-glass-modal__title">
                <ListChecks className="host-glass-modal__title-icon" aria-hidden />
                {bingoPoolSectionTitle}
              </h2>
              <button
                type="button"
                className="host-connection-modal__close"
                aria-label="Close"
                onClick={() => setShowBingoPoolModal(false)}
              >
                <X className="w-5 h-5" aria-hidden />
              </button>
            </div>
            <div className="host-connection-modal__body host-connection-modal__body--bingo-pool">
              {bingoPoolUiShowsPreFinalizeSubset && (
                <p className="host-bingo-pool-modal__subset-warn">
                  {songList.length - finalizedPoolSongs.length} more song
                  {songList.length - finalizedPoolSongs.length === 1 ? '' : 's'} loaded from
                  playlists won&apos;t appear on cards with this layout—they&apos;re hidden here so the list
                  matches what bingo uses.
                </p>
              )}
              <HostPlaylistAvailabilityWarnings issues={playlistAvailabilityIssues} />
              <BingoPoolList
                songs={finalizedPoolSongs}
                currentSongId={currentSong?.id}
                playedSongIds={bingoPoolPlayedSongIds}
                getDisplaySongTitle={getDisplaySongTitle}
                songAliases={songAliases}
                getDisplaySongArtist={getDisplaySongArtist}
                onEditSongAlias={handleEditSongAlias}
              />
            </div>
          </div>
        </div>
      )}
      {/* Player cards: centered modal (default) or expanded full-screen panel (z-index below bingo verification) */}
      {playerCards.size > 0 && playerCardsFullscreen && (
        playerCardsMaximized ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Player cards full screen"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 8500,
            background: 'linear-gradient(180deg, #0d1117 0%, #0a0e14 100%)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '14px 18px',
              borderBottom: '1px solid rgba(0,255,163,0.25)',
              background: 'rgba(0,0,0,0.45)',
              backdropFilter: 'blur(8px)'
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ color: '#00ffa3', fontWeight: 800, fontSize: 'clamp(1.1rem, 2vw, 1.45rem)', margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
                <Users className="w-6 h-6" aria-hidden />
                Player Cards &amp; Progress
              </div>
              <div style={{ color: '#8a9ba8', fontSize: '0.8rem', marginTop: 4 }}>
                Pattern: <strong style={{ color: '#c5d4e0' }}>{hostActivePatternLabel()}</strong>
                {' · '}
                <span>Press Escape to close</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexShrink: 0, gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPlayerCardsMaximized(false)}
              style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 8 }}
              title="Return to windowed view"
            >
              <AppWindow className="w-4 h-4" aria-hidden />
              Window
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={closePlayerCardsOverlay}
              style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <X className="w-4 h-4" aria-hidden />
              Close
            </button>
            </div>
          </div>
          <div style={{ flex: 1, overflow: 'auto', padding: '20px 18px 28px' }}>
            {renderHostPlayerCardsGrid(false)}
          </div>
        </div>
        ) : (
        <div
          role="presentation"
          onClick={closePlayerCardsOverlay}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 8500,
            background: 'rgba(0,0,0,0.76)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            overflow: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="host-player-cards-modal-title"
            className="host-connection-modal host-glass-modal host-player-cards-modal"
            onClick={(e) => e.stopPropagation()}
          >
          <div className="host-connection-modal__header host-player-cards-modal__header">
            <div style={{ minWidth: 0 }}>
              <h2 id="host-player-cards-modal-title" className="host-glass-modal__title">
                <Users className="host-glass-modal__title-icon" aria-hidden />
                Player Cards &amp; Progress
              </h2>
              <div style={{ color: '#8a9ba8', fontSize: '0.8rem', marginTop: 4 }}>
                Pattern: <strong style={{ color: '#c5d4e0' }}>{hostActivePatternLabel()}</strong>
                {' · '}
                <span>Click outside or press Escape to close</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexShrink: 0, gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPlayerCardsMaximized(true)}
              style={{ fontWeight: 800, borderColor: '#00ffa3', color: '#00ffa3', display: 'inline-flex', alignItems: 'center', gap: 8 }}
              title="Expand to use the full screen"
            >
              <Maximize2 className="w-4 h-4" aria-hidden />
              Full screen
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={closePlayerCardsOverlay}
              style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <X className="w-4 h-4" aria-hidden />
              Close
            </button>
            </div>
          </div>
          <div className="host-player-cards-modal__body">
            {renderHostPlayerCardsGrid(false)}
          </div>
          </div>
        </div>
        )
      )}

        

      {(gameState === 'playing' || gamePaused) && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitPaperCardCode();
          }}
          style={{
            position: 'fixed',
            right: 'max(12px, env(safe-area-inset-right))',
            bottom: 'max(12px, env(safe-area-inset-bottom))',
            zIndex: 9000,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            maxWidth: 'min(420px, calc(100vw - 24px))',
            padding: '10px 12px',
            borderRadius: 12,
            background: 'rgba(8, 16, 14, 0.94)',
            border: '1px solid rgba(0, 255, 136, 0.45)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, color: '#d8ffe9', fontSize: 12 }}>
            Paper card
            <input
              value={paperCardCode}
              onChange={(event) => setPaperCardCode(event.target.value.toUpperCase())}
              maxLength={6}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="K7M2"
              aria-label="Paper card code"
              style={{
                width: 96,
                minHeight: 44,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid rgba(0, 255, 136, 0.4)',
                background: '#04110c',
                color: '#f4fff9',
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: '0.08em',
              }}
            />
          </label>
          <button
            type="submit"
            disabled={paperCardBusy || paperCardCode.trim().length < 4}
            style={{
              minHeight: 44,
              padding: '0 14px',
              borderRadius: 8,
              border: 'none',
              background: '#00e887',
              color: '#042016',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {paperCardBusy ? 'Checking…' : 'Verify'}
          </button>
          <span style={{ flexBasis: '100%', color: '#9fb8aa', fontSize: 12, lineHeight: 1.35 }}>
            Opens the same card check as a phone bingo. Middle-click pauses; middle-click again resumes.
          </span>
        </form>
      )}

      {/* Bingo Verification Modal */}
      {pendingVerification && (
        <div 
                              style={{ 
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.9)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000
          }}
        >
          <div
            ref={bingoVerificationModalRef}
            id="host-bingo-verification-modal"
            style={{
              background: 'linear-gradient(135deg, #1a1a1a, #2a2a2a)',
              border: '2px solid #00ff88',
              borderRadius: '15px',
              padding: '24px',
              maxWidth: '600px',
              width: '90vw',
              maxHeight: '80vh',
              overflow: 'auto',
              boxShadow: '0 20px 60px rgba(0, 255, 136, 0.3)'
            }}
          >
            <h2 style={{ color: '#00ff88', marginBottom: '16px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <AlertTriangle className="w-7 h-7" aria-hidden />
              BINGO VERIFICATION NEEDED
            </h2>
            
            <div style={{ marginBottom: '20px', textAlign: 'center' }}>
              <p
                style={{
                  fontSize: '1.2rem',
                  color: '#fff',
                  marginBottom: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <PlayerAvatar
                  avatar={pendingVerification.avatar}
                  name={pendingVerification.playerName}
                  size="md"
                />
                <strong>{pendingVerification.playerName}</strong>
                {pendingVerification.inPerson === false ? <OnlinePlayerBadge /> : null}
                <span>{pendingVerification.paperCard ? '— paper card' : 'called BINGO!'}</span>
              </p>
              {(() => {
                const verifyAchievements =
                  (Array.isArray(pendingVerification.achievements) &&
                    pendingVerification.achievements) ||
                  (pendingVerification.playerId &&
                    Array.isArray(playerCards.get(pendingVerification.playerId)?.achievements) &&
                    playerCards.get(pendingVerification.playerId)?.achievements) ||
                  [];
                if (!verifyAchievements.length) return null;
                return (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: 4,
                      marginBottom: 10,
                    }}
                  >
                    {verifyAchievements.map((ach: { id?: string; title?: string }) => (
                      <span
                        key={ach.id || ach.title}
                        style={{
                          display: 'inline-flex',
                          padding: '3px 9px',
                          borderRadius: 999,
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          color: '#c5f0d8',
                          background: 'rgba(0, 255, 136, 0.1)',
                          border: '1px solid rgba(0, 255, 136, 0.35)',
                        }}
                      >
                        {ach.title || ach.id}
                      </span>
                    ))}
                  </div>
                );
              })()}
              {pendingVerification.inPerson === false ? (
                <p style={{ color: '#7ec8ff', fontSize: '0.85rem', marginBottom: 8 }}>
                  Joined online (remote link).
                  {hybridInPersonPlusOnline
                    ? ' Hybrid mode: round/prize still needs an in-person winner unless you approve this as the official win.'
                    : null}
                </p>
              ) : null}
              <p style={{ color: '#ccc', fontSize: '0.9rem' }}>
                Pattern: <strong>{verificationAwardLabel(pendingVerification)}</strong>
                {Number(pendingVerification.cardCount) > 1 ? (
                  <>
                    {' · '}
                    Card{' '}
                    <strong>
                      {pendingVerification.cardIndex || 1}/{pendingVerification.cardCount}
                    </strong>
                  </>
                ) : null}
              </p>
              {Array.isArray(pendingVerification.matchedStages) &&
              pendingVerification.matchedStages.length > 0 ? (
                <div
                  style={{
                    marginTop: 10,
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(0,255,136,0.1)',
                    border: '1px solid rgba(0,255,136,0.35)',
                    color: '#e8fff4',
                    fontSize: '0.92rem',
                  }}
                >
                  <div style={{ fontWeight: 800, color: '#00ff88', marginBottom: 6 }}>
                    Awards on approve
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {pendingVerification.matchedStages.map((m: any) => (
                      <li key={m.id || m.label}>
                        <strong>{m.label || m.pattern}</strong>
                        {m.prize ? ` — ${m.prize}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {bingoVerificationBehindCount > 0 ? (
                <p
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(245, 208, 97, 0.12)',
                    border: '1px solid rgba(245, 208, 97, 0.45)',
                    color: '#f5d061',
                    fontSize: '0.95rem',
                    fontWeight: 700,
                  }}
                >
                  + {bingoVerificationBehindCount} more bingo call
                  {bingoVerificationBehindCount === 1 ? '' : 's'} queued — resolve this one first (first-in, first-out).
                </p>
              ) : null}
            </div>

            {/* Full Card Visualization */}
            {pendingVerification.playerCard && (
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ color: '#00ff88', marginBottom: '12px', fontSize: '1rem' }}>Player's Card:</h3>
                <div style={{ 
                  display: 'grid', 
                  gridTemplateColumns: 'repeat(5, 1fr)', 
                  gap: '4px',
                  maxWidth: '400px',
                  margin: '0 auto',
                  background: 'rgba(0,0,0,0.3)',
                  padding: '8px',
                  borderRadius: '8px'
                }}>
                  {bingoColumnLettersArr.map((letter, colIdx) => {
                    const raw = hostBingoColumnHeaders[colIdx] || '';
                    const playlistLabel = stripGotPlaylistPrefix(raw);
                    return (
                      <div
                        key={`hdr-${letter}-${colIdx}`}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          textAlign: 'center',
                          gap: 3,
                          minWidth: 0,
                          userSelect: 'none',
                          paddingBottom: 2,
                        }}
                      >
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            letterSpacing: '0.06em',
                            color: 'rgba(0, 255, 163, 0.95)',
                          }}
                        >
                          {letter}
                        </span>
                        {playlistLabel ? (
                          <span
                            title={playlistLabel}
                            style={{
                              fontSize: '0.55rem',
                              fontWeight: 600,
                              lineHeight: 1.15,
                              color: 'rgba(220, 230, 240, 0.9)',
                              wordBreak: 'break-word',
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical' as const,
                              overflow: 'hidden',
                              width: '100%',
                            }}
                          >
                            {playlistLabel}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                  {bingoSquaresInGridOrder(pendingVerification.playerCard.squares).map((square: any) => {
                    const isInWinningPattern = verificationAwardPositions(pendingVerification).includes(square.position);
                    const wasPlayed =
                      isBingoFreeSpaceSquare(square) ||
                      (pendingVerification.playedSongs?.some((song: any) => song.id === square.songId) ?? false);
                    const isMarked = square.marked === true; // Explicit check for true
                    const isInvalid = isMarked && !wasPlayed;

                    const verCellVis = youtubeBingoSquareDisplay({
                      customSongName: square.customSongName,
                      customArtistName: square.customArtistName,
                      songName: square.songName,
                      artistName: square.artistName,
                      youtubeMusic: square.youtubeMusic === true,
                      youtubeRawTitle: square.youtubeRawTitle,
                      catalogDisplayVerified: square.catalogDisplayVerified === true,
                      isFreeSpace: isBingoFreeSpaceSquare(square),
                    });
                    const verCellTitle = `${verCellVis.title}${verCellVis.artist ? ` — ${verCellVis.artist}` : ''}`;
                    
                    let bgColor = 'rgba(255,255,255,0.1)';
                    let borderColor = 'rgba(255,255,255,0.3)';
                    let borderWidth = '1px';
                    let icon: 'bad' | 'good' | 'pending' | 'warn' | null = null;
                    
                    // Determine styling based on state
                    if (isInWinningPattern) {
                      borderWidth = '3px';
                      if (isInvalid) {
                        bgColor = 'rgba(255, 0, 0, 0.3)';
                        borderColor = '#ff4444';
                        icon = 'bad';
                      } else if (wasPlayed && isMarked) {
                        bgColor = 'rgba(0, 255, 136, 0.3)';
                        borderColor = '#00ff88';
                        icon = 'good';
                      } else {
                        bgColor = 'rgba(255, 255, 0, 0.2)';
                        borderColor = '#ffaa00';
                        icon = 'pending';
                      }
                    } else {
                      // Squares NOT in winning pattern
                      if (isInvalid) {
                        bgColor = 'rgba(255, 0, 0, 0.2)';
                        borderColor = '#ff4444';
                        borderWidth = '2px';
                        icon = 'bad';
                      } else if (isMarked && wasPlayed) {
                        bgColor = 'rgba(0, 255, 136, 0.15)';
                        borderColor = '#00ff88';
                        borderWidth = '2px';
                        icon = 'good';
                      } else if (isMarked && !wasPlayed) {
                        bgColor = 'rgba(255, 255, 0, 0.15)';
                        borderColor = '#ffaa00';
                        borderWidth = '2px';
                        icon = 'warn';
                      }
                    }
                    
                    return (
                      <div
                        key={square.position}
                        style={{
                          aspectRatio: '1',
                          background: bgColor,
                          border: `${borderWidth} solid ${borderColor}`,
                          borderRadius: '4px',
                          padding: '4px',
                          fontSize: '0.65rem',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textAlign: 'center',
                          color: '#fff',
                          fontWeight: isInWinningPattern ? 'bold' : (isMarked ? 'bold' : 'normal')
                        }}
                        title={`${verCellTitle}\nMarked: ${isMarked ? 'YES' : 'NO'}\nPlayed: ${wasPlayed ? 'YES' : 'NO'}\n${isInWinningPattern ? 'IN WINNING PATTERN' : 'NOT in pattern'}\n${isInvalid ? 'Invalid mark' : isMarked && wasPlayed ? 'Valid mark' : isMarked ? 'Marked (not played yet)' : 'Not marked'}`}
                        onMouseEnter={(e) => titlePop.show(e, verCellVis.title, verCellVis.artist)}
                        onMouseLeave={titlePop.hide}
                      >
                        {icon === 'bad' && <X size={12} aria-hidden style={{ marginBottom: 2 }} />}
                        {icon === 'good' && <Check size={12} aria-hidden style={{ marginBottom: 2, color: '#00ff88' }} />}
                        {icon === 'pending' && <span style={{ fontSize: '0.75rem', marginBottom: 2 }} aria-hidden>○</span>}
                        {icon === 'warn' && <span style={{ fontSize: '0.75rem', marginBottom: 2 }} aria-hidden>!</span>}
                        <span style={{ fontSize: '0.6rem', lineHeight: 1.1 }}>
                          {verCellVis.title.substring(0, 8)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Winning Pattern Squares List */}
            <div style={{ marginBottom: '20px' }}>
              <h3 style={{ color: '#00ff88', marginBottom: '12px', fontSize: '1rem' }}>
                Winning Pattern Squares ({verificationAwardPositions(pendingVerification).length} squares):
              </h3>
              <div style={{ 
                maxHeight: '300px', 
                overflow: 'auto', 
                background: 'rgba(0,0,0,0.3)', 
                padding: '12px', 
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.1)'
              }}>
                {verificationAwardPositions(pendingVerification).map((position: string, index: number) => {
                  const square = pendingVerification.playerCard?.squares?.find((s: any) => s.position === position);
                  if (!square) return null;
                  
                  const wasPlayed =
                    isBingoFreeSpaceSquare(square) ||
                    (pendingVerification.playedSongs?.some((song: any) => song.id === square.songId) ?? false);
                  const isMarked = square.marked;
                  const isInvalid = isMarked && !wasPlayed;

                  const listVis = youtubeBingoSquareDisplay({
                    customSongName: square.customSongName,
                    customArtistName: square.customArtistName,
                    songName: square.songName,
                    artistName: square.artistName,
                    youtubeMusic: square.youtubeMusic === true,
                    youtubeRawTitle: square.youtubeRawTitle,
                    catalogDisplayVerified: square.catalogDisplayVerified === true,
                    isFreeSpace: isBingoFreeSpaceSquare(square),
                  });
                  
                  return (
                    <div 
                      key={index}
                      style={{ 
                        display: 'flex', 
                        justifyContent: 'space-between', 
                        alignItems: 'center',
                        padding: '10px',
                        marginBottom: '6px',
                        background: isInvalid ? 'rgba(255, 0, 0, 0.2)' : wasPlayed && isMarked ? 'rgba(0, 255, 136, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                        borderRadius: '6px',
                        border: `2px solid ${isInvalid ? '#ff4444' : wasPlayed && isMarked ? '#00ff88' : 'rgba(255,255,255,0.2)'}`,
                        borderLeftWidth: isInvalid ? '6px' : wasPlayed && isMarked ? '6px' : '2px'
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ color: '#fff', fontSize: '0.95rem', fontWeight: 'bold', marginBottom: '2px' }}>
                          {listVis.title}
                        </div>
                        <div style={{ color: '#ccc', fontSize: '0.85rem' }}>
                          {listVis.artist}
                        </div>
                        <div style={{ color: '#888', fontSize: '0.75rem', marginTop: '4px' }}>
                          Position: {position}
                        </div>
                      </div>
                      <div style={{ 
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-end',
                        gap: '4px'
                      }}>
                        {isInvalid ? (
                          <>
                            <span style={{ 
                              color: '#ff4444',
                              fontSize: '0.85rem',
                              fontWeight: 'bold',
                              backgroundColor: 'rgba(255, 0, 0, 0.2)',
                              padding: '4px 8px',
                              borderRadius: '4px'
                            }}>
                              ? INVALID MARK
                            </span>
                            <span style={{ 
                              color: '#ff8888',
                              fontSize: '0.75rem'
                            }}>
                              Not in played list
                            </span>
                          </>
                        ) : wasPlayed && isMarked ? (
                          <>
                            <span style={{ 
                              color: '#00ff88',
                              fontSize: '0.85rem',
                              fontWeight: 'bold',
                              backgroundColor: 'rgba(0, 255, 136, 0.2)',
                              padding: '4px 8px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            }}>
                              <Check size={14} aria-hidden />
                              VALID
                            </span>
                            <span style={{ 
                              color: '#88ffaa',
                              fontSize: '0.75rem'
                            }}>
                              Played & marked
                            </span>
                          </>
                        ) : (
                          <>
                            <span style={{ 
                              color: '#ffaa00',
                              fontSize: '0.85rem',
                              fontWeight: 'bold',
                              backgroundColor: 'rgba(255, 170, 0, 0.2)',
                              padding: '4px 8px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            }}>
                              <AlertCircle size={14} aria-hidden />
                              NOT MARKED
                            </span>
                            <span style={{ 
                              color: '#ffcc88',
                              fontSize: '0.75rem'
                            }}>
                              {wasPlayed ? 'Played but not marked' : 'Not played'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Verification Buttons */}
            <div
              style={{
                display: 'flex',
                gap: '12px',
                justifyContent: 'center',
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                onClick={approveBingo}
                disabled={isProcessingVerification}
                title="Award the bingo and end this round"
                style={{
                  background: 'linear-gradient(135deg, #00ff88, #00cc6d)',
                  color: '#000',
                  border: 'none',
                  padding: '12px 24px',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: 'bold',
                  cursor: isProcessingVerification ? 'not-allowed' : 'pointer',
                  opacity: isProcessingVerification ? 0.6 : 1,
                }}
              >
                {isProcessingVerification ? 'Processing…' : 'Approve & end round'}
              </button>

              <button
                type="button"
                onClick={approveBingoAndContinue}
                disabled={isProcessingVerification}
                title={
                  Array.isArray(pendingVerification.matchedStages) &&
                  pendingVerification.matchedStages.length > 0
                    ? 'Award every open stage this card completes and keep playing for remaining stages'
                    : 'Award the bingo, disqualify this card, and keep playing for another winner'
                }
                style={{
                  background: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
                  color: '#fff',
                  border: 'none',
                  padding: '12px 24px',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: 'bold',
                  cursor: isProcessingVerification ? 'not-allowed' : 'pointer',
                  opacity: isProcessingVerification ? 0.6 : 1,
                }}
              >
                {isProcessingVerification ? 'Processing…' : 'Award & keep playing'}
              </button>

              <button
                type="button"
                onClick={() => void rejectBingo()}
                disabled={isProcessingVerification}
                style={{
                  background: 'linear-gradient(135deg, #ff4444, #cc3333)',
                  color: '#fff',
                  border: 'none',
                  padding: '12px 24px',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: 'bold',
                  cursor: isProcessingVerification ? 'not-allowed' : 'pointer',
                  opacity: isProcessingVerification ? 0.6 : 1,
                }}
              >
                {isProcessingVerification ? 'Processing…' : 'Reject'}
              </button>
            </div>
            <p
              style={{
                margin: '10px 0 0',
                textAlign: 'center',
                fontSize: '0.82rem',
                opacity: 0.75,
                maxWidth: 520,
                marginLeft: 'auto',
                marginRight: 'auto',
              }}
            >
              {Array.isArray(pendingVerification.matchedStages) &&
              pendingVerification.matchedStages.length > 0
                ? 'Approve awards every listed open stage. Award & keep playing resumes for remaining stages; Approve & end round force-ends even if stages remain.'
                : 'Award & keep playing credits the win, disqualifies that card for another win, and resumes the same round.'}
            </p>

                  </div>
              </div>
      )}

      {/* Round Complete Modal - Shows after bingo is approved */}
      {roundComplete && (
        <div 
          style={{ 
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.95)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10001 // Above bingo verification modal
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3 }}
            style={{
              position: 'relative',
              background: 'linear-gradient(135deg, #1a1a1a, #2a2a2a)',
              border: '3px solid #00ff88',
              borderRadius: '20px',
              padding: '32px',
              maxWidth: '600px',
              width: '90vw',
              boxShadow: '0 20px 60px rgba(0, 255, 136, 0.4)',
              textAlign: 'center'
            }}
          >
            <button
              type="button"
              onClick={dismissRoundCompleteModal}
              aria-label="Close and return to host"
              title="Back to host (decide later)"
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 36,
                height: 36,
                padding: 0,
                border: '1px solid rgba(255, 255, 255, 0.2)',
                borderRadius: 10,
                background: 'rgba(255, 255, 255, 0.08)',
                color: '#e8e8e8',
                cursor: 'pointer',
              }}
            >
              <X className="w-5 h-5" aria-hidden />
            </button>
            <h2 style={{ color: '#00ff88', marginBottom: '20px', fontSize: '2rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <PartyPopper className="w-9 h-9" aria-hidden />
              Round Complete!
            </h2>
            
            <div style={{ marginBottom: '24px' }}>
              <p
                style={{
                  fontSize: '1.4rem',
                  color: '#fff',
                  marginBottom: '8px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <PlayerAvatar
                  avatar={roundComplete.avatar}
                  name={roundComplete.playerName}
                  size="md"
                />
                {roundComplete.playerName} Wins Round {roundComplete.roundNumber}!
              </p>
              {roundWinners.length > 0 && (
                <div style={{ 
                  background: 'rgba(0,255,136,0.1)', 
                  padding: '12px', 
                  borderRadius: '8px',
                  marginTop: '12px'
                }}>
                  <p style={{ color: '#00ff88', fontSize: '0.9rem', marginBottom: '8px' }}>Round Winners:</p>
                  {roundWinners.map((winner: any, idx: number) => (
                    <div
                      key={idx}
                      style={{
                        color: '#fff',
                        fontSize: '0.85rem',
                        marginBottom: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <PlayerAvatar avatar={winner.avatar} name={winner.playerName} size="sm" />
                      <span>
                        Round {winner.roundNumber}: {winner.playerName}
                        {(() => {
                          const shape =
                            typeof winner.stageLabel === 'string' ? winner.stageLabel.trim() : '';
                          const prize = typeof winner.prize === 'string' ? winner.prize.trim() : '';
                          const detail = [shape, prize].filter(Boolean).join(' — ');
                          return detail ? ` — ${detail}` : '';
                        })()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {(playedInOrder.length > 0 ||
                roundPlayedPlaylistUi ||
                roundCallOrderPlaylistUi ||
                (currentRoundIndex >= 0 &&
                  resolveRoundCallOrderSongs(eventRounds[currentRoundIndex]).length > 0)) && (
                <div
                  style={{
                    marginTop: 16,
                    textAlign: 'left',
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: 10,
                    padding: '12px 14px',
                  }}
                >
                  <p style={{ color: '#00ff88', fontSize: '0.9rem', margin: '0 0 8px', fontWeight: 700 }}>
                    Songs played this round
                    {playedInOrder.length > 0 ? ` (${playedInOrder.length})` : ''}
                  </p>
                  {playedInOrder.length > 0 ? (
                    <div
                      style={{
                        maxHeight: 160,
                        overflowY: 'auto',
                        marginBottom: 10,
                        fontSize: '0.82rem',
                        color: '#e8e8e8',
                        lineHeight: 1.45,
                      }}
                    >
                      {playedInOrder.map((song, idx) => (
                        <div key={`${song.id}-${idx}`} style={{ marginBottom: 4 }}>
                          <span style={{ color: '#88a899', marginRight: 6 }}>{idx + 1}.</span>
                          {song.name || song.id}
                          {song.artist ? (
                            <span style={{ color: '#9aa8a0' }}>{` — ${song.artist}`}</span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {roundPlayedPlaylistUi?.creating ? (
                    <p style={{ color: '#c8d8d0', fontSize: '0.82rem', margin: 0 }}>
                      Creating Spotify playlist of played songs…
                    </p>
                  ) : null}
                  {roundPlayedPlaylistUi?.playlistUrl ? (
                    <a
                      href={roundPlayedPlaylistUi.playlistUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#7dd3c0', fontSize: '0.88rem', fontWeight: 600 }}
                    >
                      Open Spotify playlist
                      {roundPlayedPlaylistUi.playlistName
                        ? `: ${roundPlayedPlaylistUi.playlistName}`
                        : ''}
                    </a>
                  ) : null}
                  {roundPlayedPlaylistUi?.skippedReason ? (
                    <p style={{ color: '#c8d8d0', fontSize: '0.82rem', margin: 0 }}>
                      {roundPlayedPlaylistUi.skippedReason}
                    </p>
                  ) : null}
                  {roundPlayedPlaylistUi?.error ? (
                    <p style={{ color: '#ff9e6e', fontSize: '0.82rem', margin: 0 }}>
                      Playlist create failed: {roundPlayedPlaylistUi.error}. The played list is still saved.
                    </p>
                  ) : null}
                  {playedInOrder.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        const lines = playedInOrder
                          .map(
                            (s, i) =>
                              `${i + 1}. ${s.name || s.id}${s.artist ? ` — ${s.artist}` : ''}`,
                          )
                          .join('\n');
                        void navigator.clipboard.writeText(lines).then(
                          () => showToast('Played list copied', 'info'),
                          () => showToast('Could not copy played list', 'warn'),
                        );
                      }}
                      style={{
                        marginTop: 10,
                        background: 'transparent',
                        border: '1px solid rgba(255,255,255,0.22)',
                        borderRadius: 8,
                        padding: '6px 10px',
                        color: '#d0d8d4',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                      }}
                    >
                      Copy played list
                    </button>
                  ) : null}
                  <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                    <p style={{ color: '#a8c4ff', fontSize: '0.85rem', margin: '0 0 8px', fontWeight: 700 }}>
                      Full call order → Spotify
                    </p>
                    <p style={{ color: '#9aa8a0', fontSize: '0.75rem', margin: '0 0 8px', lineHeight: 1.4 }}>
                      Entire #1–N list for this round (including songs that never played), not just the calls above.
                    </p>
                    {roundCallOrderPlaylistUi?.creating ? (
                      <p style={{ color: '#c8d8d0', fontSize: '0.82rem', margin: 0 }}>
                        Creating Spotify playlist of full call order…
                      </p>
                    ) : null}
                    {roundCallOrderPlaylistUi?.playlistUrl ? (
                      <a
                        href={roundCallOrderPlaylistUi.playlistUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#93c5fd', fontSize: '0.88rem', fontWeight: 600, display: 'inline-block', marginBottom: 8 }}
                      >
                        Open call-order playlist
                        {roundCallOrderPlaylistUi.playlistName
                          ? `: ${roundCallOrderPlaylistUi.playlistName}`
                          : ''}
                      </a>
                    ) : null}
                    {roundCallOrderPlaylistUi?.error ? (
                      <p style={{ color: '#ff9e6e', fontSize: '0.82rem', margin: '0 0 8px' }}>
                        Call-order playlist failed: {roundCallOrderPlaylistUi.error}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      disabled={
                        !!roundCallOrderPlaylistUi?.creating ||
                        isSpotifyConnecting ||
                        !isSpotifyConnected
                      }
                      onClick={() =>
                        void createRoundCallOrderSpotifyPlaylist(currentRoundIndexRef.current)
                      }
                      style={{
                        background: 'rgba(59, 130, 246, 0.2)',
                        border: '1px solid rgba(147, 197, 253, 0.45)',
                        borderRadius: 8,
                        padding: '8px 12px',
                        color: '#dbeafe',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                      title="Create a Spotify playlist with every song in this round’s locked play order"
                    >
                      {roundCallOrderPlaylistUi?.playlistUrl
                        ? 'Open call-order playlist'
                        : 'Export full call order → Spotify'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div style={{ 
              display: 'flex', 
              flexDirection: 'column', 
              gap: '12px',
              marginTop: '24px'
            }}>
              {getNextPlannedRound() >= 0 ? (
                <button
                  type="button"
                  onClick={handlePrepareNextPlannedRound}
                  style={{
                    background: 'linear-gradient(135deg, #00ff88, #00cc6d)',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '16px 24px',
                    fontSize: '1.15rem',
                    fontWeight: 'bold',
                    color: '#001a0d',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    boxShadow: '0 4px 15px rgba(0, 255, 136, 0.3)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                  }}
                  onMouseOver={(e) => {
                    e.currentTarget.style.transform = 'scale(1.03)';
                    e.currentTarget.style.boxShadow = '0 6px 20px rgba(0, 255, 136, 0.5)';
                  }}
                  onMouseOut={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    e.currentTarget.style.boxShadow = '0 4px 15px rgba(0, 255, 136, 0.3)';
                  }}
                >
                  <SkipForward className="w-5 h-5" aria-hidden />
                  Next round
                </button>
              ) : (
                <button
                  type="button"
                  onClick={dismissRoundCompleteModal}
                  style={{
                    background: 'linear-gradient(135deg, #00ff88, #00cc6d)',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '16px 24px',
                    fontSize: '1.15rem',
                    fontWeight: 'bold',
                    color: '#001a0d',
                    cursor: 'pointer',
                    boxShadow: '0 4px 15px rgba(0, 255, 136, 0.3)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                  }}
                >
                  Back to host
                </button>
              )}

              {getNextPlannedRound() >= 0 ? (
                <button
                  type="button"
                  onClick={dismissRoundCompleteModal}
                  style={{
                    background: 'rgba(255, 255, 255, 0.1)',
                    border: '2px solid rgba(255, 255, 255, 0.28)',
                    borderRadius: '10px',
                    padding: '12px 24px',
                    fontSize: '0.95rem',
                    fontWeight: 700,
                    color: '#f4f4f4',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                  }}
                >
                  Stay on host (decide later)
                </button>
              ) : null}

              <button
                type="button"
                onClick={handleEndGameSession}
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '8px 16px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  color: '#ff8a8a',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                }}
              >
                End entire event
              </button>
            </div>

            <p style={{ 
              color: '#888', 
              fontSize: '0.85rem', 
              marginTop: '20px',
              fontStyle: 'italic'
            }}>
              {getNextPlannedRound() >= 0 ? (
                <>
                  <strong style={{ color: '#ccc', fontStyle: 'normal' }}>Next round</strong> ends this
                  round and loads the next planned mix — it does not start playback. Tap{' '}
                  <strong style={{ color: '#ccc', fontStyle: 'normal' }}>Start Game</strong> when ready.
                </>
              ) : (
                <>No more planned rounds with playlists. Back to host keeps the night open for prep.</>
              )}
            </p>
          </motion.div>
        </div>
      )}

      {/* Add spinning animation for loading indicator */}
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

      <CombinedPatternModal
        isOpen={combinedPatternModalOpen}
        onClose={() => setCombinedPatternModalOpen(false)}
        patternComposite={patternComposite}
        commitPatternComposite={commitPatternComposite}
        editingMaskClauseIndex={editingMaskClauseIndex}
        setEditingMaskClauseIndex={setEditingMaskClauseIndex}
        compositePaintDraft={compositePaintDraft}
        setCompositePaintDraft={setCompositePaintDraft}
        compositeRecipePickId={compositeRecipePickId}
        setCompositeRecipePickId={setCompositeRecipePickId}
        compositeRecipeSaveName={compositeRecipeSaveName}
        setCompositeRecipeSaveName={setCompositeRecipeSaveName}
        savedCompositePatterns={savedCompositePatterns}
        setSavedCompositePatterns={setSavedCompositePatterns}
        savedCustomPatterns={savedCustomPatterns}
        showToast={showToast}
        addLog={addLog}
      />

      {/* Custom Pattern Modal */}
      <CustomPatternModal
        isOpen={showCustomPatternModal}
        onClose={closeCustomPatternModal}
        onSave={handleSaveCustomPattern}
        initialPattern={editingCustomPatternInitial ?? undefined}
      />

      {/* Song Title Edit Modal */}
      {editingSong && (
        <SongAliasModal
          isOpen={showSongTitleModal}
          onClose={() => {
            setShowSongTitleModal(false);
            setEditingSong(null);
          }}
          onSave={handleSaveSongAlias}
          onClear={handleClearSongAlias}
          songId={editingSong.id}
          originalTitle={editingSong.title}
          originalArtist={editingSong.artist}
          aliasTitle={songAliases[editingSong.id]?.title}
          aliasArtist={songAliases[editingSong.id]?.artist}
        />
      )}

      <RoundPlaylistTracksModal
        isOpen={!!peekPlaylist}
        onClose={() => {
          peekTracksGenRef.current += 1;
          setPeekPlaylist(null);
          setPeekTracks([]);
          setPeekError(null);
          setPeekSourceNote(null);
          setPeekLoading(false);
          setPeekRefreshing(false);
        }}
        playlistName={
          peekPlaylist
            ? playlistDisplayParts(
                peekPlaylist.name,
                peekPlaylist.tracksLoaded != null && peekPlaylist.tracksLoaded > 0
                  ? peekPlaylist.tracksLoaded
                  : peekPlaylist.tracks,
              ).title
            : 'Playlist'
        }
        tracks={peekTracks}
        loading={peekLoading}
        error={peekError}
        canRefreshFromSpotify={
          !!peekPlaylist &&
          !peekPlaylist.youtubeMusic &&
          !peekPlaylist.appleMusic &&
          !isLeftoversPlaylistId(peekPlaylist.id) &&
          !isRequestsPlaylistId(peekPlaylist.id)
        }
        refreshing={peekRefreshing}
        onRefresh={
          peekPlaylist
            ? () => {
                void loadPeekPlaylistTracks(peekPlaylist, { refresh: true });
              }
            : undefined
        }
        sourceNote={peekSourceNote}
      />

      <HostSubmodalPortal
        isOpen={showPlayerFeedbackModal}
        onClose={() => setShowPlayerFeedbackModal(false)}
        title="Player feedback"
        subtitle={`${playerFeedback.length} message${playerFeedback.length === 1 ? '' : 's'} saved for this room`}
        titleId="host-player-feedback-modal-title"
        maxWidth="720px"
      >
        <div className="host-player-feedback-modal__actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={handleDownloadPlayerFeedback}
            disabled={playerFeedback.length === 0}
          >
            <Download className="w-4 h-4" aria-hidden />
            Download .txt
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={handleCopyPlayerFeedback}
            disabled={playerFeedback.length === 0}
          >
            <Copy className="w-4 h-4" aria-hidden />
            Copy all
          </button>
        </div>
        <HostPlayerFeedbackList entries={playerFeedback} />
      </HostSubmodalPortal>

      <HostTutorial
        open={hostTutorialOpen}
        stepIndex={hostTutorialStep}
        onStepChange={setHostTutorialStep}
        onClose={closeHostTutorial}
      />

    </div>
  );
};

export default HostView;



