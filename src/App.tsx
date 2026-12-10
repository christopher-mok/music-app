import { useEffect, useRef } from 'react';
import { Dialogs } from './components/Dialogs';
import { MilkdropVisualizer } from './components/MilkdropVisualizer';
import { PlayerBar } from './components/PlayerBar';
import { SearchOverlay, TopBar } from './components/Search';
import { Sidebar, TabBar } from './components/Sidebar';
import { ArtistPage } from './pages/ArtistPage';
import { Home } from './pages/Home';
import { PlaylistDetail, Playlists } from './pages/Playlists';
import { Profile } from './pages/Profile';
import { Ratings } from './pages/Ratings';
import { Recommendations } from './pages/Recommendations';
import { artistOf } from './data/catalog';
import { useCrate } from './state/crate';
import type { Screen } from './types';
import { SocialPanel } from './components/SocialPanel';
import { useShortcuts } from './lib/shortcuts';

const PAGES: Record<Screen, () => JSX.Element> = {
  home: Home,
  recs: Recommendations,
  ratings: Ratings,
  playlists: Playlists,
  playlist: PlaylistDetail,
  artist: ArtistPage,
  profile: Profile,
};

/** Tab title per screen. Playlist and artist pages use their heading (the playlist or artist name). */
const TITLES: Partial<Record<Screen, string>> = {
  home: 'Home',
  recs: 'Recommendations',
  ratings: 'Ratings',
  playlists: 'Playlists',
  profile: 'Your profile',
};

/** Pages you click into (rather than reach from the sidebar) slide in from the right. */
const DRILL_IN: Screen[] = ['playlist', 'artist', 'profile'];

export default function App() {
  const { screen, openPl, artistId, searching, visualizer, playlists, ready } = useCrate();
  const scroller = useRef<HTMLDivElement>(null);
  useShortcuts();
  const Page = PAGES[screen];
  // A new key replays the slide when moving between two playlists or two artists.
  const pageKey = `${screen}:${screen === 'playlist' ? openPl : screen === 'artist' ? artistId : ''}`;
  // From state rather than the heading, so renaming a playlist renames the tab too.
  // An artist not loaded yet is named '…' until it arrives (useCrate re-renders then).
  const artistName = screen === 'artist' && ready && artistId ? artistOf(artistId).name : '…';
  const title =
    TITLES[screen] ?? (screen === 'playlist' ? playlists.find((p) => p.id === openPl)?.name : artistName !== '…' ? artistName : undefined);

  // Name the tab after the screen (WCAG 2.4.2).
  useEffect(() => {
    document.title = title ? `${title} · Crate` : 'Crate';
  }, [title]);

  // The screen focus last went to. Starts as the first screen, so focus stays put on load
  // (and StrictMode's repeated effect for the same screen does nothing).
  const focusedKey = useRef(pageKey);

  /*
   * On every screen change: scroll to the top and move focus to its heading so
   * screen readers announce the new page (WCAG 2.4.3).
   */
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    const heading = scroller.current?.querySelector<HTMLElement>('.page h1');
    if (focusedKey.current === pageKey) return;
    focusedKey.current = pageKey;
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [pageKey]);

  return (
    <div className="app">
      {visualizer && <MilkdropVisualizer />}
      <div className="shell">
        <Sidebar />
        <main className="main">
          <TopBar />
          <div className="region">
            {searching && <SearchOverlay />}
            <div ref={scroller} className={`scroll scroll-pad${searching ? ' is-blurred' : ''}`}>
              <div key={pageKey} className={`container page${DRILL_IN.includes(screen) ? ' slide' : ''}`}>
                <Page />
              </div>
            </div>
          </div>
        </main>
        <SocialPanel />
      </div>
      <TabBar />
      <PlayerBar />
      <Dialogs />
    </div>
  );
}
