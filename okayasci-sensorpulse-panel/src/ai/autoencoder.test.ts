import { minPointsFor, trainAutoencoder, TrainingCancelled } from './autoencoder';
import { detectWithAutoencoder } from './detect';
import { CachedModel, detectAll, DetectionInput, ModelCache, RETRAIN_AFTER_MS } from './detectAll';
import { mulberry32 } from './stats';
import { DEFAULT_AI } from '../types';

// TensorFlow.js prints a "use tfjs-node" hint when it runs outside a browser
jest.spyOn(console, 'warn').mockImplementation(() => undefined);

const WINDOW = 8;
const N = 240;

/** smooth wave + small noise, with a spike in the middle */
function seriesWithSpike(): number[] {
  const random = mulberry32(3);
  const values = Array.from({ length: N }, (_, i) => 600 + 80 * Math.sin(i / 20) + (random() - 0.5) * 8);
  for (let i = 150; i < 155; i++) {
    values[i] += 320;
  }
  return values;
}

/** `start` is the index of the first point: a live window that slid forward starts later */
const input = (values: Array<number | null>, labels?: boolean[], start = 0): DetectionInput => ({
  key: 'A',
  times: values.map((_, i) => (start + i) * 60000),
  values,
  labels,
});

describe('autoencoder', () => {
  it('learns the normal shape and gives the spike the highest error', async () => {
    const values = seriesWithSpike();
    const progress: number[] = [];
    const model = await trainAutoencoder(values, { windowSize: WINDOW, epochs: 20, onProgress: (p) => progress.push(p) });

    const out = detectWithAutoencoder(model, values, 5);
    const flagged = out.flags.flatMap((f, i) => (f ? [i] : []));

    // exactly the five points of the spike, not the points around it
    expect(flagged).toEqual([150, 151, 152, 153, 154]);
    expect(out.segments).toHaveLength(1);
    expect(out.reconstruction).toHaveLength(N);
    // what the network reproduces at the spike stays closer to normal than the spike itself
    expect(Math.abs(out.reconstruction![152] - 600)).toBeLessThan(Math.abs(values[152] - 600));

    expect(progress[progress.length - 1]).toBe(1);
    expect(model.windows).toBe(N - WINDOW + 1);
    expect(Number.isFinite(model.loss)).toBe(true);
    model.dispose();
  }, 60000);

  it('is deterministic: same data, same scores', async () => {
    const values = seriesWithSpike();
    const a = await trainAutoencoder(values, { windowSize: WINDOW, epochs: 6 });
    const b = await trainAutoencoder(values, { windowSize: WINDOW, epochs: 6 });

    expect(a.trainScores[100]).toBeCloseTo(b.trainScores[100], 6);
    expect(a.trainScores[152]).toBeCloseTo(b.trainScores[152], 6);
    a.dispose();
    b.dispose();
  }, 60000);

  it('scores a series that is shorter than a window with NaN instead of failing', async () => {
    const model = await trainAutoencoder(seriesWithSpike(), { windowSize: WINDOW, epochs: 2 });
    const { scores } = model.score([1, 2, 3]);
    expect(scores.every(Number.isNaN)).toBe(true);
    model.dispose();
  }, 60000);

  it('refuses to train on too few points', async () => {
    const few = new Array(minPointsFor(WINDOW) - 1).fill(1);
    await expect(trainAutoencoder(few, { windowSize: WINDOW, epochs: 5 })).rejects.toThrow('Need at least 32 points');
  });

  it('can be cancelled between epochs', async () => {
    let epochs = 0;
    const run = trainAutoencoder(seriesWithSpike(), {
      windowSize: WINDOW,
      epochs: 50,
      onProgress: () => epochs++,
      isCancelled: () => epochs >= 2,
    });
    await expect(run).rejects.toBeInstanceOf(TrainingCancelled);
    expect(epochs).toBeLessThan(10);
  }, 60000);
});

