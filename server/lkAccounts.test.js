const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const lk = require('./lkAccounts');

test('a linked game follows the shared password and an unlinked game does not', () => {
  assert.equal(lk.decidePasswordSync({
    hasLocal: true, localOk: false, linked: true, sharedExists: true, sharedOk: true, unavailable: false,
  }), 'shared');
  assert.equal(lk.decidePasswordSync({
    hasLocal: true, localOk: true, linked: true, sharedExists: true, sharedOk: false, unavailable: false,
  }), 'stale');
  assert.equal(lk.decidePasswordSync({
    hasLocal: true, localOk: false, linked: false, sharedExists: true, sharedOk: true, unavailable: false,
  }), 'reject');
  assert.equal(lk.decidePasswordSync({
    hasLocal: true, localOk: true, linked: false, sharedExists: true, sharedOk: false, unavailable: false,
  }), 'local');
  assert.equal(lk.decidePasswordSync({
    hasLocal: false, localOk: false, linked: false, sharedExists: true, sharedOk: true, unavailable: false,
  }), 'create');
});

test('the bridge stays off unless every setting is present', () => {
  assert.equal(lk.isEnabled({ url: '', serviceKey: 'k', jwtSecret: 's' }), false);
  assert.equal(lk.isEnabled({ url: 'https://accounts.example', serviceKey: '', jwtSecret: 's' }), false);
  assert.equal(lk.isEnabled({ url: 'https://accounts.example', serviceKey: 'k', jwtSecret: '' }), false);
  assert.equal(lk.isEnabled({
    url: 'https://accounts.example',
    serviceKey: 'k',
    jwtSecret: 's',
  }), true);
});

test('a conflicting shared account does not produce a session', () => {
  assert.equal(lk.interpretUpsert({ conflict: true }), null);
  assert.equal(lk.interpretUpsert({ conflict: false }), null);
  assert.deepEqual(
    lk.interpretUpsert({ conflict: false, exchangeCode: 'abc', user: { id: 'uuid-1' } }),
    { exchangeCode: 'abc', accountId: 'uuid-1' }
  );
});

test('an existing Game of Tones player is linked only when the password hash matches', () => {
  const remote = { id: 'uuid-1', email: 'ada@example.com', passwordHash: 'scrypt:aa:bb', displayName: 'Ada' };
  assert.equal(lk.planLink({ localByLkId: { id: 7 }, localByEmail: null, remote }).action, 'use');
  assert.deepEqual(
    lk.planLink({
      localByLkId: null,
      localByEmail: { id: 7, password_hash: 'scrypt:aa:bb' },
      remote,
    }),
    { action: 'link', playerId: 7, lkAccountId: 'uuid-1' }
  );
  assert.equal(
    lk.planLink({
      localByLkId: null,
      localByEmail: { id: 7, password_hash: 'scrypt:cc:dd' },
      remote,
    }).action,
    'refuse'
  );
  assert.equal(
    lk.planLink({ localByLkId: null, localByEmail: null, remote }).action,
    'create'
  );
  assert.equal(lk.planLink({ localByLkId: null, localByEmail: null, remote: null }).action, 'refuse');
});

test('only a valid shared-account token is accepted', () => {
  const secret = 'test-secret';
  function sign(payload) {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
    return `${header}.${body}.${sig}`;
  }
  const good = sign({ sub: 'uuid-1', typ: 'lk-player', exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(lk.identityIdFromToken(good, secret), 'uuid-1');
  assert.equal(lk.identityIdFromToken(good, 'other-secret'), null);
  const expired = sign({ sub: 'uuid-1', typ: 'lk-player', exp: Math.floor(Date.now() / 1000) - 10 });
  assert.equal(lk.identityIdFromToken(expired, secret), null);
  const host = sign({ sub: '12', typ: 'player', exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(lk.identityIdFromToken(host, secret), null);
});
