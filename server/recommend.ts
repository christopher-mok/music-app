/*
 * Recommendations (US4) and their explanations (US5).
 *
 * 1. Seeds: the artists the user rated, plus the artists of songs they rated,
 *    weighted by Elo: (elo - 1500) / 500, clamped to [-1, 1]. Loved pulls,
 *    "not for me" pushes away.
 * 2. Candidates: each seed's similar artists under four signals. Raw scores
 *    only compare within one signal, so each neighbour list is normalised by
 *    rank, then weighted by SIGNAL_WEIGHT and the seed's weight.
 * 3. Every candidate keeps the contributions that make up its score; the
 *    explanation is built from its largest ones, so it says what actually
 *    ranked it, and `Breakdown` lists all of them.
 *
 * The signal weights and the popularity penalty are the user's own settings
 * (`Tuning`, see tuning.ts); the defaults reproduce the original fixed ones.
 *
 * The data comes in through `SimSource`, so tests can use a small fake
 * catalogue. `recommendRoutes` serves it as GET /api/recommendations.
 */
import { type Request, type Response, Router } from 'express';
import type { UserState, UserStore } from './userStore';
import { currentUser } from './userRoutes';
import { DEFAULT_TUNING, SIGNALS, type Signal, type Tuning, shares, tuningFromQuery } from './tuning';

export type { Signal, Tuning };

/** What the recommender reads from the catalogue. */
export interface SimSource {
  /** Catalogue artists most similar to `mbid` under one signal, best first. */
  similar(mbid: string, signal: Signal, limit: number): { mbid: string; score: number }[];
  /** Raw similarity of two artists under each signal (null where unknown). Only compare within one signal. */
  pairScores(a: string, b: string): Record<Signal, number | null>;
  /** Genres two artists share, for explanations. */
  sharedGenres(a: string, b: string): string[];
  /** Null for unknown artists. `popularity` is a percentile from 0 to 1. */
  artist(mbid: string): { name: string; genres: string[]; popularity: number | null } | null;
  /** The artist's track ids that have a preview. */
  playableTracks(mbid: string): string[];
  artistOfTrack(trackId: string): string | null;
  /** Playable track ids by popular artists, optionally in one genre. For cold start. */
  popularTracks(genre: string | null, limit: number): string[];
}

/** Explanation data shown with a recommendation (US5). */
export interface Why {
  seeds: { id: string; name: string; signal: Signal; amount: number }[];
  sharedGenres: string[];
  /**
   * Sum of the candidate's positive contributions, so each seed's share is
   * amount / total. Leaves out negative (disliked-artist) contributions and the
   * popularity and prompt adjustments, so it is not the candidate's final score.
   */
  total: number;
  /** Prompt words this candidate matched. */
  matched: string[];
  /** For each seed: where it came from and how many rated songs contributed. */
  seedsOrigin: Record<string, { via: 'artist' | 'songs'; songCount?: number }>;
  /** Every part of the score, from the seeds to the final number. */
  breakdown: Breakdown;
}

/** One seed artist's part of a candidate's score, split by signal. */
export interface SeedPart {
  id: string;
  name: string;
  via: 'artist' | 'songs' | null;
  parts: Partial<Record<Signal, number>>;
  total: number;
}

/**
 * The whole score of a candidate, as a waterfall:
 * sum(seeds) + others.total + sum(negative) = base;
 * base * popularityFactor * promptFactor = score.
 */
export interface Breakdown {
  /** The largest pulls from liked artists, best first (at most BREAKDOWN_SEEDS). */
  seeds: SeedPart[];
  /** The remaining liked artists, folded together. */
  others: { count: number; parts: Partial<Record<Signal, number>>; total: number };
  /** Pushes away from disliked artists (totals are negative). */
  negative: SeedPart[];
  base: number;
  /** The candidate's popularity percentile, 0-1, or null when unknown. */
  popularity: number | null;
  popularityFactor: number;
  promptFactor: number;
  score: number;
  /** The signal shares the score was computed with. */
  weights: Record<Signal, number>;
}

/** Seed info with origin tracking for transparent UI explanations. */
export interface SeedInfo {
  weight: number;
  via: 'artist' | 'songs';
  songCount?: number;
}

export type SeedSource = Map<string, SeedInfo>;

