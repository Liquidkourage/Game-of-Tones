'use strict';

const { FEATURE_FLAGS, resolveFeatureFlags, flagById, flagDefault } = require('./featureFlags');

const LIVE_ROUND = new Set(['playing', 'paused', 'paused_for_verification']);

function roundIsLive(room) {
  return LIVE_ROUND.has(room?.gameState);
}

function blankState() {
  return {
    requested: {},
    requestedSafeMode: false,
    active: resolveFeatureFlags(FEATURE_FLAGS, {}, false),
    activeSafeMode: false,
  };
}

function normalize(room) {
  if (!room) return blankState();
  const raw = room.featureFlags && typeof room.featureFlags === 'object' ? room.featureFlags : {};
  const requested = {};
  if (raw.requested && typeof raw.requested === 'object') {
    for (const [id, on] of Object.entries(raw.requested)) {
      if (typeof on === 'boolean' && flagById(id)) requested[id] = on;
    }
  }
  const requestedSafeMode = raw.requestedSafeMode === true;
  const activeSafeMode = typeof raw.activeSafeMode === 'boolean' ? raw.activeSafeMode : requestedSafeMode;
  const active = {};
  const storedActive = raw.active && typeof raw.active === 'object' ? raw.active : null;
  if (storedActive) {
    for (const def of FEATURE_FLAGS) {
      if (typeof storedActive[def.id] === 'boolean') active[def.id] = storedActive[def.id] === true;
      else active[def.id] = !activeSafeMode && flagDefault(def);
    }
  } else {
    Object.assign(active, resolveFeatureFlags(FEATURE_FLAGS, requested, requestedSafeMode));
  }
  room.featureFlags = {
    requested,
    requestedSafeMode,
    active,
    activeSafeMode,
  };
  return room.featureFlags;
}

function promote(room) {
  const state = normalize(room);
  state.active = resolveFeatureFlags(FEATURE_FLAGS, state.requested, state.requestedSafeMode);
  state.activeSafeMode = state.requestedSafeMode;
  return state;
}

function setFlag(room, id, on) {
  if (!room || !flagById(id)) return false;
  const state = normalize(room);
  state.requested[id] = on === true;
  if (!roundIsLive(room)) promote(room);
  return true;
}

function setSafeMode(room, on) {
  if (!room) return false;
  const state = normalize(room);
  state.requestedSafeMode = on === true;
  if (!roundIsLive(room)) promote(room);
  return true;
}

/** A new round is starting. Requests from the previous round become the behavior for this one. */
function noteRoundStarting(room) {
  if (!room) return null;
  return promote(room);
}

function isActive(room, id) {
  if (!flagById(id)) return false;
  return normalize(room).active[id] === true;
}

function view(room) {
  const state = room ? normalize(room) : blankState();
  const requested = resolveFeatureFlags(FEATURE_FLAGS, state.requested, false);
  return {
    safeMode: {
      requested: state.requestedSafeMode,
      active: state.activeSafeMode,
    },
    flags: FEATURE_FLAGS.map((def) => ({
      id: def.id,
      description: def.description,
      status: def.status,
      requested: requested[def.id] === true,
      active: state.active[def.id] === true,
    })),
  };
}

module.exports = {
  roundIsLive,
  normalize,
  setFlag,
  setSafeMode,
  noteRoundStarting,
  isActive,
  view,
};
