import {
  DataFrame,
  FieldType,
  formattedValueToString,
  getDisplayProcessor,
  getFieldDisplayName,
  GrafanaTheme2,
} from '@grafana/data';

export type Trend = 'up' | 'down' | 'steady';

export interface RoomCard {
  key: string;
  name: string;
  /** latest value, formatted with its unit */
  text: string;
  value: number | null;
  /** colour of the latest value according to the thresholds of the field */
  color: string;
  min: string;
  max: string;
  trend: Trend;
  /** values for the sparkline, reduced to at most SPARK_POINTS */
  spark: number[];
  /** value of the configured series label, e.g. the sensor id */
  variableValue?: string;
}

export const SPARK_POINTS = 48;
/** a change smaller than this share of the series range counts as "steady" */
const TREND_TOLERANCE = 0.05;

function average(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** mean of the newest tenth compared with the mean of the two tenths before it */
export function trendOf(values: number[]): Trend {
  if (values.length < 6) {
    return 'steady';
  }
  const tenth = Math.max(1, Math.round(values.length / 10));
  const recent = average(values.slice(-tenth));
  const before = average(values.slice(-3 * tenth, -tenth));
  const range = Math.max(...values) - Math.min(...values);
  if (range === 0 || Math.abs(recent - before) < range * TREND_TOLERANCE) {
    return 'steady';
  }
  return recent > before ? 'up' : 'down';
}

/** bucket means, so a 6h series still fits into a 150px sparkline */
export function downsample(values: number[], maxPoints = SPARK_POINTS): number[] {
  if (values.length <= maxPoints) {
    return values;
  }
  const size = values.length / maxPoints;
  return Array.from({ length: maxPoints }, (_, i) => {
    const bucket = values.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)));
    return average(bucket);
  });
}

/** every numeric series of the query result becomes one card */
export function buildCards(frames: DataFrame[], theme: GrafanaTheme2, labelName: string): RoomCard[] {
  const cards: RoomCard[] = [];

  frames.forEach((frame, frameIndex) => {
    frame.fields.forEach((field, fieldIndex) => {
      if (field.type !== FieldType.number || field.config.custom?.hideFrom?.viz) {
        return;
      }
      const display = field.display ?? getDisplayProcessor({ field, theme });
      const format = (v: number) => formattedValueToString(display(v));
      const values = Array.from(field.values).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const last = values.length ? values[values.length - 1] : null;

      cards.push({
        key: `${frame.refId ?? ''}/${frameIndex}/${fieldIndex}`,
        name: getFieldDisplayName(field, frame, frames),
        text: last === null ? 'No data' : format(last),
        value: last,
        color: last === null ? theme.colors.text.disabled : (display(last).color ?? theme.colors.text.primary),
        min: values.length ? format(Math.min(...values)) : '-',
        max: values.length ? format(Math.max(...values)) : '-',
        trend: trendOf(values),
        spark: downsample(values),
        variableValue: labelName ? field.labels?.[labelName] : undefined,
      });
    });
  });

  return cards;
}

/** points="x,y x,y ..." of a sparkline inside a width x height box */
export function sparkPoints(values: number[], width: number, height: number): string {
  if (values.length < 2) {
    return '';
  }
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 1 - ((v - min) / span) * (height - 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** how many columns / how tall the cards are for a given panel size */
export function gridFor(count: number, width: number, height: number, minCardWidth: number, gap: number) {
  const columns = Math.max(1, Math.min(count, Math.floor((width + gap) / (minCardWidth + gap))));
  const rows = Math.ceil(count / columns);
  const cardHeight = Math.max(56, Math.floor((height - (rows - 1) * gap) / rows));
  return { columns, rows, cardHeight };
}
