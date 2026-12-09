import {
  type ArtistPick,
  PLAYLIST_COLORS,
  artistOf,
  catalogStore,
  isPlayable,
  loadArtistTracks,
  loadArtistPicks,
  loadFeedPage,
  loadGenres,
  loadRecommendation,
  loadSeed,
  markUnplayable,
  trackOf,
} from '../data/catalog';
import { loadArt } from '../data/art';
import { flushSaves, loadSaved, loadTaste, logPlay, onSaveError, saveMatchup, savePlaylists, saveRatings, saveTuning, undoMatchup } from '../data/userApi';
import { type Bucket, type Placement, applyResult, eloForScore, opponent, pickPair, place, placed, settleHere, startPlacement, stepPlacement } from '../lib/elo';
import { PreviewSource, type AudioSource } from '../lib/player';
import { rand } from '../lib/util';
import { DEFAULT_TUNING, type Duel, type Elo, type Kind, type Modal, type Playlist, type Rec, type Screen, type Taste, type Tuning } from '../types';
import { createStore, useStore } from './store';

/*
 * App state and every action that changes it. Ratings, matchups and playlists
 * are saved through the API (see `autosave` and src/data/userApi.ts); the rest
 * (screen, queue, search) starts fresh on each load.
 */

type EloKey = 'songElo' | 'artistElo';
type SongRec = Extract<Rec, { type: 'song' }>;

/** `playFrom` while playing through the song feed. */
export const FEED = 'feed';
/** Load the next page when playback gets this close to the end of the feed. */
const FEED_AHEAD = 3;

interface UndoSnapshot {
  key: EloKey;
  elo: Elo;
  duel: Duel | null;
  focus: Placement | null;
  modal: Modal | null;
  note: string;
  comps: number;
  hl: State['hl'];
}

export interface State {
  /* navigation */
  screen: Screen;
  openPl: string;
  artistId: string;
  /** Where the current page sits in this tab's visit history, and the furthest page reached (for Back / Forward). */
  navIdx: number;
  navMax: number;
  /* search */
  searching: boolean;
  q: string;
  /* player (playback position lives in posStore) */
  cur: string;
  queue: string[];
  /** The playlist the queue was started from ('' when it was not a playlist), shown in the player. */
  playFrom: string;
  playing: boolean;
  vol: number;
  shuffle: boolean;
  repeat: boolean;
  /* visualizer */
  visualizer: boolean;
  /* ratings */
  songElo: Elo;
  artistElo: Elo;
  comps: number;
  /** The row that moved most recently, outlined on the Ratings page. */
  hl: { kind: Kind; id: string } | null;
  rateTab: Kind;
  /* popups + the ranking flow inside them */
  modal: Modal | null;
  duel: Duel | null;
  focus: Placement | null;
  note: string;
  undo: UndoSnapshot | null;
  /** The song just placed while working through the backlog, shown above the next one's question. */
  lastRanked: { id: string; votes: number } | null;
  /* startup */
  /** True once the seed has loaded. */
  ready: boolean;
  /** Set when the API server cannot be reached. */
  loadError: string;
  /** Songs from the seed, used by Home for "left to rank". */
  library: string[];
  /** Artists from the seed, used by Home's discover grid. */
  discover: string[];
  /** Short message shown in the player, e.g. a skipped song. */
  toast: string;
  /* recommendations */
  /** Genre chips (lower-case, as stored in the catalogue). */
  genres: string[];
  recBusy: boolean;
  recMode: 'song' | 'pl';
  genre: string;
  prompt: string;
  recs: Rec[];
  /** The endless song feed on the Recommendations page, oldest first. */
  feed: SongRec[];
  /** The genre and prompt the feed was started with; later pages keep using them. */
  feedQuery: { genre: string; prompt: string };
  feedBusy: boolean;
  /** The server has nothing left that is not already in the feed. */
  feedDone: boolean;
  /** The last page failed to load. */
  feedError: boolean;
  /** Home's "Picked for you" song, from the recommender. Kept until the user asks for another. */
  homePick: Extract<Rec, { type: 'song' }> | null;
  homePickBusy: boolean;
  /** True when the last attempt failed, so Home falls back to a local pick instead of retrying. */
  homePickFailed: boolean;
  /** Home's "Artists you might like", from the recommender: undefined until the first answer, null if it failed. */
  homeArtists: ArtistPick[] | null | undefined;
  /** Saved recommender settings. While a slider is being dragged, `tuning` is the draft. */
  tuning: Tuning;
  /** What the ratings and settings say (null until loaded). */
  taste: Taste | null;
  /* playlists */
  playlists: Playlist[];
  plCount: number;
}

