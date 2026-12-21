/**
 * Host tip jar: Stripe Connect Express (card tips → host) + deep-link rails.
 * Tempo takes no platform fee in v1 (application_fee_amount: 0).
 */

const Stripe = require('stripe');

const TIP_MIN_CENTS = 100;
const TIP_MAX_CENTS = 10000;
const DEFAULT_PRESETS = [300, 500, 1000];

function getStripe() {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
  return new Stripe(key);
}

function publicAppOrigin() {
  const raw = (
    process.env.PUBLIC_APP_URL ||
    process.env.CLIENT_APP_URL ||
    process.env.CLIENT_URL ||
    ''
  ).trim();
  if (raw) return raw.replace(/\/$/, '');
  return 'http://localhost:3000';
}

function trimStr(s, max) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return '';
  return t.length > max ? t.slice(0, max) : t;
}

/**
 * Coerce host-typed tip links into a real URL before validation.
 * Accepts bare domains (venmo.com/Name), @handles, and $cashtags.
 */
function normalizeTipLinkInput(s, rail) {
  let t = trimStr(s, 500);
  if (!t) return '';
  // Strip accidental wrapping quotes / angle brackets from paste.
  t = t.replace(/^['"<]+|['">]+$/g, '').trim();
  if (!t) return '';

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(t);
  if (hasScheme) return t;

  // Bare handle / cashtag → rail homepage deep link.
  if (rail === 'venmo' && /^@?[A-Za-z0-9_-]{3,30}$/.test(t)) {
    return `https://venmo.com/${t.replace(/^@/, '')}`;
  }
  if (rail === 'cashapp' && /^\$?[A-Za-z0-9_]{1,20}$/.test(t)) {
    const tag = t.startsWith('$') ? t : `$${t}`;
    return `https://cash.app/${tag}`;
  }
  if (rail === 'paypal' && /^@?[A-Za-z0-9._-]{3,30}$/.test(t)) {
    return `https://paypal.me/${t.replace(/^@/, '')}`;
  }
  if (rail === 'kofi') {
    // Bare Ko-fi page slug (e.g. kommunitychest)
    if (/^[A-Za-z0-9_-]{2,40}$/.test(t)) {
      return `https://ko-fi.com/${t}`;
    }
    if (/^ko-fi\.com\/[A-Za-z0-9_./?#&=%-]+$/i.test(t) || /^www\.ko-fi\.com\//i.test(t)) {
      return `https://${t.replace(/^www\./i, '')}`;
    }
  }

  // Bare domain / path (e.g. venmo.com/LiquidKourage) → https
  if (/^[a-z0-9.-]+\.[a-z]{2,}([/?#].*)?$/i.test(t) || t.startsWith('www.')) {
    return `https://${t}`;
  }
  return t;
}

/** Prefer https://ko-fi.com/... pages for Kommunity Chest deep links. */
function sanitizeKofiUrl(s, maxLen = 500) {
  const href = sanitizeTipLink(s, maxLen, 'kofi');
  if (!href) return '';
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host !== 'ko-fi.com') return '';
    return u.href.slice(0, maxLen);
  } catch {
    return '';
  }
}

const DEFAULT_COMMUNITY_CHEST_URL = 'https://ko-fi.com/kommunitychest';

function sanitizeCommunityChest(raw) {
  if (raw == null) return undefined;
  const o = typeof raw === 'object' ? raw : {};
  let kofiUrl = sanitizeKofiUrl(o.kofiUrl || o.url || '');
  if (!kofiUrl && o.enabled === true) kofiUrl = DEFAULT_COMMUNITY_CHEST_URL;
  const membershipUrl = sanitizeKofiUrl(o.membershipUrl || '') || undefined;
  const enabled = o.enabled === true && Boolean(kofiUrl);
  // Nothing to store until the host enables or pastes a URL / membership link.
  if (!enabled && !kofiUrl && !membershipUrl && o.enabled !== false) return undefined;
  return {
    enabled,
    displayName: trimStr(o.displayName, 60) || 'Kommunity Chest',
    blurb:
      trimStr(o.blurb, 160) ||
      'Donations help community members in need — not a tip to the host.',
    kofiUrl: kofiUrl || DEFAULT_COMMUNITY_CHEST_URL,
    ...(membershipUrl ? { membershipUrl } : {}),
  };
}

/** Allow https links and common payment app schemes. */
function sanitizeTipLink(s, maxLen = 500, rail = null) {
  const t = normalizeTipLinkInput(s, rail);
  if (!t) return '';
  try {
    const u = new URL(t);
    const proto = u.protocol.replace(':', '').toLowerCase();
    if (
      proto === 'https' ||
      proto === 'http' ||
      proto === 'venmo' ||
      proto === 'cashapp' ||
      proto === 'paypal'
    ) {
      if (proto === 'http' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return '';
      return u.href.slice(0, maxLen);
    }
  } catch {
    /* ignore */
  }
  return '';
}

function sanitizePresetCents(raw) {
  const arr = Array.isArray(raw) ? raw : DEFAULT_PRESETS;
  const out = [];
  const seen = new Set();
  for (const n of arr) {
    const c = Math.round(Number(n));
    if (!Number.isFinite(c) || c < TIP_MIN_CENTS || c > TIP_MAX_CENTS) continue;
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
    if (out.length >= 6) break;
  }
  return out.length ? out.sort((a, b) => a - b) : [...DEFAULT_PRESETS];
}

function sanitizeTipJar(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const linksIn = o.links && typeof o.links === 'object' ? o.links : {};
  const links = {};
  const venmo = sanitizeTipLink(linksIn.venmo, 500, 'venmo');
  const cashapp = sanitizeTipLink(linksIn.cashapp, 500, 'cashapp');
  const paypal = sanitizeTipLink(linksIn.paypal, 500, 'paypal');
  const otherUrl = sanitizeTipLink(linksIn.otherUrl, 500, 'other');
  const otherLabel = trimStr(linksIn.otherLabel, 40);
  if (venmo) links.venmo = venmo;
  if (cashapp) links.cashapp = cashapp;
  if (paypal) links.paypal = paypal;
  if (otherUrl) {
    links.otherUrl = otherUrl;
    if (otherLabel) links.otherLabel = otherLabel;
  }
  const accountId = trimStr(o.stripeConnectAccountId, 120);
  const deepLinkNote = trimStr(o.deepLinkNote, 80) || undefined;
  const communityChest = sanitizeCommunityChest(o.communityChest);
  const nightGoalCents = sanitizeNightGoalCents(o.nightGoalCents);
  return {
    enabled: o.enabled === true,
    displayName: trimStr(o.displayName, 60) || undefined,
    deepLinkNote,
    presetCents: sanitizePresetCents(o.presetCents),
    allowCustomAmount: o.allowCustomAmount !== false,
    links,
    stripeConnectAccountId: accountId || undefined,
    stripeConnectChargesEnabled: o.stripeConnectChargesEnabled === true,
    nightGoalCents,
    ...(communityChest ? { communityChest } : {}),
  };
}

function sanitizeNightGoalCents(raw) {
  const c = Math.round(Number(raw));
  if (!Number.isFinite(c) || c <= 0) return 0;
  return Math.min(500000, Math.max(100, c));
}

/** Player-safe payload (no Connect account id). */
function tipJarPublicPayload(tipJar) {
  const t = sanitizeTipJar(tipJar);
  const communityChest =
    t.communityChest && t.communityChest.enabled === true && t.communityChest.kofiUrl
      ? {
          enabled: true,
          displayName: t.communityChest.displayName || 'Kommunity Chest',
          blurb:
            t.communityChest.blurb ||
            'Donations help community members in need — not a tip to the host.',
          kofiUrl: t.communityChest.kofiUrl,
          ...(t.communityChest.membershipUrl
            ? { membershipUrl: t.communityChest.membershipUrl }
            : {}),
        }
      : null;
  const hasLinks = Boolean(
    t.links.venmo || t.links.cashapp || t.links.paypal || t.links.otherUrl,
  );
  const cardTipsEnabled = Boolean(
    t.enabled && t.stripeConnectAccountId && t.stripeConnectChargesEnabled,
  );
  // Host tip rails only when tip jar is enabled; Kommunity Chest can be always-on alone.
  const hostLinks = t.enabled ? t.links : {};
  const hostHasLinks = Boolean(
    t.enabled && (hostLinks.venmo || hostLinks.cashapp || hostLinks.paypal || hostLinks.otherUrl),
  );
  if (!t.enabled && !communityChest) return null;
  if (t.enabled && !hasLinks && !cardTipsEnabled && !communityChest) return null;
  if (!t.enabled && !communityChest) return null;
  return {
    enabled: true,
    displayName: t.displayName || 'Tip the host',
    deepLinkNote: t.deepLinkNote || 'Tempo tip',
    presetCents: t.presetCents,
    allowCustomAmount: t.allowCustomAmount,
    links: hostHasLinks || cardTipsEnabled ? hostLinks : {},
    cardTipsEnabled,
    nightGoalCents: t.nightGoalCents || 0,
    ...(communityChest ? { communityChest } : {}),
  };
}

async function ensureHostTipsTable(db) {
  if (!db) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS host_tips (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      room_id TEXT,
      player_id TEXT,
      player_name TEXT,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      rail TEXT NOT NULL DEFAULT 'stripe',
      stripe_checkout_session_id TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_host_tips_org_created
    ON host_tips (organization_id, created_at DESC)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_host_tips_org_room_created
    ON host_tips (organization_id, room_id, created_at DESC)
  `);
}

const TIP_OPEN_RAILS = new Set(['venmo', 'cashapp', 'paypal', 'other']);

function normalizeTipOpenRail(raw) {
  const rail = trimStr(raw, 20).toLowerCase();
  return TIP_OPEN_RAILS.has(rail) ? rail : '';
}

function tipJarHasOpenRail(tipJar, rail) {
  const t = sanitizeTipJar(tipJar);
  if (!t.enabled) return false;
  if (rail === 'venmo') return !!t.links.venmo;
  if (rail === 'cashapp') return !!t.links.cashapp;
  if (rail === 'paypal') return !!t.links.paypal;
  if (rail === 'other') return !!t.links.otherUrl;
  return false;
}

function tipRailLabel(rail) {
  if (rail === 'cashapp') return 'Cash App';
  if (rail === 'paypal') return 'PayPal';
  if (rail === 'venmo') return 'Venmo';
  if (rail === 'other') return 'the tip link';
  return 'card';
}

function hostTipMessage(tip) {
  const who = trimStr(tip?.player_name || tip?.playerName, 80) || 'A player';
  const cents = Number(tip?.amount_cents ?? tip?.amountCents);
  const dollars = Number.isFinite(cents) && cents > 0 ? `$${(cents / 100).toFixed(2)}` : '';
  const status = trimStr(tip?.status, 20) || 'completed';
  const rail = trimStr(tip?.rail, 20) || 'stripe';
  if (status === 'opened') {
    const label = tipRailLabel(rail);
    return dollars ? `${who} opened ${label} · ${dollars}` : `${who} opened ${label}`;
  }
  if (status === 'received') {
    const label = tipRailLabel(rail);
    return dollars ? `${who} tipped ${dollars} via ${label}` : `${who} tipped via ${label}`;
  }
  return dollars ? `${who} tipped ${dollars}` : `${who} tipped you`;
}

function hostTipPublicPayload(tip) {
  if (!tip) return null;
  const amountCents = Number(tip.amount_cents ?? tip.amountCents);
  const created = tip.created_at || tip.createdAt;
  const createdMs = created ? new Date(created).getTime() : Date.now();
  const payload = {
    id: String(tip.id),
    roomId: tip.room_id || tip.roomId || null,
    playerName: trimStr(tip.player_name || tip.playerName, 80) || 'A player',
    playerId: trimStr(tip.player_id || tip.playerId, 80) || null,
    amountCents: Number.isFinite(amountCents) && amountCents > 0 ? amountCents : null,
    currency: trimStr(tip.currency, 8) || 'usd',
    rail: trimStr(tip.rail, 20) || 'stripe',
    status: trimStr(tip.status, 20) || 'completed',
    createdAt: Number.isFinite(createdMs) ? createdMs : Date.now(),
  };
  payload.message = hostTipMessage(payload);
  return payload;
}

async function getTipJarForOrganization(db, organizationId) {
  const r = await db.query('SELECT venue_settings FROM organizations WHERE id = $1', [organizationId]);
  if (!r.rows.length) return sanitizeTipJar({});
  let vs = r.rows[0].venue_settings;
  if (typeof vs === 'string') {
    try {
      vs = JSON.parse(vs);
    } catch {
      vs = {};
    }
  }
  return sanitizeTipJar(vs && typeof vs === 'object' ? vs.tipJar : {});
}

async function patchTipJarForOrganization(db, organizationId, patch) {
  const r = await db.query('SELECT venue_settings FROM organizations WHERE id = $1', [organizationId]);
  if (!r.rows.length) throw new Error('organization not found');
  let vs = r.rows[0].venue_settings;
  if (typeof vs === 'string') {
    try {
      vs = JSON.parse(vs);
    } catch {
      vs = {};
    }
  }
  if (!vs || typeof vs !== 'object') vs = {};
  const current = sanitizeTipJar(vs.tipJar);
  const merged = sanitizeTipJar({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  // Preserve nested links merge when patch only sets some link keys
  if (patch && typeof patch === 'object' && patch.links && typeof patch.links === 'object') {
    merged.links = sanitizeTipJar({
      ...merged,
      links: { ...current.links, ...patch.links },
    }).links;
  }
  if (
    patch &&
    typeof patch === 'object' &&
    patch.communityChest &&
    typeof patch.communityChest === 'object'
  ) {
    const nextChest = sanitizeCommunityChest({
      ...(current.communityChest || {}),
      ...patch.communityChest,
    });
    if (nextChest) merged.communityChest = nextChest;
    else delete merged.communityChest;
  }
  const nextVs = { ...vs, tipJar: merged };
  await db.query(`UPDATE organizations SET venue_settings = $2::jsonb WHERE id = $1`, [
    organizationId,
    JSON.stringify(nextVs),
  ]);
  return merged;
}

async function createConnectOnboardingLink(db, { organizationId, hostUserId, returnPath }) {
  const tipJar = await getTipJarForOrganization(db, organizationId);
  const stripe = getStripe();
  let accountId = tipJar.stripeConnectAccountId;
  if (!accountId) {
    const account = await stripe.accounts.create({
      type: 'express',
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      metadata: {
        organization_id: String(organizationId),
        host_user_id: String(hostUserId || ''),
        tempo: 'host_tip_jar',
      },
    });
    accountId = account.id;
    await patchTipJarForOrganization(db, organizationId, {
      stripeConnectAccountId: accountId,
      stripeConnectChargesEnabled: false,
    });
  } else {
    // Refresh charges_enabled from Stripe
    try {
      const acct = await stripe.accounts.retrieve(accountId);
      const ready = !!(acct.charges_enabled && acct.details_submitted);
      if (ready !== tipJar.stripeConnectChargesEnabled) {
        await patchTipJarForOrganization(db, organizationId, {
          stripeConnectChargesEnabled: ready,
        });
      }
    } catch {
      /* ignore */
    }
  }

  const origin = publicAppOrigin();
  let path = typeof returnPath === 'string' ? returnPath.trim() : '';
  if (!path.startsWith('/') || path.startsWith('//')) path = '/org';
  const sep = path.includes('?') ? '&' : '?';
  const accountLink = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${origin}${path}${sep}tipJar=connect_refresh`,
    return_url: `${origin}${path}${sep}tipJar=connect_return`,
    type: 'account_onboarding',
  });
  return { url: accountLink.url, accountId };
}

async function refreshConnectStatus(db, organizationId) {
  const tipJar = await getTipJarForOrganization(db, organizationId);
  if (!tipJar.stripeConnectAccountId) {
    return { ...tipJar, stripeConnectChargesEnabled: false };
  }
  const stripe = getStripe();
  const acct = await stripe.accounts.retrieve(tipJar.stripeConnectAccountId);
  const ready = !!(acct.charges_enabled && acct.details_submitted);
  if (ready !== tipJar.stripeConnectChargesEnabled) {
    return patchTipJarForOrganization(db, organizationId, {
      stripeConnectChargesEnabled: ready,
    });
  }
  return tipJar;
}

function clampTipAmountCents(raw) {
  const c = Math.round(Number(raw));
  if (!Number.isFinite(c)) return null;
  if (c < TIP_MIN_CENTS || c > TIP_MAX_CENTS) return null;
  return c;
}

async function createHostTipCheckout(db, {
  organizationId,
  roomId,
  amountCents,
  playerId,
  playerName,
}) {
  const tipJar = await getTipJarForOrganization(db, organizationId);
  if (!tipJar.enabled) {
    const err = new Error('Tipping is not enabled for this host.');
    err.code = 'tips_disabled';
    throw err;
  }
  if (!tipJar.stripeConnectAccountId || !tipJar.stripeConnectChargesEnabled) {
    const err = new Error('Host has not finished Stripe setup for card tips.');
    err.code = 'tips_card_unavailable';
    throw err;
  }
  const cents = clampTipAmountCents(amountCents);
  if (cents == null) {
    const err = new Error(
      `Tip amount must be between $${(TIP_MIN_CENTS / 100).toFixed(2)} and $${(TIP_MAX_CENTS / 100).toFixed(2)}.`,
    );
    err.code = 'tips_bad_amount';
    throw err;
  }

  const stripe = getStripe();
  const origin = publicAppOrigin();
  const label = tipJar.displayName || 'Tip the host';
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    success_url: `${origin}/player/${encodeURIComponent(roomId)}?tip=thanks`,
    cancel_url: `${origin}/player/${encodeURIComponent(roomId)}?tip=cancel`,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: cents,
          product_data: {
            name: label,
            description: `Tip for room ${roomId}`,
          },
        },
      },
    ],
    payment_intent_data: {
      application_fee_amount: 0,
      transfer_data: {
        destination: tipJar.stripeConnectAccountId,
      },
      metadata: {
        type: 'host_tip',
        organization_id: String(organizationId),
        room_id: String(roomId || ''),
        player_id: String(playerId || ''),
        player_name: String(playerName || '').slice(0, 80),
      },
    },
    metadata: {
      type: 'host_tip',
      organization_id: String(organizationId),
      room_id: String(roomId || ''),
      player_id: String(playerId || ''),
      player_name: String(playerName || '').slice(0, 80),
      amount_cents: String(cents),
    },
  });

  return { sessionId: session.id, url: session.url, amountCents: cents };
}

