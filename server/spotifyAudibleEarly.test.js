const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const SpotifyService = require('./spotify');

const {
  isAudibleNearEarlyStart,
  isProgressAlignedWithEarlyStart,
  playbackItemMatchesTrackId,
} = SpotifyService;

describe('isAudibleNearEarlyStart', () => {
  it('rejects previous track still playing near the new Early ms', () => {
    const state = {
      is_playing: true,
      progress_ms: 36629,
      item: { id: 'oldTrackAAAAAAAAAAAAAA' },
    };
    assert.equal(
      isAudibleNearEarlyStart(state, 15952, { trackId: 'newTrackBBBBBBBBBBBBBB' }),
      false,
    );
  });

  it('accepts called track mid-Early (incl. linked_from)', () => {
    const state = {
      is_playing: true,
      progress_ms: 20000,
      item: { id: 'marketIdCCCCCCCCCCCCCC', linked_from: { id: 'calledTrackDDDDDDDDDD' } },
    };
    assert.equal(
      isAudibleNearEarlyStart(state, 18000, { trackId: 'calledTrackDDDDDDDDDD' }),
      true,
    );
    assert.equal(
      playbackItemMatchesTrackId(state.item, 'calledTrackDDDDDDDDDD'),
      true,
    );
  });

  it('does not guess when item is none', () => {
    const state = { is_playing: true, progress_ms: 20000, item: null };
    assert.equal(isAudibleNearEarlyStart(state, 18000, { trackId: 'anyTrackEEEEEEEEEEEE' }), false);
  });
});

describe('isProgressAlignedWithEarlyStart', () => {
  it('accepts Connect sitting on Early after context play (market relink)', () => {
    // Real show case: want Early ~7.7s, Connect reports ~8.0s on a different catalog id.
    assert.equal(isProgressAlignedWithEarlyStart(8052, 7727), true);
  });

  it('rejects previous song progress far past the new Early', () => {
    // Previous clip at ~36s must not look like Early@16s for the next call.
    assert.equal(isProgressAlignedWithEarlyStart(36629, 15952), false);
  });

  it('rejects progress stuck near zero when Early is mid-track', () => {
    assert.equal(isProgressAlignedWithEarlyStart(400, 18000), false);
  });
});
