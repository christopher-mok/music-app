/**
 * TunePanel: the user's own controls over the recommender.
 *
 * Four signal sliders (used as shares, so only their proportions matter), a
 * popularity dial from mainstream to deep cuts, a live preview of the top
 * artists at the draft settings, and a short summary of what the user's
 * ratings say. "Suggest from my ratings" shows the settings the ratings
 * point to as ghost markers; nothing changes until the user accepts.
 *
 * Settings save shortly after the last change (see `commitTuning`).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { loadPreview } from '../data/userApi';
import { POPULARITY_ZERO, SIGNAL_META, pct, popularityText, sharesOf } from '../lib/signals';
import { commitTuning, draftTuning, go, openArtist, refreshTaste, useCrate } from '../state/crate';
import { DEFAULT_TUNING, POPULARITY_MAX, POPULARITY_MIN, type PreviewItem, SIGNALS, type Signal, type Tuning } from '../types';
import { Icon } from './Icon';

const SAVE_DELAY = 600;
const PREVIEW_DELAY = 200;

const same = (a: Tuning, b: Tuning) => a.popularity === b.popularity && SIGNALS.every((k) => a.weights[k] === b.weights[k]);

/** A bar split into each signal's share. */
export function SignalBar({ parts, total, label }: { parts: Partial<Record<Signal, number>>; total?: number; label?: string }) {
  const sum = total ?? SIGNALS.reduce((s, k) => s + Math.max(0, parts[k] ?? 0), 0);
  return (
    <span className="signal-bar" role="img" aria-label={label}>
      {SIGNALS.map((k) =>
        (parts[k] ?? 0) > 0 && sum > 0 ? (
          <span key={k} style={{ width: `${((parts[k] ?? 0) / sum) * 100}%`, background: SIGNAL_META[k].color }} title={`${SIGNAL_META[k].label} ${pct((parts[k] ?? 0) / sum)}`} />
        ) : null,
      )}
    </span>
  );
}

export function SignalLegend({ weights }: { weights?: Record<Signal, number> }) {
  return (
    <span className="signal-legend">
      {SIGNALS.map((k) => (
        <span key={k} className="signal-key">
          <span className="signal-dot" style={{ background: SIGNAL_META[k].color }} aria-hidden="true" />
          {SIGNAL_META[k].label}
          {weights && <span className="muted"> {pct(weights[k])}</span>}
        </span>
      ))}
    </span>
  );
}

function usePreview(tuning: Tuning, open: boolean) {
  const [state, setState] = useState<{ coldStart: boolean; top: PreviewItem[] } | null>(null);
  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      loadPreview(tuning, ctl.signal)
        .then(setState)
        .catch((e) => e.name !== 'AbortError' && console.error(e));
    }, PREVIEW_DELAY);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [tuning, open]);
  return state;
}

