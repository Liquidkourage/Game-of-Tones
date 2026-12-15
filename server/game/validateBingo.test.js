const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateBingoForPattern,
  validateBingoCardGrid,
  cardWithClientMarks,
  normalizeLinesRequiredSrv,
  LINE_PATTERN_MAX_LINES_SRV,
  checkBingoWithPlayedSongs,
  matchOpenPrizeLadderStages,
} = require('./validateBingo');
const { FREE_SPACE_SONG_ID } = require('./markedSquare');
const { makeGridCard, markPositions, roomWithCalls, allPlayableSongIds } = require('./testHelpers');
const { stampLadderCustomShape } = require('./patternPrizeLadder');

function callIdsForPositions(card, positions) {
  const set = new Set(positions);
  return card.squares
    .filter((s) => set.has(s.position) && s.songId !== FREE_SPACE_SONG_ID)
    .map((s) => s.songId);
}

describe('normalizeLinesRequiredSrv', () => {
  it('defaults and clamps to 1…LINE_PATTERN_MAX_LINES_SRV', () => {
    assert.equal(normalizeLinesRequiredSrv(undefined), 1);
    assert.equal(normalizeLinesRequiredSrv('3'), 3);
    assert.equal(normalizeLinesRequiredSrv(0), 1);
    assert.equal(normalizeLinesRequiredSrv(99), LINE_PATTERN_MAX_LINES_SRV);
  });
});

describe('validateBingoCardGrid', () => {
  it('accepts a complete 5×5 grid', () => {
    assert.equal(validateBingoCardGrid(makeGridCard()), true);
  });

  it('rejects wrong square count', () => {
    const card = makeGridCard();
    card.squares.pop();
    assert.equal(validateBingoCardGrid(card), false);
  });
});

describe('validateBingoForPattern — line', () => {
  it('accepts a full row when those songs are called (free space helps middle)', () => {
    const card = makeGridCard();
    const row2 = ['2-0', '2-1', '2-2', '2-3', '2-4'];
    markPositions(card, row2);
    const called = callIdsForPositions(card, row2);
    const result = validateBingoForPattern(card, roomWithCalls('line', called));
    assert.equal(result.valid, true);
    assert.match(result.reason, /Line bingo complete/);
  });

  it('rejects a marked row if songs were not called', () => {
    const card = makeGridCard();
    markPositions(card, ['0-0', '0-1', '0-2', '0-3', '0-4']);
    const result = validateBingoForPattern(card, roomWithCalls('line', []));
    assert.equal(result.valid, false);
  });

  it('includes currentSong defensively even if missing from calledSongIds', () => {
    const card = makeGridCard();
    // Column 0 needs 0-0,1-0,2-0,3-0,4-0 — center of card is 2-2 not 2-0
    const col0 = ['0-0', '1-0', '2-0', '3-0', '4-0'];
    markPositions(card, col0);
    const ids = callIdsForPositions(card, col0);
    const current = ids[ids.length - 1];
    const calledWithoutCurrent = ids.slice(0, -1);
    const result = validateBingoForPattern(
      card,
      roomWithCalls('line', calledWithoutCurrent, {
        currentSong: { id: current, name: 'Now playing' },
      }),
    );
    assert.equal(result.valid, true);
  });

  it('requires N lines when linesRequired > 1', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    markPositions(card, row0);
    const called = callIdsForPositions(card, row0);
    const need2 = validateBingoForPattern(
      card,
      roomWithCalls('line', called, { linesRequired: 2 }),
    );
    assert.equal(need2.valid, false);
    assert.match(need2.reason, /Need 2/);
  });
});

