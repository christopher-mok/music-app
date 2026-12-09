/*
 * tests for following: accounts, follows, friends' feed and
 * listening activity, over an in-memory store. routes are run with stand-in 
 * for sign-in that reads the user from an `x-user` header.
 */
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { socialRoutes } from './social';
import { UserStore } from './userStore';

let store: UserStore;
beforeEach(() => {
  store = new UserStore(':memory:');
  store.saveProfile('ann', 'Ann');
  store.saveProfile('ben', 'Ben');
  store.saveProfile('cat', 'Cat');
});

describe('accounts', () => {
  test('signing in again keeps one account and updates the name', () => {
    store.saveProfile('ben', 'Benjamin');
    assert.deepEqual(store.people('ann').map((p) => p.name), ['Benjamin', 'Cat']);
  });

  test('you are not in your own list of people', () => {
    assert.deepEqual(store.people('ben').map((p) => p.id), ['ann', 'cat']);
  });

  test('resetting saved data keeps the account and its follows', () => {
    store.follow('ann', 'ben');
    store.replaceRatings('ann', 'songs', { '1': 1500 });
    store.reset('ann');
    assert.equal(store.people('ben').find((p) => p.id === 'ann')?.followsYou, true);
  });
});

describe('follows', () => {
  test('show which way they go', () => {
    store.follow('ann', 'ben');
    assert.deepEqual({ ...store.people('ann')[0] }, { id: 'ben', name: 'Ben', following: true, followsYou: false });
    assert.deepEqual({ ...store.people('ben')[0] }, { id: 'ann', name: 'Ann', following: false, followsYou: true });
  });

  test('following twice is the same as once, and unfollow undoes it', () => {
    assert.equal(store.follow('ann', 'ben'), true);
    assert.equal(store.follow('ann', 'ben'), true);
    store.unfollow('ann', 'ben');
    assert.equal(store.people('ann')[0].following, false);
  });

  test('an unknown person or yourself cannot be followed', () => {
    assert.equal(store.follow('ann', 'nobody'), false);
    assert.equal(store.follow('ann', 'ann'), false);
  });
});

describe('friends feed', () => {
  test('has only what followed people ranked, newest first, with their rating', () => {
    store.follow('ann', 'ben');
    store.replaceRatings('ben', 'songs', { '1': 1600 });
    store.db.prepare("UPDATE ratings SET updated_at = datetime('now', '-1 hour')").run();
    store.replaceRatings('ben', 'artists', { a: 1450 });
    store.replaceRatings('cat', 'songs', { '2': 1700 });
    store.replaceRatings('ann', 'songs', { '3': 1500 });

    const feed = store.friendFeed('ann', 10);
    assert.deepEqual(feed.map((f) => [f.name, f.kind, f.id, f.elo]), [['Ben', 'artists', 'a', 1450], ['Ben', 'songs', '1', 1600]]);
  });

  test('respects the limit', () => {
    store.follow('ann', 'ben');
    store.replaceRatings('ben', 'songs', { '1': 1500, '2': 1500, '3': 1500 });
    assert.equal(store.friendFeed('ann', 2).length, 2);
  });
});

