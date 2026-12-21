import React, { useCallback, useEffect, useState } from 'react';
import { API_BASE } from '../../config';
import { hostFetch } from '../../utils/hostFetch';

export type HostTipJarLinks = {
  venmo?: string;
  cashapp?: string;
  paypal?: string;
  otherUrl?: string;
  otherLabel?: string;
};

export type HostCommunityChestConfig = {
  enabled: boolean;
  displayName?: string;
  blurb?: string;
  kofiUrl?: string;
  membershipUrl?: string;
};

export type HostTipJarConfig = {
  enabled: boolean;
  displayName?: string;
  /** Prefills Venmo "What's this for?" (and similar notes when supported). */
  deepLinkNote?: string;
  presetCents: number[];
  allowCustomAmount: boolean;
  links: HostTipJarLinks;
  stripeConnectAccountId?: string;
  stripeConnectChargesEnabled?: boolean;
  nightGoalCents?: number;
  communityChest?: HostCommunityChestConfig;
};

const DEFAULT_COMMUNITY_CHEST: HostCommunityChestConfig = {
  enabled: false,
  displayName: 'Kommunity Chest',
  blurb: 'Donations help community members in need — not a tip to the host.',
  kofiUrl: 'https://ko-fi.com/kommunitychest',
  membershipUrl: '',
};

const DEFAULT_TIP_JAR: HostTipJarConfig = {
  enabled: false,
  displayName: 'Tip the host',
  deepLinkNote: 'Tempo tip',
  presetCents: [300, 500, 1000],
  allowCustomAmount: true,
  links: {},
  nightGoalCents: 0,
  communityChest: { ...DEFAULT_COMMUNITY_CHEST },
};

function normalizeCommunityChest(raw: unknown): HostCommunityChestConfig {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    enabled: o.enabled === true,
    displayName:
      typeof o.displayName === 'string' && o.displayName.trim()
        ? o.displayName.trim()
        : DEFAULT_COMMUNITY_CHEST.displayName,
    blurb:
      typeof o.blurb === 'string' && o.blurb.trim()
        ? o.blurb.trim()
        : DEFAULT_COMMUNITY_CHEST.blurb,
    kofiUrl:
      typeof o.kofiUrl === 'string' && o.kofiUrl.trim()
        ? o.kofiUrl.trim()
        : DEFAULT_COMMUNITY_CHEST.kofiUrl,
    membershipUrl: typeof o.membershipUrl === 'string' ? o.membershipUrl.trim() : '',
  };
}

