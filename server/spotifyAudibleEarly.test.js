const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const SpotifyService = require('./spotify');

const {
  isAudibleNearEarlyStart,
  isProgressAlignedWithEarlyStart,
  isFreshStartForRequestedPosition,
  classifyPlaybackConfirm,
  playbackItemMatchesTrackId,
  playbackItemMatchesSongMeta,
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

describe('playbackItemMatchesSongMeta', () => {
  const remaster = {
    id: '2wSAWEYUHkt92X4SBAPqZE',
    name: 'Karma Chameleon - Remastered 2002',
    artists: [{ name: 'Culture Club' }],
  };
  const called = { name: 'Karma Chameleon', artist: 'Culture Club' };

  it('treats a remaster as the same song when Spotify omits linked_from', () => {
    assert.equal(playbackItemMatchesSongMeta(remaster, called), true);
  });

  it('rejects a different song that merely started at the same time', () => {
    assert.equal(
      playbackItemMatchesSongMeta(
        { id: 'other', name: 'War Pigs', artists: [{ name: 'Black Sabbath' }] },
        called,
      ),
      false,
    );
  });

  it('treats a longer version title as the same song by the same artists', () => {
    assert.equal(
      playbackItemMatchesSongMeta(
        {
          id: '7LcfRTgAVTs5pQGEQgUEzN',
          name: 'Moves Like Jagger - Studio Recording From "The Voice" Performance',
          artists: [{ name: 'Maroon 5' }, { name: 'Christina Aguilera' }],
        },
        { name: 'Moves Like Jagger', artist: 'Maroon 5, Christina Aguilera' },
      ),
      true,
    );
  });

  it('does not treat a longer different title as the same song', () => {
    assert.equal(
      playbackItemMatchesSongMeta(
        { id: 'other', name: 'Sail Away', artists: [{ name: 'AWOLNATION' }] },
        { name: 'Sail', artist: 'AWOLNATION' },
      ),
      false,
    );
  });

  it('treats punctuation differences like Y.M.C.A. and Ymca as the same song', () => {
    assert.equal(
      playbackItemMatchesSongMeta(
        { id: 'ymca-dots', name: 'Y.M.C.A.', artists: [{ name: 'Village People' }] },
        { name: 'Ymca', artist: 'Village People' },
      ),
      true,
    );
  });

  it('rejects the same title by a different artist', () => {
    assert.equal(
      playbackItemMatchesSongMeta(
        { id: 'cover', name: 'Karma Chameleon', artists: [{ name: 'Someone Else' }] },
        called,
      ),
      false,
    );
  });

  it('accepts a from-the-top start and rejects audio already minutes in', () => {
    assert.equal(isFreshStartForRequestedPosition(541, 0), true);
    assert.equal(isFreshStartForRequestedPosition(180000, 0), false);
  });
});

describe('classifyPlaybackConfirm', () => {
  it('continues when Spotify starts a different title from the play command', () => {
    assert.equal(
      classifyPlaybackConfirm({
        playing: true,
        itemId: 'otherRecording',
        progressMs: 541,
        positionMs: 0,
        matchesTrack: false,
        sameSong: false,
      }),
      'started',
    );
  });

  it('holds when the previous song is still mid-clip', () => {
    assert.equal(
      classifyPlaybackConfirm({
        playing: true,
        itemId: 'previousSong',
        progressMs: 180000,
        positionMs: 0,
        matchesTrack: false,
        sameSong: false,
      }),
      'reject',
    );
  });

  it('holds when nothing is playing', () => {
    assert.equal(
      classifyPlaybackConfirm({
        playing: false,
        itemId: null,
        progressMs: 0,
        positionMs: 0,
        matchesTrack: false,
        sameSong: false,
      }),
      'reject',
    );
  });
});
