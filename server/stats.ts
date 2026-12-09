/*
 * listening stats: what the user actually played, from `plays`
 * table NOT what they rated.Totals for period, and artists,
 * genres and countries heard most.
 *
 * `listeningStats` is pure fxn over store's per-track totals and
 * a small catalogue lookup, so tests can use a fake catalogue.
 * `statsRoutes` serves it as GET /api/me/stats?days=30.
 */
import { type Request, type Response, Router } from 'express';
import { currentUser } from './userRoutes';
import type { PlayTotal, UserStore } from './userStore';

/** what stats read from the catalogue about one track. Null for unknown tracks. */
export interface StatsSource {
  track(id: string): { artistId: string; genre: string | null; country: string | null } | null;
}

export interface Top {
  /** Artist id, genre name or country code. */
  key: string;
  seconds: number;
}

export interface Stats {
  days: number;
  seconds: number;
  plays: number;
  songs: number;
  artists: number;
  topArtists: Top[];
  topGenres: Top[];
  topCountries: Top[];
}

export const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
const TOP = 5;

const add = (totals: Map<string, number>, key: string | null, seconds: number) => {
  if (key) totals.set(key, (totals.get(key) ?? 0) + seconds);
};

const top = (totals: Map<string, number>): Top[] =>
  [...totals]
    .sort((x, y) => y[1] - x[1])
    .slice(0, TOP)
    .map(([key, seconds]) => ({ key, seconds }));

export function listeningStats(rows: PlayTotal[], src: StatsSource, days: number): Stats {
  const artists = new Map<string, number>();
  const genres = new Map<string, number>();
  const countries = new Map<string, number>();
  let seconds = 0;
  let plays = 0;
  let songs = 0;
  for (const row of rows) {
    const t = src.track(row.trackId);
    if (!t) continue;
    seconds += row.seconds;
    plays += row.plays;
    songs += 1;
    add(artists, t.artistId, row.seconds);
    add(genres, t.genre, row.seconds);
    add(countries, t.country, row.seconds);
  }
  return {
    days,
    seconds,
    plays,
    songs,
    artists: artists.size,
    topArtists: top(artists),
    topGenres: top(genres),
    topCountries: top(countries),
  };
}

export function statsRoutes(store: UserStore, src: StatsSource): Router {
  const router = Router();
  router.get('/', (req: Request, res: Response) => {
    try {
      const n = Number(req.query.days);
      const days = Number.isInteger(n) && n > 0 ? Math.min(n, MAX_DAYS) : DEFAULT_DAYS;
      res.json(listeningStats(store.playsSince(currentUser(req), days), src, days));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });
  return router;
}
