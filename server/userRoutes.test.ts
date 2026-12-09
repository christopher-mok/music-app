/*
 * Tests for saved preferences (US6): /api/me routes over an in-memory store
 * and a fake catalogue. Run with `npm test`.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { type Catalogue, LIMITS, userRoutes } from './userRoutes';
import { UserStore } from './userStore';
import { DEFAULT_TUNING } from './tuning';

const TRACKS = new Set(['1', '2', '3', '4']);
const ARTISTS = new Set(['a', 'b', 'c']);
const catalogue: Catalogue = {
  missingTracks: (ids) => ids.filter((id) => !TRACKS.has(id)),
  missingArtists: (ids) => ids.filter((id) => !ARTISTS.has(id)),
};

let store: UserStore;
let server: Server;
let base: string;

before(async () => {
  store = new UserStore(':memory:');
  const app = express();
  app.use('/api/me', userRoutes(store, catalogue));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}/api/me`;
});

after(() => {
  server.close();
  store.close();
});

beforeEach(() => store.reset('local'));

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const EMPTY = { exists: false, songElo: {}, artistElo: {}, songScores: {}, artistScores: {}, comps: 0, playlists: [], tuning: DEFAULT_TUNING };

const playlist = (over: Record<string, unknown> = {}) => ({
  id: 'u1', name: 'Mine', desc: 'Made by you', color: '#35607E', ids: ['1', '2'], ...over,
});

describe('GET /api/me', () => {
  test('a new user has nothing saved', async () => {
    const r = await call('GET', '');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, EMPTY);
  });
});

describe('ratings', () => {
  test('saved ratings come back after a "reload"', async () => {
    assert.equal((await call('PUT', '/ratings/songs', { elo: { '1': 1532, '2': 1468 } })).status, 204);
    assert.equal((await call('PUT', '/ratings/artists', { elo: { a: 1600 } })).status, 204);
    const r = await call('GET', '');
    assert.equal(r.body.exists, true);
    assert.deepEqual(r.body.songElo, { '1': 1532, '2': 1468 });
    assert.deepEqual(r.body.artistElo, { a: 1600 });
  });

  test('a later save replaces the earlier one, including removed items', async () => {
    await call('PUT', '/ratings/songs', { elo: { '1': 1500, '2': 1500 } });
    await call('PUT', '/ratings/songs', { elo: { '1': 1516 } });
    assert.deepEqual((await call('GET', '')).body.songElo, { '1': 1516 });
  });

  test('song and artist ratings are kept apart', async () => {
    await call('PUT', '/ratings/artists', { elo: { a: 1600 } });
    await call('PUT', '/ratings/songs', { elo: {} });
    assert.deepEqual((await call('GET', '')).body.artistElo, { a: 1600 });
  });

  for (const [name, path, body] of [
    ['unknown kind', '/ratings/albums', { elo: {} }],
    ['missing elo', '/ratings/songs', {}],
    ['elo is a list', '/ratings/songs', { elo: [1500] }],
    ['non-number rating', '/ratings/songs', { elo: { '1': '1500' } }],
    ['rating below range', '/ratings/songs', { elo: { '1': LIMITS.eloMin - 1 } }],
    ['rating above range', '/ratings/songs', { elo: { '1': LIMITS.eloMax + 1 } }],
    ['unknown track id', '/ratings/songs', { elo: { '999': 1500 } }],
    ['artist id saved as a song', '/ratings/songs', { elo: { a: 1500 } }],
    ['unknown artist id', '/ratings/artists', { elo: { zzz: 1500 } }],
  ] as const) {
    test(`rejects ${name}`, async () => {
      const r = await call('PUT', path, body);
      assert.equal(r.status, 400);
      assert.equal(typeof r.body.error, 'string');
      assert.equal((await call('GET', '')).body.exists, false, 'nothing is saved');
    });
  }

  test('rejects malformed JSON with a JSON error', async () => {
    const r = await call('PUT', '/ratings/songs', '{ not json');
    assert.equal(r.status, 400);
    assert.match(r.body.error, /JSON/);
  });
});

describe('0-10 scores (US2)', () => {
  test('a score is saved and comes back', async () => {
    assert.equal((await call('PUT', '/scores/artists/a', { score: 8 })).status, 204);
    assert.equal((await call('PUT', '/scores/songs/1', { score: 0 })).status, 204);
    const r = await call('GET', '');
    assert.equal(r.body.exists, true);
    assert.deepEqual(r.body.artistScores, { a: 8 });
    assert.deepEqual(r.body.songScores, { '1': 0 });
  });

  test('changing a score replaces the old one', async () => {
    await call('PUT', '/scores/artists/a', { score: 3 });
    await call('PUT', '/scores/artists/a', { score: 10 });
    assert.deepEqual((await call('GET', '')).body.artistScores, { a: 10 });
  });

  test('scores and Elo ratings do not affect each other', async () => {
    await call('PUT', '/ratings/artists', { elo: { a: 1600 } });
    await call('PUT', '/scores/artists/a', { score: 2 });
    await call('PUT', '/ratings/artists', { elo: {} });
    const r = await call('GET', '');
    assert.deepEqual(r.body.artistElo, {});
    assert.deepEqual(r.body.artistScores, { a: 2 });
  });

  test('a score can be cleared', async () => {
    await call('PUT', '/scores/songs/1', { score: 7 });
    assert.equal((await call('DELETE', '/scores/songs/1')).status, 204);
    assert.deepEqual((await call('GET', '')).body.songScores, {});
    assert.equal((await call('DELETE', '/scores/songs/1')).status, 404);
  });

  for (const [name, path, body] of [
    ['below 0', '/scores/artists/a', { score: -1 }],
    ['above 10', '/scores/artists/a', { score: 11 }],
    ['a fraction', '/scores/artists/a', { score: 7.5 }],
    ['a string', '/scores/artists/a', { score: '8' }],
    ['a missing score', '/scores/artists/a', {}],
    ['an unknown artist', '/scores/artists/nope', { score: 5 }],
    ['an unknown song', '/scores/songs/999', { score: 5 }],
    ['an unknown kind', '/scores/albums/a', { score: 5 }],
  ] as const) {
    test(`rejects ${name}`, async () => {
      const r = await call('PUT', path, body);
      assert.equal(r.status, 400);
      assert.equal(typeof r.body.error, 'string');
      assert.equal((await call('GET', '')).body.exists, false, 'nothing is saved');
    });
  }

  test('the database itself refuses out-of-range scores', () => {
    assert.throws(() => store.setScore('local', 'artists', 'a', 11));
  });
});

describe('matchups', () => {
  test('each matchup is counted, and undo removes the latest', async () => {
    assert.equal((await call('POST', '/matchups', { kind: 'songs', winner: '1', loser: '2' })).status, 201);
    await call('POST', '/matchups', { kind: 'artists', winner: 'a', loser: 'b' });
    assert.equal((await call('GET', '')).body.comps, 2);

    assert.equal((await call('DELETE', '/matchups/last')).status, 204);
    assert.equal((await call('GET', '')).body.comps, 1);
    const last = store.db.prepare('SELECT kind, winner, loser FROM matchups').all();
    assert.deepEqual(last.map((r) => ({ ...r })), [{ kind: 'songs', winner: '1', loser: '2' }]);
  });

  test('undo with nothing to undo is a 404', async () => {
    assert.equal((await call('DELETE', '/matchups/last')).status, 404);
  });

  for (const [name, body] of [
    ['same item on both sides', { kind: 'songs', winner: '1', loser: '1' }],
    ['missing loser', { kind: 'songs', winner: '1' }],
    ['unknown kind', { kind: 'albums', winner: '1', loser: '2' }],
    ['unknown id', { kind: 'artists', winner: 'a', loser: 'nope' }],
  ] as const) {
    test(`rejects ${name}`, async () => {
      assert.equal((await call('POST', '/matchups', body)).status, 400);
      assert.equal((await call('GET', '')).body.comps, 0);
    });
  }
});

describe('playlists', () => {
  test('playlists come back in order with their songs in order', async () => {
    const lists = [playlist({ id: 'p2', ids: ['3', '1'] }), playlist({ id: 'u1', name: 'Second', ids: [] })];
    assert.equal((await call('PUT', '/playlists', { playlists: lists })).status, 204);
    assert.deepEqual((await call('GET', '')).body.playlists, lists);
  });

  test('a deleted playlist stays deleted', async () => {
    await call('PUT', '/playlists', { playlists: [playlist({ id: 'p1' }), playlist({ id: 'p2' })] });
    await call('PUT', '/playlists', { playlists: [playlist({ id: 'p2' })] });
    const r = await call('GET', '');
    assert.deepEqual(r.body.playlists.map((p: { id: string }) => p.id), ['p2']);
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM playlist_tracks WHERE playlist_id = 'p1'").get()?.n, 0);
  });

  test('names are trimmed', async () => {
    await call('PUT', '/playlists', { playlists: [playlist({ name: '  Road trip  ' })] });
    assert.equal((await call('GET', '')).body.playlists[0].name, 'Road trip');
  });

  for (const [name, over] of [
    ['empty name', { name: '   ' }],
    ['name too long', { name: 'x'.repeat(LIMITS.name + 1) }],
    ['bad colour', { color: 'red' }],
    ['bad id', { id: 'has space' }],
    ['unknown track', { ids: ['1', '999'] }],
    ['ids not strings', { ids: [1, 2] }],
  ] as const) {
    test(`rejects ${name}`, async () => {
      await call('PUT', '/playlists', { playlists: [playlist()] });
      assert.equal((await call('PUT', '/playlists', { playlists: [playlist(over)] })).status, 400);
      assert.deepEqual((await call('GET', '')).body.playlists, [playlist()], 'previous save is untouched');
    });
  }

  test('rejects duplicate playlist ids', async () => {
    assert.equal((await call('PUT', '/playlists', { playlists: [playlist(), playlist()] })).status, 400);
  });
});

describe('recommender settings', () => {
  const custom = { weights: { listeners: 10, audio: 70, genre: 20, text: 0 }, popularity: -0.25 };

  test('are saved and come back with the rest', async () => {
    assert.equal((await call('PUT', '/tuning', custom)).status, 204);
    assert.deepEqual((await call('GET', '')).body.tuning, custom);
    const again = { weights: { listeners: 25, audio: 25, genre: 25, text: 25 }, popularity: 0.9 };
    assert.equal((await call('PUT', '/tuning', again)).status, 204);
    assert.deepEqual((await call('GET', '')).body.tuning, again);
  });

  for (const [what, body] of [
    ['a missing weight', { weights: { listeners: 10, audio: 10, genre: 10 }, popularity: 0 }],
    ['a weight above 100', { weights: { listeners: 101, audio: 0, genre: 0, text: 0 }, popularity: 0 }],
    ['a negative weight', { weights: { listeners: -1, audio: 0, genre: 0, text: 0 }, popularity: 0 }],
    ['popularity out of range', { ...{ weights: { listeners: 1, audio: 1, genre: 1, text: 1 } }, popularity: 2 }],
    ['a string', { weights: { listeners: '10', audio: 0, genre: 0, text: 0 }, popularity: 0 }],
  ] as const) {
    test(`rejects ${what}`, async () => {
      assert.equal((await call('PUT', '/tuning', body)).status, 400);
      assert.deepEqual((await call('GET', '')).body.tuning, DEFAULT_TUNING);
    });
  }

  test('reset brings back the defaults', async () => {
    await call('PUT', '/tuning', custom);
    await call('DELETE', '');
    assert.deepEqual((await call('GET', '')).body.tuning, DEFAULT_TUNING);
  });
});

describe('reset and users', () => {
  test('DELETE /api/me forgets everything', async () => {
    await call('PUT', '/ratings/songs', { elo: { '1': 1500 } });
    await call('POST', '/matchups', { kind: 'songs', winner: '1', loser: '2' });
    await call('PUT', '/playlists', { playlists: [playlist()] });
    await call('PUT', '/scores/artists/a', { score: 9 });
    assert.equal((await call('DELETE', '')).status, 204);
    assert.deepEqual((await call('GET', '')).body, EMPTY);
  });

  test('one user cannot see another user\'s data', () => {
    store.replaceRatings('someone-else', 'songs', { '1': 1700 });
    store.addMatchup('someone-else', 'songs', '1', '2');
    store.replacePlaylists('someone-else', [playlist()]);
    store.setScore('someone-else', 'artists', 'a', 9);
    const mine = store.getState('local');
    assert.deepEqual(mine, EMPTY);
    assert.equal(store.deleteLastMatchup('local'), false, 'undo does not touch the other user');
    assert.equal(store.getState('someone-else').comps, 1);
  });
});
