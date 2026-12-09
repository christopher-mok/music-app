/*
 * /api/me routes: read and save the current user's ratings, matchups and
 * playlists. Input is validated here; storage lives in userStore.ts.
 */
import express, { type Request, type Response, Router } from 'express';
import { parseTuning } from './tuning';
import { KINDS, type Elo, type Kind, type Playlist, SCORE_MAX, SCORE_MIN, UserStore } from './userStore';

/** Checks that catalogue ids exist. Returns the ids that do NOT. */
export interface Catalogue {
  missingTracks(ids: string[]): string[];
  missingArtists(ids: string[]): string[];
}

/** Limits that keep one request from growing the file without bound. */
export const LIMITS = {
  ratings: 5000,
  playlists: 200,
  playlistTracks: 1000,
  name: 100,
  desc: 300,
  /** previews 30s; leaves room for full songs later. */
  playSeconds: 3600,
  activity: 50,
  /** Elo values outside this range can only come from a bug or a hand-made request. */
  eloMin: 0,
  eloMax: 4000,
};

/*
 * signed-in user's id, set by `requireUser` (auth.ts). with no accounts
 * configured (local development and tests) everyone is the same local user.
 */
export const currentUser = (req: Request): string => req.res?.locals.userId ?? 'local';

class BadRequest extends Error {}

const fail = (msg: string): never => {
  throw new BadRequest(msg);
};

const isKind = (v: unknown): v is Kind => typeof v === 'string' && (KINDS as readonly string[]).includes(v);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkIds(cat: Catalogue, kind: Kind, ids: string[]) {
  const missing = kind === 'songs' ? cat.missingTracks(ids) : cat.missingArtists(ids);
  if (missing.length) fail(`unknown ${kind === 'songs' ? 'track' : 'artist'} id: ${missing.slice(0, 3).join(', ')}`);
}

function parseElo(cat: Catalogue, kind: Kind, body: unknown): Elo {
  if (!isObject(body) || !isObject(body.elo)) return fail('body must be { elo: { [id]: number } }');
  const entries = Object.entries(body.elo);
  if (entries.length > LIMITS.ratings) fail(`at most ${LIMITS.ratings} ratings`);
  for (const [, v] of entries) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < LIMITS.eloMin || v > LIMITS.eloMax) {
      fail(`ratings must be numbers from ${LIMITS.eloMin} to ${LIMITS.eloMax}`);
    }
  }
  checkIds(cat, kind, entries.map(([id]) => id));
  return Object.fromEntries(entries) as Elo;
}

function parsePlaylists(cat: Catalogue, body: unknown): Playlist[] {
  if (!isObject(body) || !Array.isArray(body.playlists)) return fail('body must be { playlists: Playlist[] }');
  const list = body.playlists as unknown[];
  if (list.length > LIMITS.playlists) fail(`at most ${LIMITS.playlists} playlists`);
  const seen = new Set<string>();
  const out = list.map((p): Playlist => {
    if (!isObject(p)) return fail('each playlist must be an object');
    const { id, name, desc, color, ids } = p;
    if (typeof id !== 'string' || !/^[\w-]{1,32}$/.test(id)) fail('playlist id must be 1-32 letters, digits, _ or -');
    if (seen.has(id as string)) fail(`duplicate playlist id: ${id}`);
    seen.add(id as string);
    if (typeof name !== 'string' || !name.trim() || name.length > LIMITS.name) fail(`playlist name must be 1-${LIMITS.name} characters`);
    if (typeof desc !== 'string' || desc.length > LIMITS.desc) fail(`playlist description must be at most ${LIMITS.desc} characters`);
    if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) fail('playlist color must look like #a1b2c3');
    if (!Array.isArray(ids) || ids.length > LIMITS.playlistTracks || !ids.every((x) => typeof x === 'string')) {
      fail(`playlist ids must be a list of at most ${LIMITS.playlistTracks} track ids`);
    }
    return { id: id as string, name: (name as string).trim(), desc: desc as string, color: color as string, ids: ids as string[] };
  });
  checkIds(cat, 'songs', [...new Set(out.flatMap((p) => p.ids))]);
  return out;
}

