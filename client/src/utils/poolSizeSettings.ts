/** Keep in sync with server/game/poolSizeSettings.js */

export const COLUMN_SONGS_MIN = 5;
export const COLUMN_SONGS_MAX = 15;
export const COLUMN_SONGS_DEFAULT = 15;
export const LIST_SONGS_MIN = 25;
export const LIST_SONGS_MAX = 75;
export const LIST_SONGS_DEFAULT = 75;
export const ONE_LIST_PLAYLIST_MAX = 12;

export type RoundPoolLayout = 'columns' | 'one_list';

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeColumnSongs(raw: unknown): number {
  return clampInt(raw, COLUMN_SONGS_MIN, COLUMN_SONGS_MAX, COLUMN_SONGS_DEFAULT);
}

export function normalizeListSongs(raw: unknown): number {
  return clampInt(raw, LIST_SONGS_MIN, LIST_SONGS_MAX, LIST_SONGS_DEFAULT);
}

export function roundPoolLayout(raw: unknown, playlistCount: number): RoundPoolLayout {
  if (raw === 'one_list') return 'one_list';
  // Five columns only when this round actually has five playlists.
  // Fewer or more still blend into one list, even if Five columns was selected.
  return playlistCount === 5 ? 'columns' : 'one_list';
}

export function resolveColumnSongs(opts: {
  columnSongs?: unknown;
  columnSongsOff?: boolean;
  freeSpace?: boolean;
}): { slots: number; sideMin: number; centerMin: number } {
  const slots = opts.columnSongsOff ? COLUMN_SONGS_MIN : normalizeColumnSongs(opts.columnSongs);
  return { slots, sideMin: slots, centerMin: slots };
}

export function resolveListSongs(opts: {
  listSongs?: unknown;
  listSongsOff?: boolean;
  freeSpace?: boolean;
}): { min: number; cap: number } {
  const floor = opts.freeSpace ? 24 : LIST_SONGS_MIN;
  if (opts.listSongsOff) return { min: floor, cap: LIST_SONGS_DEFAULT };
  const n = normalizeListSongs(opts.listSongs);
  const min = opts.freeSpace && n <= LIST_SONGS_MIN ? floor : n;
  return { min, cap: n };
}

export function playlistCountAllowed(count: number, layout: RoundPoolLayout): boolean {
  const n = Math.round(Number(count) || 0);
  if (layout === 'columns') return n === 5;
  return n >= 1 && n <= ONE_LIST_PLAYLIST_MAX;
}
