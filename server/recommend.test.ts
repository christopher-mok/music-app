/*
 * Tests for the recommender (US4, US5) over a small fake catalogue, so the
 * expected answers can be worked out by hand. Run with `npm test`.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import {
  type Signal,
  type SimSource,
  PLAYLIST_LENGTH,
  SIGNAL_WEIGHT,
  breakdownOf,
  previewTop,
  rank,
  recommendArtists,
  recommendFeed,
  recommendPlaylist,
  recommendRoutes,
  recommendSong,
  seedSourceOf,
  seedsOf,
  whyOf,
  whyOfWithSeedSrc,
} from './recommend';
import { type UserState, UserStore } from './userStore';
import { DEFAULT_TUNING, type Tuning } from './tuning';

/* ------------------------------------------------------------ fake data */

const ARTISTS: Record<string, { name: string; genres: string[]; popularity: number }> = {
  rock1: { name: 'Rock One', genres: ['rock'], popularity: 0.5 },
  rock2: { name: 'Rock Two', genres: ['rock'], popularity: 0.5 },
  rock3: { name: 'Rock Three', genres: ['rock', 'shoegaze'], popularity: 0.5 },
  rock4: { name: 'Rock Four', genres: ['rock'], popularity: 0.1 },
  rock5: { name: 'Rock Five', genres: ['rock', 'shoegaze'], popularity: 0.1 },
  jazz1: { name: 'Jazz One', genres: ['jazz'], popularity: 0.5 },
  jazz2: { name: 'Jazz Two', genres: ['jazz'], popularity: 0.5 },
  jazz3: { name: 'Jazz Three', genres: ['jazz'], popularity: 0.5 },
  jazz4: { name: 'Jazz Four', genres: ['jazz'], popularity: 0.1 },
  jazz5: { name: 'Jazz Five', genres: ['jazz', 'soul'], popularity: 0.1 },
  pop1: { name: 'Pop One', genres: ['pop'], popularity: 0.9 },
  pop2: { name: 'Pop Two', genres: ['pop'], popularity: 0.9 },
};

/** Neighbours, best first. Used for every signal, except where NO_AUDIO says otherwise. */
const NEAR: Record<string, string[]> = {
  rock1: ['rock4', 'rock2', 'rock3', 'rock5', 'jazz1'],
  rock2: ['rock4', 'rock1', 'rock5'],
  rock3: ['rock5', 'rock4', 'rock1'],
  jazz1: ['jazz4', 'jazz2', 'jazz3', 'jazz5'],
  jazz2: ['jazz4', 'jazz5', 'jazz1'],
  jazz3: ['jazz5', 'jazz4'],
  pop1: ['rock4', 'pop2'],
};
/** Artists with no audio vector. */
const NO_AUDIO = new Set(['rock3']);

/** Each artist has three playable tracks, `<artist>-1` to `<artist>-3`. */
const tracksOf = (a: string) => [1, 2, 3].map((n) => `${a}-${n}`);

const fake: SimSource = {
  similar: (mbid: string, signal: Signal, limit: number) =>
    signal === 'audio' && NO_AUDIO.has(mbid)
      ? []
      : (NEAR[mbid] ?? []).slice(0, limit).map((m, i) => ({ mbid: m, score: 1 - i / 10 })),
  pairScores: (a, b) => {
    const i = (NEAR[a] ?? []).indexOf(b);
    const j = (NEAR[b] ?? []).indexOf(a);
    const v = i >= 0 ? 1 - i / 10 : j >= 0 ? 1 - j / 10 : 0;
    const audio = NO_AUDIO.has(a) || NO_AUDIO.has(b) ? null : v;
    return { listeners: v, audio, genre: v, text: v };
  },
  sharedGenres: (a, b) => ARTISTS[a].genres.filter((g) => ARTISTS[b].genres.includes(g)),
  artist: (mbid) => ARTISTS[mbid] ?? null,
  playableTracks: (mbid) => (ARTISTS[mbid] ? tracksOf(mbid) : []),
  artistOfTrack: (id) => (ARTISTS[id.split('-')[0]] ? id.split('-')[0] : null),
  popularTracks: (genre, limit) =>
    Object.entries(ARTISTS)
      .filter(([, a]) => !genre || a.genres.includes(genre))
      .sort((x, y) => y[1].popularity - x[1].popularity)
      .slice(0, limit)
      .map(([m]) => `${m}-1`),
};

