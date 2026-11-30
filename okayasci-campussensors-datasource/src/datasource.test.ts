import { lastValueFrom, of, throwError } from 'rxjs';
import { toArray } from 'rxjs/operators';
import { DataFrame, DataQueryRequest, DataSourceInstanceSettings, dateTime, FieldType } from '@grafana/data';
import { TemplateSrv } from '@grafana/runtime';

import { DataSource, splitList, stepSeconds } from './datasource';
import { CampusOptions, CampusQuery, DEFAULT_QUERY } from './types';

const mockFetch = jest.fn();

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  getBackendSrv: () => ({ fetch: mockFetch }),
  getTemplateSrv: () => ({ replace: (v: string) => v, getVariables: () => [] }),
}));

const FROM = Date.UTC(2026, 10, 18, 9, 0);
const TO = Date.UTC(2026, 10, 18, 10, 0);
const PROXY = '/api/datasources/proxy/uid/campus';

const sensors = [
  { id: 'lab-a201', name: 'Bilgisayar Lab A-201', building: 'Mühendislik Fakültesi', floor: 2, metrics: ['temperature', 'co2'] },
  { id: 'library', name: 'Kütüphane Okuma Salonu', building: 'Merkez Kütüphane', floor: 1, metrics: ['temperature', 'co2'] },
];
const metrics = [
  { id: 'temperature', name: 'Sıcaklık', unit: 'celsius', decimals: 2 },
  { id: 'co2', name: 'CO₂', unit: 'ppm', decimals: 0 },
];

/** answers like the mock API would, based on the requested path */
function fakeApi(req: { url: string; params?: Record<string, string | number> }) {
  const path = req.url.replace(`${PROXY}/campus`, '');
  const p = req.params ?? {};
  switch (path) {
    case '/api/health':
      return of({ status: 200, data: { status: 'ok', version: '1.0.0', uptime: 5, sensors: 2 } });
    case '/api/sensors':
      return of({ status: 200, data: sensors });
    case '/api/metrics':
      return of({ status: 200, data: metrics });
    case '/api/readings':
      return of({
        status: 200,
        data: {
          sensor: sensors.find((s) => s.id === p.sensor),
          metric: metrics.find((m) => m.id === p.metric),
          from: p.from,
          to: p.to,
          step: p.step,
          points: [
            { t: FROM, v: 21.5, anomaly: false },
            { t: FROM + 60000, v: 27.9, anomaly: true },
          ],
        },
      });
    case '/api/export.csv':
      return of({ status: 200, data: 'time,value,anomaly\n2026-11-18T09:00:00.000Z,640,0\n2026-11-18T09:01:00.000Z,655,0\n' });
    case '/api/latest':
      return of({
        status: 200,
        data: sensors.map((s) => ({
          sensor: s.id,
          sensorName: s.name,
          building: s.building,
          metric: 'co2',
          unit: 'ppm',
          t: TO,
          v: 600,
          anomaly: false,
        })),
      });
    case '/api/events':
      return of({
        status: 200,
        data: [
          { id: 'e1', sensor: 'lab-a201', metric: 'co2', kind: 'spike', source: 'generated', start: FROM, end: FROM + 300000 },
          { id: 'e2', sensor: 'library', metric: 'temperature', kind: 'drop', source: 'generated', start: FROM, end: FROM + 200000 },
        ],
      });
    default:
      return throwError(() => ({ status: 404, statusText: 'Not Found', data: { error: `no such endpoint: GET ${path}` } }));
  }
}

function createDataSource(jsonData: CampusOptions = { apiUrl: 'http://mock-api:4000', wsUrl: 'ws://localhost:4000' }) {
  const settings = { url: PROXY, jsonData } as unknown as DataSourceInstanceSettings<CampusOptions>;
  const templateSrv = {
    replace: (value: string) => value.replace('$sensor', 'lab-a201,library'),
    getVariables: () => [],
  } as unknown as TemplateSrv;
  return new DataSource(settings, templateSrv);
}

function request(...targets: Array<Partial<CampusQuery>>): DataQueryRequest<CampusQuery> {
  return {
    targets: targets.map((t, i) => ({ ...DEFAULT_QUERY, refId: String.fromCharCode(65 + i), ...t })),
    range: { from: dateTime(FROM), to: dateTime(TO), raw: { from: 'now-1h', to: 'now' } },
    intervalMs: 60000,
    scopedVars: {},
  } as unknown as DataQueryRequest<CampusQuery>;
}

async function run(ds: DataSource, req: DataQueryRequest<CampusQuery>): Promise<DataFrame[]> {
  const packets = await lastValueFrom(ds.query(req).pipe(toArray()));
  return packets.flatMap((p) => p.data);
}