describe('validateBingoForPattern — named shapes', () => {
  it('four_corners', () => {
    const card = makeGridCard();
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card, corners);
    const called = callIdsForPositions(card, corners);
    assert.equal(validateBingoForPattern(card, roomWithCalls('four_corners', called)).valid, true);
    assert.equal(validateBingoForPattern(card, roomWithCalls('four_corners', [])).valid, false);
  });

  it('x uses both diagonals (center free)', () => {
    const card = makeGridCard();
    const xPos = [];
    for (let i = 0; i < 5; i++) {
      xPos.push(`${i}-${i}`, `${i}-${4 - i}`);
    }
    markPositions(card, xPos);
    const called = callIdsForPositions(card, xPos);
    assert.equal(validateBingoForPattern(card, roomWithCalls('x', called)).valid, true);
  });

  it('t / l / u / plus', () => {
    const shapes = {
      t: ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'],
      l: ['0-0', '1-0', '2-0', '3-0', '4-0', '4-1', '4-2', '4-3', '4-4'],
      u: ['0-0', '1-0', '2-0', '3-0', '4-0', '0-4', '1-4', '2-4', '3-4', '4-4', '4-1', '4-2', '4-3'],
      plus: ['2-0', '2-1', '2-2', '2-3', '2-4', '0-2', '1-2', '3-2', '4-2'],
    };
    for (const [pattern, positions] of Object.entries(shapes)) {
      const card = makeGridCard();
      markPositions(card, positions);
      const called = callIdsForPositions(card, positions);
      const ok = validateBingoForPattern(card, roomWithCalls(pattern, called));
      assert.equal(ok.valid, true, `${pattern} should win`);
    }
  });

  it('full_card needs all playable songs called and marked', () => {
    const card = makeGridCard();
    const allPos = card.squares.map((s) => s.position);
    markPositions(card, allPos);
    const called = allPlayableSongIds(card);
    assert.equal(validateBingoForPattern(card, roomWithCalls('full_card', called)).valid, true);
    assert.equal(validateBingoForPattern(card, roomWithCalls('blackout', called)).valid, true);
    assert.equal(validateBingoForPattern(card, roomWithCalls('full_card', called.slice(0, 10))).valid, false);
  });

  it('custom mask', () => {
    const card = makeGridCard();
    const mask = ['0-0', '0-1', '1-0'];
    markPositions(card, mask);
    const called = callIdsForPositions(card, mask);
    const room = roomWithCalls('custom', called, {
      customPattern: new Set(mask),
    });
    assert.equal(validateBingoForPattern(card, room).valid, true);
  });

  it('unsupported pattern returns valid:false', () => {
    const card = makeGridCard();
    const result = validateBingoForPattern(card, roomWithCalls('not_a_real_pattern', []));
    assert.equal(result.valid, false);
    assert.match(result.reason, /Unsupported/);
  });
});

describe('checkBingoWithPlayedSongs', () => {
  it('reports completedLineCount', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    markPositions(card, row0);
    const called = callIdsForPositions(card, row0);
    const r = checkBingoWithPlayedSongs(card, called, 1);
    assert.equal(r.valid, true);
    assert.ok(r.completedLineCount >= 1);
  });
});

describe('free space characterization', () => {
  it('FREE counts toward line even when marked:false (visual toggle)', () => {
    const card = makeGridCard();
    // Middle row: free at 2-2
    const row2 = ['2-0', '2-1', '2-2', '2-3', '2-4'];
    markPositions(card, row2);
    const free = card.squares.find((s) => s.position === '2-2');
    free.marked = false;
    const called = callIdsForPositions(card, row2);
    assert.equal(validateBingoForPattern(card, roomWithCalls('line', called)).valid, true);
  });
});

describe('Option B — cardWithClientMarks', () => {
  it('ignores server marks; uses client positions ∩ called for win', () => {
    const card = makeGridCard();
    // Server wrongly has no marks
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    const called = callIdsForPositions(card, row0);
    assert.equal(validateBingoForPattern(card, roomWithCalls('line', called)).valid, false);

    const claimCard = cardWithClientMarks(card, row0);
    assert.equal(validateBingoForPattern(claimCard, roomWithCalls('line', called)).valid, true);
    // Original card unchanged
    assert.equal(card.squares.find((s) => s.position === '0-0').marked, false);
  });

  it('rejects claim marks for songs that were not called', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    const claimCard = cardWithClientMarks(card, row0);
    assert.equal(validateBingoForPattern(claimCard, roomWithCalls('line', [])).valid, false);
  });

  it('null markedPositions returns original card (legacy clients)', () => {
    const card = makeGridCard();
    assert.equal(cardWithClientMarks(card, null), card);
  });
});

