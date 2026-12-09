/*
 * Saved user data (US6): Elo ratings, the head-to-head matchups behind them,
 * 0-10 scores the user gives directly (US2), and playlists. Kept in its own writable SQLite file, apart from the
 * read-only catalogue in music_data/api_bundle/music.db.
 *
 * Every table is keyed by user_id. There are no accounts yet, so the server
 * always passes the same id (see `currentUser` in userRoutes.ts); adding auth
 * later only changes where that id comes from, not this schema.
 */
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_TUNING, SIGNALS, type Tuning } from './tuning';

export type Kind = 'songs' | 'artists';
export const KINDS: readonly Kind[] = ['songs', 'artists'];

export type Elo = Record<string, number>;
/** Item id -> the user's own 0-10 score. Separate from Elo: neither changes the other. */
export type Scores = Record<string, number>;

export const SCORE_MIN = 0;
export const SCORE_MAX = 10;

export interface Playlist {
  id: string;
  name: string;
  desc: string;
  ids: string[];
  color: string;
}

/** one item user ranked, and when its rating last changed (ISO time, UTC). */
export interface Activity {
  kind: Kind;
  id: string;
  at: string;
}

/** another account, as seen by the user asking. */
export interface Person {
  id: string;
  name: string;
  following: boolean;
  followsYou: boolean;
}

/** something a followed person ranked. `elo` is their rating, NOT reader's. */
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

export type MeanRating = { elo: number; n: number } | null;

/** where user stands among everyone who has ranked something, by how much they ranked. */
export interface Standing {
  position: number;
  of: number;
}

/** track's listening over a period. */
export interface PlayTotal {
  trackId: string;
  seconds: number;
  plays: number;
}

/** most accounts listed at once. 200 fornow. */
const PEOPLE_LIMIT = 200;

export interface UserState {
  /** False until something has been saved for this user, so the client knows to seed. */
  exists: boolean;
  songElo: Elo;
  artistElo: Elo;
  songScores: Scores;
  artistScores: Scores;
  /** Number of head-to-head matchups the user has answered. */
  comps: number;
  playlists: Playlist[];
  /** Recommender settings (see tuning.ts); the defaults until the user changes them. */
  tuning: Tuning;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ratings (
  user_id    TEXT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL CHECK (kind IN ('songs', 'artists')),
  item_id    TEXT NOT NULL,
  elo        REAL NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, kind, item_id)
);
CREATE TABLE IF NOT EXISTS scores (
  user_id    TEXT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL CHECK (kind IN ('songs', 'artists')),
  item_id    TEXT NOT NULL,
  score      INTEGER NOT NULL CHECK (score BETWEEN 0 AND 10),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, kind, item_id)
);
CREATE TABLE IF NOT EXISTS matchups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL CHECK (kind IN ('songs', 'artists')),
  winner     TEXT NOT NULL,
  loser      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS matchups_user ON matchups (user_id, id);
