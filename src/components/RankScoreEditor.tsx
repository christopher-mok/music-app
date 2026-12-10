import { useEffect, useState } from 'react';
import { BANDS, SCORE_MAX, SCORE_MIN, bucketForScore, eloForScore, score } from '../lib/elo';
import { eloKey, labelOf, setRankScore, useCrate } from '../state/crate';
import type { Kind } from '../types';

/**
 * Set the ranking score (the 0-10 number from matchups) by hand. The score
 * becomes an ordinary Elo rating, so the item moves to that spot in the
 * ranking and later matchups keep adjusting it. Separate from the stars.
 */
export function RankScoreEditor({ kind, id }: { kind: Kind; id: string }) {
  const elo = useCrate()[eloKey(kind)];
  const ranked = id in elo;
  const current = ranked ? score(elo[id]) : '';
  const [draft, setDraft] = useState(current);
  // Follow the saved score when matchups (or another editor) change it.
  useEffect(() => setDraft(current), [current]);

  const value = Number(draft);
  const valid = draft.trim() !== '' && Number.isFinite(value) && value >= SCORE_MIN && value <= SCORE_MAX;
  const changed = valid && (!ranked || eloForScore(value) !== elo[id]);
  const inputId = `rank-score-${kind}-${id}`;
  const what = kind === 'songs' ? 'song' : 'artist';

  return (
    <form
      className="rank-score"
      onSubmit={(e) => {
        e.preventDefault();
        if (!changed) return;
        setRankScore(kind, id, value);
        // The submit button disables once the score is saved; keep focus here rather than losing it to <body>.
        document.getElementById(inputId)?.focus();
      }}
    >
      <div className="score-picker-head">
        <label className="eyebrow" htmlFor={inputId}>
          Ranking score
        </label>
        <span className="small muted" aria-live="polite">
          {!valid
            ? `Enter ${SCORE_MIN}–${SCORE_MAX}`
            : `${BANDS[bucketForScore(value)].label} · matchups keep adjusting it`}
        </span>
      </div>
      <div className="score-picker-row">
        <input
          id={inputId}
          className="rank-score-input"
          type="number"
          inputMode="decimal"
          min={SCORE_MIN}
          max={SCORE_MAX}
          step={0.1}
          value={draft}
          placeholder={ranked ? undefined : 'Unranked'}
          aria-describedby={`${inputId}-hint`}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="btn btn-outline" type="submit" disabled={!changed}>
          {ranked ? 'Set score' : `Rank ${what} at this score`}
        </button>
      </div>
      <span id={`${inputId}-hint`} className="sr-only">
        Sets the 0 to 10 ranking score for {labelOf(kind, id)}.
      </span>
    </form>
  );
}
