/*
 * Tests for the Beli-style ranking maths in src/lib/elo.ts. They live here
 * because `npm test` runs server/*.test.ts and src/ is type-checked without
 * Node's types.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  BANDS,
  type Bucket,
  applyResult,
  bucketList,
  bucketOf,
  opponent,
  pickPair,
  picksLeft,
  place,
  placed,
  score,
  settleHere,
  startPlacement,
  stepPlacement,
} from '../src/lib/elo';

type Elo = Record<string, number>;

/** Place `id` in `bucket`, answering each comparison with `prefers(id, opponent)`. Returns the table and the pick count. */
function rank(elo: Elo, id: string, bucket: Bucket, prefers: (opp: string) => boolean) {
  let p = startPlacement(elo, id, bucket);
  let picks = 0;
  while (!placed(p)) {
    p = stepPlacement(p, prefers(opponent(p)));
    picks++;
  }
  return { elo: place(elo, p), picks };
}

describe('buckets and scores', () => {
  test('each band maps onto its score range', () => {
    assert.equal(score(BANDS.no.min), '0.0');
    assert.equal(score(1399.99), '3.3');
    assert.equal(score(BANDS.fine.min), '3.4');
    assert.equal(score(1599.99), '6.6');
    assert.equal(score(BANDS.loved.min), '6.7');
    assert.equal(score(BANDS.loved.max), '10.0');
  });

  test('ratings from before bands existed still get a bucket and a 0-10 score', () => {
    assert.equal(bucketOf(1650), 'loved');
    assert.equal(bucketOf(1500), 'fine');
    assert.equal(bucketOf(1350), 'no');
    assert.equal(score(2400), '10.0');
    assert.equal(score(600), '0.0');
  });
});

describe('placement', () => {
  test('the first item in a bucket needs no comparisons and lands mid-band', () => {
    const r = rank({}, 'x', 'loved', () => true);
    assert.equal(r.picks, 0);
    assert.equal(r.elo.x, 1800);
  });

  test('binary search reproduces a known order in about log2(n) picks', () => {
    // True preference: lower number is better.
    const truth = Array.from({ length: 40 }, (_, i) => String(i));
    const shuffled = [...truth].sort((a, b) => ((Number(a) * 17) % 40) - ((Number(b) * 17) % 40));
    let elo: Elo = {};
    for (const id of shuffled) {
      const r = rank(elo, id, 'fine', (opp) => Number(id) < Number(opp));
      assert.ok(r.picks <= Math.ceil(Math.log2(Object.keys(elo).length + 1)), `${r.picks} picks`);
      elo = r.elo;
    }
    assert.deepEqual(bucketList(elo, 'fine'), truth);
    for (const id of truth) assert.equal(bucketOf(elo[id]), 'fine');
  });

  test('picksLeft counts the comparisons still needed', () => {
    const elo: Elo = { a: 1900, b: 1800, c: 1700 };
    let p = startPlacement(elo, 'x', 'loved');
    assert.equal(picksLeft(p), 2);
    p = stepPlacement(p, true);
    assert.equal(picksLeft(p), 1);
    p = stepPlacement(p, true);
    assert.equal(picksLeft(p), 0);
  });

  test('other buckets are never compared against or moved', () => {
    const elo: Elo = { hi: 1900, mid: 1500, low: 1200 };
    const p = startPlacement(elo, 'x', 'fine');
    assert.deepEqual(p.list, ['mid']);
    const out = place(elo, stepPlacement(p, true));
    assert.ok(out.x > 1500 && out.x < 1600);
    assert.deepEqual({ ...out, x: undefined }, { ...elo, x: undefined });
  });

  test('re-ranking leaves the item itself out of the comparisons', () => {
    const elo: Elo = { a: 1900, x: 1800, b: 1700 };
    const r = rank(elo, 'x', 'loved', () => false);
    assert.deepEqual(bucketList(r.elo, 'loved'), ['a', 'b', 'x']);
    assert.equal(r.picks, 1);
  });

  test('"too close" settles next to the current opponent', () => {
    const elo: Elo = { a: 1900, b: 1800, c: 1700 };
    const p = settleHere(startPlacement(elo, 'x', 'loved'));
    assert.ok(placed(p));
    assert.deepEqual(bucketList(place(elo, p), 'loved'), ['a', 'x', 'b', 'c']);
  });

  test('always winning never pushes an item out of its bucket', () => {
    let elo: Elo = {};
    for (let i = 0; i < 80; i++) elo = rank(elo, `t${i}`, 'fine', () => true).elo;
    const list = bucketList(elo, 'fine');
    assert.equal(list.length, 80);
    assert.equal(list[0], 't79');
    assert.equal(new Set(Object.values(elo)).size, 80);
  });

  test('ratings past the band edge are still ranked around', () => {
    const top = rank({ old: 2100 }, 'x', 'loved', () => true).elo;
    assert.ok(top.x > 2100);
    const bottom = rank({ old: 900 }, 'x', 'no', () => false).elo;
    assert.ok(bottom.x < 900);
  });
});

describe('keep ranking', () => {
  test('the winner gains, the loser drops, and an upset moves more', () => {
    const elo: Elo = { a: 1700, b: 1900 };
    const fav = applyResult(elo, 'b', 'a');
    const upset = applyResult(elo, 'a', 'b');
    assert.ok(fav.elo.b > 1900 && fav.elo.a < 1700);
    assert.ok(upset.delta > fav.delta);
  });

  test('matchups cannot move an item out of its bucket', () => {
    let elo: Elo = { a: 1598, b: 1402, c: 1601 };
    for (let i = 0; i < 50; i++) elo = applyResult(elo, 'a', 'b').elo;
    for (let i = 0; i < 50; i++) elo = applyResult(elo, 'a', 'c').elo;
    assert.equal(bucketOf(elo.a), 'fine');
    assert.equal(bucketOf(elo.b), 'fine');
    assert.equal(bucketOf(elo.c), 'loved');
  });

  test('pairs come from the same bucket when one has two items', () => {
    const elo: Elo = { a: 1900, b: 1500, c: 1450, d: 1200 };
    for (let i = 0; i < 30; i++) {
      const d = pickPair(elo, null);
      assert.deepEqual([d.a, d.b].sort(), ['b', 'c']);
    }
  });

  test('falls back to any pair when every bucket has one item', () => {
    const d = pickPair({ a: 1900, b: 1500 }, null);
    assert.deepEqual([d.a, d.b].sort(), ['a', 'b']);
  });
});
