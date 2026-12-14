/**
 * Host-wide round length. Defaults match the old 15-per-column and 75-song list.
 * Turning a requirement off uses the card floor (5 per column, 25 in a list, 24 with a free center).
 */

const COLUMN_SONGS_MIN = 5;
const COLUMN_SONGS_MAX = 15;
const COLUMN_SONGS_DEFAULT = 15;
const LIST_SONGS_MIN = 25;
const LIST_SONGS_MAX = 75;
const LIST_SONGS_DEFAULT = 75;
const ONE_LIST_PLAYLIST_MAX = 12;

function clampInt(raw, min, max, fallback) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeColumnSongs(raw) {
  return clampInt(raw, COLUMN_SONGS_MIN, COLUMN_SONGS_MAX, COLUMN_SONGS_DEFAULT);
}

function normalizeListSongs(raw) {
  return clampInt(raw, LIST_SONGS_MIN, LIST_SONGS_MAX, LIST_SONGS_DEFAULT);
}

function roundPoolLayout(raw, playlistCount) {
  if (raw === 'one_list') return 'one_list';
  // Five columns only when this round actually has five playlists.
  return Number(playlistCount) === 5 ? 'columns' : 'one_list';
}

/**
 * How many songs are called from each column playlist, including the center.
 * A free center only removes a card square. Those songs are still called.
 */
function resolveColumnSongs(opts = {}) {
  const off = opts.columnSongsOff === true;
  const slots = off ? COLUMN_SONGS_MIN : normalizeColumnSongs(opts.columnSongs);
  return { slots, sideMin: slots, centerMin: slots };
}

/**
 * One-list rounds: the number is both the minimum and the cap.
 * Off keeps a 75-song cap and only lowers the minimum to 25 (24 with a free center).
 */
function resolveListSongs(opts = {}) {
  const floor = opts.freeSpace === true ? 24 : LIST_SONGS_MIN;
  if (opts.listSongsOff === true) {
    return { min: floor, cap: LIST_SONGS_DEFAULT };
  }
  const n = normalizeListSongs(opts.listSongs);
  const min = opts.freeSpace === true && n <= LIST_SONGS_MIN ? floor : n;
  return { min, cap: n };
}

function playlistCountAllowed(count, layout) {
  const n = Math.round(Number(count) || 0);
  if (layout === 'columns') return n === 5;
  return n >= 1 && n <= ONE_LIST_PLAYLIST_MAX;
}

module.exports = {
  COLUMN_SONGS_MIN,
  COLUMN_SONGS_MAX,
  COLUMN_SONGS_DEFAULT,
  LIST_SONGS_MIN,
  LIST_SONGS_MAX,
  LIST_SONGS_DEFAULT,
  ONE_LIST_PLAYLIST_MAX,
  normalizeColumnSongs,
  normalizeListSongs,
  roundPoolLayout,
  resolveColumnSongs,
  resolveListSongs,
  playlistCountAllowed,
};