const LOVED = 1900;
const HATED = 1100;

function user(artistElo: Record<string, number> = {}, songElo: Record<string, number> = {}): UserState {
  return { exists: true, songElo, artistElo, songScores: {}, artistScores: {}, comps: 0, playlists: [], tuning: DEFAULT_TUNING };
}

const loved = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, LOVED]));

/** A seeded random number generator, so draws repeat. */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

const artistOf = (trackId: string) => trackId.split('-')[0];

/* ------------------------------------------------------------------ tests */

describe('seeds', () => {
  test('weight is (elo - 1500) / 500, clamped to [-1, 1]', () => {
    const seeds = seedsOf(user({ rock1: 1750, rock2: 1250, rock3: 3000 }), fake);
    assert.equal(seeds.get('rock1'), 0.5);
    assert.equal(seeds.get('rock2'), -0.5);
    assert.equal(seeds.get('rock3'), 1);
  });

  test('rated songs seed their artist, averaged over the songs', () => {
    const seeds = seedsOf(user({}, { 'rock1-1': 2000, 'rock1-2': 1500 }), fake);
    assert.equal(seeds.get('rock1'), 0.5);
  });

  test('a direct artist rating wins over its songs', () => {
    const seeds = seedsOf(user({ rock1: 1100 }, { 'rock1-1': 2000 }), fake);
    assert.equal(seeds.get('rock1'), -0.8);
  });
});

describe('ranking', () => {
  test('loving artists pulls in their closest neighbours', () => {
    const top = rank(seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake), fake)[0];
    assert.equal(top.mbid, 'rock4');
  });

  test('different ratings give different recommendations (US4)', () => {
    const rock = rank(seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake), fake);
    const jazz = rank(seedsOf(user(loved('jazz1', 'jazz2', 'jazz3')), fake), fake);
    assert.ok(rock[0].mbid.startsWith('rock'));
    assert.ok(jazz[0].mbid.startsWith('jazz'));
  });

  test('disliking an artist pushes its neighbours down', () => {
    const score = (seeds: Map<string, number>) => rank(seeds, fake).find((c) => c.mbid === 'rock4')?.score ?? 0;
    const base = score(new Map([['rock1', 1], ['rock2', 1]]));
    const withDislike = score(new Map([['rock1', 1], ['rock2', 1], ['pop1', -1]]));
    assert.ok(withDislike < base, `${withDislike} should be below ${base}`);
  });

  test('seed artists are never candidates', () => {
    const cands = rank(seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake), fake);
    assert.ok(cands.length > 0);
    for (const c of cands) assert.ok(!['rock1', 'rock2', 'rock3'].includes(c.mbid));
  });

  test('the genre filter keeps only that genre', () => {
    const cands = rank(seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake), fake, { genre: 'shoegaze' });
    assert.deepEqual(cands.map((c) => c.mbid), ['rock5']);
  });

  test('a prompt match lifts a candidate', () => {
    const seeds = seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake);
    const plain = rank(seeds, fake).find((c) => c.mbid === 'rock5')!;
    const boosted = rank(seeds, fake, { prompt: 'shoegaze please' }).find((c) => c.mbid === 'rock5')!;
    assert.ok(boosted.score > plain.score);
    assert.deepEqual(boosted.matched, ['shoegaze']);
  });

  test('a seed with a missing signal still contributes through the others', () => {
    const cands = rank(new Map([['rock3', 1]]), fake);
    const rock5 = cands.find((c) => c.mbid === 'rock5')!;
    assert.ok(rock5.score > 0);
    assert.ok(!rock5.contributions.some((c) => c.signal === 'audio'));
  });
});

describe('explanations (US5)', () => {
  test('name the largest contributions, in order', () => {
    const seeds = new Map([['rock1', 1], ['rock2', 0.5]]);
    const rock4 = rank(seeds, fake).find((c) => c.mbid === 'rock4')!;
    const why = whyOf(rock4, fake);
    assert.deepEqual(
      why.seeds.map((s) => [s.id, s.signal]),
      [['rock1', 'listeners'], ['rock1', 'audio']],
    );
    const largest = Math.max(...rock4.contributions.map((c) => c.amount));
    assert.equal(why.seeds[0].amount, largest);
    assert.deepEqual(why.sharedGenres, ['rock']);
  });

  test('the song reason names a rated artist', () => {
    const r = recommendSong(user(loved('rock1', 'rock2', 'rock3')), fake, { random: seeded() })!;
    assert.equal(r.rec.type, 'song');
    if (r.rec.type !== 'song') return;
    assert.ok(r.rec.why);
    assert.ok(r.rec.reason.includes(r.rec.why.seeds[0].name), r.rec.reason);
  });
});

