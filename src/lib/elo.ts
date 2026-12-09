import type { Duel, Elo } from '../types';
import { rand } from './util';

/*
 * Beli-style ranking on top of Elo.
 *
 * Every ranked item has one Elo number. The number's band is the item's
 * first-impression bucket (loved / fine / not for me), and an item never
 * leaves its band except by being re-ranked into another bucket.
 *
 * A new item is placed by binary search: it is compared with the middle of
 * its bucket, then the middle of the half it fell into, and so on, so a
 * bucket of n items needs about log2(n) picks. It then takes an Elo halfway
 * between its two new neighbours. "Keep ranking" matchups between two
 * already-placed items are ordinary Elo updates, held inside the band.
 */

export type Bucket = 'loved' | 'fine' | 'no';

interface Band {
  /** Lowest Elo in the bucket (inclusive). */
  min: number;
  /** Top of the bucket; the next bucket starts here. */
  max: number;
  /** The 0-10 scores the bucket spans. */
  lo: number;
  hi: number;
  label: string;
}

/** Best bucket first. */
export const BUCKETS: readonly Bucket[] = ['loved', 'fine', 'no'];

export const BANDS: Record<Bucket, Band> = {
  loved: { min: 1600, max: 2000, lo: 6.7, hi: 10, label: 'Loved it' },
  fine: { min: 1400, max: 1600, lo: 3.4, hi: 6.6, label: 'It was fine' },
  no: { min: 1000, max: 1400, lo: 0, hi: 3.3, label: 'Not for me' },
};

/** How far one "keep ranking" result can move a rating. */
export const K = 16;

export function bucketOf(elo: number): Bucket {
  return elo >= BANDS.loved.min ? 'loved' : elo >= BANDS.fine.min ? 'fine' : 'no';
}

/** 0-10 display score: the item's position inside its bucket's Elo band, mapped onto the bucket's score range. */
export function score(elo: number): string {
  const b = BANDS[bucketOf(elo)];
  const t = Math.min(1, Math.max(0, (elo - b.min) / (b.max - b.min)));
  return (b.lo + t * (b.hi - b.lo)).toFixed(1);
}

/** Lowest and highest score a user can type in by hand. */
export const SCORE_MIN = 0;
export const SCORE_MAX = 10;

/** The bucket whose score range holds `s` (scores between ranges, e.g. 3.35, go to the higher one). */
export function bucketForScore(s: number): Bucket {
  return s > BANDS.fine.hi ? 'loved' : s > BANDS.no.hi ? 'fine' : 'no';
}

/**
 * The Elo that displays as score `s` (to one decimal): the inverse of
 * `score`. A hand-set score is stored as this ordinary Elo, so later
 * matchups move it like any other rating, inside its new bucket.
 */
export function eloForScore(s: number): number {
  const v = Math.round(Math.min(SCORE_MAX, Math.max(SCORE_MIN, s)) * 10) / 10;
  const bucket = bucketForScore(v);
  const b = BANDS[bucket];
  const t = Math.min(1, Math.max(0, (v - b.lo) / (b.hi - b.lo)));
  const elo = b.min + t * (b.max - b.min);
  // The top of a lower band is where the next one starts: stay just under it.
  return bucket === 'loved' ? elo : Math.min(elo, b.max - 0.01);
}

/** Ids in one bucket, best first. */
export function bucketList(elo: Elo, bucket: Bucket, exclude?: string): string[] {
  return Object.keys(elo)
    .filter((id) => id !== exclude && bucketOf(elo[id]) === bucket)
    .sort((x, y) => elo[y] - elo[x]);
}

/* ----------------------------------------------------------------- placement */

/** A binary search in progress: `id` belongs somewhere in list[lo..hi]. */
export interface Placement {
  id: string;
  bucket: Bucket;
  /** The rest of the bucket, best first, fixed when placement starts. */
  list: string[];
  lo: number;
  hi: number;
}

export function startPlacement(elo: Elo, id: string, bucket: Bucket): Placement {
  const list = bucketList(elo, bucket, id);
  return { id, bucket, list, lo: 0, hi: list.length };
}