const initial: State = {
  screen: 'home',
  openPl: '',
  artistId: '',
  navIdx: 0,
  navMax: 0,
  searching: false,
  q: '',
  cur: '',
  queue: [],
  playFrom: '',
  playing: false,
  vol: 0.7,
  shuffle: false,
  repeat: true,
  visualizer: false,
  songElo: {},
  artistElo: {},
  comps: 0,
  hl: null,
  rateTab: 'songs',
  modal: null,
  duel: null,
  focus: null,
  note: '',
  undo: null,
  lastRanked: null,
  ready: false,
  loadError: '',
  library: [],
  discover: [],
  toast: '',
  genres: [],
  recBusy: false,
  recMode: 'song',
  genre: 'Any',
  prompt: '',
  recs: [],
  feed: [],
  feedQuery: { genre: 'Any', prompt: '' },
  feedBusy: false,
  feedDone: false,
  feedError: false,
  homePick: null,
  homePickBusy: false,
  homePickFailed: false,
  homeArtists: undefined,
  tuning: DEFAULT_TUNING,
  taste: null,
  playlists: [],
  plCount: 0,
};

export const store = createStore<State>(initial);
/** Playback position, kept separate so the 5x-a-second tick only re-renders the player. */
export const posStore = createStore({ pos: 0, len: 30 });

/** The whole app state; also re-renders when the catalogue cache fills in. */
export const useCrate = () => {
  useStore(catalogStore, (c) => c.v);
  return useStore(store, (s) => s);
};
export const usePos = () => useStore(posStore, (s) => s.pos);
export const useLen = () => useStore(posStore, (s) => s.len);

const { get, set } = store;

export const eloKey = (kind: Kind): EloKey => (kind === 'songs' ? 'songElo' : 'artistElo');
export const labelOf = (kind: Kind, id: string) => (kind === 'songs' ? trackOf(id).title : artistOf(id).name);

/* ------------------------------------------------------------------- startup */

/** Highest n among user-made playlist ids (`u<n>`), so new ids never collide with saved ones. */
const highestUserPlaylist = (playlists: Playlist[]) =>
  playlists.reduce((n, p) => Math.max(n, /^u(\d+)$/.test(p.id) ? Number(p.id.slice(1)) : 0), 0);

/**
 * Load the starting state from the API: popular artists and their playable
 * songs to browse and rank, plus whatever this user has saved. A new user
 * has nothing ranked and no playlists.
 */
export async function init(attempt = 0): Promise<void> {
  try {
    void loadArt(); // pictures fill in when they arrive; nothing waits for them
    const [{ artistIds, trackIds }, genres, saved] = await Promise.all([loadSeed(), loadGenres(), loadSaved()]);
    set({
      ready: true,
      loadError: '',
      library: trackIds,
      discover: artistIds,
      genres,
      songElo: saved.songElo,
      artistElo: saved.artistElo,
      comps: saved.comps,
      playlists: saved.playlists,
      plCount: highestUserPlaylist(saved.playlists),
      cur: trackIds[0] ?? '',
      queue: trackIds,
      openPl: saved.playlists[0]?.id ?? '',
      artistId: artistIds[0] ?? '',
    });
    if (saved.tuning) set({ tuning: saved.tuning });
    syncHistory();
    autosave();
  } catch (e) {
    // `npm run dev` starts the API alongside Vite, so it may need a moment.
    if (attempt < 5) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      return init(attempt + 1);
    }
    console.error(e);
    set({ loadError: 'Could not reach the Crate API server. Start it with npm run dev (or npm run server).' });
  }
}

