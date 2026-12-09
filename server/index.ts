/*
 * Crate API server. Wraps the read-only `music-data` package (which needs
 * Node's `node:sqlite`) and proxies Deezer preview lookups, since Deezer does
 * not allow browser calls. The Vite dev server forwards `/api` here.
 *
 * Every catalogue route returns a `Bundle`: tracks plus the artists they
 * reference, so the client cache never holds a track without its artist.
 */
import express, { type Request, type Response } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MusicData } from 'music-data';
import { mkdirSync } from 'node:fs';
import { ArtService } from './art';
import { authEnabled, requireUser } from './auth';
import { type Catalogue, userRoutes } from './userRoutes';
import { UserStore } from './userStore';
import { type SimSource, rank, recommendRoutes } from './recommend';
import { socialRoutes } from './social';
import { type StatsSource, statsRoutes } from './stats';
import { tasteRoutes } from './taste';

/* Not PORT: dev tools often set that for the web server. Keep in sync with vite.config.ts. */
const PORT = Number(process.env.API_PORT ?? 8787);
const BUNDLE = join(dirname(fileURLToPath(import.meta.url)), '..', 'music_data', 'api_bundle');

const md = new MusicData(BUNDLE);
/* Extra read-only queries the package does not offer (track lookup and search). */
const db = new DatabaseSync(join(BUNDLE, 'music.db'), { readOnly: true });

/* Saved ratings and playlists (US6), in a writable file outside the bundle. */
const USER_DB = process.env.USER_DB ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'user.db');
if (USER_DB !== ':memory:') mkdirSync(dirname(USER_DB), { recursive: true });
const users = new UserStore(USER_DB);

/* Deezer lookups: preview links, and cover and artist image links, which are kept here (see art.ts). */
const ART_DB = process.env.ART_DB ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'art.db');
if (ART_DB !== ':memory:') mkdirSync(dirname(ART_DB), { recursive: true });
const art = new ArtService(ART_DB, {
  track: (id) => {
    const r = db
      .prepare('SELECT t.deezer_id, t.artist_mbid, a.name FROM tracks t JOIN artists a ON a.mbid = t.artist_mbid WHERE t.id = ?')
      .get(id) as { deezer_id: string | null; artist_mbid: string; name: string } | undefined;
    return r ? { deezerId: r.deezer_id, artistId: r.artist_mbid, artistName: r.name } : null;
  },
  artistName: (mbid) => (db.prepare('SELECT name FROM artists WHERE mbid = ?').get(mbid) as { name: string } | undefined)?.name ?? null,
  artistTracks: (mbid) =>
    (
      db
        .prepare('SELECT id FROM tracks WHERE artist_mbid = ? AND deezer_id IS NOT NULL ORDER BY has_preview DESC, id LIMIT 3')
        .all(mbid) as { id: number }[]
    ).map((r) => r.id),
});

/* ------------------------------------------------------------------ shapes */

interface ArtistDTO {
  id: string;
  name: string;
  genres: string[];
}

interface TrackDTO {
  id: string;
  title: string;
  artistId: string;
  /** Full-song length in seconds (0 when unknown). */
  dur: number;
  hasPreview: boolean;
}

interface Bundle {
  artists: ArtistDTO[];
  tracks: TrackDTO[];
}

interface TrackRow {
  id: number;
  title: string;
  artist_mbid: string;
  duration_ms: number | null;
  has_preview: number;
}

const TRACK_COLS = 't.id, t.title, t.artist_mbid, t.duration_ms, t.has_preview';

const toTrack = (r: TrackRow): TrackDTO => ({
  id: String(r.id),
  title: r.title,
  artistId: r.artist_mbid,
  dur: r.duration_ms ? Math.round(r.duration_ms / 1000) : 0,
  hasPreview: !!r.has_preview,
});

function artistDTO(mbid: string): ArtistDTO | null {
  const a = md.getArtist(mbid);
  return a ? { id: a.mbid, name: a.name, genres: a.genres.slice(0, 5).map((g) => g.genre) } : null;
}

/** Tracks plus every artist they reference (and any extra artist ids). */
function bundle(rows: TrackRow[], extraArtists: string[] = []): Bundle {
  const tracks = rows.map(toTrack);
  const ids = [...new Set([...extraArtists, ...tracks.map((t) => t.artistId)])];
  return { artists: ids.map(artistDTO).filter((a): a is ArtistDTO => a !== null), tracks };
}

function rows(sql: string, ...params: (string | number)[]): TrackRow[] {
  return db.prepare(sql).all(...params) as unknown as TrackRow[];
}