/** True once the search has narrowed to one slot (`lo`). */
export const placed = (p: Placement) => p.lo >= p.hi;

const mid = (p: Placement) => (p.lo + p.hi) >> 1;

/** The item to compare against next. */
export const opponent = (p: Placement) => p.list[mid(p)];

/** The most picks still needed, counting the one on screen. */
export const picksLeft = (p: Placement) => (placed(p) ? 0 : Math.ceil(Math.log2(p.hi - p.lo + 1)));

/** Narrow the search with the answer to the current comparison. */
export function stepPlacement(p: Placement, won: boolean): Placement {
  return won ? { ...p, hi: mid(p) } : { ...p, lo: mid(p) + 1 };
}

/** "Too close to call": settle right next to the current opponent. */
export function settleHere(p: Placement): Placement {
  const m = mid(p);
  return { ...p, lo: m, hi: m };
}

/** Smallest Elo gap worth splitting; below it the bucket is spread out again. */
const MIN_GAP = 1e-3;

/**
 * Finish a placement: put the item at slot `p.lo`, with an Elo halfway
 * between its neighbours (or between a neighbour and the edge of the band).
 */
export function place(elo: Elo, p: Placement): Elo {
  const band = BANDS[p.bucket];
  const i = p.lo;
  const top = elo[p.list[0]];
  const bottom = elo[p.list[p.list.length - 1]];
  // Ratings saved before bands existed can sit past the outer edges; go past those too.
  const ceiling = top >= band.max ? top + 20 : band.max;
  const floor = bottom < band.min ? bottom - 20 : band.min;
  const above = i > 0 ? elo[p.list[i - 1]] : ceiling;
  const below = i < p.list.length ? elo[p.list[i]] : floor;
  if (above - below >= MIN_GAP) return { ...elo, [p.id]: (above + below) / 2 };

  // No room left between the neighbours: spread the whole bucket evenly, keeping its order.
  const ids = [...p.list.slice(0, i), p.id, ...p.list.slice(i)];
  const next = { ...elo };
  ids.forEach((id, n) => {
    next[id] = band.min + ((band.max - band.min) * (ids.length - n)) / (ids.length + 1);
  });
  return next;
}

/* -------------------------------------------------------------- keep ranking */

/**
 * Elo update for a matchup between two placed items. Each stays inside its
 * own band. Returns a new table and the points the winner was due.
 */
export function applyResult(elo: Elo, win: string, lose: string): { elo: Elo; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (elo[lose] - elo[win]) / 400));
  const delta = Math.max(1, Math.round(K * (1 - expected)));
  const w = BANDS[bucketOf(elo[win])];
  const l = BANDS[bucketOf(elo[lose])];
  return {
    elo: {
      ...elo,
      [win]: Math.max(elo[win], Math.min(w.max - 1, elo[win] + delta)),
      [lose]: Math.min(elo[lose], Math.max(l.min, elo[lose] - delta)),
    },
    delta,
  };
}

/**
 * Choose the next "keep ranking" matchup: two items from the same bucket
 * with close ratings (any two when no bucket has a pair). `avoid` keeps the
 * same opponent from repeating. Needs at least two ranked items.
 */
export function pickPair(elo: Elo, avoid: string | null): Duel {
  const ids = Object.keys(elo);
  const size: Record<Bucket, number> = { loved: 0, fine: 0, no: 0 };
  for (const id of ids) size[bucketOf(elo[id])]++;
  const paired = ids.filter((id) => size[bucketOf(elo[id])] > 1);
  const a = rand(paired.length ? paired : ids);
  const peers = paired.length ? ids.filter((x) => bucketOf(elo[x]) === bucketOf(elo[a])) : ids;
  let pool = peers.filter((x) => x !== a && x !== avoid);
  if (!pool.length) pool = peers.filter((x) => x !== a);
  pool.sort((x, y) => Math.abs(elo[x] - elo[a]) - Math.abs(elo[y] - elo[a]));
  const b = rand(pool.slice(0, 3));
  return Math.random() < 0.5 ? { a, b } : { a: b, b: a };
}
