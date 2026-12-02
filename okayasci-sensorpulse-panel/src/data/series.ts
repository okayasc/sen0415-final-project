import {
  DataFrame,
  Field,
  FieldType,
  formattedValueToString,
  getDisplayProcessor,
  getFieldDisplayName,
  getFieldSeriesColor,
  GrafanaTheme2,
} from '@grafana/data';

export interface SeriesStats {
  min: number;
  max: number;
  mean: number;
  last: number;
  count: number;
}

/** one line of the chart, already detached from Grafana's data frame format */
export interface PulseSeries {
  key: string;
  name: string;
  color: string;
  unit: string;
  times: number[];
  values: Array<number | null>;
  /** ground-truth anomaly flags, when the query provides them */
  labels?: boolean[];
  stats: SeriesStats | null;
  /** fixed axis limits from the field config, if any */
  min?: number;
  max?: number;
  thresholds: Array<{ value: number; color: string }>;
  format: (value: number) => string;
}

function isHidden(field: Field): boolean {
  return Boolean(field.config.custom?.hideFrom?.viz);
}

function toFlags(field: Field): boolean[] {
  return Array.from(field.values, (v) => v === true || v === 1 || v === '1' || v === 'true');
}

export function computeStats(values: Array<number | null>): SeriesStats | null {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  let last = NaN;
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      continue;
    }
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
    last = v;
    count++;
  }
  return count ? { min, max, mean: sum / count, last, count } : null;
}

/**
 * Turns the frames of a query result into chart series.
 * Every numeric field of a frame that has a time field becomes one series.
 * A field called `labelFieldName` is not drawn, it is attached to the series
 * of its frame as ground truth.
 */
export function extractSeries(frames: DataFrame[], theme: GrafanaTheme2, labelFieldName = 'anomaly'): PulseSeries[] {
  const series: PulseSeries[] = [];

  frames.forEach((frame, frameIndex) => {
    const timeField = frame.fields.find((f) => f.type === FieldType.time);
    if (!timeField) {
      return;
    }
    const labelField = labelFieldName
      ? frame.fields.find(
          (f) => f.name === labelFieldName && (f.type === FieldType.boolean || f.type === FieldType.number)
        )
      : undefined;
    const times = Array.from(timeField.values, (t) => Number(t));
    const labels = labelField ? toFlags(labelField) : undefined;

    frame.fields.forEach((field, fieldIndex) => {
      if (field.type !== FieldType.number || field === labelField || isHidden(field)) {
        return;
      }
      const display = field.display ?? getDisplayProcessor({ field, theme });
      const values = Array.from(field.values, (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
      const steps = field.config.thresholds?.steps ?? [];

      series.push({
        key: `${frame.refId ?? ''}/${frameIndex}/${fieldIndex}/${field.name}`,
        name: getFieldDisplayName(field, frame, frames),
        color: getFieldSeriesColor(field, theme).color,
        unit: field.config.unit ?? '',
        times,
        values,
        labels,
        stats: computeStats(values),
        min: field.config.min ?? undefined,
        max: field.config.max ?? undefined,
        thresholds: steps
          .filter((s) => Number.isFinite(s.value))
          .map((s) => ({ value: s.value, color: theme.visualization.getColorByName(s.color) })),
        format: (value: number) => formattedValueToString(display(value)),
      });
    });
  });

  return series;
}

/** index of the point closest to time t (times must be ascending), -1 for an empty series */
export function nearestIndex(times: number[], t: number): number {
  if (times.length === 0) {
    return -1;
  }
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.abs(times[lo] - t) <= Math.abs(times[hi] - t) ? lo : hi;
}

/** typical distance between two points in ms (median of the gaps) */
export function medianStep(times: number[]): number {
  if (times.length < 2) {
    return 0;
  }
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    gaps.push(times[i] - times[i - 1]);
  }
  gaps.sort((a, b) => a - b);
  return gaps[gaps.length >> 1];
}
