import { DataSourceJsonData } from '@grafana/data';
import { DataQuery } from '@grafana/schema';

export const AUTHOR = 'Okay Aşcı';
export const STUDENT_NO = '1900004115';

export type QueryKind = 'readings' | 'latest' | 'events';
export type QuerySource = 'api' | 'csv';
export type QueryFormat = 'timeseries' | 'table';
export type Resolution = 'auto' | '10s' | '1m' | '5m' | '15m' | '1h';

export interface CampusQuery extends DataQuery {
  /** what to ask the API for */
  kind: QueryKind;
  /** sensor id, a dashboard variable ($sensor) or a comma separated list */
  sensor: string;
  metric: string;
  /** readings can be loaded from the JSON endpoint or from the CSV export */
  source: QuerySource;
  format: QueryFormat;
  resolution: Resolution;
  /** keep the series updated over WebSocket after the first load */
  live: boolean;
  /** add the ground-truth "anomaly" column that the mock API provides */
  withLabels: boolean;
}

export const DEFAULT_QUERY: Omit<CampusQuery, 'refId'> = {
  kind: 'readings',
  sensor: 'lab-a201',
  metric: 'temperature',
  source: 'api',
  format: 'timeseries',
  resolution: 'auto',
  live: false,
  withLabels: false,
};

export const RESOLUTION_SECONDS: Record<Exclude<Resolution, 'auto'>, number> = {
  '10s': 10,
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
};

/** older saved queries may miss fields that were added later */
export function withDefaults(query: Partial<CampusQuery> & DataQuery): CampusQuery {
  return { ...DEFAULT_QUERY, ...query };
}

/* ---- payloads of the campus sensor API ---- */

export interface ApiSensor {
  id: string;
  name: string;
  building: string;
  floor: number;
  metrics: string[];
}

export interface ApiMetric {
  id: string;
  name: string;
  /** Grafana unit id (celsius, humidity, ppm, dB) */
  unit: string;
  decimals: number;
}

export interface ApiPoint {
  /** epoch milliseconds */
  t: number;
  v: number;
  anomaly: boolean;
}

export interface ReadingsResponse {
  sensor: ApiSensor;
  metric: ApiMetric;
  from: number;
  to: number;
  step: number;
  points: ApiPoint[];
}

export interface LatestRow {
  sensor: string;
  sensorName: string;
  building: string;
  metric: string;
  unit: string;
  t: number;
  v: number;
  anomaly: boolean;
}

export interface ApiEvent {
  id: string;
  sensor: string;
  metric: string;
  kind: 'spike' | 'drop' | 'stuck';
  source: 'generated' | 'injected';
  start: number;
  end: number;
}

export interface HealthResponse {
  status: string;
  version: string;
  uptime: number;
  sensors: number;
}

export interface LiveMessage {
  type: 'hello' | 'reading' | 'error';
  sensor?: string;
  metric?: string;
  t?: number;
  v?: number;
  anomaly?: boolean;
  message?: string;
}

/* ---- data source settings ---- */

export interface CampusOptions extends DataSourceJsonData {
  /** REST base url, called by the Grafana server through the data source proxy */
  apiUrl?: string;
  /** WebSocket base url, opened directly by the browser */
  wsUrl?: string;
}

/** stored encrypted, only the Grafana server can read it */
export interface CampusSecureJsonData {
  apiKey?: string;
}