export type Rec =
  | { type: 'song'; id: string; reason: string; why?: Why; coldStart?: boolean }
  | {
      type: 'pl';
      name: string;
      note: string;
      ids: string[];
      prompt: string;
      saved: boolean;
      why?: Why;
      /** Track id -> why that song was picked. */
      whys?: Record<string, Why>;
      coldStart?: boolean;
    };

export interface Contribution {
  seed: string;
  signal: Signal;
  amount: number;
}

export interface Candidate {
  mbid: string;
  score: number;
  contributions: Contribution[];
  /** Prompt words this artist matched. */
  matched: string[];
  /** Sum of contributions, before the popularity and prompt factors. */
  base: number;
  popularity: number | null;
  popularityFactor: number;
  promptFactor: number;
}

export interface Options {
  genre?: string | null;
  prompt?: string;
  /** Track ids not to return, e.g. the last pick. */
  exclude?: string[];
  /** Signal weights and popularity penalty. Defaults to the user's saved settings, then DEFAULT_TUNING. */
  tuning?: Tuning;
  /** For tests. Defaults to Math.random. */
  random?: () => number;
}

export interface Result {
  rec: Rec;
  /** True when there were too few ratings to personalise. */
  coldStart: boolean;
}

/* ------------------------------------------------------------------ tuning */

/** The default share of each signal (0.4, 0.3, 0.2, 0.1). Users can change theirs. */
export const SIGNAL_WEIGHT: Record<Signal, number> = shares(DEFAULT_TUNING.weights);
/** Neighbours fetched per seed and signal. */
const NEIGHBOURS = 30;
const MAX_POSITIVE_SEEDS = 15;
const MAX_NEGATIVE_SEEDS = 5;
/** Below this many liked seeds, recommendations are popular picks instead. */
export const MIN_LIKED_SEEDS = 3;
/** A candidate matching every prompt word gets this much extra (as a share of its score). */
const PROMPT_BOOST = 0.5;
/** Song picks are drawn from this many top candidates. */
const SONG_POOL = 10;
/** Playlists are drawn from this many top candidates. */
const PLAYLIST_POOL = 20;
/** Candidates a feed page draws from. */
const FEED_POOL = 30;
/** Songs in one feed page. */
export const FEED_PAGE = 8;
/** How many popular songs a cold-start feed page looks through. */
const FEED_POPULAR = 200;
export const PLAYLIST_LENGTH = 8;
const PER_ARTIST = 2;
/** Seeds shown one by one in a breakdown; the rest are folded into "others". */
export const BREAKDOWN_SEEDS = 6;

/* ------------------------------------------------------------------- seeds */

const weightOf = (elo: number) => Math.max(-1, Math.min(1, (elo - 1500) / 500));

/**
 * Weighted seed artists. An artist rated directly uses that rating; otherwise
 * the average over its rated songs, so one heavily rated artist does not
 * drown out the rest.
 */
export function seedsOf(state: UserState, src: SimSource): Map<string, number> {
  return new Map([...seedSourceOf(state, src)].map(([id, info]) => [id, info.weight]));
}

/**
 * Returns seed info with origin tracking: whether the seed came from a direct
 * artist rating (`via: 'artist'`) or from an average over rated songs
 * (`via: 'songs', songCount`). Used by `whyOf` for transparent explanations.
 */
export function seedSourceOf(state: UserState, src: SimSource): SeedSource {
  const sorted = [...allSeedsOf(state, src)].filter(([, info]) => info.weight !== 0).sort((x, y) => Math.abs(y[1].weight) - Math.abs(x[1].weight));
  const pos = sorted.filter(([, info]) => info.weight > 0).slice(0, MAX_POSITIVE_SEEDS);
  const neg = sorted.filter(([, info]) => info.weight < 0).slice(0, MAX_NEGATIVE_SEEDS);
  return new Map([...pos, ...neg]);
}

/** Every rated artist with its weight and origin, uncapped (seedSourceOf keeps the strongest). */
export function allSeedsOf(state: UserState, src: SimSource): SeedSource {
  const fromSongs = new Map<string, number[]>();
  for (const [trackId, elo] of Object.entries(state.songElo)) {
    const a = src.artistOfTrack(trackId);
    if (a) fromSongs.set(a, [...(fromSongs.get(a) ?? []), weightOf(elo)]);
  }
  const all = new Map<string, SeedInfo>();
  for (const [a, ws] of fromSongs) {
    all.set(a, { weight: ws.reduce((s, w) => s + w, 0) / ws.length, via: 'songs', songCount: ws.length });
  }
  // Direct artist ratings override song-based ones.
  for (const [a, elo] of Object.entries(state.artistElo)) {
    all.set(a, { weight: weightOf(elo), via: 'artist' });
  }
  return all;
}

