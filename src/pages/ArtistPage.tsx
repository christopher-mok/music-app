import { PlayAvatar } from '../components/Cover';
import { ScorePicker } from '../components/ScorePicker';
import { SongRow } from '../components/SongRow';
import { artistOf, isPlayable, tracksByArtist } from '../data/catalog';
import { score } from '../lib/elo';
import { order } from '../lib/util';
import { openRank, playTrack, useCrate } from '../state/crate';

export function ArtistPage() {
  const { artistId, artistElo } = useCrate();
  const artist = artistOf(artistId);
  const tracks = tracksByArtist(artistId);
  const playable = (tracks ?? []).filter(isPlayable);
  const ranked = artistId in artistElo;

  return (
    <>
      <header className="hero is-center">
        <PlayAvatar artistId={artistId} size={128} />
        <div className="hero-text">
          <span className="eyebrow">{artist.genres.slice(0, 3).join(' · ')}</span>
          <h1>{artist.name}</h1>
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
    </>
  );
}
