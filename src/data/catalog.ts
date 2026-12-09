import { authFetch } from '../lib/auth';
import { createStore } from '../state/store';
import type { Artist, Rec, Track } from '../types';

/*
 * Client-side catalogue: a cache over the Crate API server (server/index.ts),
 * which reads the music_data bundle. Nothing is preloaded. Items arrive from
 * API calls, and `artistOf` / `trackOf` request anything missing in the
 * background and return a placeholder until it lands.
 */

export const ARTISTS: Record<string, Artist> = {};
export const TRACKS: Record<string, Track> = {};
/** Each artist's songs, playable first, once fetched. */
const ARTIST_TRACKS: Record<string, string[]> = {};

/** Bumped whenever the cache changes, so subscribed components re-render. */
export const catalogStore = createStore({ v: 0 });
const bump = () => catalogStore.set({ v: catalogStore.get().v + 1 });

/* ------------------------------------------------------------------ colours */

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Stable cover colours from the artist id (the bundle has no artwork). */
function colours(id: string): { color: string; tint: string } {
  const hue = hash(id) % 360;
  return { color: `hsl(${hue} 55% 38%)`, tint: `hsl(${hue} 80% 80%)` };
}

/* ------------------------------------------------------------------- ingest */

interface ArtistDTO {
  id: string;
  name: string;
  genres: string[];
}
type TrackDTO = Omit<Track, 'n'>;
export interface Bundle {
  artists: ArtistDTO[];
  tracks: TrackDTO[];
}

const titleCase = (g: string) => g.replace(/\b[a-z]/g, (c) => c.toUpperCase());

function ingest(b: Bundle) {
  for (const a of b.artists) {
    ARTISTS[a.id] = { id: a.id, name: a.name, genres: a.genres, genre: titleCase(a.genres[0] ?? ''), ...colours(a.id) };
  }
  for (const t of b.tracks) TRACKS[t.id] = { ...t, n: Number(t.id) || 0 };
  bump();
}

/* --------------------------------------------------------------------- http */

async function get<T>(path: string): Promise<T> {
  const res = await authFetch(path);
  if (!res.ok) throw new Error(`${path} failed with ${res.status}`);
  return (await res.json()) as T;
}

const q = encodeURIComponent;

/* -------------------------------------------------- lookups with lazy fetch */

const pendingTracks = new Set<string>();
const pendingArtists = new Set<string>();
const inflight = new Set<string>();
let flushQueued = false;

/** Batch every missing id requested during one render into one call per kind. */
function queueFetch() {
  if (flushQueued) return;
  flushQueued = true;
  queueMicrotask(() => {
    flushQueued = false;
    const tracks = [...pendingTracks].filter((id) => !inflight.has(`t:${id}`));
    const artists = [...pendingArtists].filter((id) => !inflight.has(`a:${id}`));
    pendingTracks.clear();
    pendingArtists.clear();
    const load = (kind: 't' | 'a', ids: string[], path: string) => {
      if (!ids.length) return;
      ids.forEach((id) => inflight.add(`${kind}:${id}`));
      get<Bundle>(path)
        .then(ingest)
        .catch((e) => console.error(e))
        .finally(() => ids.forEach((id) => inflight.delete(`${kind}:${id}`)));
    };
    load('t', tracks, `/api/tracks?ids=${tracks.map(q).join(',')}`);
    load('a', artists, `/api/artists?ids=${artists.map(q).join(',')}`);
  });
}

const blankArtist = (id: string): Artist => ({ id, name: '…', genre: '', genres: [], color: '#C9CDD3', tint: '#E6E8EB' });
const blankTrack = (id: string): Track => ({ id, title: 'Loading…', artistId: '', dur: 0, hasPreview: false, n: 0 });

export function artistOf(id: string): Artist {
  const a = ARTISTS[id];
  if (a) return a;
  if (id) {
    pendingArtists.add(id);
    queueFetch();
  }
  return blankArtist(id);
}

export function trackOf(id: string): Track {
  const t = TRACKS[id];
  if (t) return t;
  if (id) {
    pendingTracks.add(id);
    queueFetch();
  }
  return blankTrack(id);
}

/** True once the track is cached and has a preview to play. */
export const isPlayable = (id: string) => !!TRACKS[id]?.hasPreview;

/** Deezer had no preview after all (e.g. removed since the bundle was built). */
export function markUnplayable(id: string) {
  const t = TRACKS[id];
  if (t?.hasPreview) {
    TRACKS[id] = { ...t, hasPreview: false };
    bump();
  }
}

/* -------------------------------------------------------------- API calls */

/** Popular artists with a few playable songs each, used for the starting state. */
export async function loadSeed(): Promise<{ artistIds: string[]; trackIds: string[] }> {
  const b = await get<Bundle>('/api/seed?artists=12&per=2');
  ingest(b);
  return { artistIds: b.artists.map((a) => a.id), trackIds: b.tracks.map((t) => t.id) };
}