/* ---------------------------------------------------------------- ranking */

const STOP = new Set([
  'the', 'and', 'for', 'with', 'songs', 'song', 'music', 'playlist', 'some', 'that', 'like', 'feel', 'feels',
  'vibe', 'vibes', 'something', 'from', 'after', 'while', 'when', 'into', 'long', 'home', 'want', 'make', 'give',
]);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/r&b/g, 'rnb')
    .replace(/hip-hop|hip hop/g, 'hiphop')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** The prompt words an artist's name or genres match. */
function promptMatches(a: { name: string; genres: string[] }, toks: string[]): string[] {
  const words = [
    ...a.genres.flatMap((g) => tokens(g.replace(/[\s-]+/g, ' ')).concat(tokens(g.replace(/[\s-]+/g, '')))),
    ...tokens(a.name),
  ];
  return toks.filter((k) => words.some((w) => w.startsWith(k) || k.startsWith(w)));
}

/** Every candidate artist with a positive score, best first. Seed artists are never candidates. */
export function rank(seeds: Map<string, number>, src: SimSource, opts: Options = {}): Candidate[] {
  const tuning = opts.tuning ?? DEFAULT_TUNING;
  const share = shares(tuning.weights);
  const contribs = new Map<string, Contribution[]>();
  for (const [seed, weight] of seeds) {
    for (const signal of SIGNALS) {
      if (share[signal] === 0) continue;
      const list = src.similar(seed, signal, NEIGHBOURS);
      list.forEach((n, r) => {
        if (seeds.has(n.mbid)) return;
        const amount = weight * share[signal] * (1 - r / NEIGHBOURS);
        contribs.set(n.mbid, [...(contribs.get(n.mbid) ?? []), { seed, signal, amount }]);
      });
    }
  }

  const genre = opts.genre?.toLowerCase() || null;
  const toks = tokens(opts.prompt ?? '');
  const out: Candidate[] = [];
  for (const [mbid, contributions] of contribs) {
    const a = src.artist(mbid);
    if (!a) continue;
    if (genre && !a.genres.some((g) => g.toLowerCase() === genre)) continue;
    const base = contributions.reduce((s, c) => s + c.amount, 0);
    if (base <= 0) continue;
    const popularityFactor = 1 - tuning.popularity * (a.popularity ?? 0);
    const matched = toks.length ? promptMatches(a, toks) : [];
    const promptFactor = 1 + (PROMPT_BOOST * matched.length) / Math.max(1, toks.length);
    const score = base * popularityFactor * promptFactor;
    contributions.sort((x, y) => y.amount - x.amount);
    out.push({ mbid, score, contributions, matched, base, popularity: a.popularity, popularityFactor, promptFactor });
  }
  return out.sort((x, y) => y.score - x.score);
}

/* ------------------------------------------------------------ explanations */

const name = (src: SimSource, mbid: string) => src.artist(mbid)?.name ?? 'an artist you rated';

function phrase(signal: Signal, seed: string, cand: string): string {
  switch (signal) {
    case 'listeners': return `people who listen to ${seed} also listen to ${cand}`;
    case 'audio': return `${cand} sounds like ${seed}`;
    case 'genre': return `${cand} has the same genres as ${seed}`;
    case 'text': return `${cand} is described a lot like ${seed}`;
  }
}

/**
 * The structured explanation: the candidate's two largest positive
 * contributions, plus the total raw score, matched prompt words, and
 * each seed's origin (direct artist rating vs. average over songs).
 */
export function whyOf(c: Candidate, src: SimSource, tuning: Tuning = DEFAULT_TUNING, seedSrc?: SeedSource): Why {
  const top = c.contributions.filter((x) => x.amount > 0).slice(0, 2);
  const total = c.contributions.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0);
  return {
    seeds: top.map((x) => ({ id: x.seed, name: name(src, x.seed), signal: x.signal, amount: x.amount })),
    sharedGenres: top.length ? src.sharedGenres(top[0].seed, c.mbid).slice(0, 3) : [],
    total,
    matched: c.matched,
    seedsOrigin: {},
    breakdown: breakdownOf(c, src, tuning, seedSrc),
  };
}

