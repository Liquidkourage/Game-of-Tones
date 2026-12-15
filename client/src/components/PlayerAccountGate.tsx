import React, { useEffect, useId, useRef, useState } from 'react';
import { API_BASE } from '../config';
import {
  PlayerAccountUser,
  PlayerAchievement,
  PlayerStats,
  PlayerRoundHistory,
  playerFetch,
  bridgeLkSession,
  redeemLkExchange,
  setPlayerJwt,
  updatePlayerProfile,
} from '../utils/playerFetch';
import { readGuestAvatar, writeGuestAvatar } from '../utils/playerAvatars';
import PlayerAvatarPicker from './PlayerAvatarPicker';

type Mode = 'login' | 'signup' | 'guest';
export type PlayerUiTheme = 'dark' | 'light';

const AI_DISCLOSURE_COPY =
  'While Game of Tones was conceived, designed, and steered by creator Jay Borsom, its computer code was written entirely by generative AI development tools, which also performed much of the debugging, testing, and technical implementation under her direction.';

type Props = {
  onGuestContinue: (displayName: string, avatar?: string) => void;
  onAccountReady: (
    user: PlayerAccountUser,
    stats: PlayerStats | null,
    recentRounds: PlayerRoundHistory[],
    achievements?: PlayerAchievement[],
    roomName?: string,
  ) => void;
  initialMode?: Mode;
  theme?: PlayerUiTheme;
  onThemeChange?: (theme: PlayerUiTheme) => void;
  /** Prefill guest name from URL/home — not enough to skip the gate alone. */
  initialGuestName?: string;
  initialError?: string | null;
};

