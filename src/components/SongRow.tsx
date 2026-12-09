import { artistOf, isPlayable, trackOf } from '../data/catalog';
import { score } from '../lib/elo';
import { fmt } from '../lib/util';
import { openSongMenu, playTrack, useCrate } from '../state/crate';
import { Cover } from './Cover';
import { Icon } from './Icon';
import { useId, useState } from 'react';
import type { Why } from '../types';
import { WhyDetails } from './WhyPanel';

interface Props {
  id: string;
  /** The list this row belongs to; it becomes the queue when the row is played. */
  list: string[];
  /** Show the song's position in the user's ranking. */
  rank?: number;
  /** Show the user's score instead of the duration when the song is ranked. */
  showScore?: boolean;
  /** The playlist `list` is, if any, so the player can link back to it. */
  from?: string;
  /** Why the recommender picked this song (generated playlists). Adds a "Why?" toggle. */
  why?: Why;
}

export function SongRow({ id, list, rank, showScore, from, why }: Props) {
  const [open, setOpen] = useState(false);
  const whyId = useId();
  const { cur, songElo, hl } = useCrate();
  const track = trackOf(id);
  const artist = artistOf(track.artistId);
  const ranked = id in songElo;
  const moved = rank !== undefined && hl?.kind === 'songs' && hl.id === id;
  const playable = isPlayable(id);

  const row = (
    <div className={`row${moved ? ' is-moved' : ''}${playable ? '' : ' is-unplayable'}`}>
      <button
        className="row-main"
        onClick={() => playTrack(id, list, from)}
        aria-disabled={!playable}
      >
        {playable && <span className="sr-only">Play </span>}
        {rank !== undefined && <span className={`row-rank${rank <= 3 ? ' is-top' : ''}`}>{rank}</span>}
        <Cover trackId={id} plays={playable} />
        <span className="row-text">
          <span className={`row-title${cur === id ? ' is-current' : ''}`}>{track.title}</span>
          <span className="row-sub">{artist.name}</span>
        </span>
        {showScore && ranked ? (
          <span className="row-score">
            {score(songElo[id])}
            <span className="sr-only"> (your score)</span>
          </span>
        ) : (
          <span className="row-meta">{playable ? (track.dur ? fmt(track.dur) : '') : 'No preview'}</span>
        )}
      </button>
      <button className="icon-btn is-quiet" onClick={() => openSongMenu(id)} aria-label={`More actions for ${track.title}`}>
        <Icon name="more" />
      </button>
      {why && (
        <button
          type="button"
          className="why-row-toggle"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={whyId}
          aria-label={`Why ${track.title} was picked`}
        >
          Why?
        </button>
      )}
    </div>
  );
  if (!why) return row;
  return (
    <div className="song-row-why">
      {row}
      {open && (
        <div id={whyId} className="why-row-details fade">
          <WhyDetails why={why} compact />
        </div>
      )}
    </div>
  );
}
