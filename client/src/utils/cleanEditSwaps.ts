export type CleanEditMatch = {
  id: string;
  name: string;
  artist: string;
  albumId?: string;
  duration_ms?: number;
};

export type CleanEditProposal = {
  fromId: string;
  fromName: string;
  fromArtist: string;
  confidence: 'high' | 'low' | 'none';
  source?: 'pool' | 'spotify';
  reason?: string;
  match?: CleanEditMatch;
};

export type SongLike = {
  id: string;
  name: string;
  artist: string;
  duration?: number;
  explicit?: boolean;
  sourcePlaylistId?: string;
  sourcePlaylistName?: string;
  originPlaylistName?: string;
  spotifyContextPlaylistId?: string;
  albumId?: string;
  spotifyContextAlbumId?: string;
  youtubeMusic?: boolean;
  appleMusic?: boolean;
  cleanEditPlayback?: 'album';
  spotifyTrackName?: string;
  spotifyTrackArtist?: string;
  replacedExplicitId?: string;
  customSongName?: string | null;
  customArtistName?: string | null;
  requestedBy?: string;
  requestedByNames?: string[];
  youtubeRawTitle?: string;
  catalogDisplayVerified?: boolean;
};

const MEMORY_PREFIX = 'got-clean-swaps-v1';

export function cleanSwapMemoryKey(hostId: string | number): string {
  return `${MEMORY_PREFIX}:${String(hostId)}`;
}

export function loadRememberedCleanSwaps(hostId: string | number | null | undefined): Record<string, CleanEditProposal> {
  if (hostId == null || String(hostId).trim() === '') return {};
  try {
    const raw = localStorage.getItem(cleanSwapMemoryKey(hostId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CleanEditProposal>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRememberedCleanSwaps(
  hostId: string | number,
  swaps: Record<string, CleanEditProposal>,
): void {
  try {
    localStorage.setItem(cleanSwapMemoryKey(hostId), JSON.stringify(swaps));
  } catch {
    /* ignore */
  }
}

/** Replace accepted explicit tracks. A clean track already in the round is kept once. */
export function applyCleanEditProposals<T extends SongLike>(songs: T[], accepted: CleanEditProposal[]): T[] {
  const byFrom = new Map(
    accepted.filter((row) => row.match && row.fromId).map((row) => [row.fromId, row]),
  );
  if (byFrom.size === 0) return songs;
  const next: T[] = [];
  const seen = new Set<string>();
  for (const song of songs) {
    const proposal = byFrom.get(song.id);
    if (!proposal?.match) {
      if (!seen.has(song.id)) {
        seen.add(song.id);
        next.push(song);
      }
      continue;
    }
    if (proposal.source === 'pool') {
      const existing = songs.find((row) => row.id === proposal.match!.id);
      const replacement = existing ? { ...existing, name: song.name, artist: song.artist } : null;
      if (replacement && !seen.has(replacement.id)) {
        seen.add(replacement.id);
        next.push(replacement as T);
      }
      continue;
    }
    const albumId = proposal.match.albumId;
    const duration = proposal.match.duration_ms;
    const replacement = {
      ...song,
      id: proposal.match.id,
      explicit: false,
      ...(duration && duration > 0 ? { duration } : {}),
      ...(albumId
        ? {
            albumId,
            spotifyContextAlbumId: albumId,
            cleanEditPlayback: 'album' as const,
          }
        : {}),
      spotifyTrackName: proposal.match.name,
      spotifyTrackArtist: proposal.match.artist,
      replacedExplicitId: song.id,
    };
    if (!seen.has(replacement.id)) {
      seen.add(replacement.id);
      next.push(replacement);
    }
  }
  return next;
}