describe('listening activity', () => {
  test('is the last song each followed person played', () => {
    store.follow('ann', 'ben');
    store.follow('ann', 'cat');
    store.addPlay('ben', '1', 30);
    store.db.prepare("UPDATE plays SET played_at = datetime('now', '-2 hours')").run();
    store.addPlay('ben', '2', 30);
    store.addPlay('ann', '9', 30);

    const listening = store.friendListening('ann');
    assert.deepEqual(listening.map((l) => [l.name, l.trackId]), [['Ben', '2']]);
    assert.match(listening[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });
});

describe('ratings of one item', () => {
  test('average the people you follow, and everyone, separately', () => {
    store.follow('ann', 'ben');
    store.replaceRatings('ben', 'artists', { a: 1600 });
    store.replaceRatings('cat', 'artists', { a: 1400 });
    store.replaceRatings('ann', 'artists', { a: 1800 });
    store.replaceRatings('ben', 'songs', { a: 1000 });

    const r = store.ratingsOf('ann', 'artists', 'a');
    assert.deepEqual({ ...r.friends }, { elo: 1600, n: 1 });
    assert.deepEqual({ ...r.everyone }, { elo: 1600, n: 3 });
  });

  test('are null when nobody has rated it', () => {
    assert.deepEqual(store.ratingsOf('ann', 'artists', 'a'), { friends: null, everyone: null });
  });
});

describe('standing', () => {
  test('orders people by how much they have ranked', () => {
    store.replaceRatings('ann', 'songs', { '1': 1500, '2': 1500 });
    store.replaceRatings('ann', 'artists', { a: 1500 });
    store.replaceRatings('ben', 'songs', { '1': 1500 });
    assert.deepEqual({ ...store.standing('ann') }, { position: 1, of: 2 });
    assert.deepEqual({ ...store.standing('ben') }, { position: 2, of: 2 });
  });

  test('someone with nothing ranked comes last', () => {
    store.replaceRatings('ann', 'songs', { '1': 1500 });
    assert.deepEqual({ ...store.standing('cat') }, { position: 2, of: 2 });
  });

  test('the only person is first of one', () => {
    assert.deepEqual({ ...store.standing('ann') }, { position: 1, of: 1 });
  });
});

describe('deleting an account', () => {
  test('removes the account, its data and its follows both ways', () => {
    store.follow('ann', 'ben');
    store.follow('ben', 'ann');
    store.replaceRatings('ann', 'songs', { '1': 1500 });
    store.addPlay('ann', '1', 30);
    store.deleteAccount('ann');

    assert.deepEqual(store.people('ben').map((p) => p.id), ['cat']);
    assert.deepEqual(store.friendFeed('ben', 10), []);
    assert.equal(store.getState('ann').exists, false);
    assert.deepEqual(store.playsSince('ann', 30), []);
  });
});

describe('/api/social', () => {
  let server: Server;
  let base: string;
  const as = (user: string, path = '', method = 'GET') => fetch(base + path, { method, headers: { 'x-user': user } });

  before(async () => {
    const app = express();
    app.use((req, res, next) => {
      res.locals.userId = req.headers['x-user'];
      next();
    });
    // The store is replaced before each test, so look it up per request.
    app.use('/api/social', (req, res, next) => socialRoutes(store)(req, res, next));
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://localhost:${(server.address() as AddressInfo).port}/api/social`;
  });
  after(() => server.close());

  test('follow, read, unfollow', async () => {
    assert.equal((await as('ann', '/follows/ben', 'PUT')).status, 204);
    store.replaceRatings('ben', 'songs', { '1': 1600 });
    store.addPlay('ben', '1', 30);

    const body = await (await as('ann')).json();
    assert.equal(body.people.find((p: { id: string }) => p.id === 'ben').following, true);
    assert.equal(body.feed.length, 1);
    assert.equal(body.listening[0].trackId, '1');

    assert.equal((await as('ann', '/follows/ben', 'DELETE')).status, 204);
    assert.deepEqual((await (await as('ann')).json()).feed, []);
  });

  test('ratings of an item, and an unknown kind', async () => {
    store.replaceRatings('ben', 'artists', { a: 1600 });
    assert.equal((await (await as('ann', '/ratings/artists/a')).json()).everyone.n, 1);
    assert.equal((await as('ann', '/ratings/albums/a')).status, 400);
  });

  test('deleting your account', async () => {
    assert.equal((await as('ann', '/account', 'DELETE')).status, 204);
    assert.equal((await (await as('ben')).json()).people.some((p: { id: string }) => p.id === 'ann'), false);
  });

  test('following someone who does not exist is a 404', async () => {
    assert.equal((await as('ann', '/follows/nobody', 'PUT')).status, 404);
  });
});
