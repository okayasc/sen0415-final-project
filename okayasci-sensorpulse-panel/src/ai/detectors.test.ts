import { rollingZScores } from './baseline';
import { detectWithBaseline } from './detect';
import { evaluate, evaluateSegments } from './evaluate';
import { buildInsights } from './insights';
import { fillGaps, fitNormalizer, makeWindows, normalize, CLIP } from './preprocess';
import { bridgeGaps, overlaps, toSegments } from './segments';
import { mad, median, mulberry32, permutation, quantile } from './stats';
import { robustThreshold, sensitivityToK } from './threshold';

/** smooth wave with a little deterministic noise */
function wave(n: number, seed = 7): number[] {
  const random = mulberry32(seed);
  return Array.from({ length: n }, (_, i) => 20 + 2 * Math.sin(i / 15) + (random() - 0.5) * 0.3);
}

describe('stats', () => {
  it('quantile interpolates between neighbours', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0)).toBe(1);
    expect(quantile([1, 2, 3, 4], 1)).toBe(4);
    expect(quantile([], 0.5)).toBeNaN();
  });

  it('median and MAD ignore a single outlier', () => {
    const values = [10, 11, 9, 10, 500];
    expect(median(values)).toBe(10);
    expect(mad(values, 10)).toBe(1);
  });

  it('the seeded random generator is reproducible', () => {
    const a = permutation(20, mulberry32(42));
    const b = permutation(20, mulberry32(42));
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(permutation(20, mulberry32(43))).not.toEqual(a);
  });
});

describe('preprocess', () => {
  it('fills gaps by interpolation and edges with the nearest value', () => {
    expect(fillGaps([null, 2, null, null, 8, null])).toEqual([2, 2, 4, 6, 8, 8]);
    expect(fillGaps([1, 2, 3])).toEqual([1, 2, 3]);
    expect(fillGaps([null, undefined, NaN])).toBeNull();
  });

  it('normalises around the median, robust against outliers', () => {
    const values = [...wave(200), 500, 600];
    const n = fitNormalizer(values);
    expect(n.center).toBeGreaterThan(18);
    expect(n.center).toBeLessThan(22);
    expect(n.scale).toBeLessThan(3);
  });

  it('does not divide by zero on a constant series', () => {
    const n = fitNormalizer([5, 5, 5, 5]);
    expect(n.scale).toBe(1);
    expect(normalize([5, 6], n)).toEqual([0, 1]);
  });

  it('clips extreme values', () => {
    expect(normalize([1e9, -1e9], { center: 0, scale: 1 })).toEqual([CLIP, -CLIP]);
  });

  it('creates sliding windows', () => {
    expect(makeWindows([1, 2, 3, 4], 3)).toEqual([
      [1, 2, 3],
      [2, 3, 4],
    ]);
    expect(makeWindows([1, 2], 3)).toEqual([]);
  });
});

describe('threshold', () => {
  it('maps the sensitivity slider to a falling multiplier', () => {
    expect(sensitivityToK(1)).toBe(10);
    expect(sensitivityToK(10)).toBe(2.5);
    expect(sensitivityToK(5)).toBeGreaterThan(sensitivityToK(6));
    expect(sensitivityToK(99)).toBe(2.5);
  });

  it('is not pulled up by the anomalies it should catch', () => {
    const scores = [...Array.from({ length: 100 }, (_, i) => 1 + (i % 5) * 0.05), 30, 40];
    const threshold = robustThreshold(scores, 5);
    expect(threshold).toBeLessThan(3);
    expect(threshold).toBeGreaterThan(1.2);
  });

  it('never returns a zero-width band and ignores NaN', () => {
    expect(robustThreshold([2, 2, 2, NaN], 5)).toBeGreaterThan(2);
    expect(robustThreshold([], 5)).toBe(Infinity);
  });
});

describe('segments', () => {
  it('groups neighbouring flags and remembers the peak', () => {
    const flags = [false, true, true, false, true, false, false, false, false, true];
    const scores = [0, 2, 5, 0, 3, 0, 0, 0, 0, 9];
    expect(toSegments(flags, scores, 1)).toEqual([
      { start: 1, end: 4, peak: 2, peakScore: 5 },
      { start: 9, end: 9, peak: 9, peakScore: 9 },
    ]);
  });

  it('keeps them apart when no gap is allowed', () => {
    expect(toSegments([true, false, true], [1, 0, 1], 0)).toHaveLength(2);
  });

  it('overlap check with tolerance', () => {
    const a = { start: 10, end: 12, peak: 10, peakScore: 1 };
    const b = { start: 14, end: 15, peak: 14, peakScore: 1 };
    expect(overlaps(a, b)).toBe(false);
    expect(overlaps(a, b, 2)).toBe(true);
  });
});