/**
 * @returns {Promise<{ handled: boolean, tip?: object }>}
 */
async function handleTipCheckoutCompleted(db, session) {
  if (!session || session.metadata?.type !== 'host_tip') {
    return { handled: false };
  }
  await ensureHostTipsTable(db);
  const organizationId = parseInt(session.metadata.organization_id || '', 10);
  if (!Number.isFinite(organizationId) || organizationId <= 0) {
    return { handled: true };
  }
  const amountCents =
    clampTipAmountCents(session.metadata.amount_cents) ||
    (session.amount_total != null ? Math.round(Number(session.amount_total)) : null);
  if (amountCents == null) return { handled: true };

  const roomId = String(session.metadata.room_id || '').trim() || null;
  const playerId = String(session.metadata.player_id || '').trim() || null;
  const playerName = String(session.metadata.player_name || '').trim() || null;
  const currency = String(session.currency || 'usd').toLowerCase();

  try {
    const ins = await db.query(
      `INSERT INTO host_tips (
         organization_id, room_id, player_id, player_name, amount_cents, currency, rail,
         stripe_checkout_session_id, status
       ) VALUES ($1,$2,$3,$4,$5,$6,'stripe',$7,'completed')
       ON CONFLICT (stripe_checkout_session_id) DO NOTHING
       RETURNING id, organization_id, room_id, player_id, player_name, amount_cents, currency, rail, status, created_at`,
      [
        organizationId,
        roomId,
        playerId,
        playerName,
        amountCents,
        currency,
        session.id,
      ],
    );
    const tip = ins.rows[0] || null;
    return { handled: true, tip };
  } catch (e) {
    console.error('[tips] record tip failed:', e?.message || e);
    return { handled: true };
  }
}

