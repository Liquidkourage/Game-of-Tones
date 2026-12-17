import {
  normalizePublicDisplayTitleRevealMode,
  type PublicDisplayTitleRevealMode,
} from './publicDisplayTitleReveal';
import { normalizeColumnSongs, normalizeListSongs } from './poolSizeSettings';

export type BingoWinPolicy = 'any_round' | 'one_win';

/** Game-tab layout presets (not color themes). Classic = today's default. */
export type GameLayout = 'classic' | 'focus' | 'transport' | 'compact' | 'show_desk';

export const GAME_LAYOUT_IDS: readonly GameLayout[] = [
  'classic',
  'focus',
  'transport',
  'compact',
  'show_desk',
] as const;

export type HostPreferencesV1 = {
  v: 1;
  snippetLength: number;
  randomStarts: 'none' | 'early' | 'random';
  publicDisplayFontSize: number;
  publicDisplayTitleRevealMode: PublicDisplayTitleRevealMode;
  letterRevealIntervalSec: number;
  publicDisplayLetterRevealToast: boolean;
  freeSpaceEnabled: boolean;
  venueSpotifyJamMode: boolean;
  /** Comma-separated title flags that mark this host's curated playlists (library picks toggle). */
  playlistTitleFlags: string;
  /** Five column letters shown on cards / call list headers (e.g. BINGO, TEMPO, TONES). */
  bingoColumnLetters: string;
  /** How many bingo cards each player is dealt at round start (1–3). Default 1. */
  maxPlayerBingoCards: number;
  /**
   * any_round — each Start Game, players can win officially again.
   * one_win — only one official (pausing) win per player per event; later pattern completes
   * get acknowledgment without pausing the round (same shape as hybrid online bingo).
   */
  bingoWinPolicy: BingoWinPolicy;
  /**
   * Separate from bingoWinPolicy. When true, each player gets one official call per round.
   * That call still awards every prize the card just finished. A later call does not pause.
   * The next round clears it, unless the night policy is one_win.
   */
  oneWinPerRound: boolean;
  /** Songs taken from each column playlist (5–15). Default 15. */
  columnSongs: number;
  /** When true, each column uses the shortest round (5 songs) instead of columnSongs. */
  columnSongsOff: boolean;
  /** One-list length when the requirement is on (25–75). Default 75. */
  listSongs: number;
  /**
   * When true, a one-list round can be shorter than listSongs (down to 25, or 24 with a free center)
   * and a longer blend still stops at 75. Default true so existing short rounds keep working.
   */
  listSongsOff: boolean;
  /** Host UI layout preset (Game + other tabs). Default classic = full chrome. */
  gameLayout: GameLayout;
  /**
   * When true, round-end auto-creates a Spotify "Played — …" playlist.
   * Default false — host must opt in; manual export buttons still work.
   */
  autoCreatePlayedSpotifyPlaylist: boolean;
  /**
   * When true, the host can look up clean recordings for explicit songs before a round locks.
   * Default false. Nothing swaps until the host accepts the list.
   */
  preferCleanRecordings: boolean;
  /**
   * When true, printed bingo cards include the company logo behind the grid.
   * Default true. Turn off to save ink.
   */
  printCardLogo: boolean;
};

export function normalizeGameLayout(raw: unknown, fallback: GameLayout = 'classic'): GameLayout {
  return typeof raw === 'string' && (GAME_LAYOUT_IDS as readonly string[]).includes(raw)
    ? (raw as GameLayout)
    : fallback;
}

/** Clamp host cards-per-player to 1–3. */
export function normalizeMaxPlayerBingoCards(raw: unknown, fallback = 1): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(3, Math.max(1, n));
}

export function normalizeBingoWinPolicy(raw: unknown, fallback: BingoWinPolicy = 'any_round'): BingoWinPolicy {
  return raw === 'one_win' || raw === 'any_round' ? raw : fallback;
}

export const DEFAULT_PLAYLIST_TITLE_FLAGS = 'GoT, Game of Tones';
export const DEFAULT_BINGO_COLUMN_LETTERS = 'BINGO';

/** Uppercase A–Z/0–9 only, exactly 5 characters — otherwise null (caller falls back to BINGO). */
export function normalizeBingoColumnLetters(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return cleaned.length === 5 ? cleaned : null;
}

const STORAGE_PREFIX = 'got-host-prefs-v1';

function storageKey(hostId: string | number): string {
  return `${STORAGE_PREFIX}:${String(hostId)}`;
}

export function defaultHostPreferences(): HostPreferencesV1 {
  return {
    v: 1,
    snippetLength: 30,
    randomStarts: 'none',
    publicDisplayFontSize: 1,
    publicDisplayTitleRevealMode: 'letter',
    letterRevealIntervalSec: 15,
    publicDisplayLetterRevealToast: true,
    freeSpaceEnabled: false,
    venueSpotifyJamMode: false,
    playlistTitleFlags: DEFAULT_PLAYLIST_TITLE_FLAGS,
    bingoColumnLetters: DEFAULT_BINGO_COLUMN_LETTERS,
    maxPlayerBingoCards: 1,
    bingoWinPolicy: 'any_round',
    oneWinPerRound: false,
    columnSongs: 15,
    columnSongsOff: false,
    listSongs: 75,
    listSongsOff: true,
    gameLayout: 'classic',
    autoCreatePlayedSpotifyPlaylist: false,
    preferCleanRecordings: false,
    printCardLogo: true,
  };
}