function centsToDollarsLabel(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

type HostTipJarPanelProps = {
  className?: string;
};

const HostTipJarPanel: React.FC<HostTipJarPanelProps> = ({ className }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [tipJar, setTipJar] = useState<HostTipJarConfig>(DEFAULT_TIP_JAR);
  const [presetsText, setPresetsText] = useState('3, 5, 10');
  const [nightGoalDollars, setNightGoalDollars] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/org/tip-jar`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || 'Could not load tip jar');
      }
      const tj = data.tipJar && typeof data.tipJar === 'object' ? data.tipJar : DEFAULT_TIP_JAR;
      setTipJar({
        enabled: tj.enabled === true,
        displayName: tj.displayName || 'Tip the host',
        deepLinkNote: tj.deepLinkNote || 'Tempo tip',
        presetCents: Array.isArray(tj.presetCents) ? tj.presetCents : [300, 500, 1000],
        allowCustomAmount: tj.allowCustomAmount !== false,
        links: tj.links && typeof tj.links === 'object' ? tj.links : {},
        stripeConnectAccountId: tj.stripeConnectAccountId,
        stripeConnectChargesEnabled: tj.stripeConnectChargesEnabled === true,
        nightGoalCents: Math.max(0, Math.round(Number(tj.nightGoalCents) || 0)),
        communityChest: normalizeCommunityChest(tj.communityChest),
      });
      const goalCents = Math.max(0, Math.round(Number(tj.nightGoalCents) || 0));
      setNightGoalDollars(goalCents > 0 ? (goalCents / 100).toString() : '');
      setPresetsText(
        (Array.isArray(tj.presetCents) ? tj.presetCents : [300, 500, 1000])
          .map((c: number) => (c / 100).toString())
          .join(', '),
      );
      setStripeConfigured(data.stripeConfigured === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load tip jar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const parsePresets = (text: string): number[] => {
    return text
      .split(/[,\s]+/)
      .map((p) => Math.round(Number(p) * 100))
      .filter((c) => Number.isFinite(c) && c >= 100 && c <= 10000)
      .slice(0, 6);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const presetCents = parsePresets(presetsText);
      const goalDollars = Number(nightGoalDollars);
      const nightGoalCents =
        Number.isFinite(goalDollars) && goalDollars > 0 ? Math.round(goalDollars * 100) : 0;
      const body = {
        ...tipJar,
        presetCents: presetCents.length ? presetCents : [300, 500, 1000],
        nightGoalCents,
      };
      const res = await hostFetch(`${API_BASE || ''}/api/org/tip-jar`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || 'Save failed');
      const tj = data.tipJar || body;
      const savedLinks = (tj.links && typeof tj.links === 'object' ? tj.links : {}) as HostTipJarLinks;
      const dropped: string[] = [];
      for (const [key, label] of [
        ['venmo', 'Venmo'],
        ['cashapp', 'Cash App'],
        ['paypal', 'PayPal'],
        ['otherUrl', 'Other tip URL'],
      ] as const) {
        const before = String(tipJar.links[key] || '').trim();
        const after = String(savedLinks[key] || '').trim();
        if (before && !after) dropped.push(label);
      }
      setTipJar({
        enabled: tj.enabled === true,
        displayName: tj.displayName || 'Tip the host',
        deepLinkNote: tj.deepLinkNote || body.deepLinkNote || 'Tempo tip',
        presetCents: Array.isArray(tj.presetCents) ? tj.presetCents : body.presetCents,
        allowCustomAmount: tj.allowCustomAmount !== false,
        links: savedLinks,
        stripeConnectAccountId: tj.stripeConnectAccountId,
        stripeConnectChargesEnabled: tj.stripeConnectChargesEnabled === true,
        nightGoalCents: Math.max(0, Math.round(Number(tj.nightGoalCents ?? body.nightGoalCents) || 0)),
        communityChest: normalizeCommunityChest(tj.communityChest ?? body.communityChest),
      });
      const savedGoal = Math.max(0, Math.round(Number(tj.nightGoalCents ?? body.nightGoalCents) || 0));
      setNightGoalDollars(savedGoal > 0 ? (savedGoal / 100).toString() : '');
      if (dropped.length) {
        setError(
          `${dropped.join(', ')} link was not saved — use a full URL (e.g. https://venmo.com/YourName) or just your handle.`,
        );
      }
      const wantedKofi = String(tipJar.communityChest?.kofiUrl || '').trim();
      const savedKofi = String(
        (tj.communityChest && typeof tj.communityChest === 'object'
          ? (tj.communityChest as HostCommunityChestConfig).kofiUrl
          : '') || '',
      ).trim();
      if (tipJar.communityChest?.enabled && wantedKofi && !savedKofi) {
        setError(
          'Kommunity Chest Ko-fi URL was not saved — use https://ko-fi.com/yourpage (or just the page name).',
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const startConnect = async () => {
    setOnboarding(true);
    setError(null);
    try {
      const returnPath =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search || ''}`
          : '/org';
      const res = await hostFetch(`${API_BASE || ''}/api/org/tip-jar/stripe-connect/onboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnPath }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || 'Could not start Stripe Connect');
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      throw new Error('No onboarding URL returned');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connect onboarding failed');
      setOnboarding(false);
    }
  };

  const setLink = (key: keyof HostTipJarLinks, value: string) => {
    setTipJar((prev) => ({
      ...prev,
      links: { ...prev.links, [key]: value },
    }));
  };

  const setCommunityChest = <K extends keyof HostCommunityChestConfig>(
    key: K,
    value: HostCommunityChestConfig[K],
  ) => {
    setTipJar((prev) => ({
      ...prev,
      communityChest: {
        ...DEFAULT_COMMUNITY_CHEST,
        ...(prev.communityChest || {}),
        [key]: value,
      },
    }));
  };

  if (loading) {
    return (
      <div className={className}>
        <p className="host-muted">Loading tip jar…</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <h3 style={{ margin: '0 0 6px', fontSize: '1rem', color: '#fff' }}>Tip jar</h3>
      <p className="host-muted" style={{ marginTop: 0, marginBottom: 12 }}>
        Players can tip you from their phone. Card tips go to your Stripe account (Tempo takes no cut).
        Venmo / Cash App / PayPal links open your apps.
      </p>

      {error ? (
        <p style={{ color: '#ff9e6e', fontSize: '0.85rem', marginBottom: 10 }}>{error}</p>
      ) : null}

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
          color: '#e8e8e8',
          fontSize: '0.9rem',
        }}
      >
        <input
          type="checkbox"
          checked={tipJar.enabled}
          onChange={(e) => setTipJar((p) => ({ ...p, enabled: e.target.checked }))}
        />
        Enable tipping for players
      </label>

      <label className="host-field" style={{ display: 'block', marginBottom: 10 }}>
        <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
          Button label
        </span>
        <input
          type="text"
          value={tipJar.displayName || ''}
          onChange={(e) => setTipJar((p) => ({ ...p, displayName: e.target.value }))}
          placeholder="Tip the host"
          maxLength={60}
          style={{ width: '100%', maxWidth: 360 }}
        />
      </label>

      <label className="host-field" style={{ display: 'block', marginBottom: 10 }}>
        <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
          Tip note (Venmo “What’s this for?”)
        </span>
        <input
          type="text"
          value={tipJar.deepLinkNote || ''}
          onChange={(e) => setTipJar((p) => ({ ...p, deepLinkNote: e.target.value }))}
          placeholder="Tempo tip"
          maxLength={80}
          style={{ width: '100%', maxWidth: 360 }}
        />
      </label>

      <label className="host-field" style={{ display: 'block', marginBottom: 10 }}>
        <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
          Preset amounts (USD, comma-separated)
        </span>
        <input
          type="text"
          value={presetsText}
          onChange={(e) => setPresetsText(e.target.value)}
          placeholder="3, 5, 10"
          style={{ width: '100%', maxWidth: 360 }}
        />
      </label>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 14,
          color: '#e8e8e8',
          fontSize: '0.85rem',
        }}
      >
        <input
          type="checkbox"
          checked={tipJar.allowCustomAmount}
          onChange={(e) => setTipJar((p) => ({ ...p, allowCustomAmount: e.target.checked }))}
        />
        Allow custom amount
      </label>

      <label className="host-field" style={{ display: 'block', marginBottom: 14 }}>
        <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
          Night tip goal (USD, blank = off)
        </span>
        <input
          type="text"
          inputMode="decimal"
          value={nightGoalDollars}
          onChange={(e) => setNightGoalDollars(e.target.value)}
          placeholder="50"
          aria-label="Night tip goal in dollars"
          style={{ width: '100%', maxWidth: 360 }}
        />
        <span className="host-muted" style={{ display: 'block', marginTop: 4, fontSize: '0.78rem' }}>
          Counts confirmed card tips, plus Venmo / Cash App / PayPal tips you mark Got it.
        </span>
      </label>

      <div style={{ display: 'grid', gap: 8, marginBottom: 14, maxWidth: 420 }}>
        <span className="host-muted" style={{ fontSize: '0.8rem' }}>
          Deep links (optional)
        </span>
        {(
          [
            ['venmo', 'https://venmo.com/YourName'],
            ['cashapp', 'https://cash.app/$YourTag'],
            ['paypal', 'https://paypal.me/YourName'],
            ['otherUrl', 'https://…'],
          ] as const
        ).map(([key, placeholder]) => (
          <input
            key={key}
            type="text"
            inputMode="url"
            autoComplete="url"
            value={tipJar.links[key] || ''}
            onChange={(e) => setLink(key, e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            style={{ width: '100%' }}
          />
        ))}
        <input
          type="text"
          value={tipJar.links.otherLabel || ''}
          onChange={(e) => setLink('otherLabel', e.target.value)}
          placeholder="Other link label (optional)"
          maxLength={40}
          style={{ width: '100%' }}
        />
      </div>

      <div
        style={{
          marginBottom: 14,
          padding: '10px 12px',
          borderRadius: 8,
          border: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(0,0,0,0.25)',
          maxWidth: 420,
        }}
      >
        <div style={{ color: '#c8d8d0', fontSize: '0.85rem', marginBottom: 8 }}>
          Kommunity Chest (community)
        </div>
        <p className="host-muted" style={{ margin: '0 0 10px', fontSize: '0.8rem' }}>
          Always-on community donate via Ko-fi — separate from tips to you. Monthly memberships are
          set up on Ko-fi; Tempo opens your page.
        </p>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 10,
            color: '#e8e8e8',
            fontSize: '0.85rem',
          }}
        >
          <input
            type="checkbox"
            checked={tipJar.communityChest?.enabled === true}
            onChange={(e) => setCommunityChest('enabled', e.target.checked)}
          />
          Show Kommunity Chest to players
        </label>
        <label className="host-field" style={{ display: 'block', marginBottom: 8 }}>
          <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
            Display name
          </span>
          <input
            type="text"
            value={tipJar.communityChest?.displayName || ''}
            onChange={(e) => setCommunityChest('displayName', e.target.value)}
            placeholder="Kommunity Chest"
            maxLength={60}
            style={{ width: '100%' }}
          />
        </label>
        <label className="host-field" style={{ display: 'block', marginBottom: 8 }}>
          <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
            Short blurb
          </span>
          <input
            type="text"
            value={tipJar.communityChest?.blurb || ''}
            onChange={(e) => setCommunityChest('blurb', e.target.value)}
            placeholder="Donations help community members in need…"
            maxLength={160}
            style={{ width: '100%' }}
          />
        </label>
        <label className="host-field" style={{ display: 'block', marginBottom: 8 }}>
          <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
            Ko-fi page (one-time donate)
          </span>
          <input
            type="text"
            inputMode="url"
            autoComplete="url"
            value={tipJar.communityChest?.kofiUrl || ''}
            onChange={(e) => setCommunityChest('kofiUrl', e.target.value)}
            placeholder="https://ko-fi.com/kommunitychest"
            style={{ width: '100%' }}
          />
        </label>
        <label className="host-field" style={{ display: 'block', marginBottom: 0 }}>
          <span className="host-muted" style={{ display: 'block', marginBottom: 4 }}>
            Monthly / membership URL (optional — defaults to Ko-fi page)
          </span>
          <input
            type="text"
            inputMode="url"
            autoComplete="url"
            value={tipJar.communityChest?.membershipUrl || ''}
            onChange={(e) => setCommunityChest('membershipUrl', e.target.value)}
            placeholder="https://ko-fi.com/kommunitychest (or membership link)"
            style={{ width: '100%' }}
          />
        </label>
      </div>

      <div
        style={{
          marginBottom: 14,
          padding: '10px 12px',
          borderRadius: 8,
          border: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(0,0,0,0.25)',
          maxWidth: 420,
        }}
      >
        <div style={{ color: '#c8d8d0', fontSize: '0.85rem', marginBottom: 8 }}>
          Card tips (Stripe Connect)
        </div>
        {!stripeConfigured ? (
          <p className="host-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
            Stripe is not configured on this server — deep links still work.
          </p>
        ) : tipJar.stripeConnectChargesEnabled ? (
          <p style={{ margin: '0 0 8px', color: '#7dffa8', fontSize: '0.85rem' }}>
            Ready to receive card tips
            {tipJar.presetCents?.length
              ? ` · presets ${tipJar.presetCents.map(centsToDollarsLabel).join(', ')}`
              : ''}
          </p>
        ) : tipJar.stripeConnectAccountId ? (
          <p style={{ margin: '0 0 8px', color: '#fde68a', fontSize: '0.85rem' }}>
            Stripe setup incomplete — finish onboarding to accept cards.
          </p>
        ) : (
          <p className="host-muted" style={{ margin: '0 0 8px', fontSize: '0.8rem' }}>
            Connect Stripe to accept card tips on your phone.
          </p>
        )}
        {stripeConfigured ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={onboarding}
            onClick={() => void startConnect()}
            style={{ fontSize: '0.85rem' }}
          >
            {onboarding
              ? 'Redirecting…'
              : tipJar.stripeConnectAccountId
                ? 'Continue Stripe setup'
                : 'Connect with Stripe'}
          </button>
        ) : null}
      </div>

      <button
        type="button"
        className="btn-primary"
        disabled={saving}
        onClick={() => void save()}
        style={{ fontSize: '0.9rem' }}
      >
        {saving ? 'Saving…' : 'Save tip jar'}
      </button>
    </div>
  );
};

export default HostTipJarPanel;
