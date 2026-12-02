import { useCallback, useEffect, useRef, useState } from 'react';
import { TrainingCancelled } from '../ai/autoencoder';
import { detectAll, DetectionInput, DetectionResult, ModelCache, seriesSignature } from '../ai/detectAll';
import { AiOptions } from '../types';

export type DetectionStatus = 'off' | 'waiting' | 'training' | 'ready' | 'error';

export interface DetectionState extends DetectionResult {
  status: DetectionStatus;
  /** 0..1 while a model is being trained */
  progress: number;
  error?: string;
}

const OFF: DetectionState = { status: 'off', progress: 0, results: {} };
const WAITING: DetectionState = { status: 'waiting', progress: 0, results: {} };

/**
 * Runs the anomaly detectors whenever the data or the AI options change.
 *
 * Training is asynchronous and can take a second or two, while a live query
 * delivers new data every second. So only one run is active at a time; if
 * data arrives in the meantime, one more run is queued with the newest data.
 */
export function useAnomalyDetection(series: DetectionInput[], options: AiOptions, streaming: boolean): DetectionState {
  const [state, setState] = useState<DetectionState>(WAITING);
  const cache = useRef<ModelCache>(new Map());
  const latest = useRef({ series, options, streaming });
  const running = useRef(false);
  const queued = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    latest.current = { series, options, streaming };
  });

  // free the TensorFlow memory of the models when the panel goes away
  useEffect(() => {
    mounted.current = true;
    const models = cache.current;
    return () => {
      mounted.current = false;
      models.forEach((entry) => entry.model.dispose());
      models.clear();
    };
  }, []);

  const run = useCallback(async () => {
    if (running.current) {
      queued.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        queued.current = false;
        const input = latest.current;
        if (!input.options.enabled) {
          break;
        }
        const result = await detectAll(input.series, input.options, cache.current, {
          streaming: input.streaming,
          isCancelled: () => !mounted.current,
          onProgress: (progress) => {
            if (mounted.current) {
              setState((prev) => ({ ...prev, status: 'training', progress }));
            }
          },
        });
        if (mounted.current) {
          setState({ ...result, status: 'ready', progress: 1 });
        }
      } while (queued.current && mounted.current);
    } catch (err) {
      if (mounted.current && !(err instanceof TrainingCancelled)) {
        console.error('Sensor Pulse: anomaly detection failed', err);
        setState({ status: 'error', progress: 0, results: {}, error: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      running.current = false;
    }
  }, []);

  const signature = series.map(seriesSignature).join('|');
  const { enabled, detector, sensitivity, windowSize, epochs } = options;

  useEffect(() => {
    if (!enabled) {
      return;
    }
    // small delay: several updates in a row (resize, live ticks) become one run
    const timer = setTimeout(run, streaming ? 300 : 80);
    return () => clearTimeout(timer);
  }, [run, signature, enabled, detector, sensitivity, windowSize, epochs, streaming]);

  return enabled ? state : OFF;
}
