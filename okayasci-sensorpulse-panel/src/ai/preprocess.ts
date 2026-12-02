import { quantile, std } from './stats';

export interface Normalizer {
  center: number;
  scale: number;
}

/**
 * Query results can contain nulls (gaps). The models need a number at every
 * step, so gaps are filled by linear interpolation, edges by the nearest value.
 * Returns null when there is nothing to interpolate from.
 */
export function fillGaps(values: ArrayLike<number | null | undefined>): number[] | null {
  const n = values.length;
  const out = new Array<number>(n);
  let last = -1;

  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      continue;
    }
    if (last === -1) {
      out.fill(v, 0, i); // leading gap
    } else {
      const prev = out[last];
      for (let j = last + 1; j < i; j++) {
        out[j] = prev + ((v - prev) * (j - last)) / (i - last);
      }
    }
    out[i] = v;
    last = i;
  }

  if (last === -1) {
    return null;
  }
  out.fill(out[last], last + 1, n); // trailing gap
  return out;
}

/**
 * Robust scaling: median and IQR instead of mean and standard deviation,
 * because the series we normalise may already contain the anomalies we are
 * looking for and those would stretch a normal z-score.
 */
export function fitNormalizer(values: number[]): Normalizer {
  const sorted = [...values].sort((a, b) => a - b);
  const center = quantile(sorted, 0.5);
  let scale = (quantile(sorted, 0.75) - quantile(sorted, 0.25)) / 1.349;
  if (!(scale > 1e-9)) {
    scale = std(values);
  }
  if (!(scale > 1e-9)) {
    scale = 1; // constant series
  }
  return { center, scale };
}

/** values further than this many "sigmas" are clipped before they reach the network */
export const CLIP = 12;

export function normalize(values: number[], n: Normalizer): number[] {
  return values.map((v) => Math.min(CLIP, Math.max(-CLIP, (v - n.center) / n.scale)));
}

/** sliding windows with stride 1: values[i .. i+size) for every i */
export function makeWindows(values: number[], size: number): number[][] {
  const windows: number[][] = [];
  for (let i = 0; i + size <= values.length; i++) {
    windows.push(values.slice(i, i + size));
  }
  return windows;
}