/** Every contribution to a candidate's score, grouped by seed, plus the factors applied after. */
export function breakdownOf(c: Candidate, src: SimSource, tuning: Tuning = DEFAULT_TUNING, seedSrc?: SeedSource): Breakdown {
  const bySeed = new Map<string, SeedPart>();
  for (const x of c.contributions) {
    let p = bySeed.get(x.seed);
    if (!p) {
      p = { id: x.seed, name: name(src, x.seed), via: seedSrc?.get(x.seed)?.via ?? null, parts: {}, total: 0 };
      bySeed.set(x.seed, p);
    }
    p.parts[x.signal] = (p.parts[x.signal] ?? 0) + x.amount;
    p.total += x.amount;
  }
  const all = [...bySeed.values()];
  const pos = all.filter((p) => p.total > 0).sort((x, y) => y.total - x.total);
  const negative = all.filter((p) => p.total < 0).sort((x, y) => x.total - y.total);
  const rest = pos.slice(BREAKDOWN_SEEDS);
  const others = { count: rest.length, parts: {} as Partial<Record<Signal, number>>, total: 0 };
  for (const p of rest) {
    for (const [k, v] of Object.entries(p.parts) as [Signal, number][]) others.parts[k] = (others.parts[k] ?? 0) + v;
    others.total += p.total;
  }
  return {
    seeds: pos.slice(0, BREAKDOWN_SEEDS),
    others,
    negative,
    base: c.base,
    popularity: c.popularity,
    popularityFactor: c.popularityFactor,
    promptFactor: c.promptFactor,
    score: c.score,
    weights: shares(tuning.weights),
  };
}

/** Augments `why` with seed origin info from `seedSrc`. */
export function whyOfWithSeedSrc(c: Candidate, src: SimSource, seedSrc: SeedSource, tuning: Tuning = DEFAULT_TUNING): Why {
  const base = whyOf(c, src, tuning, seedSrc);
  const origins: Record<string, { via: 'artist' | 'songs'; songCount?: number }> = {};
  for (const s of base.seeds) {
    const info = seedSrc.get(s.id);
    if (info) origins[s.id] = { via: info.via, songCount: info.songCount };
  }
  return { ...base, seedsOrigin: origins };
}

export function reasonOf(c: Candidate, why: Why, src: SimSource): string {
  const cand = name(src, c.mbid);
  const parts = why.seeds.map((s) => phrase(s.signal, s.name, cand));
  let text = parts.length ? `${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}` : `Close to artists you rated`;
  if (parts[1]) text += `, and ${parts[1]}`;
  text += '.';
  if (why.sharedGenres.length) text += ` Both are ${why.sharedGenres.join(', ')}.`;
  if (c.matched.length) text += ` Matches “${c.matched.join('”, “')}”.`;
  return text;
}

/* --------------------------------------------------------------- selection */

/** Picks an index with probability proportional to `weights`. */
function weightedIndex(weights: number[], random: () => number): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** The candidate's playable tracks that the user has not rated and that are not excluded. */
function freshTracks(c: Candidate, src: SimSource, skip: Set<string>): string[] {
  return src.playableTracks(c.mbid).filter((id) => !skip.has(id));
}

function coldReason(genre: string | null, few: boolean): string {
  const where = genre ? ` in ${genre}` : '';
  return few
    ? `You haven't rated enough yet, so this is a popular pick${where}. Rank a few artists and this gets personal.`
    : `Nothing close to your ratings${where}, so this is a popular pick.`;
}

function popularSong(src: SimSource, genre: string | null, skip: Set<string>, random: () => number, few: boolean): Result | null {
  const ids = src.popularTracks(genre, 50).filter((id) => !skip.has(id));
  if (!ids.length) return null;
  return { rec: { type: 'song', id: ids[Math.floor(random() * ids.length)], reason: coldReason(genre, few) }, coldStart: true };
}

