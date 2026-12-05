'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  beginRoundStartCountdown,
  roundStartCountdownEndsAtForClient,
  cancelRoundStartCountdown,
  roundStartCountdownStillActive,
  ROUND_START_COUNTDOWN_MS,
} = require('./roundStartCountdown');

describe('round start countdown', () => {
  it('gives clients a five-second end time and a new token', () => {
    const room = { gameState: 'playing' };
    const endsAt = beginRoundStartCountdown(room, 1_000);
    assert.equal(endsAt, 1_000 + ROUND_START_COUNTDOWN_MS);
    assert.equal(roundStartCountdownEndsAtForClient(room, 2_000), endsAt);
    assert.equal(roundStartCountdownStillActive(room, room.roundStartCountdownToken), true);
  });

  it('hides the countdown once the end time has passed', () => {
    const room = { gameState: 'playing' };
    beginRoundStartCountdown(room, 1_000);
    assert.equal(roundStartCountdownEndsAtForClient(room, 1_000 + ROUND_START_COUNTDOWN_MS), null);
  });

  it('cancels an in-flight start so the first song does not begin', () => {
    const room = { gameState: 'playing' };
    beginRoundStartCountdown(room, 1_000);
    const token = room.roundStartCountdownToken;
    cancelRoundStartCountdown(room);
    room.gameState = 'waiting';
    assert.equal(roundStartCountdownEndsAtForClient(room, 1_500), null);
    assert.equal(roundStartCountdownStillActive(room, token), false);
  });
});
