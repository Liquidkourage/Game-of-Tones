import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Shield, ArrowLeft, Loader2, Trash2, UserPlus, Copy, Check } from 'lucide-react';
import { API_BASE } from '../config';
import { browserGoogleLoginUrl, hostFetch } from '../utils/hostFetch';

type AdminMe = {
  admin: boolean;
  adminConfigured: boolean;
  signedIn: boolean;
  email?: string | null;
  displayName?: string | null;
  allowlistMode: boolean;
  /** Server: TEMPO_APPROVED_HOSTS_ONLY — only allowlisted emails may host */
  approvedHostsOnly?: boolean;
};

type AllowRow = { email: string; created_at?: string };

type OrgRow = { id: number; name: string; spotify_client_id: string; created_at?: string };

type SpotifyTenantSetup = {
  spotifyDashboardUrl: string;
  redirectUris: { redirectUri: string; origin: string; label: string }[];
  orgEncryptionKeyConfigured: boolean;
};

type PlatformSpotifyApp = {
  source: 'db' | 'env';
  clientId: string;
  clientIdPrefix: string;
  hasSecret: boolean;
  updatedAt: string | null;
  encryptionKeyConfigured: boolean;
  envClientIdPrefix: string;
  usingDbOverride: boolean;
  note?: string;
  spotifyDashboardUrl?: string;
};

type OrgsHostsHost = {
  id: number;
  email: string;
  displayName: string | null;
  organizationId: number | null;
  createdAt: string | null;
  hasSpotifyTokens: boolean;
  spotifyTokensUpdatedAt: string | null;
  spotifyTokenExpiresAt: string | null;
};

type OrgsHostsOrg = {
  id: number;
  name: string;
  spotifyClientId: string | null;
  spotifyClientIdPrefix: string | null;
  hasSpotifySecret: boolean;
  usesTenantSpotifyApp: boolean;
  ownerUserId: number | null;
  pendingOwnerEmail: string | null;
  createdAt: string | null;
  billingStatus: string;
  subscriptionStatus: string;
  memberCount: number;
  hosts: OrgsHostsHost[];
  pendingInvites: { email: string; createdAt: string | null }[];
};

type OrgsHostsOverview = {
  organizations: OrgsHostsOrg[];
  unassignedHosts: OrgsHostsHost[];
  totals: {
    organizations: number;
    hosts: number;
    hostsWithSpotifyTokens: number;
    unassignedHosts: number;
  };
};

type VenueForm = {
  eventTitle: string;
  sponsorLine: string;
  footerText: string;
  runbookUrl: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  defaultSnippetLength: string;
  volumeCap: string;
};

type PromoCodeRow = {
  id: number;
  code: string;
  stripe_promotion_code_id?: string | null;
  bonus_event_credits?: number;
  max_redemptions?: number | null;
  redeem_by?: string | null;
  active?: boolean;
  created_at?: string;
};

type PromoForm = {
  code: string;
  stripePromotionCodeId: string;
  bonusEventCredits: string;
  maxRedemptions: string;
  redeemBy: string;
};

const emptyVenueForm = (): VenueForm => ({
  eventTitle: '',
  sponsorLine: '',
  footerText: '',
  runbookUrl: '',
  logoUrl: '',
  primaryColor: '',
  accentColor: '',
  defaultSnippetLength: '',
  volumeCap: '',
});

const emptyPromoForm = (): PromoForm => ({
  code: '',
  stripePromotionCodeId: '',
  bonusEventCredits: '0',
  maxRedemptions: '',
  redeemBy: '',
});

