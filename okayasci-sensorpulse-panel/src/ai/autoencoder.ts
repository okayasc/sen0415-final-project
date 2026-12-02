import type { Tensor } from '@tensorflow/tfjs-core';
import { fitNormalizer, makeWindows, normalize, Normalizer } from './preprocess';
import { mulberry32, permutation, quantile } from './stats';

export interface AutoencoderConfig {
  /** number of consecutive points the network sees at once */
  windowSize: number;
  epochs: number;
  seed?: number;
  /** training windows are thinned out above this, so huge ranges do not freeze the tab */
  maxWindows?: number;
  /** share of the worst reconstructed windows that is dropped for the second training phase */
  trimFraction?: number;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

export interface Scored {
  /** reconstruction error per point: RMS over all windows that contain the point (NaN if unknown) */
  scores: number[];
  /** smallest error any window achieved for the point, used to locate an anomaly precisely */
  bestError: number[];
  /** what the network reproduced for each point (from its best window), in the unit of the series */
  reconstruction: number[];
}

export interface TrainedAutoencoder {
  windowSize: number;
  normalizer: Normalizer;
  /** number of windows used for training */
  windows: number;
  durationMs: number;
  loss: number;
  /** scores of the series the model was trained on, the threshold is derived from these */
  trainScores: number[];
  /** best-window errors of the training series, used to confirm a detected region */
  trainBestErrors: number[];
  score(values: number[]): Scored;
  dispose(): void;
}

export class TrainingCancelled extends Error {
  constructor() {
    super('training cancelled');
    this.name = 'TrainingCancelled';
  }
}

/** below this the series is too short to learn what "normal" looks like */
export function minPointsFor(windowSize: number): number {
  return windowSize * 4;
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Trains a small dense autoencoder on sliding windows of one series.
 *
 *   window (w values) -> dense(0.6w, tanh) -> dense(2..4, tanh) -> dense(0.6w, tanh) -> dense(w)
 *
 * The bottleneck is too narrow to memorise every window, so the network learns
 * the common shapes (slow drift, daily wave, sensor noise). A window with an
 * unusual shape comes out badly reconstructed, and that reconstruction error is
 * the anomaly score.
 *
 * Training data is not labelled and may contain anomalies. To stop the network
 * from learning them as "normal", training runs in two phases: after a warm-up
 * the worst reconstructed windows are removed and training continues without them.
 */
export async function trainAutoencoder(values: number[], config: AutoencoderConfig): Promise<TrainedAutoencoder> {
  const { windowSize, epochs } = config;
  if (values.length < minPointsFor(windowSize)) {
    throw new Error(`Need at least ${minPointsFor(windowSize)} points to train (got ${values.length}).`);
  }

  const started = Date.now();
  const tf = await import(/* webpackChunkName: "tfjs" */ './tf');
  await tf.prepare();

  const seed = config.seed ?? 42;
  const normalizer = fitNormalizer(values);
  const normalized = normalize(values, normalizer);

  let windows = makeWindows(normalized, windowSize);
  const maxWindows = config.maxWindows ?? 1500;
  if (windows.length > maxWindows) {
    const stride = Math.ceil(windows.length / maxWindows);
    windows = windows.filter((_, i) => i % stride === 0);
  }
  // fixed shuffle instead of fit({shuffle: true}): same data -> same model -> same anomalies after a refresh
  const order = permutation(windows.length, mulberry32(seed));
  let trainSet = order.map((i) => windows[i]);

  const hidden = Math.max(4, Math.round(windowSize * 0.6));
  const bottleneck = Math.max(2, Math.min(4, Math.round(windowSize / 4)));
  const init = (offset: number) => tf.initializers.glorotUniform({ seed: seed + offset });

  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [windowSize], units: hidden, activation: 'tanh', kernelInitializer: init(0) }));
  model.add(tf.layers.dense({ units: bottleneck, activation: 'tanh', kernelInitializer: init(1) }));
  model.add(tf.layers.dense({ units: hidden, activation: 'tanh', kernelInitializer: init(2) }));
  model.add(tf.layers.dense({ units: windowSize, activation: 'linear', kernelInitializer: init(3) }));
  model.compile({ optimizer: tf.core.train.adam(0.01), loss: 'meanSquaredError' });

  const predict = (data: number[][]): Float32Array =>
    tf.core.tidy(() => {
      const input = tf.core.tensor2d(data, [data.length, windowSize]);
      return (model.predict(input, { batchSize: 512 }) as Tensor).dataSync() as Float32Array;
    });

  let epochsDone = 0;
  let loss = NaN;
  const fit = async (data: number[][], count: number) => {
    if (count <= 0) {
      return;
    }
    const xs = tf.core.tensor2d(data, [data.length, windowSize]);
    try {
      await model.fit(xs, xs, {
        epochs: count,
        batchSize: 32,
        shuffle: false,
        verbose: 0,
        yieldEvery: 'never',
        callbacks: {
          onEpochEnd: async (_epoch, logs) => {
            epochsDone++;
            loss = typeof logs?.loss === 'number' ? logs.loss : loss;
            config.onProgress?.(epochsDone / epochs);
            if (config.isCancelled?.()) {
              model.stopTraining = true;
            }
            // give the browser a chance to paint / handle input between epochs
            await pause();
          },
        },
      });
    } finally {
      xs.dispose();
    }
  };

  try {
    const warmup = Math.max(1, Math.round(epochs * 0.6));
    await fit(trainSet, warmup);

    const trimFraction = config.trimFraction ?? 0.1;
    if (epochs > warmup && trimFraction > 0 && trainSet.length >= 50 && !config.isCancelled?.()) {
      const out = predict(trainSet);
      const errors = trainSet.map((window, w) => {
        let sum = 0;
        for (let j = 0; j < windowSize; j++) {
          sum += (window[j] - out[w * windowSize + j]) ** 2;
        }
        return sum / windowSize;
      });
      const cut = quantile([...errors].sort((a, b) => a - b), 1 - trimFraction);
      trainSet = trainSet.filter((_, i) => errors[i] <= cut);
    }
    await fit(trainSet, epochs - warmup);

    if (config.isCancelled?.()) {
      throw new TrainingCancelled();
    }
  } catch (err) {
    model.dispose();
    throw err;
  }

  const score = (input: number[]): Scored => {
    const n = input.length;
    const scores = new Array<number>(n).fill(NaN);
    const bestError = new Array<number>(n).fill(NaN);
    const reconstruction = new Array<number>(n).fill(NaN);
    if (n < windowSize) {
      return { scores, bestError, reconstruction };
    }

    const z = normalize(input, normalizer);
    const all = makeWindows(z, windowSize);
    const out = predict(all);

    // Every point is part of up to `windowSize` windows, and each of them has
    // an opinion about it. Two summaries are kept:
    //  - the RMS error over all windows: stable, used to decide IF something is wrong
    //  - the smallest error of any window: used to decide WHERE exactly. A window
    //    that contains a spike is reconstructed badly as a whole, so the neighbours
    //    of the spike look bad in those windows too; but they still have windows
    //    without the spike that explain them well, the spike itself has none.
    const sumSq = new Float64Array(n);
    const count = new Uint32Array(n);
    const best = new Float64Array(n).fill(Infinity);
    for (let w = 0; w < all.length; w++) {
      for (let j = 0; j < windowSize; j++) {
        const i = w + j;
        const r = out[w * windowSize + j];
        const error = Math.abs(z[i] - r);
        sumSq[i] += error * error;
        count[i]++;
        if (error < best[i]) {
          best[i] = error;
          reconstruction[i] = r * normalizer.scale + normalizer.center;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      scores[i] = Math.sqrt(sumSq[i] / count[i]);
      bestError[i] = best[i];
    }
    return { scores, bestError, reconstruction };
  };

  const onTrainingData = score(values);

  return {
    windowSize,
    normalizer,
    windows: windows.length,
    durationMs: Date.now() - started,
    loss,
    trainScores: onTrainingData.scores,
    trainBestErrors: onTrainingData.bestError,
    score,
    dispose: () => model.dispose(),
  };
}
