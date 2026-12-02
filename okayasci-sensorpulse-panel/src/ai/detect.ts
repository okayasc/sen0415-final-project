import { TrainedAutoencoder } from './autoencoder';
import { BASELINE_WINDOW, rollingZScores } from './baseline';
import { bridgeGaps, Segment, toSegments } from './segments';
import { robustThreshold, sensitivityToK } from './threshold';

export interface DetectorOutput {
  /** anomaly score per point */
  scores: number[];
  threshold: number;
  flags: boolean[];
  segments: Segment[];
  /** autoencoder only: the value the network reproduced for each point */
  reconstruction?: number[];
}

function finish(scores: number[], threshold: number, reconstruction?: number[]): DetectorOutput {
  const flags = scores.map((s) => Number.isFinite(s) && s > threshold);
  return { scores, threshold, flags, segments: toSegments(flags, scores), reconstruction };
}

/** classical baseline: robust rolling z-score, flagged when above k sigmas */
export function detectWithBaseline(values: number[], sensitivity: number, window = BASELINE_WINDOW): DetectorOutput {
  return finish(rollingZScores(values, window), sensitivityToK(sensitivity));
}

/** points of a detected region must reach this share of the region's largest best-window error */
const LOCALIZE_RATIO = 0.3;

/**
 * Scores a series with an already trained autoencoder.
 *
 * Detection: the RMS reconstruction error of a point is compared with a
 * threshold that comes from the scores of the training series, so points that
 * arrive later (live mode) are judged against what the model saw as normal.
 *
 * Confirmation: a region found that way is kept only if at least one of its
 * points could not be explained by ANY window (best-window error above its own
 * threshold). This removes the shadows that a strong anomaly casts on the
 * windows around it.
 *
 * Localisation: the RMS error also rises for the neighbours of an anomaly
 * (they share windows with it), which would make every event look wider than
 * it is. So both ends of each detected region are trimmed back to the first /
 * last point that no window could explain (high best-window error). Only the
 * ends are trimmed: cutting inside would split one event into several.
 */
export function detectWithAutoencoder(model: TrainedAutoencoder, values: number[], sensitivity: number): DetectorOutput {
  const { scores, bestError, reconstruction } = model.score(values);
  const threshold = robustThreshold(model.trainScores, sensitivityToK(sensitivity));
  const flags = scores.map((s) => Number.isFinite(s) && s > threshold);
  // same rule as for the RMS score, applied to the best-window errors
  const confirmThreshold = robustThreshold(model.trainBestErrors, sensitivityToK(sensitivity));

  for (const region of toSegments(flags, scores, 0)) {
    let peak = 0;
    for (let i = region.start; i <= region.end; i++) {
      peak = Math.max(peak, bestError[i]);
    }
    // A region where every point can be explained by some window is only the
    // "shadow" of a nearby anomaly (or noise), not an event of its own.
    if (peak <= confirmThreshold) {
      flags.fill(false, region.start, region.end + 1);
      continue;
    }
    const limit = peak * LOCALIZE_RATIO;
    let first = region.start;
    let last = region.end;
    while (first < last && bestError[first] < limit) {
      flags[first++] = false;
    }
    while (last > first && bestError[last] < limit) {
      flags[last--] = false;
    }
  }

  // The network reacts to the edges of a long event (the jump and the return)
  // more than to its flat middle. If the series has not come back to its old
  // level in between, both edges belong to the same event.
  bridgeGaps(flags, values, model.windowSize * 3);

  return { scores, threshold, flags, segments: toSegments(flags, scores), reconstruction };
}