describe('detectAll', () => {
  const options = { ...DEFAULT_AI, windowSize: WINDOW, epochs: 8 };

  it('runs both detectors and scores them against the labels', async () => {
    const values = seriesWithSpike();
    const labels = values.map((_, i) => i >= 150 && i < 155);
    const cache: ModelCache = new Map();

    const { results, training } = await detectAll([input(values, labels)], options, cache, { streaming: false });

    expect(results.A.autoencoder).toBeDefined();
    expect(results.A.zscore).toBeDefined();
    expect(results.A.metrics?.autoencoder).toMatchObject({ truth: 1, hits: 1 });
    expect(results.A.metrics?.zscore?.truth).toBe(1);
    expect(training).toMatchObject({ models: 1, windows: N - WINDOW + 1 });
    cache.forEach((c) => c.model.dispose());
  }, 60000);

  it('reuses the model for unchanged data and retrains when the data changes', async () => {
    const values = seriesWithSpike();
    const cache: ModelCache = new Map();

    await detectAll([input(values)], options, cache, { streaming: false });
    const first = cache.get('A') as CachedModel;

    await detectAll([input(values)], { ...options, sensitivity: 8 }, cache, { streaming: false });
    expect(cache.get('A')!.model).toBe(first.model); // sensitivity only moves the threshold

    await detectAll([input([...values.slice(1), 640])], options, cache, { streaming: false });
    expect(cache.get('A')!.model).not.toBe(first.model);
    cache.forEach((c) => c.model.dispose());
  }, 60000);

  it('in live mode new points are scored with the existing model until it is a minute old', async () => {
    const values = seriesWithSpike();
    const cache: ModelCache = new Map();
    let clock = 1_000_000;
    const now = () => clock;

    await detectAll([input(values)], options, cache, { streaming: true, now });
    const first = cache.get('A')!.model;

    clock += 5000;
    const moved = [...values.slice(5), 650, 655, 1100, 1120, 660];
    const { results } = await detectAll([input(moved, undefined, 5)], options, cache, { streaming: true, now });
    expect(cache.get('A')!.model).toBe(first);
    expect(results.A.autoencoder!.flags[N - 3]).toBe(true); // the new spike, never seen in training

    clock += RETRAIN_AFTER_MS + 1;
    await detectAll([input(moved, undefined, 5)], options, cache, { streaming: true, now });
    expect(cache.get('A')!.model).not.toBe(first);
    cache.forEach((c) => c.model.dispose());
  }, 60000);

  it('in live mode a model is not reused for another series that arrives under the same key', async () => {
    // what happens when the dashboard variable is switched to another room: same query, same key, other data
    const lab = seriesWithSpike();
    const library = lab.map((v) => v + 350);
    const cache: ModelCache = new Map();
    let clock = 1_000_000;
    const now = () => clock;

    await detectAll([input(lab)], options, cache, { streaming: true, now });
    const first = cache.get('A')!.model;

    clock += 2000;
    const { results } = await detectAll([input(library)], options, cache, { streaming: true, now });
    expect(cache.get('A')!.model).not.toBe(first);
    // judged by its own model the new room is mostly normal, not one big anomaly
    const flagged = results.A.autoencoder!.flags.filter(Boolean).length;
    expect(flagged).toBeLessThan(N / 10);
    cache.forEach((c) => c.model.dispose());
  }, 60000);

  it('falls back to a hint when a series is too short for the autoencoder', async () => {
    const cache: ModelCache = new Map();
    const { results, hint } = await detectAll([input(seriesWithSpike().slice(0, 20))], options, cache, { streaming: false });

    expect(results.A.autoencoder).toBeUndefined();
    expect(results.A.zscore).toBeDefined();
    expect(hint).toContain('needs at least 32 points');
    expect(cache.size).toBe(0);
  });

  it('skips empty series and frees models of series that disappeared', async () => {
    const cache: ModelCache = new Map();
    await detectAll([input(seriesWithSpike())], options, cache, { streaming: false });
    const dispose = jest.spyOn(cache.get('A')!.model, 'dispose');

    const { results } = await detectAll([{ key: 'B', times: [0, 1], values: [null, null] }], options, cache, { streaming: false });

    expect(results).toEqual({});
    expect(dispose).toHaveBeenCalled();
    expect(cache.size).toBe(0);
  }, 60000);

  it('z-score only never loads a model', async () => {
    const cache: ModelCache = new Map();
    const { results, training } = await detectAll([input(seriesWithSpike())], { ...options, detector: 'zscore' }, cache, {
      streaming: false,
    });
    expect(results.A.autoencoder).toBeUndefined();
    expect(results.A.zscore!.segments.length).toBeGreaterThan(0);
    expect(training).toBeUndefined();
  });
});
