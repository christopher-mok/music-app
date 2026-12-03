import { labelOf, scoreKey, setScore, useCrate } from '../state/crate';
import type { Kind } from '../types';

const VALUES = Array.from({ length: 11 }, (_, i) => i);

/**
 * The user's own 0-10 score for a song or artist (US2). Separate from the
 * Elo score that matchups produce: picking a number here does not move the
 * ranking, and matchups do not change this number.
 */
export function ScorePicker({ kind, id }: { kind: Kind; id: string }) {
  const scores = useCrate()[scoreKey(kind)];
  const current = scores[id];
  const what = kind === 'songs' ? 'song' : 'artist';
  const label = `Your rating for ${labelOf(kind, id)}, 0 to 10`;

  return (
    <div className="score-picker">
      <div className="score-picker-head">
        <span className="eyebrow">Your rating</span>
        <span className="small muted" aria-live="polite">
          {current === undefined ? `Not rated · tap a number to rate this ${what}` : `${current} / 10`}
        </span>
      </div>
      <div className="score-picker-row" role="group" aria-label={label}>
        {VALUES.map((n) => (
          <button
            key={n}
            className="score-btn"
            aria-pressed={current === n}
            aria-label={`${n} out of 10`}
            onClick={() => setScore(kind, id, n)}
          >
            {n}
          </button>
        ))}
        {current !== undefined && (
          <button className="btn-link score-clear" onClick={() => setScore(kind, id, null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
