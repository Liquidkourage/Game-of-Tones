/**
 * Pure-ish approve awards for parallel pattern prize ladders.
 * Used by verify-bingo so keep-playing / multi-award rules can be tested without sockets.
 */

const {
  ladderIsActive,
  allLadderStagesClaimed,
  defaultStageLabel,
  sanitizePrize,
  ladderForClient,
} = require('./patternPrizeLadder');

function sanitizeRoundNameText(raw) {
  if (raw == null) return '';
  return String(raw).trim().slice(0, 80);
}

/**
 * When a card finishes more than one open prize at once, keep the last one in the
 * host's list (usually the bigger prize) and leave the earlier prizes for someone else.
 */
function keepSingleMatchedStage(ladder, matchedStages) {
  if (!Array.isArray(matchedStages) || matchedStages.length <= 1) {
    return Array.isArray(matchedStages) ? matchedStages : [];
  }
  const indexOf = new Map();
  (Array.isArray(ladder) ? ladder : []).forEach((stage, index) => {
    if (stage && stage.id) indexOf.set(String(stage.id), index);
  });
  let best = matchedStages[0];
  let bestAt = indexOf.has(String(best.id)) ? indexOf.get(String(best.id)) : -1;
  for (const stage of matchedStages) {
    const at = indexOf.has(String(stage?.id)) ? indexOf.get(String(stage.id)) : -1;
    if (at > bestAt) {
      best = stage;
      bestAt = at;
    }
  }
  return [best];
}

function markCardDisqualifiedStages(card, stageIds) {
  if (!card || !Array.isArray(stageIds) || stageIds.length === 0) return;
  if (!Array.isArray(card.disqualifiedStageIds)) card.disqualifiedStageIds = [];
  for (const id of stageIds) {
    const s = String(id || '').trim();
    if (s && !card.disqualifiedStageIds.includes(s)) card.disqualifiedStageIds.push(s);
  }
}

/**
 * Apply host approval awards to room ladder / roundWinners and decide keepPlaying.
 *
 * @param {object} room
 * @param {object} opts
 * @param {{ name: string, avatar?: string }} opts.player
 * @param {string} opts.playerId
 * @param {Array<{ id: string, prize?: string }>} opts.matchedStages
 * @param {boolean} opts.continueRound host chose Award & keep playing
 * @param {object|null} [opts.sourceCard]
 * @param {string|null} [opts.claimedCardId]
 * @param {number} [opts.atMs]
 * @returns {{
 *   ladderActive: boolean,
 *   keepPlaying: boolean,
 *   stagesRemain: boolean,
 *   awardedStageIds: string[],
 *   awardedStageSummaries: Array<{ id: string, label: string, prize: string }>,
 *   displayPrize: string,
 *   winnerRoundName: string,
 *   fullCardDisqualify: boolean,
 * }}
 */
function applyBingoApprovalAwards(room, opts) {
  const player = opts.player || {};
  const playerName = typeof player.name === 'string' ? player.name : 'Player';
  const avatar = typeof player.avatar === 'string' ? player.avatar : '';
  const playerId = opts.playerId != null ? String(opts.playerId) : '';
  const matchedStages = Array.isArray(opts.matchedStages) ? opts.matchedStages : [];
  const continueRound = opts.continueRound === true;
  const sourceCard = opts.sourceCard || null;
  const claimedCardId = opts.claimedCardId || (sourceCard && sourceCard.cardId) || null;
  const atMs = Number.isFinite(Number(opts.atMs)) ? Number(opts.atMs) : Date.now();

  if (!room.roundWinners) room.roundWinners = [];
  const winnerRoundName =
    sanitizeRoundNameText(room.currentRoundName || '') ||
    `Round ${(room.roundWinners.length || 0) + 1}`;
  if (typeof room.liveNightBoardRoundNumber !== 'number') {
    room.liveNightBoardRoundNumber = (room.roundWinners.length || 0) + 1;
  }

  const ladderActive = ladderIsActive(room);
  const awardedStageIds = [];

  if (ladderActive && matchedStages.length > 0) {
    for (const match of matchedStages) {
      const stage = (room.patternPrizeLadder || []).find((s) => s && s.id === match.id);
      if (!stage || stage.claimedBy) continue;
      stage.claimedBy = {
        playerName,
        playerId,
        avatar,
        ...(claimedCardId ? { cardId: String(claimedCardId) } : {}),
        atMs,
      };
      awardedStageIds.push(stage.id);
      const stagePrize = sanitizePrize(stage.prize || match.prize || '');
      const stageLabel = defaultStageLabel(stage);
      room.roundWinners.push({
        roundNumber: room.liveNightBoardRoundNumber,
        playerName,
        avatar,
        playerId,
        timestamp: new Date(atMs).toISOString(),
        continued: continueRound,
        stageId: stage.id,
        stageLabel,
        ...(stagePrize ? { prize: stagePrize } : {}),
        roundName: `${winnerRoundName} · ${stageLabel}`,
      });
    }
    if (sourceCard) markCardDisqualifiedStages(sourceCard, awardedStageIds);
  } else {
    const winnerPrize = sanitizePrize(room.currentRoundPrize || '');
    room.roundWinners.push({
      roundNumber: room.liveNightBoardRoundNumber,
      playerName,
      avatar,
      playerId,
      timestamp: new Date(atMs).toISOString(),
      continued: continueRound,
      ...(winnerPrize ? { prize: winnerPrize } : {}),
      ...(winnerRoundName ? { roundName: winnerRoundName } : {}),
    });
  }

  const stagesRemain = ladderActive && !allLadderStagesClaimed(room.patternPrizeLadder);
  let keepPlaying = continueRound === true;
  if (ladderActive && stagesRemain && continueRound) {
    keepPlaying = true;
  }
  if (ladderActive && !stagesRemain) {
    keepPlaying = false;
  }

  const displayPrize =
    awardedStageIds.length > 0
      ? (room.patternPrizeLadder || [])
          .filter((s) => awardedStageIds.includes(s.id))
          .map((s) => sanitizePrize(s.prize || '') || defaultStageLabel(s))
          .filter(Boolean)
          .join(' · ')
      : sanitizePrize(room.currentRoundPrize || '');

  const awardedStageSummaries =
    awardedStageIds.length > 0
      ? (room.patternPrizeLadder || [])
          .filter((s) => awardedStageIds.includes(s.id))
          .map((s) => ({
            id: s.id,
            label: defaultStageLabel(s),
            prize: sanitizePrize(s.prize || ''),
          }))
      : [];

  // Ladder + stages remain → only stage DQ (card can chase remaining). Else full card DQ when continuing.
  const fullCardDisqualify = !(ladderActive && stagesRemain);

  return {
    ladderActive,
    keepPlaying,
    stagesRemain: !!stagesRemain,
    awardedStageIds,
    awardedStageSummaries,
    displayPrize,
    winnerRoundName,
    fullCardDisqualify,
    patternPrizeLadderForClient: ladderForClient(room.patternPrizeLadder),
  };
}

module.exports = {
  applyBingoApprovalAwards,
  markCardDisqualifiedStages,
  keepSingleMatchedStage,
  sanitizeRoundNameText,
};
