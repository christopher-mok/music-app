import { useEffect } from 'react';
import { createStore, useStore } from '../state/store';

/*
 * Cover art and artist pictures (server/art.ts). The server looks each one up
 * at Deezer the first time and remembers the link, so everything already
 * known arrives in one call at startup and only new items cost a lookup.
 */

type ArtKind = 'track' | 'artist';

/** id -> image link, or null when the item has none. Missing: not asked yet. */
const known: Record<ArtKind, Map<string, string | null>> = { track: new Map(), artist: new Map() };
const artStore = createStore({ v: 0 });
const bump = () => artStore.set({ v: artStore.get().v + 1 });

let loaded: Promise<void> | undefined;

/** Fetch every link the server already has. Safe to call more than once. */
export function loadArt(): Promise<void> {
  loaded ??= fetch('/api/art')
    .then((res) => {
      if (!res.ok) throw new Error(`/api/art failed with ${res.status}`);
      return res.json();
    })
    .then((all: { tracks: Record<string, string | null>; artists: Record<string, string | null> }) => {
      for (const [id, url] of Object.entries(all.tracks)) known.track.set(id, url);
      for (const [id, url] of Object.entries(all.artists)) known.artist.set(id, url);
      bump();
    })
    .catch(() => {
      // The API server may still be starting; the next call tries again.
      loaded = undefined;
    });
  return loaded;
}

/** How long an item must stay on screen before its image is looked up, so typing in search or scrolling past costs nothing. */
const SETTLE_MS = 400;
/** Lookups in flight at once. Kept low so a song's preview request never waits behind images. */
const MAX_ACTIVE = 3;

const waiting: { kind: ArtKind; id: string }[] = [];
const asked = new Set<string>();
let active = 0;

function pump() {
  while (active < MAX_ACTIVE && waiting.length) {
    const { kind, id } = waiting.shift()!;
    active++;
    fetch(`/api/art/${kind}/${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.json() : { url: null }))
      .then((body: { url: string | null }) => {
        known[kind].set(id, body.url);
        bump();
      })
      .catch(() => {
        // Leave it unknown; it can be asked again after a reload.
      })
      .finally(() => {
        active--;
        pump();
      });
  }
}

function request(kind: ArtKind, id: string) {
  const key = `${kind}:${id}`;
  if (asked.has(key)) return;
  asked.add(key);
  void loadArt().then(() => {
    if (known[kind].has(id)) return;
    waiting.push({ kind, id });
    pump();
  });
}

/** The image link for a track or artist once known; undefined until then, or when there is none. */
export function useArt(kind: ArtKind, id: string): string | undefined {
  useStore(artStore, (s) => s.v);
  const url = known[kind].get(id);
  useEffect(() => {
    if (!id || known[kind].has(id)) return;
    const timer = window.setTimeout(() => request(kind, id), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [kind, id]);
  return url ?? undefined;
}
