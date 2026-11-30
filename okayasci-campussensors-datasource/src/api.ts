import { lastValueFrom } from 'rxjs';
import { BackendSrv, getBackendSrv, isFetchError } from '@grafana/runtime';
import { ApiEvent, ApiMetric, ApiSensor, HealthResponse, LatestRow, ReadingsResponse } from './types';

/** must match the "path" of the proxy route in plugin.json */
const ROUTE = '/campus';

export interface Catalog {
  sensors: ApiSensor[];
  metrics: ApiMetric[];
}

export interface ReadingsParams {
  sensor: string;
  metric: string;
  from: number;
  to: number;
  step: number;
}

export class CampusApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'CampusApiError';
  }
}

/** turns whatever getBackendSrv() throws into a message a dashboard user can act on */
export function toApiError(err: unknown): CampusApiError {
  if (err instanceof CampusApiError) {
    return err;
  }
  if (isFetchError(err)) {
    const detail: string | undefined =
      typeof err.data?.error === 'string' ? err.data.error : (err.data?.message ?? err.statusText);

    if (err.status === 401 || err.status === 403) {
      return new CampusApiError('The campus API rejected the API key. Check the key in the data source settings.', err.status);
    }
    // Grafana's data source proxy answers 502 when it can not reach the target
    if (err.status === 502 || err.status === 503 || err.status === 504) {
      return new CampusApiError(
        'The campus API is unreachable. Check the API URL in the data source settings and that the server is running.',
        err.status
      );
    }
    if (err.status === 400 || err.status === 404) {
      return new CampusApiError(`Campus API: ${detail || 'bad request'}`, err.status);
    }
    return new CampusApiError(`Campus API error (${err.status}): ${detail || 'unknown error'}`, err.status);
  }
  if (err instanceof Error) {
    return new CampusApiError(err.message);
  }
  return new CampusApiError(typeof err === 'string' ? err : 'Unknown error while calling the campus API');
}

/**
 * Small typed client for the campus sensor REST API.
 * All calls go through Grafana's data source proxy (no CORS, the API key stays on the server).
 */
export class CampusApi {
  private catalog?: Promise<Catalog>;

  constructor(
    private readonly proxyUrl: string,
    private readonly backendSrv: BackendSrv = getBackendSrv()
  ) {}

  private async get<T>(
    path: string,
    params?: Record<string, string | number>,
    responseType: 'json' | 'text' = 'json'
  ): Promise<T> {
    try {
      const response = await lastValueFrom(
        this.backendSrv.fetch<T>({
          method: 'GET',
          url: `${this.proxyUrl}${ROUTE}${path}`,
          params,
          responseType,
          // errors are shown by the panel / query editor, not as a global toast
          showErrorAlert: false,
        })
      );
      return response.data;
    } catch (err) {
      throw toApiError(err);
    }
  }

  health(): Promise<HealthResponse> {
    return this.get('/api/health');
  }

  sensors(): Promise<ApiSensor[]> {
    return this.get('/api/sensors');
  }

  metrics(): Promise<ApiMetric[]> {
    return this.get('/api/metrics');
  }

  readings(params: ReadingsParams): Promise<ReadingsResponse> {
    return this.get('/api/readings', { ...params });
  }

  readingsCsv(params: ReadingsParams): Promise<string> {
    return this.get('/api/export.csv', { ...params }, 'text');
  }

  latest(sensor?: string): Promise<LatestRow[]> {
    return this.get('/api/latest', sensor ? { sensor } : undefined);
  }

  events(params: { from: number; to: number; sensor?: string; metric?: string }): Promise<ApiEvent[]> {
    const query: Record<string, string | number> = { from: params.from, to: params.to };
    if (params.sensor) {
      query.sensor = params.sensor;
    }
    if (params.metric) {
      query.metric = params.metric;
    }
    return this.get('/api/events', query);
  }

  /** sensors + metrics never change while Grafana is open, so they are fetched once */
  getCatalog(): Promise<Catalog> {
    if (!this.catalog) {
      this.catalog = Promise.all([this.sensors(), this.metrics()])
        .then(([sensors, metrics]) => ({ sensors, metrics }))
        .catch((err) => {
          // do not cache a failure, the next query should try again
          this.catalog = undefined;
          throw err;
        });
    }
    return this.catalog;
  }
}
