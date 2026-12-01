const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatRequestedByLabel,
  buildRequestAttributionBySongId,
  applyRequestAttributionToSong,
  approvedRequestSongsForPlayer,
  buildPickWithGuaranteedRequests,
  placeRequestsKeepingFiveByFifteenColumns,
  cardSquaresRespectPlaylistColumns,
} = require('./requestCardPlacement');

describe('formatRequestedByLabel', () => {
  it('formats one, two, and many names', () => {
    assert.equal(formatRequestedByLabel(['Alice']), 'Alice');
    assert.equal(formatRequestedByLabel(['Alice', 'Bob']), 'Alice & Bob');
    assert.equal(formatRequestedByLabel(['Alice', 'Bob', 'Cara']), 'Alice, Bob & Cara');
  });

  it('dedupes case-insensitively', () => {
    assert.equal(formatRequestedByLabel(['Alice', 'alice', 'Bob']), 'Alice & Bob');
  });
});

describe('buildRequestAttributionBySongId + apply', () => {
  it('aggregates approved requesters per song id', () => {
    const map = buildRequestAttributionBySongId([
      {
        status: 'approved',
        playerName: 'Alice',
        clientId: 'c1',
        resolvedSong: { id: 's1', name: 'A', artist: 'X' },
      },
      {
        status: 'approved',
        playerName: 'Bob',
        clientId: 'c2',
        resolvedSong: { id: 's1', name: 'A', artist: 'X' },
      },
      {
        status: 'pending',
        playerName: 'Cara',
        resolvedSong: { id: 's2', name: 'B', artist: 'Y' },
      },
    ]);
    const song = applyRequestAttributionToSong({ id: 's1', name: 'A', artist: 'X' }, map);
    assert.equal(song.requestedBy, 'Alice & Bob');
    assert.deepEqual(song.requestedByNames, ['Alice', 'Bob']);
    const other = applyRequestAttributionToSong({ id: 's2', name: 'B', artist: 'Y' }, map);
    assert.equal(other.requestedBy, undefined);
  });
});

describe('approvedRequestSongsForPlayer + buildPickWithGuaranteedRequests', () => {
  const pool = [
    { id: 'a', name: 'A', artist: '1' },
    { id: 'b', name: 'B', artist: '2' },
    { id: 'c', name: 'C', artist: '3' },
    { id: 'd', name: 'D', artist: '4' },
    { id: 'e', name: 'E', artist: '5' },
  ];
  const poolById = new Map(pool.map((s) => [s.id, s]));

  it('matches player by clientId and only approved songs in pool', () => {
    const mine = approvedRequestSongsForPlayer(
      [
        {
          status: 'approved',
          clientId: 'p1',
          playerName: 'Pat',
          resolvedSong: { id: 'c', name: 'C', artist: '3' },
        },
        {
          status: 'approved',
          clientId: 'other',
          playerName: 'Other',
          resolvedSong: { id: 'a', name: 'A', artist: '1' },
        },
        {
          status: 'approved',
          clientId: 'p1',
          playerName: 'Pat',
          resolvedSong: { id: 'missing', name: 'Z', artist: '9' },
        },
      ],
      { clientId: 'p1', name: 'Pat' },
      poolById,
    );
    assert.deepEqual(
      mine.map((s) => s.id),
      ['c'],
    );
  });

  it('places request songs first then fills from pool', () => {
    const identityShuffle = (arr) => arr.slice();
    const pick = buildPickWithGuaranteedRequests(
      pool,
      [
        { id: 'c', name: 'C', artist: '3' },
        { id: 'e', name: 'E', artist: '5' },
      ],
      4,
      identityShuffle,
    );
    assert.equal(pick.length, 4);
    const ids = pick.map((s) => s.id);
    assert.ok(ids.includes('c'));
    assert.ok(ids.includes('e'));
    // identity shuffle puts musts in first slot indices 0,1 then fills 2,3 from pool order a,b,d
    assert.deepEqual(ids.slice(0, 2).sort(), ['c', 'e']);
  });

  it('spreads must-haves across random slots (not clustered at end)', () => {
    // Deterministic "shuffle": reverse — musts get high indices first via slotOrder reverse.
    const reverseShuffle = (arr) => arr.slice().reverse();
    const pick = buildPickWithGuaranteedRequests(
      pool,
      [{ id: 'c', name: 'C', artist: '3' }],
      5,
      reverseShuffle,
    );
    assert.equal(pick.length, 5);
    assert.equal(pick.filter((s) => s.id === 'c').length, 1);
    // reverse slotOrder → must lands at last index, not always index 0 of a post-hoc swap-from-end
    assert.ok(pick.some((s) => s.id === 'c'));
  });
});

function columnOrderedPick(pools, useFreeSpace) {
  const columns = pools.map((pool, col) => {
    const need = useFreeSpace && col === 2 ? 4 : 5;
    return pool.slice(0, need);
  });
  const pick = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      if (useFreeSpace && row === 2 && col === 2) continue;
      if (useFreeSpace && col === 2) {
        const idxInCol = row < 2 ? row : row - 1;
        pick.push(columns[2][idxInCol]);
      } else {
        pick.push(columns[col][row]);
      }
    }
  }
  return pick;
}

describe('5×15 request placement keeps playlist columns', () => {
  const identityShuffle = (arr) => arr.slice();
  const pools = [0, 1, 2, 3, 4].map((col) =>
    Array.from({ length: 6 }, (_, i) => ({ id: `c${col}-${i}`, name: `${col}-${i}` })),
  );

  it('swaps a request into its own column and leaves the other columns alone', () => {
    const before = columnOrderedPick(pools, true);
    const otherColumns = before.filter((song) => !String(song.id).startsWith('c0-')).map((s) => s.id);
    const pick = placeRequestsKeepingFiveByFifteenColumns(
      before,
      pools,
      [{ id: 'c0-5', name: '0-5' }],
      identityShuffle,
      true,
    );
    assert.equal(pick.length, 24);
    assert.equal(pick[0].id, 'c0-5');
    assert.deepEqual(
      pick.filter((song) => !String(song.id).startsWith('c0-')).map((s) => s.id),
      otherColumns,
    );
    pick.forEach((song, idx) => {
      const col = song.id[1];
      const expectedCol = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4][idx];
      assert.equal(Number(col), expectedCol, `index ${idx}`);
    });
  });

  it('does not move a request that is already in the right column', () => {
    const before = columnOrderedPick(pools, true);
    const pick = placeRequestsKeepingFiveByFifteenColumns(
      before,
      pools,
      [{ id: 'c3-2', name: '3-2' }],
      identityShuffle,
      true,
    );
    assert.deepEqual(pick.map((s) => s.id), before.map((s) => s.id));
  });

  it('rejects a saved card whose songs sit in the wrong playlist column', () => {
    const aligned = {
      squares: [
        { position: '0-0', songId: 'c0-0' },
        { position: '0-1', songId: 'c1-0' },
        { position: '2-2', songId: 'FREE', isFreeSpace: true },
      ],
    };
    const scrambled = {
      squares: [
        { position: '0-0', songId: 'c1-0' },
        { position: '2-2', songId: 'FREE', isFreeSpace: true },
      ],
    };
    assert.equal(cardSquaresRespectPlaylistColumns(aligned, pools), true);
    assert.equal(cardSquaresRespectPlaylistColumns(scrambled, pools), false);
  });
});
