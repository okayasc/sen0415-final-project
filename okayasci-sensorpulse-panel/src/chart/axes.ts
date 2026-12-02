import { PulseSeries } from '../data/series';
import { linearScale, niceAxis, Scale } from './scale';

export interface YAxes {
  /** y scale of every series, by series key */
  scales: Record<string, Scale>;
  /** ticks of the axis that is drawn (the one of the first series) */
  ticks: number[];
  primary?: PulseSeries;
  /** keys of series that have another unit than the drawn axis and therefore their own scale */
  ownScale: string[];
}

/**
 * Series with the same unit share one y scale. Series with a different unit
 * (e.g. °C next to ppm) get their own scale so that both use the full height;
 * only the axis of the first series is labelled.
 */
export function buildYAxes(series: PulseSeries[], height: number, tickCount: number): YAxes {
  const groups = new Map<string, PulseSeries[]>();
  for (const s of series) {
    groups.set(s.unit, [...(groups.get(s.unit) ?? []), s]);
  }

  const scales: Record<string, Scale> = {};
  const ownScale: string[] = [];
  let ticks: number[] = [];
  const primary = series[0];

  for (const [unit, members] of groups) {
    let min = Infinity;
    let max = -Infinity;
    for (const s of members) {
      if (s.stats) {
        min = Math.min(min, s.stats.min);
        max = Math.max(max, s.stats.max);
      }
    }
    // a little headroom so the line does not touch the frame
    const pad = (max - min) * 0.06;
    const fixedMin = members.find((s) => s.min !== undefined)?.min;
    const fixedMax = members.find((s) => s.max !== undefined)?.max;
    const axis = niceAxis(fixedMin ?? min - pad, fixedMax ?? max + pad, tickCount);
    const domain: [number, number] = [fixedMin ?? axis.domain[0], fixedMax ?? axis.domain[1]];
    const scale = linearScale(domain, [height, 0]);

    for (const s of members) {
      scales[s.key] = scale;
      if (primary && unit !== primary.unit) {
        ownScale.push(s.key);
      }
    }
    if (primary && unit === primary.unit) {
      ticks = axis.ticks.filter((t) => t >= domain[0] && t <= domain[1]);
    }
  }

  return { scales, ticks, primary, ownScale };
}