/** Comma-separated query param -> trimmed, de-duplicated, capped list. */
function list(v: unknown, cap = 200): string[] {
  if (typeof v !== 'string') return [];
  return [...new Set(v.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, cap);
}

function int(v: unknown, def: number, max: number): number {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : def;
}

/** Escape LIKE wildcards so user input is matched literally. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/* ------------------------------------------------------------------ routes */

const app = express();

const route = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  }
};

/** Popular catalogued artists that have previews, with a few playable tracks each. */
app.get('/api/seed', route((req, res) => {
  const n = int(req.query.artists, 12, 40);
  const per = int(req.query.per, 2, 5);
  const artists = db
    .prepare(
      `SELECT a.mbid FROM artists a
       WHERE a.in_catalog = 1
         AND EXISTS (SELECT 1 FROM tracks t WHERE t.artist_mbid = a.mbid AND t.has_preview = 1)
       ORDER BY a.popularity DESC LIMIT ?`,
    )
    .all(n) as { mbid: string }[];
  const tracks = artists.flatMap((a) =>
    rows(
      `SELECT ${TRACK_COLS} FROM tracks t WHERE t.artist_mbid = ? AND t.has_preview = 1
       ORDER BY t.release_date IS NULL, t.release_date, t.id LIMIT ?`,
      a.mbid, per,
    ),
  );
  res.json(bundle(tracks, artists.map((a) => a.mbid)));
}));

app.get('/api/artists', route((req, res) => {
  res.json(bundle([], list(req.query.ids)));
}));

app.get('/api/artists/:mbid/tracks', route((req, res) => {
  const tracks = md.getArtistTracks(req.params.mbid).map((t) => ({
    id: t.id, title: t.title, artist_mbid: t.artist_mbid, duration_ms: t.duration_ms, has_preview: t.has_preview ? 1 : 0,
  }));
  // Playable songs first, keeping release order within each group.
  tracks.sort((a, b) => b.has_preview - a.has_preview);
  res.json(bundle(tracks, [req.params.mbid]));
}));

app.get('/api/tracks', route((req, res) => {
  const ids = list(req.query.ids).map(Number).filter(Number.isInteger);
  if (!ids.length) return res.json({ artists: [], tracks: [] });
  res.json(bundle(rows(`SELECT ${TRACK_COLS} FROM tracks t WHERE t.id IN (${ids.map(() => '?').join(',')})`, ...ids)));
}));

/** Most common genres among catalogued artists, for the recommendation chips. */
app.get('/api/genres', route((req, res) => {
  res.json(md.listGenres().slice(0, int(req.query.limit, 24, 200)).map((g) => g.genre));
}));

app.get('/api/search', route((req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) return res.json({ artists: [], tracks: [], artistIds: [] });
  const limit = int(req.query.limit, 12, 50);
  const artistIds = md.searchArtists(q, limit, false).map((r) => r.mbid);
  const tracks = rows(
    `SELECT ${TRACK_COLS} FROM tracks t
     JOIN artists a ON a.mbid = t.artist_mbid AND a.in_catalog = 1
     WHERE t.title LIKE ? ESCAPE '\\'
     ORDER BY t.has_preview DESC, a.popularity DESC LIMIT ?`,
    `%${likeEscape(q)}%`, limit,
  );
  // artistIds keeps the search ranking; `artists` also includes track artists.
  res.json({ ...bundle(tracks, artistIds), artistIds });
}));

/** Ids from `ids` that are not in `table` (checked in chunks to stay under SQLite's parameter limit). */
function missing(table: 'tracks' | 'artists', col: string, ids: string[]): string[] {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const sql = `SELECT ${col} AS id FROM ${table} WHERE ${col} IN (${chunk.map(() => '?').join(',')})`;
    for (const r of db.prepare(sql).all(...chunk) as { id: string | number }[]) found.add(String(r.id));
  }
  return ids.filter((id) => !found.has(id));
}

const catalogue: Catalogue = {
  missingTracks: (ids) => missing('tracks', 'id', ids),
  missingArtists: (ids) => missing('artists', 'mbid', ids),
};

/* evertyhing about one user needs to know who is asking. see auth.ts. */
app.use(
  ['/api/me', '/api/recommendations', '/api/taste', '/api/social'],
  requireUser((id, name) => users.saveProfile(id, name)),
);

/* following. friends' feed & listening activity. see social.ts. */
app.use('/api/social', socialRoutes(users));

