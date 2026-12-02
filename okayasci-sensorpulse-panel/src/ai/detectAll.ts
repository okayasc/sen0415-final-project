import { minPointsFor, trainAutoencoder, TrainedAutoencoder } from './autoencoder';
import { detectWithAutoencoder, detectWithBaseline, DetectorOutput } from './detect';
import { evaluate, Metrics } from './evaluate';
import { fillGaps } from './preprocess';
import { AiOptions } from '../types';

/** the part of a chart series the detectors need */
export interface DetectionInput {
  key: string;
  times: number[];
  values: Array<number | null>;
  labels?: boolean[];
}

export interface SeriesDetection {
  /** the arrays of the detectors are aligned to these (a live series may have moved on since) */
  times: number[];
  values: number[];
  autoencoder?: DetectorOutput;
  zscore?: DetectorOutput;
  /** only when the query returned ground-truth labels */
  metrics?: { autoencoder?: Metrics; zscore?: Metrics };
}

export interface TrainingInfo {
  /** number of series with a trained model */
  models: number;
  windows: number;
  durationMs: number;
}

export interface DetectionResult {
  results: Record<string, SeriesDetection>;
  training?: TrainingInfo;
  /** why something could not run, shown to the user */
  hint?: string;
}

export interface CachedModel {
  model: TrainedAutoencoder;
  configKey: string;
  signature: string;
  trainedAt: number;
  /** newest point of the training data, used to recognise the same live series later */
  lastTime: number;
  lastValue: number;
}

export type ModelCache = Map<string, CachedModel>;

/** more series than this would make training too slow for a dashboard panel */
export const MAX_SERIES = 4;
/** a live series slides forward every second; the model is refreshed this often instead */
export const RETRAIN_AFTER_MS = 60_000;

export function seriesSignature(s: DetectionInput): string {
  const n = s.times.length;
  return `${n}:${s.times[0]}:${s.times[n - 1]}:${s.values[n - 1]}`;
}

/**
 * A live series only slides forward, so the newest point the model was trained on is still in it.
 * If that point is gone or has another value, the key now belongs to different data (the dashboard
 * variable was switched to another room, for example) and the old model must not judge it.
 */
export function continuesTrainingData(cached: CachedModel, times: number[], values: number[]): boolean {
  const i = times.lastIndexOf(cached.lastTime);
  return i >= 0 && values[i] === cached.lastValue;
}

interface RunOptions {
  streaming: boolean;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
  now?: () => number;
}

/**
 * Runs the selected detector(s) on every series.
 *
 * Trained models are kept in `cache`:
 *  - static data: a model is reused until the data of its series changes
 *  - live data:   a model is reused for RETRAIN_AFTER_MS, new points are only
 *                 scored (one forward pass), which is cheap enough to do on every update;
 *                 it is dropped at once when the series under its key is not the one it was trained on
 */
export async function detectAll(
  series: DetectionInput[],
  options: AiOptions,
  cache: ModelCache,
  run: RunOptions
): Promise<DetectionResult> {
  const now = run.now ?? Date.now;
  const useAutoencoder = options.detector !== 'zscore';
  const useBaseline = options.detector !== 'autoencoder';
  const configKey = `${options.windowSize}/${options.epochs}`;
  const targets = series.slice(0, MAX_SERIES);

  // forget models of series that are gone (query changed)
  for (const key of [...cache.keys()]) {
    if (!useAutoencoder || !targets.some((s) => s.key === key)) {
      cache.get(key)?.model.dispose();
      cache.delete(key);
    }
  }

  const results: Record<string, SeriesDetection> = {};
  let hint: string | undefined;
  if (series.length > MAX_SERIES) {
    hint = `Only the first ${MAX_SERIES} series are analysed.`;
  }

  for (let index = 0; index < targets.length; index++) {
    const s = targets[index];
    const values = fillGaps(s.values);
    if (!values || values.length < 10) {
      continue;
    }
    const detection: SeriesDetection = { times: s.times, values };

    if (useBaseline) {
      detection.zscore = detectWithBaseline(values, options.sensitivity);
    }

    if (useAutoencoder) {
      const needed = minPointsFor(options.windowSize);
      if (values.length < needed) {
        hint = `The autoencoder needs at least ${needed} points (4 × window size), this series has ${values.length}.`;
      } else {
        const signature = seriesSignature(s);
        let cached = cache.get(s.key);
        const stale =
          !cached ||
          cached.configKey !== configKey ||
          (run.streaming
            ? now() - cached.trainedAt > RETRAIN_AFTER_MS || !continuesTrainingData(cached, s.times, values)
            : cached.signature !== signature);

        if (stale) {
          const model = await trainAutoencoder(values, {
            windowSize: options.windowSize,
            epochs: options.epochs,
            onProgress: (f) => run.onProgress?.((index + f) / targets.length),
            isCancelled: run.isCancelled,
          });
          cached?.model.dispose();
          cached = {
            model,
            configKey,
            signature,
            trainedAt: now(),
            lastTime: s.times[s.times.length - 1],
            lastValue: values[values.length - 1],
          };
          cache.set(s.key, cached);
        }
        detection.autoencoder = detectWithAutoencoder(cached!.model, values, options.sensitivity);
      }
    }

    if (s.labels && s.labels.length === values.length) {
      detection.metrics = {
        autoencoder: detection.autoencoder && evaluate(s.labels, detection.autoencoder.flags),
        zscore: detection.zscore && evaluate(s.labels, detection.zscore.flags),
      };
    }
    results[s.key] = detection;
  }

  let training: TrainingInfo | undefined;
  if (cache.size > 0) {
    training = { models: cache.size, windows: 0, durationMs: 0 };
    for (const { model } of cache.values()) {
      training.windows += model.windows;
      training.durationMs += model.durationMs;
    }
  }

  return { results, training, hint };
}
