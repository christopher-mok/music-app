import { useEffect, useRef, useState } from 'react';
import { USER, search, type SearchResult } from '../data/catalog';
import { closeSearch, go, goBack, goForward, openSearch, setQuery, useCrate } from '../state/crate';
import { togglePanel, useSocial } from '../state/social';
import { ArtistRow } from './ArtistRow';
import { Icon } from './Icon';
import { SongRow } from './SongRow';

/** Pinned bar above every page: Home (phone width only), back and forward, the search field and the profile button. */
export function TopBar() {
  const { q, searching, navIdx, navMax, screen } = useCrate();
  const { panel, unseen } = useSocial();
  const input = useRef<HTMLInputElement>(null);

  const cancel = () => {
    input.current?.blur();
    closeSearch();
  };

  return (
    <div className="topbar">
      <div className="container topbar-inner">
        <div className="nav-arrows">
          <button
            className={`icon-btn home-btn${screen === 'home' ? ' is-on' : ''}`}
            onClick={() => go('home')}
            aria-label="Home"
            aria-current={screen === 'home' ? 'page' : undefined}
            title="Home"
          >
            <Icon name="home" />
          </button>
          <button className="icon-btn" onClick={goBack} disabled={navIdx <= 0} aria-label="Back" title="Back">
            <Icon name="left" />
          </button>
          <button className="icon-btn" onClick={goForward} disabled={navIdx >= navMax} aria-label="Forward" title="Forward">
            <Icon name="right" />
          </button>
        </div>
        <input
          ref={input}
          type="search"
          className={`search-input${searching ? ' is-open' : ''}`}
          aria-label="Search songs and artists"
          placeholder="Search songs and artists"
          value={q}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={openSearch}
          onKeyDown={(e) => e.key === 'Escape' && cancel()}
        />
        {searching && (
          <button className="btn-link" onClick={cancel}>
            Cancel
          </button>
        )}
        <div className="topbar-actions">
          <button
            className={`icon-btn${panel === 'feed' ? ' is-on' : ''}${unseen ? ' has-dot' : ''}`}
            onClick={() => togglePanel('feed')}
            aria-label={unseen ? "Friends' activity (new)" : "Friends' activity"}
            aria-pressed={panel === 'feed'}
            title="Friends' activity"
          >
            <Icon name="bell" />
          </button>
          <button
            className={`icon-btn${panel === 'friends' ? ' is-on' : ''}`}
            onClick={() => togglePanel('friends')}
            aria-label="Listening activity"
            aria-pressed={panel === 'friends'}
            title="Listening activity"
          >
            <Icon name="people" />
          </button>
        </div>
        <button className="profile-btn" onClick={() => go('profile')} aria-label="Your profile" data-mark={USER.initial} />
      </div>
    </div>
  );
}

/** Results layer shown over the blurred page while the search field is active. */
export function SearchOverlay() {
  const { q } = useCrate();
  const term = q.trim();
  const [result, setResult] = useState<{ term: string; data: SearchResult } | null>(null);
  const [failed, setFailed] = useState(false);

  // Debounced server search; a stale response is ignored by comparing terms.
  useEffect(() => {
    if (!term) return;
    let live = true;
    const t = window.setTimeout(() => {
      search(term)
        .then((data) => live && (setResult({ term, data }), setFailed(false)))
        .catch(() => live && setFailed(true));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [term]);

  const current = result && result.term === term ? result.data : null;
  const songs = term && current ? current.songs : [];
  const artists = term && current ? current.artists : [];
  const hint = !term
    ? 'Type a song title or an artist.'
    : failed
      ? 'Search is unavailable. Is the API server running?'
      : !current
        ? 'Searching…'
        : songs.length || artists.length
          ? `Results for “${term}”`
          : `Nothing matches “${term}”.`;

  return (
    <div className="search-layer fade">
      <button className="search-backdrop" onClick={closeSearch} aria-label="Close search" />
      <div className="scroll-pad search-results">
        <div className="container stack-24">
          {/* A status, so screen readers announce whether anything matched (WCAG 4.1.3). */}
          <p className="search-hint" role="status">
            {hint}
          </p>
          {songs.length > 0 && (
            <section className="list">
              <h2 className="list-heading">Songs</h2>
              {songs.map((id) => (
                <SongRow key={id} id={id} list={songs} showScore />
              ))}
            </section>
          )}
          {artists.length > 0 && (
            <section className="list">
              <h2 className="list-heading">Artists</h2>
              {artists.map((id) => (
                <ArtistRow key={id} id={id} />
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
