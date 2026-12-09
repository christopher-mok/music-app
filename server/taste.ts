/*
 * "Your taste in words": what the user's ratings say, and how they have tuned
 * the recommender. Every sentence is a template filled from numbers that are
 * returned alongside it, so nothing here is a black box either.
 *
 * - Strongest signal: for each signal, over every pair of rated artists, the
 *   rank correlation between how similar the pair is under that signal and
 *   how close the user's two ratings are. A signal that scores the artists
 *   you rate alike as alike explains your taste.
 * - Suggested settings: those correlations, blended half and half with the
 *   defaults so a few ratings cannot swing the sliders to an extreme.
 * - Genres loved and avoided, and the mainstream lean, from the ratings.
 *
 * `tasteRoutes` serves it as GET /api/taste.
 */
import { type Request, type Response, Router } from 'express';
import { type SimSource, allSeedsOf } from './recommend';
import { DEFAULT_TUNING, SIGNALS, type Signal, type Tuning, shares } from './tuning';
import { currentUser } from './userRoutes';
import type { UserState, UserStore } from './userStore';

/** Below this many rated artists the taste analysis says it needs more. */
export const MIN_ARTISTS = 6;
/** The strongest-rated artists used for the signal analysis (pairs grow with the square). */
const MAX_ARTISTS = 40;
/** A genre needs this many rated artists before it is called loved or avoided. */
const MIN_PER_GENRE = 2;
/** Seed weight at the edges of the "loved" and "not for me" Elo bands (1600 and 1400). */
const LOVED = 0.2;
const DISLIKED = -0.2;

export interface GenreStat {
  genre: string;
  n: number;
  loved: number;
  disliked: number;
  /** Average seed weight, -1 to 1. */
  mean: number;
}

export interface Taste {
  /** Rated artists the analysis used (directly or through their songs). */
  rated: number;
  enough: boolean;
  /** Per signal, -1 to 1: do artists you rate alike score as alike? Null if too few artists had data. */
  agreement: Record<Signal, { value: number | null; n: number }>;
  strongest: Signal | null;
  /** Suggested slider positions (0-100, summing to about 100), or null without a positive signal. */
  suggested: Record<Signal, number> | null;
  genres: { loved: GenreStat[]; avoided: GenreStat[] };
  mainstream: { mean: number; n: number; lean: 'mainstream' | 'balanced' | 'underground' } | null;
  /** "What your ratings say". */
  ratings: string[];
  /** "How you've tuned it". */
  tuning: string[];
}

/* ------------------------------------------------------------------ maths */

/** Ranks with ties averaged, 1-based. */
function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Spearman rank correlation. Null when either side is constant. */
export const spearman = (xs: number[], ys: number[]) => pearson(ranks(xs), ranks(ys));

/* --------------------------------------------------------------- analysis */

/**
 * For each signal: over every pair of rated artists with data, the rank
 * correlation between the pair's similarity and how close their ratings are
 * (minus the gap between the two weights). `n` is the number of artists that
 * had data for at least one pair.
 */
export function signalAgreement(weights: Map<string, number>, src: SimSource): Taste['agreement'] {
  const ids = [...weights.keys()];
  const sims = new Map<Signal, number[]>(SIGNALS.map((s) => [s, []]));
  const closeness = new Map<Signal, number[]>(SIGNALS.map((s) => [s, []]));
  const seen = new Map<Signal, Set<string>>(SIGNALS.map((s) => [s, new Set()]));
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const p = src.pairScores(ids[i], ids[j]);
      const close = -Math.abs(weights.get(ids[i])! - weights.get(ids[j])!);
      for (const s of SIGNALS) {
        if (p[s] === null) continue;
        sims.get(s)!.push(p[s]!);
        closeness.get(s)!.push(close);
        seen.get(s)!.add(ids[i]).add(ids[j]);
      }
    }
  }
  const out = {} as Taste['agreement'];
  for (const s of SIGNALS) {
    const n = seen.get(s)!.size;
    out[s] = { value: n >= MIN_ARTISTS ? spearman(sims.get(s)!, closeness.get(s)!) : null, n };
  }
  return out;
}

/** Half the defaults, half each signal's share of the positive agreement. */
export function suggest(agreement: Taste['agreement']): Record<Signal, number> | null {
  const pos = SIGNALS.map((s) => Math.max(0, agreement[s].value ?? 0));
  const sum = pos.reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  const def = shares(DEFAULT_TUNING.weights);
  return Object.fromEntries(SIGNALS.map((s, i) => [s, Math.round(100 * (0.5 * def[s] + (0.5 * pos[i]) / sum))])) as Record<Signal, number>;
}

