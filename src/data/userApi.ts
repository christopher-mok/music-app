import type { Elo, Kind, PreviewItem, Playlist, Scores, Taste, Tuning } from '../types';

/*
 * Client for the saved-preferences API (/api/me, see server/userRoutes.ts).
 * Writes go through one queue so they reach the server in the order they
 * were made (a vote and its undo must not swap places).
 */

export interface SavedState {
  /** False until something has been saved, so the app knows to seed. */
  exists: boolean;
  songElo: Elo;
  artistElo: Elo;
  songScores: Scores;
  artistScores: Scores;
  comps: number;
  playlists: Playlist[];
  tuning: Tuning;
}

export async function loadSaved(): Promise<SavedState> {
  const res = await fetch('/api/me');
  if (!res.ok) throw new Error(`/api/me failed with ${res.status}`);
  return (await res.json()) as SavedState;
}

let queue: Promise<void> = Promise.resolve();
let onError: (message: string) => void = () => {};

/** Called with a short message when a save fails. */
export function onSaveError(fn: (message: string) => void) {
  onError = fn;
}

function write(method: string, path: string, body?: unknown) {
  queue = queue.then(async () => {
    try {
      const json = body === undefined ? undefined : JSON.stringify(body);
      const res = await fetch(path, {
        method,
        // Lets a save started as the tab closes still finish; browsers cap keepalive bodies at 64 KB.
        keepalive: (json?.length ?? 0) < 60_000,
        headers: json === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: json,
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        throw new Error(`${method} ${path} failed with ${res.status}${detail.error ? `: ${detail.error}` : ''}`);
      }
    } catch (e) {
      console.error(e);
      onError('Could not save your changes.');
    }
  });
}

export const saveRatings = (kind: Kind, elo: Elo) => write('PUT', `/api/me/ratings/${kind}`, { elo });
/** Save a 0-10 score, or remove it with null. */
export const saveScore = (kind: Kind, id: string, score: number | null) =>
  score === null
    ? write('DELETE', `/api/me/scores/${kind}/${encodeURIComponent(id)}`)
    : write('PUT', `/api/me/scores/${kind}/${encodeURIComponent(id)}`, { score });
export const saveMatchup = (kind: Kind, winner: string, loser: string) => write('POST', '/api/me/matchups', { kind, winner, loser });
export const undoMatchup = () => write('DELETE', '/api/me/matchups/last');
export const savePlaylists = (playlists: Playlist[]) => write('PUT', '/api/me/playlists', { playlists });
export const saveTuning = (tuning: Tuning) => write('PUT', '/api/me/tuning', tuning);

/** What the ratings and settings say about the user's taste (server/taste.ts). Waits for pending saves. */
export async function loadTaste(): Promise<Taste> {
  await queue;
  const res = await fetch('/api/taste');
  if (!res.ok) throw new Error(`/api/taste failed with ${res.status}`);
  return (await res.json()) as Taste;
}

/** The top artists under draft settings, for the live preview. */
export async function loadPreview(t: Tuning, signal?: AbortSignal): Promise<{ coldStart: boolean; top: PreviewItem[] }> {
  const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(t.weights).map(([k, v]) => [k, String(v)])), popularity: String(t.popularity) });
  const res = await fetch(`/api/recommendations/preview?${q}`, { signal });
  if (!res.ok) throw new Error(`preview failed with ${res.status}`);
  return (await res.json()) as { coldStart: boolean; top: PreviewItem[] };
}

/** Resolves once every queued write has finished (used by tests and before reloads). */
export const flushSaves = () => queue;
