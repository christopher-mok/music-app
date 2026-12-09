export type Kind = 'songs' | 'artists';

export interface Artist {
  /** MusicBrainz id. */
  id: string;
  name: string;
  /** Top genre, for display ('' when unknown). */
  genre: string;
  /** Up to five genres, strongest first; used by search and recommendations. */
  genres: string[];
  /** Cover / avatar colour, derived from the id. */
  color: string;
  /** Lighter companion colour used for the cover shape. */
  tint: string;
}

export interface Track {
  /** Bundle track id, as a string. */
  id: string;
  title: string;
  artistId: string;
  /** Full-song duration in seconds (0 when unknown). Previews are 30s. */
  dur: number;
  /** Whether a Deezer preview exists, so the song can be played. */
  hasPreview: boolean;
  /** Used to vary cover art. */
  n: number;
}

export interface Playlist {
  id: string;
  name: string;
  desc: string;
  ids: string[];
  color: string;
}

export type Elo = Record<string, number>;

export type Screen = 'home' | 'recs' | 'ratings' | 'playlists' | 'playlist' | 'artist' | 'profile';

export type Modal =
  | {
      type: 'rank';
      kind: Kind;
      id: string | null;
      stage: 'seed' | 'duel' | 'done';
      votes: number;
      /** Working through the unranked songs: finishing one opens the next. */
      backlog?: boolean;
    }
  | { type: 'song'; id: string }
  | { type: 'queue' }
  | { type: 'plname'; mode: 'create' | 'rename'; plId?: string };

/** Seed info with origin tracking for transparent explanations. */
export interface SeedInfo {
  via: 'artist' | 'songs';
  songCount?: number;
}

export type Signal = 'listeners' | 'audio' | 'genre' | 'text';
export const SIGNALS: readonly Signal[] = ['listeners', 'audio', 'genre', 'text'];

/** Recommender settings (server/tuning.ts). Weights are 0-100 and used as shares. */
export interface Tuning {
  weights: Record<Signal, number>;
  /** -0.5 (popular artists boosted) to 0.9 (the most popular loses 90%). */
  popularity: number;
}

export const DEFAULT_TUNING: Tuning = { weights: { listeners: 40, audio: 30, genre: 20, text: 10 }, popularity: 0.15 };
export const POPULARITY_MIN = -0.5;
export const POPULARITY_MAX = 0.9;

/** One seed artist's part of a score, split by signal. */
export interface SeedPart {
  id: string;
  name: string;
  via: 'artist' | 'songs' | null;
  parts: Partial<Record<Signal, number>>;
  total: number;
}

/** The whole score as a waterfall (server/recommend.ts `Breakdown`). */
export interface Breakdown {
  seeds: SeedPart[];
  others: { count: number; parts: Partial<Record<Signal, number>>; total: number };
  negative: SeedPart[];
  base: number;
  popularity: number | null;
  popularityFactor: number;
  promptFactor: number;
  score: number;
  weights: Record<Signal, number>;
}

/** A candidate in the live tuning preview. */
export interface PreviewItem {
  id: string;
  name: string;
  genres: string[];
  score: number;
  bySignal: Partial<Record<Signal, number>>;
}

export interface GenreStat {
  genre: string;
  n: number;
  loved: number;
  disliked: number;
  mean: number;
}

/** "Your taste in words" (server/taste.ts). */
export interface Taste {
  rated: number;
  enough: boolean;
  agreement: Record<Signal, { value: number | null; n: number }>;
  strongest: Signal | null;
  suggested: Record<Signal, number> | null;
  genres: { loved: GenreStat[]; avoided: GenreStat[] };
  mainstream: { mean: number; n: number; lean: 'mainstream' | 'balanced' | 'underground' } | null;
  ratings: string[];
  tuning: string[];
}

/** Why something was recommended: the rated artists, signals, and seed origins (US5). */
export interface Why {
  seeds: Array<{ id: string; name: string; signal: Signal; amount: number }>;
  sharedGenres: string[];
  /** Total of all positive contributions (the candidate's raw score). */
  total: number;
  /** Prompt words this candidate matched. */
  matched: string[];
  /** For each seed: where it came from (direct artist rating vs. average over songs). */
  seedsOrigin: Record<string, SeedInfo>;
  /** Every part of the score. Missing on recommendations saved before it existed. */
  breakdown?: Breakdown;
}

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

export interface Duel {
  a: string;
  b: string;
}

/** one item user ranked and when its rating last changed (server/userStore.ts). */
export interface Activity {
  kind: Kind;
  id: string;
  /** ISO time. */
  at: string;
}

export interface Top {
  /** Artist id, genre name or country code. */
  key: string;
  seconds: number;
}

/** waht the user played over the last `days` days (server/stats.ts). */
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

/** another account, as seen by the signed-in user (server/userStore.ts). */
export interface Person {
  id: string;
  name: string;
  following: boolean;
  followsYou: boolean;
}

/** something a followed person ranked. `elo` is their rating */
export interface FeedItem extends Activity {
  userId: string;
  name: string;
  elo: number;
}

/** last song a followed person played. */
export interface Listening {
  userId: string;
  name: string;
  trackId: string;
  at: string;
}

/** where the user stands among everyone who has ranked something, by how much they ranked. */
export interface Standing {
  position: number;
  of: number;
}

export interface Social {
  people: Person[];
  feed: FeedItem[];
  listening: Listening[];
  standing: Standing;
}

export type MeanRating = { elo: number; n: number } | null;

/** How one song or artist is rated by the people you follow, and by everyone. */
export interface ItemRatings {
  friends: MeanRating;
  everyone: MeanRating;
}
