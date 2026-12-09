import { useEffect } from 'react';
import { Avatar, PlayCover } from '../components/Cover';
import { SongRow } from '../components/SongRow';
import { WhyPanel } from '../components/WhyPanel';
import { artistOf, isPlayable, trackOf, USER, tracksByArtist } from '../data/catalog';
import { score } from '../lib/elo';
import { order, plural } from '../lib/util';
import { go, loadHomePick, openArtist, openRank, playTrack, useCrate } from '../state/crate';
import { PlaylistCard } from './Playlists';

/** Used only when the recommender cannot be reached: something unranked by the user's highest-ranked artist that has one. */
function pickFeature(unranked: string[], artistOrder: string[]): { id: string; why: string } | null {
  for (let i = 0; i < artistOrder.length; i++) {
    const id = unranked.find((t) => trackOf(t).artistId === artistOrder[i]);
    if (id) return { id, why: `By ${artistOf(artistOrder[i]).name}, your #${i + 1} artist, and you have not ranked it yet.` };
  }
  if (!unranked.length) return null;
  return { id: unranked[0], why: `You have not ranked anything by ${artistOf(trackOf(unranked[0]).artistId).name} yet.` };
}

export function Home() {
  const { songElo, artistElo, playlists, library, discover: seedArtists, ready, loadError, homePick, homePickBusy, homePickFailed } =
    useCrate();
  const unranked = library.filter((id) => !(id in songElo));
  const artistOrder = order(artistElo);
  const fallback = homePickFailed ? pickFeature(unranked, artistOrder) : null;
  const feature = homePick ? { id: homePick.id, why: homePick.reason } : fallback;

  // Ask the recommender once the saved ratings are in; the pick then stays until "Another pick".
  useEffect(() => {
    if (ready && !homePick && !homePickFailed) void loadHomePick();
  }, [ready, homePick, homePickFailed]);
  const discover = [...seedArtists.filter((id) => !(id in artistElo)), ...artistOrder.filter((id) => seedArtists.includes(id))];

  if (!ready) {
    return (
      <>
        <h1>Welcome back, {USER.name}</h1>
        {loadError ? <p className="load-error">{loadError}</p> : <p className="muted">Loading your crate…</p>}
      </>
    );
  }

  return (
    <>
      <h1>Welcome back, {USER.name}</h1>

      <div className="grid lead-grid">
        <section className="panel is-filled lead">
          <span className="eyebrow">Your ranking</span>
          <h2 className="lead-title">{unranked.length ? `${plural(unranked.length, 'song')} left to rank` : 'Everything is ranked'}</h2>
          <p className="muted">
            {unranked.length
              ? 'Each one takes a first impression and a few quick matchups.'
              : 'More head-to-head matchups will sharpen the order.'}
          </p>
          <button className="btn btn-primary btn-large" onClick={() => openRank('songs', unranked[0] ?? null, true)}>
            {unranked.length ? 'Start ranking' : 'Keep ranking'}
          </button>
        </section>

        {feature ? (
          <section className="panel lead" aria-busy={homePickBusy}>
            <span className="eyebrow">Picked for you</span>
            <div className="feature">
              <PlayCover trackId={feature.id} size={76} radius={12} onPlay={() => playTrack(feature.id)} />
              <div className="row-text">
                <span className="feature-title">{trackOf(feature.id).title}</span>
                <span className="muted">
                  {artistOf(trackOf(feature.id).artistId).name} · {artistOf(trackOf(feature.id).artistId).genre}
                </span>
                <span className="muted small">{feature.why}</span>
              </div>
            </div>
            <div className="actions">
              <button className="btn btn-dark" onClick={() => playTrack(feature.id)}>
                Play
              </button>
              <button className="btn btn-outline" onClick={() => openRank('songs', feature.id)}>
                {feature.id in songElo ? 'Re-rank' : 'Rank it'}
              </button>
              {!fallback && (
                <button className="btn btn-outline" onClick={() => void loadHomePick()} disabled={homePickBusy}>
                  {homePickBusy ? 'Picking…' : 'Another pick'}
                </button>
              )}
            </div>
            {homePick?.why && !homePick.coldStart && <WhyPanel key={homePick.id} why={homePick.why} />}
          </section>
        ) : (
          !homePickFailed && (
            <section className="panel lead" aria-busy="true">
              <span className="eyebrow">Picked for you</span>
              <p className="muted">Finding something for you…</p>
            </section>
          )
        )}
      </div>

      <section className="stack-14">
        <div className="section-head">
          <h2>Your playlists</h2>
          <button className="btn-link" onClick={() => go('playlists')}>
            See all
          </button>
        </div>
        <div className="shelf">
          {playlists.map((p) => (
            <PlaylistCard key={p.id} playlist={p} />
          ))}
        </div>
      </section>

      <section className="stack-14">
        <h2>Discover artists</h2>
        <div className="grid artist-grid">
          {discover.map((id) => {
            const ranked = id in artistElo;
            const tracks = (tracksByArtist(id) ?? []).filter(isPlayable);
            return (
              <div key={id} className="artist-card">
                <div className="artist-card-main" onClick={() => openArtist(id)}>
                  <Avatar artistId={id} size={64} />
                  <button className="row-text">
                    <span className="row-title">{artistOf(id).name}</span>
                    <span className="row-sub">{artistOf(id).genre || ' '}</span>
                  </button>
                </div>
                <div className="actions is-center">
                  <button className="btn btn-dark btn-small" disabled={!tracks.length} onClick={() => playTrack(tracks[0], tracks)} aria-label={`Play ${artistOf(id).name}`}>
                    Play
                  </button>
                  {ranked ? (
                    <span className="muted small strong">
                      #{artistOrder.indexOf(id) + 1} · {score(artistElo[id])}
                    </span>
                  ) : (
                    <button className="btn btn-outline btn-small" onClick={() => openRank('artists', id)} aria-label={`Rank ${artistOf(id).name}`}>
                      Rank
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {unranked.length > 0 && (
        <section className="list">
          <h2 className="list-heading">Not ranked yet</h2>
          {unranked.slice(0, 5).map((id) => (
            <SongRow key={id} id={id} list={unranked} />
          ))}
        </section>
      )}
    </>
  );
}
