'use strict';

/**
 * Host-only practice players. They live in the room with no socket, so they
 * never receive call identity. The server marks squares only after a song is
 * already on the called list, then submits one bingo claim through the normal
 * host-verification path.
 */

const MAX_VIRTUAL_PLAYERS = 24;
const DEFAULT_ADD_COUNT = 8;
const MISS_CHANCE = 0.22;
const LIVE_STATES = new Set(['playing', 'paused', 'paused_for_verification']);
const CLAIM_STATES = new Set(['playing', 'paused_for_verification']);

const FIRST_NAMES = [
  'Avery',
  'Blake',
  'Cameron',
  'Drew',
  'Ellis',
  'Finley',
  'Gray',
  'Harper',
  'Indy',
  'Jules',
  'Kai',
  'Logan',
  'Marlow',
  'Nico',
  'Oakley',
  'Parker',
  'Quinn',
  'Reese',
  'Sawyer',
  'Tate',
  'Umber',
  'Val',
  'Winter',
  'Yael',
];

function isVirtualPlayer(player) {
  return player?.isVirtual === true;
}

function isDisplayName(player) {
  return typeof player?.name === 'string' && /display/i.test(player.name);
}

function roomHasSeatedHumans(room) {
  if (!room?.players) return false;
  for (const player of room.players.values()) {
    if (!player || player.isHost || isVirtualPlayer(player) || isDisplayName(player)) continue;
    return true;
  }
  return false;
}

function virtualPlayersIn(room) {
  if (!room?.players) return [];
  const out = [];
  for (const [playerId, player] of room.players) {
    if (isVirtualPlayer(player)) out.push([playerId, player]);
  }
  return out;
}

function countVirtualPlayers(room) {
  return virtualPlayersIn(room).length;
}

function takenNames(room) {
  const names = new Set();
  if (!room?.players) return names;
  for (const player of room.players.values()) {
    const name = String(player?.name || '').trim().toLowerCase();
    if (name) names.add(name);
  }
  return names;
}

function nextVirtualName(used) {
  for (const first of FIRST_NAMES) {
    const name = `Virtual ${first}`;
    if (!used.has(name.toLowerCase())) return name;
  }
  let n = FIRST_NAMES.length + 1;
  while (used.has(`virtual player ${n}`)) n += 1;
  return `Virtual Player ${n}`;
}

function createVirtualPlayer(room, name) {
  room._virtualSeq = (room._virtualSeq || 0) + 1;
  const id = `virtual:${room._virtualSeq}:${Date.now().toString(36)}`;
  return {
    id,
    name,
    isHost: false,
    isVirtual: true,
    hasBingo: false,
    hasOfficialBingoWin: false,
    hasOfficialRoundWin: false,
    disqualifiedCardIds: [],
    clientId: null,
    participantId: id,
    inPerson: true,
    playerUserId: null,
    avatar: '',
    bingoCard: null,
    patternComplete: false,
  };
}

function addVirtualPlayers(room, rawCount) {
  if (!room) return { players: [], virtualCount: 0, capped: false };
  if (!room.players) room.players = new Map();
  const already = countVirtualPlayers(room);
  const roomLeft = Math.max(0, MAX_VIRTUAL_PLAYERS - already);
  const requested =
    rawCount == null || rawCount === ''
      ? DEFAULT_ADD_COUNT
      : Math.round(Number(rawCount));
  const want = Number.isFinite(requested) ? Math.max(1, requested) : DEFAULT_ADD_COUNT;
  const count = Math.min(want, roomLeft);
  const used = takenNames(room);
  const players = [];
  for (let i = 0; i < count; i += 1) {
    const name = nextVirtualName(used);
    used.add(name.toLowerCase());
    const player = createVirtualPlayer(room, name);
    room.players.set(player.id, player);
    players.push(player);
  }
  return {
    players,
    virtualCount: already + players.length,
    capped: want > count,
  };
}

function timerSet(room) {
  if (!room._virtualMarkTimers) room._virtualMarkTimers = new Set();
  return room._virtualMarkTimers;
}

function clearVirtualMarkTimers(room) {
  const timers = room?._virtualMarkTimers;
  if (!timers) return;
  for (const timer of timers) {
    clearTimeout(timer);
  }
  timers.clear();
}

function resetVirtualPlayState(player) {
  if (!player) return;
  player._virtualClaimed = false;
  player._virtualSongPlan = new Map();
  player._virtualPendingSongs = new Set();
}

function resetForNewRound(room) {
  clearVirtualMarkTimers(room);
  if (!room?.players) return;
  for (const player of room.players.values()) {
    if (isVirtualPlayer(player)) resetVirtualPlayState(player);
  }
}

function removeVirtualPlayers(room) {
  const removedIds = [];
  if (!room?.players) return { removedIds, virtualCount: 0 };
  clearVirtualMarkTimers(room);
  for (const [playerId, player] of [...room.players.entries()]) {
    if (!isVirtualPlayer(player)) continue;
    room.players.delete(playerId);
    room.bingoCards?.delete(playerId);
    removedIds.push(playerId);
  }
  return { removedIds, virtualCount: 0 };
}