describe('recommendSong', () => {
  test('never returns a rated artist or a rated song', () => {
    const state = user(loved('rock1', 'rock2', 'rock3'), { 'rock4-1': LOVED, 'rock4-2': LOVED });
    const random = seeded(7);
    for (let i = 0; i < 50; i++) {
      const r = recommendSong(state, fake, { random })!;
      if (r.rec.type !== 'song') assert.fail('expected a song');
      assert.ok(!['rock1', 'rock2', 'rock3'].includes(artistOf(r.rec.id)));
      assert.ok(!['rock4-1', 'rock4-2'].includes(r.rec.id));
    }
  });

  test('does not repeat an excluded track', () => {
    const state = user(loved('rock1', 'rock2', 'rock3'));
    const random = seeded(3);
    for (let i = 0; i < 30; i++) {
      const r = recommendSong(state, fake, { random, exclude: ['rock4-1', 'rock4-2'] })!;
      if (r.rec.type === 'song') assert.ok(!['rock4-1', 'rock4-2'].includes(r.rec.id));
    }
  });

  test('loved songs alone are enough to personalise', () => {
    const r = recommendSong(user({}, { 'rock1-1': LOVED, 'rock2-1': LOVED, 'rock3-1': LOVED }), fake, { random: seeded() })!;
    assert.equal(r.coldStart, false);
  });
});

describe('explanation details for the UI (US5)', () => {
  // rock1 rated directly; rock2 only through two of its songs.
  const state = () => user(loved('rock1', 'rock3'), { 'rock2-1': LOVED, 'rock2-2': 1700 });

  test('each seed says whether it came from an artist rating or from songs', () => {
    const src = seedSourceOf(state(), fake);
    assert.deepEqual(src.get('rock1'), { weight: 0.8, via: 'artist' });
    assert.equal(src.get('rock2')?.via, 'songs');
    assert.equal(src.get('rock2')?.songCount, 2);
    assert.deepEqual(seedsOf(state(), fake), new Map([...src].map(([id, i]) => [id, i.weight])));
  });

  test('total is the sum of positive contributions and every share is in (0, 1]', () => {
    const seedSrc = seedSourceOf(state(), fake);
    const seeds = seedsOf(state(), fake);
    for (const c of rank(seeds, fake)) {
      const why = whyOfWithSeedSrc(c, fake, seedSrc);
      const positive = c.contributions.filter((x) => x.amount > 0).reduce((t, x) => t + x.amount, 0);
      assert.ok(Math.abs(why.total - positive) < 1e-9);
      for (const sd of why.seeds) {
        assert.ok(sd.amount > 0 && sd.amount / why.total <= 1 + 1e-9, `${c.mbid}: ${sd.amount} / ${why.total}`);
        assert.ok(seedSrc.has(sd.id), `${sd.id} is not a seed`);
        assert.equal(why.seedsOrigin[sd.id].via, seedSrc.get(sd.id)!.via);
      }
    }
  });

  test('prompt matches are listed only when there is a prompt', () => {
    const seeds = seedsOf(state(), fake);
    const plain = rank(seeds, fake).find((c) => c.mbid === 'rock5')!;
    assert.deepEqual(whyOf(plain, fake).matched, []);
    const prompted = rank(seeds, fake, { prompt: 'shoegaze' }).find((c) => c.mbid === 'rock5')!;
    assert.deepEqual(whyOf(prompted, fake).matched, ['shoegaze']);
  });

  test('every playlist song has its own explanation, from the artist it is by', () => {
    const s = user(loved('rock1', 'rock2', 'jazz1', 'jazz2'));
    const r = recommendPlaylist(s, fake, { random: seeded(5) })!;
    if (r.rec.type !== 'pl') assert.fail('expected a playlist');
    const rated = new Set(Object.keys(s.artistElo));
    assert.deepEqual(Object.keys(r.rec.whys ?? {}).sort(), [...r.rec.ids].sort());
    for (const id of r.rec.ids) {
      const why = r.rec.whys![id];
      assert.ok(why.seeds.length > 0, id);
      for (const sd of why.seeds) assert.ok(rated.has(sd.id), `${id} explained by unrated ${sd.id}`);
      // Two songs by one artist share that artist's explanation.
      const twin = r.rec.ids.find((o) => o !== id && artistOf(o) === artistOf(id));
      if (twin) assert.deepEqual(r.rec.whys![twin], why);
    }
  });

  test('cold-start picks carry no explanation', () => {
    const song = recommendSong(user(), fake, { random: seeded() })!;
    const pl = recommendPlaylist(user(), fake, { random: seeded() })!;
    assert.equal(song.rec.why, undefined);
    assert.equal(pl.rec.why, undefined);
    if (pl.rec.type === 'pl') assert.equal(pl.rec.whys, undefined);
  });
});