function genreStats(weights: Map<string, number>, src: SimSource): Taste['genres'] {
  const by = new Map<string, number[]>();
  for (const [id, w] of weights) {
    for (const g of src.artist(id)?.genres ?? []) by.set(g, [...(by.get(g) ?? []), w]);
  }
  const stats: GenreStat[] = [...by].map(([genre, ws]) => ({
    genre,
    n: ws.length,
    loved: ws.filter((w) => w >= LOVED).length,
    disliked: ws.filter((w) => w < DISLIKED).length,
    mean: ws.reduce((a, b) => a + b, 0) / ws.length,
  }));
  const big = stats.filter((g) => g.n >= MIN_PER_GENRE);
  return {
    loved: big.filter((g) => g.mean >= LOVED).sort((a, b) => b.mean - a.mean || b.n - a.n).slice(0, 3),
    avoided: big.filter((g) => g.mean < DISLIKED).sort((a, b) => a.mean - b.mean || b.n - a.n).slice(0, 3),
  };
}

function mainstreamOf(weights: Map<string, number>, src: SimSource): Taste['mainstream'] {
  const pops = [...weights]
    .filter(([, w]) => w >= LOVED)
    .map(([id]) => src.artist(id)?.popularity)
    .filter((p): p is number => typeof p === 'number');
  if (pops.length < 3) return null;
  const mean = pops.reduce((a, b) => a + b, 0) / pops.length;
  return { mean, n: pops.length, lean: mean >= 0.65 ? 'mainstream' : mean <= 0.35 ? 'underground' : 'balanced' };
}

/* -------------------------------------------------------------- sentences */

export const SIGNAL_NAME: Record<Signal, string> = {
  listeners: 'shared listeners',
  audio: 'sound',
  genre: 'genre',
  text: 'description',
};