/** An artist's song ids (playable first). Undefined until fetched. */
export function tracksByArtist(id: string): string[] | undefined {
  const cached = ARTIST_TRACKS[id];
  if (cached) return cached;
  if (id && !inflight.has(`at:${id}`)) {
    inflight.add(`at:${id}`);
    get<Bundle>(`/api/artists/${q(id)}/tracks`)
      .then((b) => {
        ARTIST_TRACKS[id] = b.tracks.map((t) => t.id);
        ingest(b);
      })
      .catch((e) => console.error(e))
      .finally(() => inflight.delete(`at:${id}`));
  }
  return undefined;
}

/** An artist's song ids (playable first), fetched if not already here. */
export async function loadArtistTracks(id: string): Promise<string[]> {
  const cached = ARTIST_TRACKS[id];
  if (cached) return cached;
  const b = await get<Bundle>(`/api/artists/${q(id)}/tracks`);
  ARTIST_TRACKS[id] = b.tracks.map((t) => t.id);
  ingest(b);
  return ARTIST_TRACKS[id];
}

export interface ArtistDetails {
  info: {
    type: string | null;
    country: string | null;
    beginYear: number | null;
    endYear: number | null;
    /** popl percentile. 0 to 1 */
    popularity: number | null;
  };
  /** Ids of the closest artists. best first */
  similar: string[];
}

const ARTIST_DETAILS: Record<string, ArtistDetails> = {};

/** artist's facts & similar artists. unefined until fetched */
export function detailsOf(id: string): ArtistDetails | undefined {
  const cached = ARTIST_DETAILS[id];
  if (cached) return cached;
  if (id && !inflight.has(`ad:${id}`)) {
    inflight.add(`ad:${id}`);
    get<Bundle & ArtistDetails>(`/api/artists/${q(id)}/details`)
      .then((b) => {
        ARTIST_DETAILS[id] = { info: b.info, similar: b.similar };
        ingest(b);
      })
      .catch((e) => console.error(e))
      .finally(() => inflight.delete(`ad:${id}`));
  }
  return undefined;
}

export interface SearchResult {
  songs: string[];
  artists: string[];
}

export async function search(query: string): Promise<SearchResult> {
  const r = await get<Bundle & { artistIds: string[] }>(`/api/search?q=${q(query)}&limit=12`);
  ingest(r);
  return { songs: r.tracks.map((t) => t.id), artists: r.artistIds };
}

/** A recommendation from the server (server/recommend.ts). `rec` is null when nothing playable was found. */
export async function loadRecommendation(mode: 'song' | 'playlist', genre: string, prompt: string, exclude: string[]) {
  const b = await get<Bundle & { rec: Rec | null; coldStart: boolean }>(
    `/api/recommendations?mode=${mode}&genre=${q(genre)}&prompt=${q(prompt)}&exclude=${q(exclude.join(','))}`,
  );
  ingest(b);
  // Kept on the rec so the page can say a pick is not personalised (US5).
  return b.rec && { ...b.rec, coldStart: b.coldStart };
}

/** The next page of the endless song feed. `exclude` is every song already in it. */
export async function loadFeedPage(genre: string, prompt: string, exclude: string[]) {
  const b = await get<Bundle & { items: Extract<Rec, { type: 'song' }>[]; done: boolean }>(
    `/api/recommendations/feed?genre=${q(genre)}&prompt=${q(prompt)}&exclude=${q(exclude.slice(-500).join(','))}`,
  );
  ingest(b);
  return { items: b.items, done: b.done };
}

/** A recommended artist for Home (server/recommend.ts `recommendArtists`). */
export interface ArtistPick {
  id: string;
  /** Rated artists that pulled it in most, biggest first. */
  because: string[];
  /** A few playable songs by it that the user has not rated. */
  tracks: string[];
}

/** The top recommended artists. `picks` is empty on a cold start. */
export async function loadArtistPicks(n: number): Promise<{ coldStart: boolean; picks: ArtistPick[] }> {
  const b = await get<Bundle & { coldStart: boolean; picks: ArtistPick[] }>(`/api/recommendations/artists?n=${n}`);
  ingest(b);
  return { coldStart: b.coldStart, picks: b.picks };
}

/** The most common genres in the catalogue (lower-case). */
export const loadGenres = () => get<string[]>('/api/genres?limit=16');

/** A fresh 30s Deezer preview URL, or null if Deezer has none. Throws when the lookup itself failed. */
export async function previewUrl(trackId: string): Promise<string | null> {
  const r = await get<{ url: string | null }>(`/api/preview/${q(trackId)}`);
  return r.url;
}

/* ---------------------------------------------------------------- constants */

/** Offsets for the circle on each generated cover, cycled by track number. */
export const COVER_SPOTS: Array<[string, string]> = [
  ['-20%', '-20%'],
  ['50%', '-25%'],
  ['45%', '50%'],
  ['-25%', '45%'],
  ['15%', '15%'],
  ['55%', '15%'],
];

export const PLAYLIST_COLORS = ['#35607E', '#A3336B', '#2E7D5B', '#8A5A12'];

/* shown in greetings and avatars. default is for running without accounts. */
export const USER = { name: 'Chris', initial: 'C' };

/** called once at sign-in, before any page renders (see AuthGate). */
export function setUserName(fullName: string) {
  USER.name = fullName.trim().split(/\s+/)[0] || USER.name;
  USER.initial = USER.name[0].toUpperCase();
}
