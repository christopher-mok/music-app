import { ArtistRow } from '../components/ArtistRow';
import { PlayAvatar } from '../components/Cover';
import { RankScoreEditor } from '../components/RankScoreEditor';
import { SongRow } from '../components/SongRow';
import { type ArtistDetails, artistOf, detailsOf, tracksByArtist } from '../data/catalog';
import { loadRatings } from '../data/userApi';
import { score } from '../lib/elo';
import { useLoaded } from '../lib/useLoaded';
import { order, plural } from '../lib/util';
import { openRank, useCrate } from '../state/crate';
import type { MeanRating } from '../types';

/** "Top 1% popular | Group, US, 1987–1994", skipping whatever the catalogue lacks. */
function facts({ type, country, beginYear, endYear, popularity }: ArtistDetails['info']): string {
  const top = popularity === null ? null : Math.max(1, Math.round((1 - popularity) * 100));
  const about = [type, country, beginYear && `${beginYear}–${endYear ?? 'present'}`].filter(Boolean).join(', ');
  return [top !== null && top <= 50 && `Top ${top}% popular`, about].filter(Boolean).join(' | ');
}

/** one score in circle. what it is and where it comes from. dash when there is none yet. */
function ScoreCard({ value, title, note }: { value: string | null; title: string; note: string }) {
  return (
    <div className="score-card">
      <span className={`score-circle${value ? '' : ' is-empty'}`}>{value ?? '–'}</span>
      <div className="score-card-text">
        <strong>{title}</strong>
        <span className="row-sub">{note}</span>
      </div>
    </div>
  );
}

const meanScore = (mean: MeanRating | undefined) => (mean ? score(mean.elo) : null);

export function ArtistPage() {
  const { artistId, artistElo } = useCrate();
  const artist = artistOf(artistId);
  const tracks = tracksByArtist(artistId);
  const details = detailsOf(artistId);
  const mine = artistId in artistElo ? score(artistElo[artistId]) : null;
  // asked again after re-rank, since that moves the averages too.
  const others = useLoaded(() => loadRatings('artists', artistId), [artistId, artistElo[artistId]]);

  return (
    <>
      <header className="hero is-center">
        <PlayAvatar artistId={artistId} size={160} />
        <div className="hero-text">
          <h1 className="artist-name">{artist.name}</h1>
          <div className="actions is-center">
            {mine && (
              <span className="score-circle is-accent">
                <span className="sr-only">Your score </span>
                {mine}
              </span>
            )}
            <button className="btn btn-outline" onClick={() => openRank('artists', artistId)}>
              {mine ? 'Rank again' : 'Rank artist'}
            </button>
          </div>
        </div>
      </header>

      <div className="artist-about">
        <p className="artist-genres">{artist.genres.slice(0, 3).join(' • ')}</p>
        {details && <p className="muted">{facts(details.info)}</p>}
      </div>

      <section className="stack-16">
        <h2 className="list-heading">Scores</h2>
        <div className="grid score-grid">
          <ScoreCard
            value={mine}
            title="Your Crate rating"
            note={mine ? `#${order(artistElo).indexOf(artistId) + 1} on your list of artists` : 'Not ranked yet'}
          />
          <ScoreCard
            value={meanScore(others?.friends)}
            title="Friend score"
            note={others?.friends ? `From ${plural(others.friends.n, 'friend')}` : 'No one you follow has ranked them'}
          />
          <ScoreCard
            value={meanScore(others?.everyone)}
            title="Average score"
            note={others?.everyone ? `Across ${plural(others.everyone.n, 'listener')}` : 'No one has ranked them yet'}
          />
        </div>
        <RankScoreEditor kind="artists" id={artistId} />
      </section>

      <section className="list">
        <h2 className="list-heading">
          Songs <span className="muted small">by release date</span>
        </h2>
        {!tracks ? (
          <p className="muted">Loading songs…</p>
        ) : !tracks.length ? (
          <p className="muted">No songs for this artist in the catalogue yet.</p>
        ) : (
          tracks.map((id) => <SongRow key={id} id={id} list={tracks} showScore />)
        )}
      </section>
      {!!details?.similar.length && (
        <section className="list">
          <h2 className="list-heading">Similar artists</h2>
          {details.similar.map((id) => (
            <ArtistRow key={id} id={id} />
          ))}
        </section>
      )}
    </>
  );
}