/** Fields saved to the server whenever they change. */
const SAVED = ['songElo', 'artistElo', 'playlists'] as const;
type SavedKey = (typeof SAVED)[number];
const SAVE_DELAY = 400;
let autosaving = false;
/** Sends the changes still waiting out SAVE_DELAY (set up by `autosave`). */
let flushPending = () => {};

/**
 * Resolves once the server has every change made so far. Call it before
 * asking the server for something that depends on the ratings, such as
 * recommendations, or it may answer from older ones.
 */
async function savesSettled() {
  flushPending();
  await flushSaves();
}

function saveField(key: SavedKey, s: State) {
  if (key === 'playlists') savePlaylists(s.playlists);
  else saveRatings(key === 'songElo' ? 'songs' : 'artists', s[key]);
}

/**
 * Watch the saved fields and send each one to the server shortly after it
 * changes (several votes in a row become one save).
 */
function autosave() {
  if (autosaving) return;
  autosaving = true;
  onSaveError(flash);
  let last = get();
  const timers: Partial<Record<SavedKey, number>> = {};
  const flush = () => {
    for (const k of SAVED) {
      if (timers[k] === undefined) continue;
      window.clearTimeout(timers[k]);
      timers[k] = undefined;
      saveField(k, get());
    }
  };
  store.subscribe(() => {
    const s = get();
    for (const k of SAVED) {
      if (s[k] === last[k]) continue;
      window.clearTimeout(timers[k]);
      timers[k] = window.setTimeout(() => {
        timers[k] = undefined;
        saveField(k, get());
      }, SAVE_DELAY);
    }
    last = s;
  });
  flushPending = flush;
  // Don't lose the last few changes when the tab closes.
  window.addEventListener('pagehide', flush);
}

let toastTimer: number | undefined;
function flash(toast: string) {
  set({ toast });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: '' }), 3500);
}

/* ---------------------------------------------------------------- navigation */

const SEARCH_OFF = { searching: false, q: '' };

/*
 * Page visits are recorded in the browser's own history (without changing the
 * address), so the Back / Forward buttons in the top bar, the browser's
 * buttons and a mouse's side buttons all walk the same list.
 */

/** What identifies a page: the screen, plus the playlist, artist or ratings tab it shows. */
type Place = Pick<State, 'screen' | 'openPl' | 'artistId' | 'rateTab'>;

const SCREENS: Screen[] = ['home', 'recs', 'ratings', 'playlists', 'playlist', 'artist', 'profile'];
const NAV_MAX_KEY = 'crate.navMax';

const placeOf = (s: State): Place => ({ screen: s.screen, openPl: s.openPl, artistId: s.artistId, rateTab: s.rateTab });

const samePlace = (a: Place, b: Place) =>
  a.screen === b.screen &&
  (a.screen !== 'playlist' || a.openPl === b.openPl) &&
  (a.screen !== 'artist' || a.artistId === b.artistId) &&
  (a.screen !== 'ratings' || a.rateTab === b.rateTab);

/** A place read back from a history entry, or null if the entry is not one of ours. */
function savedPlace(v: unknown): (Place & { idx: number }) | null {
  const e = v as Partial<Place & { idx: number }> | null;
  if (!e || typeof e.idx !== 'number' || !SCREENS.includes(e.screen as Screen)) return null;
  return {
    idx: e.idx,
    screen: e.screen as Screen,
    openPl: String(e.openPl ?? ''),
    artistId: String(e.artistId ?? ''),
    rateTab: e.rateTab === 'artists' ? 'artists' : 'songs',
  };
}

/**
 * Move to a page. A new place is added to the history; `replace` (or going
 * to the place already showing) rewrites the current entry instead.
 */
function navigate(to: Partial<Place>, extra: Partial<State> = {}, replace = false) {
  const s = get();
  const next = { ...placeOf(s), ...to };
  if (replace || samePlace(placeOf(s), next)) {
    window.history.replaceState({ idx: s.navIdx, ...next }, '');
    set({ ...next, ...extra });
    return;
  }
  const idx = s.navIdx + 1;
  window.history.pushState({ idx, ...next }, '');
  window.sessionStorage.setItem(NAV_MAX_KEY, String(idx));
  set({ ...next, ...extra, navIdx: idx, navMax: idx });
}

