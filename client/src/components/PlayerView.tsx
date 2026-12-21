import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useParams, useSearchParams } from 'react-router-dom';
import io from 'socket.io-client';
import { API_BASE, SOCKET_URL } from '../config';
import {
  fetchPlayerSession,
  getPlayerJwt,
  playerLogout,
  changePlayerPassword,
  updatePlayerDisplayName,
  type PlayerAccountUser,
  type PlayerAchievement,
  type PlayerRoundHistory,
  type PlayerStats,
} from '../utils/playerFetch';
import { readGuestAvatar, writeGuestAvatar } from '../utils/playerAvatars';
import PlayerAccountGate from './PlayerAccountGate';
import PlayerAvatarPicker from './PlayerAvatarPicker';
import PlayerPatternHint from './PlayerPatternHint';
import RoundStartCountdown, {
  roundStartCountdownEndsAtFromPayload,
} from './RoundStartCountdown';
import { TitleHoverPopLayer, useTitlePop } from './TitleHoverPop';
import PrizeLadderStrip from './PrizeLadderStrip';
import {
  canonicalStagePattern,
  ladderIsActiveClient,
  openPrizeStages,
  type PatternPrizeStage,
} from '../utils/patternPrizeLadder';
import {
  clearPlayerJoinIntent,
  clearPlayerSeat,
  getOrCreatePlayerClientId,
  loadPlayerSeat,
  readPlayerJoinIntent,
  savePlayerSeat,
  stripNameFromPlayerUrl,
} from '../utils/playerSeat';
import { youtubeBingoSquareDisplay } from '../utils/youtubeTrackDisplay';
import { patchSquaresWithAlias, patchSquaresClearAlias } from '../utils/songAliasDisplay';
import { softHyphenateLongWords, stripSoftHyphens } from '../utils/softHyphenateLongWords';
import { playerCardTitleCollisionPositions } from '../utils/playerCardTitleCollisions';
import {
  communityChestMonthlyHref,
  communityChestOneTimeHref,
  extractVenmoUsername,
  openVenmoTip,
  tipRailHref,
} from '../utils/tipDeepLinks';
import {
  STANDARD_BINGO_POSITIONS,
  validateBingoCardGrid,
  type PatternCompositeSpec,
  normalizePatternComposite,
  evaluateCompositeVisual,
  unionCompositeHighlightPositions,
  normalizeLinesRequired,
  countCompletedLinesVisual,
  evaluateCustomPatternVisual,
  customMaskHighlightPositions,
} from '../patternDefinitions';

function stageMaskPositions(mask: boolean[][] | string[] | undefined): string[] {
  if (!Array.isArray(mask) || mask.length === 0) return [];
  if (typeof mask[0] === 'string') return (mask as string[]).map((pos) => String(pos));
  const out: string[] = [];
  (mask as boolean[][]).forEach((row, r) => {
    if (!Array.isArray(row)) return;
    row.forEach((cell, c) => {
      if (cell) out.push(`${r}-${c}`);
    });
  });
  return out;
}

const SHAPE_HIGHLIGHTS: Record<string, string[]> = {
  four_corners: ['0-0', '0-4', '4-0', '4-4'],
  x: ['0-0', '1-1', '2-2', '3-3', '4-4', '0-4', '1-3', '3-1', '4-0'],
  t: ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'],
  l: ['0-0', '1-0', '2-0', '3-0', '4-0', '4-1', '4-2', '4-3', '4-4'],
  u: ['0-0', '1-0', '2-0', '3-0', '4-0', '0-4', '1-4', '2-4', '3-4', '4-4', '4-1', '4-2', '4-3'],
  plus: ['2-0', '2-1', '2-2', '2-3', '2-4', '0-2', '1-2', '3-2', '4-2'],
};

function prizeStageHighlightsPosition(position: string, stage: PatternPrizeStage): boolean {
  const pattern = canonicalStagePattern(stage.pattern);
  if (pattern === 'line' || pattern === 'full_card') return false;
  if (pattern === 'custom') {
    const positions = stageMaskPositions(stage.customMask);
    if (!positions.length) return false;
    return customMaskHighlightPositions(positions, {
      matchReverse: !!stage.customMatchReverse,
      matchAllowRotation: !!stage.customMatchAllowRotation,
      matchAllowMirror: !!stage.customMatchAllowMirror,
      matchAnywhere: !!stage.customMatchAnywhere,
    }).includes(position);
  }
  return (SHAPE_HIGHLIGHTS[pattern] || []).includes(position);
}

/** Narrow phones / fold cover: title-only cells; artist via long-press. */
const PLAYER_COMPACT_VIEWPORT_PX = 400;
/** Default text scale on first visit when no saved preference (narrow vs desktop). */
const CARD_FONT_DEFAULT_NARROW = 90;
const CARD_FONT_DEFAULT_WIDE = 100;

interface BingoSquare {
  position: string;
  songId: string;
  songName: string;
  customSongName?: string;
  customArtistName?: string;
  artistName: string;
  marked: boolean;
  /** YouTube Music row — channel is not shown as artist; title split from video title. */
  youtubeMusic?: boolean;
  /** Server: center square pre-marked for classic bingo */
  isFreeSpace?: boolean;
  /** Leftovers rounds: original playlist before remapping into the virtual leftovers pool. */
  originPlaylistName?: string;
}

interface BingoCard {
  id: string;
  /** Stable id for multi-card mark/bingo (server-assigned). */
  cardId?: string;
  squares: BingoSquare[];
}

interface GameState {
  isPlaying: boolean;
  playerCount: number;
  hasBingo: boolean;
  pattern: string;
  customPattern?: string[]; // Array of positions like ['0-0', '2-2', '4-4']
  /** Combined AND/OR pattern from server when pattern === 'composite' */
  patternComposite?: PatternCompositeSpec | null;
  /** When pattern === 'line': distinct complete lines required (1–6). */
  linesRequired?: number;
  /** Custom pattern orientation (server / host). */
  customMatchReverse?: boolean;
  customMatchAllowRotation?: boolean;
  customMatchAllowMirror?: boolean;
  customMatchAnywhere?: boolean;
  /** Audience label for custom shapes (server / host). */
  customPatternName?: string;
  /** Parallel prize stages (≥2) — shown as Open/Taken scoreboard on phone + projector. */
  patternPrizeLadder?: Array<{
    id: string;
    pattern: string;
    linesRequired?: number;
    label?: string;
    prize?: string;
    claimedBy?: { playerName?: string };
  }> | null;
}

interface VenueBranding {
  eventTitle?: string;
  sponsorLine?: string;
  footerText?: string;
  runbookUrl?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  defaultSnippetLength?: number;
  volumeCap?: number;
}

/** Player-safe tip jar from room-state (no Connect account id). */
type PlayerCommunityChest = {
  enabled: true;
  displayName: string;
  blurb: string;
  kofiUrl: string;
  membershipUrl?: string;
};

type PlayerTipJar = {
  enabled: boolean;
  displayName: string;
  deepLinkNote: string;
  presetCents: number[];
  allowCustomAmount: boolean;
  cardTipsEnabled: boolean;
  nightGoalCents: number;
  nightRaisedCents: number;
  links: {
    venmo?: string;
    cashapp?: string;
    paypal?: string;
    otherUrl?: string;
    otherLabel?: string;
  };
  communityChest?: PlayerCommunityChest;
};

function normalizePlayerCommunityChest(raw: unknown): PlayerCommunityChest | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.enabled !== true) return null;
  const kofiUrl = typeof o.kofiUrl === 'string' ? o.kofiUrl.trim() : '';
  if (!kofiUrl) return null;
  const membershipUrl =
    typeof o.membershipUrl === 'string' && o.membershipUrl.trim()
      ? o.membershipUrl.trim()
      : undefined;
  return {
    enabled: true,
    displayName:
      typeof o.displayName === 'string' && o.displayName.trim()
        ? o.displayName.trim()
        : 'Kommunity Chest',
    blurb:
      typeof o.blurb === 'string' && o.blurb.trim()
        ? o.blurb.trim().slice(0, 160)
        : 'Donations help community members in need — not a tip to the host.',
    kofiUrl,
    ...(membershipUrl ? { membershipUrl } : {}),
  };
}

function normalizePlayerTipJar(raw: unknown): PlayerTipJar | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.enabled !== true) return null;
  const linksRaw = o.links && typeof o.links === 'object' ? (o.links as Record<string, unknown>) : {};
  const links: PlayerTipJar['links'] = {};
  if (typeof linksRaw.venmo === 'string' && linksRaw.venmo.trim()) links.venmo = linksRaw.venmo.trim();
  if (typeof linksRaw.cashapp === 'string' && linksRaw.cashapp.trim()) links.cashapp = linksRaw.cashapp.trim();
  if (typeof linksRaw.paypal === 'string' && linksRaw.paypal.trim()) links.paypal = linksRaw.paypal.trim();
  if (typeof linksRaw.otherUrl === 'string' && linksRaw.otherUrl.trim()) links.otherUrl = linksRaw.otherUrl.trim();
  if (typeof linksRaw.otherLabel === 'string' && linksRaw.otherLabel.trim()) {
    links.otherLabel = linksRaw.otherLabel.trim();
  }
  const presetCents = Array.isArray(o.presetCents)
    ? o.presetCents.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 100)
    : [300, 500, 1000];
  const cardTipsEnabled = o.cardTipsEnabled === true;
  const hasLinks = !!(links.venmo || links.cashapp || links.paypal || links.otherUrl);
  const communityChest = normalizePlayerCommunityChest(o.communityChest);
  if (!cardTipsEnabled && !hasLinks && !communityChest) return null;
  return {
    enabled: true,
    displayName:
      typeof o.displayName === 'string' && o.displayName.trim()
        ? o.displayName.trim()
        : 'Tip the host',
    deepLinkNote:
      typeof o.deepLinkNote === 'string' && o.deepLinkNote.trim()
        ? o.deepLinkNote.trim().slice(0, 80)
        : 'Tempo tip',
    presetCents: presetCents.length ? presetCents : [300, 500, 1000],
    allowCustomAmount: o.allowCustomAmount !== false,
    cardTipsEnabled,
    nightGoalCents: Math.max(0, Math.round(Number(o.nightGoalCents) || 0)),
    nightRaisedCents: Math.max(0, Math.round(Number(o.nightRaisedCents) || 0)),
    links,
    ...(communityChest ? { communityChest } : {}),
  };
}

type MySongRequest = {
  id: string;
  title: string;
  artist: string;
  submittedAt: number;
  status: 'pending' | 'approved' | 'rejected';
};

function normalizeMySongRequest(raw: any): MySongRequest | null {
  const id = typeof raw?.id === 'string' ? raw.id : '';
  const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
  const submittedAt = Number(raw?.submittedAt);
  const status =
    raw?.status === 'approved' || raw?.status === 'rejected' ? raw.status : 'pending';
  if (!id || !title || !Number.isFinite(submittedAt)) return null;
  return {
    id,
    title,
    artist: typeof raw?.artist === 'string' ? raw.artist.trim() : '',
    submittedAt,
    status,
  };
}

function mergeMySongRequests(current: MySongRequest[], incoming: unknown): MySongRequest[] {
  const next = new Map(current.map((entry) => [entry.id, entry]));
  const rows = Array.isArray(incoming) ? incoming : [incoming];
  rows.forEach((raw) => {
    const entry = normalizeMySongRequest(raw);
    if (entry) next.set(entry.id, entry);
  });
  return Array.from(next.values()).sort((a, b) => a.submittedAt - b.submittedAt);
}

/** Match public display: trim optional "GoT" playlist prefix for column headers (case-sensitive). */
function stripGotPlaylistPrefix(raw: string): string {
  return raw.replace(/^\s*GoT(?=$|[\s\-–—:])\s*[-–—:]*\s*/, '').trim();
}

/**
 * Authoritative win-pattern fields from server payloads (game-started, pattern-updated, room-state).
 * Always prefer these over the client default so “WIN WITH …” matches win validation.
 */
function patternFieldsFromServerPayload(
  data: any,
  prev?: Pick<
    GameState,
    | 'pattern'
    | 'customPattern'
    | 'patternComposite'
    | 'linesRequired'
    | 'customMatchReverse'
    | 'customMatchAllowRotation'
    | 'customMatchAllowMirror'
    | 'customMatchAnywhere'
    | 'customPatternName'
    | 'patternPrizeLadder'
  >,
): Pick<
  GameState,
  | 'pattern'
  | 'customPattern'
  | 'patternComposite'
  | 'linesRequired'
  | 'customMatchReverse'
  | 'customMatchAllowRotation'
  | 'customMatchAllowMirror'
  | 'customMatchAnywhere'
  | 'customPatternName'
  | 'patternPrizeLadder'
> {
  const raw =
    typeof data?.pattern === 'string' && data.pattern.length > 0
      ? data.pattern
      : prev?.pattern || 'line';
  const pattern = raw === 'blackout' ? 'full_card' : raw;

  const linesRequired =
    pattern === 'line'
      ? normalizeLinesRequired(
          data?.linesRequired != null ? data.linesRequired : (prev?.linesRequired ?? 1),
        )
      : 1;

  const customPattern =
    pattern === 'custom' && Array.isArray(data?.customMask) && data.customMask.length > 0
      ? (data.customMask as string[])
      : pattern === 'custom'
        ? prev?.customPattern
        : undefined;

  const patternComposite =
    pattern === 'composite'
      ? normalizePatternComposite(data?.patternComposite) ?? prev?.patternComposite ?? undefined
      : undefined;

  const ladderSpecified =
    data != null && Object.prototype.hasOwnProperty.call(data, 'patternPrizeLadder');
  const previousLadder = prev?.patternPrizeLadder;
  const ladder = ladderSpecified
    ? Array.isArray(data.patternPrizeLadder) && data.patternPrizeLadder.length >= 2
      ? data.patternPrizeLadder
      : null
    : Array.isArray(previousLadder) && previousLadder.length >= 2
      ? previousLadder
      : undefined;

  if (pattern === 'custom') {
    const nameFromServer =
      typeof data?.customPatternName === 'string' ? data.customPatternName.trim().slice(0, 80) : null;
    return {
      pattern,
      customPattern,
      patternComposite: undefined,
      linesRequired,
      customMatchReverse: !!data?.customMatchReverse,
      customMatchAllowRotation: !!data?.customMatchAllowRotation,
      customMatchAllowMirror: !!data?.customMatchAllowMirror,
      customMatchAnywhere: !!data?.customMatchAnywhere,
      customPatternName: nameFromServer != null ? nameFromServer : prev?.customPatternName || '',
      ...(ladder !== undefined ? { patternPrizeLadder: ladder } : {}),
    };
  }

  return {
    pattern,
    customPattern: undefined,
    patternComposite,
    linesRequired,
    customMatchReverse: false,
    customMatchAllowRotation: false,
    customMatchAllowMirror: false,
    customMatchAnywhere: false,
    customPatternName: undefined,
    ...(ladder !== undefined ? { patternPrizeLadder: ladder } : {}),
  };
}

function ladderSyncKey(ladder: unknown): string {
  if (!Array.isArray(ladder)) return '';
  return ladder
    .map((stage) => {
      const row = stage as {
        id?: string;
        pattern?: string;
        claimedBy?: { playerName?: string };
        customMask?: unknown[];
      };
      const mask = Array.isArray(row?.customMask) ? row.customMask.length : 0;
      return `${row?.id || ''}:${row?.pattern || ''}:${row?.claimedBy?.playerName || ''}:${mask}`;
    })
    .join('|');
}

function formatPlayerRoundDate(iso: string | null | undefined): string {
  if (!iso) return 'Unknown date';
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Unknown date';
  }
}

/**
 * Canonical player UI (CSS px). Uniformly scaled to fit viewport — same layout on every device.
 */
