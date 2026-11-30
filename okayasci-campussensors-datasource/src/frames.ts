import { createDataFrame, DataFrame, FieldType, PartialDataFrame } from '@grafana/data';
import { ApiEvent, ApiMetric, ApiPoint, ApiSensor, LatestRow } from './types';

type FieldDTO = PartialDataFrame['fields'][number];

export interface SeriesInfo {
  refId: string;
  sensor: ApiSensor;
  metric: ApiMetric;
  withLabels: boolean;
  /** seconds between two points, kept in the frame meta for the panel */
  step?: number;
}

const EVENT_TEXT: Record<ApiEvent['kind'], string> = {
  spike: 'Sudden spike',
  drop: 'Sudden drop',
  stuck: 'Sensor stuck on one value',
};

export function seriesName(sensor: ApiSensor, metric: ApiMetric): string {
  return `${sensor.name} · ${metric.name}`;
}

/** one sensor + one metric -> a time series frame (time, value [, anomaly]) */
export function toTimeSeriesFrame(points: ApiPoint[], info: SeriesInfo): DataFrame {
  const { sensor, metric } = info;
  const name = seriesName(sensor, metric);

  const fields: FieldDTO[] = [
    { name: 'time', type: FieldType.time, values: points.map((p) => p.t) },
    {
      name: metric.id,
      type: FieldType.number,
      values: points.map((p) => p.v),
      labels: { sensor: sensor.id, metric: metric.id, building: sensor.building },
      config: { displayNameFromDS: name, unit: metric.unit, decimals: metric.decimals },
    },
  ];

  if (info.withLabels) {
    fields.push({
      name: 'anomaly',
      type: FieldType.boolean,
      values: points.map((p) => Boolean(p.anomaly)),
      labels: { sensor: sensor.id, metric: metric.id },
      // ground truth is extra information, built-in panels should not draw it as a series
      config: {
        displayNameFromDS: `${name} (label)`,
        custom: { hideFrom: { viz: true, legend: true, tooltip: true } },
      },
    });
  }

  return createDataFrame({
    refId: info.refId,
    name,
    fields,
    meta: { preferredVisualisationType: 'graph', custom: { sensor: sensor.id, metric: metric.id, step: info.step } },
  });
}

/** several series in "long" form: one row per reading */
export function toReadingsTable(refId: string, series: Array<{ points: ApiPoint[]; info: SeriesInfo }>): DataFrame {
  const rows = series
    .flatMap(({ points, info }) => points.map((point) => ({ point, info })))
    .sort((a, b) => a.point.t - b.point.t);

  return createDataFrame({
    refId,
    name: 'readings',
    fields: [
      { name: 'time', type: FieldType.time, values: rows.map((r) => r.point.t) },
      { name: 'sensor', type: FieldType.string, values: rows.map((r) => r.info.sensor.name) },
      { name: 'building', type: FieldType.string, values: rows.map((r) => r.info.sensor.building) },
      { name: 'metric', type: FieldType.string, values: rows.map((r) => r.info.metric.name) },
      { name: 'value', type: FieldType.number, values: rows.map((r) => r.point.v) },
      { name: 'unit', type: FieldType.string, values: rows.map((r) => r.info.metric.unit) },
      { name: 'anomaly', type: FieldType.boolean, values: rows.map((r) => Boolean(r.point.anomaly)) },
    ],
    meta: { preferredVisualisationType: 'table' },
  });
}

export function toLatestTable(refId: string, rows: LatestRow[]): DataFrame {
  return createDataFrame({
    refId,
    name: 'latest',
    fields: [
      { name: 'sensor', type: FieldType.string, values: rows.map((r) => r.sensorName) },
      { name: 'building', type: FieldType.string, values: rows.map((r) => r.building) },
      { name: 'metric', type: FieldType.string, values: rows.map((r) => r.metric) },
      { name: 'value', type: FieldType.number, values: rows.map((r) => r.v) },
      { name: 'unit', type: FieldType.string, values: rows.map((r) => r.unit) },
      { name: 'time', type: FieldType.time, values: rows.map((r) => r.t) },
      { name: 'anomaly', type: FieldType.boolean, values: rows.map((r) => Boolean(r.anomaly)) },
    ],
    meta: { preferredVisualisationType: 'table' },
  });
}

/**
 * Anomaly windows as a table. The field names (time, timeEnd, title, text, tags)
 * are the ones Grafana looks for when a query is used as an annotation.
 */
export function toEventsFrame(refId: string, events: ApiEvent[], sensors: ApiSensor[], metrics: ApiMetric[]): DataFrame {
  const sensorName = (id: string) => sensors.find((s) => s.id === id)?.name ?? id;
  const metricName = (id: string) => metrics.find((m) => m.id === id)?.name ?? id;

  return createDataFrame({
    refId,
    name: 'events',
    fields: [
      { name: 'time', type: FieldType.time, values: events.map((e) => e.start) },
      { name: 'timeEnd', type: FieldType.time, values: events.map((e) => e.end) },
      { name: 'title', type: FieldType.string, values: events.map((e) => `${sensorName(e.sensor)} · ${metricName(e.metric)}`) },
      { name: 'text', type: FieldType.string, values: events.map((e) => EVENT_TEXT[e.kind] ?? e.kind) },
      { name: 'tags', type: FieldType.other, values: events.map((e) => [e.sensor, e.metric, e.kind, e.source]) },
      { name: 'id', type: FieldType.string, values: events.map((e) => e.id) },
    ],
    meta: { preferredVisualisationType: 'table' },
  });
}

/* ---- CSV ---- */

/** minimal CSV reader: comma separated, double quotes, "" as an escaped quote */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      cell = '';
      // skip blank lines
      if (row.length > 1 || row[0] !== '') {
        rows.push(row);
      }
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** reads the "time,value,anomaly" export of the API (anomaly is optional) */
export function csvToPoints(text: string): ApiPoint[] {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return [];
  }
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const timeCol = header.indexOf('time');
  const valueCol = header.indexOf('value');
  const anomalyCol = header.indexOf('anomaly');
  if (timeCol === -1 || valueCol === -1) {
    throw new Error('CSV must have a "time" and a "value" column');
  }

  const points: ApiPoint[] = [];
  for (const row of rows.slice(1)) {
    const t = Date.parse(row[timeCol]);
    const v = Number(row[valueCol]);
    // a broken line should not kill the whole series
    if (Number.isNaN(t) || row[valueCol] === undefined || row[valueCol].trim() === '' || Number.isNaN(v)) {
      continue;
    }
    const flag = anomalyCol === -1 ? '' : (row[anomalyCol] ?? '').trim().toLowerCase();
    points.push({ t, v, anomaly: flag === '1' || flag === 'true' });
  }
  return points;
}