export function TunePanel() {
  const { tuning, taste } = useCrate();
  const [open, setOpen] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const saveTimer = useRef<number>();
  const id = useId();
  const share = sharesOf(tuning.weights);
  const preview = usePreview(tuning, open);
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    void refreshTaste();
  }, []);

  // The top artists when the panel was opened, so the preview can mark what the changes brought in.
  useEffect(() => {
    if (!open) return;
    loadPreview(tuning)
      .then((p) => setSaved(p.top.map((x) => x.id)))
      .catch(console.error);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- deliberately only on opening

  const change = (next: Tuning) => {
    draftTuning(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => commitTuning(next), SAVE_DELAY);
  };
  const setWeight = (k: Signal, v: number) => change({ ...tuning, weights: { ...tuning.weights, [k]: v } });
  const suggested = taste?.suggested ?? null;
  const isDefault = same(tuning, DEFAULT_TUNING);

  return (
    <section className="panel tune stack-14">
      <div className="tune-head">
        <div className="row-text">
          <span className="feature-title">Tune your recommendations</span>
          <span className="muted small">
            {SIGNALS.map((k) => `${SIGNAL_META[k].label} ${pct(share[k])}`).join(' · ')} · {popularityText(tuning.popularity)}
          </span>
        </div>
        <button type="button" className="btn btn-outline" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Tune'}
        </button>
      </div>

      {open && (
        <div id={id} className="tune-body fade">
          <div className="tune-controls stack-14">
            {taste && (
              <div className="tune-taste">
                <p className="small">{taste.ratings[0]}</p>
                <button type="button" className="btn-link small" onClick={() => go('profile')}>
                  More about your taste
                </button>
              </div>
            )}

            <div className="tune-sliders">
              {SIGNALS.map((k) => (
                <div key={k} className="tune-slider">
                  <label htmlFor={`${id}-${k}`} className="tune-label">
                    <span className="signal-dot" style={{ background: SIGNAL_META[k].color }} aria-hidden="true" />
                    <span className="strong">{SIGNAL_META[k].label}</span>
                    <span className="muted small">{SIGNAL_META[k].hint}</span>
                  </label>
                  <div className="tune-track">
                    <input
                      id={`${id}-${k}`}
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={tuning.weights[k]}
                      style={{ accentColor: SIGNAL_META[k].color }}
                      onChange={(e) => setWeight(k, Number(e.target.value))}
                      aria-valuetext={`${tuning.weights[k]}, ${pct(share[k])} of the mix`}
                    />
                    {suggesting && suggested && (
                      <span className="tune-ghost" style={{ left: `${suggested[k]}%` }} title={`Suggested: ${suggested[k]}`} aria-hidden="true" />
                    )}
                  </div>
                  <span className="tune-share">{pct(share[k])}</span>
                </div>
              ))}
            </div>

            <SignalBar parts={share} label={`Mix: ${SIGNALS.map((k) => `${SIGNAL_META[k].label} ${pct(share[k])}`).join(', ')}`} />

            <div className="tune-slider is-dial">
              <label htmlFor={`${id}-pop`} className="tune-label">
                <span className="strong">Popularity</span>
                <span className="muted small">{popularityText(tuning.popularity)}</span>
              </label>
              <div className="tune-track">
                <input
                  id={`${id}-pop`}
                  type="range"
                  min={POPULARITY_MIN}
                  max={POPULARITY_MAX}
                  step={0.05}
                  value={tuning.popularity}
                  onChange={(e) => change({ ...tuning, popularity: Math.round(Number(e.target.value) * 100) / 100 })}
                  aria-valuetext={popularityText(tuning.popularity)}
                />
                <span className="tune-zero" style={{ left: `${POPULARITY_ZERO * 100}%` }} aria-hidden="true" />
              </div>
              <span className="tune-ends muted small" aria-hidden="true">
                <span>Mainstream</span>
                <span>Deep cuts</span>
              </span>
            </div>

            {suggesting && suggested && taste ? (
              <div className="tune-suggest">
                <p className="small">
                  Your ratings point to more <strong>{taste.strongest ? SIGNAL_META[taste.strongest].label.toLowerCase() : 'balance'}</strong>. The markers
                  show half the defaults plus half of what your ratings say:{' '}
                  {SIGNALS.map((k) => `${SIGNAL_META[k].label.toLowerCase()} ${suggested[k]}`).join(', ')}.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-dark"
                    onClick={() => {
                      change({ ...tuning, weights: { ...suggested } });
                      setSuggesting(false);
                    }}
                  >
                    Use these
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => setSuggesting(false)}>
                    Keep mine
                  </button>
                </div>
              </div>
            ) : (
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={!suggested}
                  title={suggested ? undefined : taste?.enough ? 'No signal matches your ratings yet' : 'Rank a few more artists first'}
                  onClick={() => setSuggesting(true)}
                >
                  <Icon name="spark" size={14} /> Suggest from my ratings
                </button>
                <button type="button" className="btn btn-outline" disabled={isDefault} onClick={() => change(DEFAULT_TUNING)}>
                  Reset to defaults
                </button>
              </div>
            )}
          </div>

          <div className="tune-preview">
            <h3 className="list-heading small">Top artists at these settings</h3>
            {!preview ? (
              <p className="muted small">Loading…</p>
            ) : preview.coldStart ? (
              <p className="muted small">Rank at least 3 artists you love to see a preview.</p>
            ) : (
              <ol className="tune-preview-list">
                {preview.top.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="tune-preview-name" onClick={() => openArtist(p.id)}>
                      {p.name}
                    </button>
                    {saved.length > 0 && !saved.includes(p.id) && <span className="tune-new">new</span>}
                    <span className="muted small">{p.genres.join(', ')}</span>
                    <SignalBar parts={p.bySignal} label={`Where ${p.name}'s score comes from`} />
                  </li>
                ))}
              </ol>
            )}
            <SignalLegend />
          </div>
        </div>
      )}
    </section>
  );
}
