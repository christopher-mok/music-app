import { POPULARITY_MAX, POPULARITY_MIN, SIGNALS, type Signal } from '../types';

/** How each similarity signal is named, explained and coloured everywhere in the app. */
export const SIGNAL_META: Record<Signal, { label: string; hint: string; color: string }> = {
  listeners: { label: 'Shared listeners', hint: 'People who play one also play the other', color: '#2438e0' },
  audio: { label: 'Sound', hint: 'How the music itself sounds, from the audio', color: '#c2410c' },
  genre: { label: 'Genre', hint: 'Overlapping genre tags', color: '#2e7d5b' },
  text: { label: 'Description', hint: 'How the artist is written about', color: '#a3336b' },
};

/** Each weight's share of the total (all zeros count as equal shares, like the server's fallback to defaults). */
export function sharesOf(weights: Record<Signal, number>): Record<Signal, number> {
  const sum = SIGNALS.reduce((s, k) => s + weights[k], 0);
  return Object.fromEntries(SIGNALS.map((k) => [k, sum > 0 ? weights[k] / sum : 0])) as Record<Signal, number>;
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The popularity dial in words. */
export function popularityText(p: number): string {
  if (Math.abs(p) < 0.005) return 'Popularity ignored';
  if (p < 0) return `Popular artists boosted up to +${pct(-p)}`;
  return `Popular artists cut up to −${pct(p)}`;
}

/** Where 0 sits on the dial, as a share of its width. */
export const POPULARITY_ZERO = -POPULARITY_MIN / (POPULARITY_MAX - POPULARITY_MIN);