describe('cold start', () => {
  for (const n of [0, 1, 2]) {
    test(`${n} liked artists give a popular pick that says so`, () => {
      const state = user(loved(...['rock1', 'rock2', 'rock3'].slice(0, n)));
      const r = recommendSong(state, fake, { random: seeded() })!;
      assert.equal(r.coldStart, true);
      if (r.rec.type !== 'song') assert.fail('expected a song');
      assert.match(r.rec.reason, /haven't rated enough/);
    });
  }

  test('only dislikes is still a cold start', () => {
    const r = recommendSong(user({ rock1: HATED, rock2: HATED, rock3: HATED }), fake, { random: seeded() })!;
    assert.equal(r.coldStart, true);
  });

  test('a genre with no close candidates falls back to popular in that genre', () => {
    const r = recommendSong(user(loved('rock1', 'rock2', 'rock3')), fake, { genre: 'pop', random: seeded() })!;
    assert.equal(r.coldStart, true);
    if (r.rec.type !== 'song') assert.fail('expected a song');
    assert.ok(artistOf(r.rec.id).startsWith('pop'));
    assert.match(r.rec.reason, /Nothing close to your ratings in pop/);
  });
});

describe('recommendArtists', () => {
  test('lists the top candidates in order, without randomness', () => {
    const state = user(loved('rock1', 'rock2', 'rock3'));
    const a = recommendArtists(state, fake);
    assert.equal(a.coldStart, false);
    assert.equal(a.picks[0].id, 'rock4');
    assert.deepEqual(
      a.picks.map((p) => p.id),
      previewTop(state, fake, DEFAULT_TUNING, 8).top.map((t) => t.id),
    );
    assert.deepEqual(recommendArtists(state, fake), a);
  });

  test('names the rated artists that pulled each one in, biggest first', () => {
    const { picks } = recommendArtists(user({ rock1: LOVED, rock2: 1600, rock3: 1600 }), fake);
    const rock4 = picks.find((p) => p.id === 'rock4')!;
    assert.equal(rock4.because[0], 'Rock One');
    assert.ok(rock4.because.length <= 2);
    assert.equal(new Set(rock4.because).size, rock4.because.length);
  });

  test('never lists a rated artist, and its songs are playable and unrated', () => {
    // A song at a neutral 1500 does not make its artist a seed, but is still skipped.
    const state = user({ ...loved('rock1', 'rock2', 'rock3'), rock5: 1500 }, { 'rock4-1': 1500 });
    const { picks } = recommendArtists(state, fake);
    assert.ok(picks.every((p) => !['rock1', 'rock2', 'rock3', 'rock5'].includes(p.id)));
    const rock4 = picks.find((p) => p.id === 'rock4')!;
    assert.deepEqual(rock4.tracks, ['rock4-2', 'rock4-3']);
  });

  test('respects n', () => {
    assert.equal(recommendArtists(user(loved('rock1', 'rock2', 'rock3')), fake, 2).picks.length, 2);
  });

  test('a cold start gives no picks', () => {
    const r = recommendArtists(user(loved('rock1')), fake);
    assert.equal(r.coldStart, true);
    assert.deepEqual(r.picks, []);
  });
});

describe('recommendFeed', () => {
  /** Page through the whole feed, as the client does, until it says it is done. */
  function drain(state: UserState, n = 2) {
    const random = seeded(3);
    const pages: string[][] = [];
    const all: string[] = [];
    const cold: boolean[] = [];
    for (let i = 0; i < 100; i++) {
      const page = recommendFeed(state, fake, { exclude: all, n, random });
      if (page.done) return { pages, all, cold };
      assert.ok(page.items.length > 0, 'a page that is not done has songs');
      pages.push(page.items.map((r) => r.id));
      all.push(...page.items.map((r) => r.id));
      cold.push(...page.items.map((r) => !!r.coldStart));
    }
    assert.fail('the feed never ended');
  }

  test('a page has one song per artist, each with a reason', () => {
    const page = recommendFeed(user(loved('rock1', 'rock2', 'rock3')), fake, { random: seeded() });
    assert.equal(page.done, false);
    const artists = page.items.map((r) => artistOf(r.id));
    assert.equal(new Set(artists).size, artists.length);
    assert.ok(page.items.every((r) => r.reason && r.why && !r.coldStart));
  });

  test('never repeats a song or returns a rated one, and ends once everything is used', () => {
    const state = user(loved('rock1', 'rock2', 'rock3'), { 'rock4-1': 1500 });
    const { all } = drain(state);
    assert.equal(new Set(all).size, all.length);
    assert.ok(!all.includes('rock4-1'));
    assert.ok(all.every((id) => !['rock1', 'rock2', 'rock3'].includes(artistOf(id))));
  });

  test('personal picks come first, then popular songs marked as such', () => {
    const { all, cold } = drain(user(loved('rock1', 'rock2', 'rock3')));
    const firstCold = cold.indexOf(true);
    assert.ok(firstCold > 0, 'starts personal');
    assert.ok(cold.slice(firstCold).every(Boolean), 'stays popular once it gets there');
    // Every personal candidate's songs are used before the popular fallback starts.
    const personal = new Set(all.slice(0, firstCold).map(artistOf));
    assert.deepEqual([...personal].sort(), ['jazz1', 'rock4', 'rock5']);
  });

  test('a cold start feed is popular songs that say so', () => {
    const page = recommendFeed(user(), fake, { random: seeded() });
    assert.equal(page.items.length, 8);
    assert.ok(page.items.every((r) => r.coldStart && /haven't rated enough/.test(r.reason)));
  });

  test('artists already in the feed are drawn less often', () => {
    // rock4 is the top match; with three of its songs already in the feed it should lead far less often.
    const state = user(loved('rock1', 'rock2', 'rock3'));
    let fresh = 0;
    let seen = 0;
    const random = seeded(7);
    for (let i = 0; i < 300; i++) {
      if (artistOf(recommendFeed(state, fake, { n: 1, random }).items[0].id) === 'rock4') fresh++;
      if (artistOf(recommendFeed({ ...state, songElo: {} }, fake, { n: 1, random, exclude: ['rock4-1', 'rock4-2'] }).items[0].id) === 'rock4') seen++;
    }
    assert.ok(seen < fresh, `rock4 led ${seen} times after being seen, ${fresh} times before`);
  });
});

describe('recommendPlaylist', () => {
  test(`at most ${PLAYLIST_LENGTH} songs, two per artist, no repeats, nothing rated`, () => {
    const state = user(loved('rock1', 'rock2', 'jazz1', 'jazz2'), { 'rock4-1': LOVED });
    const r = recommendPlaylist(state, fake, { random: seeded(5) })!;
    if (r.rec.type !== 'pl') assert.fail('expected a playlist');
    const ids = r.rec.ids;
    assert.ok(ids.length > 0 && ids.length <= PLAYLIST_LENGTH);
    assert.equal(new Set(ids).size, ids.length);
    const perArtist = new Map<string, number>();
    for (const id of ids) perArtist.set(artistOf(id), (perArtist.get(artistOf(id)) ?? 0) + 1);
    for (const [a, n] of perArtist) assert.ok(n <= 2, `${a} has ${n} songs`);
    assert.ok(!ids.includes('rock4-1'));
    for (const a of ['rock1', 'rock2', 'jazz1', 'jazz2']) assert.ok(!perArtist.has(a));
    assert.match(r.rec.note, /Built from artists like/);
  });

  test('is named after the prompt', () => {
    const r = recommendPlaylist(user(loved('rock1', 'rock2', 'rock3')), fake, { prompt: 'shoegaze night', random: seeded() })!;
    if (r.rec.type !== 'pl') assert.fail('expected a playlist');
    assert.equal(r.rec.name, 'Shoegaze night');
  });

  test('cold start gives a popular mix', () => {
    const r = recommendPlaylist(user(), fake, { random: seeded() })!;
    assert.equal(r.coldStart, true);
    if (r.rec.type !== 'pl') assert.fail('expected a playlist');
    assert.equal(r.rec.ids.length, PLAYLIST_LENGTH);
  });
});

const tune = (weights: Partial<Tuning['weights']>, popularity = DEFAULT_TUNING.popularity): Tuning => ({
  weights: { listeners: 0, audio: 0, genre: 0, text: 0, ...weights },
  popularity,
});

describe('tuning', () => {
  const seeds = () => seedsOf(user(loved('rock1', 'rock2', 'rock3')), fake);

  test('the defaults are the original fixed weights', () => {
    assert.deepEqual(SIGNAL_WEIGHT, { listeners: 0.4, audio: 0.3, genre: 0.2, text: 0.1 });
    assert.deepEqual(rank(seeds(), fake), rank(seeds(), fake, { tuning: DEFAULT_TUNING }));
  });

  test('only the shares of the weights matter', () => {
    const a = rank(seeds(), fake, { tuning: tune({ listeners: 40, audio: 30, genre: 20, text: 10 }) });
    const b = rank(seeds(), fake, { tuning: tune({ listeners: 4, audio: 3, genre: 2, text: 1 }) });
    assert.deepEqual(a.map((c) => [c.mbid, c.score.toFixed(9)]), b.map((c) => [c.mbid, c.score.toFixed(9)]));
  });

  test('a weight of 0 switches that signal off', () => {
    for (const c of rank(seeds(), fake, { tuning: tune({ audio: 50, genre: 50 }) })) {
      assert.ok(c.contributions.every((x) => x.signal === 'audio' || x.signal === 'genre'), c.mbid);
    }
  });

  test('all weights at 0 fall back to the defaults', () => {
    assert.deepEqual(rank(seeds(), fake, { tuning: tune({}) }), rank(seeds(), fake));
  });

  test('the popularity dial pushes popular artists down, or up below 0', () => {
    // pop1 likes rock4 (popularity 0.1); seed it so pop2 (0.9) is a candidate next to rock4.
    const s = new Map([['pop1', 1]]);
    const ratio = (p: number) => {
      const c = rank(s, fake, { tuning: { ...DEFAULT_TUNING, popularity: p } });
      return c.find((x) => x.mbid === 'pop2')!.score / c.find((x) => x.mbid === 'rock4')!.score;
    };
    assert.ok(ratio(0.9) < ratio(0) && ratio(0) < ratio(-0.5), `${ratio(0.9)} < ${ratio(0)} < ${ratio(-0.5)}`);
  });

  test('the user\'s saved settings drive recommendSong', () => {
    const state = { ...user(loved('rock1', 'rock2', 'rock3')), tuning: tune({ text: 100 }) };
    const r = recommendSong(state, fake, { random: seeded() })!;
    if (r.rec.type !== 'song') assert.fail('expected a song');
    assert.deepEqual(r.rec.why!.breakdown.weights, { listeners: 0, audio: 0, genre: 0, text: 1 });
    assert.ok(r.rec.why!.seeds.every((x) => x.signal === 'text'));
  });

  test('the preview lists the top candidates without randomness', () => {
    const state = user(loved('rock1', 'rock2', 'rock3'));
    const a = previewTop(state, fake, DEFAULT_TUNING);
    assert.equal(a.coldStart, false);
    assert.equal(a.top[0].id, 'rock4');
    assert.ok(a.top.length <= 5);
    assert.deepEqual(previewTop(state, fake, DEFAULT_TUNING), a);
    assert.equal(previewTop(user(), fake, DEFAULT_TUNING).coldStart, true);
  });
});

describe('breakdown', () => {
  test('the waterfall adds up to the final score', () => {
    const seeds = new Map([['rock1', 1], ['rock2', 0.6], ['rock3', 0.3], ['pop1', -0.8]]);
    for (const c of rank(seeds, fake, { prompt: 'shoegaze' })) {
      const b = breakdownOf(c, fake);
      const sum = b.seeds.reduce((t, p) => t + p.total, 0) + b.others.total + b.negative.reduce((t, p) => t + p.total, 0);
      assert.ok(Math.abs(sum - b.base) < 1e-9, `${c.mbid}: ${sum} vs ${b.base}`);
      assert.ok(Math.abs(b.base * b.popularityFactor * b.promptFactor - b.score) < 1e-9);
      for (const p of b.seeds) {
        const parts = Object.values(p.parts).reduce((t, v) => t + v, 0);
        assert.ok(Math.abs(parts - p.total) < 1e-9);
      }
    }
  });

  test('a disliked artist shows up as a negative step', () => {
    const c = rank(new Map([['rock1', 1], ['pop1', -0.5]]), fake).find((x) => x.mbid === 'rock4')!;
    const b = breakdownOf(c, fake);
    assert.deepEqual(b.negative.map((p) => p.id), ['pop1']);
    assert.ok(b.negative[0].total < 0);
  });

  test('seeds past the first six are folded into others', () => {
    const many = new Map(['rock1', 'rock2', 'rock3', 'jazz1', 'jazz2', 'jazz3', 'pop1'].map((id) => [id, 1]));
    for (const c of rank(many, fake)) {
      const b = breakdownOf(c, fake);
      assert.ok(b.seeds.length <= 6);
      const positive = c.contributions.filter((x) => x.amount > 0);
      assert.equal(b.seeds.length + b.others.count, new Set(positive.map((x) => x.seed)).size);
    }
  });
});

describe('GET /api/recommendations', () => {
  let store: UserStore;
  let server: Server;
  let base: string;

  before(async () => {
    store = new UserStore(':memory:');
    const app = express();
    app.use('/api/recommendations', recommendRoutes(store, fake, (ids) => ({ artists: [], tracks: ids.map((id) => ({ id })) })));
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://localhost:${(server.address() as AddressInfo).port}/api/recommendations`;
  });

  after(() => {
    server.close();
    store.close();
  });

  beforeEach(() => store.reset('local'));

  test('rejects an unknown mode', async () => {
    const res = await fetch(`${base}?mode=album`);
    assert.equal(res.status, 400);
  });

  test('preview validates and uses the draft settings', async () => {
    store.replaceRatings('local', 'artists', loved('rock1', 'rock2', 'rock3'));
    assert.equal((await fetch(`${base}/preview?listeners=40&audio=30&genre=20&text=500&popularity=0`)).status, 400);
    assert.equal((await fetch(`${base}/preview?listeners=40&audio=30`)).status, 400);
    const res = await fetch(`${base}/preview?listeners=40&audio=30&genre=20&text=10&popularity=0.15`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { coldStart: boolean; top: { id: string }[] };
    assert.equal(body.top[0].id, 'rock4');
  });

  test('feed sends a page and its tracks along', async () => {
    store.replaceRatings('local', 'artists', loved('rock1', 'rock2', 'rock3'));
    const res = await fetch(`${base}/feed?genre=Any&n=2&exclude=rock4-1,rock4-2`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { done: boolean; items: { id: string }[]; tracks: { id: string }[] };
    assert.equal(body.done, false);
    assert.equal(body.items.length, 2);
    assert.ok(body.items.every((r) => !['rock4-1', 'rock4-2'].includes(r.id)));
    assert.deepEqual(
      body.tracks.map((t) => t.id),
      body.items.map((r) => r.id),
    );
  });

  test('artists sends the picks and their tracks along', async () => {
    store.replaceRatings('local', 'artists', loved('rock1', 'rock2', 'rock3'));
    const res = await fetch(`${base}/artists?n=2`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { coldStart: boolean; picks: { id: string; tracks: string[] }[]; tracks: { id: string }[] };
    assert.equal(body.coldStart, false);
    assert.equal(body.picks.length, 2);
    assert.deepEqual(
      body.tracks.map((t) => t.id),
      body.picks.flatMap((p) => p.tracks),
    );
  });

  test("uses the saved ratings and sends the rec's tracks along", async () => {
    store.replaceRatings('local', 'artists', loved('rock1', 'rock2', 'rock3'));
    const res = await fetch(`${base}?mode=song&genre=Any`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { coldStart: boolean; rec: { type: string; id: string }; tracks: unknown };
    assert.equal(body.coldStart, false);
    assert.equal(body.rec.type, 'song');
    assert.deepEqual(body.tracks, [{ id: body.rec.id }]);
  });
});
