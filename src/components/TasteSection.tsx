/**
 * "Your taste" on the Profile page, in two parts: what the user's ratings
 * say (with how well each signal matches them) and how they have tuned the
 * recommender. Every sentence comes from server/taste.ts, which also returns
 * the numbers behind it.
 */
import { useEffect } from 'react';
import { SIGNAL_META, sharesOf } from '../lib/signals';
import { go, refreshTaste, useCrate } from '../state/crate';
import { SIGNALS } from '../types';
import { SignalBar } from './TunePanel';

export function TasteSection() {
  const { taste, tuning, songElo, artistElo } = useCrate();

  // Ratings may have changed since the last look.
  useEffect(() => {
    void refreshTaste();
  }, [songElo, artistElo]);

  return (
    <section className="panel taste stack-16">
      <h2>Your taste</h2>
      {!taste ? (
        <p className="muted small">Loading…</p>
      ) : (
        <div className="grid two-col taste-cols">
          <div className="stack-14">
            <h3 className="list-heading small">What your ratings say</h3>
            <ul className="taste-lines">
              {taste.ratings.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {taste.enough && (
              <figure className="agreement">
                <figcaption className="muted small">
                  How well each signal matches your ratings, from −1 (opposite) to 1 (perfectly), across {taste.rated} rated artists
                </figcaption>
                {SIGNALS.map((k) => {
                  const v = taste.agreement[k].value;
                  return (
                    <div key={k} className="agreement-row">
                      <span className="agreement-label">
                        <span className="signal-dot" style={{ background: SIGNAL_META[k].color }} aria-hidden="true" />
                        {SIGNAL_META[k].label}
                      </span>
                      <span className="agreement-track" aria-hidden="true">
                        <span className="agreement-mid" />
                        {v !== null && (
                          <span
                            className="agreement-bar"
                            style={{
                              left: `${50 + Math.min(0, v) * 50}%`,
                              width: `${Math.abs(v) * 50}%`,
                              background: SIGNAL_META[k].color,
                            }}
                          />
                        )}
                      </span>
                      <span className="agreement-value">{v === null ? 'no data' : v.toFixed(2)}</span>
                    </div>
                  );
                })}
              </figure>
            )}
          </div>
          <div className="stack-14">
            <h3 className="list-heading small">How you've tuned it</h3>
            <ul className="taste-lines">
              {taste.tuning.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <SignalBar parts={sharesOf(tuning.weights)} label="Your current mix" />
            <div className="actions">
              <button type="button" className="btn btn-outline" onClick={() => go('recs')}>
                Tune recommendations
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
