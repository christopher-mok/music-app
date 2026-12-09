import { PlayButton } from '../components/Cover';
import { SongRow } from '../components/SongRow';
import { trackOf } from '../data/catalog';
import { plural } from '../lib/util';
import type { Playlist } from '../types';
import { go, openNewPlaylist, openPlaylist, openRenamePlaylist, playAll, useCrate } from '../state/crate';

/**
 * A playlist tile. Clicking it anywhere opens the playlist, except the play
 * button on the cover, which plays it. `detail` adds the description line.
 */
export function PlaylistCard({ playlist: p, detail = false }: { playlist: Playlist; detail?: boolean }) {
  return (
    <div className="playlist-card card" onClick={() => openPlaylist(p.id)}>
      <span className="playlist-cover has-play" style={{ background: p.color }}>
        {p.name}
        <PlayButton label={`Play ${p.name}`} onPlay={() => playAll(p.ids, p.id)} />
      </span>
      <button className="playlist-meta" aria-label={`Open ${p.name}: ${detail ? `${p.desc} ` : ''}${plural(p.ids.length, 'song')}`}>
        {detail && <span className="row-sub">{p.desc}</span>}
        <span className="playlist-count">{plural(p.ids.length, 'song')}</span>
      </button>
    </div>
  );
}

export function Playlists() {
  const { playlists } = useCrate();
  return (
    <>
      <div className="section-head is-wrap">
        <h1>Playlists</h1>
        <div className="actions">
          <button className="btn btn-primary" onClick={openNewPlaylist}>
            New playlist
          </button>
          <button className="btn btn-outline" onClick={() => go('recs')}>
            Generate one
          </button>
        </div>
      </div>
      <div className="grid playlist-grid">
        {playlists.map((p) => (
          <PlaylistCard key={p.id} playlist={p} detail />
        ))}
      </div>
    </>
  );
}

export function PlaylistDetail() {
  const { playlists, openPl } = useCrate();
  const playlist = playlists.find((p) => p.id === openPl);
  if (!playlist) return <p className="muted">That playlist no longer exists.</p>;
  const minutes = Math.round(playlist.ids.reduce((n, id) => n + trackOf(id).dur, 0) / 60);

  return (
    <>
      <header className="hero">
        <span className="hero-cover has-play" style={{ background: playlist.color }}>
          <PlayButton label={`Play ${playlist.name}`} onPlay={() => playAll(playlist.ids, playlist.id)} />
        </span>
        <div className="hero-text">
          <span className="eyebrow">Playlist</span>
          <h1>{playlist.name}</h1>
          <p className="muted">{playlist.desc}</p>
          <span className="strong small">
            {plural(playlist.ids.length, 'song')} · {minutes} min
          </span>
          <div className="actions">
            <button className="btn btn-primary" disabled={!playlist.ids.length} onClick={() => playAll(playlist.ids, playlist.id)}>
              Play all
            </button>
            <button className="btn btn-outline" onClick={() => openRenamePlaylist(playlist.id)}>
              Rename
            </button>
          </div>
        </div>
      </header>
      {playlist.ids.length === 0 ? (
        <p className="muted">No songs yet. Open the More button on any song and choose this playlist to add it.</p>
      ) : (
        <div className="list">
          {playlist.ids.map((id) => (
            <SongRow key={id} id={id} list={playlist.ids} from={playlist.id} />
          ))}
        </div>
      )}
    </>
  );
}
