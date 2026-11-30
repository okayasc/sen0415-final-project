import { from, merge, Observable, of, throwError } from 'rxjs';
import { catchError, map, mergeMap } from 'rxjs/operators';
import {
  AnnotationSupport,
  CoreApp,
  DataFrame,
  DataQueryRequest,
  DataQueryResponse,
  DataSourceApi,
  DataSourceInstanceSettings,
  LoadingState,
  MetricFindValue,
  ScopedVars,
  TestDataSourceResponse,
} from '@grafana/data';
import { getBackendSrv, getTemplateSrv, TemplateSrv } from '@grafana/runtime';

import { CampusApi, CampusApiError, Catalog, toApiError } from './api';
import { csvToPoints, toEventsFrame, toLatestTable, toReadingsTable, toTimeSeriesFrame, SeriesInfo } from './frames';
import { liveReadings } from './live';
import {
  ApiMetric,
  ApiPoint,
  ApiSensor,
  CampusOptions,
  CampusQuery,
  DEFAULT_QUERY,
  RESOLUTION_SECONDS,
  withDefaults,
} from './types';

const MAX_LIVE_POINTS = 2000;

interface LoadedSeries {
  points: ApiPoint[];
  info: SeriesInfo;
}

export class DataSource extends DataSourceApi<CampusQuery, CampusOptions> {
  readonly api: CampusApi;
  readonly wsUrl: string;

  // annotation queries always ask for the anomaly windows, whatever the saved query says
  annotations: AnnotationSupport<CampusQuery> = {
    prepareQuery: (anno) => ({
      ...withDefaults(anno.target ?? { refId: 'Anno' }),
      kind: 'events',
      live: false,
    }),
  };

  constructor(
    instanceSettings: DataSourceInstanceSettings<CampusOptions>,
    private readonly templateSrv: TemplateSrv = getTemplateSrv()
  ) {
    super(instanceSettings);
    this.api = new CampusApi(instanceSettings.url ?? '', getBackendSrv());
    this.wsUrl = instanceSettings.jsonData.wsUrl ?? '';
  }

  getDefaultQuery(_: CoreApp): Partial<CampusQuery> {
    return DEFAULT_QUERY;
  }

  filterQuery(query: CampusQuery): boolean {
    if (query.hide) {
      return false;
    }
    const q = withDefaults(query);
    return q.kind !== 'readings' || (Boolean(q.sensor) && Boolean(q.metric));
  }

  getQueryDisplayText(query: CampusQuery): string {
    const q = withDefaults(query);
    return q.kind === 'readings' ? `${q.sensor} / ${q.metric}${q.live ? ' (live)' : ''}` : q.kind;
  }

  applyTemplateVariables(query: CampusQuery, scopedVars: ScopedVars): CampusQuery {
    const q = withDefaults(query);
    return {
      ...q,
      // a multi-value variable becomes "id1,id2,id3"
      sensor: this.templateSrv.replace(q.sensor, scopedVars, 'csv'),
      metric: this.templateSrv.replace(q.metric, scopedVars, 'csv'),
    };
  }

  query(request: DataQueryRequest<CampusQuery>): Observable<DataQueryResponse> {
    const targets = request.targets
      .filter((target) => this.filterQuery(target))
      .map((target) => this.applyTemplateVariables(target, request.scopedVars));

    if (targets.length === 0) {
      return of({ data: [] });
    }

    const streams = targets.map((target) =>
      this.runTarget(target, request).pipe(catchError((err) => throwError(() => toApiError(err))))
    );
    return merge(...streams);
  }

  private runTarget(target: CampusQuery, request: DataQueryRequest<CampusQuery>): Observable<DataQueryResponse> {
    const fromMs = request.range.from.valueOf();
    const toMs = request.range.to.valueOf();
    const sensors = splitList(target.sensor);
    const metrics = splitList(target.metric);

    switch (target.kind) {
      case 'latest': {
        // "all sensors" when nothing (or more than one sensor) is selected
        const sensor = sensors.length === 1 ? sensors[0] : undefined;
        return from(this.api.latest(sensor)).pipe(
          map((rows) => {
            const wanted = sensors.length > 1 ? rows.filter((r) => sensors.includes(r.sensor)) : rows;
            return done(target.refId, [toLatestTable(target.refId, wanted)]);
          })
        );
      }

      case 'events': {
        const load = Promise.all([
          this.api.getCatalog(),
          this.api.events({
            from: fromMs,
            to: toMs,
            sensor: sensors.length === 1 ? sensors[0] : undefined,
            metric: metrics.length === 1 ? metrics[0] : undefined,
          }),
        ]);
        return from(load).pipe(
          map(([catalog, events]) => {
            const wanted = events.filter(
              (e) =>
                (sensors.length === 0 || sensors.includes(e.sensor)) && (metrics.length === 0 || metrics.includes(e.metric))
            );
            return done(target.refId, [toEventsFrame(target.refId, wanted, catalog.sensors, catalog.metrics)]);
          })
        );
      }

      default:
        return this.runReadings(target, sensors, metrics, fromMs, toMs, request.intervalMs);
    }
  }