/* listening stats. see stats.ts. Mounted first, since sits under /api/me. */
const trackInfo = db.prepare(
  `SELECT t.artist_mbid AS artistId, a.country,
          (SELECT genre FROM genres g WHERE g.artist_mbid = a.mbid ORDER BY g.weight DESC LIMIT 1) AS genre
   FROM tracks t JOIN artists a ON a.mbid = t.artist_mbid WHERE t.id = ?`,
);
const statsSource: StatsSource = {
  track: (id) => (trackInfo.get(Number(id)) as ReturnType<StatsSource['track']> | undefined) ?? null,
};
app.use('/api/me/stats', statsRoutes(users, statsSource));

app.use('/api/me', userRoutes(users, catalogue));

/* Recommendations (US4, US5): see recommend.ts. */
const sim: SimSource = {
  similar: (mbid, signal, limit) => md.similarArtists(mbid, signal, limit),
  sharedGenres: (a, b) => md.similarityBetween(a, b)?.shared_genres ?? [],
  pairScores: (a, b) => md.similarityBetween(a, b)?.scores ?? { listeners: null, audio: null, genre: null, text: null },
  artist: (mbid) => {
    const a = md.getArtist(mbid);
    return a?.in_catalog ? { name: a.name, genres: a.genres.map((g) => g.genre), popularity: a.popularity_percentile } : null;
  },
  playableTracks: (mbid) =>
    (db.prepare('SELECT id FROM tracks WHERE artist_mbid = ? AND has_preview = 1').all(mbid) as { id: number }[]).map((r) =>
      String(r.id),
    ),
  artistOfTrack: (id) =>
    (db.prepare('SELECT artist_mbid FROM tracks WHERE id = ?').get(Number(id)) as { artist_mbid: string } | undefined)?.artist_mbid ??
    null,
  /* One random playable track from each of the most popular artists. */
  popularTracks: (genre, limit) =>
    (
      db
        .prepare(
          `SELECT (SELECT id FROM tracks WHERE artist_mbid = a.mbid AND has_preview = 1 ORDER BY RANDOM() LIMIT 1) AS id
           FROM artists a
           WHERE a.in_catalog = 1 ${genre ? 'AND EXISTS (SELECT 1 FROM genres g WHERE g.artist_mbid = a.mbid AND g.genre = ?)' : ''}
             AND EXISTS (SELECT 1 FROM tracks WHERE artist_mbid = a.mbid AND has_preview = 1)
           ORDER BY a.popularity DESC LIMIT ?`,
        )
        .all(...(genre ? [genre, limit] : [limit])) as { id: number }[]
    ).map((r) => String(r.id)),
};

/* artist page data: catalogue facts + closest artists uner recommender's blended signals */
app.get('/api/artists/:mbid/details', route((req, res) => {
  const a = md.getArtist(req.params.mbid);
  if (!a) return res.status(404).json({ error: 'unknown artist' });
  const similar = rank(new Map([[a.mbid, 1]]), sim).slice(0, 8).map((c) => c.mbid);
  res.json({
    ...bundle([], similar),
    similar,
    info: {
      type: a.artist_type,
      country: a.country,
      beginYear: a.begin_year,
      endYear: a.end_year,
      popularity: a.popularity_percentile,
    },
  });
}));

const tracksBundle = (ids: string[]) =>
  bundle(rows(`SELECT ${TRACK_COLS} FROM tracks t WHERE t.id IN (${ids.map(() => '?').join(',')})`, ...ids.map(Number)));

app.use('/api/recommendations', recommendRoutes(users, sim, tracksBundle));
/* "Your taste in words": see taste.ts. */
app.use('/api/taste', tasteRoutes(users, sim));

/** Every image link already known, for the client to load at startup. */
app.get('/api/art', route((_req, res) => {
  res.json(art.all());
}));

/** A song's cover link, looked up at Deezer the first time: { url } (null when there is none). */
app.get('/api/art/track/:id', route(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad track id' });
  res.json({ url: await art.trackArt(id) });
}));

/** An artist's picture link: { url } (null when there is none). */
app.get('/api/art/artist/:mbid', route(async (req, res) => {
  res.json({ url: await art.artistArt(req.params.mbid) });
}));

/** A fresh 30s Deezer preview URL: { url } (null when Deezer has none). 503 when Deezer could not be asked. */
app.get('/api/preview/:id', route(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad track id' });
  const url = await art.previewUrl(id);
  // Deezer could not be asked (offline, rate-limited): not the same as "this song has no preview".
  if (url === 'retry') return res.status(503).json({ error: 'preview lookup failed, try again' });
  res.json({ url });
}));

app.listen(PORT, () => {
  const info = md.datasetInfo();
  console.log(`Crate API on http://localhost:${PORT} (${info.catalog_artists} artists, ${info.tracks} tracks)`);
  console.log(authEnabled ? 'Accounts: Firebase sign-in required.' : 'Accounts: off, everyone is the local user.');
});
