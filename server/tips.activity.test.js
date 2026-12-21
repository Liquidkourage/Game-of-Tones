const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  hostTipMessage,
  hostTipPublicPayload,
  normalizeTipOpenRail,
  tipJarHasOpenRail,
  sanitizeNightGoalCents,
  sanitizeTipJar,
  tipJarPublicPayload,
  tipCountsTowardGoal,
} = require('./tips');

describe('host tip activity', () => {
  it('labels card payments and app opens differently', () => {
    assert.equal(
      hostTipMessage({ player_name: 'Alex', amount_cents: 500, rail: 'stripe', status: 'completed' }),
      'Alex tipped $5.00',
    );
    assert.equal(
      hostTipMessage({ player_name: 'Alex', amount_cents: 500, rail: 'venmo', status: 'opened' }),
      'Alex opened Venmo · $5.00',
    );
    assert.equal(
      hostTipMessage({ playerName: 'Sam', amountCents: 300, rail: 'cashapp', status: 'opened' }),
      'Sam opened Cash App · $3.00',
    );
  });

  it('accepts only the host tip-app rails', () => {
    assert.equal(normalizeTipOpenRail('Venmo'), 'venmo');
    assert.equal(normalizeTipOpenRail('stripe'), '');
    assert.equal(normalizeTipOpenRail('kofi'), '');
  });

  it('requires the matching tip-jar link before an open counts', () => {
    const tipJar = {
      enabled: true,
      links: { venmo: 'https://venmo.com/Host' },
    };
    assert.equal(tipJarHasOpenRail(tipJar, 'venmo'), true);
    assert.equal(tipJarHasOpenRail(tipJar, 'paypal'), false);
    assert.equal(tipJarHasOpenRail({ ...tipJar, enabled: false }, 'venmo'), false);
  });

  it('builds a host list row from a stored tip', () => {
    const row = hostTipPublicPayload({
      id: 12,
      room_id: 'UIEX1',
      player_name: 'Alex',
      amount_cents: 500,
      currency: 'usd',
      rail: 'venmo',
      status: 'opened',
      created_at: '2026-12-21T20:00:00.000Z',
    });
    assert.equal(row.id, '12');
    assert.equal(row.status, 'opened');
    assert.equal(row.message, 'Alex opened Venmo · $5.00');
    assert.equal(row.createdAt, Date.parse('2026-12-21T20:00:00.000Z'));
    assert.equal(row.playerId, null);
  });

  it('keeps the player id on host tip rows so thank-you grants can find them', () => {
    const row = hostTipPublicPayload({
      id: 13,
      room_id: 'UIEX1',
      player_id: 'client-abc',
      player_name: 'Alex',
      amount_cents: 500,
      rail: 'stripe',
      status: 'completed',
    });
    assert.equal(row.playerId, 'client-abc');
  });

  it('counts confirmed card tips and host-marked app tips toward the night goal', () => {
    assert.equal(tipCountsTowardGoal({ status: 'completed' }), true);
    assert.equal(tipCountsTowardGoal({ status: 'received' }), true);
    assert.equal(tipCountsTowardGoal({ status: 'opened' }), false);
    assert.equal(
      hostTipMessage({ player_name: 'Alex', amount_cents: 500, rail: 'venmo', status: 'received' }),
      'Alex tipped $5.00 via Venmo',
    );
  });

  it('stores a night tip goal only when the host sets a real dollar amount', () => {
    assert.equal(sanitizeNightGoalCents(0), 0);
    assert.equal(sanitizeNightGoalCents(50), 100);
    assert.equal(sanitizeNightGoalCents(5000), 5000);
    const jar = sanitizeTipJar({ enabled: true, nightGoalCents: 2500, links: { venmo: 'https://venmo.com/Host' } });
    assert.equal(jar.nightGoalCents, 2500);
    const pub = tipJarPublicPayload(jar);
    assert.equal(pub.nightGoalCents, 2500);
  });
});
