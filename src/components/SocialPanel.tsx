/**
 * side panel opened from the top bar: friends' activity (what the people
 * you follow ranked) or listening activity (what they last played, and the
 * list of people to follow).
 */
import type { ReactNode } from 'react';
import { artistOf, trackOf } from '../data/catalog';
import { score } from '../lib/elo';
import { openArtist, playTrack } from '../state/crate';
import { closePanel, setFollowing, useSocial } from '../state/social';
import type { FeedItem, Listening, Person } from '../types';
import { Icon } from './Icon';

/** '2024-05-01T10:00:00Z' -> 'now', '5 min', '3 hr' or '2 d'. */
function ago(iso: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} hr`;
  return `${Math.floor(minutes / (60 * 24))} d`;
}

function Entry({ name, when, onOpen, children }: { name: string; when: string; onOpen: () => void; children: ReactNode }) {
  return (
    <li>
      <button className="social-entry" onClick={onOpen}>
        <span className="social-avatar" aria-hidden="true">{name[0].toUpperCase()}</span>
        <span className="social-text">
          <span className="social-name">
            {name} <span className="muted small">{when}</span>
          </span>
          {children}
        </span>
      </button>
    </li>
  );
}

function Ranked({ item }: { item: FeedItem }) {
  const song = item.kind === 'songs' ? trackOf(item.id) : null;
  const artist = artistOf(song ? song.artistId : item.id);
  return (
    <Entry name={item.name} when={ago(item.at)} onOpen={() => (song ? void playTrack(item.id, [item.id]) : openArtist(artist.id))}>
      <span className="row-sub">
        ranked <strong>{song ? song.title : artist.name}</strong>
        {song && ` · ${artist.name}`}
      </span>
      <span className="social-score">{score(item.elo)}</span>
    </Entry>
  );
}

function Played({ item }: { item: Listening }) {
  const song = trackOf(item.trackId);
  return (
    <Entry name={item.name} when={ago(item.at)} onOpen={() => void playTrack(item.trackId, [item.trackId])}>
      <span className="row-sub">
        {song.title} · {artistOf(song.artistId).name}
      </span>
    </Entry>
  );
}

function PersonRow({ person }: { person: Person }) {
  return (
    <li className="social-person">
      <span className="social-avatar" aria-hidden="true">{person.name[0].toUpperCase()}</span>
      <span className="social-text">
        <span className="social-name">{person.name}</span>
        {person.followsYou && <span className="row-sub">Follows you</span>}
      </span>
      <button
        className={`btn btn-small ${person.following ? 'btn-outline' : 'btn-primary'}`}
        aria-pressed={person.following}
        onClick={() => setFollowing(person.id, !person.following)}
      >
        {person.following ? 'Following' : 'Follow'}
      </button>
    </li>
  );
}

export function SocialPanel() {
  const { panel, people, feed, listening } = useSocial();
  if (!panel) return null;
  const follows = people.some((p) => p.following);
  const title = panel === 'feed' ? "Friends' activity" : 'Listening activity';

  return (
    <aside className="social-panel" aria-label={title}>
      <header className="social-head">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={closePanel} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>

      {panel === 'feed' &&
        (feed.length ? (
          <ul className="social-list">
            {feed.map((item) => (
              <Ranked key={`${item.userId}:${item.kind}:${item.id}`} item={item} />
            ))}
          </ul>
        ) : (
          <p className="muted">
            {follows ? 'The people you follow have not ranked anything yet.' : 'Follow people from Listening activity to see what they rank.'}
          </p>
        ))}

      {panel === 'friends' && (
        <>
          {listening.length ? (
            <ul className="social-list">
              {listening.map((item) => (
                <Played key={item.userId} item={item} />
              ))}
            </ul>
          ) : (
            <p className="muted">{follows ? 'No one you follow has played anything yet.' : 'Follow someone to see what they are playing.'}</p>
          )}
          <h3 className="list-heading small">People on Crate</h3>
          {people.length ? (
            <ul className="social-list">
              {people.map((p) => (
                <PersonRow key={p.id} person={p} />
              ))}
            </ul>
          ) : (
            <p className="muted small">No one else has signed in yet.</p>
          )}
        </>
      )}
    </aside>
  );
}
