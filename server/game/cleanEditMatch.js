/**
 * Match an explicit track to a different, non-explicit recording of the same song.
 * A clean edit is a different Spotify id. Live, remix, and karaoke versions are not a match.
 */

const REJECT_WORD =
  /\b(live|remix|mix|acoustic|karaoke|nightcore|instrumental|cover|commentary|demo|sped\s*up|slowed)\b/i;
const CLEAN_HINT = /\b(clean|radio edit|radio version|no rap)\b/i;

function normalizeLabel(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function primaryArtist(artist) {
  return String(artist || '')
    .split(/\s*(?:,|&|feat\.?|ft\.?|featuring)\s*/i)[0]
    .trim();
}

/** Title used for identity: drop edition tags, not the song name. */
function editionStrippedTitle(raw) {
  return String(raw || '')
    .replace(/\((?:explicit|clean|radio edit|radio version|remaster(?:ed)?[^)]*)\)/gi, ' ')
    .replace(/\[(?:explicit|clean|radio edit|radio version)\]/gi, ' ')
    .replace(/\s*-\s*(?:explicit|clean|radio edit|radio version)\s*$/i, ' ')
    .replace(/\s*-\s*\d{4}\s*remaster(?:ed)?\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function songDurationMs(song) {
  const n = Number(song?.duration_ms ?? song?.duration);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function classifyCleanCandidate(original, candidate) {
  if (!original || !candidate) return null;
  const fromId = String(original.id || '').trim();
  const toId = String(candidate.id || '').trim();
  if (!fromId || !toId || fromId === toId) return null;
  if (candidate.explicit === true) return null;
  const titleA = normalizeLabel(editionStrippedTitle(original.name || original.customSongName));
  const titleB = normalizeLabel(editionStrippedTitle(candidate.name));
  const artistA = normalizeLabel(primaryArtist(original.artist || original.customArtistName));
  const artistB = normalizeLabel(primaryArtist(candidate.artist));
  if (!titleA || !titleB || !artistA || !artistB) return null;
  if (titleA !== titleB || artistA !== artistB) return null;
  const raw = String(candidate.name || '');
  const origRaw = String(original.name || '');
  if (REJECT_WORD.test(raw) && !REJECT_WORD.test(origRaw)) return null;
  const hint = CLEAN_HINT.test(raw);
  const durA = songDurationMs(original);
  const durB = songDurationMs(candidate);
  const durClose = durA != null && durB != null && Math.abs(durA - durB) <= 20000;
  if (hint || durClose) return 'high';
  return 'low';
}

function pickBestCleanCandidate(original, candidates) {
  let best = null;
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const confidence = classifyCleanCandidate(original, candidate);
    if (!confidence) continue;
    if (!best || (confidence === 'high' && best.confidence !== 'high')) {
      best = { song: candidate, confidence };
    }
  }
  return best;
}

function cleanSearchQuery(song) {
  const title = editionStrippedTitle(song?.name || song?.customSongName || '').replace(/"/g, '');
  const artist = primaryArtist(song?.artist || song?.customArtistName || '').replace(/"/g, '');
  if (!title) return '';
  return artist ? `track:"${title}" artist:"${artist}"` : `track:"${title}"`;
}

module.exports = {
  classifyCleanCandidate,
  pickBestCleanCandidate,
  cleanSearchQuery,
  editionStrippedTitle,
};
