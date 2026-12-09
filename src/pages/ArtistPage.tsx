import { PlayAvatar } from '../components/Cover';
import { RankScoreEditor } from '../components/RankScoreEditor';
import { ScorePicker } from '../components/ScorePicker';
import { SongRow } from '../components/SongRow';
import { ArtistRow } from '../components/ArtistRow';
import { type ArtistDetails, artistOf, detailsOf, isPlayable, tracksByArtist } from '../data/catalog';
import { score } from '../lib/elo';
import { order } from '../lib/util';
import { openRank, playTrack, useCrate } from '../state/crate';

function facts({ type, country, beginYear, endYear, popularity }: ArtistDetails['info']): string {
  const top = popularity === null ? null : Math.max(1, Math.round((1 - popularity) * 100));
  return [
    type,
    country,
    beginYear && `${beginYear}–${endYear ?? 'present'}`,
    top !== null && top <= 50 && `top ${top}% popular`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function ArtistPage() {
  const { artistId, artistElo } = useCrate();
  const artist = artistOf(artistId);
  const tracks = tracksByArtist(artistId);
  const details = detailsOf(artistId);
  const playable = (tracks ?? []).filter(isPlayable);
  const ranked = artistId in artistElo;

  return (
    <>
      <header className="hero is-center">
        <PlayAvatar artistId={artistId} size={128} />
        <div className="hero-text">
          <span className="eyebrow">{artist.genres.slice(0, 3).join(' · ')}</span>
          <h1>{artist.name}</h1>
          {details && <span className="muted small">{facts(details.info)}</span>}
          {!!details?.info.aliases.length && (
            <span className="muted small">Also known as {details.info.aliases.join(', ')}</span>
          )}
          <span className="strong small">
            {ranked
              ? `Your #${order(artistElo).indexOf(artistId) + 1} artist in matchups · score ${score(artistElo[artistId])}`
              : 'Not ranked in matchups yet'}
          </span>
          <div className="actions">
            <button className="btn btn-primary" disabled={!playable.length} onClick={() => playTrack(playable[0], playable)}>
              Play
            </button>
            <button className="btn btn-outline" onClick={() => openRank('artists', artistId)}>
              {ranked ? 'Re-rank artist' : 'Rank artist'}
            </button>
          </div>
          <RankScoreEditor kind="artists" id={artistId} />
          <ScorePicker kind="artists" id={artistId} />
        </div>
      </header>
      <section className="list">
        <h2 className="list-heading">Songs</h2>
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
