import { mad, MAD_TO_SIGMA, median } from './stats';

export const BASELINE_WINDOW = 30;

/**
 * Classical baseline the autoencoder is compared against: robust rolling z-score.
 *
 * For every point, the median and MAD of the previous `window` points describe
 * what "normal" looked like just before it; the score is how many robust sigmas
 * the point is away from that. No training, no parameters besides the window.
 */
export function rollingZScores(values: number[], window = BASELINE_WINDOW): number[] {
  const scores = new Array<number>(values.length).fill(0);
  const minHistory = Math.max(5, Math.floor(window / 3));

  // smallest sigma we accept, relative to the overall spread of the series
  const globalCenter = median(values);
  const floor = Math.max(mad(values, globalCenter) * MAD_TO_SIGMA * 0.1, 1e-9);

  for (let i = minHistory; i < values.length; i++) {
    const history = values.slice(Math.max(0, i - window), i);
    const center = median(history);
    const sigma = Math.max(mad(history, center) * MAD_TO_SIGMA, floor);
    scores[i] = Math.abs(values[i] - center) / sigma;
  }
  return scores;
}
