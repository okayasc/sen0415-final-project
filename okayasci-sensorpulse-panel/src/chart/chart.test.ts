import { createTheme, FieldType, toDataFrame } from '@grafana/data';
import { buildYAxes } from './axes';
import { areaPath, linePath } from './path';
import { linearScale, niceAxis, niceStep, timeAxis } from './scale';
import { computeStats, extractSeries, medianStep, nearestIndex, PulseSeries } from '../data/series';

const theme = createTheme();
const MINUTE = 60000;

describe('linearScale', () => {
  it('maps and inverts', () => {
    const scale = linearScale([0, 100], [200, 0]);
    expect(scale(0)).toBe(200);
    expect(scale(25)).toBe(150);
    expect(scale.invert(150)).toBe(25);
  });

  it('survives an empty domain', () => {
    expect(Number.isFinite(linearScale([5, 5], [0, 100])(5))).toBe(true);
  });
});

describe('niceAxis', () => {
  it('uses 1-2-5 steps', () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(7, 5)).toBe(2);
    expect(niceStep(0.3, 5)).toBe(0.1);
  });

  it('rounds the domain outwards and keeps labels clean', () => {
    const axis = niceAxis(21.3, 24.8, 4);
    expect(axis.domain).toEqual([21, 25]);
    expect(axis.ticks).toEqual([21, 22, 23, 24, 25]);
    expect(niceAxis(0.1, 0.35, 5).ticks).toEqual([0.1, 0.15, 0.2, 0.25, 0.3, 0.35]);
  });

  it('opens a band around a flat series', () => {
    const { domain } = niceAxis(50, 50);
    expect(domain[0]).toBeLessThan(50);
    expect(domain[1]).toBeGreaterThan(50);
  });

  it('falls back for missing data', () => {
    expect(niceAxis(Infinity, -Infinity).domain).toEqual([0, 1]);
  });
});

describe('timeAxis', () => {
  const from = Date.UTC(2026, 10, 18, 9, 7);

  it('picks round steps that fit', () => {
    const axis = timeAxis(from, from + 60 * MINUTE, 6);
    expect(axis.step).toBe(10 * MINUTE);
    expect(axis.format).toBe('HH:mm');
    expect(axis.ticks[0]).toBe(Date.UTC(2026, 10, 18, 9, 10));
    expect(axis.ticks.every((t) => t % (10 * MINUTE) === 0)).toBe(true);
  });

  it('shows seconds on short ranges and dates on long ones', () => {
    expect(timeAxis(from, from + 2 * MINUTE, 8).format).toBe('HH:mm:ss');
    expect(timeAxis(from, from + 14 * 24 * 60 * MINUTE, 7).format).toBe('DD MMM');
  });

  it('aligns hour ticks to local time', () => {
    const halfHourZone = 30 * MINUTE;
    const axis = timeAxis(from, from + 12 * 60 * MINUTE, 6, halfHourZone);
    expect((axis.ticks[0] + halfHourZone) % (2 * 60 * MINUTE)).toBe(0);
  });
});

describe('paths', () => {
  it('draws a polyline', () => {
    expect(linePath([0, 10, 20], [5, 6, 7])).toBe('M0,5L10,6L20,7');
  });

  it('breaks the line at gaps', () => {
    expect(linePath([0, 10, 20, 30], [5, null, 7, 8])).toBe('M0,5M20,7L30,8');
  });

  it('closes every piece of an area down to the base line', () => {
    expect(areaPath([0, 10, 20, 30], [5, 6, null, 8], 100)).toBe('M0,5L10,6L10,100L0,100ZM30,8L30,100L30,100Z');
  });
});

describe('series helpers', () => {
  it('nearestIndex finds the closest point', () => {
    const times = [0, 10, 20, 30];
    expect(nearestIndex(times, -5)).toBe(0);
    expect(nearestIndex(times, 14)).toBe(1);
    expect(nearestIndex(times, 16)).toBe(2);
    expect(nearestIndex(times, 99)).toBe(3);
    expect(nearestIndex([], 5)).toBe(-1);
  });

  it('medianStep ignores a single gap', () => {
    expect(medianStep([0, 60, 120, 900, 960])).toBe(60);
    expect(medianStep([5])).toBe(0);
  });

  it('computeStats skips nulls', () => {
    expect(computeStats([1, null, 3])).toEqual({ min: 1, max: 3, mean: 2, last: 3, count: 2 });
    expect(computeStats([null])).toBeNull();
  });
});

