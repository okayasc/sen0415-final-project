// Jest setup provided by Grafana scaffolding
import './.config/jest-setup';
import { MessageChannel } from 'worker_threads';

// The scaffolded setup hands React's scheduler a real MessageChannel from worker_threads.
// A port with a message handler keeps the Node event loop alive, so after the last test
// the Jest worker never exits on its own ("A worker process has failed to exit gracefully",
// or no exit at all when a single file runs in the main process).
// Same channel, but its ports are unref()ed again once the handler is attached.
class QuietMessageChannel extends MessageChannel {
  constructor() {
    super();
    for (const port of [this.port1, this.port2]) {
      let handler = null;
      Object.defineProperty(port, 'onmessage', {
        get: () => handler,
        set: (fn) => {
          handler = fn;
          port.removeAllListeners('message');
          if (fn) {
            port.on('message', (data) => fn({ data }));
          }
          port.unref();
        },
      });
      port.unref();
    }
  }
}

Object.assign(global, { MessageChannel: QuietMessageChannel });