function setup(state: UserState, src: SimSource, opts: Options) {
  const tuning = opts.tuning ?? state.tuning ?? DEFAULT_TUNING;
  const seedSrc = seedSourceOf(state, src);
  const seeds = new Map([...seedSrc].map(([id, info]) => [id, info.weight]));
  const liked = [...seeds.values()].filter((w) => w > 0).length;
  const few = liked < MIN_LIKED_SEEDS;
  const skip = new Set([...Object.keys(state.songElo), ...(opts.exclude ?? [])]);
  const cands = few ? [] : rank(seeds, src, { ...opts, tuning }).filter((c) => freshTracks(c, src, skip).length);
  return { few, skip, cands, genre: opts.genre?.toLowerCase() || null, random: opts.random ?? Math.random, seedSrc, tuning };
}

/** A candidate as the live preview shows it. */
export interface PreviewItem {
  id: string;
  name: string;
  genres: string[];
  score: number;
  /** How much of the candidate's positive score each signal gave. */
  bySignal: Partial<Record<Signal, number>>;
}

/**
 * The top candidates under draft settings, with no random draw, so the
 * preview stays still while a slider moves. Empty on a cold start.
 */
export function previewTop(state: UserState, src: SimSource, tuning: Tuning, n = 5): { coldStart: boolean; top: PreviewItem[] } {
  const { few, cands } = setup(state, src, { tuning });
  return {
    coldStart: few,
    top: cands.slice(0, n).map((c) => {
      const bySignal: Partial<Record<Signal, number>> = {};
      for (const x of c.contributions) if (x.amount > 0) bySignal[x.signal] = (bySignal[x.signal] ?? 0) + x.amount;
      const a = src.artist(c.mbid);
      return { id: c.mbid, name: a?.name ?? c.mbid, genres: a?.genres.slice(0, 2) ?? [], score: c.score, bySignal };
    }),
  };
}

type SongRec = Extract<Rec, { type: 'song' }>;

/** A feed page: songs, and whether the feed has run out. */
export interface FeedPage {
  items: SongRec[];
  /** True when nothing is left that is not already in the feed. */
  done: boolean;
}

/**
 * The next page of the endless song feed. `exclude` is every song already in
 * the feed. Each page has one song per artist, drawn by score from the top
 * candidates; an artist's chance is divided by 1 + the number of its songs
 * already in the feed, so the feed keeps moving instead of circling the top
 * match. When no candidate is left (cold start, a narrow genre, or the feed
 * has used them up) it carries on with popular songs, marked `coldStart`.
 */
export function recommendFeed(state: UserState, src: SimSource, opts: Options & { n?: number } = {}): FeedPage {
  const n = opts.n ?? FEED_PAGE;
  const { few, skip, cands, genre, random, seedSrc, tuning } = setup(state, src, opts);

  if (!cands.length) {
    const reason = coldReason(genre, few);
    // Leave out rated artists, as the personal picks do, so a disliked artist never turns up.
    const rated = new Set(allSeedsOf(state, src).keys());
    const ids = src.popularTracks(genre, FEED_POPULAR).filter((id) => !skip.has(id) && !rated.has(src.artistOfTrack(id) ?? ''));
    const picked: string[] = [];
    while (picked.length < n && ids.length) picked.push(ids.splice(Math.floor(random() * ids.length), 1)[0]);
    return { items: picked.map((id) => ({ type: 'song', id, reason, coldStart: true })), done: !picked.length };
  }

  const seen = new Map<string, number>();
  for (const id of opts.exclude ?? []) {
    const a = src.artistOfTrack(id);
    if (a) seen.set(a, (seen.get(a) ?? 0) + 1);
  }
  const pool = cands.slice(0, FEED_POOL);
  const weights = pool.map((c) => c.score / (1 + (seen.get(c.mbid) ?? 0)));
  const items: SongRec[] = [];
  while (items.length < n && pool.length) {
    const i = weightedIndex(weights, random);
    const [c] = pool.splice(i, 1);
    weights.splice(i, 1);
    const tracks = freshTracks(c, src, skip);
    const why = whyOfWithSeedSrc(c, src, seedSrc, tuning);
    items.push({ type: 'song', id: tracks[Math.floor(random() * tracks.length)], reason: reasonOf(c, why, src), why });
  }
  return { items, done: false };
}