  private runReadings(
    target: CampusQuery,
    sensors: string[],
    metrics: string[],
    fromMs: number,
    toMs: number,
    intervalMs: number
  ): Observable<DataQueryResponse> {
    const step = stepSeconds(target, intervalMs);
    const live = target.live && target.source === 'api' && target.format === 'timeseries';

    if (live && !this.wsUrl) {
      return throwError(
        () => new CampusApiError('Live mode needs a WebSocket URL. Set it in the data source settings.')
      );
    }

    const pairs = sensors.flatMap((sensor) => metrics.map((metric) => ({ sensor, metric })));
    const loadAll = this.api
      .getCatalog()
      .then((catalog) => Promise.all(pairs.map((p) => this.loadSeries(target, catalog, p.sensor, p.metric, fromMs, toMs, step))));

    if (target.format === 'table') {
      return from(loadAll).pipe(map((series) => done(target.refId, [toReadingsTable(target.refId, series)])));
    }

    if (!live) {
      return from(loadAll).pipe(
        map((series) => done(target.refId, series.map((s) => toTimeSeriesFrame(s.points, s.info))))
      );
    }

    // history first, then one WebSocket per series keeps appending to it
    return from(loadAll).pipe(
      mergeMap((series) =>
        merge(
          ...series.map((s) =>
            liveReadings({
              wsUrl: this.wsUrl,
              sensor: s.info.sensor.id,
              metric: s.info.metric.id,
              intervalMs: step * 1000,
              key: `${target.refId}/${s.info.sensor.id}/${s.info.metric.id}`,
              history: s.points,
              capacity: Math.min(MAX_LIVE_POINTS, Math.max(s.points.length, 30)),
              toFrame: (points) => toTimeSeriesFrame(points, s.info),
            })
          )
        )
      )
    );
  }

  private async loadSeries(
    target: CampusQuery,
    catalog: Catalog,
    sensorId: string,
    metricId: string,
    fromMs: number,
    toMs: number,
    step: number
  ): Promise<LoadedSeries> {
    const sensor = requireById<ApiSensor>(catalog.sensors, sensorId, 'sensor');
    const metric = requireById<ApiMetric>(catalog.metrics, metricId, 'metric');
    const params = { sensor: sensor.id, metric: metric.id, from: fromMs, to: toMs, step };
    const info: SeriesInfo = { refId: target.refId, sensor, metric, withLabels: target.withLabels, step };

    if (target.source === 'csv') {
      const text = await this.api.readingsCsv(params);
      return { points: csvToPoints(text), info };
    }
    const response = await this.api.readings(params);
    return { points: response.points, info: { ...info, step: response.step } };
  }

  /**
   * Used by dashboard variables. Supported queries:
   *   sensors              -> all rooms (text = name, value = id)
   *   sensors(<building>)  -> rooms of one building
   *   buildings
   *   metrics
   */
  async metricFindQuery(query: string): Promise<MetricFindValue[]> {
    const text = this.templateSrv.replace((query || 'sensors').trim());
    const catalog = await this.api.getCatalog();

    if (text === 'metrics') {
      return catalog.metrics.map((m) => ({ text: m.name, value: m.id }));
    }
    if (text === 'buildings') {
      return [...new Set(catalog.sensors.map((s) => s.building))].map((b) => ({ text: b, value: b }));
    }
    const building = /^sensors\((.*)\)$/.exec(text)?.[1]?.trim();
    if (text === 'sensors' || building !== undefined) {
      return catalog.sensors
        .filter((s) => !building || s.building === building)
        .map((s) => ({ text: s.name, value: s.id }));
    }
    throw new CampusApiError(`Unknown variable query "${text}". Use sensors, sensors(<building>), buildings or metrics.`);
  }

  /** "Save & test" button of the data source settings page */
  async testDatasource(): Promise<TestDataSourceResponse> {
    try {
      const health = await this.api.health();
      if (health.status !== 'ok') {
        return { status: 'error', message: `The campus API answered, but reported status "${health.status}".` };
      }
      // health is public, the sensor list also proves that the API key is accepted
      const sensors = await this.api.sensors();
      return {
        status: 'success',
        message: `Connected to campus sensor API v${health.version}, ${sensors.length} sensors available.`,
      };
    } catch (err) {
      return { status: 'error', message: toApiError(err).message };
    }
  }
}

function done(key: string, data: DataFrame[]): DataQueryResponse {
  return { data, key, state: LoadingState.Done };
}

export function splitList(value: string): string[] {
  return (value ?? '')
    .replace(/[{}]/g, '')
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v !== '');
}

/** seconds between two points: fixed by the user, or what Grafana suggests for the panel width */
export function stepSeconds(query: Pick<CampusQuery, 'resolution'>, intervalMs: number): number {
  if (query.resolution !== 'auto' && RESOLUTION_SECONDS[query.resolution]) {
    return RESOLUTION_SECONDS[query.resolution];
  }
  return Math.max(1, Math.round((intervalMs || 1000) / 1000));
}

function requireById<T extends { id: string }>(items: T[], id: string, what: string): T {
  const item = items.find((i) => i.id === id);
  if (!item) {
    throw new CampusApiError(`Unknown ${what} "${id}".`);
  }
  return item;
}
