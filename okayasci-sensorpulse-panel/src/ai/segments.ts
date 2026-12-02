import { mad, MAD_TO_SIGMA, median } from './stats';

export interface Segment {
  /** index of the first and last flagged point (inclusive) */
  start: number;
  end: number;
  /** index of the point with the highest score */
  peak: number;
  peakScore: number;
}

/**
 * Groups flagged points into segments. Flags separated by at most `maxGap`
 * normal points are treated as one event, because one physical event (a door
 * left open, an AC failure) often dips below the threshold for a moment.
 */
export function toSegments(flags: boolean[], scores: number[], maxGap = 2): Segment[] {
  const segments: Segment[] = [];
  let current: Segment | null = null;

  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) {
      continue;
    }
    const score = scores[i] ?? 0;
    if (current && i - current.end <= maxGap + 1) {
      current.end = i;
      if (score > current.peakScore) {
        current.peak = i;
        current.peakScore = score;
      }
    } else {
      current = { start: i, end: i, peak: i, peakScore: score };
      segments.push(current);
    }
  }
  return segments;
}

export function overlaps(a: Segment, b: Segment, tolerance = 0): boolean {
  return a.start <= b.end + tolerance && b.start <= a.end + tolerance;
}

const BRIDGE_HISTORY = 20;

/**
 * Joins two flagged runs when the points between them never returned to normal.
 *
 * "Normal" is the level right before the first run (median of the previous
 * points) and its noise (MAD). If at least 80% of the points in the gap are
 * still more than 3 sigmas away from that level, the gap is flagged too.
 * Gaps longer than `maxGap` points are left alone. Changes `flags` in place.
 */
export function bridgeGaps(flags: boolean[], values: number[], maxGap: number): boolean[] {
  const runs = toSegments(flags, [], 0);

  for (let r = 0; r + 1 < runs.length; r++) {
    const gapStart = runs[r].end + 1;
    const gapEnd = runs[r + 1].start - 1;
    const gap = gapEnd - gapStart + 1;
    if (gap < 1 || gap > maxGap) {
      continue;
    }
    // level before the whole event; after a bridge the next run continues from the same start
    let eventStart = runs[r].start;
    while (eventStart > 0 && flags[eventStart - 1]) {
      eventStart--;
    }
    const before = values.slice(Math.max(0, eventStart - BRIDGE_HISTORY), eventStart);
    if (before.length < 5) {
      continue;
    }
    const level = median(before);
    const sigma = Math.max(mad(before, level) * MAD_TO_SIGMA, Math.abs(level) * 1e-4, 1e-9);

    let away = 0;
    for (let i = gapStart; i <= gapEnd; i++) {
      if (Math.abs(values[i] - level) > 3 * sigma) {
        away++;
      }
    }
    if (away >= gap * 0.8) {
      flags.fill(true, gapStart, gapEnd + 1);
    }
  }
  return flags;
}
