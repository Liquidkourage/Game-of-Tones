/**
 * Integration-style checks for host Approve on a parallel prize ladder:
 * validate card → award matched open stages → resume or round_complete.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateBingoForPattern,
  cardWithClientMarks,
} = require('./validateBingo');
const { applyBingoApprovalAwards } = require('./applyPrizeLadderApproval');
const { makeGridCard, markPositions, allPlayableSongIds } = require('./testHelpers');

function callIdsForPositions(card, positions) {
  const set = new Set(positions);
  return card.squares
    .filter((s) => set.has(s.position) && !s.isFreeSpace)
    .map((s) => s.songId);
}

function makeLadderRoom(stages, calledSongIds, extra = {}) {
  return {
    pattern: 'line',
    linesRequired: 1,
    calledSongIds: [...calledSongIds],
    currentRoundName: 'Friday Fun',
    currentRoundPrize: '',
    patternPrizeLadder: stages.map((s) => ({ ...s })),
    roundWinners: [],
    ...extra,
  };
}

function approve(room, card, { continueRound, playerName = 'Alex' } = {}) {
  const validation = validateBingoForPattern(card, room);
  assert.equal(validation.valid, true, validation.reason);
  return applyBingoApprovalAwards(room, {
    player: { name: playerName, avatar: '🦊' },
    playerId: 'sock-alex',
    matchedStages: validation.matchedStages || [],
    continueRound: continueRound === true,
    sourceCard: card,
    claimedCardId: card.cardId || 'card-1',
    atMs: 1_700_000_000_000,
  });
}

describe('night board round numbers', () => {
  const { alignNightBoardRounds, nextNightRoundNumber } = require('./applyPrizeLadderApproval');

  it('six games with several prizes each are rounds 1 through 6, not round 13', () => {
    const counts = [3, 1, 1, 3, 4, 1];
    const room = { roundWinners: [], nightRoundsPlayed: 0, liveNightBoardRoundNumber: null };
    const names = ['Moody', 'deco', 'Andrew8500', 'Teamangle003', 'Kev', 'Mez', 'StitchinStacey'];
    let nameIdx = 0;
    for (const count of counts) {
      const nightRound = nextNightRoundNumber(room);
      room.liveNightBoardRoundNumber = nightRound;
      room.nightRoundsPlayed = nightRound;
      for (let i = 0; i < count; i++) {
        room.roundWinners.push({
          roundNumber: nightRound,
          playerName: names[nameIdx % names.length],
          prize: 'Extra request next week',
        });
        nameIdx += 1;
      }
    }
    assert.deepEqual(
      [...new Set(room.roundWinners.map((row) => row.roundNumber))],
      [1, 2, 3, 4, 5, 6],
    );
    assert.equal(room.roundWinners[room.roundWinners.length - 1].roundNumber, 6);
    assert.equal(room.roundWinners.length, 13);

    const poisoned = {
      roundWinners: room.roundWinners.map((row, idx) => ({
        ...row,
        roundNumber: [1, 1, 1, 4, 5, 6, 6, 6, 9, 9, 9, 9, 13][idx],
        roundName: `Round ${[1, 1, 1, 4, 5, 6, 6, 6, 9, 9, 9, 9, 13][idx]} · T`,
      })),
      liveNightBoardRoundNumber: 13,
    };
    alignNightBoardRounds(poisoned);
    assert.equal(poisoned.roundWinners[poisoned.roundWinners.length - 1].roundNumber, 6);
    assert.equal(poisoned.roundWinners[poisoned.roundWinners.length - 1].roundName, 'Round 6 · T');
    assert.equal(poisoned.liveNightBoardRoundNumber, 6);
    assert.equal(nextNightRoundNumber(poisoned), 7);
  });

  it('starting again before anyone wins does not skip a number', () => {
    const room = { roundWinners: [], nightRoundsPlayed: 0, liveNightBoardRoundNumber: null };
    const first = nextNightRoundNumber(room);
    room.liveNightBoardRoundNumber = first;
    room.nightRoundsPlayed = first;
    assert.equal(nextNightRoundNumber(room), 1);
  });
});

describe('applyPrizeLadderApproval — host approve path', () => {
  it('2-line card awards both 1-line and 2-line stages and keeps playing', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    const row1 = ['1-0', '1-1', '1-2', '1-3', '1-4'];
    markPositions(card, [...row0, ...row1]);
    const called = callIdsForPositions(card, [...row0, ...row1]);
    const room = makeLadderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'Pitcher', label: 'Any 1 line' },
        { id: 's2', pattern: 'line', linesRequired: 2, prize: 'Shirt', label: 'Any 2 lines' },
        { id: 's3', pattern: 'full_card', prize: 'Gift card', label: 'Full card' },
      ],
      called,
    );

    const result = approve(room, card, { continueRound: true });

    assert.equal(result.keepPlaying, true);
    assert.equal(result.stagesRemain, true);
    assert.equal(result.fullCardDisqualify, false);
    assert.deepEqual(result.awardedStageIds.sort(), ['s1', 's2']);
    assert.equal(room.roundWinners.length, 2);
    assert.ok(room.patternPrizeLadder.find((s) => s.id === 's1').claimedBy);
    assert.ok(room.patternPrizeLadder.find((s) => s.id === 's2').claimedBy);
    assert.equal(room.patternPrizeLadder.find((s) => s.id === 's3').claimedBy, undefined);
    assert.ok(card.disqualifiedStageIds.includes('s1'));
    assert.ok(card.disqualifiedStageIds.includes('s2'));
  });

  it('Approve & end round force-ends even when stages remain', () => {
    const card = makeGridCard();
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card, corners);
    const called = callIdsForPositions(card, corners);
    const room = makeLadderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'Pitcher' },
        { id: 's2', pattern: 'four_corners', prize: 'Shirt' },
        { id: 's3', pattern: 'full_card', prize: 'Gift card' },
      ],
      called,
    );

    const result = approve(room, card, { continueRound: false });

    assert.equal(result.keepPlaying, false);
    assert.equal(result.stagesRemain, true);
    assert.equal(result.fullCardDisqualify, false);
    assert.deepEqual(result.awardedStageIds, ['s2']);
    assert.equal(room.roundWinners.length, 1);
    assert.equal(room.roundWinners[0].stageId, 's2');
  });

  it('blackout awards every open stage and ends the round', () => {
    const card = makeGridCard();
    markPositions(
      card,
      card.squares.map((s) => s.position),
    );
    const called = allPlayableSongIds(card);
    const room = makeLadderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'One' },
        { id: 's2', pattern: 'four_corners', prize: 'Corners' },
        { id: 's3', pattern: 'full_card', prize: 'Blackout' },
      ],
      called,
    );

    const result = approve(room, card, { continueRound: true });

    assert.equal(result.keepPlaying, false);
    assert.equal(result.stagesRemain, false);
    assert.equal(result.fullCardDisqualify, true);
    assert.equal(result.awardedStageIds.length, 3);
    assert.equal(room.roundWinners.length, 3);
    assert.ok(room.patternPrizeLadder.every((s) => s.claimedBy));
  });

  it('second approve cannot reclaim already-won stages; awards only remaining', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    markPositions(card, row0);
    const called = callIdsForPositions(card, row0);
    const room = makeLadderRoom(
      [
        {
          id: 's1',
          pattern: 'line',
          linesRequired: 1,
          prize: 'Taken',
          claimedBy: { playerName: 'Sam', atMs: 1 },
        },
        { id: 's2', pattern: 'four_corners', prize: 'Shirt' },
        { id: 's3', pattern: 'full_card', prize: 'All' },
      ],
      called,
    );

    // 1 line already claimed — this card's line should not match open stages.
    const noMatch = validateBingoForPattern(card, room);
    assert.equal(noMatch.valid, false);

    // Complete corners on a fresh claim card while s1 stays claimed.
    const card2 = makeGridCard({ cardId: 'card-2' });
    card2.cardId = 'card-2';
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card2, corners);
    const called2 = callIdsForPositions(card2, corners);
    room.calledSongIds = called2;

    const result = approve(room, card2, { continueRound: true, playerName: 'Alex' });
    assert.deepEqual(result.awardedStageIds, ['s2']);
    assert.equal(room.patternPrizeLadder.find((s) => s.id === 's1').claimedBy.playerName, 'Sam');
    assert.equal(room.patternPrizeLadder.find((s) => s.id === 's2').claimedBy.playerName, 'Alex');
    assert.equal(result.keepPlaying, true);
  });

  it('partial award then later blackout finishes remaining stages', () => {
    const card = makeGridCard();
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card, corners);
    let called = callIdsForPositions(card, corners);
    const room = makeLadderRoom(
      [
        { id: 's1', pattern: 'four_corners', prize: 'Shirt' },
        { id: 's2', pattern: 'full_card', prize: 'Gift card' },
      ],
      called,
    );

    const first = approve(room, card, { continueRound: true });
    assert.deepEqual(first.awardedStageIds, ['s1']);
    assert.equal(first.keepPlaying, true);

    // Same card blackout later — only full_card remains open.
    markPositions(
      card,
      card.squares.map((s) => s.position),
    );
    called = allPlayableSongIds(card);
    room.calledSongIds = called;

    const second = approve(room, card, { continueRound: true });
    assert.deepEqual(second.awardedStageIds, ['s2']);
    assert.equal(second.keepPlaying, false);
    assert.equal(room.roundWinners.length, 2);
    assert.ok(room.patternPrizeLadder.every((s) => s.claimedBy));
  });

  it('Option B client marks still drive ladder award on approve', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    const called = callIdsForPositions(card, row0);
    const room = makeLadderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'Pitcher' },
        { id: 's2', pattern: 'full_card', prize: 'All' },
      ],
      called,
    );
    const claimCard = cardWithClientMarks(card, row0);
    const result = approve(room, claimCard, { continueRound: true });
    assert.deepEqual(result.awardedStageIds, ['s1']);
    assert.equal(result.keepPlaying, true);
  });
});
