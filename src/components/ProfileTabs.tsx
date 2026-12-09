/**
 * three tabs at bottom of the Profile page:
 * Activity (what was ranked, newest first), Taste profile (what was played
 * over the last 30 days, then what the ratings say) and Playlists.
 */
import { useState } from 'react';
import { artistOf } from '../data/catalog';
import { loadActivity, loadStats } from '../data/userApi';
import { useLoaded } from '../lib/useLoaded';
import { plural } from '../lib/util';
import { PlaylistCard } from '../pages/Playlists';
import { useCrate } from '../state/crate';
import type { Activity, Stats, Top } from '../types';
import { ArtistRow } from './ArtistRow';
import { SongRow } from './SongRow';
import { TasteSection } from './TasteSection';

const TABS = [
  { id: 'activity', label: 'Activity' },
  { id: 'taste', label: 'Taste profile' },
  { id: 'playlists', label: 'Playlists' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const STATS_DAYS = 30;

/* ---------------------------------------------------------------- activity */

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

function ActivityFeed() {
  const { songElo, artistElo } = useCrate();
  const feed = useLoaded<Activity[]>(loadActivity, [songElo, artistElo]);
  if (!feed) return <p className="muted small">Loading…</p>;
  if (!feed.length) return <p className="muted">Nothing ranked yet.</p>;
  const songs = feed.filter((a) => a.kind === 'songs').map((a) => a.id);

  return (
    <div className="list">
      {feed.map((a, i) => (
        <div key={`${a.kind}:${a.id}`}>
          {(i === 0 || day(a.at) !== day(feed[i - 1].at)) && <div className="eyebrow activity-date">{day(a.at)}</div>}
          {a.kind === 'songs' ? <SongRow id={a.id} list={songs} showScore /> : <ArtistRow id={a.id} action={false} />}
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------- listening stats */

const minutes = (seconds: number) => Math.round(seconds / 60);

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
function country(code: string): string {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

function TopList({ title, items, name }: { title: string; items: Top[]; name: (key: string) => string }) {
  const most = items[0]?.seconds ?? 1;
  return (
    <div className="stack-14">
      <h3 className="list-heading small">{title}</h3>
      <ol className="top-list">
        {items.map((t) => (
          <li key={t.key} className="top-row">
            <span className="top-name">{name(t.key)}</span>
            <span className="muted">{minutes(t.seconds)} min</span>
            <span className="top-bar" style={{ width: `${(t.seconds / most) * 100}%` }} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function ListeningStats() {
  const { cur } = useCrate();
  // new song starting means the last one was just logged.
  const stats = useLoaded<Stats>(() => loadStats(STATS_DAYS), [cur]);

  return (
    <section className="panel stack-16">
      <h2>Last {STATS_DAYS} days</h2>
      {!stats ? (
        <p className="muted small">Loading…</p>
      ) : !stats.plays ? (
        <p className="muted">Nothing played yet. Play a few songs and your listening shows up here.</p>
      ) : (
        <>
          <p>
            <strong>{plural(minutes(stats.seconds), 'minute')}</strong> across {plural(stats.songs, 'song')} by{' '}
            {plural(stats.artists, 'artist')}, in {plural(stats.plays, 'play')}.
          </p>
          <div className="grid top-cols">
            <TopList title="Top artists" items={stats.topArtists} name={(id) => artistOf(id).name} />
            <TopList title="Top genres" items={stats.topGenres} name={(genre) => genre} />
            <TopList title="Top countries" items={stats.topCountries} name={country} />
          </div>
        </>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------- tabs */

function PlaylistsTab() {
  const { playlists } = useCrate();
  return (
    <div className="grid playlist-grid">
      {playlists.map((p) => (
        <PlaylistCard key={p.id} playlist={p} detail />
      ))}
    </div>
  );
}

export function ProfileTabs() {
  const [tab, setTab] = useState<Tab>('activity');
  return (
    <section className="stack-24">
      <div className="segmented">
        {TABS.map((t) => (
          <button key={t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'activity' && <ActivityFeed />}
      {tab === 'taste' && (
        <>
          <ListeningStats />
          <TasteSection />
        </>
      )}
      {tab === 'playlists' && <PlaylistsTab />}
    </section>
  );
}
