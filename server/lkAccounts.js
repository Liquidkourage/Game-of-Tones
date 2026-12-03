/**
 * Optional bridge to the shared Liquid Kourage account service.
 * When LK_ACCOUNTS_URL, LK_ACCOUNTS_SERVICE_KEY, or LK_JWT_SECRET is missing,
 * every function here is a no-op and Game of Tones behaves as it does today.
 */

const crypto = require('crypto');
const playerAccounts = require('./playerAccounts');
const playerAuth = require('./playerAuth');

const COOKIE_NAME = 'lk_player';

function currentEnv() {
  return {
    url: String(process.env.LK_ACCOUNTS_URL || '').trim().replace(/\/$/, ''),
    serviceKey: String(process.env.LK_ACCOUNTS_SERVICE_KEY || '').trim(),
    jwtSecret: String(process.env.LK_JWT_SECRET || '').trim(),
    cookieDomain: String(process.env.LK_COOKIE_DOMAIN || '').trim(),
  };
}

function isEnabled(source) {
  const env = source || currentEnv();
  return Boolean(env.url && env.serviceKey && env.jwtSecret);
}

function bridgeHint() {
  return isEnabled() ? { lkBridge: true } : {};
}

const INVALID_PASSWORD = 'Invalid email or password';
const STALE_PASSWORD = 'That password was changed. Sign in with your current Liquid Kourage password.';

function decidePasswordSync({ hasLocal, localOk, linked, sharedExists, sharedOk, unavailable }) {
  if (!hasLocal) {
    if (unavailable || !sharedOk) return 'reject';
    return 'create';
  }
  if (unavailable || !sharedExists) return localOk ? 'local' : 'reject';
  if (sharedOk && (localOk || linked)) return 'shared';
  if (!sharedOk && linked) return 'stale';
  if (localOk) return 'local';
  return 'reject';
}

function verifySharedPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const actual = crypto.scryptSync(String(password), parts[1], 64);
    const expected = Buffer.from(parts[2], 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function lookupIdentity(email) {
  if (!isEnabled() || !email) return { unavailable: false, identity: null };
  try {
    const env = currentEnv();
    const response = await fetch(`${env.url}/v1/internal/lookup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-LK-Service-Key': env.serviceKey,
      },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(4000),
    });
    if (response.status === 404) return { unavailable: false, identity: null };
    if (!response.ok) return { unavailable: true, identity: null };
    return { unavailable: false, identity: await response.json() };
  } catch {
    return { unavailable: true, identity: null };
  }
}

async function resolveGotLogin(db, email, password) {
  const local = await playerAccounts.findAccountByEmail(db, email);
  const localOk = !!(local && playerAuth.verifyPassword(String(password), local.password_hash));
  const looked = await lookupIdentity(local ? local.email : email);
  const identity = looked.identity;
  const sharedOk = !!(identity && verifySharedPassword(password, identity.passwordHash));
  const linked = !!(local && identity && local.lk_account_id && local.lk_account_id === identity.id);
  const action = decidePasswordSync({
    hasLocal: !!local,
    localOk,
    linked,
    sharedExists: !!identity,
    sharedOk,
    unavailable: looked.unavailable,
  });
  if (action === 'reject') {
    const err = new Error(INVALID_PASSWORD);
    err.statusCode = 401;
    throw err;
  }
  if (action === 'stale') {
    const err = new Error(STALE_PASSWORD);
    err.statusCode = 401;
    throw err;
  }
  if (action === 'create') {
    return playerAccounts.createFromSharedIdentity(db, {
      email: identity.email,
      passwordHash: identity.passwordHash,
      displayName: identity.displayName,
      avatar: identity.avatar,
      lkAccountId: identity.id,
    });
  }
  if (action === 'shared') {
    if (local.password_hash !== identity.passwordHash) {
      await playerAccounts.setPasswordHash(db, local.id, identity.passwordHash);
    }
    if (local.lk_account_id !== identity.id) {
      await playerAccounts.attachLkAccountId(db, local.id, identity.id);
    }
    return playerAccounts.getAccountForLink(db, local.id);
  }
  return local;
}

async function syncChangedPassword(row, currentPassword) {
  if (!isEnabled() || !row || !row.password_hash || !row.email) return { shared: false, id: null };
  const env = currentEnv();
  if (row.lk_account_id) {
    const response = await fetch(`${env.url}/v1/internal/password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-LK-Service-Key': env.serviceKey,
      },
      body: JSON.stringify({ id: row.lk_account_id, passwordHash: row.password_hash }),
      signal: AbortSignal.timeout(4000),
    });
    return { shared: response.ok, id: row.lk_account_id };
  }
  const response = await fetch(`${env.url}/v1/internal/password/rotate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-LK-Service-Key': env.serviceKey,
    },
    body: JSON.stringify({
      email: row.email,
      currentPassword,
      passwordHash: row.password_hash,
    }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) return { shared: false, id: null };
  const body = await response.json().catch(() => ({}));
  if (body.conflict || !body.id) return { shared: false, id: null };
  return { shared: true, id: body.id };
}

function interpretUpsert(body) {
  if (!body || body.conflict || !body.exchangeCode || !body.user || !body.user.id) return null;
  return {
    exchangeCode: String(body.exchangeCode),
    accountId: String(body.user.id),
  };
}

function planLink({ localByLkId, localByEmail, remote }) {
  if (!remote || !remote.id || !remote.email || !remote.passwordHash) return { action: 'refuse' };
  if (localByLkId && localByLkId.id != null) return { action: 'use', playerId: localByLkId.id };
  if (localByEmail && localByEmail.id != null) {
    if (localByEmail.password_hash && localByEmail.password_hash === remote.passwordHash) {
      return { action: 'link', playerId: localByEmail.id, lkAccountId: String(remote.id) };
    }
    return { action: 'refuse' };
  }
  return {
    action: 'create',
    email: remote.email,
    passwordHash: remote.passwordHash,
    displayName: remote.displayName,
    avatar: remote.avatar || '',
    lkAccountId: String(remote.id),
  };
}

function readLkCookie(req) {
  if (!req) return '';
  if (req.cookies && typeof req.cookies[COOKIE_NAME] === 'string' && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  const header = req.headers && req.headers.cookie;
  if (!header || typeof header !== 'string') return '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() !== COOKIE_NAME) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

function identityIdFromToken(token, secret) {
  if (!token || !secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const left = Buffer.from(parts[2]);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload || payload.typ !== 'lk-player' || typeof payload.sub !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

function shortAvatar(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048 ? value : undefined;
}

async function fetchIdentity(id) {
  const env = currentEnv();
  const response = await fetch(`${env.url}/v1/internal/identities/${encodeURIComponent(id)}`, {
    headers: { 'X-LK-Service-Key': env.serviceKey },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) return null;
  return response.json();
}

async function publishFromGotAccount(db, row, password) {
  if (!isEnabled() || !db || !row || !row.password_hash || !row.email || row.id == null) return null;
  const env = currentEnv();
  const avatar = shortAvatar(row.avatar);
  const response = await fetch(`${env.url}/v1/internal/upsert`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-LK-Service-Key': env.serviceKey,
    },
    body: JSON.stringify({
      email: row.email,
      passwordHash: row.password_hash,
      displayName: row.display_name,
      ...(avatar !== undefined ? { avatar } : {}),
      ...(typeof password === 'string' && password ? { password } : {}),
    }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) return null;
  const parsed = interpretUpsert(await response.json());
  if (!parsed) return null;
  await playerAccounts.attachLkAccountId(db, row.id, parsed.accountId);
  return { accountsUrl: env.url, exchangeCode: parsed.exchangeCode, accountId: parsed.accountId };
}

async function bridgeSession(db, playerId) {
  if (!isEnabled() || !db || playerId == null) return null;
  const row = await playerAccounts.getAccountForLink(db, playerId);
  return publishFromGotAccount(db, row);
}

async function pushProfile(row) {
  if (!isEnabled() || !row || !row.lk_account_id) return;
  const env = currentEnv();
  const avatar = shortAvatar(row.avatar);
  await fetch(`${env.url}/v1/internal/profile`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-LK-Service-Key': env.serviceKey,
    },
    body: JSON.stringify({
      id: row.lk_account_id,
      displayName: row.display_name,
      ...(avatar !== undefined ? { avatar } : {}),
    }),
    signal: AbortSignal.timeout(4000),
  });
}

async function adoptLinkedPlayer(db, req, res) {
  if (!isEnabled() || !db) return null;
  const identityId = identityIdFromToken(readLkCookie(req), currentEnv().jwtSecret);
  if (!identityId) return null;
  let remote = null;
  try {
    remote = await fetchIdentity(identityId);
  } catch (err) {
    console.error('lk adopt fetch:', err && err.message ? err.message : err);
    return null;
  }
  const localByLkId = await playerAccounts.findByLkAccountId(db, identityId);
  const localByEmail = localByLkId ? null : await playerAccounts.findAccountByEmail(db, remote && remote.email);
  const plan = planLink({ localByLkId, localByEmail, remote });
  if (plan.action === 'refuse') return null;
  let playerId = null;
  if (plan.action === 'use') playerId = plan.playerId;
  if (plan.action === 'link') {
    await playerAccounts.attachLkAccountId(db, plan.playerId, plan.lkAccountId);
    playerId = plan.playerId;
  }
  if (plan.action === 'create') {
    const created = await playerAccounts.createFromSharedIdentity(db, plan);
    playerId = created && created.id;
  }
  if (playerId == null) return null;
  const token = playerAuth.setPlayerSessionCookie(res, playerId);
  return { playerId, token };
}

function clearSharedCookie(res) {
  if (!isEnabled() || !res || typeof res.append !== 'function') return;
  const env = currentEnv();
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const domain = env.cookieDomain ? `; Domain=${env.cookieDomain}` : '';
  res.append('Set-Cookie', `lk_player=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}${domain}`);
}

module.exports = {
  isEnabled,
  bridgeHint,
  interpretUpsert,
  planLink,
  readLkCookie,
  identityIdFromToken,
  publishFromGotAccount,
  decidePasswordSync,
  resolveGotLogin,
  syncChangedPassword,
  bridgeSession,
  pushProfile,
  adoptLinkedPlayer,
  clearSharedCookie,
};
