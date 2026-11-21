import { artistOf, trackOf } from '../data/catalog';
import type { Rec } from '../types';
import { rand } from './util';

/*
 * Placeholder recommender: keyword matching of the prompt against each song's
 * title, artist and artist genres, over a random pool of playable songs from
 * the API. It ignores the user's ratings. Replace it with the real recommender;
 * the UI only depends on the `Rec` shapes returned here.
 */

const STOP = new Set([
  'the', 'and', 'for', 'with', 'songs', 'song', 'music', 'playlist', 'some', 'that', 'like', 'feel', 'feels',
  'vibe', 'vibes', 'something', 'from', 'after', 'while', 'when', 'into', 'long', 'home', 'want', 'make', 'give',
]);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/r&b/g, 'rnb')
    .replace(/hip-hop|hip hop/g, 'hiphop')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** The prompt tokens that a song matches. */
export function match(id: string, toks: string[]): string[] {
  const t = trackOf(id);
  const a = artistOf(t.artistId);
  const words = [
    ...a.genres.flatMap((g) => tokens(g.replace(/[\s-]+/g, ' ')).concat(tokens(g.replace(/[\s-]+/g, '')))),
    ...tokens(a.name),
    ...tokens(t.title),
  ];
  return toks.filter((k) => words.some((w) => w.startsWith(k) || k.startsWith(w)));
}

const titleCase = (g: string) => g.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** One random song from `pool`, narrowed by a free-text vibe. Null if the pool is empty. */
export function spinSong(pool: string[], genre: string, vibe: string, avoidId?: string): Rec | null {
  let ids = pool;
  if (avoidId && ids.length > 1) ids = ids.filter((id) => id !== avoidId);
  if (!ids.length) return null;
  const toks = tokens(vibe);
  const where = genre === 'Any' ? 'the whole library' : titleCase(genre);

  let best = 0;
  let top: string[] = [];
  for (const id of ids) {
    const n = match(id, toks).length;
    if (n > best) {
      best = n;
      top = [id];
    } else if (n === best && n > 0) {
      top.push(id);
    }
  }

  if (best > 0) {
    const id = rand(top);
    return { type: 'song', id, reason: `Random pick among ${top.length} in ${where} matching “${match(id, toks).join('”, “')}”.` };
  }
  return {
    type: 'song',
    id: rand(ids),
    reason: toks.length
      ? `Nothing sampled from ${where} matched that vibe, so this is a straight random pull.`
      : `Straight random pull from ${where}.`,
  };
}

const PLAYLIST_LENGTH = 8;

/** Eight songs for a prompt: best matches first, random filler after. Null if the pool is empty. */
export function generatePlaylist(pool: string[], prompt: string): Rec | null {
  if (!pool.length) return null;
  const text = prompt.trim();
  const toks = tokens(text);
  const picks = pool
    .map((id) => ({ id, n: match(id, toks).length, r: Math.random() }))
    .sort((x, y) => y.n - x.n || x.r - y.r)
    .slice(0, PLAYLIST_LENGTH);
  const hits = picks.filter((p) => p.n > 0).length;
  const count = picks.length;
  const note = !text
    ? `No prompt given, so these are ${count} random songs.`
    : hits === count
      ? `All ${count} match words in your prompt.`
      : hits > 0
        ? `${hits} of ${count} match words in your prompt. The rest fill it out.`
        : `Nothing matched that prompt, so these are ${count} random songs.`;
  return {
    type: 'pl',
    name: text ? (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 40) : 'Random mix',
    note,
    ids: picks.map((p) => p.id),
    prompt: text,
    saved: false,
  };
}
