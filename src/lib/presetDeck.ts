/*
 * Which visualizer preset is showing and when to move on. Knows nothing about
 * rendering: the visualizer feeds it time and draws whatever `index` says.
 */

/** Seconds a preset stays up before auto-advancing. */
export const PRESET_SECONDS = 20;

export interface Deck {
  index: number;
  /** While held, the timer is frozen; next / previous still work. */
  held: boolean;
  /** Seconds the current preset has been showing. */
  elapsed: number;
}

/** Jump to any preset, wrapping at both ends. Restarts the timer. */
export function selectPreset(deck: Deck, index: number, count: number): Deck {
  return { ...deck, index: ((index % count) + count) % count, elapsed: 0 };
}

export const stepPreset = (deck: Deck, by: number, count: number) => selectPreset(deck, deck.index + by, count);

export const toggleHold = (deck: Deck): Deck => ({ ...deck, held: !deck.held });

/** Advance the timer by `seconds` of playback. */
export function tickDeck(deck: Deck, seconds: number, count: number): Deck {
  if (deck.held) return deck;
  const elapsed = deck.elapsed + seconds;
  return elapsed >= PRESET_SECONDS ? stepPreset(deck, 1, count) : { ...deck, elapsed };
}