/** Validate/clamp a raw preferences object (from localStorage or the server) field by field. */
export function sanitizeHostPreferences(raw: unknown): Partial<HostPreferencesV1> {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const parsed = raw as Partial<HostPreferencesV1>;
  return {
      snippetLength:
        typeof parsed.snippetLength === 'number'
          ? Math.min(60, Math.max(5, Math.round(parsed.snippetLength)))
          : undefined,
      randomStarts:
        parsed.randomStarts === 'none' ||
        parsed.randomStarts === 'early' ||
        parsed.randomStarts === 'random'
          ? parsed.randomStarts
          : undefined,
      publicDisplayFontSize:
        typeof parsed.publicDisplayFontSize === 'number'
          ? Math.min(3, Math.max(0.5, parsed.publicDisplayFontSize))
          : undefined,
      publicDisplayTitleRevealMode: parsed.publicDisplayTitleRevealMode
        ? normalizePublicDisplayTitleRevealMode(parsed.publicDisplayTitleRevealMode)
        : undefined,
      letterRevealIntervalSec:
        typeof parsed.letterRevealIntervalSec === 'number'
          ? Math.min(120, Math.max(5, Math.round(parsed.letterRevealIntervalSec)))
          : undefined,
      publicDisplayLetterRevealToast:
        typeof parsed.publicDisplayLetterRevealToast === 'boolean'
          ? parsed.publicDisplayLetterRevealToast
          : undefined,
      freeSpaceEnabled:
        typeof parsed.freeSpaceEnabled === 'boolean' ? parsed.freeSpaceEnabled : undefined,
      venueSpotifyJamMode:
        typeof parsed.venueSpotifyJamMode === 'boolean' ? parsed.venueSpotifyJamMode : undefined,
      playlistTitleFlags:
        typeof parsed.playlistTitleFlags === 'string'
          ? parsed.playlistTitleFlags.slice(0, 200)
          : undefined,
      bingoColumnLetters: normalizeBingoColumnLetters(parsed.bingoColumnLetters) ?? undefined,
      maxPlayerBingoCards:
        parsed.maxPlayerBingoCards != null
          ? normalizeMaxPlayerBingoCards(parsed.maxPlayerBingoCards, 1)
          : undefined,
      bingoWinPolicy:
        parsed.bingoWinPolicy === 'one_win' || parsed.bingoWinPolicy === 'any_round'
          ? parsed.bingoWinPolicy
          : undefined,
      oneWinPerRound:
        typeof parsed.oneWinPerRound === 'boolean' ? parsed.oneWinPerRound : undefined,
      columnSongs: parsed.columnSongs != null ? normalizeColumnSongs(parsed.columnSongs) : undefined,
      columnSongsOff:
        typeof parsed.columnSongsOff === 'boolean' ? parsed.columnSongsOff : undefined,
      listSongs: parsed.listSongs != null ? normalizeListSongs(parsed.listSongs) : undefined,
      listSongsOff: typeof parsed.listSongsOff === 'boolean' ? parsed.listSongsOff : undefined,
      gameLayout:
        parsed.gameLayout != null ? normalizeGameLayout(parsed.gameLayout, 'classic') : undefined,
      autoCreatePlayedSpotifyPlaylist:
        typeof parsed.autoCreatePlayedSpotifyPlaylist === 'boolean'
          ? parsed.autoCreatePlayedSpotifyPlaylist
          : undefined,
      preferCleanRecordings:
        typeof parsed.preferCleanRecordings === 'boolean' ? parsed.preferCleanRecordings : undefined,
      printCardLogo: typeof parsed.printCardLogo === 'boolean' ? parsed.printCardLogo : undefined,
    };
}

export function loadHostPreferences(
  hostId: string | number | null | undefined,
): Partial<HostPreferencesV1> {
  if (hostId == null || String(hostId).trim() === '') return {};
  try {
    const raw = localStorage.getItem(storageKey(hostId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<HostPreferencesV1>;
    if (parsed.v !== 1) return {};
    return sanitizeHostPreferences(parsed);
  } catch {
    return {};
  }
}

export function saveHostPreferences(
  hostId: string | number | null | undefined,
  prefs: Partial<HostPreferencesV1>,
): void {
  if (hostId == null || String(hostId).trim() === '') return;
  const prev = { ...defaultHostPreferences(), ...loadHostPreferences(hostId), ...prefs, v: 1 as const };
  try {
    localStorage.setItem(storageKey(hostId), JSON.stringify(prev));
  } catch {
    /* ignore quota */
  }
}
