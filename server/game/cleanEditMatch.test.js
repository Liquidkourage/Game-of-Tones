const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyCleanCandidate, pickBestCleanCandidate, cleanSearchQuery } = require('./cleanEditMatch');

const explicit = {
  id: 'aaa',
  name: 'Standing Outside The Fire',
  artist: 'Garth Brooks',
  explicit: true,
  duration_ms: 200000,
};

test('same title and a close runtime is a solid clean match', () => {
  const confidence = classifyCleanCandidate(explicit, {
    id: 'bbb',
    name: 'Standing Outside The Fire',
    artist: 'Garth Brooks',
    explicit: false,
    duration_ms: 198000,
  });
  assert.equal(confidence, 'high');
});

test('a radio edit is a solid match even when it is shorter', () => {
  const confidence = classifyCleanCandidate(explicit, {
    id: 'ccc',
    name: 'Standing Outside The Fire - Radio Edit',
    artist: 'Garth Brooks',
    explicit: false,
    duration_ms: 175000,
  });
  assert.equal(confidence, 'high');
});

test('a live or remix recording is not a clean edit', () => {
  assert.equal(
    classifyCleanCandidate(explicit, {
      id: 'ddd',
      name: 'Standing Outside The Fire - Live',
      artist: 'Garth Brooks',
      explicit: false,
      duration_ms: 210000,
    }),
    null,
  );
});

test('a different artist is not a match', () => {
  assert.equal(
    classifyCleanCandidate(explicit, {
      id: 'eee',
      name: 'Standing Outside The Fire',
      artist: 'Someone Else',
      explicit: false,
      duration_ms: 200000,
    }),
    null,
  );
});

test('the explicit track itself is not offered', () => {
  assert.equal(classifyCleanCandidate(explicit, { ...explicit, explicit: false }), null);
});

test('pick prefers a solid match over a doubtful one', () => {
  const picked = pickBestCleanCandidate(explicit, [
    {
      id: 'low',
      name: 'Standing Outside The Fire',
      artist: 'Garth Brooks',
      explicit: false,
      duration_ms: 90000,
    },
    {
      id: 'high',
      name: 'Standing Outside The Fire (Clean)',
      artist: 'Garth Brooks',
      explicit: false,
      duration_ms: 199000,
    },
  ]);
  assert.equal(picked.song.id, 'high');
  assert.equal(picked.confidence, 'high');
});

test('search query uses the song title and the main artist', () => {
  assert.equal(
    cleanSearchQuery({ name: 'Song (Explicit)', artist: 'Artist feat. Guest' }),
    'track:"Song" artist:"Artist"',
  );
});
