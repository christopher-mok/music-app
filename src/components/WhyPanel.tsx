/**
 * WhyPanel (US5): why one recommendation was made.
 *
 * Lists the rated artists that drove the pick, how each is connected to it,
 * the user's own rating of each, and its share of the score, then shared
 * genres and prompt matches. Everything shown comes from `Why`, which the
 * server builds from the numbers it ranked with (server/recommend.ts).
 *
 * `WhyDetails` is the content alone; `WhyPanel` wraps it in a
 * "Why this?" toggle; `ColdStartNote` replaces it when the pick was not
 * personalised.
 */
import { useId, useState } from 'react';
import { artistOf } from '../data/catalog';
import { score } from '../lib/elo';
import { go, openArtist, useCrate } from '../state/crate';
import type { Why } from '../types';
import { Icon } from './Icon';

type Signal = Why['seeds'][number]['signal'];

export const SIGNAL_LABEL: Record<Signal, string> = {
  listeners: 'Similar listeners',
  audio: 'Sounds alike',
  genre: 'Same genres',
  text: 'Described alike',
};

/** How the user rated a seed artist, in words. */
function ratingText(why: Why, id: string, artistElo: Record<string, number>): string | null {
  const origin = why.seedsOrigin[id];
  if (!origin) return null;
  if (origin.via === 'artist') return id in artistElo ? `You: ${score(artistElo[id])}` : 'You rated this artist';
  const n = origin.songCount ?? 0;
  return `From ${n} song${n === 1 ? '' : 's'} you ranked`;
}

export function WhyDetails({ why, compact = false }: { why: Why; compact?: boolean }) {
  const { artistElo } = useCrate();
  const total = why.total > 0 ? why.total : 1;

  return (
    <div className={`why-panel--content${compact ? ' is-compact' : ''}`}>
      <ul className="seed-rows">
        {why.seeds.map((s) => {
          const pct = Math.max(0, Math.min(100, Math.round((s.amount / total) * 100)));
          const rating = ratingText(why, s.id, artistElo);
          return (
            <li key={`${s.id}-${s.signal}`} className="seed-row">
              <div className="seed-row-head">
                <span className="seed-avatar" style={{ background: artistOf(s.id).color }} aria-hidden="true">
                  <Icon name="spark" size={14} />
                </span>
                <button type="button" className="seed-name" onClick={() => openArtist(s.id)}>
                  {s.name}
                </button>
                <span className="seed-signal">{SIGNAL_LABEL[s.signal]}</span>
                {rating && <span className="seed-source">{rating}</span>}
              </div>
              <div className="seed-share">
                <span className="seed-share-bar" role="img" aria-label={`${pct}% of the score`}>
                  <span className="seed-share-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="seed-share-pct" aria-hidden="true">
                  {pct}%
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {why.sharedGenres.length > 0 && (
        <div className="why-genres">
          <span className="why-genres-label">Shared genres:</span>
          {why.sharedGenres.map((g) => (
            <span key={g} className="why-genre-chip">
              {g}
            </span>
          ))}
        </div>
      )}
      {why.matched.length > 0 && (
        <div className="why-matched">
          Matches your prompt:{' '}
          {why.matched.map((m, i) => (
            <span key={m} className="why-matched-word">
              {i > 0 && ', '}“{m}”
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Shown instead of an explanation when the pick was a popular fallback. */
export function ColdStartNote({ text }: { text: string }) {
  return (
    <div className="why-panel--content why-cold">
      <span className="why-icon--cold" aria-hidden="true">
        <Icon name="spark" size={14} />
      </span>
      <span className="why-cold-text">{text}</span>
      <button type="button" className="btn btn-outline" onClick={() => go('ratings')}>
        Rank artists
      </button>
    </div>
  );
}

/** "Why this?" toggle with the explanation under it. */
export function WhyPanel({ why, defaultOpen = false, label = 'Why this?' }: { why: Why; defaultOpen?: boolean; label?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="why-panel">
      <button type="button" className="why-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}>
        <Icon name="spark" size={14} />
        <span>{open ? 'Hide why' : label}</span>
      </button>
      {open && (
        <div id={id} className="fade">
          <WhyDetails why={why} />
        </div>
      )}
    </div>
  );
}