/** Line the app up with the history entry the tab is on: after a reload, or on first load. */
function syncHistory() {
  const saved = savedPlace(window.history.state);
  if (!saved) {
    window.history.replaceState({ idx: 0, ...placeOf(get()) }, '');
    window.sessionStorage.setItem(NAV_MAX_KEY, '0');
    return;
  }
  const { idx, ...place } = saved;
  const max = Number(window.sessionStorage.getItem(NAV_MAX_KEY));
  set({ ...place, navIdx: idx, navMax: Math.max(idx, Number.isFinite(max) ? max : 0) });
}

window.addEventListener('popstate', (e) => {
  const saved = savedPlace(e.state);
  if (!saved) return;
  const { idx, ...place } = saved;
  set({ ...place, navIdx: idx, navMax: Math.max(get().navMax, idx), modal: null, ...RANK_RESET, ...SEARCH_OFF });
});

export const goBack = () => window.history.back();
export const goForward = () => window.history.forward();

export function go(screen: Screen) {
  navigate({ screen }, SEARCH_OFF);
}
export function openPlaylist(id: string) {
  navigate({ screen: 'playlist', openPl: id }, { modal: null, ...SEARCH_OFF });
}
export function openArtist(id: string) {
  navigate({ screen: 'artist', artistId: id }, { modal: null, ...SEARCH_OFF });
}
export function showRatings(tab: Kind) {
  navigate({ screen: 'ratings', rateTab: tab }, SEARCH_OFF);
}
/** Switching tabs on the Ratings page is not a new page: Back leaves Ratings. */
export const setRateTab = (rateTab: Kind) => navigate({ rateTab }, {}, true);

/* -------------------------------------------------------------------- search */

export function openSearch() {
  if (!get().searching) set({ searching: true });
}
export function closeSearch() {
  set(SEARCH_OFF);
}
export const setQuery = (q: string) => set({ q, searching: true });

/* -------------------------------------------------------------------- player */

const source: AudioSource = new PreviewSource({
  onTime: (pos, len) => {
    // normal playback moves in small steps. bigger jump is a seek, which is not listening.
    const step = pos - posStore.get().pos;
    if (step > 0 && step < 2) heard += step;
    posStore.set({ pos, len });
  },
  onEnded: () => {
    logHeard();
    next(true);
  },
  onError: (message) => {
    loaded = ''; // so pressing play loads the song again
    set({ playing: false });
    flash(message);
  },
});
/** The track the audio source currently holds, so play/pause can resume it. */
let loaded = '';
/** sec of loaded track heard since was last logged. */
let heard = 0;
/** Anything shorter is a skip, not a listen. */
const MIN_HEARD_SECONDS = 5;

/** save what was heard of loaded track (for the listening stats), once. */
function logHeard() {
  if (loaded && heard >= MIN_HEARD_SECONDS) logPlay(loaded, Math.round(heard));
  heard = 0;
}
window.addEventListener('pagehide', logHeard);

async function start(id: string) {
  logHeard();
  loaded = id;
  posStore.set({ pos: 0, len: 30 });
  const result = await source.play(trackOf(id));
  if (result !== 'unavailable') return;
  markUnplayable(id);
  if (loaded !== id) return;
  loaded = '';
  flash(`No preview for “${trackOf(id).title}”, skipped.`);
  next(true);
}

/** Play a list from its first playable song. `from` is the playlist it belongs to, if any. */
export function playAll(list: string[], from = '') {
  const first = list.find(isPlayable);
  if (first) playTrack(first, list, from);
  else flash('None of these songs has a preview.');
}

/** Play an artist's songs from the first playable one, fetching the list first if needed. */
export async function playArtist(id: string) {
  audioTap(); // inside the click, before the wait, or the browser may refuse to start the sound
  try {
    const tracks = (await loadArtistTracks(id)).filter(isPlayable);
    if (tracks.length) playTrack(tracks[0], tracks);
    else flash(`None of ${artistOf(id).name}’s songs has a preview.`);
  } catch (e) {
    console.error(e);
    flash('Could not reach the Crate API server.');
  }
}

