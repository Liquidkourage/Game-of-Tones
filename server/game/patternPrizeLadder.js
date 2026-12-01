/**
 * Parallel pattern-prize ladder helpers (pure).
 * Stages are all open until claimed; order is for host UX only.
 */

const crypto = require('crypto');

const STAGE_PATTERNS = new Set([
  'line',
  'four_corners',
  'x',
  'full_card',
  'blackout',
  't',
  'l',
  'u',
  'plus',
  'custom',
]);

function newStageId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `stage_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function canonicalStagePattern(pattern) {
  const p = String(pattern || 'line').trim();
  if (p === 'blackout') return 'full_card';
  return STAGE_PATTERNS.has(p) ? p : 'line';
}

function normalizeLinesRequired(raw) {
  const x = parseInt(raw, 10);
  if (!Number.isFinite(x)) return 1;
  return Math.min(6, Math.max(1, Math.round(x)));
}

function sanitizePrize(raw) {
  if (raw == null) return '';
  return String(raw).trim().slice(0, 120);
}

function sanitizeLabel(raw) {
  if (raw == null) return '';
  return String(raw).trim().slice(0, 80);
}

function defaultStageLabel(stage) {
  const custom = sanitizeLabel(stage?.label);
  if (custom) return custom;
  const pat = canonicalStagePattern(stage?.pattern);
  if (pat === 'line') {
    const n = normalizeLinesRequired(stage?.linesRequired);
    return n === 1 ? 'Any 1 line' : `Any ${n} lines`;
  }
  if (pat === 'full_card') return 'Full card';
  if (pat === 'four_corners') return 'Four corners';
  if (pat === 'x') return 'X';
  if (pat === 't') return 'T';
  if (pat === 'l') return 'L';
  if (pat === 'u') return 'U';
  if (pat === 'plus') return 'Plus';
  if (pat === 'custom') {
    const name = sanitizeLabel(stage?.customPatternName);
    return name || 'Custom pattern';
  }
  return pat;
}

/**
 * @returns {object|null}
 */
function normalizePatternPrizeStage(raw, opts = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const pattern = canonicalStagePattern(raw.pattern);
  if (pattern === 'composite') return null;
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 64)
      : opts.preserveIds === false
        ? newStageId()
        : newStageId();
  const stage = {
    id,
    pattern,
    prize: sanitizePrize(raw.prize),
    label: sanitizeLabel(raw.label) || undefined,
  };
  if (pattern === 'line') {
    stage.linesRequired = normalizeLinesRequired(raw.linesRequired);
  }
  if (pattern === 'custom') {
    if (Array.isArray(raw.customMask)) {
      stage.customMask = raw.customMask;
    } else if (Array.isArray(raw.customPattern)) {
      stage.customMask = raw.customPattern;
    }
    const cpn = sanitizeLabel(raw.customPatternName);
    if (cpn) stage.customPatternName = cpn;
    if (raw.customMatchReverse != null) stage.customMatchReverse = !!raw.customMatchReverse;
    if (raw.customMatchAllowRotation != null) {
      stage.customMatchAllowRotation = !!raw.customMatchAllowRotation;
    }
    if (raw.customMatchAllowMirror != null) {
      stage.customMatchAllowMirror = !!raw.customMatchAllowMirror;
    }
    if (raw.customMatchAnywhere != null) stage.customMatchAnywhere = !!raw.customMatchAnywhere;
  }
  if (raw.claimedBy && typeof raw.claimedBy === 'object') {
    const cb = raw.claimedBy;
    const playerName = typeof cb.playerName === 'string' ? cb.playerName.trim().slice(0, 80) : '';
    if (playerName) {
      stage.claimedBy = {
        playerName,
        ...(typeof cb.playerId === 'string' ? { playerId: cb.playerId } : {}),
        ...(typeof cb.avatar === 'string' ? { avatar: cb.avatar } : {}),
        ...(typeof cb.cardId === 'string' ? { cardId: cb.cardId } : {}),
        atMs: Number.isFinite(Number(cb.atMs)) ? Number(cb.atMs) : Date.now(),
      };
    }
  }
  if (!stage.label) stage.label = defaultStageLabel(stage);
  return stage;
}

/**
 * @returns {object[]|null} null = no ladder (legacy single pattern)
 */
function normalizePatternPrizeLadder(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = [];
  const seen = new Set();
  for (const row of raw) {
    const stage = normalizePatternPrizeStage(row);
    if (!stage) continue;
    if (seen.has(stage.id)) stage.id = newStageId();
    seen.add(stage.id);
    out.push(stage);
    if (out.length >= 12) break;
  }
  return out.length > 0 ? out : null;
}

/** True when multi-stage parallel ladder is in effect. */
function ladderIsActive(roomOrLadder) {
  const ladder = Array.isArray(roomOrLadder)
    ? roomOrLadder
    : roomOrLadder?.patternPrizeLadder;
  return Array.isArray(ladder) && ladder.length >= 2;
}

function openLadderStages(ladder, excludeStageIds) {
  const exclude = new Set(
    (Array.isArray(excludeStageIds) ? excludeStageIds : []).map((id) => String(id)),
  );
  return (Array.isArray(ladder) ? ladder : []).filter((s) => {
    if (!s || s.claimedBy) return false;
    if (exclude.has(String(s.id))) return false;
    return true;
  });
}

function claimedLadderStages(ladder) {
  return (Array.isArray(ladder) ? ladder : []).filter((s) => s && s.claimedBy);
}

function allLadderStagesClaimed(ladder) {
  if (!Array.isArray(ladder) || ladder.length === 0) return false;
  return ladder.every((s) => s && s.claimedBy);
}

/** Build a one-stage ladder from legacy room pattern + prize (for migration / Start Game). */
function ladderFromLegacyRoom(room) {
  const pattern = canonicalStagePattern(room?.pattern || 'line');
  if (pattern === 'composite') return null;
  const stage = normalizePatternPrizeStage({
    id: newStageId(),
    pattern,
    linesRequired: room?.linesRequired,
    prize: room?.currentRoundPrize || '',
    customPatternName: room?.customPatternName,
    customMatchReverse: room?.customPatternReverse,
    customMatchAllowRotation: room?.customPatternAllowRotation,
    customMatchAllowMirror: room?.customPatternAllowMirror,
    customMatchAnywhere: room?.customPatternAnywhere,
  });
  if (pattern === 'custom' && room?.customPattern) {
    stage.customMask = Array.isArray(room.customPattern)
      ? room.customPattern
      : Array.from(room.customPattern || []);
  }
  return stage ? [stage] : null;
}

/** Fresh unclaimed copy for Start Game (new ids optional). */
function cloneLadderForNewRound(ladder, { newIds = false } = {}) {
  const normalized = normalizePatternPrizeLadder(ladder);
  if (!normalized) return null;
  return normalized.map((s) => {
    const copy = { ...s };
    delete copy.claimedBy;
    if (newIds) copy.id = newStageId();
    return copy;
  });
}

function ladderForClient(ladder) {
  const normalized = normalizePatternPrizeLadder(ladder);
  if (!normalized) return null;
  return normalized.map((s) => ({
    id: s.id,
    pattern: s.pattern,
    ...(s.pattern === 'line' ? { linesRequired: s.linesRequired || 1 } : {}),
    ...(s.label ? { label: s.label } : {}),
    prize: s.prize || '',
    ...(s.customPatternName ? { customPatternName: s.customPatternName } : {}),
    ...(Array.isArray(s.customMask) && s.customMask.length ? { customMask: s.customMask } : {}),
    ...(s.customMatchReverse ? { customMatchReverse: true } : {}),
    ...(s.customMatchAllowRotation ? { customMatchAllowRotation: true } : {}),
    ...(s.customMatchAllowMirror ? { customMatchAllowMirror: true } : {}),
    ...(s.customMatchAnywhere ? { customMatchAnywhere: true } : {}),
    ...(s.claimedBy ? { claimedBy: { ...s.claimedBy } } : {}),
  }));
}

module.exports = {
  STAGE_PATTERNS,
  newStageId,
  canonicalStagePattern,
  normalizeLinesRequired,
  sanitizePrize,
  defaultStageLabel,
  normalizePatternPrizeStage,
  normalizePatternPrizeLadder,
  ladderIsActive,
  openLadderStages,
  claimedLadderStages,
  allLadderStagesClaimed,
  ladderFromLegacyRoom,
  cloneLadderForNewRound,
  ladderForClient,
};
