import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { artistOf, trackOf } from '../data/catalog';
import { PRESETS } from '../data/visualizerPresets';
import { createMilkdrop, type Milkdrop } from '../lib/milkdrop';
import { PRESET_SECONDS, selectPreset, stepPreset, tickDeck, toggleHold, type Deck } from '../lib/presetDeck';
import { audioTap, next, prev, setVolume, togglePlay, toggleVisualizer, useCrate } from '../state/crate';
import { Cover } from './Cover';
import { Icon } from './Icon';
import { SeekBar } from './PlayerBar';
import { PresetPicker } from './PresetPicker';

const IDLE_MS = 3000;
const TICK_MS = 250;
const COUNT = PRESETS.length;

/** Outlives the component, so reopening resumes on the same preset. */
let savedDeck: Deck = { index: 0, held: false, elapsed: 0 };

/** Set once the photosensitivity warning is accepted, so it shows once per visit. */
let warned = false;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function toggleFullscreen(el: HTMLElement | null) {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void el?.requestFullscreen?.().catch(() => undefined);
}

export function MilkdropVisualizer() {
  const { cur, playing, vol, toast } = useCrate();
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const [engine, setEngine] = useState<Milkdrop | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // MilkDrop flashes and moves fast, so everyone is warned before it starts (WCAG 2.3.1).
  const [consented, setConsented] = useState(() => warned);
  const consentButton = useRef<HTMLButtonElement>(null);
  const [deck, setDeck] = useState(savedDeck);
  const [browsing, setBrowsing] = useState(false);
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const browseButton = useRef<HTMLButtonElement>(null);

  const step = useCallback((by: number) => setDeck((d) => stepPreset(d, by, COUNT)), []);
  const hold = useCallback(() => setDeck(toggleHold), []);
  const closePicker = useCallback(() => {
    setBrowsing(false);
    browseButton.current?.focus();
  }, []);

  /* ------------------------------------------------------------- engine */

  useEffect(() => {
    if (!consented) return;
    const abort = new AbortController();
    let live: Milkdrop | null = null;
    const fail = (message: string) => {
      if (abort.signal.aborted) return;
      setEngine(null);
      setError(message);
    };
    setError('');
    (async () => {
      const tap = audioTap();
      if (!tap) throw new Error('This browser does not allow the audio to be analysed.');
      live = await createMilkdrop(stage.current!, tap, abort.signal, fail);
      if (live) setEngine(live);
    })().catch((e: unknown) => {
      console.error(e);
      fail(e instanceof Error ? e.message : 'The visualizer could not start.');
    });
    return () => {
      abort.abort();
      live?.destroy();
      setEngine(null);
    };
  }, [consented, attempt]);

  useEffect(() => engine?.show(deck.index), [engine, deck.index]);
  useEffect(() => engine?.setPlaying(playing), [engine, playing]);

  useEffect(() => {
    savedDeck = deck;
  }, [deck]);

  // The countdown only runs while there is music to watch, and not while choosing.
  const counting = !!engine && playing && !deck.held && !browsing;
  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setDeck((d) => tickDeck(d, TICK_MS / 1000, COUNT));
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [counting]);

  /* -------------------------------------------------------------- shell */

  // Make the app underneath inert while this is up, then hand focus back.
  useEffect(() => {
    const app = document.getElementById('root')!;
    const opener = document.activeElement as HTMLElement | null;
    app.inert = true;
    (consentButton.current ?? root.current)?.focus();
    return () => {
      app.inert = false;
      opener?.focus();
    };
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    setIdle(false);
    if (!playing || browsing || !engine) return;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Don't pull controls out from under the pointer or a keyboard user.
        if (root.current?.querySelector('.viz-chrome:hover, .viz-chrome :focus-visible')) arm();
        else setIdle(true);
      }, IDLE_MS);
    };
    const poke = () => {
      setIdle(false);
      arm();
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const;
    events.forEach((name) => window.addEventListener(name, poke));
    arm();
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, poke));
    };
  }, [playing, browsing, engine]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (browsing) closePicker();
        else toggleVisualizer();
        return;
      }
      // Leave typing, sliders and a focused button's own Space key alone.
      const range = target instanceof HTMLInputElement && target.type === 'range';
      if (target instanceof HTMLInputElement && !range) return;
      if (range && e.key.startsWith('Arrow')) return;
      if (e.key === ' ' && target.closest('button')) return;

      const actions: Record<string, () => void> = {
        arrowright: () => step(1),
        arrowleft: () => step(-1),
        n: () => step(1),
        p: () => step(-1),
        h: hold,
        ' ': togglePlay,
        b: () => (browsing ? closePicker() : setBrowsing(true)),
        f: () => toggleFullscreen(root.current),
      };
      const action = actions[e.key.toLowerCase()];
      if (!action) return;
      e.preventDefault();
      if (!e.repeat) action();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [browsing, closePicker, hold, step]);

  /* ------------------------------------------------------------- render */

  const track = trackOf(cur);
  const artist = artistOf(track.artistId);
  const preset = PRESETS[deck.index];

  return createPortal(
    <div
      ref={root}
      className={`viz${idle ? ' is-idle' : ''}${browsing ? ' is-browsing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Visualizer"
      tabIndex={-1}
    >
      <div
        ref={stage}
        className="viz-stage"
        onClick={() => browsing && closePicker()}
        onDoubleClick={() => toggleFullscreen(root.current)}
      />

      <header className="viz-top viz-chrome">
        <div className="viz-track">
          {cur && <Cover trackId={cur} size={48} radius={10} />}
          <div className="row-text">
            <span className="viz-track-title">{cur ? track.title : 'Nothing playing'}</span>
            <span className="viz-track-artist" role="status">
              {toast || (cur ? artist.name : '')}
            </span>
          </div>
        </div>
        <div className="viz-window">
          {document.fullscreenEnabled && (
            <button
              className="icon-btn"
              onClick={() => toggleFullscreen(root.current)}
              aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title="Fullscreen (F)"
            >
              <Icon name={fullscreen ? 'shrink' : 'expand'} />
            </button>
          )}
          <button className="icon-btn" onClick={toggleVisualizer} aria-label="Close visualizer" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </div>
      </header>

      {!consented ? (
        <div className="viz-message" role="alertdialog" aria-labelledby="viz-warning-title" aria-describedby="viz-warning-text">
          <h2 id="viz-warning-title">Flashing lights and fast motion</h2>
          <p id="viz-warning-text">
            The visualizer has rapidly changing light and fast movement, which may affect people with photosensitive epilepsy.
            {prefersReducedMotion() && ' Your system also asks for reduced motion.'}
          </p>
          <div className="viz-message-actions">
            <button
              ref={consentButton}
              className="viz-pill is-solid"
              onClick={() => {
                warned = true;
                setConsented(true);
                root.current?.focus(); // the button is about to unmount
              }}
            >
              Show visualizer
            </button>
            <button className="viz-pill" onClick={toggleVisualizer}>
              Close
            </button>
          </div>
        </div>
      ) : error ? (
        <div className="viz-message" role="alert">
          <h2>Visualizer unavailable</h2>
          <p>{error}</p>
          <button className="viz-pill is-solid" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      ) : !engine ? (
        <div className="viz-message" role="status">
          <p>Loading presets…</p>
        </div>
      ) : (
        !playing &&
        !browsing && (
          <button
            className="viz-paused"
            onClick={() => {
              root.current?.focus(); // this button is about to unmount
              togglePlay();
            }}
          >
            <Icon name="play" size={22} />
            Play to bring it to life
          </button>
        )
      )}

      <footer className="viz-dock viz-chrome">
        <div className="viz-presets">
          <button className="icon-btn" onClick={() => step(-1)} aria-label="Previous preset" title="Previous preset (←)">
            <Icon name="left" />
          </button>
          <button
            ref={browseButton}
            className="viz-current"
            onClick={() => (browsing ? closePicker() : setBrowsing(true))}
            aria-expanded={browsing}
            title="Browse presets (B)"
          >
            <span className="viz-current-title">{preset.title}</span>
            <span className="viz-current-sub">
              {preset.mood} · {preset.author}
            </span>
          </button>
          <div className="viz-preset-actions">
            <button className="viz-pill viz-browse" onClick={() => (browsing ? closePicker() : setBrowsing(true))} aria-label="Browse presets">
              <Icon name="grid" size={18} />
              <span>Browse</span>
            </button>
            <button className="viz-pill viz-hold" onClick={hold} aria-pressed={deck.held} title="Stay on this preset (H)">
              <Icon name="pin" size={18} />
              <span>{deck.held ? 'Held' : 'Hold'}</span>
            </button>
            <button className="viz-pill is-solid viz-next" onClick={() => step(1)} aria-label="Next preset" title="Next preset (→)">
              <span>Next preset</span>
              <Icon name="right" size={18} />
            </button>
          </div>
        </div>

        <div className={`viz-countdown${deck.held ? ' is-held' : ''}`} aria-hidden="true">
          <span style={{ transform: `scaleX(${deck.held ? 1 : deck.elapsed / PRESET_SECONDS})` }} />
        </div>

        <div className="viz-transport">
          <button className="icon-btn" onClick={prev} aria-label="Previous song">
            <Icon name="prev" />
          </button>
          <button className="play-btn" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">
            <Icon name={playing ? 'pause' : 'play'} size={22} />
          </button>
          <button className="icon-btn" onClick={() => next()} aria-label="Next song">
            <Icon name="next" />
          </button>
          <SeekBar />
          <div className="volume">
            <Icon name="volume" />
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={100}
              value={Math.round(vol * 100)}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
            />
          </div>
        </div>
      </footer>

      {browsing && (
        <PresetPicker current={deck.index} onPick={(i) => setDeck((d) => selectPreset(d, i, COUNT))} onClose={closePicker} />
      )}
    </div>,
    document.body,
  );
}