describe('bridgeGaps', () => {
  // level 100 with a little noise, then a drop to 60 between index 30 and 49
  const noisy = (i: number) => 100 + (i % 3) - 1;
  const dropped = Array.from({ length: 80 }, (_, i) => (i >= 30 && i < 50 ? 60 + (i % 2) : noisy(i)));
  const edgesOnly = () => dropped.map((_, i) => (i >= 30 && i <= 32) || (i >= 47 && i <= 49));

  it('joins the two edges of an event when the series stays away from its old level', () => {
    const flags = bridgeGaps(edgesOnly(), dropped, 36);
    expect(toSegments(flags, [], 0)).toMatchObject([{ start: 30, end: 49 }]);
  });

  it('keeps two events apart when the series was back to normal in between', () => {
    const twoSpikes = Array.from({ length: 80 }, (_, i) => ((i >= 30 && i <= 32) || (i >= 47 && i <= 49) ? 60 : noisy(i)));
    const flags = bridgeGaps(edgesOnly(), twoSpikes, 36);
    expect(toSegments(flags, [], 0)).toHaveLength(2);
  });

  it('does not bridge gaps that are longer than allowed', () => {
    const flags = bridgeGaps(edgesOnly(), dropped, 5);
    expect(toSegments(flags, [], 0)).toHaveLength(2);
  });

  it('needs some history before the event to know what normal is', () => {
    const early = dropped.slice(27);
    const flags = bridgeGaps(early.map((_, i) => (i >= 3 && i <= 5) || (i >= 20 && i <= 22)), early, 36);
    expect(toSegments(flags, [], 0)).toHaveLength(2);
  });
});

describe('rolling z-score baseline', () => {
  it('gives a spike a much higher score than normal points', () => {
    const values = wave(200);
    values[120] += 6;
    const scores = rollingZScores(values);

    expect(scores[120]).toBeGreaterThan(5);
    expect(median(scores.filter((_, i) => i !== 120))).toBeLessThan(2);
  });

  it('flags the spike and reports it as one segment', () => {
    const values = wave(200);
    for (let i = 120; i < 124; i++) {
      values[i] += 6;
    }
    const out = detectWithBaseline(values, 5);

    expect(out.flags[120]).toBe(true);
    expect(out.segments.some((s) => s.start <= 120 && s.end >= 120)).toBe(true);
    expect(out.threshold).toBe(sensitivityToK(5));
  });

  it('stays quiet on a constant series', () => {
    const out = detectWithBaseline(new Array(100).fill(21.5), 5);
    expect(out.flags.some(Boolean)).toBe(false);
  });
});

describe('evaluate', () => {
  const flags = (n: number, ...ranges: Array<[number, number]>) => {
    const out = new Array<boolean>(n).fill(false);
    ranges.forEach(([a, b]) => out.fill(true, a, b + 1));
    return out;
  };

  it('counts events, not points', () => {
    const truth = flags(100, [10, 19], [50, 52]);
    const predicted = flags(100, [12, 12], [80, 81]);
    const m = evaluate(truth, predicted);

    expect(m).toMatchObject({ truth: 2, predicted: 2, hits: 1, falseAlarms: 1 });
    expect(m.precision).toBe(0.5);
    expect(m.recall).toBe(0.5);
    expect(m.f1).toBe(0.5);
  });

  it('accepts a detection that is a couple of points late', () => {
    const m = evaluate(flags(50, [10, 12]), flags(50, [14, 15]));
    expect(m.hits).toBe(1);
    expect(m.falseAlarms).toBe(0);
  });

  it('handles the empty cases', () => {
    expect(evaluate(flags(20), flags(20))).toMatchObject({ precision: 1, recall: 1, f1: 1 });
    expect(evaluate(flags(20, [5, 6]), flags(20))).toMatchObject({ precision: 0, recall: 0, f1: 0 });
    expect(evaluateSegments([], [{ start: 1, end: 2, peak: 1, peakScore: 1 }])).toMatchObject({ precision: 0, recall: 1 });
  });
});

describe('buildInsights', () => {
  const times = Array.from({ length: 60 }, (_, i) => i * 60000);

  it('describes a spike relative to the level before it', () => {
    const values = new Array<number>(60).fill(500);
    values[40] = 900;
    values[41] = 1000;
    const flagsArr = values.map((v) => v > 600);
    const out = {
      scores: values.map((v) => (v > 600 ? 12 : 1)),
      threshold: 4,
      flags: flagsArr,
      segments: toSegments(flagsArr, values.map((v) => (v > 600 ? 12 : 1))),
    };
    const [insight] = buildInsights([{ seriesKey: 'A', seriesName: 'Lab · CO₂', color: '#f00', times, values, autoencoder: out, zscore: out }]);

    expect(insight).toMatchObject({
      id: `A@${times[40]}`,
      detector: 'autoencoder',
      from: times[40],
      to: times[41],
      peakTime: times[41],
      peakValue: 1000,
      baseline: 500,
      delta: 500,
      deltaPercent: 100,
      direction: 'above',
      confirmed: true,
      points: 2,
    });
    expect(insight.strength).toBe(3);
  });

  it('recognises a stuck sensor and sorts newest first', () => {
    const values = wave(60);
    for (let i = 10; i < 16; i++) {
      values[i] = 20;
    }
    values[50] -= 9;
    const flagsArr = values.map((_, i) => (i >= 10 && i < 16) || i === 50);
    const scores = flagsArr.map((f) => (f ? 9 : 1));
    const zscore = { scores, threshold: 5, flags: flagsArr, segments: toSegments(flagsArr, scores) };
    const insights = buildInsights([{ seriesKey: 'B', seriesName: 'Lab · Temp', color: '#0f0', times, values, zscore }]);

    expect(insights.map((i) => i.direction)).toEqual(['below', 'flat']);
    expect(insights[0].from).toBeGreaterThan(insights[1].from);
    expect(insights[0].detector).toBe('zscore');
    expect(insights[0].confirmed).toBe(false);
  });

  it('skips series without detector output', () => {
    expect(buildInsights([{ seriesKey: 'C', seriesName: 'x', color: '#000', times, values: wave(60) }])).toEqual([]);
  });
});
