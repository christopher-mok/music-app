// test for listening sttas. plays table & totals built from it.
// in memory stores & fake catalogue
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { type StatsSource, listeningStats } from './stats';
import { UserStore } from './userStore';

const TRACKS: Record<string, { artistId: string; genre: string | null; country: string | null }> = {
  '1': { artistId: 'a', genre: 'rock', country: 'GB' },
  '2': { artistId: 'a', genre: 'rock', country: 'GB' },
  '3': { artistId: 'b', genre: 'pop', country: null },
};
const src: StatsSource = { track: (id) => TRACKS[id] ?? null };

let store: UserStore;
beforeEach(() => {
  store = new UserStore(':memory:');
});
// sqlite rows no prototype. which deepEqual treats as difference
const plays = (userId: string) => store.playsSince(userId, 30).map((r) => ({ ...r }));

describe('plays', () => {
  test('are totalled per track, per user', () => {
    store.addPlay('u', '1', 30);
    store.addPlay('u', '1', 10);
    store.addPlay('other', '1', 30);
    assert.deepEqual(plays('u'), [{ trackId: '1', seconds: 40, plays: 2 }]);
  });

  test('older than the period are left out', () => {
    store.addPlay('u', '1', 30);
    store.db.prepare("UPDATE plays SET played_at = datetime('now', '-31 days')").run();
    store.addPlay('u', '2', 20);
    assert.deepEqual(plays('u'), [{ trackId: '2', seconds: 20, plays: 1 }]);
  });

  test('are forgotten on reset', () => {
    store.addPlay('u', '1', 30);
    store.reset('u');
    assert.deepEqual(plays('u'), []);
  });
});

describe('listeningStats', () => {
  test('totals the period and ranks artists, genres and countries by time heard', () => {
    const rows = [
      { trackId: '1', seconds: 60, plays: 2 },
      { trackId: '2', seconds: 30, plays: 1 },
      { trackId: '3', seconds: 45, plays: 3 },
    ];
    assert.deepEqual(listeningStats(rows, src, 30), {
      days: 30,
      seconds: 135,
      plays: 6,
      songs: 3,
      artists: 2,
      topArtists: [{ key: 'a', seconds: 90 }, { key: 'b', seconds: 45 }],
      topGenres: [{ key: 'rock', seconds: 90 }, { key: 'pop', seconds: 45 }],
      topCountries: [{ key: 'GB', seconds: 90 }],
    });
  });

  test('skips tracks the catalogue does not know', () => {
    const s = listeningStats([{ trackId: 'gone', seconds: 30, plays: 1 }], src, 7);
    assert.deepEqual([s.seconds, s.plays, s.songs, s.artists], [0, 0, 0, 0]);
  });

  test('is empty with no plays', () => {
    assert.deepEqual(listeningStats([], src, 30).topArtists, []);
  });
});

describe('activity', () => {
  test('lists the most recently changed ratings first, and unchanged ones keep their time', () => {
    store.replaceRatings('u', 'songs', { '1': 1500, '2': 1600 });
    store.db.prepare("UPDATE ratings SET updated_at = datetime('now', '-1 day')").run();
    store.replaceRatings('u', 'songs', { '1': 1500, '2': 1650, '3': 1400 });
    const feed = store.recentRatings('u', 10);
    assert.deepEqual(feed.map((a) => a.id).sort(), ['1', '2', '3']);
    assert.equal(feed.at(-1)!.id, '1');
    assert.match(feed[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });

  test('drops ratings that were removed', () => {
    store.replaceRatings('u', 'artists', { a: 1500, b: 1600 });
    store.replaceRatings('u', 'artists', { b: 1600 });
    assert.deepEqual(store.recentRatings('u', 10).map((a) => a.id), ['b']);
  });
});
