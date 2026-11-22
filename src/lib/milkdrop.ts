import type { Visualizer } from 'butterchurn';
import { PRESETS } from '../data/visualizerPresets';
import type { AudioTap } from './player';

/*
 * Wraps Butterchurn (MilkDrop 2 in WebGL): loading, sizing, the frame loop and
 * teardown. Knows nothing about React.
 */

/** Seconds one preset takes to melt into the next. */
const BLEND_SECONDS = 2.5;
/** While paused, how long to keep drawing after a change before freezing. */
const SETTLE_MS = 3000;
/** Presets are fill-rate heavy, so large Retina screens render below native. */
const MAX_PIXELS = 2_200_000;
/** 120Hz screens don't need twice the GPU work. The slack absorbs timer jitter. */
const MIN_FRAME_MS = 1000 / 60 - 2;

export interface Milkdrop {
  show(index: number): void;
  setPlaying(playing: boolean): void;
  destroy(): void;
}

/** These are UMD bundles, so depending on the bundler the API may sit one `default` deeper. */
const unwrap = <T>(mod: T): T => (mod as T & { default?: T }).default ?? mod;

/** Code-split: none of this downloads until the visualizer is first opened. */
async function loadLibrary() {
  const [engine, images, base, extra] = await Promise.all([
    import('butterchurn'),
    import('butterchurn/lib/butterchurnExtraImages.min.js'),
    import('butterchurn-presets'),
    import('butterchurn-presets/lib/butterchurnPresetsExtra.min.js'),
  ]);
  return {
    butterchurn: unwrap(engine.default),
    images: unwrap(images.default).getImages(),
    presets: { ...unwrap(base.default).getPresets(), ...unwrap(extra.default).getPresets() },
  };
}

function fitPixels(el: HTMLElement) {
  const width = Math.max(1, el.clientWidth);
  const height = Math.max(1, el.clientHeight);
  const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Resolves to null if `signal` aborted while loading. `onError` is for failures after start. */
export async function createMilkdrop(
  host: HTMLElement,
  tap: AudioTap,
  signal: AbortSignal,
  onError: (message: string) => void,
): Promise<Milkdrop | null> {
  const { butterchurn, images, presets } = await loadLibrary();
  if (signal.aborted) return null;

  const canvas = document.createElement('canvas');
  // Butterchurn assumes WebGL2 and throws an unhelpful TypeError without it.
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
  });
  if (!gl) throw new Error('The visualizer needs WebGL2, which this browser has turned off or does not support.');

  let { width, height } = fitPixels(host);
  canvas.width = width;
  canvas.height = height;

  // pixelRatio 1 because the sizes we pass are already in device pixels.
  const viz: Visualizer = butterchurn.createVisualizer(tap.context, canvas, { width, height, pixelRatio: 1 });
  viz.loadExtraImages(images);
  viz.connectAudio(tap.node);
  host.append(canvas);

  let raf = 0;
  let last = 0;
  let playing = false;
  let settleUntil = 0;
  let hasPreset = false;
  let dead = false;

  function fail(message: string, error?: unknown) {
    if (dead) return;
    if (error) console.error(error);
    destroy();
    onError(message);
  }

  function frame(now: number) {
    raf = 0;
    if (!playing && now > settleUntil) {
      last = 0;
      return; // frozen until play or a preset change wakes it
    }
    raf = requestAnimationFrame(frame);
    if (last && now - last < MIN_FRAME_MS) return;
    const elapsedTime = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
    last = now;
    try {
      viz.render({ elapsedTime });
    } catch (error) {
      fail('The visualizer stopped unexpectedly.', error);
    }
  }

  function wake() {
    if (!raf && !dead && hasPreset) raf = requestAnimationFrame(frame);
  }

  const observer = new ResizeObserver(() => {
    const size = fitPixels(host);
    if (size.width === width && size.height === height) return;
    ({ width, height } = size);
    canvas.width = width;
    canvas.height = height;
    viz.setRendererSize(width, height);
  });
  observer.observe(host);

  const onLost = () => fail('The browser reset the graphics context.');
  canvas.addEventListener('webglcontextlost', onLost);

  function destroy() {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    observer.disconnect();
    canvas.removeEventListener('webglcontextlost', onLost);
    viz.disconnectAudio(tap.node);
    // Browsers allow only a few live contexts, so don't wait for garbage collection.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  }

  return {
    show(index) {
      if (dead) return;
      try {
        viz.loadPreset(presets[PRESETS[index].key], hasPreset ? BLEND_SECONDS : 0);
        hasPreset = true;
        settleUntil = performance.now() + SETTLE_MS;
        wake();
      } catch (error) {
        fail('That preset could not be loaded.', error);
      }
    },
    setPlaying(value) {
      playing = value;
      if (value) wake();
    },
    destroy,
  };
}
