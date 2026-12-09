/*
 * Tests for "your taste in words" (taste.ts) over a rigged catalogue: the
 * artists you love all sound alike, the ones you dislike all sound alike, so
 * sound must come out as the signal that predicts your ratings.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SimSource } from './recommend';
import { MIN_ARTISTS, spearman, suggest, tasteOf } from './taste';
import { DEFAULT_TUNING, type Signal, type Tuning } from './tuning';
import type { UserState } from './userStore';

const LOVED = ['l1', 'l2', 'l3', 'l4', 'l5'];
const HATED = ['h1', 'h2', 'h3', 'h4'];
const group = (id: string) => id[0];

const fake: SimSource = {
  similar: () => [],
  pairScores: (a, b) => ({
    // Sound separates the two groups.
    audio: group(a) === group(b) ? 0.9 : 0.1,
    // Every pair is alike to listeners: no information.
    listeners: 0.5,
    // Genre data points the wrong way.
    genre: group(a) === group(b) ? 0.1 : 0.9,
    text: null,
  }),
  sharedGenres: () => [],
  artist: (id) =>
    LOVED.includes(id) || HATED.includes(id)
      ? { name: id.toUpperCase(), genres: group(id) === 'l' ? ['rock'] : ['pop'], popularity: group(id) === 'l' ? 0.8 : 0.3 }
      : null,
  playableTracks: () => [],
  artistOfTrack: () => null,
  popularTracks: () => [],
};

function user(artistElo: Record<string, number>, tuning: Tuning = DEFAULT_TUNING): UserState {
  return { exists: true, songElo: {}, artistElo, songScores: {}, artistScores: {}, comps: 0, playlists: [], tuning };
}

/** Loved artists between 1700 and 1900, disliked ones between 1100 and 1300. */
const ratings = () => ({
  ...Object.fromEntries(LOVED.map((id, i) => [id, 1900 - i * 50])),
  ...Object.fromEntries(HATED.map((id, i) => [id, 1300 - i * 50])),
});

describe('spearman', () => {
  test('is 1 for the same order, -1 for the reverse, null for a constant', () => {
    assert.equal(spearman([1, 2, 3], [10, 20, 30]), 1);
    assert.equal(spearman([1, 2, 3], [3, 2, 1]), -1);
    assert.equal(spearman([1, 1, 1], [1, 2, 3]), null);
  });
});

describe('tasteOf', () => {
  test('needs enough rated artists', () => {
    const t = tasteOf(user({ l1: 1900, l2: 1800 }), fake);
    assert.equal(t.enough, false);
    assert.equal(t.strongest, null);
    assert.equal(t.suggested, null);
    assert.match(t.ratings[0], new RegExp(`at least ${MIN_ARTISTS} artists.*You have 2`));
  });

  test('finds the signal that separates loved from disliked', () => {
    const t = tasteOf(user(ratings()), fake);
    assert.equal(t.enough, true);
    assert.equal(t.strongest, 'audio');
    assert.ok(t.agreement.audio.value! > 0.5, String(t.agreement.audio.value));
    assert.ok(t.agreement.genre.value! < 0, String(t.agreement.genre.value));
    assert.equal(t.agreement.listeners.value, null, 'a constant signal says nothing');
    assert.equal(t.agreement.text.value, null, 'no data');
    assert.match(t.ratings[0], /^Sound predicts your ratings best/);
  });

  test('suggests more sound, blended with the defaults', () => {
    const s = tasteOf(user(ratings()), fake).suggested!;
    assert.ok(s.audio > DEFAULT_TUNING.weights.audio, `audio ${s.audio}`);
    assert.ok(s.listeners < DEFAULT_TUNING.weights.listeners);
    // Half of every default survives.
    for (const k of Object.keys(s) as Signal[]) assert.ok(s[k] >= Math.floor(DEFAULT_TUNING.weights[k] / 2), k);
    const sum = Object.values(s).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) <= 2, String(sum));
  });

  test('no positive signal gives no suggestion', () => {
    const none = { value: null, n: 0 };
    assert.equal(suggest({ listeners: none, audio: { value: -0.3, n: 9 }, genre: none, text: none }), null);
  });

  test('names loved and avoided genres and the mainstream lean', () => {
    const t = tasteOf(user(ratings()), fake);
    assert.deepEqual(t.genres.loved.map((g) => [g.genre, g.loved, g.n]), [['rock', 5, 5]]);
    assert.deepEqual(t.genres.avoided.map((g) => [g.genre, g.disliked, g.n]), [['pop', 4, 4]]);
    assert.equal(t.mainstream?.lean, 'mainstream');
    assert.ok(t.ratings.some((r) => r.includes('You love rock (5 of 5 loved)')));
    assert.ok(t.ratings.some((r) => r.includes('80th popularity percentile')));
  });

  test('describes default settings', () => {
    const t = tasteOf(user(ratings()), fake);
    assert.match(t.tuning[0], /^You're on the default settings: shared listeners 40%, sound 30%, genre 20%, description 10%/);
  });

  test('notices when the settings disagree with the ratings', () => {
    const tuning = { weights: { listeners: 80, audio: 10, genre: 10, text: 0 }, popularity: 0.9 };
    const t = tasteOf(user(ratings(), tuning), fake);
    const text = t.tuning.join(' ');
    assert.match(text, /switched off description/);
    assert.match(text, /Your ratings point to sound, but shared listeners counts most/);
    assert.match(text, /loses up to 90%/);
    assert.match(text, /pushes popular ones away hard/);
  });
});
