import { overlaps, Segment, toSegments } from './segments';

export interface Metrics {
  /** number of real anomaly events in the labels */
  truth: number;
  /** number of events the detector reported */
  predicted: number;
  /** real events that were found */
  hits: number;
  /** reported events that match no real event */
  falseAlarms: number;
  precision: number;
  recall: number;
  f1: number;
}

/**
 * Event based scoring against ground-truth labels.
 *
 * Points are grouped into events first, then events are matched by overlap
 * (with a tolerance of a few points). Counting events instead of points is
 * deliberate: an operator cares whether an incident was noticed, not whether
 * every single sample of it was flagged, and point-wise scores would be
 * dominated by the longest incident.
 */
export function evaluate(truthFlags: boolean[], predictedFlags: boolean[], tolerance = 2): Metrics {
  const none = new Array<number>(Math.max(truthFlags.length, predictedFlags.length)).fill(0);
  const truth = toSegments(truthFlags, none, 0);
  const predicted = toSegments(predictedFlags, none);
  return evaluateSegments(truth, predicted, tolerance);
}

export function evaluateSegments(truth: Segment[], predicted: Segment[], tolerance = 2): Metrics {
  const hits = truth.filter((t) => predicted.some((p) => overlaps(t, p, tolerance))).length;
  const correct = predicted.filter((p) => truth.some((t) => overlaps(t, p, tolerance))).length;
  const falseAlarms = predicted.length - correct;

  const precision = predicted.length ? correct / predicted.length : truth.length ? 0 : 1;
  const recall = truth.length ? hits / truth.length : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return { truth: truth.length, predicted: predicted.length, hits, falseAlarms, precision, recall, f1 };
}
