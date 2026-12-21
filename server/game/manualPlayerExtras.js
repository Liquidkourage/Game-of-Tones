'use strict';

const FREE_CARD_ALLOWANCE = 1;
const FREE_REQUEST_ALLOWANCE = 1;
const CARD_GRANT_MAX = 3;
const REQUEST_GRANT_MAX = 20;
const EXTRA_REQUESTS_STEP = 5;

function manualPlayerExtrasEnabled(room) {
  return room?.manualPlayerExtras === true;
}

function clampAllowance(raw, fallback, min, max) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cardAllowanceForPlayer(room, player, cardCeiling) {
  const baseline = clampAllowance(cardCeiling, 1, 1, CARD_GRANT_MAX);
  if (!manualPlayerExtrasEnabled(room) || player?.extraCardAllowance == null) return baseline;
  const granted = clampAllowance(player.extraCardAllowance, baseline, 1, CARD_GRANT_MAX);
  return Math.min(CARD_GRANT_MAX, Math.max(baseline, granted));
}

function requestAllowanceForPlayer(room, player, requestCeiling) {
  const baseline = clampAllowance(requestCeiling, 5, 1, REQUEST_GRANT_MAX);
  if (!manualPlayerExtrasEnabled(room) || player?.extraRequestAllowance == null) return baseline;
  const granted = clampAllowance(player.extraRequestAllowance, baseline, 1, REQUEST_GRANT_MAX);
  return Math.min(REQUEST_GRANT_MAX, Math.max(baseline, granted));
}

function copyManualExtras(target, source) {
  if (!target || !source) return target;
  if (source.extraCardAllowance != null) {
    target.extraCardAllowance = clampAllowance(source.extraCardAllowance, FREE_CARD_ALLOWANCE, 1, 3);
  }
  if (source.extraRequestAllowance != null) {
    target.extraRequestAllowance = clampAllowance(source.extraRequestAllowance, FREE_REQUEST_ALLOWANCE, 1, 20);
  }
  if (source.nightPass === true) target.nightPass = true;
  return target;
}

function grantExtraCard(player, cardCeiling) {
  const baseline = clampAllowance(cardCeiling, 1, 1, CARD_GRANT_MAX);
  const current =
    player?.extraCardAllowance == null
      ? baseline
      : clampAllowance(player.extraCardAllowance, baseline, 1, CARD_GRANT_MAX);
  const next = Math.min(CARD_GRANT_MAX, current + 1);
  player.extraCardAllowance = next;
  return next;
}

function grantExtraRequests(player, requestCeiling) {
  const baseline = clampAllowance(requestCeiling, 5, 1, REQUEST_GRANT_MAX);
  const current =
    player?.extraRequestAllowance == null
      ? baseline
      : clampAllowance(player.extraRequestAllowance, baseline, 1, REQUEST_GRANT_MAX);
  const next = Math.min(REQUEST_GRANT_MAX, current + EXTRA_REQUESTS_STEP);
  player.extraRequestAllowance = next;
  return next;
}

function grantNightPass(player, cardCeiling, requestCeiling) {
  const cards = clampAllowance(cardCeiling, 1, 1, CARD_GRANT_MAX);
  const requests = clampAllowance(requestCeiling, 5, 1, REQUEST_GRANT_MAX);
  if (player.extraCardAllowance == null || player.extraCardAllowance < cards) {
    player.extraCardAllowance = cards;
  }
  if (player.extraRequestAllowance == null || player.extraRequestAllowance < requests) {
    player.extraRequestAllowance = requests;
  }
  player.nightPass = true;
  return {
    extraCardAllowance: player.extraCardAllowance,
    extraRequestAllowance: player.extraRequestAllowance,
    nightPass: true,
  };
}

/**
 * Drop unused extras. Dealt cards stay, and the request allowance cannot fall
 * below requests already counted toward the cap.
 */
function undoManualExtraGrant(player, { heldCards = 0, requestsUsed = 0, cardBaseline = 1, requestBaseline = 5 } = {}) {
  const held = Math.max(0, Math.round(Number(heldCards) || 0));
  const used = Math.max(0, Math.round(Number(requestsUsed) || 0));
  const cards = clampAllowance(cardBaseline, 1, 1, CARD_GRANT_MAX);
  const requests = clampAllowance(requestBaseline, 5, 1, REQUEST_GRANT_MAX);
  player.extraCardAllowance = Math.max(cards, held);
  player.extraRequestAllowance = Math.max(requests, used);
  player.nightPass = false;
  return {
    extraCardAllowance: player.extraCardAllowance,
    extraRequestAllowance: player.extraRequestAllowance,
    nightPass: false,
  };
}

function hostExtrasSummary(room, player, { heldCards = 0, requestsUsed = 0, cardCeiling = 1, requestCeiling = 5 } = {}) {
  return {
    manualPlayerExtras: manualPlayerExtrasEnabled(room),
    cardsHeld: Math.max(0, Math.round(Number(heldCards) || 0)),
    cardAllowance: cardAllowanceForPlayer(room, player, cardCeiling),
    cardCeiling: manualPlayerExtrasEnabled(room)
      ? CARD_GRANT_MAX
      : clampAllowance(cardCeiling, 1, 1, CARD_GRANT_MAX),
    requestsUsed: Math.max(0, Math.round(Number(requestsUsed) || 0)),
    requestAllowance: requestAllowanceForPlayer(room, player, requestCeiling),
    requestCeiling: manualPlayerExtrasEnabled(room)
      ? REQUEST_GRANT_MAX
      : clampAllowance(requestCeiling, 5, 1, REQUEST_GRANT_MAX),
    nightPass: player?.nightPass === true,
  };
}

module.exports = {
  FREE_CARD_ALLOWANCE,
  FREE_REQUEST_ALLOWANCE,
  manualPlayerExtrasEnabled,
  cardAllowanceForPlayer,
  requestAllowanceForPlayer,
  copyManualExtras,
  grantExtraCard,
  grantExtraRequests,
  grantNightPass,
  undoManualExtraGrant,
  hostExtrasSummary,
};
