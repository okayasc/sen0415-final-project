import { mad, MAD_TO_SIGMA, median } from './stats';

export const MIN_SENSITIVITY = 1;
export const MAX_SENSITIVITY = 10;

/**
 * The panel option is a 1..10 "sensitivity" slider, the detectors need a
 * multiplier k (how many robust sigmas above the median counts as anomalous).
 * 1 -> k = 10 (only extreme points), 10 -> k = 2.5 (flags a lot).
 */
export function sensitivityToK(sensitivity: number): number {
  const s = Math.min(MAX_SENSITIVITY, Math.max(MIN_SENSITIVITY, sensitivity));
  return 10 - ((s - MIN_SENSITIVITY) * 7.5) / (MAX_SENSITIVITY - MIN_SENSITIVITY);
}

/**
 * threshold = median + k * sigma, where sigma is estimated from the MAD.
 * Using the median/MAD keeps the threshold stable even if a few of the scores
 * it is computed from belong to anomalies.
 */
export function robustThreshold(scores: ArrayLike<number>, k: number): number {
  const finite = Array.from(scores).filter((s) => Number.isFinite(s));
  if (finite.length === 0) {
    return Infinity;
  }
  const center = median(finite);
  // a perfectly flat error curve would give sigma = 0 and flag every rounding error
  const sigma = Math.max(mad(finite, center) * MAD_TO_SIGMA, Math.abs(center) * 0.05, 1e-6);
  return center + k * sigma;
}
