/**
 * WhyPanel (US5): why one recommendation was made.
 *
 * Lists the rated artists that drove the pick, how each is connected to it,
 * the user's own rating of each, and its share of the score, then shared
 * genres and prompt matches. Everything shown comes from `Why`, which the
 * server builds from the numbers it ranked with (server/recommend.ts).
 *
 * `ScoreBreakdown` draws the whole score as a waterfall: each seed artist's
 * pull split by signal, then pushes from disliked artists, then the
 * popularity and prompt adjustments, ending at the final score.
 *
 * `WhyDetails` is the content alone; `WhyPanel` wraps it in a
 * "Why this?" toggle; `ColdStartNote` replaces it when the pick was not
 * personalised.
 */
import { type ReactNode, useId, useState } from 'react';
import { artistOf } from '../data/catalog';
import { score } from '../lib/elo';
import { go, openArtist, useCrate } from '../state/crate';
import { SIGNAL_META } from '../lib/signals';
import type { Breakdown, Signal, Why } from '../types';
import { Icon } from './Icon';
import { SignalBar, SignalLegend } from './TunePanel';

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

interface Step {
  key: string;
  label: ReactNode;
  sub?: string;
  start: number;
  end: number;
  kind: 'seed' | 'neg' | 'adjust' | 'total';
  parts?: Partial<Record<Signal, number>>;
  value: string;
}

const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

const signed = (x: number) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`;

function stepsOf(b: Breakdown): Step[] {
  const steps: Step[] = [];
  let cum = 0;
  const push = (s: Omit<Step, 'start' | 'end'>, amount: number) => {
    steps.push({ ...s, start: cum, end: cum + amount });
    cum += amount;
  };
  for (const p of b.seeds) {
    push(
      {
        key: p.id,
        label: (
          <button type="button" className="seed-name" onClick={() => openArtist(p.id)}>
            {p.name}
          </button>
        ),
        sub: p.via === 'songs' ? 'from songs you ranked' : p.via === 'artist' ? 'you ranked this artist' : undefined,
        kind: 'seed',
        parts: p.parts,
        value: signed(p.total),
      },
      p.total,
    );
  }
  if (b.others.count) {
    push(
      { key: 'others', label: `${b.others.count} other artist${b.others.count === 1 ? '' : 's'} you like`, kind: 'seed', parts: b.others.parts, value: signed(b.others.total) },
      b.others.total,
    );
  }
  for (const p of b.negative) {
    push(
      {
        key: p.id,
        label: (
          <button type="button" className="seed-name" onClick={() => openArtist(p.id)}>
            {p.name}
          </button>
        ),
        sub: 'not for you, so it pushes away',
        kind: 'neg',
        value: signed(p.total),
      },
      p.total,
    );
  }
  const adjusted = b.popularityFactor !== 1 || b.promptFactor !== 1;
  if (b.negative.length && adjusted) {
    steps.push({ key: 'base', label: 'Before adjustments', start: 0, end: b.base, kind: 'total', value: `= ${b.base.toFixed(2)}` });
  }
  if (b.popularityFactor !== 1) {
    const where = b.popularity === null ? 'unknown' : `${ordinal(Math.round(b.popularity * 100))} popularity percentile`;
    push(
      { key: 'pop', label: 'Popularity', sub: `${where}, your dial gives ×${b.popularityFactor.toFixed(2)}`, kind: 'adjust', value: signed(cum * (b.popularityFactor - 1)) },
      cum * (b.popularityFactor - 1),
    );
  }
  if (b.promptFactor !== 1) {
    push(
      { key: 'prompt', label: 'Matches your prompt', sub: `×${b.promptFactor.toFixed(2)}`, kind: 'adjust', value: signed(cum * (b.promptFactor - 1)) },
      cum * (b.promptFactor - 1),
    );
  }
  steps.push({ key: 'score', label: 'Score', start: 0, end: b.score, kind: 'total', value: `= ${b.score.toFixed(2)}` });
  return steps;
}

function artistCount(b: Breakdown): string {
  const n = b.seeds.length + b.others.count + b.negative.length;
  return `${n} artist${n === 1 ? '' : 's'}`;
}

/** The whole score, from each seed artist to the final number. */
export function ScoreBreakdown({ b }: { b: Breakdown }) {
  const steps = stepsOf(b);
  const max = Math.max(...steps.flatMap((s) => [s.start, s.end]), 1e-9);
  return (
    <div className="waterfall">
      <ul className="wf-rows">
        {steps.map((s) => {
          const lo = Math.min(s.start, s.end);
          const width = (Math.abs(s.end - s.start) / max) * 100;
          return (
            <li key={s.key} className={`wf-row is-${s.kind}${s.end < s.start ? ' is-down' : ''}`}>
              <span className="wf-label">
                {s.label}
                {s.sub && <span className="wf-sub">{s.sub}</span>}
              </span>
              <span className="wf-track">
                <span className={`wf-bar is-${s.kind}${s.end < s.start ? ' is-down' : ''}`} style={{ left: `${(lo / max) * 100}%`, width: `${Math.max(width, 0.5)}%` }}>
                  {s.parts && <SignalBar parts={s.parts} />}
                </span>
              </span>
              <span className="wf-value">{s.value}</span>
            </li>
          );
        })}
      </ul>
      <p className="wf-foot">
        <SignalLegend weights={b.weights} />
      </p>
    </div>
  );
}

export function WhyDetails({ why, compact = false }: { why: Why; compact?: boolean }) {
  const { artistElo } = useCrate();
  const [full, setFull] = useState(false);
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
                <span className="seed-signal" style={{ color: SIGNAL_META[s.signal].color }}>{SIGNAL_LABEL[s.signal]}</span>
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
      {why.breakdown && (
        <>
          <button type="button" className="btn-link small wf-toggle" aria-expanded={full} onClick={() => setFull(!full)}>
            {full ? 'Hide the full score' : `See the full score (${artistCount(why.breakdown)})`}
          </button>
          {full && <ScoreBreakdown b={why.breakdown} />}
        </>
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