/**
 * Play a song. `list` becomes the queue (defaults to just this song); unplayable songs are dropped from it.
 * `from` is the playlist the list is, if any.
 */
export function playTrack(id: string, list?: string[], from = '') {
  if (!isPlayable(id)) {
    flash(`No preview available for “${trackOf(id).title}”.`);
    return;
  }
  const queue = (list && list.length ? list : [id]).filter((x) => x === id || isPlayable(x));
  set({ cur: id, queue, playFrom: from, playing: true });
  void start(id);
}

export function togglePlay() {
  const s = get();
  if (!s.cur) return;
  if (s.playing) {
    set({ playing: false });
    source.pause();
    return;
  }
  if (!isPlayable(s.cur)) return flash(`No preview available for “${trackOf(s.cur).title}”.`);
  set({ playing: true });
  if (loaded === s.cur) source.resume();
  else void start(s.cur);
}

function switchTo(id: string) {
  set({ cur: id });
  posStore.set({ pos: 0, len: 30 });
  if (get().playing) void start(id);
  else {
    source.pause();
    logHeard();
    loaded = '';
  }
}

function stop() {
  source.pause();
  set({ playing: false });
}

/** `auto` is true when a song ended (or was skipped) by itself, so repeat-off can stop at the end of the queue. */
export function next(auto = false) {
  const s = get();
  const queue = s.queue.filter((x) => x === s.cur || isPlayable(x));
  const others = queue.filter((x) => x !== s.cur);
  if (!others.length) {
    if (s.repeat && isPlayable(s.cur) && s.playing) void start(s.cur);
    else if (auto) stop();
    return;
  }
  if (s.shuffle) return switchTo(rand(others));
  const i = queue.indexOf(s.cur);
  if (i + 1 < queue.length) return switchTo(queue[i + 1]);
  if (s.repeat || !auto) return switchTo(queue[0]);
  stop();
  posStore.set({ pos: 0 });
}

export function prev() {
  const s = get();
  if (posStore.get().pos > 3) return seek(0);
  const queue = s.queue.filter((x) => x === s.cur || isPlayable(x));
  if (queue.length < 2) return seek(0);
  const i = Math.max(0, queue.indexOf(s.cur));
  switchTo(queue[(i - 1 + queue.length) % queue.length]);
}

export function playNext(id: string) {
  const s = get();
  if (id === s.cur) return set({ modal: null });
  if (!isPlayable(id)) {
    set({ modal: null });
    return flash(`No preview available for “${trackOf(id).title}”.`);
  }
  if (!s.cur) return set({ modal: null, cur: id, queue: [id] });
  const queue = s.queue.filter((x) => x !== id);
  queue.splice(queue.indexOf(s.cur) + 1, 0, id);
  set({ queue, modal: null });
}

export function seek(pos: number) {
  source.seek(pos);
  posStore.set({ pos });
}
export function setVolume(vol: number) {
  set({ vol });
  source.setVolume(vol);
}
/** change volume by `delta`. kept btwn 0 and 1 */
export function nudgeVolume(delta: number) {
  setVolume(Math.min(1, Math.max(0, Math.round((get().vol + delta) * 100) / 100)));
}
/** volume to return to when unmute */
let unmuted = initial.vol;
export function toggleMute() {
  const { vol } = get();
  if (vol > 0) unmuted = vol;
  setVolume(vol > 0 ? 0 : unmuted);
}
export const toggleShuffle = () => set({ shuffle: !get().shuffle });
export const toggleRepeat = () => set({ repeat: !get().repeat });
export const audioTap = () => source.tap();
export function toggleVisualizer() {
  const visualizer = !get().visualizer;
  if (visualizer) audioTap(); // inside the click, or Safari leaves the audio suspended
  set({ visualizer });
}

/** Playable songs after the current one, in order (up to 12). */
export function upcoming(s: State): string[] {
  const queue = s.queue.filter((x) => x === s.cur || isPlayable(x));
  const i = queue.indexOf(s.cur);
  return [...queue.slice(i + 1), ...(s.repeat ? queue.slice(0, Math.max(0, i)) : [])].slice(0, 12);
}

/* ------------------------------------------------------------------- ranking */