CREATE TABLE IF NOT EXISTS playlists (
  user_id  TEXT NOT NULL REFERENCES users(id),
  id       TEXT NOT NULL,
  position INTEGER NOT NULL,
  name     TEXT NOT NULL,
  descr    TEXT NOT NULL,
  color    TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS playlist_tracks (
  user_id     TEXT NOT NULL,
  playlist_id TEXT NOT NULL,
  position    INTEGER NOT NULL,
  track_id    TEXT NOT NULL,
  PRIMARY KEY (user_id, playlist_id, position),
  FOREIGN KEY (user_id, playlist_id) REFERENCES playlists (user_id, id) ON DELETE CASCADE
);
/* Accounts and who follows whom. Kept apart from users, which "reset" deletes along with a user's saved data. */
CREATE TABLE IF NOT EXISTS profiles (
  user_id    TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES profiles(user_id),
  followee_id TEXT NOT NULL REFERENCES profiles(user_id),
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee_id);
CREATE TABLE IF NOT EXISTS plays (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   TEXT NOT NULL REFERENCES users(id),
  track_id  TEXT NOT NULL,
  seconds   INTEGER NOT NULL CHECK (seconds > 0),
  played_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS plays_user ON plays (user_id, played_at);
CREATE TABLE IF NOT EXISTS rec_settings (
  user_id    TEXT PRIMARY KEY REFERENCES users(id),
  listeners  REAL NOT NULL,
  audio      REAL NOT NULL,
  genre      REAL NOT NULL,
  text       REAL NOT NULL,
  popularity REAL NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;

export class UserStore {
  readonly db: DatabaseSync;

  /** `path` is a file path, or ':memory:' for tests. */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  close() {
    this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private ensureUser(userId: string) {
    this.db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)').run(userId);
  }

  getState(userId: string): UserState {
    const exists = !!this.db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId);
    const ratings = this.db
      .prepare('SELECT kind, item_id, elo FROM ratings WHERE user_id = ?')
      .all(userId) as { kind: Kind; item_id: string; elo: number }[];
    const songElo: Elo = {};
    const artistElo: Elo = {};
    for (const r of ratings) (r.kind === 'songs' ? songElo : artistElo)[r.item_id] = r.elo;

    const scoreRows = this.db
      .prepare('SELECT kind, item_id, score FROM scores WHERE user_id = ?')
      .all(userId) as { kind: Kind; item_id: string; score: number }[];
    const songScores: Scores = {};
    const artistScores: Scores = {};
    for (const r of scoreRows) (r.kind === 'songs' ? songScores : artistScores)[r.item_id] = r.score;

    const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM matchups WHERE user_id = ?').get(userId) as { n: number };

    const pls = this.db
      .prepare('SELECT id, name, descr, color FROM playlists WHERE user_id = ? ORDER BY position')
      .all(userId) as { id: string; name: string; descr: string; color: string }[];
    const tracks = this.db
      .prepare('SELECT playlist_id, track_id FROM playlist_tracks WHERE user_id = ? ORDER BY playlist_id, position')
      .all(userId) as { playlist_id: string; track_id: string }[];
    const byPl = new Map<string, string[]>();
    for (const t of tracks) {
      const list = byPl.get(t.playlist_id) ?? [];
      list.push(t.track_id);
      byPl.set(t.playlist_id, list);
    }
    const playlists = pls.map((p) => ({ id: p.id, name: p.name, desc: p.descr, color: p.color, ids: byPl.get(p.id) ?? [] }));

    return { exists, songElo, artistElo, songScores, artistScores, comps: n, playlists, tuning: this.getTuning(userId) };
  }

  /** The user's recommender settings, or the defaults if none are saved. */
  getTuning(userId: string): Tuning {
    const row = this.db
      .prepare('SELECT listeners, audio, genre, text, popularity FROM rec_settings WHERE user_id = ?')
      .get(userId) as Record<string, number> | undefined;
    if (!row) return { weights: { ...DEFAULT_TUNING.weights }, popularity: DEFAULT_TUNING.popularity };
    return {
      weights: { listeners: row.listeners, audio: row.audio, genre: row.genre, text: row.text },
      popularity: row.popularity,
    };
  }

  /** Save the user's recommender settings, replacing any earlier ones. */
  setTuning(userId: string, t: Tuning) {
    this.tx(() => {
      this.ensureUser(userId);
      this.db
        .prepare(
          `INSERT INTO rec_settings (user_id, ${SIGNALS.join(', ')}, popularity) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET listeners = excluded.listeners, audio = excluded.audio,
             genre = excluded.genre, text = excluded.text, popularity = excluded.popularity, updated_at = CURRENT_TIMESTAMP`,
        )
        .run(userId, ...SIGNALS.map((k) => t.weights[k]), t.popularity);
    });
  }

  /**
   * make one kind's ratings equal `elo` (ratings are small, and undo can remove
   * entries). Rows whose rating did not change keep their `updated_at`, which
   * is what the activity feed orders by.
   */
  replaceRatings(userId: string, kind: Kind, elo: Elo) {
    this.tx(() => {
      this.ensureUser(userId);
      this.db
        .prepare('DELETE FROM ratings WHERE user_id = ? AND kind = ? AND item_id NOT IN (SELECT value FROM json_each(?))')
        .run(userId, kind, JSON.stringify(Object.keys(elo)));
      const upsert = this.db.prepare(
        `INSERT INTO ratings (user_id, kind, item_id, elo) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, kind, item_id) DO UPDATE SET elo = excluded.elo, updated_at = CURRENT_TIMESTAMP
         WHERE elo <> excluded.elo`,
      );
      for (const [id, value] of Object.entries(elo)) upsert.run(userId, kind, id, value);
    });
  }

  /** items whose rating changed most recently, newest first. */
  recentRatings(userId: string, limit: number): Activity[] {
    return this.db
      .prepare(
        `SELECT kind, item_id AS id, strftime('%Y-%m-%dT%H:%M:%SZ', updated_at) AS at
         FROM ratings WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT ?`,
      )
      .all(userId, limit) as unknown as Activity[];
  }

  /* ------------------------------------------------------------ social */

  /** create account on first sign-in. keep its name current. */
  saveProfile(userId: string, name: string) {
    this.db
      .prepare(
        `INSERT INTO profiles (user_id, name) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET name = excluded.name WHERE name <> excluded.name`,
      )
      .run(userId, name);
  }

  /** every other account, by name, with which way the follows go. */
  people(userId: string): Person[] {
    const rows = this.db
      .prepare(
        `SELECT p.user_id AS id, p.name,
                EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = p.user_id) AS following,
                EXISTS (SELECT 1 FROM follows WHERE follower_id = p.user_id AND followee_id = :me) AS followsYou
         FROM profiles p WHERE p.user_id <> :me ORDER BY p.name COLLATE NOCASE LIMIT ${PEOPLE_LIMIT}`,
      )
      .all({ me: userId }) as unknown as { id: string; name: string; following: number; followsYou: number }[];
    return rows.map((r) => ({ id: r.id, name: r.name, following: !!r.following, followsYou: !!r.followsYou }));
  }

  /** flase when either account does not exist (or they are the same one). */
  follow(userId: string, otherId: string): boolean {
    const known = this.db.prepare('SELECT COUNT(*) AS n FROM profiles WHERE user_id IN (?, ?)').get(userId, otherId) as { n: number };
    if (known.n !== 2) return false;
    this.db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').run(userId, otherId);
    return true;
  }

  unfollow(userId: string, otherId: string) {
    this.db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(userId, otherId);
  }

  /** what ppl the user follows ranked most recently, newest first. */
  friendFeed(userId: string, limit: number): FeedItem[] {
    return this.db
      .prepare(
        `SELECT p.user_id AS userId, p.name, r.kind, r.item_id AS id, r.elo,
                strftime('%Y-%m-%dT%H:%M:%SZ', r.updated_at) AS at
         FROM follows f
         JOIN profiles p ON p.user_id = f.followee_id
         JOIN ratings r ON r.user_id = f.followee_id
         WHERE f.follower_id = ? ORDER BY r.updated_at DESC, r.rowid DESC LIMIT ?`,
      )
      .all(userId, limit) as unknown as FeedItem[];
  }

  /** last song each followed person played, most recent first. ppl who have played nothing left out. */
  friendListening(userId: string): Listening[] {
    // w a lone MAX(), SQLite takes the other columns from the row that holds the maximum.
    return this.db
      .prepare(
        `SELECT p.user_id AS userId, p.name, pl.track_id AS trackId,
                strftime('%Y-%m-%dT%H:%M:%SZ', MAX(pl.played_at)) AS at
         FROM follows f
         JOIN profiles p ON p.user_id = f.followee_id
         JOIN plays pl ON pl.user_id = f.followee_id
         WHERE f.follower_id = ? GROUP BY f.followee_id ORDER BY at DESC`,
      )
      .all(userId) as unknown as Listening[];
  }

  /** how one song or artist is rated by the people the user follows, and by everyone. */
  ratingsOf(userId: string, kind: Kind, id: string): { friends: MeanRating; everyone: MeanRating } {
    const mean = (row: unknown): MeanRating => {
      const { elo, n } = row as { elo: number | null; n: number };
      return elo === null ? null : { elo, n };
    };
    return {
      friends: mean(
        this.db
          .prepare(
            `SELECT AVG(r.elo) AS elo, COUNT(*) AS n FROM ratings r
             JOIN follows f ON f.followee_id = r.user_id AND f.follower_id = ?
             WHERE r.kind = ? AND r.item_id = ?`,
          )
          .get(userId, kind, id),
      ),
      everyone: mean(this.db.prepare('SELECT AVG(elo) AS elo, COUNT(*) AS n FROM ratings WHERE kind = ? AND item_id = ?').get(kind, id)),
    };
  }

  /** position 1 has ranked the most songs and artists. Someone w nothing ranked comes after everyone who has. */
  standing(userId: string): Standing {
    return this.db
      .prepare(
        `WITH ranked AS (SELECT user_id, COUNT(*) AS n FROM ratings GROUP BY user_id),
              mine AS (SELECT COALESCE((SELECT n FROM ranked WHERE user_id = ?), 0) AS n)
         SELECT (SELECT COUNT(*) FROM ranked, mine WHERE ranked.n > mine.n) + 1 AS position,
                (SELECT COUNT(*) FROM ranked) + (SELECT n = 0 FROM mine) AS "of"`,
      )
      .get(userId) as unknown as Standing;
  }

  /** remove account and everything saved for it, including follows in both directions. */
  deleteAccount(userId: string) {
    this.reset(userId);
    this.tx(() => {
      this.db.prepare('DELETE FROM follows WHERE follower_id = ? OR followee_id = ?').run(userId, userId);
      this.db.prepare('DELETE FROM profiles WHERE user_id = ?').run(userId);
    });
  }

  /* ----------------------------------------------------------- listening */

  /** record that the user heard `seconds` of a track. */
  addPlay(userId: string, trackId: string, seconds: number) {
    this.tx(() => {
      this.ensureUser(userId);
      this.db.prepare('INSERT INTO plays (user_id, track_id, seconds) VALUES (?, ?, ?)').run(userId, trackId, seconds);
    });
  }

  /** listening per track over the last `days` days. */
  playsSince(userId: string, days: number): PlayTotal[] {
    return this.db
      .prepare(
        `SELECT track_id AS trackId, SUM(seconds) AS seconds, COUNT(*) AS plays
         FROM plays WHERE user_id = ? AND played_at >= datetime('now', ?) GROUP BY track_id`,
      )
      .all(userId, `-${days} days`) as unknown as PlayTotal[];
  }

  /** Give an item a 0-10 score, replacing any earlier one. */
  setScore(userId: string, kind: Kind, itemId: string, score: number) {
    this.tx(() => {
      this.ensureUser(userId);
      this.db
        .prepare(
          `INSERT INTO scores (user_id, kind, item_id, score) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id, kind, item_id) DO UPDATE SET score = excluded.score, updated_at = CURRENT_TIMESTAMP`,
        )
        .run(userId, kind, itemId, score);
    });
  }

  /** Remove an item's score. Returns false if it had none. */
  clearScore(userId: string, kind: Kind, itemId: string): boolean {
    const r = this.db.prepare('DELETE FROM scores WHERE user_id = ? AND kind = ? AND item_id = ?').run(userId, kind, itemId);
    return r.changes > 0;
  }

  /** Record one head-to-head result. Returns its id. */
  addMatchup(userId: string, kind: Kind, winner: string, loser: string): number {
    return this.tx(() => {
      this.ensureUser(userId);
      const r = this.db
        .prepare('INSERT INTO matchups (user_id, kind, winner, loser) VALUES (?, ?, ?, ?)')
        .run(userId, kind, winner, loser);
      return Number(r.lastInsertRowid);
    });
  }

  /** Remove the user's most recent matchup (for undo). Returns false if there was none. */
  deleteLastMatchup(userId: string): boolean {
    const r = this.db
      .prepare('DELETE FROM matchups WHERE id = (SELECT MAX(id) FROM matchups WHERE user_id = ?)')
      .run(userId);
    return r.changes > 0;
  }

  /** Replace every playlist, keeping the given order. */
  replacePlaylists(userId: string, playlists: Playlist[]) {
    this.tx(() => {
      this.ensureUser(userId);
      this.db.prepare('DELETE FROM playlists WHERE user_id = ?').run(userId);
      const insPl = this.db.prepare(
        'INSERT INTO playlists (user_id, id, position, name, descr, color) VALUES (?, ?, ?, ?, ?, ?)',
      );
      const insTr = this.db.prepare(
        'INSERT INTO playlist_tracks (user_id, playlist_id, position, track_id) VALUES (?, ?, ?, ?)',
      );
      playlists.forEach((p, i) => {
        insPl.run(userId, p.id, i, p.name, p.desc, p.color);
        p.ids.forEach((t, j) => insTr.run(userId, p.id, j, t));
      });
    });
  }

  /** Forget everything saved for a user (used by "reset" and tests). */
  reset(userId: string) {
    this.tx(() => {
      for (const t of ['rec_settings', 'plays', 'playlist_tracks', 'playlists', 'matchups', 'scores', 'ratings']) {
        this.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
      }
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    });
  }
}