const AdminPage: React.FC = () => {
  const [me, setMe] = useState<AdminMe | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rows, setRows] = useState<AllowRow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [orgs, setOrgs] = useState<OrgRow[] | null>(null);
  const [orgError, setOrgError] = useState<string | null>(null);
  const [orgName, setOrgName] = useState('');
  const [orgClientId, setOrgClientId] = useState('');
  const [orgSecret, setOrgSecret] = useState('');
  const [editOrgId, setEditOrgId] = useState('');
  const [editOrgClientId, setEditOrgClientId] = useState('');
  const [editOrgSecret, setEditOrgSecret] = useState('');
  const [editOrgError, setEditOrgError] = useState<string | null>(null);
  const [editOrgSavedAt, setEditOrgSavedAt] = useState<number | null>(null);
  const [orgsHosts, setOrgsHosts] = useState<OrgsHostsOverview | null>(null);
  const [orgsHostsError, setOrgsHostsError] = useState<string | null>(null);
  const [orgsHostsBusy, setOrgsHostsBusy] = useState(false);
  const [expandedOrgId, setExpandedOrgId] = useState<number | null>(null);
  const [hostSearch, setHostSearch] = useState('');
  const [assignUserId, setAssignUserId] = useState('');
  const [assignOrgId, setAssignOrgId] = useState('');
  const [spotifySetup, setSpotifySetup] = useState<SpotifyTenantSetup | null>(null);
  const [spotifySetupError, setSpotifySetupError] = useState<string | null>(null);
  const [platformSpotify, setPlatformSpotify] = useState<PlatformSpotifyApp | null>(null);
  const [platformSpotifyError, setPlatformSpotifyError] = useState<string | null>(null);
  const [platformClientId, setPlatformClientId] = useState('');
  const [platformSecret, setPlatformSecret] = useState('');
  const [platformBusy, setPlatformBusy] = useState(false);
  const [platformSavedAt, setPlatformSavedAt] = useState<number | null>(null);
  const [copiedUri, setCopiedUri] = useState<string | null>(null);
  const [venueOrgId, setVenueOrgId] = useState('');
  const [venueForm, setVenueForm] = useState<VenueForm>(emptyVenueForm);
  const [venueError, setVenueError] = useState<string | null>(null);
  const [venueSavedAt, setVenueSavedAt] = useState<number | null>(null);
  const [venueLoading, setVenueLoading] = useState(false);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[] | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoForm, setPromoForm] = useState<PromoForm>(emptyPromoForm);
  const [promoSavedAt, setPromoSavedAt] = useState<number | null>(null);
  const [grantOrgId, setGrantOrgId] = useState('');
  const [grantDelta, setGrantDelta] = useState('1');
  const [grantReason, setGrantReason] = useState('');
  const [grantError, setGrantError] = useState<string | null>(null);
  const [grantSavedAt, setGrantSavedAt] = useState<number | null>(null);
  const [grantCreditTotal, setGrantCreditTotal] = useState<number | null>(null);

  const [setupEmail, setSetupEmail] = useState('');
  const [setupOrgMode, setSetupOrgMode] = useState<'new' | 'existing'>('new');
  const [setupOrgName, setSetupOrgName] = useState('');
  const [setupOrgId, setSetupOrgId] = useState('');
  const [setupCredits, setSetupCredits] = useState('1');
  const [setupCoHosts, setSetupCoHosts] = useState('');
  const [setupClientId, setSetupClientId] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [setupEventTitle, setSetupEventTitle] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupResult, setSetupResult] = useState<{
    email: string;
    organization: { id: number; name: string | null; created: boolean };
    ownerStatus: string;
    creditsGranted: number;
    remainingHostSteps: string[];
    userExisted: boolean;
  } | null>(null);

  const refreshList = useCallback(async () => {
    setListError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/host-allowlist`);
      if (res.status === 401 || res.status === 403) {
        setRows([]);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setListError((j && j.message) || `HTTP ${res.status}`);
        setRows(null);
        return;
      }
      const data = (await res.json()) as { emails?: AllowRow[] };
      setRows(Array.isArray(data.emails) ? data.emails : []);
    } catch (e) {
      setListError(String(e));
      setRows(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await hostFetch(`${API_BASE || ''}/api/admin/me`);
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(`Could not load admin status (${res.status}).`);
          setMe(null);
          return;
        }
        const data = (await res.json()) as AdminMe;
        setMe(data);
      } catch (e) {
        if (!cancelled) {
          setLoadError(String(e));
          setMe(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshOrgs = useCallback(async () => {
    setOrgError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations`);
      if (res.status === 401 || res.status === 403) {
        setOrgs([]);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setOrgError((j && j.message) || `HTTP ${res.status}`);
        setOrgs(null);
        return;
      }
      const data = (await res.json()) as { organizations?: OrgRow[] };
      setOrgs(Array.isArray(data.organizations) ? data.organizations : []);
    } catch (e) {
      setOrgError(String(e));
      setOrgs(null);
    }
  }, []);

  const refreshPromoCodes = useCallback(async () => {
    setPromoError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/promo-codes`);
      if (res.status === 401 || res.status === 403) {
        setPromoCodes([]);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setPromoError((j && j.message) || `HTTP ${res.status}`);
        setPromoCodes(null);
        return;
      }
      const data = (await res.json()) as { promoCodes?: PromoCodeRow[] };
      setPromoCodes(Array.isArray(data.promoCodes) ? data.promoCodes : []);
    } catch (e) {
      setPromoError(String(e));
      setPromoCodes(null);
    }
  }, []);

  useEffect(() => {
    if (me?.admin) void refreshList();
  }, [me?.admin, refreshList]);

  useEffect(() => {
    if (me?.admin) void refreshOrgs();
  }, [me?.admin, refreshOrgs]);

  const refreshOrgsHosts = useCallback(async () => {
    setOrgsHostsBusy(true);
    setOrgsHostsError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/orgs-hosts`);
      const data = (await res.json().catch(() => ({}))) as OrgsHostsOverview & {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setOrgsHostsError(data.message || data.error || `HTTP ${res.status}`);
        setOrgsHosts(null);
        return;
      }
      setOrgsHosts({
        organizations: Array.isArray(data.organizations) ? data.organizations : [],
        unassignedHosts: Array.isArray(data.unassignedHosts) ? data.unassignedHosts : [],
        totals: data.totals || {
          organizations: 0,
          hosts: 0,
          hostsWithSpotifyTokens: 0,
          unassignedHosts: 0,
        },
      });
    } catch (e) {
      setOrgsHostsError(String(e));
      setOrgsHosts(null);
    } finally {
      setOrgsHostsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (me?.admin) void refreshOrgsHosts();
  }, [me?.admin, refreshOrgsHosts]);

  useEffect(() => {
    if (me?.admin) void refreshPromoCodes();
  }, [me?.admin, refreshPromoCodes]);

  const refreshPlatformSpotify = useCallback(async () => {
    setPlatformSpotifyError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/platform-spotify-app`);
      const data = (await res.json().catch(() => ({}))) as PlatformSpotifyApp & {
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        setPlatformSpotifyError(data.message || data.error || `HTTP ${res.status}`);
        setPlatformSpotify(null);
        return;
      }
      setPlatformSpotify(data);
      if (data.clientId) setPlatformClientId(data.clientId);
    } catch (e) {
      setPlatformSpotifyError(String(e));
      setPlatformSpotify(null);
    }
  }, []);

  useEffect(() => {
    if (!me?.admin) return;
    let cancelled = false;
    (async () => {
      setSpotifySetupError(null);
      try {
        const res = await hostFetch(`${API_BASE || ''}/api/admin/spotify-tenant-setup`);
        if (cancelled) return;
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          setSpotifySetupError((j && j.message) || `HTTP ${res.status}`);
          setSpotifySetup(null);
          return;
        }
        const data = (await res.json()) as SpotifyTenantSetup;
        setSpotifySetup(data);
      } catch (e) {
        if (!cancelled) {
          setSpotifySetupError(String(e));
          setSpotifySetup(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [me?.admin]);

  useEffect(() => {
    if (!me?.admin) return;
    void refreshPlatformSpotify();
  }, [me?.admin, refreshPlatformSpotify]);

  const savePlatformSpotify = useCallback(
    async (ev: React.FormEvent) => {
      ev.preventDefault();
      setPlatformBusy(true);
      setPlatformSpotifyError(null);
      try {
        const res = await hostFetch(`${API_BASE || ''}/api/admin/platform-spotify-app`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: platformClientId.trim(),
            clientSecret: platformSecret.trim(),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as PlatformSpotifyApp & {
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          setPlatformSpotifyError(data.message || data.error || `HTTP ${res.status}`);
          return;
        }
        setPlatformSpotify(data);
        if (data.clientId) setPlatformClientId(data.clientId);
        setPlatformSecret('');
        setPlatformSavedAt(Date.now());
      } catch (e) {
        setPlatformSpotifyError(String(e));
      } finally {
        setPlatformBusy(false);
      }
    },
    [platformClientId, platformSecret],
  );

  const clearPlatformSpotify = useCallback(async () => {
    if (
      !window.confirm(
        'Clear Admin-saved platform Spotify credentials and fall back to Railway SPOTIFY_CLIENT_ID / SECRET?',
      )
    ) {
      return;
    }
    setPlatformBusy(true);
    setPlatformSpotifyError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/platform-spotify-app`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as PlatformSpotifyApp & {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setPlatformSpotifyError(data.message || data.error || `HTTP ${res.status}`);
        return;
      }
      setPlatformSpotify(data);
      setPlatformClientId(data.clientId || '');
      setPlatformSecret('');
      setPlatformSavedAt(Date.now());
    } catch (e) {
      setPlatformSpotifyError(String(e));
    } finally {
      setPlatformBusy(false);
    }
  }, []);

  const loadVenueForOrg = useCallback(async (id: string) => {
    if (!id.trim()) return;
    setVenueError(null);
    setVenueLoading(true);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations/${encodeURIComponent(id)}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setVenueError((j && j.message) || `HTTP ${res.status}`);
        setVenueForm(emptyVenueForm());
        return;
      }
      const vs = (j.organization && j.organization.venueSettings) || {};
      setVenueForm({
        eventTitle: String(vs.eventTitle || ''),
        sponsorLine: String(vs.sponsorLine || ''),
        footerText: String(vs.footerText || ''),
        runbookUrl: String(vs.runbookUrl || ''),
        logoUrl: String(vs.logoUrl || ''),
        primaryColor: String(vs.primaryColor || ''),
        accentColor: String(vs.accentColor || ''),
        defaultSnippetLength:
          vs.defaultSnippetLength != null && vs.defaultSnippetLength !== '' ? String(vs.defaultSnippetLength) : '',
        volumeCap: vs.volumeCap != null && vs.volumeCap !== '' ? String(vs.volumeCap) : '',
      });
    } catch (e) {
      setVenueError(String(e));
      setVenueForm(emptyVenueForm());
    } finally {
      setVenueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!me?.admin || !venueOrgId.trim()) return;
    void loadVenueForOrg(venueOrgId.trim());
  }, [me?.admin, venueOrgId, loadVenueForOrg]);

  const saveVenueSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = venueOrgId.trim();
    if (!id) return;
    setBusy(true);
    setVenueError(null);
    setVenueSavedAt(null);
    try {
      const dsl = venueForm.defaultSnippetLength.trim();
      const vc = venueForm.volumeCap.trim();
      const venueSettings: Record<string, unknown> = {
        eventTitle: venueForm.eventTitle.trim(),
        sponsorLine: venueForm.sponsorLine.trim(),
        footerText: venueForm.footerText.trim(),
        runbookUrl: venueForm.runbookUrl.trim(),
        logoUrl: venueForm.logoUrl.trim(),
        primaryColor: venueForm.primaryColor.trim(),
        accentColor: venueForm.accentColor.trim(),
      };
      if (dsl !== '') {
        const n = parseInt(dsl, 10);
        venueSettings.defaultSnippetLength = Number.isFinite(n) ? n : null;
      } else venueSettings.defaultSnippetLength = null;
      if (vc !== '') {
        const n = parseInt(vc, 10);
        venueSettings.volumeCap = Number.isFinite(n) ? n : null;
      } else venueSettings.volumeCap = null;
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ venueSettings }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setVenueError((j && j.message) || `Could not save (${res.status})`);
        return;
      }
      setVenueSavedAt(Date.now());
      void loadVenueForOrg(id);
    } finally {
      setBusy(false);
    }
  };

  const copyRedirectUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setSpotifySetupError(null);
      setCopiedUri(uri);
      window.setTimeout(() => setCopiedUri((u) => (u === uri ? null : u)), 2000);
    } catch {
      setSpotifySetupError('Could not copy to clipboard (browser blocked).');
    }
  };

  const addEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newEmail.trim();
    if (!email.includes('@')) return;
    setBusy(true);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/host-allowlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert((j && j.message) || `Could not add (${res.status})`);
        return;
      }
      setNewEmail('');
      void refreshList();
    } finally {
      setBusy(false);
    }
  };

  const removeEmail = async (email: string) => {
    if (!window.confirm(`Remove ${email} from the host allowlist?`)) return;
    setBusy(true);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/host-allowlist`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert((j && j.message) || `Could not remove (${res.status})`);
        return;
      }
      void refreshList();
    } finally {
      setBusy(false);
    }
  };

  const createOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = orgName.trim();
    const cid = orgClientId.trim();
    const sec = orgSecret.trim();
    if (!name || !cid || !sec) return;
    setBusy(true);
    setOrgError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, spotifyClientId: cid, spotifyClientSecret: sec }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOrgError((j && j.message) || `Could not create organization (${res.status})`);
        return;
      }
      setOrgName('');
      setOrgClientId('');
      setOrgSecret('');
      void refreshOrgs();
    } finally {
      setBusy(false);
    }
  };

  const assignUserOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = parseInt(assignUserId.trim(), 10);
    if (!Number.isFinite(uid)) return;
    const raw = assignOrgId.trim();
    const organizationId = raw === '' ? null : parseInt(raw, 10);
    if (organizationId != null && !Number.isFinite(organizationId)) return;
    setBusy(true);
    setOrgError(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/users/${uid}/organization`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOrgError((j && j.message) || `Could not assign (${res.status})`);
        return;
      }
      setAssignUserId('');
      setAssignOrgId('');
    } finally {
      setBusy(false);
    }
  };

  const updateOrgSpotifyCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = editOrgId.trim();
    if (!id) return;
    const cid = editOrgClientId.trim();
    if (!cid) {
      setEditOrgError('Paste a Spotify client id, or use Clear tenant app.');
      return;
    }
    setBusy(true);
    setEditOrgError(null);
    setEditOrgSavedAt(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations/${encodeURIComponent(id)}/spotify`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spotifyClientId: cid,
          spotifyClientSecret: editOrgSecret.trim(),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditOrgError((j && j.message) || `Could not update (${res.status})`);
        return;
      }
      setEditOrgSecret('');
      if (j.organization?.spotify_client_id) {
        setEditOrgClientId(String(j.organization.spotify_client_id));
      }
      setEditOrgSavedAt(Date.now());
      void refreshOrgs();
      void refreshOrgsHosts();
    } finally {
      setBusy(false);
    }
  };

  const clearOrgSpotifyCredentials = async () => {
    const id = editOrgId.trim();
    if (!id) return;
    if (
      !window.confirm(
        'Clear this org’s Spotify app so its hosts use the platform (default) Spotify app instead?',
      )
    ) {
      return;
    }
    setBusy(true);
    setEditOrgError(null);
    setEditOrgSavedAt(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations/${encodeURIComponent(id)}/spotify`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear: true }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditOrgError((j && j.message) || `Could not clear (${res.status})`);
        return;
      }
      setEditOrgClientId('');
      setEditOrgSecret('');
      setEditOrgSavedAt(Date.now());
      void refreshOrgs();
      void refreshOrgsHosts();
    } finally {
      setBusy(false);
    }
  };

  const createPromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = promoForm.code.trim();
    if (!code) return;
    setBusy(true);
    setPromoError(null);
    setPromoSavedAt(null);
    try {
      const bonusRaw = promoForm.bonusEventCredits.trim();
      const bonusEventCredits = bonusRaw === '' ? 0 : Math.round(Number(bonusRaw));
      const maxRaw = promoForm.maxRedemptions.trim();
      const maxRedemptions = maxRaw === '' ? undefined : Math.round(Number(maxRaw));
      const redeemRaw = promoForm.redeemBy.trim();
      const payload: Record<string, unknown> = {
        code,
        bonusEventCredits: Number.isFinite(bonusEventCredits) ? bonusEventCredits : 0,
      };
      const stripeId = promoForm.stripePromotionCodeId.trim();
      if (stripeId) payload.stripePromotionCodeId = stripeId;
      if (maxRedemptions != null && Number.isFinite(maxRedemptions)) payload.maxRedemptions = maxRedemptions;
      if (redeemRaw) payload.redeemBy = new Date(`${redeemRaw}T23:59:59`).toISOString();
      const res = await hostFetch(`${API_BASE || ''}/api/admin/promo-codes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPromoError((j && j.message) || `Could not create promo code (${res.status})`);
        return;
      }
      setPromoForm(emptyPromoForm());
      setPromoSavedAt(Date.now());
      void refreshPromoCodes();
    } finally {
      setBusy(false);
    }
  };

  const formatPromoDate = (raw?: string | null) => {
    if (!raw) return '—';
    const d = new Date(raw);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : '—';
  };

  const grantCreditsToOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = grantOrgId.trim();
    const delta = Math.round(Number(grantDelta.trim()));
    if (!id || !Number.isFinite(delta) || delta <= 0) return;
    setBusy(true);
    setGrantError(null);
    setGrantSavedAt(null);
    setGrantCreditTotal(null);
    try {
      const res = await hostFetch(`${API_BASE || ''}/api/admin/organizations/${encodeURIComponent(id)}/credits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          delta,
          reason: grantReason.trim() || 'Admin grant',
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        credits?: { total?: number };
      };
      if (!res.ok) {
        setGrantError(j.message || `Could not grant credits (${res.status})`);
        return;
      }
      setGrantSavedAt(Date.now());
      setGrantCreditTotal(typeof j.credits?.total === 'number' ? j.credits.total : null);
      setGrantReason('');
    } finally {
      setBusy(false);
    }
  };

  const setupHost = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = setupEmail.trim();
    if (!email || !email.includes('@')) return;
    if (setupOrgMode === 'new' && setupOrgName.trim().length < 2) return;
    if (setupOrgMode === 'existing' && !setupOrgId.trim()) return;
    setBusy(true);
    setSetupError(null);
    setSetupResult(null);
    try {
      const credits = Math.round(Number(setupCredits.trim()));
      const coHostEmails = setupCoHosts
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: Record<string, unknown> = {
        email,
        makeOwner: true,
        credits: Number.isFinite(credits) && credits > 0 ? credits : 0,
        coHostEmails,
      };
      if (setupOrgMode === 'new') {
        payload.orgName = setupOrgName.trim();
        if (setupClientId.trim() && setupSecret.trim()) {
          payload.spotifyClientId = setupClientId.trim();
          payload.spotifyClientSecret = setupSecret.trim();
        }
      } else {
        payload.organizationId = parseInt(setupOrgId.trim(), 10);
      }
      if (setupEventTitle.trim()) {
        payload.venueSettings = { eventTitle: setupEventTitle.trim() };
      }
      const res = await hostFetch(`${API_BASE || ''}/api/admin/setup-host`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        email?: string;
        userExisted?: boolean;
        organization?: { id: number; name: string | null; created: boolean };
        ownerStatus?: string;
        creditsGranted?: number;
        remainingHostSteps?: string[];
      };
      if (!res.ok) {
        setSetupError(j.message || `Setup failed (${res.status})`);
        return;
      }
      setSetupResult({
        email: j.email || email,
        organization: j.organization || { id: 0, name: null, created: false },
        ownerStatus: j.ownerStatus || 'unknown',
        creditsGranted: typeof j.creditsGranted === 'number' ? j.creditsGranted : 0,
        remainingHostSteps: Array.isArray(j.remainingHostSteps) ? j.remainingHostSteps : [],
        userExisted: !!j.userExisted,
      });
      setSetupEmail('');
      setSetupOrgName('');
      setSetupOrgId('');
      setSetupCoHosts('');
      setSetupClientId('');
      setSetupSecret('');
      setSetupEventTitle('');
      setSetupCredits('1');
      void refreshList();
      void refreshOrgs();
    } finally {
      setBusy(false);
    }
  };

  if (me === null && !loadError) {
    return (
      <div className="admin-page">
        <div className="admin-page__inner admin-page__loading">
          <Loader2 className="admin-page__spinner" aria-hidden />
          <p>Loading…</p>
        </div>
      </div>
    );
  }

  if (loadError || !me) {
    return (
      <div className="admin-page">
        <div className="admin-page__inner">
          <p className="admin-page__error">{loadError || 'Unknown error.'}</p>
          <Link to="/" className="admin-page__back">
            <ArrowLeft size={18} aria-hidden /> Home
          </Link>
        </div>
      </div>
    );
  }

  if (!me.adminConfigured) {
    return (
      <div className="admin-page">
        <div className="admin-page__inner">
          <Shield className="admin-page__icon" aria-hidden />
          <h1 className="admin-page__title">Admin not configured</h1>
          <p className="admin-page__lead">
            The server needs <code>TEMPO_ADMIN_EMAILS</code> (your Google email, comma-separated) and/or{' '}
            <code>TEMPO_ADMIN_SECRET</code> before this page can be used.
          </p>
          <Link to="/" className="admin-page__back">
            <ArrowLeft size={18} aria-hidden /> Home
          </Link>
        </div>
      </div>
    );
  }

  if (!me.signedIn) {
    return (
      <div className="admin-page">
        <div className="admin-page__inner">
          <Shield className="admin-page__icon" aria-hidden />
          <h1 className="admin-page__title">Host admin</h1>
          <p className="admin-page__lead">Sign in with the Google account listed in <code>TEMPO_ADMIN_EMAILS</code>.</p>
          <a
            className="btn btn-primary admin-page__signin"
            href={browserGoogleLoginUrl()}
            onClick={() => {
              try {
                sessionStorage.setItem('tempo_post_auth_return', '/admin');
              } catch {
                /* ignore */
              }
            }}
          >
            Sign in with Google
          </a>
          <Link to="/" className="admin-page__back">
            <ArrowLeft size={18} aria-hidden /> Home
          </Link>
        </div>
      </div>
    );
  }

  if (!me.admin) {
    return (
      <div className="admin-page">
        <div className="admin-page__inner">
          <Shield className="admin-page__icon admin-page__icon--denied" aria-hidden />
          <h1 className="admin-page__title">Access denied</h1>
          <p className="admin-page__lead">
            Signed in as <strong>{me.email || 'unknown'}</strong>. This address is not in <code>TEMPO_ADMIN_EMAILS</code> on the
            server.
          </p>
          <Link to="/" className="admin-page__back">
            <ArrowLeft size={18} aria-hidden /> Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <div className="admin-page__inner admin-page__inner--wide">
        <header className="admin-page__header">
          <Shield className="admin-page__icon admin-page__icon--ok" aria-hidden />
          <div>
            <h1 className="admin-page__title">Admin</h1>
            <p className="admin-page__meta">
              Signed in as {me.displayName ? <strong>{me.displayName}</strong> : null}{' '}
              {me.email ? (
                <span className="admin-page__email">
                  ({me.email})
                </span>
              ) : null}
            </p>
          </div>
        </header>

        {me.approvedHostsOnly ? (
          <p className="admin-page__banner admin-page__banner--on">
            <strong>Approved hosts only</strong> — only emails below (or in <code>TEMPO_HOST_ALLOWLIST_EMAILS</code>) may sign in as
            hosts, create rooms, or run host controls. This is enforced server-wide.
          </p>
        ) : me.allowlistMode ? (
          <p className="admin-page__banner admin-page__banner--on">
            <strong>Legacy allowlist</strong> — <code>TEMPO_HOST_SIGNIN_MODE=allowlist</code> blocks <em>new</em> host accounts only.
            Prefer <code>TEMPO_APPROVED_HOSTS_ONLY=1</code> to require approval for everyone.
          </p>
        ) : (
          <p className="admin-page__banner admin-page__banner--off">
            <strong>Open hosting</strong> — set <code>TEMPO_APPROVED_HOSTS_ONLY=1</code> on the server so only allowlisted emails can
            host.
          </p>
        )}

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              marginBottom: '0.75rem',
            }}
          >
            <h2 className="admin-page__h2" style={{ margin: 0 }}>
              Examine orgs &amp; hosts
            </h2>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={orgsHostsBusy}
              onClick={() => void refreshOrgsHosts()}
            >
              {orgsHostsBusy ? (
                <>
                  <Loader2 size={16} className="admin-page__spinner" aria-hidden /> Refreshing…
                </>
              ) : (
                'Refresh'
              )}
            </button>
          </div>
          <p className="admin-page__muted" style={{ marginBottom: '0.75rem' }}>
            Who belongs to which org, whether they have a tenant Spotify app, and whether Spotify tokens are on file (no
            secrets shown). Useful when Connect works but API calls fail.
          </p>
          {orgsHostsError && <p className="admin-page__error">{orgsHostsError}</p>}
          {orgsHosts && (
            <>
              <p className="admin-page__muted" style={{ marginBottom: '0.75rem' }}>
                {orgsHosts.totals.organizations} orgs · {orgsHosts.totals.hosts} hosts ·{' '}
                {orgsHosts.totals.hostsWithSpotifyTokens} with Spotify tokens · {orgsHosts.totals.unassignedHosts}{' '}
                unassigned
              </p>
              <label className="admin-page__label" style={{ marginBottom: '0.75rem' }}>
                Filter hosts (email / name / user id)
                <input
                  className="admin-page__input"
                  type="search"
                  value={hostSearch}
                  onChange={(ev) => setHostSearch(ev.target.value)}
                  placeholder="e.g. dbvision or 60"
                  autoComplete="off"
                />
              </label>
              <ul className="admin-page__list">
                {orgsHosts.organizations.map((o) => {
                  const q = hostSearch.trim().toLowerCase();
                  const hosts = !q
                    ? o.hosts
                    : o.hosts.filter(
                        (h) =>
                          String(h.id).includes(q) ||
                          (h.email || '').toLowerCase().includes(q) ||
                          (h.displayName || '').toLowerCase().includes(q),
                      );
                  if (q && hosts.length === 0 && !(o.name || '').toLowerCase().includes(q) && String(o.id) !== q) {
                    return null;
                  }
                  const open = expandedOrgId === o.id || (!!q && hosts.length > 0);
                  return (
                    <li key={o.id} className="admin-page__row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <button
                        type="button"
                        className="admin-page__row-email"
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          textAlign: 'left',
                          cursor: 'pointer',
                          padding: 0,
                          font: 'inherit',
                          width: '100%',
                        }}
                        onClick={() => setExpandedOrgId((cur) => (cur === o.id ? null : o.id))}
                      >
                        <strong>#{o.id}</strong> {o.name} · {o.memberCount} host
                        {o.memberCount === 1 ? '' : 's'} ·{' '}
                        {o.usesTenantSpotifyApp
                          ? `tenant app ${o.spotifyClientIdPrefix || '?'}…`
                          : 'platform Spotify app'}
                        {o.hasSpotifySecret ? '' : o.usesTenantSpotifyApp ? ' (no secret!)' : ''}
                      </button>
                      {open ? (
                        <div style={{ marginTop: '0.6rem', paddingLeft: '0.25rem' }}>
                          <p className="admin-page__muted" style={{ margin: '0 0 0.4rem', fontSize: '0.8rem' }}>
                            Owner user {o.ownerUserId ?? '—'}
                            {o.pendingOwnerEmail ? ` · pending owner ${o.pendingOwnerEmail}` : ''} · billing{' '}
                            {o.billingStatus}/{o.subscriptionStatus}
                          </p>
                          {hosts.length === 0 ? (
                            <p className="admin-page__muted" style={{ margin: 0 }}>
                              No hosts in this org{q ? ' match the filter' : ''}.
                            </p>
                          ) : (
                            <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                              {hosts.map((h) => (
                                <li key={h.id} style={{ marginBottom: '0.35rem' }}>
                                  <strong>#{h.id}</strong> {h.displayName || '—'} · {h.email}
                                  {' · '}
                                  {h.hasSpotifyTokens ? (
                                    <span title={h.spotifyTokensUpdatedAt || undefined}>
                                      Spotify tokens yes
                                      {h.spotifyTokensUpdatedAt
                                        ? ` (updated ${new Date(h.spotifyTokensUpdatedAt).toLocaleString()})`
                                        : ''}
                                    </span>
                                  ) : (
                                    <span>Spotify tokens no</span>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ marginLeft: '0.5rem', padding: '2px 8px', fontSize: '0.75rem' }}
                                    onClick={() => {
                                      setEditOrgId(String(o.id));
                                      setEditOrgClientId(o.spotifyClientId || '');
                                      setEditOrgSecret('');
                                      setAssignUserId(String(h.id));
                                      setAssignOrgId(String(o.id));
                                    }}
                                  >
                                    Use in editors
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          {o.pendingInvites.length > 0 ? (
                            <p className="admin-page__muted" style={{ margin: '0.5rem 0 0', fontSize: '0.8rem' }}>
                              Pending invites: {o.pendingInvites.map((i) => i.email).join(', ')}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {(() => {
                const q = hostSearch.trim().toLowerCase();
                const unassigned = !q
                  ? orgsHosts.unassignedHosts
                  : orgsHosts.unassignedHosts.filter(
                      (h) =>
                        String(h.id).includes(q) ||
                        (h.email || '').toLowerCase().includes(q) ||
                        (h.displayName || '').toLowerCase().includes(q),
                    );
                if (unassigned.length === 0) return null;
                return (
                  <div style={{ marginTop: '1rem' }}>
                    <h3 className="admin-page__h2" style={{ fontSize: '1.05rem' }}>
                      Unassigned hosts (platform app)
                    </h3>
                    <ul className="admin-page__list">
                      {unassigned.map((h) => (
                        <li key={h.id} className="admin-page__row">
                          <span className="admin-page__row-email">
                            <strong>#{h.id}</strong> {h.displayName || '—'} · {h.email} ·{' '}
                            {h.hasSpotifyTokens ? 'Spotify tokens yes' : 'Spotify tokens no'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
            </>
          )}
          {!orgsHosts && !orgsHostsError && (
            <p className="admin-page__muted">Loading orgs &amp; hosts…</p>
          )}
        </section>

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Set up host</h2>
          <p className="admin-page__muted" style={{ marginBottom: '1rem' }}>
            One shot: allowlist their email, create or attach an org as owner, grant credits, optional co-hosts / venue title.
            Leave the Spotify client id and secret blank. After they sign in, they paste their own Spotify app, then connect.
          </p>
          <form className="admin-page__form" onSubmit={(ev) => void setupHost(ev)}>
            <label className="admin-page__label">
              Host email
              <input
                className="admin-page__input"
                type="email"
                value={setupEmail}
                onChange={(ev) => setSetupEmail(ev.target.value)}
                placeholder="host@venue.com"
                required
                autoComplete="off"
              />
            </label>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <label className="admin-page__label" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.4rem' }}>
                <input
                  type="radio"
                  name="setup-org-mode"
                  checked={setupOrgMode === 'new'}
                  onChange={() => setSetupOrgMode('new')}
                />
                New organization
              </label>
              <label className="admin-page__label" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.4rem' }}>
                <input
                  type="radio"
                  name="setup-org-mode"
                  checked={setupOrgMode === 'existing'}
                  onChange={() => setSetupOrgMode('existing')}
                />
                Attach to existing org
              </label>
            </div>
            {setupOrgMode === 'new' ? (
              <>
                <label className="admin-page__label">
                  Organization name
                  <input
                    className="admin-page__input"
                    type="text"
                    value={setupOrgName}
                    onChange={(ev) => setSetupOrgName(ev.target.value)}
                    placeholder="Venue / company name"
                    required
                    minLength={2}
                  />
                </label>
                <label className="admin-page__label">
                  Tenant Spotify client id (optional)
                  <input
                    className="admin-page__input"
                    type="text"
                    value={setupClientId}
                    onChange={(ev) => setSetupClientId(ev.target.value)}
                    placeholder="Leave blank to use platform Spotify app"
                    autoComplete="off"
                  />
                </label>
                <label className="admin-page__label">
                  Tenant Spotify client secret (optional)
                  <input
                    className="admin-page__input"
                    type="password"
                    value={setupSecret}
                    onChange={(ev) => setSetupSecret(ev.target.value)}
                    placeholder="Required only if client id is set"
                    autoComplete="new-password"
                  />
                </label>
              </>
            ) : (
              <label className="admin-page__label">
                Organization id
                <select
                  className="admin-page__input"
                  value={setupOrgId}
                  onChange={(ev) => setSetupOrgId(ev.target.value)}
                  required
                >
                  <option value="">Select org…</option>
                  {(orgs || []).map((o) => (
                    <option key={o.id} value={String(o.id)}>
                      #{o.id} — {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="admin-page__label">
              Event credits to grant
              <input
                className="admin-page__input"
                type="number"
                min={0}
                step={1}
                value={setupCredits}
                onChange={(ev) => setSetupCredits(ev.target.value)}
              />
            </label>
            <label className="admin-page__label">
              Co-host emails (optional, comma or newline)
              <textarea
                className="admin-page__input"
                rows={2}
                value={setupCoHosts}
                onChange={(ev) => setSetupCoHosts(ev.target.value)}
                placeholder="dj@venue.com, manager@venue.com"
              />
            </label>
            <label className="admin-page__label">
              Venue event title (optional)
              <input
                className="admin-page__input"
                type="text"
                value={setupEventTitle}
                onChange={(ev) => setSetupEventTitle(ev.target.value)}
                placeholder="Shown on branded surfaces"
              />
            </label>
            {setupError && (
              <p className="admin-page__error" style={{ marginBottom: '0.5rem' }}>
                {setupError}
              </p>
            )}
            {setupResult && (
              <div className="admin-page__banner admin-page__banner--on" style={{ marginBottom: '1rem' }}>
                <p style={{ margin: '0 0 0.5rem' }}>
                  <strong>Ready:</strong> {setupResult.email} → org #{setupResult.organization.id}
                  {setupResult.organization.name ? ` (${setupResult.organization.name})` : ''}
                  {setupResult.organization.created ? ' · created' : ' · attached'} · {setupResult.ownerStatus}
                  {setupResult.creditsGranted > 0 ? ` · +${setupResult.creditsGranted} credits` : ''}
                  {setupResult.userExisted ? ' · user already existed' : ' · waiting for first Google login'}
                </p>
                {setupResult.remainingHostSteps.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
                    {setupResult.remainingHostSteps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 size={18} className="admin-page__spinner" aria-hidden /> Working…
                </>
              ) : (
                <>
                  <UserPlus size={18} aria-hidden /> Set up host
                </>
              )}
            </button>
          </form>
        </section>

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Platform Spotify app (default / allowlisted hosts)</h2>
          <p className="admin-page__muted" style={{ marginBottom: '1rem' }}>
            Client id + secret for hosts on <strong>your</strong> Spotify Developer app (no tenant override). After a
            429 forces a new Spotify app, paste the new credentials here — no Railway redeploy. Hosts must{' '}
            <strong>Connect Spotify</strong> again if the client id changes. Tenant org apps below are separate.
          </p>
          {platformSpotify && (
            <p className="admin-page__muted" style={{ marginBottom: '0.75rem' }}>
              Active source:{' '}
              <strong>{platformSpotify.usingDbOverride ? 'Admin (database)' : 'Railway env'}</strong>
              {platformSpotify.clientIdPrefix ? ` · prefix ${platformSpotify.clientIdPrefix}…` : ''}
              {platformSpotify.updatedAt
                ? ` · saved ${new Date(platformSpotify.updatedAt).toLocaleString()}`
                : ''}
              {!platformSpotify.usingDbOverride && platformSpotify.envClientIdPrefix
                ? ` · env prefix ${platformSpotify.envClientIdPrefix}…`
                : ''}
            </p>
          )}
          {platformSpotify && !platformSpotify.encryptionKeyConfigured && (
            <p className="admin-page__banner admin-page__banner--on" style={{ marginBottom: '1rem' }}>
              <strong>Encryption key required</strong> — set <code>TEMPO_ORG_CREDENTIALS_KEY</code> (64 hex) on the
              server before saving secrets here.
            </p>
          )}
          {platformSpotifyError && (
            <p className="admin-page__error" style={{ marginBottom: '0.5rem' }}>
              {platformSpotifyError}
            </p>
          )}
          {platformSavedAt && (
            <p className="admin-page__banner admin-page__banner--on" style={{ marginBottom: '0.75rem' }}>
              Platform Spotify credentials updated.
            </p>
          )}
          <form onSubmit={(ev) => void savePlatformSpotify(ev)} className="admin-page__form">
            <label className="admin-page__label">
              Client id
              <input
                className="admin-page__input"
                type="text"
                value={platformClientId}
                onChange={(ev) => setPlatformClientId(ev.target.value)}
                placeholder="Spotify Developer client id"
                autoComplete="off"
                required
                minLength={8}
              />
            </label>
            <label className="admin-page__label">
              Client secret
              <input
                className="admin-page__input"
                type="password"
                value={platformSecret}
                onChange={(ev) => setPlatformSecret(ev.target.value)}
                placeholder={
                  platformSpotify?.hasSecret && platformSpotify.usingDbOverride
                    ? 'Leave blank to keep current secret'
                    : 'Spotify Developer client secret'
                }
                autoComplete="new-password"
              />
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.75rem' }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={platformBusy || !platformSpotify?.encryptionKeyConfigured}
              >
                {platformBusy ? (
                  <>
                    <Loader2 size={18} className="admin-page__spinner" aria-hidden /> Saving…
                  </>
                ) : (
                  'Save platform Spotify app'
                )}
              </button>
              {platformSpotify?.usingDbOverride ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={platformBusy}
                  onClick={() => void clearPlatformSpotify()}
                >
                  Clear (use Railway env)
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={platformBusy}
                onClick={() => void refreshPlatformSpotify()}
              >
                Refresh status
              </button>
            </div>
          </form>
        </section>

        <section className="admin-page__table-wrap admin-page__tenant-section" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Tenant Spotify apps (enterprise)</h2>

          {spotifySetup && !spotifySetup.orgEncryptionKeyConfigured && (
            <p className="admin-page__banner admin-page__banner--on" style={{ marginBottom: '1rem' }}>
              <strong>Encrypt tenant secrets</strong> — set <code>TEMPO_ORG_CREDENTIALS_KEY</code> to 64 hex characters on the server
              before relying on stored tenant credentials.
            </p>
          )}

          {spotifySetupError && (
            <p className="admin-page__error" style={{ marginBottom: '0.5rem' }}>
              {spotifySetupError}
            </p>
          )}

          <div className="admin-page__tenant-uris">
              {spotifySetup === null && !spotifySetupError && (
                <p className="admin-page__muted">Loading redirect URIs from server…</p>
              )}
              {spotifySetup &&
                spotifySetup.redirectUris.map((row) => (
                  <div key={row.redirectUri} className="admin-page__uri-row">
                    <code className="admin-page__uri-code" title={row.label}>
                      {row.redirectUri}
                    </code>
                    <button
                      type="button"
                      className="btn btn-secondary admin-page__copy-uri"
                      onClick={() => void copyRedirectUri(row.redirectUri)}
                      aria-label={`Copy ${row.redirectUri}`}
                    >
                      {copiedUri === row.redirectUri ? (
                        <>
                          <Check size={16} aria-hidden /> Copied
                        </>
                      ) : (
                        <>
                          <Copy size={16} aria-hidden /> Copy
                        </>
                      )}
                    </button>
                    <span className="admin-page__uri-label">{row.label}</span>
                  </div>
                ))}
            </div>

          {orgError && <p className="admin-page__error">{orgError}</p>}
          <form className="admin-page__add" onSubmit={(e) => void createOrganization(e)} style={{ marginBottom: '1rem' }}>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <input
                type="text"
                className="input"
                placeholder="Organization name"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                disabled={busy}
                style={{ minWidth: '140px' }}
              />
              <input
                type="text"
                className="input"
                placeholder="Spotify Client ID"
                value={orgClientId}
                onChange={(e) => setOrgClientId(e.target.value)}
                autoComplete="off"
                disabled={busy}
                style={{ minWidth: '180px' }}
              />
              <input
                type="password"
                className="input"
                placeholder="Spotify Client Secret"
                value={orgSecret}
                onChange={(e) => setOrgSecret(e.target.value)}
                autoComplete="new-password"
                disabled={busy}
                style={{ minWidth: '180px' }}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !orgName.trim() || !orgClientId.trim() || !orgSecret.trim()}>
                Create tenant
              </button>
            </div>
          </form>
          <form className="admin-page__add" onSubmit={(e) => void assignUserOrganization(e)}>
            <label className="admin-page__label">Assign host user to tenant (numeric user id from DB / auth)</label>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="User id"
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                disabled={busy}
                style={{ maxWidth: '120px' }}
              />
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Organization id (empty = default app)"
                value={assignOrgId}
                onChange={(e) => setAssignOrgId(e.target.value)}
                disabled={busy}
                style={{ minWidth: '220px' }}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !assignUserId.trim()}>
                Assign
              </button>
            </div>
          </form>

          <h3 className="admin-page__h2" style={{ fontSize: '1.05rem', marginTop: '1.5rem' }}>
            Update tenant Spotify app
          </h3>
          <p className="admin-page__muted" style={{ marginBottom: '0.75rem' }}>
            Paste a new client id + secret for an existing org (e.g. 910Comedy). Leave secret blank to keep the current
            secret when only changing the id. Clear removes the tenant app so hosts use the platform app.
          </p>
          {editOrgError && <p className="admin-page__error">{editOrgError}</p>}
          {editOrgSavedAt != null && (
            <p className="admin-page__banner admin-page__banner--on" style={{ marginBottom: '0.75rem' }}>
              Tenant Spotify credentials updated. Hosts on this org should Connect Spotify again if the client id
              changed.
            </p>
          )}
          <form className="admin-page__add" onSubmit={(e) => void updateOrgSpotifyCredentials(e)}>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <select
                className="input"
                value={editOrgId}
                onChange={(e) => {
                  const id = e.target.value;
                  setEditOrgId(id);
                  setEditOrgSavedAt(null);
                  setEditOrgError(null);
                  const o = (orgs || []).find((row) => String(row.id) === id);
                  setEditOrgClientId(o?.spotify_client_id ? String(o.spotify_client_id) : '');
                  setEditOrgSecret('');
                }}
                disabled={busy}
                style={{ minWidth: '220px' }}
                required
              >
                <option value="">Select organization…</option>
                {(orgs || []).map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    #{o.id} {o.name}
                    {o.spotify_client_id ? ` (${String(o.spotify_client_id).slice(0, 8)}…)` : ' (platform)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <input
                type="text"
                className="input"
                placeholder="Spotify Client ID"
                value={editOrgClientId}
                onChange={(e) => setEditOrgClientId(e.target.value)}
                autoComplete="off"
                disabled={busy || !editOrgId}
                style={{ minWidth: '200px' }}
              />
              <input
                type="password"
                className="input"
                placeholder="Spotify Client Secret (blank = keep)"
                value={editOrgSecret}
                onChange={(e) => setEditOrgSecret(e.target.value)}
                autoComplete="new-password"
                disabled={busy || !editOrgId}
                style={{ minWidth: '200px' }}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !editOrgId || !editOrgClientId.trim()}>
                Save tenant Spotify app
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || !editOrgId}
                onClick={() => void clearOrgSpotifyCredentials()}
              >
                Clear tenant app
              </button>
            </div>
          </form>

          {orgs === null ? (
            <p className="admin-page__muted">Loading organizations…</p>
          ) : orgs.length === 0 ? (
            <p className="admin-page__muted">No tenant Spotify apps yet.</p>
          ) : (
            <ul className="admin-page__list" style={{ marginTop: '0.75rem' }}>
              {orgs.map((o) => (
                <li key={o.id} className="admin-page__row">
                  <span className="admin-page__row-email">
                    <strong>#{o.id}</strong> {o.name} — client id{' '}
                    {o.spotify_client_id ? `${String(o.spotify_client_id).slice(0, 8)}…` : '(none / platform)'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ marginLeft: '0.5rem' }}
                    disabled={busy}
                    onClick={() => {
                      setEditOrgId(String(o.id));
                      setEditOrgClientId(o.spotify_client_id ? String(o.spotify_client_id) : '');
                      setEditOrgSecret('');
                      setEditOrgError(null);
                      setEditOrgSavedAt(null);
                    }}
                  >
                    Edit
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Venue &amp; corporate branding</h2>
          {venueError && <p className="admin-page__error">{venueError}</p>}
          {venueSavedAt != null && (
            <p className="admin-page__muted" style={{ marginBottom: '0.5rem' }}>
              Saved.
            </p>
          )}
          <form className="admin-page__add" onSubmit={(e) => void saveVenueSettings(e)}>
            <label className="admin-page__label" htmlFor="admin-venue-org">
              Organization
            </label>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <select
                id="admin-venue-org"
                className="input"
                value={venueOrgId}
                onChange={(e) => {
                  setVenueOrgId(e.target.value);
                  setVenueSavedAt(null);
                }}
                disabled={busy || venueLoading}
                style={{ minWidth: '220px' }}
              >
                <option value="">Select organization…</option>
                {(orgs || []).map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    #{o.id} {o.name}
                  </option>
                ))}
              </select>
              {venueLoading && (
                <span className="admin-page__muted" style={{ alignSelf: 'center' }}>
                  Loading…
                </span>
              )}
            </div>
            <div
              className="admin-page__venue-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                gap: '0.65rem',
                marginBottom: '0.75rem',
              }}
            >
              <input
                type="text"
                className="input"
                placeholder="Event title (headline)"
                value={venueForm.eventTitle}
                onChange={(e) => setVenueForm((f) => ({ ...f, eventTitle: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="text"
                className="input"
                placeholder="Sponsor line"
                value={venueForm.sponsorLine}
                onChange={(e) => setVenueForm((f) => ({ ...f, sponsorLine: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="url"
                className="input"
                placeholder="Logo URL (https)"
                value={venueForm.logoUrl}
                onChange={(e) => setVenueForm((f) => ({ ...f, logoUrl: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="text"
                className="input"
                placeholder="Primary color (#0d9488)"
                value={venueForm.primaryColor}
                onChange={(e) => setVenueForm((f) => ({ ...f, primaryColor: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="text"
                className="input"
                placeholder="Accent color (#14b8a6)"
                value={venueForm.accentColor}
                onChange={(e) => setVenueForm((f) => ({ ...f, accentColor: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="url"
                className="input"
                placeholder="Runbook / support URL"
                value={venueForm.runbookUrl}
                onChange={(e) => setVenueForm((f) => ({ ...f, runbookUrl: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Default snippet length (sec)"
                value={venueForm.defaultSnippetLength}
                onChange={(e) => setVenueForm((f) => ({ ...f, defaultSnippetLength: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Volume cap (1–100)"
                value={venueForm.volumeCap}
                onChange={(e) => setVenueForm((f) => ({ ...f, volumeCap: e.target.value }))}
                disabled={busy || !venueOrgId}
              />
            </div>
            <textarea
              className="input"
              placeholder="Footer / legal line (shown on player)"
              value={venueForm.footerText}
              onChange={(e) => setVenueForm((f) => ({ ...f, footerText: e.target.value }))}
              disabled={busy || !venueOrgId}
              rows={3}
              style={{ width: '100%', resize: 'vertical', marginBottom: '0.75rem' }}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !venueOrgId.trim()}>
              Save venue settings
            </button>
          </form>
        </section>

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Promo codes</h2>
          {promoError && <p className="admin-page__error">{promoError}</p>}
          {promoSavedAt != null && (
            <p className="admin-page__muted" style={{ marginBottom: '0.5rem' }}>
              Promo code saved.
            </p>
          )}
          <form className="admin-page__add" onSubmit={(e) => void createPromoCode(e)}>
            <div
              className="admin-page__venue-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                gap: '0.65rem',
                marginBottom: '0.75rem',
              }}
            >
              <input
                type="text"
                className="input"
                placeholder="Code (e.g. ACME15)"
                value={promoForm.code}
                onChange={(e) => setPromoForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                disabled={busy}
                autoComplete="off"
              />
              <input
                type="text"
                className="input"
                placeholder="Stripe promo id (promo_…)"
                value={promoForm.stripePromotionCodeId}
                onChange={(e) => setPromoForm((f) => ({ ...f, stripePromotionCodeId: e.target.value.trim() }))}
                disabled={busy}
                autoComplete="off"
              />
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Bonus event credits"
                value={promoForm.bonusEventCredits}
                onChange={(e) => setPromoForm((f) => ({ ...f, bonusEventCredits: e.target.value }))}
                disabled={busy}
              />
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Max redemptions (optional)"
                value={promoForm.maxRedemptions}
                onChange={(e) => setPromoForm((f) => ({ ...f, maxRedemptions: e.target.value }))}
                disabled={busy}
              />
              <input
                type="date"
                className="input"
                placeholder="Redeem by"
                value={promoForm.redeemBy}
                onChange={(e) => setPromoForm((f) => ({ ...f, redeemBy: e.target.value }))}
                disabled={busy}
                title="Redeem by date (optional)"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy || !promoForm.code.trim()}>
              Create promo code
            </button>
          </form>
          {promoCodes === null ? (
            <p className="admin-page__muted" style={{ marginTop: '0.75rem' }}>
              Loading promo codes…
            </p>
          ) : promoCodes.length === 0 ? (
            <p className="admin-page__muted" style={{ marginTop: '0.75rem' }}>
              No promo codes yet.
            </p>
          ) : (
            <div className="admin-page__promo-table-wrap" style={{ marginTop: '0.75rem', overflowX: 'auto' }}>
              <table className="admin-page__promo-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Stripe promo</th>
                    <th>Bonus credits</th>
                    <th>Max uses</th>
                    <th>Redeem by</th>
                    <th>Active</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {promoCodes.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.code}</strong>
                      </td>
                      <td>
                        <code>{p.stripe_promotion_code_id || '—'}</code>
                      </td>
                      <td>{p.bonus_event_credits ?? 0}</td>
                      <td>{p.max_redemptions ?? '—'}</td>
                      <td>{formatPromoDate(p.redeem_by)}</td>
                      <td>{p.active === false ? 'No' : 'Yes'}</td>
                      <td>{formatPromoDate(p.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="admin-page__table-wrap" style={{ marginBottom: '2rem' }}>
          <h2 className="admin-page__h2">Grant event credits</h2>
          {grantError && <p className="admin-page__error">{grantError}</p>}
          {grantSavedAt != null && (
            <p className="admin-page__muted" style={{ marginBottom: '0.5rem' }}>
              Credits granted.{grantCreditTotal != null ? ` Org now has ${grantCreditTotal} available.` : ''}
            </p>
          )}
          <form className="admin-page__add" onSubmit={(e) => void grantCreditsToOrg(e)}>
            <div className="admin-page__add-row" style={{ flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
              <select
                className="input"
                value={grantOrgId}
                onChange={(e) => setGrantOrgId(e.target.value)}
                disabled={busy}
                style={{ minWidth: '220px' }}
              >
                <option value="">Select organization…</option>
                {(orgs || []).map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    #{o.id} {o.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="numeric"
                className="input"
                placeholder="Credits to add"
                value={grantDelta}
                onChange={(e) => setGrantDelta(e.target.value)}
                disabled={busy}
                style={{ maxWidth: '120px' }}
              />
            </div>
            <input
              type="text"
              className="input"
              placeholder="Reason (e.g. Launch partner — ACME)"
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              disabled={busy}
              style={{ width: '100%', marginBottom: '0.65rem' }}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !grantOrgId.trim() || !Number.isFinite(Number(grantDelta)) || Number(grantDelta) <= 0}
            >
              Grant credits
            </button>
          </form>
        </section>

        <h2 className="admin-page__h2" style={{ marginBottom: '0.75rem' }}>
          Host allowlist
        </h2>

        <form className="admin-page__add" onSubmit={(e) => void addEmail(e)}>
          <label htmlFor="admin-new-email" className="admin-page__label">
            Add email
          </label>
          <div className="admin-page__add-row">
            <input
              id="admin-new-email"
              type="email"
              className="input"
              placeholder="newhost@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              autoComplete="email"
              disabled={busy}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !newEmail.trim().includes('@')}>
              <UserPlus size={18} aria-hidden />
              Add
            </button>
          </div>
        </form>

        {listError && <p className="admin-page__error">{listError}</p>}

        <div className="admin-page__table-wrap">
          <h2 className="admin-page__h2">Allowed emails</h2>
          {rows === null ? (
            <p className="admin-page__muted">Loading list…</p>
          ) : rows.length === 0 ? (
            <p className="admin-page__muted">No entries yet. Add an email above.</p>
          ) : (
            <ul className="admin-page__list">
              {rows.map((r) => (
                <li key={r.email} className="admin-page__row">
                  <span className="admin-page__row-email">{r.email}</span>
                  <button
                    type="button"
                    className="admin-page__remove"
                    onClick={() => void removeEmail(r.email)}
                    disabled={busy}
                    aria-label={`Remove ${r.email}`}
                  >
                    <Trash2 size={18} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Link to="/" className="admin-page__back admin-page__back--footer">
          <ArrowLeft size={18} aria-hidden /> Back to home
        </Link>
      </div>
    </div>
  );
};

export default AdminPage;
