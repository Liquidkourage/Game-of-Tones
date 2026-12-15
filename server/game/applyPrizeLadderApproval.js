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

function positiveRoundNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Each prize is one line. The next game used to be numbered from how many
 * lines were already on the board, so six games showed up as Round 13.
 * Renumber those lines in the order the games were played.
 * @returns {number} how many games are already on the board
 */
function alignNightBoardRounds(room) {
  if (!room) return 0;
  const winners = Array.isArray(room.roundWinners) ? room.roundWinners : [];
  const order = [];
  for (const row of winners) {
    const n = positiveRoundNumber(row && row.roundNumber);
    if (n && !order.includes(n)) order.push(n);
  }
  const map = new Map(order.map((n, i) => [n, i + 1]));
  for (const row of winners) {
    const n = positiveRoundNumber(row && row.roundNumber);
    const next = n ? map.get(n) : 0;
    if (!next || next === n) continue;
    row.roundNumber = next;
    if (typeof row.roundName === 'string') {
      row.roundName = row.roundName.replace(new RegExp(`^Round ${n}\\b`), `Round ${next}`);
    }
  }
  const played = order.length;
  const stored = positiveRoundNumber(room.nightRoundsPlayed);
  if (stored < played) room.nightRoundsPlayed = played;
  const live = positiveRoundNumber(room.liveNightBoardRoundNumber);
  if (live && map.has(live)) room.liveNightBoardRoundNumber = map.get(live);
  return positiveRoundNumber(room.nightRoundsPlayed) || played;
}

/**
 * Number for the game Start is about to run.
 * A second Start before anyone has won that game keeps the same number.
 */
function nextNightRoundNumber(room) {
  alignNightBoardRounds(room);
  const gamesWithWinners = new Set(
    (Array.isArray(room?.roundWinners) ? room.roundWinners : [])
      .map((row) => positiveRoundNumber(row && row.roundNumber))
      .filter(Boolean),
  ).size;
  const started = positiveRoundNumber(room?.nightRoundsPlayed);
  if (started > gamesWithWinners) return started;
  return gamesWithWinners + 1;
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
  alignNightBoardRounds(room);
  if (typeof room.liveNightBoardRoundNumber !== 'number' || room.liveNightBoardRoundNumber <= 0) {
    const played = positiveRoundNumber(room.nightRoundsPlayed);
    room.liveNightBoardRoundNumber = played > 0 ? played : 1;
  }
  const winnerRoundName =
    sanitizeRoundNameText(room.currentRoundName || '') ||
    `Round ${room.liveNightBoardRoundNumber}`;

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
  alignNightBoardRounds,
  nextNightRoundNumber,
  markCardDisqualifiedStages,
  sanitizeRoundNameText,
};
