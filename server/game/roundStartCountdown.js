'use strict';

/** Venue + phones count this down before the first song of a round. */
const ROUND_START_COUNTDOWN_MS = 5000;

function beginRoundStartCountdown(room, now = Date.now()) {
  const endsAt = now + ROUND_START_COUNTDOWN_MS;
  room.roundStartCountdownEndsAt = endsAt;
  room.roundStartCountdownToken = (Number(room.roundStartCountdownToken) || 0) + 1;
  return endsAt;
}

function roundStartCountdownEndsAtForClient(room, now = Date.now()) {
  const endsAt = Number(room && room.roundStartCountdownEndsAt);
  if (!Number.isFinite(endsAt) || endsAt <= now) return null;
  return endsAt;
}

function cancelRoundStartCountdown(room) {
  if (!room) return;
  room.roundStartCountdownEndsAt = null;
  room.roundStartCountdownToken = (Number(room.roundStartCountdownToken) || 0) + 1;
}

function roundStartCountdownStillActive(room, token) {
  if (!room || room.gameState !== 'playing') return false;
  if (token != null && room.roundStartCountdownToken !== token) return false;
  return true;
}

module.exports = {
  ROUND_START_COUNTDOWN_MS,
  beginRoundStartCountdown,
  roundStartCountdownEndsAtForClient,
  cancelRoundStartCountdown,
  roundStartCountdownStillActive,
};