export function userRoutes(store: UserStore, cat: Catalogue): Router {
  const r = Router();
  r.use(express.json({ limit: '1mb' }));

  const route = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
    try {
      fn(req, res);
    } catch (err) {
      if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  };

  /** Everything saved for the user. `exists: false` means nothing has been saved yet. */
  r.get('/', route((req, res) => {
    res.json(store.getState(currentUser(req)));
  }));

  /** Forget everything saved for the user. */
  r.delete('/', route((req, res) => {
    store.reset(currentUser(req));
    res.status(204).end();
  }));

  /** Replace the user's ratings for one kind: body { elo: { [id]: number } }. */
  r.put('/ratings/:kind', route((req, res) => {
    const { kind } = req.params;
    if (!isKind(kind)) return fail('kind must be songs or artists');
    store.replaceRatings(currentUser(req), kind, parseElo(cat, kind, req.body));
    res.status(204).end();
  }));

  /** Give one item a 0-10 score (whole numbers): body { score }. */
  r.put('/scores/:kind/:id', route((req, res) => {
    const { kind, id } = req.params;
    if (!isKind(kind)) return fail('kind must be songs or artists');
    const score = isObject(req.body) ? req.body.score : undefined;
    if (typeof score !== 'number' || !Number.isInteger(score) || score < SCORE_MIN || score > SCORE_MAX) {
      fail(`score must be a whole number from ${SCORE_MIN} to ${SCORE_MAX}`);
    }
    checkIds(cat, kind, [id]);
    store.setScore(currentUser(req), kind, id, score as number);
    res.status(204).end();
  }));

  /** Remove one item's score. */
  r.delete('/scores/:kind/:id', route((req, res) => {
    const { kind, id } = req.params;
    if (!isKind(kind)) return fail('kind must be songs or artists');
    if (!store.clearScore(currentUser(req), kind, id)) return res.status(404).json({ error: 'no score to remove' });
    res.status(204).end();
  }));

  /** Record a head-to-head result: body { kind, winner, loser }. */
  r.post('/matchups', route((req, res) => {
    const b = req.body;
    if (!isObject(b) || !isKind(b.kind)) return fail('kind must be songs or artists');
    const { kind, winner, loser } = b;
    if (typeof winner !== 'string' || typeof loser !== 'string' || !winner || !loser) fail('winner and loser are required');
    if (winner === loser) fail('winner and loser must differ');
    checkIds(cat, kind, [winner as string, loser as string]);
    const id = store.addMatchup(currentUser(req), kind, winner as string, loser as string);
    res.status(201).json({ id });
  }));

  /** Undo: remove the most recent matchup. */
  r.delete('/matchups/last', route((req, res) => {
    if (!store.deleteLastMatchup(currentUser(req))) return res.status(404).json({ error: 'no matchups to undo' });
    res.status(204).end();
  }));

  /** Replace every playlist, in order: body { playlists: Playlist[] }. */
  r.put('/playlists', route((req, res) => {
    store.replacePlaylists(currentUser(req), parsePlaylists(cat, req.body));
    res.status(204).end();
  }));

  /** what user ranked most recently: [{ kind, id, at }], newest first. */
  r.get('/activity', route((req, res) => {
    res.json(store.recentRatings(currentUser(req), LIMITS.activity));
  }));

  /** record a listen: body { trackId, seconds }. */
  r.post('/plays', route((req, res) => {
    const { trackId, seconds } = isObject(req.body) ? req.body : {};
    if (typeof trackId !== 'string' || !trackId) return fail('trackId is required');
    if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > LIMITS.playSeconds) {
      return fail(`seconds must be a whole number from 1 to ${LIMITS.playSeconds}`);
    }
    checkIds(cat, 'songs', [trackId]);
    store.addPlay(currentUser(req), trackId, seconds);
    res.status(204).end();
  }));

  /** Save the recommender settings: body { weights: { listeners, audio, genre, text }, popularity }. */
  r.put('/tuning', route((req, res) => {
    const t = parseTuning(req.body);
    if (typeof t === 'string') return fail(t);
    store.setTuning(currentUser(req), t);
    res.status(204).end();
  }));

  /* Malformed JSON bodies (thrown by express.json) get a JSON 400 too. */
  r.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (isObject(err) && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'body is not valid JSON' });
    if (isObject(err) && err.type === 'entity.too.large') return res.status(413).json({ error: 'body is too large' });
    next(err);
  });

  return r;
}
