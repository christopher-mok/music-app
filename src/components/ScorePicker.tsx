import { useState } from 'react';
import { labelOf, scoreKey, setScore, useCrate } from '../state/crate';
import type { Kind } from '../types';

const STARS = [1, 2, 3, 4, 5];
const STAR_PATH = 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 10l6.6-.9z';

/** A saved 0-10 score as stars: each half star is one point. */
const stars = (score: number) => `${score / 2} ${score === 2 ? 'star' : 'stars'}`;

function Star() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={STAR_PATH} />
    </svg>
  );
}

/**
 * The user's own rating for a song or artist (US2), shown as five stars with
 * half stars. It is saved as the same 0-10 whole number as before (a half
 * star is one point), and stays separate from the Elo score that matchups
 * produce: picking stars here does not move the ranking, and matchups do not
 * change the stars.
 *
 * The stars fill up to the cursor (or the focused half) to preview the
 * choice, and fall back to the saved rating when it leaves.
 */
export function ScorePicker({ kind, id }: { kind: Kind; id: string }) {
  const scores = useCrate()[scoreKey(kind)];
  const current = scores[id];
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? current ?? 0;
  const what = kind === 'songs' ? 'song' : 'artist';

  /** One half of a star: an invisible button over that half. */
  const half = (score: number, side: 'left' | 'right') => (
    <button
      className={`star-half is-${side}`}
      aria-label={stars(score)}
      aria-pressed={current === score}
      onMouseEnter={() => setPreview(score)}
      onFocus={() => setPreview(score)}
      onBlur={() => setPreview(null)}
      onClick={() => setScore(kind, id, score)}
    />
  );

  return (
    <div className="score-picker">
      <div className="score-picker-head">
        <span className="eyebrow">Your rating</span>
        <span className="small muted" aria-live="polite">
          {preview !== null
            ? stars(preview)
            : current === undefined
              ? `Not rated · click a star to rate this ${what}`
              : `${current / 2} / 5`}
        </span>
      </div>
      <div className="score-picker-row">
        <div className="stars" role="group" aria-label={`Your rating for ${labelOf(kind, id)}, half a star to 5 stars`} onMouseLeave={() => setPreview(null)}>
          {STARS.map((n) => (
            <span key={n} className={`star${preview !== null ? ' is-preview' : ''}`}>
              <Star />
              <span className="star-fill" style={{ width: shown >= n * 2 ? '100%' : shown === n * 2 - 1 ? '50%' : 0 }}>
                <Star />
              </span>
              {half(n * 2 - 1, 'left')}
              {half(n * 2, 'right')}
            </span>
          ))}
        </div>
        {current !== undefined && (
          <button className="btn-link score-clear" onClick={() => setScore(kind, id, null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
