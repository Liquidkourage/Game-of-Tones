'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const flags = require('./roomFeatureFlags');

function room(gameState) {
  return { gameState };
}

function flagRow(show, id) {
  return flags.view(show).flags.find((row) => row.id === id);
}

describe('roomFeatureFlags', () => {
  it('keeps today\'s tip behavior on until Safe mode', () => {
    const show = room('waiting');
    assert.equal(flags.isActive(show, 'tip-night'), true);
    flags.setSafeMode(show, true);
    assert.equal(flags.isActive(show, 'tip-night'), false);
    show.gameState = 'playing';
    flags.setSafeMode(show, false);
    assert.equal(flags.isActive(show, 'tip-night'), false);
    flags.noteRoundStarting(show);
    assert.equal(flags.isActive(show, 'tip-night'), true);
  });

  it('a room saved before the tip switch still has that behavior on', () => {
    const show = {
      gameState: 'waiting',
      featureFlags: {
        requested: {},
        requestedSafeMode: false,
        active: { 'virtual-players': false },
        activeSafeMode: false,
      },
    };
    assert.equal(flags.isActive(show, 'tip-night'), true);
  });

  it('keeps a new experiment off until the host turns it on', () => {
    const show = room('waiting');
    assert.equal(flags.isActive(show, 'virtual-players'), false);
    assert.equal(flagRow(show, 'virtual-players').requested, false);
  });

  it('turns an experiment on immediately when no round is live', () => {
    const show = room('waiting');
    assert.equal(flags.setFlag(show, 'virtual-players', true), true);
    assert.equal(flags.isActive(show, 'virtual-players'), true);
    assert.equal(flagRow(show, 'virtual-players').requested, true);
    assert.equal(flagRow(show, 'virtual-players').active, true);
  });

  it('waits until the next round when a round is already live', () => {
    const show = room('playing');
    flags.noteRoundStarting(show);
    assert.equal(flags.setFlag(show, 'virtual-players', true), true);
    const row = flagRow(show, 'virtual-players');
    assert.equal(row.requested, true);
    assert.equal(row.active, false);
    assert.equal(flags.isActive(show, 'virtual-players'), false);
    flags.noteRoundStarting(show);
    assert.equal(flags.isActive(show, 'virtual-players'), true);
  });

  it('safe mode turns every experiment off, and waits out a live round', () => {
    const show = room('waiting');
    flags.setFlag(show, 'virtual-players', true);
    show.gameState = 'playing';
    flags.setSafeMode(show, true);
    assert.equal(flags.isActive(show, 'virtual-players'), true);
    assert.equal(flags.view(show).safeMode.requested, true);
    assert.equal(flags.view(show).safeMode.active, false);
    flags.noteRoundStarting(show);
    assert.equal(flags.isActive(show, 'virtual-players'), false);
    assert.equal(flags.view(show).safeMode.active, true);
    show.gameState = 'waiting';
    flags.setSafeMode(show, false);
    assert.equal(flags.isActive(show, 'virtual-players'), true);
  });

  it('keeps a restored round on the behavior that was already running', () => {
    const show = {
      gameState: 'paused',
      featureFlags: {
        requested: { 'virtual-players': true },
        requestedSafeMode: false,
        active: { 'virtual-players': false },
        activeSafeMode: false,
      },
    };
    assert.equal(flags.isActive(show, 'virtual-players'), false);
    flags.noteRoundStarting(show);
    assert.equal(flags.isActive(show, 'virtual-players'), true);
  });

  it('refuses an unknown experiment', () => {
    assert.equal(flags.setFlag(room('waiting'), 'not-a-flag', true), false);
    assert.equal(flags.isActive(room('waiting'), 'not-a-flag'), false);
  });
});
