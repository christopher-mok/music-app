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

/** Item id -> the user's own 0-10 score (US2). Separate from Elo. */
export type Scores = Record<string, number>;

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

/** Why something was recommended: the rated artists, signals, and seed origins (US5). */
export interface Why {
  seeds: Array<{ id: string; name: string; signal: 'listeners' | 'audio' | 'genre' | 'text'; amount: number }>;
  sharedGenres: string[];
  /** Total of all positive contributions (the candidate's raw score). */
  total: number;
  /** Prompt words this candidate matched. */
  matched: string[];
  /** For each seed: where it came from (direct artist rating vs. average over songs). */
  seedsOrigin: Record<string, SeedInfo>;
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