describe('extractSeries', () => {
  const frame = toDataFrame({
    refId: 'A',
    fields: [
      { name: 'time', type: FieldType.time, values: [1000, 2000, 3000] },
      {
        name: 'co2',
        type: FieldType.number,
        values: [600, null, 900],
        config: { unit: 'ppm', displayNameFromDS: 'Lab · CO₂', min: 400 },
      },
      { name: 'anomaly', type: FieldType.boolean, values: [false, false, true] },
      { name: 'internal', type: FieldType.number, values: [1, 2, 3], config: { custom: { hideFrom: { viz: true } } } },
      { name: 'note', type: FieldType.string, values: ['a', 'b', 'c'] },
    ],
  });

  it('turns numeric fields into series and attaches the labels', () => {
    const [series, ...rest] = extractSeries([frame], theme);

    expect(rest).toHaveLength(0);
    expect(series.name).toBe('Lab · CO₂');
    expect(series.unit).toBe('ppm');
    expect(series.times).toEqual([1000, 2000, 3000]);
    expect(series.values).toEqual([600, null, 900]);
    expect(series.labels).toEqual([false, false, true]);
    expect(series.min).toBe(400);
    expect(series.format(612)).toBe('612 ppm');
    expect(series.color).toMatch(/^#|rgb/);
  });

  it('accepts 0/1 labels and another label field name', () => {
    const numeric = toDataFrame({
      fields: [
        { name: 'time', type: FieldType.time, values: [1, 2] },
        { name: 'value', type: FieldType.number, values: [5, 6] },
        { name: 'is_bad', type: FieldType.number, values: [0, 1] },
      ],
    });
    const [series, ...rest] = extractSeries([numeric], theme, 'is_bad');
    expect(rest).toHaveLength(0);
    expect(series.labels).toEqual([false, true]);
  });

  it('ignores frames without a time field', () => {
    const table = toDataFrame({ fields: [{ name: 'value', type: FieldType.number, values: [1, 2] }] });
    expect(extractSeries([table], theme)).toEqual([]);
  });
});

describe('buildYAxes', () => {
  const make = (key: string, unit: string, min: number, max: number): PulseSeries => ({
    key,
    name: key,
    color: '#fff',
    unit,
    times: [0, 1],
    values: [min, max],
    stats: { min, max, mean: (min + max) / 2, last: max, count: 2 },
    thresholds: [],
    format: (v) => String(v),
  });

  it('shares a scale between series of the same unit', () => {
    const axes = buildYAxes([make('a', 'celsius', 20, 24), make('b', 'celsius', 18, 22)], 200, 5);
    expect(axes.scales.a).toBe(axes.scales.b);
    expect(axes.scales.a.domain[0]).toBeLessThanOrEqual(18);
    expect(axes.scales.a.domain[1]).toBeGreaterThanOrEqual(24);
    expect(axes.ownScale).toEqual([]);
  });

  it('gives another unit its own scale, the axis shows the first series', () => {
    const axes = buildYAxes([make('t', 'celsius', 20, 24), make('c', 'ppm', 400, 1500)], 200, 5);
    expect(axes.scales.t).not.toBe(axes.scales.c);
    expect(axes.ownScale).toEqual(['c']);
    expect(axes.primary?.key).toBe('t');
    expect(Math.max(...axes.ticks)).toBeLessThan(100);
  });

  it('respects fixed min / max from the field options', () => {
    const fixed = { ...make('a', 'percent', 40, 60), min: 0, max: 100 };
    expect(buildYAxes([fixed], 200, 5).scales.a.domain).toEqual([0, 100]);
  });

  it('works without any series', () => {
    expect(buildYAxes([], 200, 5)).toMatchObject({ ticks: [], ownScale: [] });
  });
});