const RANK_RESET = { focus: null, duel: null, note: '', undo: null, lastRanked: null };

/** The placement's current comparison, on a random side. */
const duelFor = (p: Placement): Duel => (Math.random() < 0.5 ? { a: p.id, b: opponent(p) } : { a: opponent(p), b: p.id });

/**
 * State changes that end a placement: the item takes its slot and the popup
 * shows the result. In a backlog run with songs left, the popup goes straight
 * to the next song instead, with the result shown above its question.
 */
function finish(s: State, m: Extract<Modal, { type: 'rank' }>, p: Placement): Partial<State> {
  const key = eloKey(m.kind);
  const elo = place(s[key], p);
  const next = m.backlog ? s.library.find((id) => !(id in elo)) : undefined;
  return {
    [key]: elo,
    focus: null,
    duel: null,
    note: '',
    hl: { kind: m.kind, id: p.id },
    lastRanked: next ? { id: p.id, votes: m.votes } : null,
    modal: next ? { ...m, id: next, stage: 'seed', votes: 0 } : { ...m, stage: 'done' },
  } as Partial<State>;
}

/**
 * Open the ranking popup. With an id: ask for a first impression (the
 * bucket), then place the item in that bucket by binary search. Re-ranking
 * asks again, and the item keeps its old place until the new one is found.
 * Without an id: endless matchups between items already ranked.
 */
export function openRank(kind: Kind, id: string | null, backlog = false) {
  if (id) {
    set({ ...RANK_RESET, modal: { type: 'rank', kind, id, stage: 'seed', votes: 0, backlog } });
    return;
  }
  const elo = get()[eloKey(kind)];
  if (Object.keys(elo).length < 2) return flash(`Rank at least two ${kind} first.`);
  set({ ...RANK_RESET, modal: { type: 'rank', kind, id, stage: 'duel', votes: 0 }, duel: pickPair(elo, null) });
}

/** Answer the first-impression question and start comparing inside that bucket. */
export function seedRank(bucket: Bucket) {
  const s = get();
  const m = s.modal;
  if (!m || m.type !== 'rank' || !m.id) return;
  const p = startPlacement(s[eloKey(m.kind)], m.id, bucket);
  // Moving on: the previous song's result goes away, and its last pick can no longer be undone.
  const moved = { lastRanked: null, undo: null };
  // An empty bucket needs no comparisons.
  if (placed(p)) set({ ...moved, ...finish(s, m, p) });
  else set({ ...moved, modal: { ...m, stage: 'duel' }, focus: p, duel: duelFor(p) });
}

export function vote(win: string, lose: string) {
  const s = get();
  const m = s.modal;
  if (!m || m.type !== 'rank') return;
  const key = eloKey(m.kind);
  saveMatchup(m.kind, win, lose);
  const voted = {
    undo: { key, elo: s[key], duel: s.duel, focus: s.focus, modal: m, note: s.note, comps: s.comps, hl: s.hl },
    comps: s.comps + 1,
  };
  const counted = { ...m, votes: m.votes + 1 };

  if (s.focus) {
    const p = stepPlacement(s.focus, win === s.focus.id);
    if (placed(p)) set({ ...voted, ...finish(s, counted, p) });
    else set({ ...voted, focus: p, duel: duelFor(p), modal: counted });
    return;
  }

  const { elo, delta } = applyResult(s[key], win, lose);
  set({
    ...voted,
    [key]: elo,
    hl: { kind: m.kind, id: win },
    note: `${labelOf(m.kind, win)} +${delta}  ·  ${labelOf(m.kind, lose)} −${delta}`,
    duel: pickPair(elo, null),
    modal: counted,
  } as Partial<State>);
}

export function undoVote() {
  const u = get().undo;
  if (!u) return;
  undoMatchup();
  set({
    [u.key]: u.elo,
    undo: null,
    lastRanked: null,
    duel: u.duel,
    focus: u.focus,
    modal: u.modal,
    note: 'Last pick undone.',
    comps: u.comps,
    hl: u.hl,
  } as Partial<State>);
}

