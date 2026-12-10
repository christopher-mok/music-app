import { useState } from 'react';
import { artistOf, COVER_SPOTS, isPlayable, trackOf } from '../data/catalog';
import { useArt } from '../data/art';
import { mark } from '../lib/util';
import { playArtist } from '../state/crate';
import { Icon } from './Icon';

/**
 * The real picture for a song or artist, laid over the generated one once its
 * link is known. Renders nothing until then, or if the image fails to load.
 */
export function ArtImage({ kind, id }: { kind: 'track' | 'artist'; id: string }) {
  const url = useArt(kind, id);
  const [failed, setFailed] = useState('');
  if (!url || failed === url) return null;
  return <img className="art" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)} />;
}

/** Covers smaller than this (list rows, the player) get the play mark in the middle; bigger ones in the corner. */
const SMALL = 64;

/**
 * The play mark on a thumbnail, shown while the thing that plays it is hovered
 * or focused. Big square thumbnails carry it in the bottom-right corner;
 * small ones and round artist pictures carry it in the middle (`center`).
 */
export function PlayBadge({ center = false }: { center?: boolean }) {
  return (
    <span className={`play-badge${center ? ' is-center' : ''}`} aria-hidden="true">
      <Icon name="play" size={24} />
    </span>
  );
}

/**
 * The play mark as a button of its own, for thumbnails where clicking the
 * picture does something else (a playlist cover opens the playlist).
 */
export function PlayButton({ label, onPlay }: { label: string; onPlay: () => void }) {
  return (
    <button
      className="play-badge is-button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onPlay();
      }}
    >
      <Icon name="play" size={24} />
    </button>
  );
}

interface CoverProps {
  trackId: string;
  size?: number;
  radius?: number;
  /** Show the play mark on hover: for covers inside something that plays the song when clicked. */
  plays?: boolean;
}

/** Cover art for a song: the album cover when there is one, over the artist's colour with an offset circle. */
export function Cover({ trackId, size = 44, radius = 8, plays = false }: CoverProps) {
  const track = trackOf(trackId);
  const artist = artistOf(track.artistId);
  const [left, top] = COVER_SPOTS[track.n % COVER_SPOTS.length];
  return (
    <span
      className={`cover${plays ? ' has-play' : ''}`}
      aria-hidden="true"
      style={{ width: size, height: size, borderRadius: radius, background: artist.color }}
    >
      <span className="cover-dot" style={{ background: artist.tint, left, top }} />
      <ArtImage kind="track" id={trackId} />
      {plays && <PlayBadge center={size < SMALL} />}
    </span>
  );
}

/** Round avatar: the artist's picture when there is one, over their initials. `plays` adds the play mark on hover. */
export function Avatar({ artistId, size = 44, plays = false }: { artistId: string; size?: number; plays?: boolean }) {
  const artist = artistOf(artistId);
  return (
    <span
      className={`avatar${plays ? ' has-play' : ''}`}
      aria-hidden="true"
      data-mark={mark(artist.name)}
      style={{ width: size, height: size, background: artist.color, fontSize: Math.round(size * 0.34) }}
    >
      <ArtImage kind="artist" id={artistId} />
      {plays && <PlayBadge center />}
    </span>
  );
}

/** An artist's picture as a button that plays their songs. Safe inside a clickable card or row. */
export function PlayAvatar({ artistId, size = 44 }: { artistId: string; size?: number }) {
  return (
    <button
      className="thumb-btn is-round"
      aria-label={`Play ${artistOf(artistId).name}`}
      onClick={(e) => {
        e.stopPropagation();
        void playArtist(artistId);
      }}
    >
      <Avatar artistId={artistId} size={size} plays />
    </button>
  );
}

/** A song's cover as a button that plays the song. */
export function PlayCover({ trackId, size, radius, onPlay }: { trackId: string; size: number; radius: number; onPlay: () => void }) {
  const playable = isPlayable(trackId);
  return (
    <button
      className="thumb-btn"
      style={{ borderRadius: radius }}
      onClick={onPlay}
      aria-disabled={!playable}
      aria-label={`Play ${trackOf(trackId).title}`}
    >
      <Cover trackId={trackId} size={size} radius={radius} plays={playable} />
    </button>
  );
}
