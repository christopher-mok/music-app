/*
 * Everything the app gets from Deezer: 30-second preview links, cover art and
 * artist pictures. One track lookup returns all three, and every lookup goes
 * through one queue here so the app stays under Deezer's rate limit, with
 * previews ahead of pictures so pressing play never waits behind a screenful
 * of covers.
 *
 * Image links are looked up the first time they are asked for and then kept
 * in a small SQLite file (`.data/art.db`, which git ignores). Only links are
 * stored; the browser loads the images from Deezer's CDN. Preview links
 * expire, so they are only remembered for a few minutes, in memory.
 *
 * The track lookup returns the album cover and the main artist's picture. The catalogue has no Deezer id for artists, so an artist's picture
 * comes from one of their tracks, and only when Deezer's artist name matches
 * ours (a track can be filed under a collaborator).
 */
import { DatabaseSync } from 'node:sqlite';

/** What one Deezer track lookup gave. `retry`: try again later, nothing is saved. */
export type DeezerArt =
  | { preview: string | null; cover: string | null; artistName: string; artistPicture: string | null }
  | 'missing'
  | 'retry';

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
/** How long a preview link is reused. They expire at Deezer, so not for long. */
const PREVIEW_TTL_MS = 10 * 60 * 1000;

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
      preview?: string;
      album?: { cover_medium?: string };
      artist?: { name?: string; picture_medium?: string };
    };
    if (body.error) return body.error.code === DEEZER_QUOTA ? 'retry' : 'missing';
    return {
      preview: link(body.preview),
      cover: link(body.album?.cover_medium),
      artistName: body.artist?.name ?? '',
      artistPicture: link(body.artist?.picture_medium),
    };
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
  /** Lookups waiting their turn. Urgent ones (previews) always go first. */
  private readonly urgent: (() => Promise<void>)[] = [];
  private readonly normal: (() => Promise<void>)[] = [];
  private draining = false;
  /** Track id -> [when fetched, preview link or null]. */
  private readonly previews = new Map<number, [number, string | null]>();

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

  /** Run Deezer lookups one at a time, spaced out, urgent ones first. */
  private queued(deezerId: string, urgent: boolean): Promise<DeezerArt> {
    return new Promise((resolve) => {
      (urgent ? this.urgent : this.normal).push(() => this.fetchArt(deezerId).then(resolve, () => resolve('retry')));
      void this.drain();
    });
  }

  private async drain() {
    if (this.draining) return;
    this.draining = true;
    for (let job; (job = this.urgent.shift() ?? this.normal.shift()); ) {
      await job();
      await new Promise((r) => setTimeout(r, this.gapMs));
    }
    this.draining = false;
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
   * Look a track up at Deezer and keep what came back: its preview link, its
   * cover, and its artist's picture when Deezer's artist is ours. False means
   * try again later. `urgent` is for previews, which jump the queue.
   */
  private lookUp(id: number, urgent = false): Promise<boolean> {
    return this.once(`${urgent ? 'p' : 't'}:${id}`, async () => {
      const key = String(id);
      const src = this.source.track(id);
      if (!src?.deezerId) {
        this.save('track_art', key, null);
        this.previews.set(id, [Date.now(), null]);
        return true;
      }
      const art = await this.queued(src.deezerId, urgent);
      if (art === 'retry') return false;
      if (art === 'missing') {
        this.save('track_art', key, null);
        this.previews.set(id, [Date.now(), null]);
        return true;
      }
      this.previews.set(id, [Date.now(), art.preview]);
      this.save('track_art', key, art.cover);
      if (art.artistPicture && !this.saved('artist_art', src.artistId) && sameName(art.artistName, src.artistName)) {
        this.save('artist_art', src.artistId, art.artistPicture);
      }
      return true;
    });
  }

  /**
   * A fresh preview link for a track: the link, null when Deezer has no
   * preview for it, or 'retry' when Deezer could not be asked just now (which
   * says nothing about the song).
   */
  async previewUrl(id: number): Promise<string | null | 'retry'> {
    const hit = this.previews.get(id);
    if (hit && Date.now() - hit[0] < PREVIEW_TTL_MS) return hit[1];
    if (!(await this.lookUp(id, true))) return 'retry';
    return this.previews.get(id)?.[1] ?? null;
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
