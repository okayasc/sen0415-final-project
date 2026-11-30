import { FieldType } from '@grafana/data';
import { csvToPoints, parseCsv, toEventsFrame, toLatestTable, toReadingsTable, toTimeSeriesFrame } from './frames';
import { ApiEvent, ApiMetric, ApiPoint, ApiSensor } from './types';

const lab: ApiSensor = { id: 'lab-a201', name: 'Bilgisayar Lab A-201', building: 'Mühendislik Fakültesi', floor: 2, metrics: ['co2'] };
const co2: ApiMetric = { id: 'co2', name: 'CO₂', unit: 'ppm', decimals: 0 };
const points: ApiPoint[] = [
  { t: 1000, v: 430, anomaly: false },
  { t: 2000, v: 1250, anomaly: true },
  { t: 3000, v: 445, anomaly: false },
];

describe('toTimeSeriesFrame', () => {
  it('creates a time and a value field with unit and display name', () => {
    const frame = toTimeSeriesFrame(points, { refId: 'A', sensor: lab, metric: co2, withLabels: false, step: 60 });

    expect(frame.refId).toBe('A');
    expect(frame.fields.map((f) => f.name)).toEqual(['time', 'co2']);
    expect(frame.fields[0].type).toBe(FieldType.time);
    expect(frame.fields[0].values).toEqual([1000, 2000, 3000]);
    expect(frame.fields[1].values).toEqual([430, 1250, 445]);
    expect(frame.fields[1].config.unit).toBe('ppm');
    expect(frame.fields[1].config.displayNameFromDS).toBe('Bilgisayar Lab A-201 · CO₂');
    expect(frame.fields[1].labels).toMatchObject({ sensor: 'lab-a201', metric: 'co2' });
    expect(frame.meta?.custom).toMatchObject({ step: 60 });
  });

  it('adds the ground-truth field only when asked, hidden from built-in panels', () => {
    const frame = toTimeSeriesFrame(points, { refId: 'A', sensor: lab, metric: co2, withLabels: true });
    const label = frame.fields.find((f) => f.name === 'anomaly');

    expect(label?.type).toBe(FieldType.boolean);
    expect(label?.values).toEqual([false, true, false]);
    expect(label?.config.custom.hideFrom.viz).toBe(true);
  });

  it('handles an empty series', () => {
    const frame = toTimeSeriesFrame([], { refId: 'A', sensor: lab, metric: co2, withLabels: true });
    expect(frame.length).toBe(0);
    expect(frame.fields).toHaveLength(3);
  });
});

describe('table frames', () => {
  it('merges several series into one long table sorted by time', () => {
    const info = { refId: 'A', sensor: lab, metric: co2, withLabels: false };
    const other = { ...info, sensor: { ...lab, id: 'library', name: 'Kütüphane' } };
    const frame = toReadingsTable('A', [
      { points, info },
      { points: [{ t: 1500, v: 400, anomaly: false }], info: other },
    ]);

    expect(frame.length).toBe(4);
    expect(frame.fields.find((f) => f.name === 'time')?.values).toEqual([1000, 1500, 2000, 3000]);
    expect(frame.fields.find((f) => f.name === 'sensor')?.values[1]).toBe('Kütüphane');
  });

  it('builds the latest values table', () => {
    const frame = toLatestTable('B', [
      { sensor: 'lab-a201', sensorName: lab.name, building: lab.building, metric: 'co2', unit: 'ppm', t: 5000, v: 512, anomaly: false },
    ]);
    expect(frame.fields.map((f) => f.name)).toEqual(['sensor', 'building', 'metric', 'value', 'unit', 'time', 'anomaly']);
    expect(frame.fields[3].values).toEqual([512]);
  });

  it('builds annotation friendly event frames', () => {
    const events: ApiEvent[] = [
      { id: 'e1', sensor: 'lab-a201', metric: 'co2', kind: 'spike', source: 'generated', start: 1000, end: 4000 },
    ];
    const frame = toEventsFrame('C', events, [lab], [co2]);
    const byName = (name: string) => frame.fields.find((f) => f.name === name)?.values[0];

    expect(byName('time')).toBe(1000);
    expect(byName('timeEnd')).toBe(4000);
    expect(byName('title')).toBe('Bilgisayar Lab A-201 · CO₂');
    expect(byName('text')).toBe('Sudden spike');
    expect(byName('tags')).toEqual(['lab-a201', 'co2', 'spike', 'generated']);
  });
});

describe('parseCsv', () => {
  it('splits lines and cells', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('understands quotes, escaped quotes and windows line endings', () => {
    expect(parseCsv('name,note\r\n"Lab, A-201","said ""hi"""\r\n')).toEqual([
      ['name', 'note'],
      ['Lab, A-201', 'said "hi"'],
    ]);
  });

  it('ignores blank lines and a missing final newline', () => {
    expect(parseCsv('a\n\n1')).toEqual([['a'], ['1']]);
  });
});

describe('csvToPoints', () => {
  it('reads the export format of the API', () => {
    const csv = 'time,value,anomaly\n2026-11-18T09:00:00.000Z,612,0\n2026-11-18T09:01:00.000Z,1480,1\n';
    expect(csvToPoints(csv)).toEqual([
      { t: Date.UTC(2026, 10, 18, 9, 0), v: 612, anomaly: false },
      { t: Date.UTC(2026, 10, 18, 9, 1), v: 1480, anomaly: true },
    ]);
  });

  it('accepts columns in another order and a missing anomaly column', () => {
    const csv = 'Value,Time\n21.5,2026-11-18T09:00:00Z\n';
    expect(csvToPoints(csv)).toEqual([{ t: Date.UTC(2026, 10, 18, 9, 0), v: 21.5, anomaly: false }]);
  });

  it('skips broken lines instead of failing', () => {
    const csv = 'time,value\nnot-a-date,1\n2026-11-18T09:00:00Z,\n2026-11-18T09:01:00Z,abc\n2026-11-18T09:02:00Z,7\n';
    expect(csvToPoints(csv)).toHaveLength(1);
  });

  it('throws a clear error when a required column is missing', () => {
    expect(() => csvToPoints('timestamp,val\n1,2\n')).toThrow('CSV must have a "time" and a "value" column');
  });

  it('returns nothing for an empty file', () => {
    expect(csvToPoints('')).toEqual([]);
  });
});