async function recordHostTipOpen(db, {
  organizationId,
  roomId,
  playerId,
  playerName,
  amountCents,
  rail,
}) {
  const openRail = normalizeTipOpenRail(rail);
  if (!openRail) {
    const err = new Error('Unknown tip link.');
    err.code = 'tips_bad_rail';
    throw err;
  }
  const tipJar = await getTipJarForOrganization(db, organizationId);
  if (!tipJarHasOpenRail(tipJar, openRail)) {
    const err = new Error('That tip link is not available.');
    err.code = 'tips_rail_unavailable';
    throw err;
  }
  await ensureHostTipsTable(db);
  const cents = clampTipAmountCents(amountCents);
  if (cents == null) {
    const err = new Error(
      `Tip amount must be between $${(TIP_MIN_CENTS / 100).toFixed(2)} and $${(TIP_MAX_CENTS / 100).toFixed(2)}.`,
    );
    err.code = 'tips_bad_amount';
    throw err;
  }
  const ins = await db.query(
    `INSERT INTO host_tips (
       organization_id, room_id, player_id, player_name, amount_cents, currency, rail, status
     ) VALUES ($1,$2,$3,$4,$5,'usd',$6,'opened')
     RETURNING id, organization_id, room_id, player_id, player_name, amount_cents, currency, rail, status, created_at`,
    [
      organizationId,
      String(roomId || '').trim() || null,
      trimStr(playerId, 80) || null,
      trimStr(playerName, 80) || null,
      cents,
      openRail,
    ],
  );
  return ins.rows[0] || null;
}

