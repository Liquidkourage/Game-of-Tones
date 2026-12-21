'use strict';

const FREE_CARD_ALLOWANCE = 1;
const FREE_REQUEST_ALLOWANCE = 1;

function manualPlayerExtrasEnabled(room) {
  return room?.manualPlayerExtras === true;
}

function clampAllowance(raw, fallback, min, max) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cardAllowanceForPlayer(room, player, cardCeiling) {
  const ceiling = clampAllowance(cardCeiling, 1, 1, 3);
  if (!manualPlayerExtrasEnabled(room)) return ceiling;
  const granted = clampAllowance(player?.extraCardAllowance, FREE_CARD_ALLOWANCE, FREE_CARD_ALLOWANCE, 3);
  return Math.min(ceiling, Math.max(FREE_CARD_ALLOWANCE, granted));
}

function requestAllowanceForPlayer(room, player, requestCeiling) {
  const ceiling = clampAllowance(requestCeiling, 5, 1, 20);
  if (!manualPlayerExtrasEnabled(room)) return ceiling;
  const granted = clampAllowance(
    player?.extraRequestAllowance,
    FREE_REQUEST_ALLOWANCE,
    FREE_REQUEST_ALLOWANCE,
    20,
  );
  return Math.min(ceiling, Math.max(FREE_REQUEST_ALLOWANCE, granted));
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
  const ceiling = clampAllowance(cardCeiling, 1, 1, 3);
  const current = clampAllowance(player?.extraCardAllowance, FREE_CARD_ALLOWANCE, FREE_CARD_ALLOWANCE, 3);
  const next = Math.min(ceiling, current + 1);
  player.extraCardAllowance = next;
  return next;
}

function grantExtraRequests(player, requestCeiling) {
  const ceiling = clampAllowance(requestCeiling, 5, 1, 20);
  player.extraRequestAllowance = ceiling;
  return ceiling;
}

function grantNightPass(player, cardCeiling, requestCeiling) {
  player.extraCardAllowance = clampAllowance(cardCeiling, 1, 1, 3);
  player.extraRequestAllowance = clampAllowance(requestCeiling, 5, 1, 20);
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
function undoManualExtraGrant(player, { heldCards = 0, requestsUsed = 0 } = {}) {
  const held = Math.max(0, Math.round(Number(heldCards) || 0));
  const used = Math.max(0, Math.round(Number(requestsUsed) || 0));
  player.extraCardAllowance = Math.max(FREE_CARD_ALLOWANCE, held);
  player.extraRequestAllowance = Math.max(FREE_REQUEST_ALLOWANCE, used);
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
    cardCeiling: clampAllowance(cardCeiling, 1, 1, 3),
    requestsUsed: Math.max(0, Math.round(Number(requestsUsed) || 0)),
    requestAllowance: requestAllowanceForPlayer(room, player, requestCeiling),
    requestCeiling: clampAllowance(requestCeiling, 5, 1, 20),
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
