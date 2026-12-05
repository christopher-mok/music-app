/*
 * Cover art and artist pictures, looked up from Deezer the first time they
 * are asked for and then kept in a small SQLite file (`.data/art.db`, which
 * git ignores). Only image links are stored; the browser loads the images
 * from Deezer's CDN.
 *
 * Deezer's track endpoint returns the album cover and the main artist's
 * picture. The catalogue has no Deezer id for artists, so an artist's picture
 * comes from one of their tracks, and only when Deezer's artist name matches
 * ours (a track can be filed under a collaborator).
 */
import { DatabaseSync } from 'node:sqlite';

/** What one Deezer track lookup gave. `retry`: try again later, nothing is saved. */
export type DeezerArt = { cover: string | null; artistName: string; artistPicture: string | null } | 'missing' | 'retry';

export type FetchArt = (deezerId: string) => Promise<DeezerArt>;

/** The catalogue lookups the service needs. */
export interface ArtSource {
  track(id: number): { deezerId: string | null; artistId: string; artistName: string } | null;
  artistName(mbid: string): string | null;
  /** A few of the artist's tracks that have a Deezer id, best candidates first. */
  artistTracks(mbid: string): number[];
}

export interface ArtMap {
  /** Track id -> cover link, or null when there is none. */
  tracks: Record<string, string | null>;
  /** Artist id -> picture link, or null when there is none. */
  artists: Record<string, string | null>;
}

/** How long "no image" is believed before asking Deezer again. */
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Pause between Deezer lookups. Deezer allows about 50 requests per 5 seconds; this leaves room for previews. */
const GAP_MS = 125;

/** Deezer sends a link with an empty image id when it has no picture. */
const link = (v: unknown): string | null =>
  typeof v === 'string' && v.startsWith('https://') && !/\/(cover|artist)\/\//.test(v) ? v : null;

const DEEZER_QUOTA = 4;

export const fetchDeezerArt: FetchArt = async (deezerId) => {
  try {
    const res = await fetch(`https://api.deezer.com/track/${encodeURIComponent(deezerId)}`, {
      // Without this Deezer translates artist names by the caller's region, and they stop matching ours.
      headers: { 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return 'retry';
    const body = (await res.json()) as {
      error?: { code?: number };
      album?: { cover_medium?: string };
      artist?: { name?: string; picture_medium?: string };
    };
    if (body.error) return body.error.code === DEEZER_QUOTA ? 'retry' : 'missing';
    return { cover: link(body.album?.cover_medium), artistName: body.artist?.name ?? '', artistPicture: link(body.artist?.picture_medium) };
  } catch {
    return 'retry';
  }
};

/** Compare artist names loosely: case, accents, punctuation and a leading "the" are ignored. */
export function sameName(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '')
      .replace(/^the/, '');
  const x = norm(a);
  return x !== '' && x === norm(b);
}

type Table = 'track_art' | 'artist_art';

export class ArtService {
  private readonly db: DatabaseSync;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private queue: Promise<unknown> = Promise.resolve();

  /** `path` is a file path, or ':memory:' for tests. */
  constructor(
    path: string,
    private readonly source: ArtSource,
    private readonly fetchArt: FetchArt = fetchDeezerArt,
    private readonly gapMs = GAP_MS,
  ) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS track_art  (id TEXT PRIMARY KEY, url TEXT, fetched_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS artist_art (id TEXT PRIMARY KEY, url TEXT, fetched_at INTEGER NOT NULL);
    `);
  }

  close() {
    this.db.close();
  }

  /** The saved answer for an item, or undefined when it has to be looked up (never asked, or an old miss). */
  private saved(table: Table, id: string): string | null | undefined {
    const r = this.db.prepare(`SELECT url, fetched_at FROM ${table} WHERE id = ?`).get(id) as
      | { url: string | null; fetched_at: number }
      | undefined;
    if (!r) return undefined;
    return r.url === null && Date.now() - r.fetched_at > MISS_TTL_MS ? undefined : r.url;
  }

  private save(table: Table, id: string, url: string | null) {
    this.db
      .prepare(
        `INSERT INTO ${table} (id, url, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET url = excluded.url, fetched_at = excluded.fetched_at`,
      )
      .run(id, url, Date.now());
  }

  /** Everything known so far, for the client to load once at startup. */
  all(): ArtMap {
    const read = (table: Table) => {
      const rows = this.db.prepare(`SELECT id, url FROM ${table} WHERE url IS NOT NULL OR fetched_at > ?`).all(Date.now() - MISS_TTL_MS);
      return Object.fromEntries((rows as { id: string; url: string | null }[]).map((r) => [r.id, r.url]));
    };
    return { tracks: read('track_art'), artists: read('artist_art') };
  }

  /** Run Deezer lookups one at a time, spaced out. */
  private queued(deezerId: string): Promise<DeezerArt> {
    const run = this.queue.then(() => this.fetchArt(deezerId));
    this.queue = run.then(() => new Promise((r) => setTimeout(r, this.gapMs)));
    return run;
  }

  /** Share one piece of work between callers that ask for the same thing at once. */
  private once<T>(key: string, work: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const p = work().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /**
   * Look a track up at Deezer and save what came back: its cover, and its
   * artist's picture when Deezer's artist is ours. False means try again later.
   */
  private lookUp(id: number): Promise<boolean> {
    return this.once(`t:${id}`, async () => {
      const key = String(id);
      const src = this.source.track(id);
      if (!src?.deezerId) {
        this.save('track_art', key, null);
        return true;
      }
      const art = await this.queued(src.deezerId);
      if (art === 'retry') return false;
      if (art === 'missing') {
        this.save('track_art', key, null);
        return true;
      }
      this.save('track_art', key, art.cover);
      if (art.artistPicture && !this.saved('artist_art', src.artistId) && sameName(art.artistName, src.artistName)) {
        this.save('artist_art', src.artistId, art.artistPicture);
      }
      return true;
    });
  }

  /** Cover link for a track, or null when there is none (or Deezer cannot be reached right now). */
  async trackArt(id: number): Promise<string | null> {
    const key = String(id);
    const hit = this.saved('track_art', key);
    if (hit !== undefined) return hit;
    await this.lookUp(id);
    return this.saved('track_art', key) ?? null;
  }

  /** Picture link for an artist, found through one of their tracks. */
  async artistArt(mbid: string): Promise<string | null> {
    const hit = this.saved('artist_art', mbid);
    if (hit !== undefined) return hit;
    if (this.source.artistName(mbid) === null) return null;
    return this.once(`a:${mbid}`, async () => {
      for (const trackId of this.source.artistTracks(mbid)) {
        // A track already looked up had its chance to supply the picture.
        if (this.saved('track_art', String(trackId)) !== undefined) continue;
        if (!(await this.lookUp(trackId))) return null;
        const found = this.saved('artist_art', mbid);
        if (found) return found;
      }
      this.save('artist_art', mbid, null);
      return null;
    });
  }
}
