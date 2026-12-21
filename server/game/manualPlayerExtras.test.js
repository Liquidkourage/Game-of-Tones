'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const extras = require('./manualPlayerExtras');

describe('manualPlayerExtras', () => {
  it('leaves room caps in place while the host switch is off', () => {
    const room = { manualPlayerExtras: false, maxPlayerBingoCards: 3, maxSongRequestsPerPlayer: 5 };
    const player = { extraCardAllowance: 1, extraRequestAllowance: 1 };
    assert.equal(extras.cardAllowanceForPlayer(room, player, 3), 3);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 5), 5);
  });

  it('keeps the host card and request numbers in force when the switch is on', () => {
    const room = { manualPlayerExtras: true };
    assert.equal(extras.cardAllowanceForPlayer(room, {}, 3), 3);
    assert.equal(extras.requestAllowanceForPlayer(room, {}, 5), 5);
    const player = {};
    extras.grantNightPass(player, 3, 5);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 3), 3);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 6), 6);
  });

  it('grants stay under the host ceiling', () => {
    const room = { manualPlayerExtras: true };
    const player = {};
    extras.grantExtraCard(player, 2);
    extras.grantExtraCard(player, 2);
    extras.grantExtraCard(player, 2);
    assert.equal(player.extraCardAllowance, 2);
    extras.grantNightPass(player, 2, 4);
    assert.equal(player.nightPass, true);
    assert.equal(player.extraCardAllowance, 2);
    assert.equal(player.extraRequestAllowance, 4);
    assert.equal(extras.cardAllowanceForPlayer(room, player, 2), 2);
    assert.equal(extras.requestAllowanceForPlayer(room, player, 4), 4);
  });

  it('undo keeps dealt cards and used requests', () => {
    const player = {};
    extras.grantNightPass(player, 3, 5);
    extras.undoManualExtraGrant(player, { heldCards: 2, requestsUsed: 3 });
    assert.equal(player.nightPass, false);
    assert.equal(player.extraCardAllowance, 2);
    assert.equal(player.extraRequestAllowance, 3);
  });
});