async function listHostTips(db, { organizationId, roomId, limit = 50 }) {
  await ensureHostTipsTable(db);
  const cap = Math.min(100, Math.max(1, Math.round(Number(limit) || 50)));
  const room = String(roomId || '').trim() || null;
  const rows = await db.query(
    `SELECT id, organization_id, room_id, player_id, player_name, amount_cents, currency, rail, status, created_at
     FROM host_tips
     WHERE organization_id = $1
       AND ($2::text IS NULL OR room_id = $2)
     ORDER BY created_at DESC
     LIMIT $3`,
    [organizationId, room, cap],
  );
  return rows.rows.map(hostTipPublicPayload).filter(Boolean);
}

function tipCountsTowardGoal(tip) {
  const status = String(tip?.status || '');
  return status === 'completed' || status === 'received';
}

async function sumHostTipsRaised(db, { organizationId, roomId }) {
  await ensureHostTipsTable(db);
  const room = String(roomId || '').trim() || null;
  const rows = await db.query(
    `SELECT COALESCE(SUM(amount_cents), 0)::int AS raised
     FROM host_tips
     WHERE organization_id = $1
       AND ($2::text IS NULL OR room_id = $2)
       AND status IN ('completed', 'received')`,
    [organizationId, room],
  );
  return Math.max(0, Number(rows.rows[0]?.raised) || 0);
}