const PlayerAccountGate: React.FC<Props> = ({
  onGuestContinue,
  onAccountReady,
  initialMode = 'login',
  theme = 'dark',
  onThemeChange,
  initialGuestName = '',
  initialError = null,
}) => {
  const [mode, setMode] = useState<Mode>(() => {
    // Explicit Sign in / Sign up from More must win over guest-name prefill.
    if (initialMode === 'login' || initialMode === 'signup') return initialMode;
    return initialGuestName.trim() ? 'guest' : initialMode;
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [guestName, setGuestName] = useState(() => initialGuestName.trim());
  const [avatarDraft, setAvatarDraft] = useState(() => readGuestAvatar());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => initialError);
  const [accountsUrl, setAccountsUrl] = useState('');
  const [sharedName, setSharedName] = useState('');
  const [resetNote, setResetNote] = useState('');
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const disclosureBtnRef = useRef<HTMLButtonElement | null>(null);
  const disclosureCloseRef = useRef<HTMLButtonElement | null>(null);
  const disclosureTitleId = useId();
  const light = theme === 'light';

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    const n = initialGuestName.trim();
    if (n) setGuestName((prev) => prev || n);
  }, [initialGuestName]);

  useEffect(() => {
    if (!disclosureOpen) return;
    disclosureCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDisclosureOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [disclosureOpen]);

  const closeDisclosure = () => {
    setDisclosureOpen(false);
    window.setTimeout(() => disclosureBtnRef.current?.focus(), 0);
  };

  useEffect(() => {
    let cancel = false;
    void fetch(`${API_BASE || ''}/api/player/lk-public`)
      .then((res) => res.json())
      .then((body) => {
        if (!cancel && body && typeof body.lkAccountsUrl === 'string') setAccountsUrl(body.lkAccountsUrl);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!accountsUrl) return;
    let cancel = false;
    void fetch(`${accountsUrl}/v1/me`, { credentials: 'include' })
      .then((res) => res.json())
      .then((body) => {
        const name = body && body.user && typeof body.user.displayName === 'string'
          ? body.user.displayName.trim()
          : '';
        if (cancel || !name) return;
        setSharedName(name);
        setGuestName((prev) => prev.trim() ? prev : name);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [accountsUrl]);

  const sendReset = async () => {
    if (!accountsUrl || !email.trim()) {
      setResetNote('Enter the email on the account.');
      return;
    }
    setBusy(true);
    setResetNote('');
    try {
      const res = await fetch(`${accountsUrl}/v1/password/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not send the reset email.');
      setResetNote(body.message || 'If that email has an account, we sent a reset link.');
    } catch (err) {
      setResetNote(err instanceof Error ? err.message : 'Could not send the reset email.');
    } finally {
      setBusy(false);
    }
  };

  const submitAccount = async () => {
    setBusy(true);
    setError(null);
    try {
      const path = mode === 'signup' ? '/api/player/signup' : '/api/player/login';
      const body =
        mode === 'signup'
          ? { email, password, displayName: displayName.trim() || undefined }
          : { email, password };
      const res = await playerFetch(`${API_BASE || ''}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((j && j.message) || `Could not ${mode === 'signup' ? 'sign up' : 'sign in'}`);
        return;
      }
      if (j.token) setPlayerJwt(String(j.token));
      if (j.lkAccountsUrl && j.lkExchange) void redeemLkExchange(j.lkAccountsUrl, j.lkExchange);
      else if (j.lkBridge) void bridgeLkSession();
      if (j.user) {
        const user = j.user as PlayerAccountUser;
        if (avatarDraft && mode === 'signup') {
          try {
            const { user: updated } = await updatePlayerProfile({ avatar: avatarDraft });
            writeGuestAvatar(updated.avatar || avatarDraft);
            onAccountReady(
              updated,
              j.stats ?? null,
              j.recentRounds ?? [],
              Array.isArray(j.achievements) ? j.achievements : [],
              guestName.trim() || updated.displayName,
            );
            return;
          } catch {
            /* fall through with signup user */
          }
        }
        if (user.avatar) writeGuestAvatar(user.avatar);
        else if (avatarDraft) writeGuestAvatar(avatarDraft);
        onAccountReady(
          user,
          j.stats ?? null,
          j.recentRounds ?? [],
          Array.isArray(j.achievements) ? j.achievements : [],
          guestName.trim() || user.displayName,
        );
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 10,
    border: light ? '1px solid rgba(15, 23, 42, 0.18)' : '1px solid rgba(255,255,255,0.25)',
    background: light ? 'rgba(255,255,255,0.95)' : 'rgba(0,0,0,0.35)',
    color: light ? '#0f172a' : '#fff',
    boxSizing: 'border-box',
  };

  return (
    <div
      className={`player-account-gate${light ? ' player-account-gate--light' : ''}`}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: light ? 'rgba(244, 246, 251, 0.96)' : 'rgba(0,0,0,0.88)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div className="player-account-gate__stack">
      <div
        className="player-account-gate__card"
        style={{
          width: 'min(92vw, 440px)',
          background: light ? 'rgba(255,255,255,0.96)' : 'rgba(255,255,255,0.07)',
          border: light ? '1px solid rgba(15, 23, 42, 0.12)' : '1px solid rgba(255,255,255,0.16)',
          borderRadius: 16,
          padding: 20,
          color: light ? '#0f172a' : '#fff',
          boxShadow: light ? '0 16px 40px rgba(15, 23, 42, 0.12)' : undefined,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 6,
          }}
        >
          <h3 style={{ margin: 0, fontSize: '1.35rem' }}>Join the game</h3>
          {onThemeChange ? (
            <div
              role="group"
              aria-label="Appearance"
              style={{
                display: 'inline-flex',
                gap: 4,
                padding: 3,
                borderRadius: 999,
                border: light ? '1px solid rgba(15,23,42,0.15)' : '1px solid rgba(255,255,255,0.2)',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                className={theme === 'dark' ? 'btn-primary' : 'btn-secondary'}
                aria-pressed={theme === 'dark'}
                onClick={() => onThemeChange('dark')}
                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
              >
                Dark
              </button>
              <button
                type="button"
                className={theme === 'light' ? 'btn-primary' : 'btn-secondary'}
                aria-pressed={theme === 'light'}
                onClick={() => onThemeChange('light')}
                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
              >
                Light
              </button>
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16, marginTop: 12 }}>
          {(['login', 'signup', 'guest'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={mode === m ? 'btn-primary' : 'btn-secondary'}
              style={{ flex: 1, textTransform: 'capitalize' }}
              onClick={() => setMode(m)}
            >
              {m === 'guest' ? 'Guest' : m === 'login' ? 'Sign in' : 'Sign up'}
            </button>
          ))}
        </div>

        {mode === 'guest' ? (
          <>
            <label style={{ display: 'block', marginBottom: 8, fontSize: '0.9rem' }}>Display name</label>
            {sharedName && guestName.trim() && guestName.trim() !== sharedName ? (
              <button
                type="button"
                className="btn-secondary"
                style={{ width: '100%', marginBottom: 8, minHeight: 44 }}
                onClick={() => setGuestName(sharedName)}
              >
                Use this name
              </button>
            ) : null}
            <input
              type="text"
              placeholder="Your name"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const name = guestName.trim();
                  if (name) {
                    writeGuestAvatar(avatarDraft);
                    onGuestContinue(name, avatarDraft);
                  }
                }
              }}
              autoFocus
              style={inputStyle}
            />
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: '0.9rem', marginBottom: 8 }}>Avatar</div>
              <PlayerAvatarPicker
                value={avatarDraft}
                name={guestName}
                signedIn={false}
                onChange={setAvatarDraft}
              />
            </div>
            {error ? (
              <p
                style={{ color: light ? '#b91c1c' : '#ff8888', margin: '12px 0 0', fontSize: '0.9rem' }}
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%', marginTop: 14 }}
              disabled={!guestName.trim()}
              onClick={() => {
                writeGuestAvatar(avatarDraft);
                onGuestContinue(guestName.trim(), avatarDraft);
              }}
            >
              Continue as guest
            </button>
          </>
        ) : (
          <>
            {mode === 'signup' ? (
              <>
                <label style={{ display: 'block', marginBottom: 8, fontSize: '0.9rem' }}>Display name</label>
                <input
                  type="text"
                  placeholder="How hosts see you"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  style={{ ...inputStyle, marginBottom: 12 }}
                />
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: '0.9rem', marginBottom: 8 }}>Avatar</div>
                  <PlayerAvatarPicker
                    value={avatarDraft}
                    name={displayName}
                    signedIn={false}
                    onChange={setAvatarDraft}
                  />
                </div>
              </>
            ) : null}
            <label style={{ display: 'block', marginBottom: 8, fontSize: '0.9rem' }}>Email</label>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ ...inputStyle, marginBottom: 12 }}
            />
            <label style={{ display: 'block', marginBottom: 8, fontSize: '0.9rem' }}>Password</label>
            <input
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitAccount();
              }}
              style={inputStyle}
            />
            {error ? (
              <p
                style={{ color: light ? '#b91c1c' : '#ff8888', margin: '10px 0 0', fontSize: '0.9rem' }}
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%', marginTop: 14 }}
              disabled={busy || !email.trim() || password.length < 8}
              onClick={() => void submitAccount()}
            >
              {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
            </button>
            <p style={{ margin: '12px 0 0', fontSize: '0.82rem', opacity: 0.7 }}>
              Password must be at least 8 characters.
            </p>
            {mode === 'login' && accountsUrl ? (
              <button
                type="button"
                className="btn-secondary"
                style={{ width: '100%', marginTop: 10, minHeight: 44 }}
                disabled={busy}
                onClick={() => void sendReset()}
              >
                Email me a reset link
              </button>
            ) : null}
            {resetNote ? (
              <p style={{ margin: '10px 0 0', fontSize: '0.9rem' }} role="status">{resetNote}</p>
            ) : null}
          </>
        )}
      </div>

      <button
        ref={disclosureBtnRef}
        type="button"
        className="player-account-gate__disclosure-btn"
        aria-haspopup="dialog"
        aria-expanded={disclosureOpen}
        aria-controls="player-ai-disclosure-modal"
        onClick={() => setDisclosureOpen(true)}
      >
        Disclosures & Credits
      </button>
      </div>

      {disclosureOpen ? (
        <div
          id="player-ai-disclosure-modal"
          className="player-account-gate__disclosure-modal"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDisclosure();
          }}
        >
          <div
            className="player-account-gate__disclosure-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby={disclosureTitleId}
          >
            <div className="player-account-gate__disclosure-header">
              <h4 id={disclosureTitleId}>Disclosures & Credits</h4>
              <button
                ref={disclosureCloseRef}
                type="button"
                className="player-account-gate__disclosure-close"
                aria-label="Close"
                onClick={closeDisclosure}
              >
                ×
              </button>
            </div>
            <div className="player-account-gate__disclosure-body">
              <p>{AI_DISCLOSURE_COPY}</p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default PlayerAccountGate;
