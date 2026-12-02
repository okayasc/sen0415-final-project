import { median } from './stats';
import { DetectorOutput } from './detect';
import { overlaps } from './segments';

export type DetectorName = 'autoencoder' | 'zscore';

/** one detected event, described in the terms a person would use */
export interface AnomalyInsight {
  id: string;
  seriesKey: string;
  seriesName: string;
  color: string;
  detector: DetectorName;
  /** start / end of the event (ms) */
  from: number;
  to: number;
  /** the point that is furthest from the level before the event */
  peakTime: number;
  peakValue: number;
  /** median of the points right before the event: "what was normal" */
  baseline: number;
  delta: number;
  /** delta relative to the baseline, null when the baseline is ~0 */
  deltaPercent: number | null;
  direction: 'above' | 'below' | 'flat';
  /** highest score of the event divided by the threshold (1 = just over it) */
  strength: number;
  /** the other detector flagged it too */
  confirmed: boolean;
  /** number of points in the event */
  points: number;
}

export interface InsightInput {
  seriesKey: string;
  seriesName: string;
  color: string;
  times: number[];
  values: number[];
  autoencoder?: DetectorOutput;
  zscore?: DetectorOutput;
}

const BASELINE_POINTS = 20;

/**
 * Turns raw detector output into explained events.
 * The autoencoder is the primary detector when it ran; the z-score baseline is
 * then only used to mark events that both methods agree on.
 */
export function buildInsights(inputs: InsightInput[]): AnomalyInsight[] {
  const insights: AnomalyInsight[] = [];

  for (const input of inputs) {
    const detector: DetectorName | undefined = input.autoencoder ? 'autoencoder' : input.zscore ? 'zscore' : undefined;
    if (!detector) {
      continue;
    }
    const primary = (detector === 'autoencoder' ? input.autoencoder : input.zscore) as DetectorOutput;
    const other = detector === 'autoencoder' ? input.zscore : undefined;
    const { times, values } = input;

    for (const segment of primary.segments) {
      if (segment.end >= values.length) {
        continue; // stale result for a series that got shorter in the meantime
      }
      const before = values.slice(Math.max(0, segment.start - BASELINE_POINTS), segment.start);
      // an event at the very beginning has no "before", fall back to the whole series
      const baseline = median(before.length >= 3 ? before : values);

      let peak = segment.start;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = segment.start; i <= segment.end; i++) {
        lo = Math.min(lo, values[i]);
        hi = Math.max(hi, values[i]);
        if (Math.abs(values[i] - baseline) > Math.abs(values[peak] - baseline)) {
          peak = i;
        }
      }
      const points = segment.end - segment.start + 1;
      const delta = values[peak] - baseline;
      const spread = hi - lo;
      // A frozen sensor repeats its last good value: no spread at all inside the event,
      // and the value is still within what the series did just before.
      const recent = before.length >= 3 ? before : values;
      const recentRange = Math.max(...recent) - Math.min(...recent);
      const flat = points >= 4 && spread <= Math.abs(baseline) * 1e-6 + 1e-9 && Math.abs(delta) <= recentRange;

      insights.push({
        id: `${input.seriesKey}@${times[segment.start]}`,
        seriesKey: input.seriesKey,
        seriesName: input.seriesName,
        color: input.color,
        detector,
        from: times[segment.start],
        to: times[segment.end],
        peakTime: times[peak],
        peakValue: values[peak],
        baseline,
        delta,
        deltaPercent: Math.abs(baseline) > 1e-9 ? (delta / Math.abs(baseline)) * 100 : null,
        direction: flat ? 'flat' : delta >= 0 ? 'above' : 'below',
        strength: primary.threshold > 0 && Number.isFinite(primary.threshold) ? segment.peakScore / primary.threshold : 1,
        confirmed: Boolean(other?.segments.some((s) => overlaps(s, segment, 2))),
        points,
      });
    }
  }

  // newest first, that is what somebody watching a live panel cares about
  return insights.sort((a, b) => b.from - a.from);
}