describe('pattern prize ladder — parallel stages', () => {
  function ladderRoom(stages, called, extra = {}) {
    return roomWithCalls('line', called, {
      linesRequired: 1,
      patternPrizeLadder: stages,
      ...extra,
    });
  }

  it('shape-only win while line stages remain open', () => {
    const card = makeGridCard();
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card, corners);
    const called = callIdsForPositions(card, corners);
    const room = ladderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'Pitcher' },
        { id: 's2', pattern: 'four_corners', prize: 'Shirt' },
        { id: 's3', pattern: 'full_card', prize: 'Gift card' },
      ],
      called,
    );
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    assert.equal(result.matchedStages.length, 1);
    assert.equal(result.matchedStages[0].id, 's2');
    assert.deepEqual(result.winningPositions.sort(), [...corners].sort());
  });

  it('a T win highlights the T when the round pattern is still the first stage', () => {
    const card = makeGridCard();
    const tPositions = ['0-0', '0-1', '0-2', '0-3', '0-4', '1-2', '2-2', '3-2', '4-2'];
    markPositions(card, tPositions);
    const called = callIdsForPositions(card, tPositions);
    const room = ladderRoom(
      [
        { id: 'u', pattern: 'u', prize: 'U prize' },
        { id: 't', pattern: 't', prize: 'Extra request next week' },
      ],
      called,
      { pattern: 'u' },
    );
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    assert.equal(result.type, 't');
    assert.deepEqual(result.matchedStages.map((m) => m.id), ['t']);
    assert.deepEqual([...result.winningPositions].sort(), [...tPositions].sort());
    assert.equal(result.winningPositions.includes('2-0'), false);
    assert.equal(result.winningPositions.includes('4-1'), false);
  });

  it('2-line card claims both 1-line and 2-line stages', () => {
    const card = makeGridCard();
    const row0 = ['0-0', '0-1', '0-2', '0-3', '0-4'];
    const row1 = ['1-0', '1-1', '1-2', '1-3', '1-4'];
    markPositions(card, [...row0, ...row1]);
    const called = callIdsForPositions(card, [...row0, ...row1]);
    const room = ladderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'One' },
        { id: 's2', pattern: 'line', linesRequired: 2, prize: 'Two' },
        { id: 's3', pattern: 'full_card', prize: 'All' },
      ],
      called,
    );
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    const ids = result.matchedStages.map((m) => m.id).sort();
    assert.deepEqual(ids, ['s1', 's2']);
  });

  it('blackout claims every still-open implied stage', () => {
    const card = makeGridCard();
    markPositions(
      card,
      card.squares.map((s) => s.position),
    );
    const called = allPlayableSongIds(card);
    const room = ladderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'One' },
        { id: 's2', pattern: 'line', linesRequired: 2, prize: 'Two' },
        { id: 's3', pattern: 'four_corners', prize: 'Corners' },
        { id: 's4', pattern: 'full_card', prize: 'Blackout' },
      ],
      called,
    );
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    assert.equal(result.matchedStages.length, 4);
  });

  it('excludes already-claimed stages', () => {
    const card = makeGridCard();
    const corners = ['0-0', '0-4', '4-0', '4-4'];
    markPositions(card, corners);
    const called = callIdsForPositions(card, corners);
    const room = ladderRoom(
      [
        {
          id: 's1',
          pattern: 'four_corners',
          prize: 'Taken',
          claimedBy: { playerName: 'Alex', atMs: 1 },
        },
        { id: 's2', pattern: 'line', linesRequired: 1, prize: 'Open' },
      ],
      called,
    );
    const result = matchOpenPrizeLadderStages(card, room);
    assert.equal(result.valid, false);
    assert.equal(result.matchedStages.length, 0);
  });

  it('a finished diamond still wins when the ladder is extra line prizes', () => {
    const card = makeGridCard();
    const diamond = ['0-2', '1-1', '1-3', '2-0', '2-4', '3-1', '3-3', '4-2'];
    markPositions(card, diamond);
    const called = callIdsForPositions(card, diamond);
    const room = ladderRoom(
      [
        { id: 's1', pattern: 'line', linesRequired: 1, prize: 'One line' },
        { id: 's2', pattern: 'line', linesRequired: 2, prize: 'Two lines' },
      ],
      called,
      {
        pattern: 'custom',
        customPattern: new Set(diamond),
        customPatternName: 'Diamond',
      },
    );
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    assert.equal(result.reason, 'Diamond complete!');
    assert.deepEqual(result.matchedStages, []);
    assert.equal(result.roundPatternAward, true);
  });

  it('copies the round diamond onto a custom prize stage that was saved without squares', () => {
    const diamond = ['0-2', '1-1', '1-3', '2-0', '2-4', '3-1', '3-3', '4-2'];
    const stamped = stampLadderCustomShape(
      [
        { id: 's1', pattern: 'custom', prize: 'Diamond prize', label: 'Custom pattern' },
        { id: 's2', pattern: 'line', linesRequired: 1, prize: 'Line' },
      ],
      {
        customPattern: new Set(diamond),
        customPatternName: 'Diamond',
      },
    );
    assert.deepEqual(stamped[0].customMask, diamond);
    assert.equal(stamped[0].label, 'Diamond');
    assert.equal(stamped[1].pattern, 'line');

    const card = makeGridCard();
    markPositions(card, diamond);
    const called = callIdsForPositions(card, diamond);
    const room = ladderRoom(stamped, called, { pattern: 'line', linesRequired: 1 });
    const result = validateBingoForPattern(card, room);
    assert.equal(result.valid, true);
    assert.equal(result.matchedStages.length, 1);
    assert.equal(result.matchedStages[0].id, 's1');
  });
});