/** "Too close": while placing, settle next to the current opponent; otherwise deal another pair. */
export function skipDuel() {
  const s = get();
  const m = s.modal;
  if (!m || m.type !== 'rank') return;
  // No matchup is saved for a skip, so there is nothing for undo to take back.
  if (s.focus) set({ ...finish(s, m, settleHere(s.focus)), undo: null });
  else set({ duel: pickPair(s[eloKey(m.kind)], s.duel ? rand([s.duel.a, s.duel.b]) : null) });
}

/**
 * Set an item's ranking score (the 0-10 number from matchups) by hand. It is
 * stored as the Elo that shows that score, possibly in another bucket, so
 * it is saved like any rating and later matchups keep adjusting it.
 */
export function setRankScore(kind: Kind, id: string, value: number) {
  if (!Number.isFinite(value)) return;
  const key = eloKey(kind);
  const elo = get()[key];
  const next = eloForScore(value);
  if (elo[id] === next) return;
  set({ [key]: { ...elo, [id]: next }, hl: { kind, id }, undo: null } as Partial<State>);
}

/* -------------------------------------------------------------------- popups */

export const openSongMenu = (id: string) => set({ modal: { type: 'song', id } });
export const openQueue = () => set({ modal: { type: 'queue' } });
export const openNewPlaylist = () => set({ modal: { type: 'plname', mode: 'create' } });
export const openRenamePlaylist = (plId: string) => set({ modal: { type: 'plname', mode: 'rename', plId } });

export function closeModal(toRatings = false) {
  const m = get().modal;
  set({ modal: null, focus: null, duel: null, undo: null, lastRanked: null });
  if (toRatings && m && m.type === 'rank') showRatings(m.kind);
}

/* ----------------------------------------------------------------- playlists */

export function toggleInPlaylist(plId: string, trackId: string) {
  set({
    playlists: get().playlists.map((p) =>
      p.id !== plId
        ? p
        : { ...p, ids: p.ids.includes(trackId) ? p.ids.filter((x) => x !== trackId) : [...p.ids, trackId] },
    ),
  });
}

function addPlaylist(fields: Omit<Playlist, 'id'>): Playlist {
  const s = get();
  const n = s.plCount + 1;
  const playlist = { id: `u${n}`, ...fields };
  set({ plCount: n, playlists: [...s.playlists, playlist] });
  return playlist;
}

export function createPlaylist(name: string) {
  const color = PLAYLIST_COLORS[get().plCount % PLAYLIST_COLORS.length];
  const playlist = addPlaylist({ name, desc: 'Made by you', ids: [], color });
  openPlaylist(playlist.id);
}

export function renamePlaylist(plId: string, name: string) {
  set({ modal: null, playlists: get().playlists.map((p) => (p.id === plId ? { ...p, name } : p)) });
}

export function deletePlaylist(plId: string) {
  // Replace, so Back does not return to the page of a playlist that is gone.
  navigate({ screen: 'playlists' }, { modal: null, playlists: get().playlists.filter((p) => p.id !== plId) }, true);
}

/* ----------------------------------------------------------- recommendations */

export const setRecMode = (recMode: State['recMode']) => set({ recMode });
export const setGenre = (genre: string) => set({ genre });
export const setPrompt = (prompt: string) => set({ prompt });

/** Generate a playlist (the song mode is the feed, below). */
export async function runRec() {
  const s = get();
  if (s.recBusy) return;
  set({ recBusy: true });
  try {
    await savesSettled();
    const entry = await loadRecommendation('playlist', 'Any', s.prompt, []);
    if (entry) set({ recs: [entry, ...get().recs].slice(0, 6) });
    else flash('Nothing playable came back.');
  } catch (e) {
    console.error(e);
    flash('Could not reach the Crate API server.');
  } finally {
    set({ recBusy: false });
  }
}

/* --------------------------------------------------------------- song feed */

/** Bumped on every restart, so a page still loading for the old feed is dropped. */
let feedGen = 0;

/** Start the feed over with the current genre and prompt. */
export function startFeed() {
  feedGen++;
  const { genre, prompt } = get();
  set({ feed: [], feedQuery: { genre, prompt }, feedBusy: false, feedDone: false, feedError: false });
  void loadMoreFeed();
}