const callsTo = (path: string) => mockFetch.mock.calls.map((c) => c[0]).filter((req) => req.url.endsWith(path));

describe('Campus Sensors data source', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockImplementation(fakeApi);
  });

  describe('readings', () => {
    it('returns one time series frame per sensor', async () => {
      const frames = await run(createDataSource(), request({ sensor: 'lab-a201', metric: 'temperature' }));

      expect(frames).toHaveLength(1);
      expect(frames[0].fields[0].type).toBe(FieldType.time);
      expect(frames[0].fields[1].values).toEqual([21.5, 27.9]);
      expect(frames[0].fields[1].config.unit).toBe('celsius');
    });

    it('sends the dashboard time range and the panel interval to the API', async () => {
      await run(createDataSource(), request({ sensor: 'lab-a201', metric: 'co2' }));

      const [call] = callsTo('/api/readings');
      expect(call.url).toBe(`${PROXY}/campus/api/readings`);
      expect(call.params).toEqual({ sensor: 'lab-a201', metric: 'co2', from: FROM, to: TO, step: 60 });
    });

    it('uses the fixed resolution when one is selected', async () => {
      await run(createDataSource(), request({ resolution: '5m' }));
      expect(callsTo('/api/readings')[0].params.step).toBe(300);
    });

    it('expands a multi-value dashboard variable into one series per sensor', async () => {
      const frames = await run(createDataSource(), request({ sensor: '$sensor', metric: 'co2' }));

      expect(frames.map((f) => f.name)).toEqual(['Bilgisayar Lab A-201 · CO₂', 'Kütüphane Okuma Salonu · CO₂']);
      expect(callsTo('/api/readings')).toHaveLength(2);
    });

    it('adds the ground-truth field when anomaly labels are enabled', async () => {
      const frames = await run(createDataSource(), request({ withLabels: true }));
      expect(frames[0].fields.map((f) => f.name)).toEqual(['time', 'temperature', 'anomaly']);
      expect(frames[0].fields[2].values).toEqual([false, true]);
    });

    it('can load the same data from the CSV export', async () => {
      const frames = await run(createDataSource(), request({ sensor: 'library', metric: 'co2', source: 'csv' }));

      expect(callsTo('/api/export.csv')[0].responseType).toBe('text');
      expect(callsTo('/api/readings')).toHaveLength(0);
      expect(frames[0].fields[1].values).toEqual([640, 655]);
      expect(frames[0].fields[1].config.unit).toBe('ppm');
    });

    it('returns a single long table in table format', async () => {
      const frames = await run(createDataSource(), request({ sensor: '$sensor', format: 'table' }));

      expect(frames).toHaveLength(1);
      expect(frames[0].length).toBe(4);
      expect(frames[0].fields.map((f) => f.name)).toContain('sensor');
    });

    it('runs several queries of one panel together', async () => {
      const frames = await run(createDataSource(), request({ metric: 'temperature' }, { metric: 'co2' }));
      expect(frames.map((f) => f.refId).sort()).toEqual(['A', 'B']);
    });

    it('does not call the API for hidden or incomplete queries', async () => {
      const frames = await run(createDataSource(), request({ hide: true }, { sensor: '' }));
      expect(frames).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('other query kinds', () => {
    it('latest values as a table', async () => {
      const frames = await run(createDataSource(), request({ kind: 'latest', sensor: '' }));
      expect(frames[0].length).toBe(2);
      expect(callsTo('/api/latest')[0].params).toBeUndefined();
    });

    it('anomaly events filtered by sensor', async () => {
      const frames = await run(createDataSource(), request({ kind: 'events', sensor: 'lab-a201', metric: '' }));

      expect(callsTo('/api/events')[0].params).toEqual({ from: FROM, to: TO, sensor: 'lab-a201' });
      expect(frames[0].length).toBe(1);
      expect(frames[0].fields.map((f) => f.name)).toEqual(['time', 'timeEnd', 'title', 'text', 'tags', 'id']);
    });

    it('annotation queries always ask for events', () => {
      const ds = createDataSource();
      const prepared = ds.annotations.prepareQuery!({
        name: 'Anomalies',
        enable: true,
        iconColor: 'red',
        target: { refId: 'Anno', kind: 'readings', live: true, sensor: '$sensor' } as CampusQuery,
      });
      expect(prepared).toMatchObject({ kind: 'events', live: false, sensor: '$sensor' });
    });
  });

  describe('error handling', () => {
    it('explains an unreachable API (502 from the Grafana proxy)', async () => {
      mockFetch.mockImplementation(() => throwError(() => ({ status: 502, statusText: 'Bad Gateway', data: {} })));
      await expect(run(createDataSource(), request({}))).rejects.toThrow('The campus API is unreachable');
    });

    it('explains a rejected API key', async () => {
      mockFetch.mockImplementation(() =>
        throwError(() => ({ status: 401, statusText: 'Unauthorized', data: { error: 'missing or wrong X-API-Key header' } }))
      );
      await expect(run(createDataSource(), request({}))).rejects.toThrow('rejected the API key');
    });

    it('passes the message of the API for a bad request', async () => {
      mockFetch.mockImplementation((req) =>
        req.url.endsWith('/api/readings')
          ? throwError(() => ({ status: 400, statusText: 'Bad Request', data: { error: 'time range is limited to 90 days' } }))
          : fakeApi(req)
      );
      await expect(run(createDataSource(), request({}))).rejects.toThrow('Campus API: time range is limited to 90 days');
    });

    it('rejects a sensor that does not exist before calling the API', async () => {
      await expect(run(createDataSource(), request({ sensor: 'roof' }))).rejects.toThrow('Unknown sensor "roof"');
      expect(callsTo('/api/readings')).toHaveLength(0);
    });

    it('asks for a WebSocket URL when live mode is on without one', async () => {
      const ds = createDataSource({ apiUrl: 'http://mock-api:4000' });
      await expect(run(ds, request({ live: true }))).rejects.toThrow('Live mode needs a WebSocket URL');
    });

    it('retries the sensor list after a failure instead of caching it', async () => {
      const ds = createDataSource();
      mockFetch.mockImplementationOnce(() => throwError(() => ({ status: 502, statusText: 'Bad Gateway', data: {} })));
      await expect(run(ds, request({}))).rejects.toThrow();

      const frames = await run(ds, request({}));
      expect(frames).toHaveLength(1);
    });
  });

  describe('testDatasource', () => {
    it('reports success with the API version', async () => {
      const result = await createDataSource().testDatasource();
      expect(result.status).toBe('success');
      expect(result.message).toBe('Connected to campus sensor API v1.0.0, 2 sensors available.');
    });

    it('reports a wrong key even though the health endpoint is public', async () => {
      mockFetch.mockImplementation((req) =>
        req.url.endsWith('/api/health')
          ? fakeApi(req)
          : throwError(() => ({ status: 401, statusText: 'Unauthorized', data: { error: 'missing or wrong X-API-Key header' } }))
      );
      const result = await createDataSource().testDatasource();
      expect(result.status).toBe('error');
      expect(result.message).toContain('rejected the API key');
    });

    it('reports an unreachable server', async () => {
      mockFetch.mockImplementation(() => throwError(() => ({ status: 502, statusText: 'Bad Gateway', data: {} })));
      const result = await createDataSource().testDatasource();
      expect(result).toMatchObject({ status: 'error' });
      expect(result.message).toContain('unreachable');
    });
  });

  describe('metricFindQuery (dashboard variables)', () => {
    it('lists sensors by default', async () => {
      expect(await createDataSource().metricFindQuery('')).toEqual([
        { text: 'Bilgisayar Lab A-201', value: 'lab-a201' },
        { text: 'Kütüphane Okuma Salonu', value: 'library' },
      ]);
    });

    it('lists metrics, buildings and the sensors of one building', async () => {
      const ds = createDataSource();
      expect((await ds.metricFindQuery('metrics')).map((v) => v.value)).toEqual(['temperature', 'co2']);
      expect((await ds.metricFindQuery('buildings')).map((v) => v.text)).toEqual(['Mühendislik Fakültesi', 'Merkez Kütüphane']);
      expect(await ds.metricFindQuery('sensors(Merkez Kütüphane)')).toEqual([{ text: 'Kütüphane Okuma Salonu', value: 'library' }]);
    });

    it('rejects an unknown variable query', async () => {
      await expect(createDataSource().metricFindQuery('rooms')).rejects.toThrow('Unknown variable query "rooms"');
    });
  });
});

describe('helpers', () => {
  it('splitList handles csv and glob style variable values', () => {
    expect(splitList('lab-a201')).toEqual(['lab-a201']);
    expect(splitList('lab-a201, library,')).toEqual(['lab-a201', 'library']);
    expect(splitList('{lab-a201,library}')).toEqual(['lab-a201', 'library']);
    expect(splitList('')).toEqual([]);
  });

  it('stepSeconds follows the panel interval in auto mode, never below 1s', () => {
    expect(stepSeconds({ resolution: 'auto' }, 15000)).toBe(15);
    expect(stepSeconds({ resolution: 'auto' }, 200)).toBe(1);
    expect(stepSeconds({ resolution: '1h' }, 200)).toBe(3600);
  });
});
