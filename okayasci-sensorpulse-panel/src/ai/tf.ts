/**
 * Everything the panel needs from TensorFlow.js, in one module.
 *
 * It is imported with a dynamic import() from autoencoder.ts, so webpack puts
 * TensorFlow in its own chunk and the panel itself stays small: the library is
 * only downloaded when anomaly detection is switched on.
 *
 * Only the CPU backend is registered. The network is tiny (a few hundred
 * weights), and with WebGL every panel on a dashboard would need its own GL
 * context, which browsers limit.
 */
import * as core from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import { initializers, layers, sequential } from '@tensorflow/tfjs-layers';

let ready: Promise<void> | undefined;

export function prepare(): Promise<void> {
  if (!ready) {
    ready = core.setBackend('cpu').then(() => core.ready());
  }
  return ready;
}

export { core, initializers, layers, sequential };