function cardsFor(room, player, playerId) {
  if (Array.isArray(player?.bingoCards) && player.bingoCards.length) return player.bingoCards;
  const fromRoom = room?.bingoCards?.get(playerId);
  if (Array.isArray(fromRoom) && fromRoom.length) return fromRoom;
  if (fromRoom?.squares) return [fromRoom];
  if (player?.bingoCard?.squares) return [player.bingoCard];
  return [];
}

function calledSongSet(room) {
  const ids = new Set();
  const list = Array.isArray(room?.calledSongIds) ? room.calledSongIds : [];
  for (const id of list) {
    if (id) ids.add(String(id));
  }
  if (room?.currentSong?.id) ids.add(String(room.currentSong.id));
  return ids;
}

function songIsOnUnmarkedSquare(cards, songId) {
  for (const card of cards) {
    for (const square of card?.squares || []) {
      if (!square || square.isFreeSpace || square.marked === true) continue;
      if (String(square.songId) === String(songId)) return true;
    }
  }
  return false;
}

function markedPositions(card) {
  return (card?.squares || [])
    .filter((square) => square && square.marked === true && square.position)
    .map((square) => square.position);
}

function maybeClaim(room, player, playerId, cards, deps) {
  if (!player || player._virtualClaimed || player.hasBingo) return;
  if (!CLAIM_STATES.has(room?.gameState)) return;
  for (const card of cards) {
    let result = null;
    try {
      result = deps.validate(card, room);
    } catch {
      result = null;
    }
    if (!result?.valid) continue;
    player._virtualClaimed = true;
    deps.claimBingo({
      playerId,
      cardId: card.cardId || null,
      markedPositions: markedPositions(card),
    });
    return;
  }
}

function applyVirtualMark(room, playerId, songId, deps) {
  const player = room?.players?.get(playerId);
  player?._virtualPendingSongs?.delete(String(songId));
  if (!isVirtualPlayer(player) || player.hasBingo) return false;
  if (!LIVE_STATES.has(room.gameState)) return false;
  if (!calledSongSet(room).has(String(songId))) return false;
  const cards = cardsFor(room, player, playerId);
  let touched = false;
  for (const card of cards) {
    for (const square of card?.squares || []) {
      if (!square || square.isFreeSpace || square.marked === true) continue;
      if (String(square.songId) !== String(songId)) continue;
      square.marked = true;
      touched = true;
    }
  }
  player._virtualPendingSongs?.delete(String(songId));
  if (!touched) return false;
  if (typeof deps.onCardsChanged === 'function') deps.onCardsChanged(room);
  maybeClaim(room, player, playerId, cards, deps);
  return true;
}

/**
 * Plan a delayed mark for each called song that is sitting unmarked on a
 * virtual card. Safe to call on every call-list sync: a song is planned once.
 */
function scheduleMarksForCalledSongs(room, deps) {
  if (!room?.players || typeof deps?.validate !== 'function' || typeof deps?.claimBingo !== 'function') {
    return;
  }
  if (!LIVE_STATES.has(room.gameState)) return;
  const called = calledSongSet(room);
  if (called.size === 0) return;
  const random = typeof deps.random === 'function' ? deps.random : Math.random;
  const setTimer = typeof deps.setTimer === 'function' ? deps.setTimer : setTimeout;
  let playerIndex = 0;
  for (const [playerId, player] of virtualPlayersIn(room)) {
    if (player.hasBingo || player._virtualClaimed) continue;
    const cards = cardsFor(room, player, playerId);
    if (!cards.length) continue;
    if (!player._virtualSongPlan) player._virtualSongPlan = new Map();
    if (!player._virtualPendingSongs) player._virtualPendingSongs = new Set();
    let songOrdinal = 0;
    for (const songId of called) {
      if (player._virtualSongPlan.has(songId) || player._virtualPendingSongs.has(songId)) continue;
      if (!songIsOnUnmarkedSquare(cards, songId)) continue;
      const miss = random() < MISS_CHANCE;
      player._virtualSongPlan.set(songId, miss ? 'miss' : 'mark');
      if (miss) continue;
      player._virtualPendingSongs.add(songId);
      const delay = 800 + playerIndex * 220 + songOrdinal * 320 + Math.floor(random() * 900);
      const timer = setTimer(() => {
        room._virtualMarkTimers?.delete(timer);
        applyVirtualMark(room, playerId, songId, deps);
      }, delay);
      if (timer && typeof timer.unref === 'function') timer.unref();
      if (timer) timerSet(room).add(timer);
      songOrdinal += 1;
    }
    maybeClaim(room, player, playerId, cards, deps);
    playerIndex += 1;
  }
}

module.exports = {
  MAX_VIRTUAL_PLAYERS,
  DEFAULT_ADD_COUNT,
  isVirtualPlayer,
  roomHasSeatedHumans,
  countVirtualPlayers,
  addVirtualPlayers,
  removeVirtualPlayers,
  clearVirtualMarkTimers,
  resetForNewRound,
  scheduleMarksForCalledSongs,
  applyVirtualMark,
};
