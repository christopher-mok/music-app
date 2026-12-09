import { useEffect, useState } from 'react';
import { ArtistRow } from '../components/ArtistRow';
import { SongRow } from '../components/SongRow';
import { ProfileTabs } from '../components/ProfileTabs';
import { artistOf, trackOf, USER } from '../data/catalog';
import { deleteAccount } from '../data/userApi';
import { authEnabled, signOut } from '../lib/auth';
import { order, plural } from '../lib/util';
import { showRatings, useCrate } from '../state/crate';
import { refreshSocial, useSocial } from '../state/social';

/** The two genres that show up most in the user's top six songs. */
function topGenres(songOrder: string[]): string {
  const counts: Record<string, number> = {};
  for (const id of songOrder.slice(0, 6)) {
    const genre = artistOf(trackOf(id).artistId).genre;
    if (genre) counts[genre] = (counts[genre] ?? 0) + 1;
  }
  return Object.keys(counts)
    .sort((x, y) => counts[y] - counts[x])
    .slice(0, 2)
    .join(' and ')
    .toLowerCase();
}

/** sgin out or delete the account after a second, explicit click. */
function AccountActions() {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  const remove = async () => {
    try {
      await deleteAccount();
      await signOut();
    } catch (e) {
      console.error(e);
      setError('Could not delete your account. Try again.');
    }
  };

  return (
    <footer className="account-actions">
      {confirming ? (
        <>
          <p role="alert">
            {error || 'Delete your account? Your rankings, playlists, listening history and follows are removed for good.'}
          </p>
          <div className="actions">
            <button className="btn btn-outline is-danger" onClick={() => void remove()}>
              Yes, delete my account
            </button>
            <button className="btn btn-outline" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button className="btn btn-outline" onClick={() => void signOut()}>
            Sign out
          </button>
          <button className="btn btn-outline is-danger" onClick={() => setConfirming(true)}>
            Delete account
          </button>
        </div>
      )}
    </footer>
  );
}

export function Profile() {
  const { songElo, artistElo, playlists, comps } = useCrate();
  const { people, standing } = useSocial();
  // standing follows what was ranked since the last refresh.
  useEffect(() => void refreshSocial(), []);
  const songs = order(songElo);
  const artists = order(artistElo);
  const stats = [
    { n: songs.length, label: 'Songs ranked' },
    { n: artists.length, label: 'Artists ranked' },
    { n: playlists.length, label: 'Playlists' },
    { n: comps, label: 'Matchups' },
  ];

  return (
    <>
      <header className="hero is-center">
        <span className="profile-avatar" aria-hidden="true">
          {USER.initial}
        </span>
        <div className="hero-text">
          <div className="profile-name">
            <h1>{USER.name}</h1>
            <span className="rank-badge" title={`Out of ${standing.of}, by how many songs and artists are ranked`}>
              Rank on Crate #{standing.position}
            </span>
          </div>
          {topGenres(songs) && <p className="muted">Leaning {topGenres(songs)}, going by the top of your song ranking.</p>}
          <p className="muted small">
            {plural(people.filter((p) => p.followsYou).length, 'follower')} · {people.filter((p) => p.following).length} following
          </p>
        </div>
      </header>

      <div className="grid stat-grid">
        {stats.map((s) => (
          <div key={s.label} className="stat">
            <span className="stat-n">{s.n}</span>
            <span className="row-sub">{s.label}</span>
          </div>
        ))}
      </div>

      <div className="grid two-col">
        <section className="list">
          <div className="list-heading section-head">
            <h2>Top songs</h2>
            <button className="btn-link" onClick={() => showRatings('songs')}>
              Full ranking
            </button>
          </div>
          {songs.slice(0, 3).map((id, i) => (
            <SongRow key={id} id={id} list={songs} rank={i + 1} showScore />
          ))}
        </section>
        <section className="list">
          <div className="list-heading section-head">
            <h2>Top artists</h2>
            <button className="btn-link" onClick={() => showRatings('artists')}>
              Full ranking
            </button>
          </div>
          {artists.slice(0, 3).map((id, i) => (
            <ArtistRow key={id} id={id} rank={i + 1} action={false} />
          ))}
        </section>
      </div>

      <ProfileTabs />

      {authEnabled && <AccountActions />}
    </>
  );
}
