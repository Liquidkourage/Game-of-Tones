'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const virtualPlayers = require('./virtualPlayers');

function roomWith() {
  return {
    id: 'ROOM',
    gameState: 'playing',
    calledSongIds: [],
    players: new Map(),
    bingoCards: new Map(),
  };
}

function cardWith(songIds, markedSongIds = []) {
  const marked = new Set(markedSongIds);
  return {
    cardId: 'card-1',
    squares: songIds.map((songId, index) => ({
      position: `0-${index}`,
      songId,
      marked: marked.has(songId),
      isFreeSpace: false,
    })),
  };
}

describe('virtualPlayers', () => {
  it('adds obvious practice players and stops at 24', () => {
    const room = roomWith();
    const first = virtualPlayers.addVirtualPlayers(room, 8);
    assert.equal(first.players.length, 8);
    assert.equal(virtualPlayers.countVirtualPlayers(room), 8);
    for (const player of first.players) {
      assert.equal(player.isVirtual, true);
      assert.equal(player.clientId, null);
      assert.match(player.name, /^Virtual /);
      assert.equal(room.players.get(player.id), player);
    }
    const rest = virtualPlayers.addVirtualPlayers(room, 100);
    assert.equal(rest.players.length, 16);
    assert.equal(rest.capped, true);
    assert.equal(virtualPlayers.countVirtualPlayers(room), 24);
    const names = new Set([...room.players.values()].map((player) => player.name));
    assert.equal(names.size, 24);
  });

  it('does not treat practice players as a seated audience', () => {
    const room = roomWith();
    virtualPlayers.addVirtualPlayers(room, 3);
    room.players.set('display', { name: 'Display', isHost: false });
    room.players.set('host', { name: 'Host', isHost: true });
    assert.equal(virtualPlayers.roomHasSeatedHumans(room), false);
    room.players.set('human', { name: 'Jay', isHost: false, isVirtual: false });
    assert.equal(virtualPlayers.roomHasSeatedHumans(room), true);
  });

  it('marks a called song once, and never an uncalled one', () => {
    const room = roomWith();
    const player = virtualPlayers.addVirtualPlayers(room, 1).players[0];
    const card = cardWith(['called-song', 'other-song']);
    player.bingoCards = [card];
    room.calledSongIds = ['called-song'];
    const claims = [];
    let timers = 0;
    virtualPlayers.scheduleMarksForCalledSongs(room, {
      random: () => 0.9,
      setTimer: (fn) => {
        timers += 1;
        fn();
        return { unref() {} };
      },
      validate: () => ({ valid: false }),
      claimBingo: (claim) => claims.push(claim),
    });
    virtualPlayers.scheduleMarksForCalledSongs(room, {
      random: () => 0.9,
      setTimer: () => {
        timers += 1;
        return { unref() {} };
      },
      validate: () => ({ valid: false }),
      claimBingo: (claim) => claims.push(claim),
    });
    assert.equal(timers, 1);
    assert.equal(card.squares[0].marked, true);
    assert.equal(card.squares[1].marked, false);
    assert.deepEqual(claims, []);
  });

  it('can miss a called song', () => {
    const room = roomWith();
    const player = virtualPlayers.addVirtualPlayers(room, 1).players[0];
    const card = cardWith(['called-song']);
    player.bingoCards = [card];
    room.calledSongIds = ['called-song'];
    let timers = 0;
    virtualPlayers.scheduleMarksForCalledSongs(room, {
      random: () => 0,
      setTimer: () => {
        timers += 1;
        return { unref() {} };
      },
      validate: () => ({ valid: false }),
      claimBingo: () => {},
    });
    assert.equal(timers, 0);
    assert.equal(card.squares[0].marked, false);
  });

  it('calls bingo once through the claim callback', () => {
    const room = roomWith();
    const player = virtualPlayers.addVirtualPlayers(room, 1).players[0];
    const card = cardWith(['called-song']);
    player.bingoCards = [card];
    room.calledSongIds = ['called-song'];
    const claims = [];
    const deps = {
      random: () => 0.9,
      setTimer: (fn) => {
        fn();
        return { unref() {} };
      },
      validate: (candidate) => ({
        valid: candidate.squares.some((square) => square.marked),
      }),
      claimBingo: (claim) => claims.push(claim),
    };
    virtualPlayers.scheduleMarksForCalledSongs(room, deps);
    virtualPlayers.scheduleMarksForCalledSongs(room, deps);
    assert.equal(claims.length, 1);
    assert.equal(claims[0].playerId, player.id);
    assert.equal(claims[0].cardId, 'card-1');
    assert.deepEqual(claims[0].markedPositions, ['0-0']);
  });

  it('does not mark after the practice players are removed', async () => {
    const room = roomWith();
    const player = virtualPlayers.addVirtualPlayers(room, 1).players[0];
    const card = cardWith(['called-song']);
    player.bingoCards = [card];
    room.bingoCards.set(player.id, [card]);
    room.calledSongIds = ['called-song'];
    let fired = false;
    virtualPlayers.scheduleMarksForCalledSongs(room, {
      random: () => 0.9,
      setTimer: (fn, delay) => {
        const timer = setTimeout(() => {
          fired = true;
          fn();
        }, delay);
        return timer;
      },
      validate: () => ({ valid: false }),
      claimBingo: () => {},
    });
    const removed = virtualPlayers.removeVirtualPlayers(room);
    assert.deepEqual(removed.removedIds, [player.id]);
    assert.equal(room.players.has(player.id), false);
    assert.equal(room.bingoCards.has(player.id), false);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(fired, false);
    assert.equal(card.squares[0].marked, false);
  });

  it('lets the same practice players play another round', () => {
    const room = roomWith();
    const player = virtualPlayers.addVirtualPlayers(room, 1).players[0];
    player._virtualClaimed = true;
    player._virtualSongPlan = new Map([['old', 'mark']]);
    virtualPlayers.resetForNewRound(room);
    assert.equal(player._virtualClaimed, false);
    assert.equal(player._virtualSongPlan.size, 0);
    assert.equal(virtualPlayers.countVirtualPlayers(room), 1);
  });
});