/** A recommended artist, as Home's discover grid shows it. */
export interface ArtistPick {
  id: string;
  /** Names of the rated artists that pulled it in most, biggest first (at most two). */
  because: string[];
  /** A few of its playable songs the user has not rated, so it can be played straight away. */
  tracks: string[];
}

const ARTIST_PICK_TRACKS = 3;

/**
 * The top recommended artists under the user's saved settings, best first,
 * with no random draw so the grid stays put between visits. Artists the user
 * rated are left out. Empty on a cold start.
 */
export function recommendArtists(state: UserState, src: SimSource, n = 8): { coldStart: boolean; picks: ArtistPick[] } {
  const { few, skip, cands } = setup(state, src, {});
  const picks = cands
    .filter((c) => !(c.mbid in state.artistElo))
    .slice(0, n)
    .map((c) => {
      const bySeed = new Map<string, number>();
      for (const x of c.contributions) bySeed.set(x.seed, (bySeed.get(x.seed) ?? 0) + x.amount);
      const because = [...bySeed]
        .filter(([, v]) => v > 0)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 2)
        .map(([id]) => name(src, id));
      return { id: c.mbid, because, tracks: freshTracks(c, src, skip).slice(0, ARTIST_PICK_TRACKS) };
    });
  return { coldStart: few, picks };
}

/** One song from a weighted draw among the top candidates. Null if nothing is playable. */
export function recommendSong(state: UserState, src: SimSource, opts: Options = {}): Result | null {
  const { few, skip, cands, genre, random, seedSrc, tuning } = setup(state, src, opts);
  if (!cands.length) return popularSong(src, genre, skip, random, few);

  const pool = cands.slice(0, SONG_POOL);
  const c = pool[weightedIndex(pool.map((p) => p.score), random)];
  const tracks = freshTracks(c, src, skip);
  const why = whyOfWithSeedSrc(c, src, seedSrc, tuning);
  return {
    rec: { type: 'song', id: tracks[Math.floor(random() * tracks.length)], reason: reasonOf(c, why, src), why },
    coldStart: false,
  };
}

/**
 * Up to PLAYLIST_LENGTH songs, at most PER_ARTIST per artist. Artists are
 * drawn by weight from the top candidates, so lower ones get in sometimes.
 */
export function recommendPlaylist(state: UserState, src: SimSource, opts: Options = {}): Result | null {
  const { few, skip, cands, genre, random, seedSrc, tuning } = setup(state, src, opts);
  const prompt = (opts.prompt ?? '').trim();

  if (!cands.length) {
    const ids = src.popularTracks(genre, 50).filter((id) => !skip.has(id));
    const picks: string[] = [];
    while (picks.length < PLAYLIST_LENGTH && ids.length) picks.push(ids.splice(Math.floor(random() * ids.length), 1)[0]);
    if (!picks.length) return null;
    return { rec: { type: 'pl', name: 'Popular mix', note: coldReason(genre, few), ids: picks, prompt, saved: false }, coldStart: true };
  }

  // Draw the artist order by weight, then take one song each, then a second.
  const pool = cands.slice(0, PLAYLIST_POOL);
  const order: Candidate[] = [];
  while (pool.length) order.push(pool.splice(weightedIndex(pool.map((p) => p.score), random), 1)[0]);
  const tracks = new Map(order.map((c) => [c.mbid, freshTracks(c, src, skip)]));
  const ids: string[] = [];
  for (let round = 0; round < PER_ARTIST && ids.length < PLAYLIST_LENGTH; round++) {
    for (const c of order) {
      const t = tracks.get(c.mbid)![round];
      if (t && ids.length < PLAYLIST_LENGTH) ids.push(t);
    }
  }

  // Pre-compute per-track whys from their candidate mbid → track map.
  const mbidToTracks = new Map<string, string[]>();
  for (const c of order) {
    const t = tracks.get(c.mbid) ?? [];
    const shared = t.filter((id) => ids.includes(id));
    if (shared.length) mbidToTracks.set(c.mbid, shared);
  }

  const seedNames = [...new Set(order.slice(0, 4).flatMap((c) => whyOf(c, src).seeds.map((s) => s.name)))].slice(0, 3);
  const matched = prompt ? order.filter((c) => c.matched.length && mbidToTracks.has(c.mbid)).length : 0;
  let note = `Built from artists like ${seedNames.join(', ')}.`;
  if (prompt) note += matched ? ` ${matched} of the artists match your prompt.` : ' Nothing matched your prompt closely.';
  const top = order[0];

  // Build per-track explanations: { trackId: Why }.
  const whys: Record<string, Why> = {};
  for (const [mbid, trackIds] of mbidToTracks) {
    const why = whyOfWithSeedSrc(order.find((c) => c.mbid === mbid)!, src, seedSrc, tuning);
    for (const tid of trackIds) {
      whys[tid] = why;
    }
  }

  return {
    rec: {
      type: 'pl',
      name: prompt ? (prompt.charAt(0).toUpperCase() + prompt.slice(1)).slice(0, 40) : 'For you',
      note,
      ids,
      prompt,
      saved: false,
      why: whyOfWithSeedSrc(top, src, seedSrc, tuning),
      whys,
    },
    coldStart: false,
  };
}