async function markHostTipReceived(db, { organizationId, tipId }) {
  await ensureHostTipsTable(db);
  const id = parseInt(tipId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  const upd = await db.query(
    `UPDATE host_tips
     SET status = 'received'
     WHERE id = $1
       AND organization_id = $2
       AND status = 'opened'
     RETURNING id, organization_id, room_id, player_id, player_name, amount_cents, currency, rail, status, created_at`,
    [id, organizationId],
  );
  return upd.rows[0] || null;
}

module.exports = {
  TIP_MIN_CENTS,
  TIP_MAX_CENTS,
  DEFAULT_PRESETS,
  DEFAULT_COMMUNITY_CHEST_URL,
  sanitizeTipJar,
  sanitizeCommunityChest,
  sanitizeKofiUrl,
  tipJarPublicPayload,
  ensureHostTipsTable,
  getTipJarForOrganization,
  patchTipJarForOrganization,
  createConnectOnboardingLink,
  refreshConnectStatus,
  createHostTipCheckout,
  handleTipCheckoutCompleted,
  recordHostTipOpen,
  listHostTips,
  sumHostTipsRaised,
  markHostTipReceived,
  tipCountsTowardGoal,
  hostTipPublicPayload,
  hostTipMessage,
  normalizeTipOpenRail,
  tipJarHasOpenRail,
  sanitizeNightGoalCents,
  clampTipAmountCents,
  publicAppOrigin,
};
