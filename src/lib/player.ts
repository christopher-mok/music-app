import { previewUrl } from '../data/catalog';
import type { Track } from '../types';

/*
 * Where the player's sound comes from. Today the only source is the 30s
 * Deezer preview. Full-song playback (e.g. a YouTube embed) is meant to slot
 * in later as another AudioSource, with no other change to the player state.
 */

export interface AudioEvents {
  /** Playback position and the length of what is actually playing, in seconds. */
  onTime: (pos: number, length: number) => void;
  /** The clip reached its end on its own. */
  onEnded: () => void;
  /** The clip could not be loaded or played. */
  onError: (message: string) => void;
}

/** `cancelled`: a newer play() or a pause() replaced this one. */
export type PlayResult = 'playing' | 'unavailable' | 'cancelled';

/** A point in the audio graph that can be analysed. */
export interface AudioTap {
  context: AudioContext;
  node: AudioNode;
}

export interface AudioSource {
  /** Short label for the UI, e.g. "Preview". */
  readonly label: string;
  canPlay(track: Track): boolean;
  /** Load and start a track. */
  play(track: Track): Promise<PlayResult>;
  /** Continue the loaded track. */
  resume(): void;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  /**
   * The signal for analysis, before volume is applied, or null if this source
   * can't provide one. Call it from a user gesture so the audio may start.
   */
  tap(): AudioTap | null;
}

/** 30-second previews from Deezer, resolved through the API server. */
export class PreviewSource implements AudioSource {
  readonly label = 'Preview';
  private el: HTMLAudioElement | null = null;
  /** Increments per load so a slow URL lookup cannot start a stale track. */
  private loadId = 0;
  private volume = 0.7;
  /** Built on first `tap()`. From then on all sound flows through it. */
  private graph: (AudioTap & { gain: GainNode }) | null = null;

  constructor(private events: AudioEvents) {}

  private audio(): HTMLAudioElement {
    if (!this.el) {
      const el = new Audio();
      // Must precede src, or Web Audio receives only silence from the CDN's audio.
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.volume = this.volume;
      el.addEventListener('timeupdate', () => this.events.onTime(el.currentTime, el.duration || 30));
      el.addEventListener('ended', () => this.events.onEnded());
      el.addEventListener('error', () => {
        if (el.getAttribute('src')) this.events.onError('That preview could not be loaded.');
      });
      this.el = el;
    }
    return this.el;
  }

  canPlay(track: Track): boolean {
    return track.hasPreview;
  }

  async play(track: Track): Promise<PlayResult> {
    const id = ++this.loadId;
    const el = this.audio();
    this.wakeGraph(); // before any await, while still inside the click
    el.pause();
    if (!this.canPlay(track)) return 'unavailable';
    let url: string | null;
    try {
      url = await previewUrl(track.id);
    } catch {
      // The lookup failed (server down, offline, rate limit). That says nothing about the song.
      if (id === this.loadId) this.events.onError('Could not load the preview. Check your connection and press play to try again.');
      return 'cancelled';
    }
    if (id !== this.loadId) return 'cancelled';
    if (!url) return 'unavailable';
    el.src = url;
    try {
      await el.play();
      return 'playing';
    } catch (e) {
      // A newer load interrupting this one is not a failure of this track.
      if (id !== this.loadId || (e as DOMException).name === 'AbortError') return 'cancelled';
      this.events.onError('The browser blocked playback. Press play to start.');
      return 'cancelled';
    }
  }

  resume() {
    this.wakeGraph();
    if (this.el?.getAttribute('src')) void this.el.play().catch(() => undefined);
  }

  pause() {
    this.loadId++; // cancel any load still waiting on its URL
    this.el?.pause();
  }

  seek(seconds: number) {
    if (this.el && Number.isFinite(this.el.duration)) this.el.currentTime = Math.min(seconds, this.el.duration);
  }

  setVolume(volume: number) {
    this.volume = volume;
    // Once tapped, volume lives on the gain node so quiet playback still animates fully.
    if (this.graph) this.graph.gain.gain.value = volume;
    else if (this.el) this.el.volume = volume;
  }

  tap(): AudioTap | null {
    if (!this.graph) {
      if (typeof AudioContext === 'undefined') return null;
      const el = this.audio();
      const context = new AudioContext();
      const node = context.createMediaElementSource(el);
      const gain = context.createGain();
      gain.gain.value = this.volume;
      node.connect(gain).connect(context.destination);
      el.volume = 1;
      this.graph = { context, node, gain };
    }
    this.wakeGraph();
    return this.graph;
  }

  private wakeGraph() {
    const context = this.graph?.context;
    if (context && context.state !== 'running') void context.resume().catch(() => undefined);
  }
}
