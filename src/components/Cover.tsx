import { useState } from 'react';
import { artistOf, COVER_SPOTS, trackOf } from '../data/catalog';
import { useArt } from '../data/art';
import { mark } from '../lib/util';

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

/** Cover art for a song: the album cover when there is one, over the artist's colour with an offset circle. */
export function Cover({ trackId, size = 44, radius = 8 }: { trackId: string; size?: number; radius?: number }) {
  const track = trackOf(trackId);
  const artist = artistOf(track.artistId);
  const [left, top] = COVER_SPOTS[track.n % COVER_SPOTS.length];
  return (
    <span className="cover" aria-hidden="true" style={{ width: size, height: size, borderRadius: radius, background: artist.color }}>
      <span style={{ background: artist.tint, left, top }} />
      <ArtImage kind="track" id={trackId} />
    </span>
  );
}

/** Round avatar: the artist's picture when there is one, over their initials. */
export function Avatar({ artistId, size = 44 }: { artistId: string; size?: number }) {
  const artist = artistOf(artistId);
  return (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size, background: artist.color, fontSize: Math.round(size * 0.34) }}>
      {mark(artist.name)}
      <ArtImage kind="artist" id={artistId} />
    </span>
  );
}
