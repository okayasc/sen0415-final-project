export interface Scale {
  (value: number): number;
  invert(pixel: number): number;
  domain: [number, number];
  range: [number, number];
}

export function linearScale(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  const scale = ((value: number) => r0 + ((value - d0) / span) * (r1 - r0)) as Scale;
  scale.invert = (pixel: number) => d0 + ((pixel - r0) / (r1 - r0 || 1)) * span;
  scale.domain = domain;
  scale.range = range;
  return scale;
}

/** step of the form 1, 2 or 5 times a power of ten, so that about `count` ticks fit */
export function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const residual = raw / magnitude;
  const factor = residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1;
  return factor * magnitude;
}

/** widens [min, max] to round numbers and returns the ticks inside */
export function niceAxis(min: number, max: number, count = 5): { domain: [number, number]; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { domain: [0, 1], ticks: [0, 1] };
  }
  if (min === max) {
    // flat series: open a small band around the value
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let i = 0; lo + i * step <= hi + step * 1e-6; i++) {
    // avoid 0.30000000000000004 style labels
    ticks.push(Number((lo + i * step).toPrecision(12)));
  }
  return { domain: [lo, hi], ticks };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const TIME_STEPS = [
  SECOND,
  5 * SECOND,
  10 * SECOND,
  15 * SECOND,
  30 * SECOND,
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
];

export interface TimeAxis {
  ticks: number[];
  step: number;
  /** format string for dateTimeFormat */
  format: string;
}

/**
 * Round time ticks (every 5 minutes, every hour, ...).
 * `utcOffsetMs` shifts the alignment so that hour / day ticks fall on local
 * round times and not on UTC ones.
 */
export function timeAxis(from: number, to: number, count: number, utcOffsetMs = 0): TimeAxis {
  const span = Math.max(1, to - from);
  const step = TIME_STEPS.find((s) => span / s <= Math.max(1, count)) ?? TIME_STEPS[TIME_STEPS.length - 1];
  const ticks: number[] = [];
  const first = Math.ceil((from + utcOffsetMs) / step) * step - utcOffsetMs;
  for (let t = first; t <= to; t += step) {
    ticks.push(t);
  }
  const format = step < MINUTE ? 'HH:mm:ss' : step < DAY ? 'HH:mm' : 'DD MMM';
  return { ticks, step, format };
}
