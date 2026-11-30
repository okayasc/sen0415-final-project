import { Observable } from 'rxjs';
import { DataFrame, DataQueryResponse, LoadingState } from '@grafana/data';
import { ApiPoint, LiveMessage } from './types';

/** the part of the browser WebSocket we use, so tests can pass a fake */
export interface SocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(code?: number, reason?: string): void;
}

export interface LiveOptions {
  /** ws://host:port (without path) */
  wsUrl: string;
  sensor: string;
  metric: string;
  intervalMs: number;
  /** key of the response packet, Grafana uses it to replace the previous frame of the same stream */
  key: string;
  /** points loaded over REST before the stream starts */
  history: ApiPoint[];
  /** how many points are kept, older ones fall out of the window */
  capacity: number;
  toFrame: (points: ApiPoint[]) => DataFrame;
  createSocket?: (url: string) => SocketLike;
}

export const RETRY_DELAYS_MS = [1000, 2000, 5000, 10000];

export function liveUrl(wsUrl: string, sensor: string, metric: string, intervalMs: number): string {
  const base = wsUrl.trim().replace(/\/+$/, '');
  const params = new URLSearchParams({ sensor, metric, interval: String(Math.round(intervalMs)) });
  return `${base}/live?${params.toString()}`;
}

/**
 * Streams one sensor/metric over WebSocket.
 *
 * The first packet contains the REST history, then every message from the
 * server appends one point. If the connection drops it is retried a few times
 * with a growing delay before the query is failed.
 */
export function liveReadings(options: LiveOptions): Observable<DataQueryResponse> {
  const createSocket = options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const url = liveUrl(options.wsUrl, options.sensor, options.metric, options.intervalMs);

  return new Observable<DataQueryResponse>((subscriber) => {
    const points = options.history.slice(-options.capacity);
    let socket: SocketLike | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const emit = () => {
      subscriber.next({ data: [options.toFrame(points)], key: options.key, state: LoadingState.Streaming });
    };

    const fail = (message: string) => {
      stopped = true;
      subscriber.error(new Error(message));
    };

    const scheduleReconnect = () => {
      if (stopped) {
        return;
      }
      if (attempt >= RETRY_DELAYS_MS.length) {
        fail(`Live connection to ${options.wsUrl} was lost and could not be restored.`);
        return;
      }
      retryTimer = setTimeout(connect, RETRY_DELAYS_MS[attempt]);
      attempt++;
    };

    const onMessage = (raw: unknown) => {
      let msg: LiveMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return; // not ours, ignore
      }
      if (msg.type === 'error') {
        fail(`Live stream refused: ${msg.message ?? 'unknown error'}`);
        socket?.close();
        return;
      }
      if (msg.type !== 'reading' || typeof msg.t !== 'number' || typeof msg.v !== 'number') {
        return;
      }
      const last = points[points.length - 1];
      // after a reconnect the server may repeat the current second
      if (last && msg.t <= last.t) {
        return;
      }
      points.push({ t: msg.t, v: msg.v, anomaly: Boolean(msg.anomaly) });
      if (points.length > options.capacity) {
        points.splice(0, points.length - options.capacity);
      }
      emit();
    };

    function connect() {
      if (stopped) {
        return;
      }
      try {
        socket = createSocket(url);
      } catch {
        fail(`"${options.wsUrl}" is not a valid WebSocket URL. Check the data source settings.`);
        return;
      }
      socket.onopen = () => {
        attempt = 0;
      };
      socket.onmessage = (ev) => onMessage(ev.data);
      socket.onerror = () => {
        // the browser always fires "close" after "error", reconnect is handled there
      };
      socket.onclose = () => {
        socket = undefined;
        scheduleReconnect();
      };
    }

    emit();
    connect();

    // runs when the panel is removed, the dashboard refreshes or the time range changes
    return () => {
      stopped = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      if (socket) {
        socket.onclose = null;
        socket.close(1000, 'query cancelled');
      }
    };
  });
}
