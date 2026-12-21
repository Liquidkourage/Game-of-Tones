'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const extras = require('./manualPlayerExtras');

describe('manualPlayerExtras', () => {
  it('leaves room caps in place while the host switch is off', () => {
    const room = { manualPlayerExtras: false, maxPlayerBingoCards: 3, maxSongRequestsPerPlayer: 5 };
    const player = { extraCardAllowance: 3, extraRequestAllowance: 20 };
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 1);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 5);
  });

  it('keeps the host numbers for players who have not been thanked', () => {
    const room = { manualPlayerExtras: true };
    assert.equal(extras.cardAllowanceForPlayer(room, {}, 1), 1);
    assert.equal(extras.requestAllowanceForPlayer(room, {}, 5), 5);
  });

  it('a tip thank-you adds one card, and stops at 3', () => {
    const room = { manualPlayerExtras: true };
    const player = {};
    assert.equal(extras.grantExtraCard(player, 1), 2);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 2);
    extras.grantExtraCard(player, 1);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 3);
    extras.grantExtraCard(player, 1);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 3);
  });

  it('a tip thank-you adds five requests, and stops at 20', () => {
    const room = { manualPlayerExtras: true };
    const player = {};
    assert.equal(extras.grantExtraRequests(player, 5), 10);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 10);
    extras.grantExtraRequests(player, 5);
    extras.grantExtraRequests(player, 5);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 20);
    extras.grantExtraRequests(player, 5);
    assert.equal(player.extraRequestAllowance, 20);
  });

  it('night pass does not raise anyone above the host numbers', () => {
    const room = { manualPlayerExtras: true };
    const player = {};
    extras.grantNightPass(player, 1, 5);
    assert.equal(player.nightPass, true);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 1);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 5);
  });

  it('undo keeps dealt cards and used requests', () => {
    const room = { manualPlayerExtras: true };
    const player = {};
    extras.grantExtraCard(player, 1);
    extras.grantExtraRequests(player, 5);
    extras.undoManualExtraGrant(player, {
      heldCards: 2,
      requestsUsed: 8,
      cardBaseline: 1,
      requestBaseline: 5,
    });
    assert.equal(player.nightPass, false);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 1), 2);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 8);
  });
});
