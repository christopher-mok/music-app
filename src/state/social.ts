/*
 * following: ppl on Crate. what the ones you follow ranked ( bell)
 * what they last played (friends). Kept in its own small
 * store, apart from the player and ranking state in crate.ts.
 */
import { loadSocial, saveFollow } from '../data/userApi';
import type { Social } from '../types';
import { createStore, useStore } from './store';

export type Panel = 'feed' | 'friends';

interface SocialState extends Social {
  /** open side panel, if any. */
  panel: Panel | null;
  /** time of newest feed item the user has looked at (ISO), to mark bell. */
  seenAt: string;
}

const SEEN_KEY = 'crate.feedSeen';
const REFRESH_MS = 60_000;

const store = createStore<SocialState>({
  people: [],
  feed: [],
  listening: [],
  standing: { position: 1, of: 1 },
  panel: null,
  seenAt: localStorage.getItem(SEEN_KEY) ?? '',
});

export const useSocial = () => {
  const s = useStore(store, (state) => state);
  // ISO times in one format compare correctly as text.
  return { ...s, unseen: !!s.feed.length && s.feed[0].at > s.seenAt };
};

export async function refreshSocial() {
  try {
    store.set(await loadSocial());
    if (store.get().panel === 'feed') markSeen();
  } catch (e) {
    console.error(e);
  }
}

/** load now keep fresh. Called once after sign-in. */
export function watchSocial() {
  void refreshSocial();
  setInterval(() => void refreshSocial(), REFRESH_MS);
}

function markSeen() {
  const seenAt = store.get().feed[0]?.at;
  if (!seenAt || seenAt === store.get().seenAt) return;
  localStorage.setItem(SEEN_KEY, seenAt);
  store.set({ seenAt });
}

/** open panel, or close if already open. */
export function togglePanel(panel: Panel) {
  store.set({ panel: store.get().panel === panel ? null : panel });
  if (store.get().panel) void refreshSocial();
  if (store.get().panel === 'feed') markSeen();
}

export const closePanel = () => store.set({ panel: null });

/** show at once.feed and listening lists follow when server answers. */
export function setFollowing(userId: string, following: boolean) {
  store.set({ people: store.get().people.map((p) => (p.id === userId ? { ...p, following } : p)) });
  saveFollow(userId, following);
  void refreshSocial();
}
