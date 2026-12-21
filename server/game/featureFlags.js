'use strict';

/**
 * Labs flags. Each one guards a new behavior beside the original.
 * `new` stays off until the host turns it on. `default-on` is on until they turn it off.
 * Safe mode forces every flag off so the original behavior runs.
 * The room store decides when a request becomes active. This file only resolves the booleans.
 */

const FEATURE_FLAGS = Object.freeze([
  Object.freeze({
    id: 'tip-night',
    description:
      'Thank a player for a tip, show the night goal, and let that thank-you add one card or five requests.',
    status: 'default-on',
    since: '2026-12-21',
  }),
  Object.freeze({
    id: 'virtual-players',
    description:
      'Practice players with no phones. They get cards, mark songs this room has called, and call bingo once.',
    status: 'new',
    since: '2026-12-21',
  }),
]);

function flagDefault(def) {
  return def.status !== 'new';
}

function resolveFeatureFlags(defs, requested, safeMode) {
  const source = requested && typeof requested === 'object' ? requested : {};
  const out = {};
  for (const def of defs) {
    out[def.id] = safeMode === true ? false : source[def.id] === true || (source[def.id] == null && flagDefault(def));
  }
  return out;
}

function flagById(id, defs = FEATURE_FLAGS) {
  return defs.find((def) => def.id === id) || null;
}

module.exports = {
  FEATURE_FLAGS,
  flagDefault,
  resolveFeatureFlags,
  flagById,
};