/**
 * Add the next page to the feed. While the feed is what's playing, the queue
 * follows it, keeping the current song at the front if a restart dropped it.
 */
export async function loadMoreFeed() {
  const s = get();
  if (s.feedBusy || s.feedDone) return;
  const gen = feedGen;
  set({ feedBusy: true, feedError: false });
  try {
    await savesSettled();
    const page = await loadFeedPage(s.feedQuery.genre, s.feedQuery.prompt, s.feed.map((r) => r.id));
    if (gen !== feedGen) return;
    const feed = [...get().feed, ...page.items];
    set({ feed, feedDone: page.done });
    const now = get();
    if (now.playFrom === FEED) {
      const ids = feed.map((r) => r.id);
      set({ queue: ids.includes(now.cur) ? ids : [now.cur, ...ids] });
    }
  } catch (e) {
    console.error(e);
    if (gen === feedGen) set({ feedError: true });
  } finally {
    if (gen === feedGen) set({ feedBusy: false });
  }
}

/** Play a song from the feed, with the rest of the feed as the queue. */
export function playFromFeed(id: string) {
  playTrack(
    id,
    get().feed.map((r) => r.id),
    FEED,
  );
}

// Keep the music going: load more when playback nears the end of the feed.
store.subscribe(() => {
  const s = get();
  if (s.playFrom !== FEED || s.feedBusy || s.feedDone || s.feedError) return;
  const i = s.feed.findIndex((r) => r.id === s.cur);
  if (i >= 0 && i >= s.feed.length - FEED_AHEAD) void loadMoreFeed();
});

/** Load a new "Picked for you" song for Home, skipping the current one. */
export async function loadHomePick() {
  const s = get();
  if (s.homePickBusy) return;
  set({ homePickBusy: true });
  try {
    const exclude = s.homePick ? [s.homePick.id] : [];
    await savesSettled();
    const rec = await loadRecommendation('song', 'Any', '', exclude);
    set({ homePick: rec?.type === 'song' ? rec : null, homePickFailed: !rec });
  } catch (e) {
    console.error(e);
    set({ homePickFailed: true });
  } finally {
    set({ homePickBusy: false });
  }
}

let homeArtistsRequest = 0;
/**
 * Reload Home's recommended artists. The old list stays on screen until the
 * new one arrives, and later calls win over earlier ones still in flight.
 * An empty list means a cold start: Home shows popular artists instead.
 */
export async function loadHomeArtists() {
  const n = ++homeArtistsRequest;
  try {
    await savesSettled();
    const { picks } = await loadArtistPicks(8);
    if (n === homeArtistsRequest) set({ homeArtists: picks });
  } catch (e) {
    console.error(e);
    if (n === homeArtistsRequest) set({ homeArtists: null });
  }
}

/** Change the draft settings (while a slider moves). Nothing is saved until `commitTuning`. */
export const draftTuning = (tuning: Tuning) => set({ tuning });

/** Save the settings and refresh the taste summary, which describes them. */
export function commitTuning(tuning: Tuning = get().tuning) {
  set({ tuning });
  saveTuning(tuning);
  void refreshTaste();
}

let tasteRequest = 0;
/** Reload "your taste in words". Later calls win over earlier ones still in flight. */
export async function refreshTaste() {
  const n = ++tasteRequest;
  try {
    const taste = await loadTaste();
    if (n === tasteRequest) set({ taste });
  } catch (e) {
    console.error(e);
  }
}

/** Save the newest generated playlist to the user's playlists. */
export function saveRec() {
  const s = get();
  const r = s.recs[0];
  if (!r || r.type !== 'pl' || r.saved) return;
  addPlaylist({
    name: r.name,
    desc: r.prompt ? `Generated from “${r.prompt}”` : 'Generated random mix',
    ids: [...r.ids],
    color: '#111418',
  });
  set({ recs: [{ ...r, saved: true }, ...s.recs.slice(1)] });
}

/** Bring an earlier result back to the top. */
export function reopenRec(index: number) {
  const list = [...get().recs];
  const [entry] = list.splice(index, 1);
  if (entry) set({ recs: [entry, ...list] });
}
