import { API_BASE } from '../config';

const JWT_KEY = 'tempo_player_jwt';

export type PlayerAccountUser = {
  id: number;
  email: string;
  displayName: string;
  avatar?: string;
  createdAt?: string;
};

export type PlayerStats = {
  gamesJoined: number;
  marksMade: number;
  bingosCalled: number;
  bingosWon: number;
  updatedAt?: string | null;
};

export type PlayerRoundHistory = {
  roomId: string;
  roundToken: string;
  marksCount: number;
  bingoCalled: boolean;
  bingoWon: boolean;
  startedAt?: string | null;
  endedAt?: string | null;
  /** Rounds in this room on the same night. */
  roundCount?: number;
};

export type PlayerAchievement = {
  id: string;
  title: string;
  unlockedAt?: string | null;
};

export function getPlayerJwt(): string | null {
  try {
    return localStorage.getItem(JWT_KEY);
  } catch {
    return null;
  }
}

export function setPlayerJwt(token: string): void {
  try {
    localStorage.setItem(JWT_KEY, token);
  } catch {
    /* ignore */
  }
}

export function clearPlayerJwt(): void {
  try {
    localStorage.removeItem(JWT_KEY);
  } catch {
    /* ignore */
  }
}

export function playerFetch(input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const t = getPlayerJwt();
  if (t) headers.set('Authorization', `Bearer ${t}`);
  return fetch(input, { credentials: 'include', ...init, headers });
}

const LK_URL_KEY = 'lk_accounts_url';

function rememberLkUrl(url: string | undefined): void {
  if (!url) return;
  try {
    localStorage.setItem(LK_URL_KEY, url.replace(/\/$/, ''));
  } catch {
    /* ignore */
  }
}

function readLkUrl(): string {
  try {
    return localStorage.getItem(LK_URL_KEY) || '';
  } catch {
    return '';
  }
}

/** Copy a Game of Tones login into the shared cookie. Failure leaves the game login alone. */
export async function redeemLkExchange(accountsUrl?: string, exchange?: string): Promise<void> {
  if (!accountsUrl || !exchange) return;
  rememberLkUrl(accountsUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    await fetch(`${accountsUrl.replace(/\/$/, '')}/v1/session`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: exchange }),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function bridgeLkSession(): Promise<void> {
  try {
    const res = await playerFetch(`${API_BASE || ''}/api/player/lk-bridge`, { method: 'POST' });
    const j = (await res.json().catch(() => ({}))) as { lkAccountsUrl?: string; lkExchange?: string };
    await redeemLkExchange(j.lkAccountsUrl, j.lkExchange);
  } catch {
    /* the game session is already valid */
  }
}

export async function fetchPlayerSession(): Promise<{
  user: PlayerAccountUser | null;
  stats: PlayerStats | null;
  recentRounds: PlayerRoundHistory[];
  achievements: PlayerAchievement[];
  playerToken?: string;
}> {
  const res = await playerFetch(`${API_BASE || ''}/api/player/me`);
  if (!res.ok) {
    return { user: null, stats: null, recentRounds: [], achievements: [] };
  }
  const j = (await res.json()) as {
    user?: PlayerAccountUser | null;
    stats?: PlayerStats | null;
    recentRounds?: PlayerRoundHistory[];
    achievements?: PlayerAchievement[];
    playerToken?: string;
    lkBridge?: boolean;
  };
  if (j.playerToken) setPlayerJwt(j.playerToken);
  if (j.user && j.lkBridge) void bridgeLkSession();
  return {
    user: j.user ?? null,
    stats: j.stats ?? null,
    recentRounds: j.recentRounds ?? [],
    achievements: Array.isArray(j.achievements) ? j.achievements : [],
    playerToken: j.playerToken,
  };
}

export async function playerLogout(): Promise<void> {
  const lkUrl = readLkUrl();
  clearPlayerJwt();
  try {
    await playerFetch(`${API_BASE || ''}/api/player/logout`, { method: 'POST' });
  } catch {
    /* ignore */
  }
  if (!lkUrl) return;
  try {
    await fetch(`${lkUrl}/v1/logout`, { method: 'POST', credentials: 'include' });
  } catch {
    /* Game of Tones already cleared its own session */
  }
}

export async function changePlayerPassword(currentPassword: string, newPassword: string): Promise<string> {
  const res = await playerFetch(`${API_BASE || ''}/api/player/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new Error(body.message || 'Could not change the password');
  return body.message || 'Password updated.';
}

export async function updatePlayerDisplayName(displayName: string): Promise<{
  user: PlayerAccountUser;
}> {
  return updatePlayerProfile({ displayName });
}

export async function updatePlayerProfile(patch: {
  displayName?: string;
  avatar?: string;
  dataUrl?: string;
  imageUrl?: string;
}): Promise<{ user: PlayerAccountUser }> {
  const body: Record<string, string> = {};
  if (patch.displayName != null) body.displayName = patch.displayName.trim();
  if (patch.avatar !== undefined) body.avatar = patch.avatar;
  if (patch.dataUrl) body.dataUrl = patch.dataUrl;
  if (patch.imageUrl) body.imageUrl = patch.imageUrl;
  const res = await playerFetch(`${API_BASE || ''}/api/player/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => ({}))) as { user?: PlayerAccountUser; message?: string };
  if (!res.ok || !j.user) {
    throw new Error(j.message || 'Could not update profile');
  }
  return { user: j.user };
}
