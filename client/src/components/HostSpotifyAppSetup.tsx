import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { API_BASE } from '../config';
import { hostFetch } from '../utils/hostFetch';

type RedirectRow = { redirectUri: string; label?: string };

type SpotifyAppStatus = {
  hasOwnApp: boolean;
  clientIdPrefix: string | null;
  canEdit: boolean;
  dashboardUrl: string;
  redirectUris: RedirectRow[];
};

type Props = {
  onSaved?: () => void;
};

/**
 * Hosts paste their own Spotify Developer app so they are not one of the five
 * users on the shared platform app.
 */
const HostSpotifyAppSetup: React.FC<Props> = ({ onSaved }) => {
  const [status, setStatus] = useState<SpotifyAppStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/org/spotify-app`);
      const j = (await res.json().catch(() => ({}))) as SpotifyAppStatus & { message?: string };
      if (!res.ok) {
        setLoadError(j.message || `Could not load Spotify setup (${res.status})`);
        setStatus(null);
        return;
      }
      setStatus({
        hasOwnApp: !!j.hasOwnApp,
        clientIdPrefix: j.clientIdPrefix || null,
        canEdit: j.canEdit !== false,
        dashboardUrl: j.dashboardUrl || 'https://developer.spotify.com/dashboard',
        redirectUris: Array.isArray(j.redirectUris) ? j.redirectUris : [],
      });
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load Spotify setup');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const redirectUri = status?.redirectUris[0]?.redirectUri || '';
  let website = '';
  try {
    website = redirectUri ? new URL(redirectUri).origin : '';
  } catch {
    website = '';
  }

  const copyRedirect = async () => {
    if (!redirectUri) return;
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setSaveError('Could not copy. Select the address and copy it.');
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId.trim() || !clientSecret.trim()) return;
    setBusy(true);
    setSaveError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/org/spotify-app`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: string; hasOwnApp?: boolean; clientIdPrefix?: string };
      if (!res.ok) {
        setSaveError(j.message || `Could not save (${res.status})`);
        return;
      }
      setClientId('');
      setClientSecret('');
      setEditing(false);
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              hasOwnApp: true,
              clientIdPrefix: j.clientIdPrefix || clientId.trim().slice(0, 8),
            }
          : prev,
      );
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <section className="host-spotify-app">
        <p className="host-spotify-app__error" role="alert">
          {loadError}
        </p>
      </section>
    );
  }

  if (!status) {
    return (
      <section className="host-spotify-app" aria-busy="true">
        <p className="host-spotify-app__muted">
          <Loader2 className="host-spotify-app__spin" aria-hidden /> Loading Spotify setup…
        </p>
      </section>
    );
  }

  if (status.hasOwnApp && !editing) {
    return (
      <section className="host-spotify-app">
        <p className="host-spotify-app__saved" role="status">
          Your Spotify app is saved
          {status.clientIdPrefix ? ` (starts with ${status.clientIdPrefix})` : ''}. Connect Spotify next.
        </p>
        {status.canEdit ? (
          <button type="button" className="btn-secondary host-spotify-app__replace" onClick={() => setEditing(true)}>
            Replace app
          </button>
        ) : null}
      </section>
    );
  }

  if (!status.canEdit) {
    return (
      <section className="host-spotify-app">
        <p className="host-spotify-app__muted">
          The organization owner saves the Spotify app. After that, connect with your Premium account.
        </p>
      </section>
    );
  }

  return (
    <section className="host-spotify-app">
      <h3 className="host-spotify-app__title">Use your own Spotify app</h3>
      <p className="host-spotify-app__muted">
        The shared app only allows a few people. Your Premium account needs its own app. Do this once, then connect.
      </p>
      <ol className="host-spotify-app__steps">
        <li>
          Open the{' '}
          <a href={status.dashboardUrl} target="_blank" rel="noreferrer">
            Spotify developer dashboard
            <ExternalLink aria-hidden />
          </a>{' '}
          while logged into the Premium account you will play from. Choose <strong>Create app</strong> and fill in:
          <ul>
            <li>
              <strong>App name</strong> — TEMPO
            </li>
            <li>
              <strong>App description</strong> — Pulls user's playlists and creates a shuffled playlist
              combining random tracks from each selected playlist.
            </li>
            <li>
              Check <strong>Developer Terms of Service</strong>, then <strong>Create</strong>
            </li>
          </ul>
        </li>
        <li>
          Open <strong>Settings</strong> (Edit settings). Fill in only these, then <strong>Save</strong>:
          <ul>
            <li>
              <strong>Website</strong> — {website || 'the address of this site'}
            </li>
            <li>
              <strong>Redirect URIs</strong> — paste this exactly, then Add
              {redirectUri ? (
                <div className="host-spotify-app__uri-row">
                  <code className="host-spotify-app__uri">{redirectUri}</code>
                  <button type="button" className="btn-secondary host-spotify-app__copy" onClick={() => void copyRedirect()}>
                    {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ) : null}
            </li>
            <li>
              Leave <strong>Android package</strong> and <strong>Bundle ID</strong> empty
            </li>
          </ul>
        </li>
        <li>
          Still in Settings, open <strong>Users Management</strong> (some dashboards say Users and access). Choose{' '}
          <strong>Add new user</strong> and enter:
          <ul>
            <li>
              <strong>Name</strong> — your name
            </li>
            <li>
              <strong>Spotify email address</strong> — the email on the Premium account you will press Connect with
            </li>
          </ul>
          Add yourself even though you created the app. Add each other person who will connect on this same app. Spotify
          allows five.
        </li>
        <li>
          Back on the app page, copy <strong>Client ID</strong> and <strong>Client secret</strong> (View client secret)
          into the boxes below.
        </li>
      </ol>
      <form className="host-spotify-app__form" onSubmit={(e) => void save(e)}>
        <label className="host-spotify-app__label">
          Client ID
          <input
            className="input host-spotify-app__input"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        <label className="host-spotify-app__label">
          Client secret
          <input
            className="input host-spotify-app__input"
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
        {saveError ? (
          <p className="host-spotify-app__error" role="alert">
            {saveError}
          </p>
        ) : null}
        <div className="host-spotify-app__actions">
          <button type="submit" className="btn-primary" disabled={busy || !clientId.trim() || !clientSecret.trim()}>
            {busy ? <Loader2 className="host-spotify-app__spin" aria-hidden /> : null}
            Save Spotify app
          </button>
          {status.hasOwnApp ? (
            <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>
    </section>
  );
};

export default HostSpotifyAppSetup;
