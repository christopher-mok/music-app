import { useEffect, useRef } from 'react';
import { PlayCover } from '../components/Cover';
import { SongRow } from '../components/SongRow';
import { TunePanel } from '../components/TunePanel';
import { ColdStartNote, WhyPanel } from '../components/WhyPanel';
import { artistOf, trackOf } from '../data/catalog';
import type { Rec } from '../types';
import {
  FEED,
  loadMoreFeed,
  openRank,
  openSongMenu,
  playAll,
  playFromFeed,
  reopenRec,
  runRec,
  saveRec,
  setGenre,
  setPrompt,
  setRecMode,
  startFeed,
  togglePlay,
  useCrate,
} from '../state/crate';

/** Start loading the next page this far before the end of the feed scrolls into view. */
const FEED_MARGIN = '800px';

function FeedCard({ rec }: { rec: Extract<Rec, { type: 'song' }> }) {
  const { songElo, cur, playing, playFrom } = useCrate();
  const track = trackOf(rec.id);
  const artist = artistOf(track.artistId);
  const current = cur === rec.id && playFrom === FEED;
  return (
    <li className={`panel feed-card stack-14${current ? ' is-current' : ''}`}>
      <div className="feature">
        <PlayCover trackId={rec.id} size={72} radius={12} onPlay={() => playFromFeed(rec.id)} />
        <div className="row-text">
          <span className="feature-title">{track.title}</span>
          <span className="muted">
            {artist.name} · {artist.genre}
          </span>
          <span className="muted small">{rec.reason}</span>
        </div>
      </div>
      <div className="actions">
        <button
          className="btn btn-dark"
          onClick={() => (current ? togglePlay() : playFromFeed(rec.id))}
          aria-label={`${current && playing ? 'Pause' : 'Play'}: ${track.title}`}
        >
          {current && playing ? 'Pause' : 'Play'}
        </button>
        <button className="btn btn-outline" onClick={() => openRank('songs', rec.id)} aria-label={`${rec.id in songElo ? 'Re-rank' : 'Rank it'}: ${track.title}`}>
          {rec.id in songElo ? 'Re-rank' : 'Rank it'}
        </button>
        <button className="btn btn-outline" onClick={() => openSongMenu(rec.id)} aria-label={`Add to playlist: ${track.title}`}>
          Add to playlist
        </button>
      </div>
      {rec.why && !rec.coldStart && <WhyPanel why={rec.why} />}
    </li>
  );
}

/** The endless song feed: more loads as the end comes into view, or from the button. */
function Feed() {
  const { feed, feedBusy, feedDone, feedError, ready } = useCrate();
  const end = useRef<HTMLDivElement>(null);

  // Start on the first visit; the feed is kept while moving around the app.
  useEffect(() => {
    if (ready && !feed.length && !feedBusy && !feedDone && !feedError) startFeed();
  }, [ready]);

  // Observing again after each page also catches an end that is still in view.
  useEffect(() => {
    const el = end.current;
    if (!el || feedBusy || feedDone || feedError || !feed.length) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void loadMoreFeed(), {
      rootMargin: FEED_MARGIN,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [feed.length, feedBusy, feedDone, feedError]);

  return (
    <section className="stack-14" aria-labelledby="feed-heading">
      <h2 id="feed-heading">Your feed</h2>
      {feed[0]?.coldStart && <ColdStartNote text="These songs are not based on your ratings yet." />}
      <ol className="feed">
        {feed.map((r) => (
          <FeedCard key={r.id} rec={r} />
        ))}
      </ol>
      <div ref={end} className="feed-end">
        <p className="muted small" role="status">
          {feedBusy
            ? feed.length ? 'Loading more songs…' : 'Finding songs for you…'
            : feedError
              ? 'Could not load more songs.'
              : feedDone
                ? feed.length
                  ? 'That’s everything for now. Rate more songs, or pick another genre.'
                  : 'Nothing playable matches that. Try another genre.'
                : ''}
        </p>
        {!feedBusy && !feedDone && feed.length > 0 && (
          <button className="btn btn-outline" onClick={() => void loadMoreFeed()}>
            {feedError ? 'Try again' : 'Load more'}
          </button>
        )}
      </div>
    </section>
  );
}

export function Recommendations() {
  const { recMode, genre, prompt, recs, genres, recBusy } = useCrate();
  const songMode = recMode === 'song';
  const latest = recs[0];
  const label = (g: string) => g.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const go = songMode ? startFeed : runRec;

  return (
    <>
      <h1>Recommendations</h1>

      <section className="panel is-filled stack-16">
        <div className="segmented">
          <button aria-pressed={songMode} onClick={() => setRecMode('song')}>
            Song feed
          </button>
          <button aria-pressed={!songMode} onClick={() => setRecMode('pl')}>
            A playlist
          </button>
        </div>

        {songMode && (
          <div className="chips">
            {['Any', ...genres].map((g) => (
              <button
                key={g}
                className="chip"
                aria-pressed={genre === g}
                onClick={() => {
                  setGenre(g);
                  startFeed();
                }}
              >
                {label(g)}
              </button>
            ))}
          </div>
        )}

        <div className="composer">
          <div className="field">
            <label htmlFor="rec-prompt">{songMode ? 'Anything specific? (optional)' : 'What is the playlist for? (optional)'}</label>
            <input
              id="rec-prompt"
              type="text"
              value={prompt}
              placeholder={songMode ? 'a genre or artist, like shoegaze or soul' : 'indie rock and soul for a long drive'}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go()}
            />
          </div>
          {songMode ? (
            <button className="btn btn-primary btn-large" onClick={startFeed}>
              Refresh feed
            </button>
          ) : (
            <button className="btn btn-primary btn-large" onClick={runRec} disabled={recBusy}>
              {recBusy ? 'Picking…' : latest?.type === 'pl' ? 'Regenerate' : 'Generate playlist'}
            </button>
          )}
        </div>
      </section>

      <TunePanel />

      {songMode && <Feed />}

      {!songMode && latest?.type === 'pl' && (
        <section className="panel stack-14">
          <div className="row-text">
            <span className="feature-title is-large">{latest.name}</span>
            <span className="muted small">{latest.note}</span>
          </div>
          <div className="actions">
            <button className="btn btn-dark" onClick={() => playAll(latest.ids)}>
              Play all
            </button>
            <button className="btn btn-outline" onClick={saveRec}>
              {latest.saved ? 'Saved to playlists' : 'Save to playlists'}
            </button>
          </div>
          {latest.coldStart && <ColdStartNote text="These songs are not based on your ratings yet." />}
          <div className="list">
            {latest.ids.map((id) => (
              <SongRow key={id} id={id} list={latest.ids} why={latest.whys?.[id]} />
            ))}
          </div>
        </section>
      )}

      {!songMode && recs.length > 1 && (
        <section className="list">
          <h2 className="list-heading">Earlier results</h2>
          {recs.slice(1).map((r, i) => (
            <button key={i} className="row history-row" onClick={() => reopenRec(i + 1)}>
              <span className="row-text">
                <span className="row-title">{r.type === 'song' ? trackOf(r.id).title : r.name}</span>
                <span className="row-sub">
                  {r.type === 'song' ? `Song · ${artistOf(trackOf(r.id).artistId).name}` : `Playlist · ${r.ids.length} songs`}
                </span>
              </span>
              <span className="history-open">Open</span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}