/* ------------------------------------------------------------------- route */

/**
 * GET /preview ?listeners=&audio=&genre=&text=&popularity=
 * Responds with { coldStart, top }: the top 5 artists under those draft
 * settings, for the live preview while the user tunes.
 *
 * GET /feed ?genre=&prompt=&exclude=&n=
 * Responds with { items, done, artists, tracks }: the next page of the song
 * feed (default 8 songs, at most 20). `exclude` takes up to 500 ids.
 *
 * GET /artists ?n=
 * Responds with { coldStart, picks, artists, tracks }: the top n (default 8,
 * at most 24) recommended artists for Home, with their songs' catalogue data.
 *
 * GET / ?mode=song|playlist&genre=&prompt=&exclude=
 * Responds with { rec, coldStart, artists, tracks }: the tracks and artists
 * the rec refers to come along, as in the other catalogue routes.
 */
export function recommendRoutes(store: UserStore, src: SimSource, bundle: (trackIds: string[]) => object): Router {
  const router = Router();
  router.get('/preview', (req: Request, res: Response) => {
    try {
      const tuning = tuningFromQuery(req.query as Record<string, unknown>);
      if (typeof tuning === 'string') return res.status(400).json({ error: tuning });
      res.json(previewTop(store.getState(currentUser(req)), src, tuning));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  router.get('/feed', (req: Request, res: Response) => {
    try {
      const genre = typeof req.query.genre === 'string' && req.query.genre !== 'Any' ? req.query.genre.toLowerCase() : null;
      const prompt = typeof req.query.prompt === 'string' ? req.query.prompt.slice(0, 200) : '';
      const exclude = typeof req.query.exclude === 'string' ? req.query.exclude.split(',').filter(Boolean).slice(-500) : [];
      const raw = Number.parseInt(String(req.query.n ?? ''), 10);
      const n = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 20) : FEED_PAGE;
      const page = recommendFeed(store.getState(currentUser(req)), src, { genre, prompt, exclude, n });
      res.json({ ...bundle(page.items.map((r) => r.id)), ...page });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  router.get('/artists', (req: Request, res: Response) => {
    try {
      const raw = Number.parseInt(String(req.query.n ?? ''), 10);
      const n = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24) : 8;
      const out = recommendArtists(store.getState(currentUser(req)), src, n);
      res.json({ ...bundle(out.picks.flatMap((p) => p.tracks)), ...out });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  router.get('/', (req: Request, res: Response) => {
    try {
      const mode = req.query.mode;
      if (mode !== 'song' && mode !== 'playlist') return res.status(400).json({ error: "mode must be 'song' or 'playlist'" });
      const genre = typeof req.query.genre === 'string' && req.query.genre !== 'Any' ? req.query.genre.toLowerCase() : null;
      const prompt = typeof req.query.prompt === 'string' ? req.query.prompt.slice(0, 200) : '';
      const exclude = typeof req.query.exclude === 'string' ? req.query.exclude.split(',').filter(Boolean).slice(0, 200) : [];
      const state = store.getState(currentUser(req));
      const opts = { genre, prompt, exclude };
      const out = mode === 'song' ? recommendSong(state, src, opts) : recommendPlaylist(state, src, opts);
      if (!out) return res.json({ rec: null, coldStart: false, artists: [], tracks: [] });
      const ids = out.rec.type === 'song' ? [out.rec.id] : out.rec.ids;
      res.json({ ...bundle(ids), ...out });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  return router;
}