const LIKE: Record<Signal, string> = {
  listeners: 'share listeners with',
  audio: 'sound like',
  genre: 'share genres with',
  text: 'are described like',
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function ratingSentences(t: Omit<Taste, 'ratings' | 'tuning'>): string[] {
  if (!t.enough) {
    return [`Rank at least ${MIN_ARTISTS} artists, directly or through their songs, to see what your ratings say. You have ${t.rated}.`];
  }
  const out: string[] = [];
  if (t.strongest) {
    const a = t.agreement[t.strongest];
    out.push(
      `${SIGNAL_NAME[t.strongest].charAt(0).toUpperCase()}${SIGNAL_NAME[t.strongest].slice(1)} predicts your ratings best: ` +
        `artists that ${LIKE[t.strongest]} each other get similar ratings from you ` +
        `(agreement ${a.value!.toFixed(2)} across ${a.n} artists).`,
    );
    const weak = SIGNALS.filter((s) => s !== t.strongest && t.agreement[s].value !== null && t.agreement[s].value! < 0.1);
    if (weak.length) out.push(`${list(weak.map((s) => SIGNAL_NAME[s]))} tell${weak.length === 1 ? 's' : ''} us little about your taste.`.replace(/^./, (c) => c.toUpperCase()));
  } else {
    out.push('No signal predicts your ratings yet: to all four, the artists you rate alike look no more alike than the rest. More varied ratings will help.');
  }
  if (t.genres.loved.length) {
    out.push(`You love ${list(t.genres.loved.map((g) => `${g.genre} (${g.loved} of ${g.n} loved)`))}.`);
  }
  if (t.genres.avoided.length) {
    out.push(`You tend to avoid ${list(t.genres.avoided.map((g) => `${g.genre} (${g.disliked} of ${g.n} not for you)`))}.`);
  }
  if (t.mainstream) {
    const where = { mainstream: 'you lean mainstream', balanced: 'a mix of famous and lesser-known', underground: 'you lean toward lesser-known artists' }[t.mainstream.lean];
    out.push(`The artists you love sit at the ${ordinal(Math.round(t.mainstream.mean * 100))} popularity percentile on average: ${where}.`);
  }
  return out;
}

function popularityText(p: number): string {
  if (Math.abs(p) < 0.005) return 'Popularity is ignored.';
  if (p < 0) return `Popular artists are boosted: the most popular gets up to ${pct(-p)} more.`;
  return `Popular artists are held back: the most popular loses up to ${pct(p)} of its score.`;
}

function tuningSentences(tuning: Tuning, t: Omit<Taste, 'ratings' | 'tuning'>): string[] {
  const now = shares(tuning.weights);
  const def = shares(DEFAULT_TUNING.weights);
  const same = SIGNALS.every((s) => Math.abs(now[s] - def[s]) < 0.005) && Math.abs(tuning.popularity - DEFAULT_TUNING.popularity) < 0.005;
  const mix = SIGNALS.map((s) => `${SIGNAL_NAME[s]} ${pct(now[s])}`).join(', ');
  const out: string[] = [];
  if (same) {
    out.push(`You're on the default settings: ${mix}.`);
  } else {
    out.push(`Your mix: ${mix}.`);
    const moved = SIGNALS.filter((s) => Math.abs(now[s] - def[s]) >= 0.03);
    const off = SIGNALS.filter((s) => now[s] === 0);
    const up = moved.filter((s) => now[s] > def[s]);
    const down = moved.filter((s) => now[s] < def[s] && now[s] > 0);
    const parts: string[] = [];
    if (up.length) parts.push(`turned up ${list(up.map(change))}`);
    if (down.length) parts.push(`turned down ${list(down.map(change))}`);
    if (off.length) parts.push(`switched off ${list(off.map((s) => SIGNAL_NAME[s]))}`);
    if (parts.length) out.push(`Compared with the defaults you've ${list(parts)}.`);
  }
  out.push(popularityText(tuning.popularity));

  const top = SIGNALS.reduce((a, b) => (now[b] > now[a] ? b : a));
  // Only worth saying when the ratings clearly prefer another signal.
  const gap = t.strongest ? (t.agreement[t.strongest].value ?? 0) - (t.agreement[top].value ?? 0) : 0;
  if (t.strongest && t.strongest !== top && now[t.strongest] < now[top] && gap >= 0.1) {
    out.push(
      same
        ? `Your ratings point to ${SIGNAL_NAME[t.strongest]}, but the default mix counts ${SIGNAL_NAME[top]} most. ` +
            `"Suggest from my ratings" would follow your ratings.`
        : `Your ratings point to ${SIGNAL_NAME[t.strongest]}, but ${SIGNAL_NAME[top]} counts most in your mix. ` +
            `That's fine if you want to explore; "Suggest from my ratings" would follow your ratings instead.`,
    );
  }
  if (t.mainstream?.lean === 'mainstream' && tuning.popularity >= 0.5) {
    out.push('You love fairly popular artists, but the dial pushes popular ones away hard, so expect unfamiliar picks.');
  }
  if (t.mainstream?.lean === 'underground' && tuning.popularity < 0) {
    out.push('You love lesser-known artists, but the dial boosts popular ones.');
  }
  return out;

  function change(s: Signal) {
    return `${SIGNAL_NAME[s]} (${pct(def[s])} → ${pct(now[s])})`;
  }
}

/* ------------------------------------------------------------------ entry */

export function tasteOf(state: UserState, src: SimSource): Taste {
  const all = new Map([...allSeedsOf(state, src)].filter(([id]) => src.artist(id)).map(([id, info]) => [id, info.weight]));
  const strongestRated = new Map([...all].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, MAX_ARTISTS));
  const enough = all.size >= MIN_ARTISTS;
  const agreement = enough
    ? signalAgreement(strongestRated, src)
    : (Object.fromEntries(SIGNALS.map((s) => [s, { value: null, n: 0 }])) as Taste['agreement']);
  const best = SIGNALS.filter((s) => (agreement[s].value ?? 0) > 0).sort((a, b) => agreement[b].value! - agreement[a].value!);
  const base = {
    rated: all.size,
    enough,
    agreement,
    strongest: best[0] ?? null,
    suggested: enough ? suggest(agreement) : null,
    genres: genreStats(all, src),
    mainstream: mainstreamOf(all, src),
  };
  return { ...base, ratings: ratingSentences(base), tuning: tuningSentences(state.tuning ?? DEFAULT_TUNING, base) };
}

/** GET / responds with the current user's `Taste`. */
export function tasteRoutes(store: UserStore, src: SimSource): Router {
  const router = Router();
  router.get('/', (req: Request, res: Response) => {
    try {
      res.json(tasteOf(store.getState(currentUser(req)), src));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  return router;
}
