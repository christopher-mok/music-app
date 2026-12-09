/*
 * The user's recommender settings: how much each similarity signal counts and
 * how strongly popular artists are held back. Shared by the recommender
 * (recommend.ts), the saved-settings store (userStore.ts) and the routes.
 */

export type Signal = 'listeners' | 'audio' | 'genre' | 'text';
export const SIGNALS: readonly Signal[] = ['listeners', 'audio', 'genre', 'text'];

export interface Tuning {
  /** Slider positions, 0-100 each. Only their shares matter: see `shares`. */
  weights: Record<Signal, number>;
  /**
   * How much the most popular artist's score is cut, from POPULARITY_MIN
   * (a negative cut, so popular artists are boosted) to POPULARITY_MAX.
   * Each candidate is multiplied by 1 - popularity * its popularity percentile.
   */
  popularity: number;
}

export const WEIGHT_MAX = 100;
export const POPULARITY_MIN = -0.5;
export const POPULARITY_MAX = 0.9;

/** The settings everyone starts with; they reproduce the original fixed recommender. */
export const DEFAULT_TUNING: Tuning = {
  weights: { listeners: 40, audio: 30, genre: 20, text: 10 },
  popularity: 0.15,
};

/** Each signal's share of the total, summing to 1. All zeros fall back to the defaults. */
export function shares(weights: Record<Signal, number>): Record<Signal, number> {
  const sum = SIGNALS.reduce((s, k) => s + weights[k], 0);
  const w = sum > 0 ? weights : DEFAULT_TUNING.weights;
  const total = sum > 0 ? sum : SIGNALS.reduce((s, k) => s + w[k], 0);
  return Object.fromEntries(SIGNALS.map((k) => [k, w[k] / total])) as Record<Signal, number>;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validates tuning from a request. Returns the tuning or an error message. */
export function parseTuning(v: unknown): Tuning | string {
  if (typeof v !== 'object' || v === null) return 'body must be { weights, popularity }';
  const { weights, popularity } = v as Record<string, unknown>;
  if (typeof weights !== 'object' || weights === null) return 'weights must be an object';
  const w = weights as Record<string, unknown>;
  const out = {} as Record<Signal, number>;
  for (const k of SIGNALS) {
    if (!isNum(w[k]) || w[k] < 0 || w[k] > WEIGHT_MAX) return `weights.${k} must be a number from 0 to ${WEIGHT_MAX}`;
    out[k] = w[k];
  }
  if (!isNum(popularity) || popularity < POPULARITY_MIN || popularity > POPULARITY_MAX) {
    return `popularity must be a number from ${POPULARITY_MIN} to ${POPULARITY_MAX}`;
  }
  return { weights: out, popularity };
}

/** Reads tuning from query parameters (?listeners=&audio=&genre=&text=&popularity=). */
export function tuningFromQuery(q: Record<string, unknown>): Tuning | string {
  const num = (k: string) => (typeof q[k] === 'string' && q[k] !== '' ? Number(q[k]) : undefined);
  return parseTuning({
    weights: Object.fromEntries(SIGNALS.map((k) => [k, num(k)])),
    popularity: num('popularity'),
  });
}