/** Bingo grid must stay large in logical px — never repeat 120px “minimum” bug. */
const PlayerView: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  /** false when joined with ?remote=1 — server treats as online-only for hybrid prize rules */
  const inPersonJoin = searchParams.get('remote') !== '1';
  const titlePop = useTitlePop();
  /**
   * ?name= is only a prefill hint — never a credential. Auto-join only with a per-room seat
   * on this device, or a one-shot Home→player join intent (sessionStorage).
   */
  const [urlNamePrefill] = useState(() => (searchParams.get('name') || '').trim());
  const [clientId] = useState<string>(() => getOrCreatePlayerClientId());
  const [playerBootstrap] = useState(() => {
    const intentName = readPlayerJoinIntent(roomId);
    const seat = loadPlayerSeat(roomId);
    const seatOk =
      !!(seat && seat.clientId === getOrCreatePlayerClientId() && seat.displayName.trim());
    let storedName = '';
    try {
      storedName = (localStorage.getItem('player_name') || '').trim();
    } catch {
      /* ignore */
    }
    const name = (intentName || (seatOk ? seat!.displayName : '') || storedName).trim();
    return {
      name,
      joinReady: !!(intentName || seatOk) && name.length > 0,
      fromIntent: !!intentName,
    };
  });
  const [playerName, setPlayerName] = useState<string>(() => playerBootstrap.name);
  const [joinReady, setJoinReady] = useState(() => playerBootstrap.joinReady);
  const [joinGateError, setJoinGateError] = useState<string | null>(null);
  const [playerAccount, setPlayerAccount] = useState<PlayerAccountUser | null>(null);
  const [playerStats, setPlayerStats] = useState<PlayerStats | null>(null);
  const [playerAchievements, setPlayerAchievements] = useState<PlayerAchievement[]>([]);
  const [playerRecentRounds, setPlayerRecentRounds] = useState<PlayerRoundHistory[]>([]);
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [displayNameBusy, setDisplayNameBusy] = useState(false);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [playerAvatar, setPlayerAvatar] = useState<string>(() => readGuestAvatar());

  const [socket, setSocket] = useState<any>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [reconnectAttempts, setReconnectAttempts] = useState<number>(0);
  const [bingoCards, setBingoCards] = useState<BingoCard[]>([]);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  /** -1 / 1 for card-carousel slide direction (multi-card only). */
  const [carouselDir, setCarouselDir] = useState(0);
  const [maxPlayerCards, setMaxPlayerCards] = useState(1);
  const bingoCard =
    bingoCards.length > 0
      ? bingoCards[Math.min(activeCardIndex, bingoCards.length - 1)] ?? null
      : null;
  const bingoCardRef = useRef<BingoCard | null>(null);
  bingoCardRef.current = bingoCard;
  const cardCarouselRef = useRef<HTMLDivElement | null>(null);
  /** Multi-card chrome only when the player actually holds more than one card. */
  const showMultiCardChrome = bingoCards.length > 1;

  const goToCardIndex = (next: number) => {
    const len = bingoCards.length;
    if (len <= 1) return;
    // Wrap last→first / first→last (arrows, swipe, and overshoot all use modulo).
    const wrapped = ((next % len) + len) % len;
    setActiveCardIndex((i) => {
      if (wrapped === i) return i;
      // Direction from the requested step (not wrapped index) so wrap animates correctly.
      setCarouselDir(next >= i ? 1 : -1);
      return wrapped;
    });
  };
  const [focusedSquare, setFocusedSquare] = useState<BingoSquare | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  /** Grid node as state so text-fit re-runs after multi-card slide remounts. */
  const [cardGridEl, setCardGridEl] = useState<HTMLDivElement | null>(null);
  const bindCardGridRef = useCallback((node: HTMLDivElement | null) => {
    setCardGridEl(node);
  }, []);
  const [longPressTooltip, setLongPressTooltip] = useState<{
    title: string;
    artist: string;
    isFreeSpace?: boolean;
  } | null>(null);
  const [bingoHolding, setBingoHolding] = useState<boolean>(false);
  const bingoHoldTimer = useRef<number | null>(null);
  const [holdProgress, setHoldProgress] = useState<number>(0); // 0..1
  const holdStartRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const [bingoStatus, setBingoStatus] = useState<'idle' | 'checking' | 'success' | 'failed'>('idle');
  const [roundStartCountdownEndsAt, setRoundStartCountdownEndsAt] = useState<number | null>(null);
  const [bingoMessage, setBingoMessage] = useState<string>('');
  const [hasValidBingo, setHasValidBingo] = useState<boolean>(false);
  const [connectionToast, setConnectionToast] = useState<string>('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  /** When reopening the account gate from More → Sign in, force login tab. */
  const [accountGateMode, setAccountGateMode] = useState<'login' | 'signup' | 'guest'>('guest');
  const [accountGateEpoch, setAccountGateEpoch] = useState(0);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestTitle, setRequestTitle] = useState('');
  const [requestArtist, setRequestArtist] = useState('');
  const [requestStatus, setRequestStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  /** Shown when requestStatus === 'error' — prefer server reason (limit) over generic connection copy. */
  const [requestErrorMessage, setRequestErrorMessage] = useState('');
  const [mySongRequests, setMySongRequests] = useState<MySongRequest[]>([]);
  /** Host cap for the Requests round. Default matches the server until room-state arrives. */
  const [requestLimit, setRequestLimit] = useState(5);
  const [tipJar, setTipJar] = useState<PlayerTipJar | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmountCents, setTipAmountCents] = useState(500);
  const [tipCustomDollars, setTipCustomDollars] = useState('');
  const [tipStatus, setTipStatus] = useState<'idle' | 'checkout' | 'error' | 'venmo-copied'>('idle');
  const [tipError, setTipError] = useState('');
  const [tipVenmoHandle, setTipVenmoHandle] = useState('');
  const [tipThanks, setTipThanks] = useState('');
  const notifyHostTipOpened = (rail: 'venmo' | 'cashapp' | 'paypal' | 'other') => {
    if (!roomId) return;
    void fetch(`${API_BASE || ''}/api/rooms/${encodeURIComponent(String(roomId))}/tips/opened`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rail,
        amountCents: tipAmountCents,
        playerName: playerName || '',
        playerId: clientId || '',
      }),
    }).catch(() => {
      /* Opening the tip app should not wait on the host ping. */
    });
  };
  const [hybridPrizeInPersonOnly, setHybridPrizeInPersonOnly] = useState(false);
  const wasReconnectingRef = useRef<boolean>(false);
  const [gameState, setGameState] = useState<GameState>({
    isPlaying: false,
    playerCount: 0,
    hasBingo: false,
    pattern: 'line',
    linesRequired: 1,
  });
  /** 5×15 mode: playlist name per column (from server `fiveby15-pool`). */
  const [bingoColumnPlaylistNames, setBingoColumnPlaylistNames] = useState<string[]>([]);
  /** 1×75 mode: stem playlist title(s) from server `oneby75-pool`. */
  const [oneBy75PlaylistNames, setOneBy75PlaylistNames] = useState<string[]>([]);
  const bingoHoldPointerIdRef = useRef<number | null>(null);
  const bingoHoldSubmittedRef = useRef(false);
  /** Throttle mark-square telemetry to server (phone owns marks locally; host live cards only). */
  const markSquareQueueRef = useRef<
    Array<{
      roomId: string;
      songId: string;
      position: string;
      cardId: string | undefined;
      marked: boolean;
    }>
  >([]);
  const markSquareFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [venueBranding, setVenueBranding] = useState<VenueBranding | null>(null);
  /** Five column letters for card headers (host pref: BINGO, TEMPO, TONES, …). */
  const [bingoColumnLetters, setBingoColumnLetters] = useState<string>('BINGO');
  const [cardTextFitReady, setCardTextFitReady] = useState(false);

  /** User multiplier (70–150) on the automatic square text size (CSS: --player-card-font-scale). */
  const CARD_FONT_STORAGE_KEY = 'player_card_font_percent';
  const CARD_FONT_MIN = 70;
  const CARD_FONT_MAX = 150;
  const CARD_FONT_STEP = 5;

  const [cardFontPercent, setCardFontPercent] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(CARD_FONT_STORAGE_KEY);
      if (raw == null) {
        if (typeof window !== 'undefined' && window.innerWidth <= PLAYER_COMPACT_VIEWPORT_PX) {
          return CARD_FONT_DEFAULT_NARROW;
        }
        return CARD_FONT_DEFAULT_WIDE;
      }
      const n = parseInt(raw, 10);
      if (!Number.isFinite(n)) return CARD_FONT_DEFAULT_WIDE;
      return Math.min(CARD_FONT_MAX, Math.max(CARD_FONT_MIN, n));
    } catch {
      return CARD_FONT_DEFAULT_WIDE;
    }
  });

  const bumpCardFont = (delta: number) => {
    setCardFontPercent((prev) => {
      const current = Number(prev);
      const safe = Number.isFinite(current) ? current : CARD_FONT_DEFAULT_WIDE;
      const next = Math.min(CARD_FONT_MAX, Math.max(CARD_FONT_MIN, safe + delta));
      try {
        localStorage.setItem(CARD_FONT_STORAGE_KEY, String(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  type PlayerCardTheme = 'dark' | 'light';
  const CARD_THEME_STORAGE_KEY = 'player_card_theme';
  const SHOW_ARTISTS_STORAGE_KEY = 'player_show_artists';

  const [cardTheme, setCardTheme] = useState<PlayerCardTheme>(() => {
    try {
      const stored = localStorage.getItem(CARD_THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') return stored;
    } catch {
      /* ignore */
    }
    // Dark by default (outdoor/sun hosts can switch to Light on the join gate or in settings).
    return 'dark';
  });

  /** Show artist under title (Settings toggle). Off = title-only; long-press still shows artist. */
  const [showArtists, setShowArtists] = useState(() => {
    try {
      const stored = localStorage.getItem(SHOW_ARTISTS_STORAGE_KEY);
      if (stored === '0' || stored === 'false') return false;
      if (stored === '1' || stored === 'true') return true;
    } catch {
      /* ignore */
    }
    return true;
  });

  const chooseCardTheme = (theme: PlayerCardTheme) => {
    setCardTheme(theme);
    try {
      localStorage.setItem(CARD_THEME_STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
  };

  const chooseShowArtists = (next: boolean) => {
    setShowArtists(next);
    try {
      localStorage.setItem(SHOW_ARTISTS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  /** Extra bottom inset when browser UI (e.g. Safari toolbar) overlaps the layout viewport — not covered by safe-area alone. */
  const [visualBottomGapPx, setVisualBottomGapPx] = useState(0);

  /**
   * Real visible viewport height (px). 100dvh on iOS Safari is often larger than the visual viewport,
   * which oversized the card and clipped the bottom grid row. We drive --player-vh-budget from visualViewport.height.
   */
  const [visualViewportHeightPx, setVisualViewportHeightPx] = useState(() => {
    if (typeof window === 'undefined') return 0;
    const vv = window.visualViewport;
    if (vv) return Math.round(vv.height * 10) / 10;
    return window.innerHeight;
  });

  const [appHeaderHeightPx, setAppHeaderHeightPx] = useState(44);

  const [compactCardCells, setCompactCardCells] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth <= PLAYER_COMPACT_VIEWPORT_PX;
  });

  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!vv) {
      setVisualViewportHeightPx(Math.round(window.innerHeight * 10) / 10);
      setCompactCardCells(window.innerWidth <= PLAYER_COMPACT_VIEWPORT_PX);
      const headerEl = document.querySelector<HTMLElement>('.app-header');
      const headerH = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 44;
      setAppHeaderHeightPx(headerH);
      return undefined;
    }

    /** Raw layout-vs-visual gap; on iOS Safari this is often ~0 even when the bottom bar covers content. */
    const RAW_GAP_NEAR_ZERO_PX = 8;
    /** Used when raw gap is unreliable — balance clearing Safari UI vs excess empty band */
    const IOS_MOBILE_SAFARI_FALLBACK_PX = 48;

    const isIosTouchDevice = (): boolean => {
      if (typeof navigator === 'undefined') return false;
      const ua = navigator.userAgent;
      return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    };

    const isHomeScreenPwa = (): boolean =>
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const measure = () => {
      const v = window.visualViewport;
      if (!v) return;
      const innerH = window.innerHeight;
      const rawGap = Math.max(0, innerH - v.height - v.offsetTop);

      let applied = rawGap;
      if (rawGap < RAW_GAP_NEAR_ZERO_PX && isIosTouchDevice() && !isHomeScreenPwa()) {
        applied = Math.max(rawGap, IOS_MOBILE_SAFARI_FALLBACK_PX);
      }

      const vh = Math.round(v.height * 10) / 10;
      setVisualViewportHeightPx((prev) => (Math.abs(prev - vh) < 0.5 ? prev : vh));

      if (process.env.NODE_ENV === 'development') {
        console.debug('[PlayerView] visualViewport', {
          vvHeightPx: vh,
          rawGap,
          applied,
          usedFallback: applied > rawGap,
          innerH,
          vvOffsetTop: v.offsetTop,
        });
      }

      setVisualBottomGapPx((prev) => {
        const next = Math.round(applied * 10) / 10;
        return Math.abs(prev - next) < 0.5 ? prev : next;
      });

      const layoutWidth = Math.round(v.width * 10) / 10;
      const compact = layoutWidth <= PLAYER_COMPACT_VIEWPORT_PX;
      setCompactCardCells((prev) => (prev === compact ? prev : compact));

      const headerEl = document.querySelector<HTMLElement>('.app-header');
      const headerH = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 44;
      setAppHeaderHeightPx((prev) => (prev === headerH ? prev : headerH));
    };

    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, []);

  // Mark persistence functions (per card when cardId is present)
  const marksStorageKey = (card?: BingoCard | null) => {
    const cid = card?.cardId || card?.id;
    return cid ? `player_marks_${roomId}_${cid}` : `player_marks_${roomId}`;
  };

  const getStoredMarks = (card?: BingoCard | null): Record<string, boolean> => {
    try {
      const stored = localStorage.getItem(marksStorageKey(card));
      if (stored) {
        const parsed = JSON.parse(stored);
        if (typeof parsed === 'object' && parsed !== null) return parsed;
      }
      if (card?.cardId) {
        const legacy = localStorage.getItem(`player_marks_${roomId}`);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          if (typeof parsed === 'object' && parsed !== null) return parsed;
        }
      }
    } catch {}
    return {};
  };

  const isPlayerFreeSpaceSquare = (square: BingoSquare): boolean =>
    !!(
      square.isFreeSpace ||
      square.songId === '__FREE_SPACE__' ||
      (square.position === '2-2' &&
        (square.customSongName === 'FREE' || square.songName === 'FREE'))
    );

  const normalizeCardFreeSpaces = (card: BingoCard | null): BingoCard | null => {
    if (!card) return card;
    return {
      ...card,
      squares: card.squares.map((square) =>
        isPlayerFreeSpaceSquare(square)
          ? {
              ...square,
              // FREE is always daubed and never player-toggleable.
              isFreeSpace: true,
              songId: '__FREE_SPACE__',
              marked: true,
            }
          : square,
      ),
    };
  };

  const persistMarks = (card: BingoCard | null) => {
    const normalizedCard = normalizeCardFreeSpaces(card);
    if (!normalizedCard) {
      try {
        localStorage.removeItem(`player_marks_${roomId}`);
      } catch {}
      return;
    }
    try {
      const marks: Record<string, boolean> = {};
      normalizedCard.squares.forEach((square) => {
        if (isPlayerFreeSpaceSquare(square)) {
          marks[square.position] = true;
        } else if (square.marked) {
          marks[square.position] = true;
        }
      });
      localStorage.setItem(marksStorageKey(normalizedCard), JSON.stringify(marks));
    } catch (e) {
      console.warn('Failed to persist marks:', e);
    }
  };

  const applyStoredMarks = (card: BingoCard | null): BingoCard | null => {
    const normalizedCard = normalizeCardFreeSpaces(card);
    if (!normalizedCard) return normalizedCard;
    const storedMarks = getStoredMarks(normalizedCard);
    if (Object.keys(storedMarks).length === 0) {
      // No local history — FREE already forced marked in normalize.
      return normalizedCard;
    }

    const updatedSquares = normalizedCard.squares.map((square) => {
      if (isPlayerFreeSpaceSquare(square)) {
        return { ...square, marked: true };
      }
      if (Object.prototype.hasOwnProperty.call(storedMarks, square.position)) {
        return { ...square, marked: storedMarks[square.position] === true };
      }
      return { ...square, marked: square.marked };
    });
    return { ...normalizedCard, squares: updatedSquares };
  };

  const cardKey = (card: BingoCard | null | undefined) =>
    card?.cardId || card?.id || '';

  const replaceBingoCards = (cards: BingoCard[], opts?: { focusLast?: boolean; keepIndex?: boolean }) => {
    const normalized = cards
      .map((c) => normalizeCardFreeSpaces(c))
      .filter((c): c is BingoCard => !!c);
    setBingoCards(normalized);
    if (opts?.focusLast && normalized.length) {
      setActiveCardIndex(normalized.length - 1);
    } else if (!opts?.keepIndex) {
      setActiveCardIndex(0);
    } else {
      setActiveCardIndex((i) => Math.min(i, Math.max(0, normalized.length - 1)));
    }
  };

  const updateActiveBingoCard = (updater: (prev: BingoCard) => BingoCard | null) => {
    setBingoCards((prev) => {
      if (!prev.length) return prev;
      const i = Math.min(activeCardIndex, prev.length - 1);
      const updated = updater(prev[i]);
      if (!updated) return prev;
      const next = [...prev];
      next[i] = updated;
      return next;
    });
  };

  const patchAllBingoCardsSquares = (
    patcher: (squares: BingoSquare[]) => BingoSquare[],
  ) => {
    setBingoCards((prev) =>
      prev.map((card) => ({
        ...card,
        squares: patcher(card.squares),
      })),
    );
  };

  const countUniqueSongs = (card: BingoCard): number => {
    if (!card || !card.squares) return 0;
    const uniqueSongIds = new Set(card.squares.map(square => square.songId));
    return uniqueSongIds.size;
  };

  useEffect(() => {
    let cancelled = false;
    fetchPlayerSession().then((session) => {
      if (cancelled || !session.user) return;
      setPlayerAccount(session.user);
      setPlayerStats(session.stats);
      setPlayerAchievements(session.achievements);
      setPlayerRecentRounds(session.recentRounds);
      if (!playerBootstrap.name && session.user.displayName) {
        setPlayerName(session.user.displayName);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, clientId]);

  useEffect(() => {
    if (!joinReady) return;
    stripNameFromPlayerUrl();
    if (playerBootstrap.fromIntent) {
      clearPlayerJoinIntent(roomId);
    }
  }, [joinReady, roomId, playerBootstrap.fromIntent]);

  useEffect(() => {
    const tip = searchParams.get('tip');
    if (tip !== 'thanks' && tip !== 'cancel') return;
    if (tip === 'thanks') setTipThanks('Thank you for the tip.');
    const next = new URLSearchParams(searchParams);
    next.delete('tip');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!tipThanks || !joinReady) return;
    const timer = window.setTimeout(() => setTipThanks(''), 10000);
    return () => window.clearTimeout(timer);
  }, [tipThanks, joinReady]);

  useEffect(() => {
    if (playerAccount) {
      setDisplayNameDraft(playerAccount.displayName);
      if (playerAccount.avatar) {
        setPlayerAvatar(playerAccount.avatar);
        writeGuestAvatar(playerAccount.avatar);
      }
    }
  }, [playerAccount?.id, playerAccount?.displayName, playerAccount?.avatar]);

  useEffect(() => {
    if (!optionsOpen || !playerAccount) return;
    let cancelled = false;
    void fetchPlayerSession().then((session) => {
      if (cancelled || !session.user) return;
      setPlayerStats(session.stats);
      setPlayerAchievements(session.achievements);
      setPlayerRecentRounds(session.recentRounds);
    });
    return () => {
      cancelled = true;
    };
  }, [optionsOpen, playerAccount?.id]);

  const buildJoinPayload = (name: string, avatarOverride?: string) => {
    const avatar =
      avatarOverride !== undefined
        ? avatarOverride
        : (playerAccount?.avatar && String(playerAccount.avatar).trim()) ||
          playerAvatar ||
          readGuestAvatar() ||
          '';
    return {
      roomId,
      playerName: name,
      isHost: false,
      clientId,
      inPerson: inPersonJoin,
      avatar,
      playerPreferences: { cardFontPercent, cardTheme, ...(avatar ? { avatar } : {}) },
      playerToken: getPlayerJwt() || '',
    };
  };

  const finishGuestOrAccountJoin = (
    name: string,
    account?: PlayerAccountUser | null,
    stats?: PlayerStats | null,
    recentRounds?: PlayerRoundHistory[],
    achievements?: PlayerAchievement[],
  ) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      localStorage.setItem('player_name', trimmed);
    } catch {
      /* ignore */
    }
    savePlayerSeat(roomId, clientId, trimmed);
    stripNameFromPlayerUrl();
    setJoinGateError(null);
    setPlayerName(trimmed);
    if (account) setPlayerAccount(account);
    if (stats !== undefined) setPlayerStats(stats);
    if (recentRounds !== undefined) setPlayerRecentRounds(recentRounds);
    if (achievements !== undefined) setPlayerAchievements(achievements);
    setJoinReady(true);
  };

  const savePassword = async () => {
    if (!playerAccount) return;
    setPasswordBusy(true);
    setPasswordMessage(null);
    try {
      const message = await changePlayerPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMessage(message);
    } catch (err) {
      setPasswordMessage(err instanceof Error ? err.message : 'Could not change the password');
    } finally {
      setPasswordBusy(false);
    }
  };

  const saveDisplayName = async () => {
    const trimmed = displayNameDraft.trim();
    if (!trimmed || !playerAccount) return;
    if (trimmed === playerAccount.displayName) return;
    setDisplayNameBusy(true);
    setDisplayNameError(null);
    try {
      const { user } = await updatePlayerDisplayName(trimmed);
      setPlayerAccount(user);
      setDisplayNameDraft(user.displayName);
    } catch (e) {
      setDisplayNameError(e instanceof Error ? e.message : String(e));
    } finally {
      setDisplayNameBusy(false);
    }
  };

  const submitPlayerFeedback = () => {
    const message = feedbackText.trim();
    if (!message || feedbackStatus === 'submitting') return;
    if (!socket?.connected) {
      setFeedbackStatus('error');
      return;
    }

    setFeedbackStatus('submitting');
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      setFeedbackStatus('error');
    }, 5000);

    socket.emit(
      'player-feedback',
      { roomId, message },
      (result: { ok?: boolean } | undefined) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (result?.ok) {
          setFeedbackText('');
          setFeedbackStatus('sent');
        } else {
          setFeedbackStatus('error');
        }
      },
    );
  };

  const submitSongRequest = () => {
    const title = requestTitle.trim();
    const artist = requestArtist.trim();
    if (!title || requestStatus === 'submitting') return;
    if (!socket?.connected) {
      setRequestErrorMessage('Could not send. Check your connection.');
      setRequestStatus('error');
      return;
    }
    setRequestErrorMessage('');
    setRequestStatus('submitting');
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      setRequestErrorMessage('Could not send. Check your connection.');
      setRequestStatus('error');
    }, 5000);
    socket.emit(
      'song-request',
      { roomId, title, artist },
      (result: {
        ok?: boolean;
        request?: unknown;
        mySongRequests?: unknown;
        reason?: string;
        message?: string;
        maxSongRequestsPerPlayer?: number;
      } | undefined) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        const cap = Number(result?.maxSongRequestsPerPlayer);
        if (Number.isFinite(cap) && cap > 0) {
          setRequestLimit(Math.min(20, Math.max(1, Math.round(cap))));
        }
        if (result?.ok) {
          setRequestTitle('');
          setRequestArtist('');
          setRequestErrorMessage('');
          setRequestStatus('sent');
          if (Array.isArray(result.mySongRequests)) {
            setMySongRequests(mergeMySongRequests([], result.mySongRequests));
          } else if (result.request) {
            setMySongRequests((prev) => mergeMySongRequests(prev, result.request));
          }
        } else {
          const reason = typeof result?.reason === 'string' ? result.reason : '';
          const serverMsg =
            typeof result?.message === 'string' && result.message.trim() ? result.message.trim() : '';
          if (reason === 'limit_reached') {
            setRequestErrorMessage(
              serverMsg ||
                (Number.isFinite(cap) && cap > 0
                  ? `Request limit reached (${cap} per player). Ask the host if you need more.`
                  : 'Request limit reached. Ask the host if you need more.'),
            );
          } else if (reason === 'too_fast') {
            setRequestErrorMessage(serverMsg || 'Slow down — wait a second and try again.');
          } else {
            setRequestErrorMessage(serverMsg || 'Could not send. Check your connection.');
          }
          setRequestStatus('error');
        }
      },
    );
  };

  useEffect(() => {
    const playerJwt = getPlayerJwt();
    const newSocket = io(SOCKET_URL || undefined, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      auth: playerJwt ? { playerToken: playerJwt } : {},
    });
    setSocket(newSocket);

    // Socket event listeners
    newSocket.on('connect', () => {
      setConnectionStatus('connected');
      setReconnectAttempts(0);
      // Join only if we have a name; otherwise wait for user input
      if (joinReady && playerName && playerName.trim()) {
        newSocket.emit('join-room', buildJoinPayload(playerName.trim()));
      }
      // Pattern / card restore only — server returns player-safe room-state (no call IDs).
      newSocket.emit('sync-state', { roomId, clientId });

      if (wasReconnectingRef.current) {
        wasReconnectingRef.current = false;
        setConnectionToast('✅ Reconnected');
        setTimeout(() => setConnectionToast(''), 3000);
      }
    });

    newSocket.on('reconnect_attempt', (attempt: number) => {
      setConnectionStatus('reconnecting');
      setReconnectAttempts(attempt || 1);
      wasReconnectingRef.current = true;
    });
    newSocket.on('reconnect', () => {
      setConnectionStatus('connected');
      setReconnectAttempts(0);
      if (joinReady && playerName && playerName.trim()) {
        newSocket.emit('join-room', buildJoinPayload(playerName.trim()));
      }
      newSocket.emit('sync-state', { roomId, clientId });
      if (wasReconnectingRef.current) {
        wasReconnectingRef.current = false;
        setConnectionToast('✅ Reconnected');
        setTimeout(() => setConnectionToast(''), 3000);
      }
    });
    newSocket.on('disconnect', () => {
      setConnectionStatus('disconnected');
      wasReconnectingRef.current = true;
      if (gameState.isPlaying) {
        setConnectionToast('⚠️ Connection lost - attempting to reconnect...');
        setTimeout(() => setConnectionToast(''), 5000);
      }
    });
    newSocket.on('connect_error', () => {
      setConnectionStatus('reconnecting');
    });
    newSocket.on('reconnect_error', () => {
      setConnectionStatus('reconnecting');
    });

    newSocket.on('room-joined', (data: any) => {
      if (data?.venueBranding !== undefined) {
        setVenueBranding(data.venueBranding ?? null);
      }
      if (data?.tipJar !== undefined) {
        setTipJar(normalizePlayerTipJar(data.tipJar));
      }
      const joinedName =
        typeof data?.playerName === 'string' ? data.playerName.trim() : '';
      if (joinedName) {
        savePlayerSeat(roomId, clientId, joinedName);
        clearPlayerJoinIntent(roomId);
        try {
          localStorage.setItem('player_name', joinedName);
        } catch {
          /* ignore */
        }
        stripNameFromPlayerUrl();
      }
    });

    newSocket.on('join-denied', (data: any) => {
      const reason = data?.reason || '';
      const message =
        reason === 'name_taken'
          ? 'That name is already in this game. Sign in with your email if that is you on another device, or pick a different name.'
          : (typeof data?.message === 'string' && data.message.trim()) ||
            'Could not join this game.';
      clearPlayerSeat(roomId);
      setJoinGateError(message);
      setJoinReady(false);
      setBingoCards([]);
    });

    newSocket.on('venue-branding', (data: any) => {
      if (data && 'venueBranding' in data) {
        setVenueBranding(data.venueBranding ?? null);
      }
    });

    newSocket.on('tip-jar', (data: any) => {
      if (data && 'tipJar' in data) {
        setTipJar(normalizePlayerTipJar(data.tipJar));
      }
    });

    newSocket.on('player-tip-thanks', (data: any) => {
      const message =
        typeof data?.message === 'string' && data.message.trim()
          ? data.message.trim()
          : 'Thank you for the tip.';
      setTipThanks(message);
    });

    newSocket.on('song-request-updated', (data: any) => {
      const entry = normalizeMySongRequest(data);
      if (entry) setMySongRequests((prev) => mergeMySongRequests(prev, entry));
    });

    newSocket.on('song-requests-cleared', () => {
      setMySongRequests([]);
    });

    newSocket.on('song-request-removed', (data: any) => {
      const requestId = typeof data?.requestId === 'string' ? data.requestId : '';
      if (!requestId) return;
      setMySongRequests((prev) => prev.filter((entry) => entry.id !== requestId));
    });

    // Roster updates are host/display-only — do not subscribe on player phones.

    newSocket.on('bingo-column-letters-updated', (data: any) => {
      if (typeof data?.letters === 'string' && data.letters.length === 5) {
        setBingoColumnLetters(data.letters.toUpperCase());
      }
    });

    newSocket.on('fiveby15-pool', (data: any) => {
      // Names only — ignore columns/ids/meta if a staff payload ever leaks.
      if (Array.isArray(data?.names) && data.names.length === 5) {
        setBingoColumnPlaylistNames(data.names);
        setOneBy75PlaylistNames([]);
      }
    });

    newSocket.on('oneby75-pool', (data: any) => {
      // Names only — ignore pool ids (call order).
      if (Array.isArray(data?.names) && data.names.length > 0) {
        setOneBy75PlaylistNames(data.names.map((n: unknown) => String(n || '')));
        setBingoColumnPlaylistNames([]);
      }
    });

    newSocket.on('game-started', (data: any) => {
      if (data && Object.prototype.hasOwnProperty.call(data, 'roundStartCountdownEndsAt')) {
        setRoundStartCountdownEndsAt(roundStartCountdownEndsAtFromPayload(data.roundStartCountdownEndsAt));
      }
      // Keep / seed column category labels during play. Server emits fiveby15-pool /
      // oneby75-pool before game-started; clearing here left only T/O/N/E/S letters.
      // Prefer currentRoundPlaylistNames (same seed PublicDisplay uses) when present.
      const roundNames: string[] = Array.isArray(data?.currentRoundPlaylistNames)
        ? data.currentRoundPlaylistNames.map((n: unknown) => String(n ?? ''))
        : [];
      const trimmedCount = roundNames.filter((n: string) => n.trim()).length;
      if (trimmedCount === 5) {
        setBingoColumnPlaylistNames(roundNames.slice(0, 5));
        setOneBy75PlaylistNames([]);
      } else if (trimmedCount > 0) {
        setOneBy75PlaylistNames(roundNames.filter((n: string) => n.trim()));
        setBingoColumnPlaylistNames([]);
      }
      setGameState((prev) => ({
        ...prev,
        isPlaying: true,
        hasBingo: false,
        ...patternFieldsFromServerPayload(data, prev),
      }));
      setBingoStatus('idle');
      setBingoMessage('');
      // Reset reconnection tracking for new game
      wasReconnectingRef.current = false;
    });

    newSocket.on('room-state', (payload: any) => {
      if (payload && Object.prototype.hasOwnProperty.call(payload, 'roundStartCountdownEndsAt')) {
        const nextEndsAt = roundStartCountdownEndsAtFromPayload(payload.roundStartCountdownEndsAt);
        setRoundStartCountdownEndsAt((prev) => {
          if (nextEndsAt == null && prev != null && prev > Date.now()) return prev;
          return prev === nextEndsAt ? prev : nextEndsAt;
        });
      }
      if (payload?.maxPlayerBingoCards != null) {
        const n = Math.round(Number(payload.maxPlayerBingoCards));
        if (Number.isFinite(n)) setMaxPlayerCards(Math.min(3, Math.max(1, n)));
      }
      try {
        if (payload?.venueBranding !== undefined) {
          setVenueBranding(payload.venueBranding ?? null);
        }
        if (payload?.tipJar !== undefined) {
          setTipJar(normalizePlayerTipJar(payload.tipJar));
        }
        if (typeof payload?.hybridInPersonPlusOnline === 'boolean') {
          setHybridPrizeInPersonOnly(payload.hybridInPersonPlusOnline);
        }
        if (typeof payload?.bingoColumnLetters === 'string' && payload.bingoColumnLetters.length === 5) {
          setBingoColumnLetters(payload.bingoColumnLetters.toUpperCase());
        }
        if (Array.isArray(payload?.mySongRequests)) {
          setMySongRequests(mergeMySongRequests([], payload.mySongRequests));
        }
        if (payload?.maxSongRequestsPerPlayer != null) {
          const cap = Math.round(Number(payload.maxSongRequestsPerPlayer));
          if (Number.isFinite(cap) && cap > 0) setRequestLimit(Math.min(20, Math.max(1, cap)));
        }
        // Intentionally ignore playedSongIds / currentSong — call identity stays off player phones.

        // Pattern meta always comes from the server (prep + live + late join / sync-state).
        // Do not gate on isPlaying — that left phones stuck on the client default ("full_card").
        const hasPatternMeta =
          (typeof payload?.pattern === 'string' && payload.pattern.length > 0) ||
          Array.isArray(payload?.customMask) ||
          payload?.patternComposite != null ||
          payload?.linesRequired != null;
        const nextPlayerCount =
          typeof payload?.playerCount === 'number' ? payload.playerCount : undefined;

        if (hasPatternMeta || nextPlayerCount !== undefined || payload?.isPlaying !== undefined) {
          setGameState((prev) => {
            const patternFields = hasPatternMeta
              ? patternFieldsFromServerPayload(payload, prev)
              : null;
            const nextPlaying =
              payload?.isPlaying !== undefined ? !!payload.isPlaying : prev.isPlaying;
            const mergedPlayerCount =
              nextPlayerCount !== undefined ? nextPlayerCount : prev.playerCount;
            if (
              prev.isPlaying === nextPlaying &&
              prev.playerCount === mergedPlayerCount &&
              (!patternFields ||
                (patternFields.pattern === prev.pattern &&
                  patternFields.customPattern === prev.customPattern &&
                  patternFields.patternComposite === prev.patternComposite &&
                  patternFields.linesRequired === prev.linesRequired &&
                  patternFields.customMatchReverse === !!prev.customMatchReverse &&
                  patternFields.customMatchAllowRotation === !!prev.customMatchAllowRotation &&
                  patternFields.customMatchAllowMirror === !!prev.customMatchAllowMirror &&
                  patternFields.customMatchAnywhere === !!prev.customMatchAnywhere &&
                  patternFields.customPatternName === prev.customPatternName &&
                  ladderSyncKey(patternFields.patternPrizeLadder) ===
                    ladderSyncKey(prev.patternPrizeLadder)))
            ) {
              return prev;
            }
            return {
              ...prev,
              isPlaying: nextPlaying,
              playerCount: mergedPlayerCount,
              ...(patternFields || {}),
            };
          });
        }
      } catch {}
    });

    // Asymmetric clients: never act on now-playing / bump theater (host+projector only).
    newSocket.on('song-playing', () => {});
    newSocket.on('snippet-bumped', () => {});

    newSocket.on('song-alias-updated', (data: { songId: string; title: string; artist: string }) => {
      if (!data?.songId) return;
      patchAllBingoCardsSquares((squares) =>
        patchSquaresWithAlias(squares, data.songId, data.title, data.artist),
      );
    });

    newSocket.on('song-alias-cleared', (data: { songId: string }) => {
      if (!data?.songId) return;
      patchAllBingoCardsSquares((squares) => patchSquaresClearAlias(squares, data.songId));
    });

    // song-playing / call identity is host+display only — never subscribe on player phones.

    newSocket.on('bingo-card-error', (data: any) => {
      console.warn('bingo-card-error');
      if (joinReady && playerName?.trim() && newSocket.connected) {
        newSocket.emit('join-room', buildJoinPayload(playerName.trim()));
      }
    });

    newSocket.on('max-song-requests-per-player-updated', (data: any) => {
      const cap = Math.round(Number(data?.maxRequests));
      if (Number.isFinite(cap) && cap > 0) setRequestLimit(Math.min(20, Math.max(1, cap)));
    });

    newSocket.on('max-player-bingo-cards-updated', (data: any) => {
      if (typeof data?.maxCards === 'number' && data.maxCards > 0) {
        setMaxPlayerCards(Math.min(3, Math.max(1, Math.round(data.maxCards))));
      }
    });

    newSocket.on('bingo-cards', (data: any) => {
      const list = Array.isArray(data?.cards) ? data.cards : [];
      if (typeof data?.maxCards === 'number' && data.maxCards > 0) {
        setMaxPlayerCards(data.maxCards);
      }
      if (!list.length) {
        replaceBingoCards([]);
        return;
      }
      const isNew = data?.isNewCard === true;
      const normalized = list.map((raw: any) => {
        const clean = { ...raw };
        delete clean.isNewCard;
        const base = normalizeCardFreeSpaces(clean as BingoCard)!;
        return isNew ? base : applyStoredMarks(base)!;
      });
      if (isNew) {
        try {
          for (const c of normalized) {
            localStorage.removeItem(marksStorageKey(c));
          }
          localStorage.removeItem(`player_marks_${roomId}`);
        } catch {}
        for (const c of normalized) persistMarks(c);
        replaceBingoCards(normalized, { keepIndex: false });
      } else {
        for (const c of normalized) persistMarks(c);
        replaceBingoCards(normalized, { keepIndex: true });
      }
    });

    newSocket.on('bingo-card', (data: any) => {
      // Prefer bingo-cards when both arrive; still handle legacy single-card emit.
      setBingoCards((prev) => {
        const isExplicitNewCard = data.isNewCard === true;
        const cleanCard = { ...data };
        delete cleanCard.isNewCard;
        const incoming = normalizeCardFreeSpaces(cleanCard as BingoCard);
        if (!incoming) return prev;

        const key = cardKey(incoming);
        const existingIdx = prev.findIndex((c) => cardKey(c) === key);

        if (isExplicitNewCard && prev.length <= 1) {
          try {
            localStorage.removeItem(marksStorageKey(incoming));
            localStorage.removeItem(`player_marks_${roomId}`);
          } catch {}
          persistMarks(incoming);
          setActiveCardIndex(0);
          return [incoming];
        }

        if (existingIdx >= 0) {
          const old = prev[existingIdx];
          const mergedSquares = incoming.squares.map((newSquare) => {
            const oldSquare = old.squares.find((s) => s.position === newSquare.position);
            return {
              ...newSquare,
              marked:
                newSquare.isFreeSpace ||
                newSquare.songId === '__FREE_SPACE__' ||
                oldSquare?.marked ||
                false,
            };
          });
          const merged = applyStoredMarks({ ...incoming, squares: mergedSquares })!;
          persistMarks(merged);
          const next = [...prev];
          next[existingIdx] = merged;
          return next;
        }

        if (prev.length === 0) {
          const withMarks = applyStoredMarks(incoming)!;
          persistMarks(withMarks);
          setActiveCardIndex(0);
          return [withMarks];
        }

        // Unknown single-card update while multi-card active: ignore (bingo-cards is source of truth)
        return prev;
      });
    });

    newSocket.on('mix-finalized', () => {
      // Cards may be available; game has not started yet.
    });

    // Listen for pattern updates
    newSocket.on('hybrid-mode-updated', (data: any) => {
      if (typeof data?.hybridInPersonPlusOnline === 'boolean') {
        setHybridPrizeInPersonOnly(data.hybridInPersonPlusOnline);
      }
    });

    newSocket.on('pattern-updated', (data: any) => {
      setGameState((prev) => ({
        ...prev,
        ...patternFieldsFromServerPayload(data, prev),
      }));
    });

    // Handle bingo validation result (for the caller)
    newSocket.on('bingo-result', (data: any) => {
      if (data.success) {
        setBingoStatus('success');
        setBingoMessage(
          data.hybridUnofficial || data.priorWinUnofficial || data.priorRoundUnofficial
            ? data.message ||
              (data.priorWinUnofficial
                ? 'Pattern complete! (You already won this event — round continues.)'
                : data.priorRoundUnofficial
                  ? 'Pattern complete! (You already won this round — it continues for everyone else.)'
                  : 'Pattern complete! (Online — round continues for in-person prize.)')
            : data.message || 'BINGO! You win!'
        );
        setGameState(prev => ({ ...prev, hasBingo: true }));
        // Play success sound
        playSuccessSound();
        // Vibrate celebration
        vibrate([100, 50, 100, 50, 100]);
        // Clear status after celebration
        setTimeout(() => {
          setBingoStatus('idle');
          setBingoMessage('');
        }, 5000);
      } else {
        setBingoStatus('failed');
        const msg = data.message || data.reason || 'Invalid bingo pattern';
        setBingoMessage(msg);
        if (data.rejected || data.superseded) {
          setGameState((prev) => ({ ...prev, hasBingo: false }));
        }
        // Play error sound
        playErrorSound();
        // Single vibration for failed bingo
        vibrate([200]);
        // Clear status after showing error
        setTimeout(() => {
          setBingoStatus('idle');
          setBingoMessage('');
        }, 3000);
      }
    });

    // Handle bingo verification pending
    newSocket.on('bingo-verification-pending', (data: any) => {
      // Check if this is someone else's bingo call
      if (data.playerId !== newSocket.id) {
        // Play notification sound for other players
        playNotificationSound();
        // Show verification message (not celebration yet)
        setBingoMessage(`🤔 ${data.playerName} called BINGO - awaiting verification...`);
        setTimeout(() => setBingoMessage(''), 5000);
      }
    });

    // Handle confirmed bingo wins
    newSocket.on('bingo-called', (data: any) => {
      if (Array.isArray(data?.patternPrizeLadder) && data.patternPrizeLadder.length >= 2) {
        setGameState((prev) => ({ ...prev, patternPrizeLadder: data.patternPrizeLadder }));
      }
      // Only celebrate if this is a verified/confirmed bingo
      if (data.verified && !data.awaitingVerification) {
        // Check if this is someone else's verified bingo
        if (data.playerId !== newSocket.id) {
          // Play celebration sound for other players
          playNotificationSound();
          // Show celebration message
          setBingoMessage(`🏆 ${data.playerName} WINS BINGO!`);
          setTimeout(() => setBingoMessage(''), 3000);
        }
      }
    });

    newSocket.on('game-ended', () => {
      setRoundStartCountdownEndsAt(null);
      setGameState(prev => ({ ...prev, isPlaying: false }));
    });

    // Option B: phone owns marks — do not let mark-confirmed overwrite local daubs
    // (that inverted FREE / mid-game free-space when server baseline disagreed).
    newSocket.on('mark-confirmed', (_data: any) => {
      /* telemetry ack only */
    });

    newSocket.on('game-restarted', (data: any) => {
      setRoundStartCountdownEndsAt(null);
      // Reset player state
      setGameState(prev => ({
        ...prev,
        isPlaying: false,
        hasBingo: false
      }));
      setBingoStatus('idle');
      setBingoMessage('');

      // clearCard / "New round" → wipe; Restart Round keeps assignments and only clears marks
      const wipeCards =
        data?.clearCard === true ||
        (typeof data?.message === 'string' && data.message.includes('New round starting'));
      if (wipeCards) {
        setBingoCards([]);
        setActiveCardIndex(0);
        try {
          localStorage.removeItem(`player_marks_${roomId}`);
        } catch {}
        setBingoMessage('🔄 New round starting - waiting for new card...');
      } else {
        setBingoCards((prev) => {
          if (!prev.length) return prev;
          try {
            for (const c of prev) localStorage.removeItem(marksStorageKey(c));
            localStorage.removeItem(`player_marks_${roomId}`);
          } catch {}
          return prev.map((card) => {
            const resetCard = {
              ...card,
              squares: card.squares.map((square) => ({
                ...square,
                marked: !!(square.isFreeSpace || square.songId === '__FREE_SPACE__'),
              })),
            };
            persistMarks(resetCard);
            return resetCard;
          });
        });
        setBingoMessage('🔄 Game restarted by host');
      }
      setTimeout(() => setBingoMessage(''), 5000);
    });

    newSocket.on('pattern-complete', (data: any) => {
      if (data?.hasPattern === false) {
        setGameState((prev) => ({ ...prev, hasBingo: false }));
        setBingoMessage('');
        return;
      }
      setGameState((prev) => ({ ...prev, hasBingo: true }));
      setBingoMessage('🎯 BINGO PATTERN READY! Hold button to call it!');
      setTimeout(() => setBingoMessage(''), 5000);
    });

    newSocket.on('game-reset', () => {
      setRoundStartCountdownEndsAt(null);
      setGameState({ isPlaying: false, playerCount: 0, hasBingo: false, pattern: 'line', linesRequired: 1 });
      setBingoCards([]);
      setActiveCardIndex(0);
      // Clear persisted marks
      try {
        localStorage.removeItem(`player_marks_${roomId}`);
      } catch {}
    });

    // Hard refresh from host
    newSocket.on('force-refresh', (_: any) => {
      try {
        localStorage.clear();
      } catch {}
      window.location.reload();
    });

    // Cleanup socket on unmount
    return () => {
      newSocket.close();
    };
  }, [roomId, playerName, inPersonJoin]);

  // No periodic sync-state while playing — that used to pull call IDs every 30s.

  // If name becomes available after initial connect, join the room
  useEffect(() => {
    if (socket && socket.connected && joinReady && playerName && playerName.trim()) {
      try {
        socket.emit('join-room', buildJoinPayload(playerName.trim()));
      } catch {}
    }
  }, [socket, joinReady, playerName, roomId, clientId, inPersonJoin]);

  // Card appearance prefs — do not re-join (that would risk a new bingo card)
  useEffect(() => {
    if (!socket?.connected || !joinReady || !playerName?.trim()) return;
    try {
      const avatar = playerAvatar || readGuestAvatar() || '';
      socket.emit('update-player-preferences', {
        roomId,
        clientId,
        playerPreferences: {
          cardFontPercent,
          cardTheme,
          ...(avatar ? { avatar } : {}),
        },
      });
    } catch {
      /* ignore */
    }
  }, [socket, joinReady, playerName, roomId, clientId, cardFontPercent, cardTheme, playerAvatar]);

  useEffect(() => {
    if (!optionsOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOptionsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [optionsOpen]);

  /**
   * Phone Back while More is open should close the sheet, not leave /player.
   * Push a synthetic history entry on open; consume it on Done/backdrop, or on popstate.
   */
  const moreSheetHistoryPushedRef = useRef(false);
  useEffect(() => {
    if (!optionsOpen) return undefined;
    try {
      window.history.pushState({ tempoPlayerMore: true }, '');
      moreSheetHistoryPushedRef.current = true;
    } catch {
      moreSheetHistoryPushedRef.current = false;
    }
    const onPopState = () => {
      moreSheetHistoryPushedRef.current = false;
      setOptionsOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (moreSheetHistoryPushedRef.current) {
        moreSheetHistoryPushedRef.current = false;
        try {
          window.history.back();
        } catch {
          /* ignore */
        }
      }
    };
  }, [optionsOpen]);

  const cardTextFitSignature = useMemo(() => {
    if (!bingoCard) return '';
    const eventTitle = venueBranding?.eventTitle?.trim() || 'Free space';
    return bingoCard.squares
      .map((square) => {
        const free = square.isFreeSpace || square.songId === '__FREE_SPACE__';
        const vis = youtubeBingoSquareDisplay(square);
        const title = free ? 'FREE' : vis.title;
        const artist = free ? eventTitle : vis.artist;
        return `${square.position}:${title}|${artist}`;
      })
      .join('\n');
  }, [bingoCard?.squares, venueBranding?.eventTitle]);

  /** Same-card duplicate titles — force artist visible even in compact title-only mode. */
  const titleCollisionPositions = useMemo(
    () => playerCardTitleCollisionPositions(bingoCard?.squares),
    [bingoCard?.squares],
  );

  /** True after the first successful fit for the current card content — refits must not blank the grid. */
  const cardTextFitEverReadyRef = useRef(false);
  /**
   * Multi-card: each card used to fit independently (card 2 with shorter titles looked larger).
   * Store each card's unconstrained best scales; apply the min across measured cards so swipe
   * keeps title/artist size consistent.
   */
  const multiCardTextScalesRef = useRef<Map<string, { title: number; artist: number }>>(new Map());
  const multiCardDealKeyRef = useRef('');

  const multiCardDealKey = useMemo(
    () =>
      bingoCards
        .map((c) => String(c.cardId || c.id || ''))
        .filter(Boolean)
        .join('|'),
    [bingoCards],
  );

  useLayoutEffect(() => {
    cardTextFitEverReadyRef.current = false;
    setCardTextFitReady(false);
  }, [cardTextFitSignature]);

  useLayoutEffect(() => {
    if (multiCardDealKeyRef.current === multiCardDealKey) return;
    multiCardDealKeyRef.current = multiCardDealKey;
    multiCardTextScalesRef.current.clear();
  }, [multiCardDealKey]);

  useLayoutEffect(() => {
    if (!bingoCard || !cardGridEl) {
      setCardTextFitReady(false);
      return undefined;
    }

    const gridEl = cardGridEl;
    let frame = 0;
    let cancelled = false;
    let fitGeneration = 0;
    let measuring = false;
    let pendingRefit = false;
    let resizeObserver: ResizeObserver | null = null;

    /** Title leads. Artist uses its own scale (not × titleScale); hierarchy enforced after fit. */
    const titleOnlyCells = !showArtists;
    // Ceiling must be high enough that large desktop cells (wide pane) can fill;
    // CSS --player-v2-*-size maxes already keep phones from blowing up.
    const TITLE_SCALE_MAX = titleOnlyCells ? 1.22 : 1.42;
    const TITLE_SCALE_PREFERRED_MIN = titleOnlyCells ? 0.7 : 0.88;
    const TITLE_SCALE_ABSOLUTE_MIN = titleOnlyCells ? 0.5 : 0.64;
    const ARTIST_PROBE_SCALE = 0.9;
    const ARTIST_SCALE_MIN = titleOnlyCells ? 0.78 : 0.84;
    const ARTIST_SCALE_MAX = 1;
    const ARTIST_SCALE_FLOOR = titleOnlyCells ? 0.8 : 0.86;
    const ARTIST_MAX_TITLE_RATIO = 0.76;

    const getLineCount = (el: HTMLElement) => {
      const computed = window.getComputedStyle(el);
      const lineHeight = Number.parseFloat(computed.lineHeight || '0');
      if (!Number.isFinite(lineHeight) || lineHeight <= 0) return 1;
      return Math.max(1, Math.round(el.getBoundingClientRect().height / lineHeight));
    };
    const getWordCount = (text: string) => {
      const normalized = text.trim();
      return normalized ? normalized.split(/\s+/).length : 0;
    };
    const getLongestWordLength = (text: string) => {
      const words: string[] = text.match(/[A-Za-z]+/g) ?? [];
      return words.reduce((max: number, word: string) => Math.max(max, word.length), 0);
    };
    const derivePreferredTitleMaxLines = (text: string) => {
      const charCount = text.length;
      const wordCount = getWordCount(text);
      const longestWord = getLongestWordLength(text);
      if (titleOnlyCells) {
        if (wordCount <= 2 && charCount <= 14 && longestWord < 8) return 2;
        if (wordCount >= 5 || charCount >= 28 || longestWord >= 11) return 4;
        return 3;
      }
      if (wordCount <= 2 && charCount <= 14 && longestWord < 8) return 2;
      if (wordCount >= 5 || charCount >= 24 || longestWord >= 11) return 4;
      return 3;
    };
    const derivePreferredArtistMaxLines = (text: string, forceArtist: boolean) => {
      if ((titleOnlyCells && !forceArtist) || !text.trim()) return 0;
      const charCount = text.length;
      const wordCount = getWordCount(text);
      const longestWord = getLongestWordLength(text);
      if (wordCount <= 2 && charCount <= 16 && longestWord < 10) return 1;
      return 2;
    };

    const fitCardText = () => {
      if (measuring) {
        pendingRefit = true;
        return;
      }
      const gen = ++fitGeneration;
      const squareEls = Array.from(gridEl.querySelectorAll<HTMLElement>('.bingo-square'));
      if (squareEls.length === 0) {
        if (!cancelled) setCardTextFitReady(true);
        return;
      }

      // Measure at 100% user scale — cardFontPercent stays React-owned (no save/restore on the CSS var).
      const playerContainer = gridEl.closest<HTMLElement>('.player-container');
      measuring = true;
      if (playerContainer) {
        playerContainer.setAttribute('data-fit-measuring', '1');
        // After the first successful fit, hide the grid only for the measure tick so
        // --player-card-font-scale:1 does not flash oversized text on every song sync.
        if (cardTextFitEverReadyRef.current) {
          playerContainer.setAttribute('data-fit-silent', '1');
        }
        void playerContainer.offsetHeight;
      }

      type SquareCtx = {
        el: HTMLElement;
        contentEl: HTMLElement;
        titleEl: HTMLElement;
        artistEl: HTMLElement;
        titleMaxLines: number;
        artistMaxLines: number;
        forceArtist: boolean;
      };

      const contexts: SquareCtx[] = [];
      for (const squareEl of squareEls) {
        const contentEl = squareEl.querySelector<HTMLElement>('.square-content');
        const titleEl = squareEl.querySelector<HTMLElement>('.player-square-title');
        const artistEl = squareEl.querySelector<HTMLElement>('.player-square-artist');
        if (!contentEl || !titleEl || !artistEl) continue;
        const titleText = stripSoftHyphens(titleEl.textContent || '').trim();
        const artistText = stripSoftHyphens(artistEl.textContent || '').trim();
        const forceArtist = squareEl.classList.contains('bingo-square--title-collision');
        contexts.push({
          el: squareEl,
          contentEl,
          titleEl,
          artistEl,
          titleMaxLines: derivePreferredTitleMaxLines(titleText),
          artistMaxLines: derivePreferredArtistMaxLines(artistText, forceArtist),
          forceArtist,
        });
      }

      const setScales = (ctx: SquareCtx, titleScale: number, artistScale: number) => {
        ctx.el.style.setProperty('--player-cell-title-scale', titleScale.toFixed(4));
        ctx.el.style.setProperty('--player-cell-artist-scale', artistScale.toFixed(4));
      };

      const fitsAtScales = (
        ctx: SquareCtx,
        titleScale: number,
        artistScale: number,
        titleMaxLines: number,
        artistMaxLines: number,
      ) => {
        setScales(ctx, titleScale, artistScale);
        if (ctx.contentEl.scrollHeight > ctx.contentEl.clientHeight + 1) return false;
        if (ctx.titleEl.scrollWidth > ctx.titleEl.clientWidth + 1) return false;
        if (titleMaxLines > 0 && getLineCount(ctx.titleEl) > titleMaxLines) return false;
        if (artistMaxLines === 0 || !ctx.artistEl.textContent?.trim()) {
          return true;
        }
        if (ctx.artistEl.scrollWidth > ctx.artistEl.clientWidth + 1) return false;
        return getLineCount(ctx.artistEl) <= artistMaxLines;
      };

      const findMaxTitleScale = (ctx: SquareCtx) => {
        let titleLow = TITLE_SCALE_ABSOLUTE_MIN;
        let titleHigh = TITLE_SCALE_MAX;
        const fits = (titleScale: number) =>
          fitsAtScales(ctx, titleScale, ARTIST_PROBE_SCALE, ctx.titleMaxLines, ctx.artistMaxLines);

        if (!fits(titleLow)) return TITLE_SCALE_ABSOLUTE_MIN;

        if (!fits(titleHigh)) {
          for (let i = 0; i < 10; i += 1) {
            const mid = (titleLow + titleHigh) / 2;
            if (fits(mid)) {
              titleLow = mid;
            } else {
              titleHigh = mid;
            }
          }
          return titleLow;
        }

        return TITLE_SCALE_MAX;
      };

      const perSquareTitleScales = contexts.map((ctx) => findMaxTitleScale(ctx));
      let uniformTitleScale = Math.min(...perSquareTitleScales, TITLE_SCALE_MAX);
      uniformTitleScale = Math.max(uniformTitleScale, TITLE_SCALE_PREFERRED_MIN);

      const allFitAtTitle = (titleScale: number) =>
        contexts.every((ctx) =>
          fitsAtScales(ctx, titleScale, ARTIST_PROBE_SCALE, ctx.titleMaxLines, ctx.artistMaxLines),
        );

      if (!allFitAtTitle(uniformTitleScale)) {
        uniformTitleScale = Math.max(Math.min(...perSquareTitleScales), TITLE_SCALE_ABSOLUTE_MIN);
      }

      for (const ctx of contexts) {
        setScales(ctx, uniformTitleScale, ARTIST_PROBE_SCALE);
      }

      const artistFitContexts =
        titleOnlyCells ? contexts.filter((ctx) => ctx.forceArtist) : contexts;

      let cardArtistScale = ARTIST_SCALE_FLOOR;
      if (artistFitContexts.length > 0) {
        const findMaxArtistScale = (ctx: SquareCtx) => {
          if (ctx.artistMaxLines === 0 || !ctx.artistEl.textContent?.trim()) {
            return ARTIST_SCALE_FLOOR;
          }
          let artistLow = ARTIST_SCALE_MIN;
          let artistHigh = ARTIST_SCALE_MAX;
          const fits = (artistScale: number) =>
            fitsAtScales(ctx, uniformTitleScale, artistScale, ctx.titleMaxLines, ctx.artistMaxLines);

          if (!fits(artistLow)) return artistLow;
          if (fits(artistHigh)) return artistHigh;

          for (let i = 0; i < 8; i += 1) {
            const mid = (artistLow + artistHigh) / 2;
            if (fits(mid)) {
              artistLow = mid;
            } else {
              artistHigh = mid;
            }
          }
          return artistLow;
        };

        const perSquareArtistScales = artistFitContexts.map((ctx) => findMaxArtistScale(ctx));
        const sortedArtistScales = [...perSquareArtistScales].sort((a, b) => a - b);
        const percentileIndex = Math.min(
          sortedArtistScales.length - 1,
          Math.floor(sortedArtistScales.length * 0.32),
        );
        let uniformArtistScale = sortedArtistScales[percentileIndex] ?? ARTIST_SCALE_FLOOR;
        uniformArtistScale = Math.max(uniformArtistScale, ARTIST_SCALE_FLOOR);
        uniformArtistScale = Math.min(uniformArtistScale, ARTIST_SCALE_MAX);

        const fitsAllAtArtistScale = (artistScale: number) =>
          artistFitContexts.every((ctx) =>
            fitsAtScales(ctx, uniformTitleScale, artistScale, ctx.titleMaxLines, ctx.artistMaxLines),
          );

        const respectsTitleHierarchy = (artistScale: number) => {
          for (const ctx of artistFitContexts) {
            setScales(ctx, uniformTitleScale, artistScale);
            const titlePx = Number.parseFloat(window.getComputedStyle(ctx.titleEl).fontSize || '0');
            const artistPx = Number.parseFloat(window.getComputedStyle(ctx.artistEl).fontSize || '0');
            if (titlePx > 0 && artistPx > titlePx * ARTIST_MAX_TITLE_RATIO) return false;
          }
          return true;
        };

        while (
          uniformArtistScale > ARTIST_SCALE_MIN + 0.008
          && (!fitsAllAtArtistScale(uniformArtistScale) || !respectsTitleHierarchy(uniformArtistScale))
        ) {
          uniformArtistScale -= 0.02;
        }
        uniformArtistScale = Math.max(uniformArtistScale, ARTIST_SCALE_MIN);
        cardArtistScale = uniformArtistScale;

        for (const ctx of artistFitContexts) {
          setScales(ctx, uniformTitleScale, uniformArtistScale);
        }
      } else {
        for (const ctx of contexts) {
          setScales(ctx, uniformTitleScale, ARTIST_SCALE_FLOOR);
        }
      }

      // Multi-card: apply the strictest title/artist scales measured across held cards.
      if (bingoCards.length > 1 && bingoCard) {
        const cardKey = String(bingoCard.cardId || bingoCard.id || activeCardIndex);
        multiCardTextScalesRef.current.set(cardKey, {
          title: uniformTitleScale,
          artist: cardArtistScale,
        });
        let sharedTitle = uniformTitleScale;
        let sharedArtist = cardArtistScale;
        Array.from(multiCardTextScalesRef.current.values()).forEach((s) => {
          sharedTitle = Math.min(sharedTitle, s.title);
          sharedArtist = Math.min(sharedArtist, s.artist);
        });
        for (const ctx of contexts) {
          setScales(ctx, sharedTitle, sharedArtist);
        }
      }

      if (playerContainer) {
        playerContainer.removeAttribute('data-fit-measuring');
        playerContainer.removeAttribute('data-fit-silent');
      }
      measuring = false;

      if (cancelled || gen !== fitGeneration) return;
      cardTextFitEverReadyRef.current = true;
      setCardTextFitReady(true);
      if (pendingRefit) {
        pendingRefit = false;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fitCardText);
      }
    };

    frame = requestAnimationFrame(fitCardText);

    resizeObserver = new ResizeObserver(() => {
      if (cancelled || measuring) return;
      cancelAnimationFrame(frame);
      // Silent refit — do not flip to fit-pending (that blanks every cell on song/sync layout noise).
      frame = requestAnimationFrame(fitCardText);
    });
    resizeObserver.observe(gridEl);

    const fontsReady = (document as Document & { fonts?: FontFaceSet }).fonts?.ready;
    fontsReady
      ?.then(() => {
        if (cancelled || measuring) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fitCardText);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      const container = gridEl.closest<HTMLElement>('.player-container');
      container?.removeAttribute('data-fit-measuring');
      container?.removeAttribute('data-fit-silent');
    };
  }, [
    cardTextFitSignature,
    compactCardCells,
    showArtists,
    cardGridEl,
    titleCollisionPositions,
    bingoCards.length,
    bingoCard,
    activeCardIndex,
  ]);

  // Keep screen awake during game using Wake Lock API
  useEffect(() => {
    let wakeLock: any = null;
    const requestWakeLock = async () => {
      try {
        // @ts-ignore
        if ('wakeLock' in navigator && (navigator as any).wakeLock?.request) {
          // @ts-ignore
          wakeLock = await (navigator as any).wakeLock.request('screen');
        }
      } catch (_e) {
        // ignore failures silently
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !wakeLock) requestWakeLock();
    };
    requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      try { if (wakeLock && wakeLock.release) wakeLock.release(); } catch {}
    };
  }, []);

  const drainMarkSquareTelemetry = () => {
    markSquareFlushTimerRef.current = null;
    if (!socket) {
      markSquareQueueRef.current = [];
      return;
    }
    const payload = markSquareQueueRef.current.shift();
    if (!payload) return;
    socket.emit('mark-square', payload);
    if (markSquareQueueRef.current.length > 0) {
      markSquareFlushTimerRef.current = setTimeout(drainMarkSquareTelemetry, 280);
    }
  };

  const enqueueMarkSquareTelemetry = (payload: {
    roomId: string;
    songId: string;
    position: string;
    cardId: string | undefined;
    marked: boolean;
  }) => {
    // Coalesce same square: host should see the latest desired state, not a toggle train.
    const q = markSquareQueueRef.current;
    const idx = q.findIndex(
      (p) =>
        p.position === payload.position &&
        (p.cardId || '') === (payload.cardId || '') &&
        p.roomId === payload.roomId,
    );
    if (idx >= 0) q[idx] = payload;
    else q.push(payload);
    // Delay first flush so rapid taps coalesce and the UI paint isn't fighting a socket emit.
    if (!markSquareFlushTimerRef.current) {
      markSquareFlushTimerRef.current = setTimeout(drainMarkSquareTelemetry, 120);
    }
  };

  const markSquare = (position: string) => {
    if (!bingoCard || !socket || !roomId) return;

    const square = bingoCard.squares.find((s) => s.position === position);
    if (!square) return;
    // FREE is always marked and not player-toggleable.
    if (isPlayerFreeSpaceSquare(square)) return;

    const songId = square.songId;
    const nextMarked = !square.marked;

    // Phone owns marks (Option B). Local toggle + persist first; mark-square sends absolute marked for host.
    // Same songId on other cards this round gets the same marked state (multi-card convenience).
    setBingoCards((prev) => {
      if (!prev.length) return prev;
      return prev.map((card) => {
        let changed = false;
        const updatedSquares = card.squares.map((sq) => {
          if (isPlayerFreeSpaceSquare(sq)) {
            if (!sq.marked) changed = true;
            return { ...sq, marked: true };
          }
          if (!songId || sq.songId !== songId) return sq;
          if (!!sq.marked === nextMarked) return sq;
          changed = true;
          return { ...sq, marked: nextMarked };
        });
        if (!changed) return card;
        const updatedCard = { ...card, squares: updatedSquares };
        persistMarks(updatedCard);
        return updatedCard;
      });
    });

    if (songId) {
      // Telemetry for every mirrored square (active + other cards).
      for (const card of bingoCards) {
        for (const sq of card.squares) {
          if (isPlayerFreeSpaceSquare(sq)) continue;
          if (sq.songId !== songId) continue;
          enqueueMarkSquareTelemetry({
            roomId,
            songId,
            position: sq.position,
            cardId: card.cardId || card.id,
            marked: nextMarked,
          });
        }
      }
      enqueueMarkSquareTelemetry({
        roomId,
        songId,
        position,
        cardId: bingoCard.cardId || bingoCard.id,
        marked: nextMarked,
      });
    }

    if (navigator.vibrate) navigator.vibrate(10);
  };

  // Long-press (touch): full title + artist when artists are hidden. No mouse hover — it
  // duplicated artists already on the card and covered HOLD TO CALL BINGO.
  const squareTooltipContent = (square: BingoSquare) => {
    const free = isPlayerFreeSpaceSquare(square);
    const vis = youtubeBingoSquareDisplay(square);
    const eventTitle = venueBranding?.eventTitle?.trim();
    return {
      isFreeSpace: free,
      title: free ? (eventTitle || 'Free space') : vis.title,
      artist: free ? '' : vis.artist,
    };
  };

  const showSquareTooltip = (square: BingoSquare) => {
    setLongPressTooltip(squareTooltipContent(square));
  };

  const clearLongPressTimer = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const dismissSquareTooltip = () => {
    setLongPressTooltip(null);
  };

  const handleSquarePointerLeave = (e: React.PointerEvent) => {
    clearLongPressTimer();
    if (e.pointerType === 'mouse') return;
    dismissSquareTooltip();
  };

  const handleSquarePointerUp = (e: React.PointerEvent) => {
    clearLongPressTimer();
    if (e.pointerType === 'mouse') return;
    dismissSquareTooltip();
  };

  const handlePointerDown = (square: BingoSquare, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    if (e.pointerType === 'pen') {
      e.preventDefault();
    }
    clearLongPressTimer();
    longPressTimer.current = window.setTimeout(() => {
      showSquareTooltip(square);
      suppressNextClickRef.current = true;
      try {
        if (navigator.vibrate) navigator.vibrate(12);
      } catch {}
    }, 350);
  };

  const handleSquareClick = (position: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    markSquare(position);
  };

  const vibrate = (pattern: number | number[]) => {
    if (navigator.vibrate) navigator.vibrate(pattern);
  };

  // Audio feedback functions
  const playSuccessSound = () => {
    try {
      // Create success sound using Web Audio API
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      // Happy celebration chord progression
      const playNote = (freq: number, startTime: number, duration: number) => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.connect(gain);
        gain.connect(audioContext.destination);
        
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.2, startTime);
        gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
        
        osc.start(startTime);
        osc.stop(startTime + duration);
      };
      
      const now = audioContext.currentTime;
      // Play celebratory chord progression
      playNote(523.25, now, 0.3);     // C5
      playNote(659.25, now + 0.1, 0.3); // E5
      playNote(783.99, now + 0.2, 0.4); // G5
      playNote(1046.5, now + 0.3, 0.5); // C6
    } catch (error) {
    }
  };

  const playErrorSound = () => {
    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      
      // Error sound - descending tone
      const now = audioContext.currentTime;
      oscillator.frequency.setValueAtTime(400, now);
      oscillator.frequency.exponentialRampToValueAtTime(200, now + 0.3);
      
      gainNode.gain.setValueAtTime(0.3, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
      
      oscillator.start(now);
      oscillator.stop(now + 0.3);
    } catch (error) {
    }
  };

  const playNotificationSound = () => {
    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      // Gentle notification - two soft tones
      const playNote = (freq: number, startTime: number, duration: number) => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.connect(gain);
        gain.connect(audioContext.destination);
        
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.15, startTime);
        gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
        
        osc.start(startTime);
        osc.stop(startTime + duration);
      };
      
      const now = audioContext.currentTime;
      playNote(659.25, now, 0.2);       // E5
      playNote(783.99, now + 0.15, 0.2); // G5
    } catch (error) {
    }
  };

  const showIncompletePatternPopup = () => {
    setBingoStatus('failed');
    setBingoMessage(
      ladderIsActiveClient(gameState.patternPrizeLadder)
        ? "You haven't completed an open prize pattern yet"
        : "You haven't completed the winning pattern yet",
    );
    window.setTimeout(() => {
      setBingoStatus('idle');
      setBingoMessage('');
    }, 3200);
  };

  const startBingoHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const cardNow = bingoCardRef.current;
    if (!cardNow || !cardMatchesPlayablePattern(cardNow)) {
      showIncompletePatternPopup();
      return;
    }
    bingoHoldSubmittedRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      bingoHoldPointerIdRef.current = e.pointerId;
    } catch {
      /* ignore */
    }

    if (bingoHoldTimer.current) window.clearTimeout(bingoHoldTimer.current);
    if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current as any);
    holdStartRef.current = performance.now();
    setHoldProgress(0);
    setBingoHolding(true);
    const tick = (now: number) => {
      if (!holdStartRef.current) return;
      const elapsed = now - holdStartRef.current;
      const p = Math.min(1, elapsed / 1000);
      setHoldProgress(p);
      if (p >= 1) {
        if (socket && !bingoHoldSubmittedRef.current) {
          const card = bingoCardRef.current;
          if (!card || !cardMatchesPlayablePattern(card)) {
            bingoHoldSubmittedRef.current = true;
            showIncompletePatternPopup();
            setBingoHolding(false);
            holdStartRef.current = null;
            holdRafRef.current = null;
            return;
          }
          bingoHoldSubmittedRef.current = true;
          setBingoStatus('checking');
          setBingoMessage('Checking your bingo...');
          const markedPositions = (card.squares || [])
            .filter((s) => s.marked)
            .map((s) => s.position);
          // Drain pending mark telemetry before claim so host live card is close.
          if (markSquareFlushTimerRef.current) {
            clearTimeout(markSquareFlushTimerRef.current);
            markSquareFlushTimerRef.current = null;
          }
          while (markSquareQueueRef.current.length && socket) {
            socket.emit('mark-square', markSquareQueueRef.current.shift());
          }
          socket.emit('player-bingo', {
            roomId,
            cardId: card.cardId || card.id,
            markedPositions,
          });
        }
        setBingoHolding(false);
        holdStartRef.current = null;
        holdRafRef.current = null;
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick) as any;
    };
    holdRafRef.current = requestAnimationFrame(tick) as any;
  };

  const cancelBingoHold = (e?: React.PointerEvent<HTMLButtonElement>) => {
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
      if (bingoHoldPointerIdRef.current === e.pointerId) {
        bingoHoldPointerIdRef.current = null;
      }
    }
    if (bingoHoldTimer.current) { window.clearTimeout(bingoHoldTimer.current); bingoHoldTimer.current = null; }
    if (holdRafRef.current) { cancelAnimationFrame(holdRafRef.current as any); holdRafRef.current = null; }
    holdStartRef.current = null;
    setHoldProgress(0);
    setBingoHolding(false);
  };

  // Auto-detect bingo when card, pattern, or played songs change
  useEffect(() => {
    if (bingoCard && (gameState.pattern || ladderIsActiveClient(gameState.patternPrizeLadder))) {
      // Use visual pattern check for button enablement (allows calls even with invalid marks)
      const hasVisualPattern = cardMatchesPlayablePattern(bingoCard);
      setHasValidBingo(hasVisualPattern);
      
      // Update game state hasBingo for UI consistency
      if (hasVisualPattern !== gameState.hasBingo) {
        setGameState(prev => ({ ...prev, hasBingo: hasVisualPattern }));
      }
    }
  }, [
    bingoCard,
    gameState.pattern,
    gameState.customPattern,
    gameState.patternComposite,
    gameState.linesRequired,
    gameState.customMatchReverse,
    gameState.customMatchAllowRotation,
    gameState.customMatchAllowMirror,
    gameState.customMatchAnywhere,
    gameState.patternPrizeLadder,
  ]);

  // Check if a visual pattern is complete (only checks if squares are marked, not if songs played)
  const checkVisualPattern = (card: BingoCard, stage?: PatternPrizeStage): boolean => {
    if (!stage && ladderIsActiveClient(gameState.patternPrizeLadder)) {
      const open = openPrizeStages(gameState.patternPrizeLadder);
      if (open.some((openStage) => checkVisualPattern(card, openStage))) return true;
      const ladderHasCustom = (gameState.patternPrizeLadder || []).some(
        (openStage) => openStage && canonicalStagePattern(openStage.pattern) === 'custom',
      );
      const shapeBesideLadder =
        (gameState.pattern === 'custom' || gameState.pattern === 'composite') && !ladderHasCustom;
      if (!shapeBesideLadder) return false;
    }
    const pattern = stage ? canonicalStagePattern(stage.pattern) : gameState.pattern;
    const linesNeed = stage
      ? normalizeLinesRequired(stage.linesRequired ?? 1)
      : normalizeLinesRequired(gameState.linesRequired ?? 1);
    const stageMask = stage ? stageMaskPositions(stage.customMask) : [];
    const borrowRoomShape = !!stage && pattern === 'custom' && stageMask.length === 0;
    const customPositions = stage
      ? borrowRoomShape
        ? gameState.customPattern
        : stageMask
      : gameState.customPattern;
    const customOpts = stage && !borrowRoomShape
      ? {
          matchReverse: !!stage.customMatchReverse,
          matchAllowRotation: !!stage.customMatchAllowRotation,
          matchAllowMirror: !!stage.customMatchAllowMirror,
          matchAnywhere: !!stage.customMatchAnywhere,
        }
      : {
          matchReverse: gameState.customMatchReverse,
          matchAllowRotation: gameState.customMatchAllowRotation,
          matchAllowMirror: gameState.customMatchAllowMirror,
          matchAnywhere: gameState.customMatchAnywhere,
        };
    
    // Helper function to check if a square is marked (visual check only).
    const isSquareMarked = (square: BingoSquare): boolean => {
      if (!square) return false;
      if (isPlayerFreeSpaceSquare(square)) return true;
      return square.marked === true;
    };
    
    // Full card / blackout — real 5×5 grid, then every cell marked (fail closed if card is truncated/duplicate)
    if (pattern === 'full_card' || pattern === 'blackout') {
      if (!validateBingoCardGrid(card)) return false;
      return STANDARD_BINGO_POSITIONS.every((pos) => {
        const square = card.squares.find((s) => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }

    if (pattern === 'composite' && gameState.patternComposite) {
      return evaluateCompositeVisual(card, gameState.patternComposite);
    }
    
    // Four corners pattern - all 4 corners must be marked
    if (pattern === 'four_corners') {
      const corners = ['0-0', '0-4', '4-0', '4-4'];
      return corners.every(pos => {
        const square = card.squares.find(s => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }
    
    // X pattern - both diagonals must be marked
    if (pattern === 'x') {
      let diag1Complete = true;
      let diag2Complete = true;
      for (let i = 0; i < 5; i++) {
        const square1 = card.squares.find(s => s.position === `${i}-${i}`);
        const square2 = card.squares.find(s => s.position === `${i}-${4-i}`);
        
        if (!square1 || !isSquareMarked(square1)) diag1Complete = false;
        if (!square2 || !isSquareMarked(square2)) diag2Complete = false;
      }
      return diag1Complete && diag2Complete;
    }
    
    // T pattern - top row + middle column must be marked
    if (pattern === 't') {
      const tPositions = ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'];
      return tPositions.every(pos => {
        const square = card.squares.find(s => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }
    
    // L pattern - left column + bottom row must be marked
    if (pattern === 'l') {
      const lPositions = ['0-0', '1-0', '2-0', '3-0', '4-0', '4-1', '4-2', '4-3', '4-4'];
      return lPositions.every(pos => {
        const square = card.squares.find(s => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }
    
    // U pattern - left column + right column + bottom row must be marked
    if (pattern === 'u') {
      const uPositions = ['0-0', '1-0', '2-0', '3-0', '4-0', '0-4', '1-4', '2-4', '3-4', '4-4', '4-1', '4-2', '4-3'];
      return uPositions.every(pos => {
        const square = card.squares.find(s => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }
    
    // Plus pattern - middle row + middle column must be marked
    if (pattern === 'plus') {
      const plusPositions = ['2-0', '2-1', '2-2', '2-3', '2-4', '0-2', '1-2', '3-2', '4-2'];
      return plusPositions.every(pos => {
        const square = card.squares.find(s => s.position === pos);
        return square ? isSquareMarked(square) : false;
      });
    }
    
    // Line pattern — host sets how many complete lines are required
    if (pattern === 'line') {
      return countCompletedLinesVisual(card) >= linesNeed;
    }

    // Custom pattern — optional reverse / rotations / mirrors when matching
    if (pattern === 'custom' && customPositions?.length) {
      return evaluateCustomPatternVisual(card, customPositions, customOpts);
    }

    return false;
  };

  const cardMatchesPlayablePattern = (card: BingoCard): boolean => checkVisualPattern(card);

  // Helper function to determine if a square should be highlighted based on pattern
  const isPatternSquare = (position: string): boolean => {
    const openStages = openPrizeStages(gameState.patternPrizeLadder);
    if (openStages.length > 0) {
      if (openStages.some((stage) => prizeStageHighlightsPosition(position, stage))) return true;
      if (gameState.pattern === 'custom' && gameState.customPattern?.length) {
        return customMaskHighlightPositions(gameState.customPattern, {
          matchReverse: gameState.customMatchReverse,
          matchAllowRotation: gameState.customMatchAllowRotation,
          matchAllowMirror: gameState.customMatchAllowMirror,
          matchAnywhere: gameState.customMatchAnywhere,
        }).includes(position);
      }
      return false;
    }
    const pattern = gameState.pattern;

    if (pattern === 'composite' && gameState.patternComposite) {
      return unionCompositeHighlightPositions(gameState.patternComposite).includes(position);
    }

    // Line / blackout: don't wash the whole card — the pattern chip shows the goal.
    if (pattern === 'line' || pattern === 'full_card' || pattern === 'blackout') {
      return false;
    }

    if (pattern === 'custom' && gameState.customPattern?.length) {
      return customMaskHighlightPositions(gameState.customPattern, {
        matchReverse: gameState.customMatchReverse,
        matchAllowRotation: gameState.customMatchAllowRotation,
        matchAllowMirror: gameState.customMatchAllowMirror,
        matchAnywhere: gameState.customMatchAnywhere,
      }).includes(position);
    }
    
    if (pattern === 'four_corners') {
      return ['0-0', '0-4', '4-0', '4-4'].includes(position);
    }
    
    if (pattern === 'x') {
      const [row, col] = position.split('-').map(Number);
      return row === col || row + col === 4; // Diagonal positions
    }
    
    if (pattern === 't') {
      const tPositions = ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'];
      return tPositions.includes(position);
    }
    
    if (pattern === 'l') {
      const lPositions = ['0-0', '1-0', '2-0', '3-0', '4-0', '4-1', '4-2', '4-3', '4-4'];
      return lPositions.includes(position);
    }
    
    if (pattern === 'u') {
      const uPositions = ['0-0', '1-0', '2-0', '3-0', '4-0', '0-4', '1-4', '2-4', '3-4', '4-4', '4-1', '4-2', '4-3'];
      return uPositions.includes(position);
    }
    
    if (pattern === 'plus') {
      const plusPositions = ['2-0', '2-1', '2-2', '2-3', '2-4', '0-2', '1-2', '3-2', '4-2'];
      return plusPositions.includes(position);
    }
    
    return false;
  };

  const connectionStatusLabel =
    connectionStatus === 'connected'
      ? 'Live sync'
      : connectionStatus === 'reconnecting'
        ? reconnectAttempts > 1
          ? `Reconnecting ${reconnectAttempts}`
          : 'Reconnecting'
        : 'Offline';
  const connectionStatusTone =
    connectionStatus === 'connected'
      ? 'connected'
      : connectionStatus === 'reconnecting'
        ? 'reconnecting'
        : 'disconnected';
  const patternLabelMap: Record<string, string> = {
    line: `${normalizeLinesRequired(gameState.linesRequired ?? 1)} line`,
    full_card: 'Blackout',
    blackout: 'Blackout',
    four_corners: '4 corners',
    x: 'X pattern',
    t: 'T pattern',
    l: 'L pattern',
    u: 'U pattern',
    plus: '+ pattern',
    custom: 'Custom pattern',
    composite: 'Combo pattern',
  };
  const ladderActive = ladderIsActiveClient(gameState.patternPrizeLadder);
  const showRoundPatternHint =
    !!gameState.pattern &&
    (!ladderActive || gameState.pattern === 'custom' || gameState.pattern === 'composite');
  const currentPatternLabel = patternLabelMap[gameState.pattern] || 'Pattern live';

  const renderBingoCard = () => {
    const singleOneBy75Playlist =
      oneBy75PlaylistNames.length === 1
        ? stripGotPlaylistPrefix(oneBy75PlaylistNames[0])
        : oneBy75PlaylistNames.length > 1
          ? oneBy75PlaylistNames.map(stripGotPlaylistPrefix).filter(Boolean).join(' · ')
          : '';

    const headerLetters =
      bingoColumnLetters.length === 5 ? bingoColumnLetters.split('') : ['B', 'I', 'N', 'G', 'O'];
    const headerCells = headerLetters.map((letter, colIdx) => {
      const raw = bingoColumnPlaylistNames[colIdx] || '';
      const playlistLabel = stripGotPlaylistPrefix(raw);
      return (
        <div
          key={`${letter}-${colIdx}`}
          className={`bingo-column-headers__cell${playlistLabel ? ' bingo-column-headers__cell--named' : ''}`}
        >
          <span className="bingo-column-headers__letter">{letter}</span>
          {playlistLabel ? (
            <span className="bingo-column-headers__playlist" title={playlistLabel}>
              {playlistLabel}
            </span>
          ) : null}
        </div>
      );
    });

    if (!bingoCard) {
      return (
        <div className="bingo-card bingo-card--empty bingo-card--fit-ready" aria-busy="true">
          {singleOneBy75Playlist ? (
            <div
              className={`bingo-card-playlist-title${oneBy75PlaylistNames.length > 1 ? ' bingo-card-playlist-title--blend' : ''}`}
              title={singleOneBy75Playlist}
            >
              {singleOneBy75Playlist}
            </div>
          ) : null}
          <div className="bingo-column-headers" aria-hidden="true">
            {headerCells}
          </div>
          <div className="bingo-card-grid bingo-card-grid--placeholder" aria-hidden="true">
            {Array.from({ length: 25 }, (_value, index) => (
              <div key={`placeholder-${index}`} className="bingo-square bingo-square--placeholder" />
            ))}
          </div>
          <div className="bingo-card-empty-note">Waiting for host to start the game...</div>
        </div>
      );
    }

    return (
      <div
        className={`bingo-card ${cardTextFitReady ? 'bingo-card--fit-ready' : 'bingo-card--fit-pending'}`}
        aria-busy={!cardTextFitReady}
      >
        {singleOneBy75Playlist ? (
          <div
            className={`bingo-card-playlist-title${oneBy75PlaylistNames.length > 1 ? ' bingo-card-playlist-title--blend' : ''}`}
            title={singleOneBy75Playlist}
          >
            {singleOneBy75Playlist}
          </div>
        ) : null}
        <div className="bingo-column-headers" aria-hidden="true">
          {headerCells}
        </div>
        <div ref={bindCardGridRef} className="bingo-card-grid">
          {bingoCard.squares.map((square) => (
            <motion.div
              key={square.position}
              className={`bingo-square ${square.marked ? 'marked' : ''} ${isPatternSquare(square.position) ? 'pattern-highlight' : ''} ${square.isFreeSpace || square.songId === '__FREE_SPACE__' ? 'free-space' : ''}${titleCollisionPositions.has(square.position) ? ' bingo-square--title-collision' : ''}`}
              data-position={square.position}
              onClick={() => handleSquareClick(square.position)}
              onPointerDown={(e) => handlePointerDown(square, e)}
              onPointerUp={handleSquarePointerUp}
              onPointerCancel={handleSquarePointerLeave}
              onPointerLeave={handleSquarePointerLeave}
              onContextMenu={(e) => { 
                // Only prevent context menu on long press, allow normal scrolling
                if (longPressTimer.current) {
                  e.preventDefault(); 
                  return false; 
                }
              }}
              draggable={false}
              onMouseEnter={(e) => {
                if (square.isFreeSpace || square.songId === '__FREE_SPACE__') return;
                const visPop = youtubeBingoSquareDisplay(square);
                titlePop.show(
                  e,
                  stripSoftHyphens(visPop.title || ''),
                  stripSoftHyphens(visPop.artist || ''),
                );
              }}
              onMouseLeave={titlePop.hide}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 0,
                lineHeight: 1.12,
                fontWeight: 700,
                userSelect: 'none'
              }}
            >
              {(() => {
                const free = square.isFreeSpace || square.songId === '__FREE_SPACE__';
                const vis = youtubeBingoSquareDisplay(square);
                const titleText = free ? 'FREE' : softHyphenateLongWords(vis.title || '\u00a0');
                const artistText = free
                  ? (venueBranding?.eventTitle?.trim() || 'Free space')
                  : softHyphenateLongWords(vis.artist || '\u00a0');
                const originRaw =
                  typeof square.originPlaylistName === 'string'
                    ? square.originPlaylistName.trim()
                    : '';
                const originText =
                  !free && originRaw && !compactCardCells
                    ? softHyphenateLongWords(stripGotPlaylistPrefix(originRaw))
                    : '';
                return (
                  <div className="square-content">
                    <div className="player-square-title">
                      {titleText}
                    </div>
                    <div className="player-square-artist">
                      {artistText}
                    </div>
                    {originText ? (
                      <div className="player-square-playlist">{originText}</div>
                    ) : null}
                  </div>
                );
              })()}
            </motion.div>
          ))}
        </div>
        <TitleHoverPopLayer pop={titlePop.pop} />
      </div>
    );
  };

  return (
    <>
    <RoundStartCountdown endsAt={roundStartCountdownEndsAt} />
    <div
      className={`player-container player-container--v2 ${bingoCard ? 'has-card' : ''}${venueBranding ? ' player-container--venue' : ''}${compactCardCells ? ' player-container--compact-cells' : ''}${!showArtists ? ' player-container--hide-artists' : ''}${cardTheme === 'light' ? ' player-container--light' : ''}`}
      style={{
        '--player-card-font-scale': cardFontPercent / 100,
        '--player-visual-bottom-gap': `${visualBottomGapPx}px`,
        ...(visualViewportHeightPx > 0
          ? { '--player-vh-budget': `${visualViewportHeightPx}px` }
          : {}),
        ...(venueBranding?.primaryColor ? { '--venue-primary': venueBranding.primaryColor } : {}),
        ...(venueBranding?.accentColor ? { '--venue-accent': venueBranding.accentColor } : {}),
      } as React.CSSProperties}
    >
      {tipThanks ? (
        <div className="player-tip-thanks" role="status" aria-live="polite">
          <p>{tipThanks}</p>
          <button
            type="button"
            className="player-tip-thanks__dismiss"
            onClick={() => setTipThanks('')}
          >
            Close
          </button>
        </div>
      ) : null}

      {/* Name prompt overlay if no name provided */}
      {!joinReady ? (
        <PlayerAccountGate
          key={`player-account-gate-${accountGateEpoch}`}
          theme={cardTheme}
          onThemeChange={chooseCardTheme}
          initialMode={accountGateMode}
          initialGuestName={urlNamePrefill || playerName}
          initialError={joinGateError}
          onGuestContinue={(name, avatar) => {
            const nextAvatar = avatar || readGuestAvatar();
            if (nextAvatar) {
              setPlayerAvatar(nextAvatar);
              writeGuestAvatar(nextAvatar);
            }
            finishGuestOrAccountJoin(name);
            if (socket && socket.connected) {
              try {
                socket.emit('join-room', buildJoinPayload(name, nextAvatar));
              } catch {
                /* ignore */
              }
            }
          }}
          onAccountReady={(user, stats, recentRounds, achievements, roomName) => {
            if (user.avatar) {
              setPlayerAvatar(user.avatar);
              writeGuestAvatar(user.avatar);
            }
            finishGuestOrAccountJoin(
              roomName || user.displayName,
              user,
              stats,
              recentRounds,
              achievements ?? [],
            );
            if (socket && socket.connected) {
              try {
                socket.emit(
                  'join-room',
                  buildJoinPayload(user.displayName, user.avatar || readGuestAvatar()),
                );
              } catch {
                /* ignore */
              }
            }
          }}
        />
      ) : null}

      <div className="player-main-column">
        {connectionStatus !== 'connected' ? (
          <div className="player-v2-status-rail" aria-live="polite">
            <span className={`player-v2-pill player-v2-pill--${connectionStatusTone}`}>
              {connectionStatusLabel}
            </span>
          </div>
        ) : null}

        <motion.div
          className="bingo-section player-bingo-stage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.35 }}
        >
          {bingoCard && gameState.pattern ? (
            <>
              {showRoundPatternHint ? (
                <PlayerPatternHint
                  pattern={gameState.pattern}
                  linesRequired={gameState.linesRequired}
                  customPattern={gameState.customPattern}
                  customMatchReverse={gameState.customMatchReverse}
                  customMatchAllowRotation={gameState.customMatchAllowRotation}
                  customMatchAllowMirror={gameState.customMatchAllowMirror}
                  customMatchAnywhere={gameState.customMatchAnywhere}
                  customPatternName={gameState.customPatternName}
                  patternComposite={gameState.patternComposite}
                  card={bingoCard}
                />
              ) : null}
              {ladderActive ? (
                <PrizeLadderStrip stages={gameState.patternPrizeLadder} variant="player" />
              ) : null}
            </>
          ) : null}
          <div className="bingo-section-measure">
            {showMultiCardChrome ? (
              <div
                className="player-card-carousel"
                ref={cardCarouselRef}
                onTouchStart={(e) => {
                  const t = e.changedTouches[0];
                  if (!t) return;
                  (cardCarouselRef.current as any)._swipeX = t.clientX;
                }}
                onTouchEnd={(e) => {
                  const startX = (cardCarouselRef.current as any)?._swipeX;
                  const t = e.changedTouches[0];
                  if (startX == null || !t) return;
                  const dx = t.clientX - startX;
                  (cardCarouselRef.current as any)._swipeX = null;
                  if (Math.abs(dx) < 48) return;
                  if (dx < 0) {
                    goToCardIndex(activeCardIndex + 1);
                  } else {
                    goToCardIndex(activeCardIndex - 1);
                  }
                }}
              >
                <div className="player-card-carousel__chrome">
                  <div className="player-card-carousel__label" aria-live="polite">
                    Card {activeCardIndex + 1} of {bingoCards.length}
                    {bingoCard && checkVisualPattern(bingoCard) ? (
                      <span className="player-card-carousel__ready-badge"> Bingo ready</span>
                    ) : null}
                  </div>
                  <div className="player-card-carousel__dots" role="tablist" aria-label="Bingo cards">
                    {bingoCards.map((card, idx) => {
                      const ready = checkVisualPattern(card);
                      return (
                        <button
                          key={card.cardId || `dot-${idx}`}
                          type="button"
                          role="tab"
                          aria-selected={idx === activeCardIndex}
                          aria-label={
                            ready ? `Card ${idx + 1}, bingo ready` : `Card ${idx + 1}`
                          }
                          title={ready ? 'Bingo ready' : undefined}
                          className={`player-card-carousel__dot${idx === activeCardIndex ? ' is-active' : ''}${ready ? ' is-bingo-ready' : ''}`}
                          onClick={() => goToCardIndex(idx)}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="player-card-carousel__stage">
                  <button
                    type="button"
                    className="player-card-carousel__arrow player-card-carousel__arrow--prev"
                    aria-label="Previous card"
                    onClick={() => goToCardIndex(activeCardIndex - 1)}
                  >
                    ‹
                  </button>
                  <div className="player-card-carousel__viewport">
                  {/* Enter-only motion (no AnimatePresence exit) — avoids the blank "vanish" gap on card swap. */}
                  <motion.div
                    key={bingoCard?.cardId || bingoCard?.id || `card-${activeCardIndex}`}
                    className="player-card-carousel__slide"
                    initial={{
                      x: carouselDir === 0 ? 0 : carouselDir > 0 ? 28 : -28,
                      opacity: carouselDir === 0 ? 1 : 0.7,
                    }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ type: 'tween', duration: 0.18, ease: 'easeOut' }}
                  >
                    {renderBingoCard()}
                  </motion.div>
                </div>
                  <button
                    type="button"
                    className="player-card-carousel__arrow player-card-carousel__arrow--next"
                    aria-label="Next card"
                    onClick={() => goToCardIndex(activeCardIndex + 1)}
                  >
                    ›
                  </button>
                </div>
              </div>
            ) : (
              renderBingoCard()
            )}
          </div>
        </motion.div>

        {(bingoStatus !== 'idle' || bingoMessage) && (
          <motion.div
            className={`player-bingo-status-toast player-bingo-status-toast--${bingoStatus !== 'idle' ? bingoStatus : 'info'}`}
            role="alert"
            aria-live={bingoStatus === 'failed' ? 'assertive' : 'polite'}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
          >
            {bingoStatus === 'checking' && (
              <motion.span
                className="player-bingo-status-toast__spinner"
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                aria-hidden
              >
                ⏳
              </motion.span>
            )}
            {bingoStatus === 'success' && (
              <span className="player-bingo-status-toast__icon" aria-hidden>
                🏆
              </span>
            )}
            {bingoStatus === 'failed' && (
              <span className="player-bingo-status-toast__icon" aria-hidden>
                ❌
              </span>
            )}
            <span className="player-bingo-status-toast__text">{bingoMessage}</span>
          </motion.div>
        )}

        <div className="player-rest">
          <div className="player-chrome player-chrome--v2">
            {bingoCard ? (
              <motion.div
                className="player-v2-action-bar"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 }}
              >
                <div className="player-v2-action-row">
                <button
                  type="button"
                  className={`bingo-fab bingo-fab--canvas player-v2-call-button ${bingoHolding ? 'holding' : ''} ${hasValidBingo ? 'ready' : 'disabled'}`}
                  aria-label={
                    bingoHolding
                      ? `Hold to call bingo, ${Math.round(holdProgress * 100)} percent`
                      : 'Hold to call BINGO'
                  }
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={bingoHolding ? Math.round(holdProgress * 100) : undefined}
                  onPointerDown={startBingoHold}
                  onPointerUp={cancelBingoHold}
                  onPointerCancel={cancelBingoHold}
                  onPointerLeave={cancelBingoHold}
                  onClick={(e) => e.preventDefault()}
                  onContextMenu={(e) => { e.preventDefault(); return false; }}
                  title={hasValidBingo ? 'Hold to call BINGO' : 'Hold to call BINGO'}
                  style={{
                    zIndex: 2,
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    MozUserSelect: 'none',
                    msUserSelect: 'none',
                    WebkitTouchCallout: 'none',
                    WebkitTapHighlightColor: 'transparent',
                    touchAction: 'none',
                  }}
                >
                  <span
                    aria-hidden
                    className="player-v2-call-outline"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 'inherit',
                      border: '1px solid rgba(255,255,255,0.12)',
                      pointerEvents: 'none',
                    }}
                  />
                  {/* Full-button hold fill — Jeff: make hold duration obvious */}
                  <span
                    className="player-v2-call-hold-fill"
                    aria-hidden
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 'inherit',
                      overflow: 'hidden',
                      pointerEvents: 'none',
                      zIndex: 0,
                    }}
                  >
                    <span
                      style={{
                        display: 'block',
                        height: '100%',
                        width: `${Math.max(0, Math.min(1, holdProgress)) * 100}%`,
                        background:
                          'linear-gradient(90deg, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0.22) 100%)',
                        boxShadow: holdProgress > 0 ? 'inset 0 0 0 1px rgba(255,255,255,0.18)' : undefined,
                        transition: bingoHolding ? 'none' : 'width 120ms ease-out',
                      }}
                    />
                  </span>
                  <span
                    className="bingo-fab-hold-track player-v2-call-track"
                    aria-hidden
                    style={{
                      position: 'absolute',
                      left: 6,
                      right: 6,
                      bottom: 5,
                      height: 10,
                      borderRadius: 999,
                      overflow: 'hidden',
                      pointerEvents: 'none',
                      zIndex: 1,
                      background: 'rgba(0,0,0,0.42)',
                      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)',
                    }}
                  >
                    <span
                      style={{
                        display: 'block',
                        height: '100%',
                        width: `${Math.max(0, Math.min(1, holdProgress)) * 100}%`,
                        background: 'linear-gradient(90deg, #b8ffe0 0%, #00ff88 45%, #c4b5fd 100%)',
                        borderRadius: 999,
                        boxShadow: holdProgress > 0.05 ? '0 0 10px rgba(0, 255, 136, 0.55)' : undefined,
                        transition: bingoHolding ? 'none' : 'width 120ms ease-out',
                      }}
                    />
                  </span>
                  <span
                    className="bingo-fab-label player-v2-call-label-wrap"
                    style={{
                      position: 'relative',
                      zIndex: 2,
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      MozUserSelect: 'none',
                      msUserSelect: 'none',
                      pointerEvents: 'none',
                    }}
                  >
                    <span className="player-v2-call-label player-v2-call-label--long">
                      {bingoHolding
                        ? `Keep holding… ${Math.round(holdProgress * 100)}%`
                        : 'Hold to call BINGO'}
                    </span>
                    <span className="player-v2-call-label player-v2-call-label--short">
                      {bingoHolding ? `${Math.round(holdProgress * 100)}%` : 'Hold · BINGO'}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="player-v2-options-button"
                  onClick={() => setOptionsOpen(true)}
                  aria-label="More"
                >
                  More
                </button>
                </div>
              </motion.div>
            ) : null}

          {connectionToast && (
            <motion.div
              className="player-connection-toast"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              style={{
                background: connectionToast.includes('missed')
                  ? 'linear-gradient(135deg, #ffaa00, #ff8800)'
                  : connectionToast.includes('Reconnected')
                    ? 'linear-gradient(135deg, #00ff88, #00cc6d)'
                    : 'rgba(255,255,255,0.15)',
              }}
            >
              {connectionToast}
            </motion.div>
          )}

        {longPressTooltip && (
          <div className="player-longpress-tooltip" role="status" aria-live="polite">
            {longPressTooltip.isFreeSpace ? (
              <div className="player-longpress-tooltip-line player-longpress-tooltip-primary">
                {longPressTooltip.title}
              </div>
            ) : (
              <>
                <div className="player-longpress-tooltip-heading">Title</div>
                <div className="player-longpress-tooltip-line player-longpress-tooltip-primary">{longPressTooltip.title}</div>
                {longPressTooltip.artist ? (
                  <>
                    <div className="player-longpress-tooltip-heading">Artist</div>
                    <div className="player-longpress-tooltip-line player-longpress-tooltip-artist">{longPressTooltip.artist}</div>
                  </>
                ) : null}
              </>
            )}
          </div>
        )}
          </div>
        </div>
      </div>
    </div>

    {optionsOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className={`player-v2-sheet-portal player-container--v2${cardTheme === 'light' ? ' player-container--light' : ''}${venueBranding ? ' player-container--venue' : ''}`}
          >
            <div
              className="player-v2-sheet-backdrop"
              onClick={() => setOptionsOpen(false)}
            >
              <motion.div
                className="player-v2-sheet player-v2-glass-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="player-v2-sheet-title"
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                onClick={(event) => event.stopPropagation()}
              >
                <div className="player-v2-sheet-handle" aria-hidden />
                <div className="player-v2-sheet-header">
                  <div className="player-v2-sheet-header-copy">
                    <div className="player-v2-sheet-title" id="player-v2-sheet-title">
                      More
                    </div>
                  </div>
                  <button
                    type="button"
                    className="player-v2-sheet-done"
                    onClick={() => setOptionsOpen(false)}
                  >
                    Done
                  </button>
                </div>

                <div className="player-v2-sheet-row player-v2-sheet-row--stacked">
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">
                      {ladderActive ? 'Prize ladder' : 'Win pattern'}
                    </div>
                    <div className="player-v2-sheet-note">
                      {ladderActive
                        ? gameState.isPlaying
                          ? 'Live · all stages open at once'
                          : 'All stages open at once'
                        : gameState.isPlaying
                          ? 'Live · shape to complete'
                          : 'Shape to complete'}
                      {!ladderActive && !gameState.pattern ? ` · ${currentPatternLabel}` : ''}
                    </div>
                  </div>
                  {gameState.pattern ? (
                    <>
                      {showRoundPatternHint ? (
                        <PlayerPatternHint
                          pattern={gameState.pattern}
                          linesRequired={gameState.linesRequired}
                          customPattern={gameState.customPattern}
                          customMatchReverse={gameState.customMatchReverse}
                          customMatchAllowRotation={gameState.customMatchAllowRotation}
                          customMatchAllowMirror={gameState.customMatchAllowMirror}
                          customMatchAnywhere={gameState.customMatchAnywhere}
                          customPatternName={gameState.customPatternName}
                          patternComposite={gameState.patternComposite}
                        />
                      ) : null}
                      {ladderActive ? (
                        <PrizeLadderStrip stages={gameState.patternPrizeLadder} variant="player" />
                      ) : null}
                    </>
                  ) : null}
                </div>

                {tipJar
                  ? (() => {
                      const hasHostTips =
                        tipJar.cardTipsEnabled ||
                        !!(
                          tipJar.links.venmo ||
                          tipJar.links.cashapp ||
                          tipJar.links.paypal ||
                          tipJar.links.otherUrl
                        );
                      const chest = tipJar.communityChest;
                      return (
                        <>
                          {hasHostTips ? (
                            <div
                              className={`player-v2-sheet-row${tipOpen ? ' player-v2-sheet-row--stacked' : ''}`}
                            >
                              <div className="player-v2-sheet-copy">
                                <div className="player-v2-sheet-label">{tipJar.displayName}</div>
                                <div className="player-v2-sheet-note">
                                  Support the host — card or quick link.
                                </div>
                                {tipJar.nightGoalCents > 0 ? (
                                  <div className="player-tip-goal">
                                    <div className="player-tip-goal__copy">
                                      <span>Tonight’s tip goal</span>
                                      <span>
                                        ${(tipJar.nightRaisedCents / 100).toFixed(2)} of $
                                        {(tipJar.nightGoalCents / 100).toFixed(2)}
                                      </span>
                                    </div>
                                    <div
                                      className="player-tip-goal__bar"
                                      role="progressbar"
                                      aria-label="Tonight’s tip goal"
                                      aria-valuemin={0}
                                      aria-valuemax={tipJar.nightGoalCents}
                                      aria-valuenow={Math.min(tipJar.nightRaisedCents, tipJar.nightGoalCents)}
                                    >
                                      <span
                                        style={{
                                          width: `${Math.min(
                                            100,
                                            Math.round(
                                              (tipJar.nightRaisedCents / tipJar.nightGoalCents) * 100,
                                            ),
                                          )}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                              {!tipOpen ? (
                                <button
                                  type="button"
                                  className="player-v2-inline-button player-v2-feedback-open"
                                  onClick={() => {
                                    setTipOpen(true);
                                    setTipStatus('idle');
                                    setTipError('');
                                    setTipAmountCents(tipJar.presetCents[0] || 500);
                                  }}
                                >
                                  Tip
                                </button>
                              ) : (
                                <div className="player-v2-feedback-form">
                                  <div
                                    style={{
                                      display: 'flex',
                                      flexWrap: 'wrap',
                                      gap: 8,
                                      marginBottom: 8,
                                    }}
                                  >
                                    {tipJar.presetCents.map((cents) => (
                                      <button
                                        key={cents}
                                        type="button"
                                        className="player-v2-inline-button"
                                        style={{
                                          minHeight: 44,
                                          opacity: tipAmountCents === cents ? 1 : 0.7,
                                          borderColor:
                                            tipAmountCents === cents
                                              ? 'rgba(0,255,136,0.55)'
                                              : undefined,
                                        }}
                                        onClick={() => {
                                          setTipAmountCents(cents);
                                          setTipCustomDollars('');
                                        }}
                                      >
                                        ${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}
                                      </button>
                                    ))}
                                  </div>
                                  {tipJar.allowCustomAmount ? (
                                    <input
                                      className="player-v2-feedback-input"
                                      style={{ minHeight: 44, resize: 'none', marginBottom: 8 }}
                                      inputMode="decimal"
                                      placeholder="Custom $"
                                      aria-label="Custom tip amount in dollars"
                                      value={tipCustomDollars}
                                      onChange={(e) => {
                                        setTipCustomDollars(e.target.value);
                                        const n = Math.round(Number(e.target.value) * 100);
                                        if (Number.isFinite(n) && n >= 100) setTipAmountCents(n);
                                      }}
                                    />
                                  ) : null}
                                  {tipJar.cardTipsEnabled ? (
                                    <button
                                      type="button"
                                      className="player-v2-inline-button player-v2-feedback-submit"
                                      disabled={tipStatus === 'checkout'}
                                      style={{ minHeight: 44 }}
                                      onClick={() => {
                                        void (async () => {
                                          setTipStatus('checkout');
                                          setTipError('');
                                          try {
                                            const res = await fetch(
                                              `${API_BASE || ''}/api/rooms/${encodeURIComponent(String(roomId || ''))}/tips/checkout`,
                                              {
                                                method: 'POST',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({
                                                  amountCents: tipAmountCents,
                                                  playerName: playerName || '',
                                                  playerId: clientId || '',
                                                }),
                                              },
                                            );
                                            const data = await res.json().catch(() => ({}));
                                            if (!res.ok || !data?.url) {
                                              throw new Error(
                                                data?.message ||
                                                  data?.error ||
                                                  'Could not start checkout',
                                              );
                                            }
                                            window.location.href = data.url;
                                          } catch (e) {
                                            setTipStatus('error');
                                            setTipError(
                                              e instanceof Error ? e.message : 'Checkout failed',
                                            );
                                          }
                                        })();
                                      }}
                                    >
                                      {tipStatus === 'checkout' ? 'Opening…' : 'Pay with card'}
                                    </button>
                                  ) : null}
                                  {(() => {
                                    const tipNote = tipJar.deepLinkNote || 'Tempo tip';
                                    const venmoSaved = tipJar.links.venmo;
                                    const venmoUser = venmoSaved
                                      ? extractVenmoUsername(venmoSaved)
                                      : null;
                                    const venmoHref = tipRailHref(
                                      'venmo',
                                      venmoSaved,
                                      tipAmountCents,
                                      tipNote,
                                    );
                                    const cashHref = tipRailHref(
                                      'cashapp',
                                      tipJar.links.cashapp,
                                      tipAmountCents,
                                    );
                                    const paypalHref = tipRailHref(
                                      'paypal',
                                      tipJar.links.paypal,
                                      tipAmountCents,
                                    );
                                    const otherHref = tipRailHref(
                                      'other',
                                      tipJar.links.otherUrl,
                                      tipAmountCents,
                                    );
                                    const amountLabel = `$${(tipAmountCents / 100).toFixed(
                                      tipAmountCents % 100 === 0 ? 0 : 2,
                                    )}`;
                                    const hasAppLinks = !!(
                                      venmoHref ||
                                      cashHref ||
                                      paypalHref ||
                                      otherHref
                                    );
                                    if (!hasAppLinks) return null;
                                    return (
                                      <div style={{ marginTop: 8 }}>
                                        <div
                                          className="player-v2-sheet-note"
                                          style={{ marginBottom: 6 }}
                                        >
                                          Opens with {amountLabel} when the app supports it.
                                          {venmoUser
                                            ? ' Venmo leaves To blank — we copy the @handle for you to paste.'
                                            : ''}
                                        </div>
                                        <div
                                          style={{
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            gap: 8,
                                          }}
                                        >
                                          {venmoHref ? (
                                            <a
                                              className="player-v2-inline-button"
                                              href={venmoHref}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              style={{ minHeight: 44 }}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                notifyHostTipOpened('venmo');
                                                void (async () => {
                                                  const { handle } = await openVenmoTip(
                                                    venmoSaved,
                                                    tipAmountCents,
                                                    tipNote,
                                                  );
                                                  if (handle) {
                                                    setTipVenmoHandle(handle);
                                                    setTipStatus('venmo-copied');
                                                  }
                                                })();
                                              }}
                                            >
                                              Venmo {amountLabel}
                                            </a>
                                          ) : null}
                                          {cashHref ? (
                                            <a
                                              className="player-v2-inline-button"
                                              href={cashHref}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              style={{ minHeight: 44 }}
                                              onClick={() => notifyHostTipOpened('cashapp')}
                                            >
                                              Cash App {amountLabel}
                                            </a>
                                          ) : null}
                                          {paypalHref ? (
                                            <a
                                              className="player-v2-inline-button"
                                              href={paypalHref}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              style={{ minHeight: 44 }}
                                              onClick={() => notifyHostTipOpened('paypal')}
                                            >
                                              PayPal {amountLabel}
                                            </a>
                                          ) : null}
                                          {otherHref ? (
                                            <a
                                              className="player-v2-inline-button"
                                              href={otherHref}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              style={{ minHeight: 44 }}
                                              onClick={() => notifyHostTipOpened('other')}
                                            >
                                              {tipJar.links.otherLabel || 'Tip link'}
                                            </a>
                                          ) : null}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                  {tipStatus === 'venmo-copied' && tipVenmoHandle ? (
                                    <span className="player-v2-feedback-status" role="status">
                                      Copied {tipVenmoHandle} — paste into Venmo’s To field.
                                    </span>
                                  ) : null}
                                  {tipStatus === 'error' ? (
                                    <span
                                      className="player-v2-feedback-status player-v2-feedback-status--error"
                                      role="status"
                                    >
                                      {tipError || 'Could not tip right now.'}
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="player-v2-inline-button"
                                    style={{ marginTop: 8, minHeight: 44 }}
                                    onClick={() => setTipOpen(false)}
                                  >
                                    Close
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : null}

                          {chest ? (
                            <div className="player-v2-sheet-row player-v2-sheet-row--stacked">
                              <div className="player-v2-sheet-copy">
                                <div className="player-v2-sheet-label">{chest.displayName}</div>
                                <div className="player-v2-sheet-note">{chest.blurb}</div>
                              </div>
                              <div
                                className="player-v2-feedback-form"
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  gap: 8,
                                  width: '100%',
                                }}
                              >
                                <a
                                  className="player-v2-inline-button player-v2-feedback-submit"
                                  href={communityChestOneTimeHref(chest.kofiUrl)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ minHeight: 44, flex: '1 1 140px', textAlign: 'center' }}
                                >
                                  Donate once
                                </a>
                                <a
                                  className="player-v2-inline-button"
                                  href={communityChestMonthlyHref(
                                    chest.membershipUrl,
                                    chest.kofiUrl,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ minHeight: 44, flex: '1 1 140px', textAlign: 'center' }}
                                >
                                  Join monthly
                                </a>
                              </div>
                            </div>
                          ) : null}
                        </>
                      );
                    })()
                  : null}

                <div className={`player-v2-sheet-row${requestOpen ? ' player-v2-sheet-row--stacked' : ''}`}>
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">Song request</div>
                    <div className="player-v2-sheet-note">
                      Suggest a song for the Requests round. Limit: {requestLimit} per player.
                    </div>
                  </div>
                  {!requestOpen ? (
                    <button
                      type="button"
                      className="player-v2-inline-button player-v2-feedback-open"
                      onClick={() => {
                        setRequestOpen(true);
                        setRequestErrorMessage('');
                        setRequestStatus('idle');
                      }}
                    >
                      Request
                    </button>
                  ) : (
                    <div className="player-v2-feedback-form">
                      <div className="player-v2-sheet-note">
                        {mySongRequests.filter(
                          (request) => request.status === 'pending' || request.status === 'approved',
                        ).length}{' '}
                        of {requestLimit} used. Rejected requests do not count.
                      </div>
                      <input
                        className="player-v2-feedback-input"
                        style={{ minHeight: 44, resize: 'none' }}
                        value={requestTitle}
                        maxLength={120}
                        placeholder="Song title"
                        aria-label="Requested song title"
                        onChange={(event) => {
                          setRequestTitle(event.target.value);
                          if (requestStatus !== 'submitting') {
                            setRequestErrorMessage('');
                            setRequestStatus('idle');
                          }
                        }}
                      />
                      <input
                        className="player-v2-feedback-input"
                        style={{ minHeight: 44, resize: 'none' }}
                        value={requestArtist}
                        maxLength={120}
                        placeholder="Artist (optional)"
                        aria-label="Requested song artist"
                        onChange={(event) => {
                          setRequestArtist(event.target.value);
                          if (requestStatus !== 'submitting') {
                            setRequestErrorMessage('');
                            setRequestStatus('idle');
                          }
                        }}
                      />
                      <div className="player-v2-feedback-actions">
                        <span
                          className={`player-v2-feedback-status player-v2-feedback-status--${requestStatus}`}
                          role="status"
                          aria-live="polite"
                        >
                          {requestStatus === 'sent'
                            ? 'Sent to host'
                            : requestStatus === 'error'
                              ? requestErrorMessage || 'Could not send. Check your connection.'
                              : 'Host approval required'}
                        </span>
                        <button
                          type="button"
                          className="player-v2-inline-button player-v2-feedback-submit"
                          disabled={!requestTitle.trim() || requestStatus === 'submitting'}
                          onClick={submitSongRequest}
                        >
                          {requestStatus === 'submitting' ? 'Sending…' : 'Submit'}
                        </button>
                      </div>
                      {mySongRequests.length > 0 ? (
                        <div className="player-v2-my-requests">
                          <div className="player-v2-my-requests-label">Your requests</div>
                          <ul className="player-v2-my-requests-list">
                            {[...mySongRequests].reverse().map((request) => (
                              <li
                                key={request.id}
                                className={`player-v2-my-request player-v2-my-request--${request.status}`}
                              >
                                <span className="player-v2-my-request-song">
                                  {request.title}
                                  {request.artist ? ` · ${request.artist}` : ''}
                                </span>
                                <span className="player-v2-my-request-status">
                                  {request.status === 'approved'
                                    ? 'Approved'
                                    : request.status === 'rejected'
                                      ? 'Rejected'
                                      : 'Pending'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className={`player-v2-sheet-row${feedbackOpen ? ' player-v2-sheet-row--stacked' : ''}`}>
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">Feedback</div>
                    <div className="player-v2-sheet-note">Send a short note to the host.</div>
                  </div>
                  {!feedbackOpen ? (
                    <button
                      type="button"
                      className="player-v2-inline-button player-v2-feedback-open"
                      onClick={() => {
                        setFeedbackOpen(true);
                        setFeedbackStatus('idle');
                      }}
                    >
                      Feedback
                    </button>
                  ) : (
                    <div className="player-v2-feedback-form">
                      <textarea
                        className="player-v2-feedback-input"
                        value={feedbackText}
                        maxLength={300}
                        rows={3}
                        placeholder="What should the host know?"
                        aria-label="Feedback for the host"
                        onChange={(event) => {
                          setFeedbackText(event.target.value);
                          if (feedbackStatus !== 'submitting') setFeedbackStatus('idle');
                        }}
                      />
                      <div className="player-v2-feedback-actions">
                        <span
                          className={`player-v2-feedback-status player-v2-feedback-status--${feedbackStatus}`}
                          role="status"
                          aria-live="polite"
                        >
                          {feedbackStatus === 'sent'
                            ? 'Sent to host'
                            : feedbackStatus === 'error'
                              ? 'Could not send. Check your connection.'
                              : `${feedbackText.length}/300`}
                        </span>
                        <button
                          type="button"
                          className="player-v2-inline-button player-v2-feedback-submit"
                          disabled={!feedbackText.trim() || feedbackStatus === 'submitting'}
                          onClick={submitPlayerFeedback}
                        >
                          {feedbackStatus === 'submitting' ? 'Sending…' : 'Submit'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {playerAccount ? (
                  <>
                    <div className="player-v2-sheet-row player-v2-sheet-row--stacked">
                      <div className="player-v2-sheet-copy">
                        <div className="player-v2-sheet-label">Your account</div>
                        <div className="player-v2-sheet-note">{playerAccount.email}</div>
                        <div className="player-v2-sheet-note">Your name is offered when you join. It does not change the name already in this room.</div>
                      </div>
                      <label className="player-v2-profile-name-field">
                        <span className="player-v2-profile-name-label">Your name</span>
                        <div className="player-v2-profile-name-row">
                          <input
                            type="text"
                            className="player-v2-profile-input"
                            value={displayNameDraft}
                            maxLength={80}
                            onChange={(e) => {
                              setDisplayNameDraft(e.target.value);
                              setDisplayNameError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void saveDisplayName();
                            }}
                          />
                          <button
                            type="button"
                            className="player-v2-inline-button player-v2-profile-save"
                            disabled={
                              displayNameBusy
                              || !displayNameDraft.trim()
                              || displayNameDraft.trim() === playerAccount.displayName
                            }
                            onClick={() => void saveDisplayName()}
                          >
                            {displayNameBusy ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </label>
                      {displayNameError ? (
                        <p className="player-v2-profile-error" role="alert">
                          {displayNameError}
                        </p>
                      ) : null}
                      <label className="player-v2-profile-name-field">
                        <span className="player-v2-profile-name-label">Current password</span>
                        <input
                          type="password"
                          className="player-v2-profile-input"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => {
                            setCurrentPassword(e.target.value);
                            setPasswordMessage(null);
                          }}
                        />
                      </label>
                      <label className="player-v2-profile-name-field">
                        <span className="player-v2-profile-name-label">New password</span>
                        <input
                          type="password"
                          className="player-v2-profile-input"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPasswordMessage(null);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="player-v2-inline-button"
                        disabled={passwordBusy || currentPassword.length < 1 || newPassword.length < 8}
                        onClick={() => void savePassword()}
                      >
                        {passwordBusy ? 'Saving…' : 'Change password'}
                      </button>
                      {passwordMessage ? (
                        <p className="player-v2-sheet-note" role="status">{passwordMessage}</p>
                      ) : null}
                      <div className="player-v2-profile-name-field" style={{ marginTop: 12 }}>
                        <span className="player-v2-profile-name-label">Avatar</span>
                        <PlayerAvatarPicker
                          value={playerAvatar || playerAccount.avatar || ''}
                          name={playerAccount.displayName}
                          signedIn
                          roomId={roomId}
                          socket={socket}
                          onChange={(avatar) => {
                            setPlayerAvatar(avatar);
                            setPlayerAccount((prev) => (prev ? { ...prev, avatar } : prev));
                            if (socket?.connected && playerName.trim()) {
                              try {
                                socket.emit('join-room', {
                                  ...buildJoinPayload(playerName.trim()),
                                  avatar,
                                  playerPreferences: {
                                    cardFontPercent,
                                    cardTheme,
                                    ...(avatar ? { avatar } : {}),
                                  },
                                });
                              } catch {
                                /* ignore */
                              }
                            }
                          }}
                        />
                      </div>
                    </div>

                    {playerStats ? (
                      <div className="player-v2-sheet-note-block player-v2-stats-panel">
                        <div className="player-v2-sheet-label">Lifetime stats</div>
                        <div className="player-v2-stats-grid">
                          <div className="player-v2-stat-cell">
                            <span className="player-v2-stat-value">{playerStats.gamesJoined}</span>
                            <span className="player-v2-stat-label">Games</span>
                          </div>
                          <div className="player-v2-stat-cell">
                            <span className="player-v2-stat-value">{playerStats.marksMade}</span>
                            <span className="player-v2-stat-label">Marks</span>
                          </div>
                          <div className="player-v2-stat-cell">
                            <span className="player-v2-stat-value">{playerStats.bingosCalled}</span>
                            <span className="player-v2-stat-label">Called</span>
                          </div>
                          <div className="player-v2-stat-cell">
                            <span className="player-v2-stat-value">{playerStats.bingosWon}</span>
                            <span className="player-v2-stat-label">Wins</span>
                          </div>
                        </div>
                        {playerAchievements.length > 0 ? (
                          <div className="player-v2-achievements">
                            <div className="player-v2-sheet-label player-v2-achievements-label">
                              Achievements
                            </div>
                            <ul className="player-v2-achievement-list">
                              {playerAchievements.map((ach) => (
                                <li key={ach.id} className="player-v2-achievement-chip" title={ach.id}>
                                  {ach.title}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {playerRecentRounds.length > 0 ? (
                      <div className="player-v2-sheet-note-block player-v2-stats-panel">
                        <div className="player-v2-sheet-label">Recent games</div>
                        <ul className="player-v2-round-list">
                          {playerRecentRounds.map((round) => {
                            const outcome = round.bingoWon
                              ? 'Won'
                              : round.bingoCalled
                                ? 'Called bingo'
                                : 'Played';
                            return (
                              <li
                                key={`${round.roomId}-${round.roundToken || round.startedAt || 'round'}`}
                                className="player-v2-round-item"
                              >
                                <div className="player-v2-round-main">
                                  <span className="player-v2-round-room">{round.roomId}</span>
                                  <span className="player-v2-round-date">
                                    {formatPlayerRoundDate(round.startedAt)}
                                  </span>
                                </div>
                                <div className="player-v2-round-meta">
                                  {round.marksCount} marks
                                  {(round.roundCount || 1) > 1 ? ` · ${round.roundCount} rounds` : ''} ·{' '}
                                  {outcome}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}

                    <div className="player-v2-sheet-row">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          void playerLogout().then(() => {
                            setPlayerAccount(null);
                            setPlayerStats(null);
                            setPlayerAchievements([]);
                            setPlayerRecentRounds([]);
                            clearPlayerSeat(roomId);
                            clearPlayerJoinIntent(roomId);
                            setJoinReady(false);
                          });
                        }}
                      >
                        Sign out
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="player-v2-sheet-row player-v2-sheet-row--stacked">
                      <div className="player-v2-sheet-copy">
                        <div className="player-v2-sheet-label">Avatar</div>
                        <div className="player-v2-sheet-note">Shown to the host and on the projector</div>
                      </div>
                      <PlayerAvatarPicker
                        value={playerAvatar}
                        name={playerName}
                        signedIn={false}
                        roomId={roomId}
                        socket={socket}
                        onChange={(avatar) => {
                          setPlayerAvatar(avatar);
                          if (socket?.connected && playerName.trim()) {
                            try {
                              socket.emit('join-room', {
                                ...buildJoinPayload(playerName.trim()),
                                avatar,
                                playerPreferences: {
                                  cardFontPercent,
                                  cardTheme,
                                  ...(avatar ? { avatar } : {}),
                                },
                              });
                            } catch {
                              /* ignore */
                            }
                          }
                        }}
                      />
                    </div>
                    <div className="player-v2-sheet-row">
                      <div className="player-v2-sheet-copy">
                        <div className="player-v2-sheet-label">Player account</div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setOptionsOpen(false);
                          setAccountGateMode('login');
                          setAccountGateEpoch((n) => n + 1);
                          setJoinReady(false);
                        }}
                      >
                        Sign in
                      </button>
                    </div>
                  </>
                )}

                <div className="player-v2-sheet-row">
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">Card appearance</div>
                  </div>
                  <div className="player-v2-theme-toggle" role="group" aria-label="Card appearance">
                    <button
                      type="button"
                      className={`player-v2-theme-btn${cardTheme === 'dark' ? ' player-v2-theme-btn--active' : ''}`}
                      aria-pressed={cardTheme === 'dark'}
                      onClick={() => chooseCardTheme('dark')}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      className={`player-v2-theme-btn${cardTheme === 'light' ? ' player-v2-theme-btn--active' : ''}`}
                      aria-pressed={cardTheme === 'light'}
                      onClick={() => chooseCardTheme('light')}
                    >
                      Light
                    </button>
                  </div>
                </div>

                <div className="player-v2-sheet-row">
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">Show artists</div>
                  </div>
                  <div className="player-v2-theme-toggle" role="group" aria-label="Show artists on card">
                    <button
                      type="button"
                      className={`player-v2-theme-btn${showArtists ? ' player-v2-theme-btn--active' : ''}`}
                      aria-pressed={showArtists}
                      onClick={() => chooseShowArtists(true)}
                    >
                      On
                    </button>
                    <button
                      type="button"
                      className={`player-v2-theme-btn${!showArtists ? ' player-v2-theme-btn--active' : ''}`}
                      aria-pressed={!showArtists}
                      onClick={() => chooseShowArtists(false)}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div className="player-v2-sheet-row">
                  <div className="player-v2-sheet-copy">
                    <div className="player-v2-sheet-label">Text size</div>
                  </div>
                  <div className="player-v2-font-controls">
                    <button
                      type="button"
                      className="player-font-btn"
                      onClick={() => bumpCardFont(-CARD_FONT_STEP)}
                      disabled={cardFontPercent <= CARD_FONT_MIN}
                      aria-label="Decrease text scale"
                      title="Smaller"
                    >
                      −
                    </button>
                    <span
                      className="font-size-readout"
                      title="Relative to the automatic size for this bingo card (70–150%)"
                      aria-label={`Text scale ${cardFontPercent} percent`}
                    >
                      {cardFontPercent}%
                    </span>
                    <button
                      type="button"
                      className="player-font-btn"
                      onClick={() => bumpCardFont(CARD_FONT_STEP)}
                      disabled={cardFontPercent >= CARD_FONT_MAX}
                      aria-label="Increase text scale"
                      title="Larger"
                    >
                      +
                    </button>
                  </div>
                </div>

                {venueBranding?.logoUrl ? (
                  <div className="player-v2-sheet-venue">
                    <img src={venueBranding.logoUrl} alt="" className="player-v2-sheet-venue-logo" />
                  </div>
                ) : null}

                {venueBranding?.footerText ? (
                  <div className="player-v2-sheet-note-block">{venueBranding.footerText}</div>
                ) : null}

                {venueBranding?.runbookUrl ? (
                  <a
                    href={venueBranding.runbookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="player-v2-sheet-link"
                  >
                    Event runbook
                  </a>
                ) : null}
              </motion.div>
            </div>
          </div>,
          document.body,
        )
      : null}
    </>
  );
};

export default PlayerView; 