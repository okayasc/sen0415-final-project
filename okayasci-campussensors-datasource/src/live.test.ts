import { createDataFrame, DataQueryResponse, FieldType, LoadingState } from '@grafana/data';
import { liveReadings, liveUrl, LiveOptions, RETRY_DELAYS_MS, SocketLike } from './live';
import { ApiPoint } from './types';

class FakeSocket implements SocketLike {
  static created: FakeSocket[] = [];
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  closedWith?: number;

  constructor(public url: string) {
    FakeSocket.created.push(this);
  }

  close(code?: number) {
    this.closedWith = code ?? 1005;
  }

  // helpers for the tests
  serverSends(message: unknown) {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }
  serverDrops() {
    this.onclose?.({ code: 1006 });
  }
}

const reading = (t: number, v: number) => ({ type: 'reading', sensor: 'lab-a201', metric: 'co2', t, v, anomaly: false });

function start(overrides: Partial<LiveOptions> = {}) {
  const packets: DataQueryResponse[] = [];
  const errors: Error[] = [];
  const history: ApiPoint[] = [
    { t: 1000, v: 1, anomaly: false },
    { t: 2000, v: 2, anomaly: false },
  ];
  const subscription = liveReadings({
    wsUrl: 'ws://localhost:4000',
    sensor: 'lab-a201',
    metric: 'co2',
    intervalMs: 1000,
    key: 'A/lab-a201/co2',
    history,
    capacity: 4,
    toFrame: (points) =>
      createDataFrame({
        fields: [
          { name: 'time', type: FieldType.time, values: points.map((p) => p.t) },
          { name: 'co2', type: FieldType.number, values: points.map((p) => p.v) },
        ],
      }),
    createSocket: (url) => new FakeSocket(url),
    ...overrides,
  }).subscribe({ next: (p) => packets.push(p), error: (e) => errors.push(e) });

  const values = () => packets[packets.length - 1].data[0].fields[1].values;
  return { packets, errors, subscription, values };
}

describe('liveReadings', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    FakeSocket.created = [];
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds the socket url from the settings', () => {
    expect(liveUrl('ws://localhost:4000/', 'lab-a201', 'co2', 1000)).toBe(
      'ws://localhost:4000/live?sensor=lab-a201&metric=co2&interval=1000'
    );
  });

  it('emits the REST history first, as a streaming packet', () => {
    const { packets, values } = start();

    expect(packets).toHaveLength(1);
    expect(packets[0].state).toBe(LoadingState.Streaming);
    expect(packets[0].key).toBe('A/lab-a201/co2');
    expect(values()).toEqual([1, 2]);
    expect(FakeSocket.created[0].url).toContain('/live?sensor=lab-a201&metric=co2');
  });

  it('appends every reading and drops the oldest when the window is full', () => {
    const { values } = start();
    const socket = FakeSocket.created[0];

    socket.serverSends(reading(3000, 3));
    socket.serverSends(reading(4000, 4));
    expect(values()).toEqual([1, 2, 3, 4]);

    socket.serverSends(reading(5000, 5));
    expect(values()).toEqual([2, 3, 4, 5]);
  });

  it('ignores garbage, other message types and repeated timestamps', () => {
    const { packets } = start();
    const socket = FakeSocket.created[0];

    socket.serverSends('this is not json');
    socket.serverSends({ type: 'hello', sensor: 'lab-a201' });
    socket.serverSends(reading(2000, 99)); // same second as the last history point
    socket.serverSends({ type: 'reading', t: 'soon', v: 1 });

    expect(packets).toHaveLength(1);
  });

  it('reconnects after the connection drops and continues the same series', () => {
    const { values, errors } = start();

    FakeSocket.created[0].serverSends(reading(3000, 3));
    FakeSocket.created[0].serverDrops();
    expect(FakeSocket.created).toHaveLength(1);

    jest.advanceTimersByTime(RETRY_DELAYS_MS[0]);
    expect(FakeSocket.created).toHaveLength(2);

    FakeSocket.created[1].serverSends(reading(4000, 4));
    expect(values()).toEqual([1, 2, 3, 4]);
    expect(errors).toHaveLength(0);
  });

  it('fails the query when the server stays away', () => {
    const { errors } = start();

    FakeSocket.created[0].serverDrops();
    for (const delay of RETRY_DELAYS_MS) {
      jest.advanceTimersByTime(delay);
      FakeSocket.created[FakeSocket.created.length - 1].serverDrops();
    }

    expect(FakeSocket.created).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('could not be restored');
  });

  it('a successful reconnect resets the retry counter', () => {
    const { errors } = start();

    // drop / reconnect more often than the retry limit, but with a working connection in between
    for (let i = 0; i < RETRY_DELAYS_MS.length + 2; i++) {
      const socket = FakeSocket.created[FakeSocket.created.length - 1];
      socket.onopen?.({});
      socket.serverDrops();
      jest.advanceTimersByTime(RETRY_DELAYS_MS[0]);
    }

    expect(errors).toHaveLength(0);
  });

  it('reports an error message sent by the server', () => {
    const { errors } = start();
    FakeSocket.created[0].serverSends({ type: 'error', message: 'unknown sensor or metric' });

    expect(errors[0].message).toBe('Live stream refused: unknown sensor or metric');
  });

  it('closes the socket and stops retrying when the query is cancelled', () => {
    const { subscription } = start();
    const socket = FakeSocket.created[0];

    subscription.unsubscribe();
    expect(socket.closedWith).toBe(1000);

    jest.advanceTimersByTime(60000);
    expect(FakeSocket.created).toHaveLength(1);
  });

  it('fails with a readable message when the url is invalid', () => {
    const { errors } = start({
      createSocket: () => {
        throw new SyntaxError('bad url');
      },
    });
    expect(errors[0].message).toContain('not a valid WebSocket URL');
  });
});
