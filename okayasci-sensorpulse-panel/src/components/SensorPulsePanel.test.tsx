import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { dateTime, FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';

import { SensorPulsePanel } from './SensorPulsePanel';
import { labelRuns } from './Chart';
import { DetectionState } from '../hooks/useAnomalyDetection';
import { DEFAULT_OPTIONS, PulseOptions } from '../types';

// only what the panel imports from @grafana/runtime, the rest of the package is not needed here
jest.mock('@grafana/runtime', () => ({
  PanelDataErrorView: () => <div>No data</div>,
}));

// the detectors have their own tests, here the hook is replaced by a fixed answer
let mockDetection: DetectionState = { status: 'off', progress: 0, results: {} };
jest.mock('../hooks/useAnomalyDetection', () => ({
  useAnomalyDetection: () => mockDetection,
}));

const MINUTE = 60000;
const FROM = Date.UTC(2026, 10, 18, 9, 0);
const N = 61;
const TO = FROM + (N - 1) * MINUTE;
const times = Array.from({ length: N }, (_, i) => FROM + i * MINUTE);
const co2 = times.map((_, i) => (i >= 40 && i <= 43 ? 1400 : 600 + (i % 7)));
const temperature = times.map((_, i) => 22 + (i % 5) * 0.1);

const co2Frame = toDataFrame({
  refId: 'A',
  fields: [
    { name: 'time', type: FieldType.time, values: times },
    { name: 'co2', type: FieldType.number, values: co2, config: { unit: 'ppm', displayNameFromDS: 'Lab A-201 · CO₂' } },
    { name: 'anomaly', type: FieldType.boolean, values: times.map((_, i) => i >= 40 && i <= 43) },
  ],
});
const temperatureFrame = toDataFrame({
  refId: 'B',
  fields: [
    { name: 'time', type: FieldType.time, values: times },
    { name: 'temperature', type: FieldType.number, values: temperature, config: { unit: 'celsius', displayNameFromDS: 'Lab A-201 · Sıcaklık' } },
  ],
});

const CO2_KEY = 'A/0/1/co2';

/** what the hook would return after finding the CO₂ spike */
function detectionWithSpike(): DetectionState {
  const flags = times.map((_, i) => i >= 40 && i <= 43);
  const scores = flags.map((f) => (f ? 9 : 1));
  const out = { scores, threshold: 3, flags, segments: [{ start: 40, end: 43, peak: 41, peakScore: 9 }], reconstruction: co2.map(() => 605) };
  const metrics = { truth: 1, predicted: 1, hits: 1, falseAlarms: 0, precision: 1, recall: 1, f1: 1 };
  return {
    status: 'ready',
    progress: 1,
    training: { models: 1, windows: 50, durationMs: 800 },
    results: {
      [CO2_KEY]: { times, values: co2, autoencoder: out, zscore: out, metrics: { autoencoder: metrics, zscore: { ...metrics, predicted: 2, falseAlarms: 1, precision: 0.5, f1: 0.67 } } },
    },
  };
}

function setup(overrides: Partial<PanelProps<PulseOptions>> = {}, options: Partial<PulseOptions> = {}) {
  const timeRange = { from: dateTime(FROM), to: dateTime(TO), raw: { from: 'now-1h', to: 'now' } };
  const data: PanelData = { series: [co2Frame, temperatureFrame], state: LoadingState.Done, timeRange };
  const onChangeTimeRange = jest.fn();
  const props = {
    id: 1,
    data,
    timeRange,
    timeZone: 'utc',
    width: 900,
    height: 420,
    options: { ...DEFAULT_OPTIONS, ...options },
    fieldConfig: { defaults: {}, overrides: [] },
    onChangeTimeRange,
    ...overrides,
  } as unknown as PanelProps<PulseOptions>;
  const view = render(<SensorPulsePanel {...props} />);
  return { ...view, onChangeTimeRange, props };
}

describe('SensorPulsePanel', () => {
  beforeEach(() => {
    mockDetection = { status: 'off', progress: 0, results: {} };
  });

  it('always shows who developed it', () => {
    setup();
    expect(screen.getByTestId('pulse-footer')).toHaveTextContent('Developed by Okay Aşcı · 1900004115');
  });

  it('keeps the name visible when there is no data', () => {
    const empty = { series: [], state: LoadingState.Done } as unknown as PanelData;
    setup({ data: empty });
    expect(screen.getByText('No data')).toBeInTheDocument();
    expect(screen.getByTestId('pulse-footer')).toHaveTextContent('Developed by Okay Aşcı');
  });

  it('draws one line per series from the query result', () => {
    setup();
    const paths = screen.getAllByTestId('pulse-series');
    expect(paths).toHaveLength(2);
    expect(paths[0].querySelector('path')?.getAttribute('d')).toMatch(/^M0,/);
  });

  it('puts the time ticks on round hours of the dashboard time zone', () => {
    // India is UTC+05:30, so ticks on round UTC hours would be labelled 02:30, 05:30, ...
    const HOUR = 60 * MINUTE;
    const timeRange = { from: dateTime(FROM - 12 * HOUR), to: dateTime(FROM + 12 * HOUR), raw: { from: 'now-24h', to: 'now' } };
    setup({ timeRange, timeZone: 'Asia/Kolkata' });

    const labels = Array.from(screen.getByTestId('sensor-pulse-chart').querySelectorAll('text'))
      .map((t) => t.textContent ?? '')
      .filter((t) => /^\d\d:\d\d$/.test(t));
    expect(labels.length).toBeGreaterThan(3);
    for (const label of labels) {
      expect(label).toMatch(/:00$/);
    }
  });

  describe('options', () => {
    it('header text and student number can be changed', () => {
      setup({}, { title: 'Lab air quality', showStudentNo: false });
      expect(screen.getByText('Lab air quality')).toBeInTheDocument();
      expect(screen.getByTestId('pulse-footer')).not.toHaveTextContent('1900004115');
    });

    it('line width and draw style reach the svg', () => {
      setup({}, { lineWidth: 4, drawStyle: 'area', fillOpacity: 40 });
      const [line] = screen.getAllByTestId('pulse-series');
      const paths = line.querySelectorAll('path');
      expect(paths[0].getAttribute('fill-opacity')).toBe('0.4');
      expect(paths[1].getAttribute('stroke-width')).toBe('4');
    });

    it('the legend can be switched off', () => {
      setup({}, { showLegend: false });
      expect(screen.queryByTestId('pulse-legend')).not.toBeInTheDocument();
    });
  });

  describe('interactivity', () => {
    it('hover shows a tooltip with the value of every series', () => {
      setup();
      fireEvent.mouseMove(screen.getByTestId('pulse-overlay'), { clientX: 200, clientY: 80 });

      const tooltip = screen.getByTestId('pulse-tooltip');
      expect(tooltip).toHaveTextContent('2026-11-18 09:');
      expect(tooltip).toHaveTextContent('ppm');
      expect(tooltip).toHaveTextContent('°C');

      fireEvent.mouseLeave(screen.getByTestId('pulse-overlay'));
      expect(screen.queryByTestId('pulse-tooltip')).not.toBeInTheDocument();
    });

    it('click pins the tooltip, a second click releases it', () => {
      setup();
      const overlay = screen.getByTestId('pulse-overlay');
      fireEvent.mouseDown(overlay, { clientX: 200, clientY: 80 });
      fireEvent.mouseUp(overlay, { clientX: 200, clientY: 80 });
      fireEvent.mouseLeave(overlay);
      expect(screen.getByTestId('pulse-tooltip')).toHaveTextContent('pinned');

      fireEvent.mouseDown(overlay, { clientX: 300, clientY: 80 });
      fireEvent.mouseUp(overlay, { clientX: 300, clientY: 80 });
      fireEvent.mouseLeave(overlay);
      expect(screen.queryByTestId('pulse-tooltip')).not.toBeInTheDocument();
    });

    it('releases a pinned tooltip when its time leaves the visible range', () => {
      const { rerender, props } = setup();
      const overlay = screen.getByTestId('pulse-overlay');
      fireEvent.mouseDown(overlay, { clientX: 200, clientY: 80 });
      fireEvent.mouseUp(overlay, { clientX: 200, clientY: 80 });
      fireEvent.mouseLeave(overlay);
      expect(screen.getByTestId('pulse-tooltip')).toHaveTextContent('pinned');

      // the dashboard moves on to the next hour: the pinned time is not on the chart any more
      const later = { from: dateTime(TO + MINUTE), to: dateTime(TO + 61 * MINUTE), raw: { from: 'now-1h', to: 'now' } };
      rerender(<SensorPulsePanel {...props} timeRange={later} />);
      expect(screen.queryByTestId('pulse-tooltip')).not.toBeInTheDocument();
    });

    it('dragging over the chart zooms the dashboard time range', () => {
      const { onChangeTimeRange } = setup();
      const overlay = screen.getByTestId('pulse-overlay');
      fireEvent.mouseDown(overlay, { clientX: 100, clientY: 50 });
      fireEvent.mouseMove(overlay, { clientX: 260, clientY: 55 });
      fireEvent.mouseUp(overlay, { clientX: 260, clientY: 55 });

      expect(onChangeTimeRange).toHaveBeenCalledTimes(1);
      const range = onChangeTimeRange.mock.calls[0][0];
      expect(range.from).toBeGreaterThan(FROM);
      expect(range.to).toBeLessThan(TO);
      expect(range.to).toBeGreaterThan(range.from);
    });

    it('a small mouse movement is a click, not a zoom', () => {
      const { onChangeTimeRange } = setup();
      const overlay = screen.getByTestId('pulse-overlay');
      fireEvent.mouseDown(overlay, { clientX: 100, clientY: 50 });
      fireEvent.mouseMove(overlay, { clientX: 103, clientY: 50 });
      fireEvent.mouseUp(overlay, { clientX: 103, clientY: 50 });
      expect(onChangeTimeRange).not.toHaveBeenCalled();
    });

    it('legend items hide and show their series', () => {
      setup();
      const legend = within(screen.getByTestId('pulse-legend'));
      const item = legend.getByRole('button', { name: /CO₂/ });

      fireEvent.click(item);
      expect(screen.getAllByTestId('pulse-series')).toHaveLength(1);
      expect(item).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(legend.getByRole('button', { name: /Sıcaklık/ }));
      expect(screen.getByText(/All series are hidden/)).toBeInTheDocument();

      fireEvent.click(item);
      expect(screen.getAllByTestId('pulse-series')).toHaveLength(1);
    });

    it('ctrl+click on a legend item shows only that series, again brings all back', () => {
      setup();
      const legend = within(screen.getByTestId('pulse-legend'));
      const co2Item = legend.getByRole('button', { name: /CO₂/ });
      const temperatureItem = legend.getByRole('button', { name: /Sıcaklık/ });

      fireEvent.click(temperatureItem, { ctrlKey: true });
      expect(screen.getAllByTestId('pulse-series')).toHaveLength(1);
      expect(co2Item).toHaveAttribute('aria-pressed', 'false');
      expect(temperatureItem).toHaveAttribute('aria-pressed', 'true');

      // works on a hidden series too: it becomes the only visible one
      fireEvent.click(co2Item, { shiftKey: true });
      expect(co2Item).toHaveAttribute('aria-pressed', 'true');
      expect(temperatureItem).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(co2Item, { ctrlKey: true });
      expect(screen.getAllByTestId('pulse-series')).toHaveLength(2);
    });
  });

  describe('responsive layout', () => {
    it('drops the legend and the AI bar when the panel is small, never the footer', () => {
      mockDetection = detectionWithSpike();
      setup({ width: 300, height: 140 });

      expect(screen.queryByTestId('pulse-legend')).not.toBeInTheDocument();
      expect(screen.queryByTestId('pulse-insights')).not.toBeInTheDocument();
      expect(screen.getByTestId('sensor-pulse-chart')).toBeInTheDocument();
      expect(screen.getByTestId('pulse-footer')).toHaveTextContent('Developed by Okay Aşcı');
    });

    it('the chart uses the space that is left', () => {
      setup({ width: 900, height: 420 });
      const big = Number(screen.getByTestId('sensor-pulse-chart').getAttribute('height'));
      expect(big).toBeGreaterThan(300);
      expect(big).toBeLessThan(420);
    });

    it('shortens the footer on a narrow panel', () => {
      setup({ width: 240, height: 300 });
      expect(screen.getByTestId('pulse-footer')).toHaveTextContent(/^Developed by Okay Aşcı$/);
    });
  });

  describe('live data', () => {
    it('shows a LIVE badge and follows the newest point', () => {
      const timeRange = { from: dateTime(FROM - 10 * MINUTE), to: dateTime(TO - 10 * MINUTE), raw: { from: 'now-1h', to: 'now' } };
      const data = { series: [co2Frame], state: LoadingState.Streaming, timeRange } as PanelData;
      setup({ data, timeRange });

      expect(screen.getByTestId('pulse-live')).toHaveTextContent('LIVE');
      // the last point is 10 minutes after the query range, it must still be inside the plot
      const d = screen.getByTestId('pulse-series').querySelector('path')?.getAttribute('d') ?? '';
      const lastX = Number(/L([\d.]+),[\d.]+$/.exec(d)?.[1]);
      const plotWidth = Number(screen.getByTestId('pulse-overlay').getAttribute('width'));
      expect(lastX).toBeCloseTo(plotWidth, 0);
    });
  });

  describe('AI results', () => {
    beforeEach(() => {
      mockDetection = detectionWithSpike();
    });

    it('marks the detected event, the baseline flag and the labelled region', () => {
      setup();
      expect(screen.getAllByTestId('pulse-anomaly-band')).toHaveLength(1);
      expect(screen.getAllByTestId('pulse-zscore-mark')).toHaveLength(1);
      expect(screen.getAllByTestId('pulse-label-strip')).toHaveLength(1);
    });

    it('summarises the result and compares the detectors with the labels', () => {
      setup();
      const bar = screen.getByTestId('pulse-insights');
      expect(bar).toHaveTextContent('1 anomaly');
      expect(screen.getByTestId('pulse-metrics')).toHaveTextContent('F1 vs labels AE 1.00 · z 0.67');
    });

    it('does not print an F1 score when the range has no labelled event', () => {
      // one alarm, nothing labelled: by the formula that is F1 = 0, but there was nothing to find
      const noTruth = { truth: 0, predicted: 1, hits: 0, falseAlarms: 1, precision: 0, recall: 1, f1: 0 };
      const detection = detectionWithSpike();
      detection.results[CO2_KEY].metrics = { autoencoder: noTruth, zscore: noTruth };
      mockDetection = detection;
      setup();

      const metrics = screen.getByTestId('pulse-metrics');
      expect(metrics).toHaveTextContent('no labelled events in range');
      expect(metrics).not.toHaveTextContent('F1');
      expect(screen.getByTestId('pulse-insights')).toHaveTextContent('1 anomaly');
    });

    it('clicking an event explains it, Zoom moves the dashboard to it', () => {
      const { onChangeTimeRange } = setup();
      fireEvent.click(within(screen.getByTestId('pulse-insights')).getByRole('button', { name: /09:40/ }));

      const detail = screen.getByTestId('pulse-insight-detail');
      expect(detail).toHaveTextContent('Lab A-201 · CO₂, 09:40:00 – 09:43:00: rose to 1400 ppm');
      expect(detail).toHaveTextContent('also flagged by the z-score baseline');

      fireEvent.click(within(detail).getByRole('button', { name: /Zoom/ }));
      const range = onChangeTimeRange.mock.calls[0][0];
      expect(range.from).toBeLessThan(times[40]);
      expect(range.to).toBeGreaterThan(times[43]);

      fireEvent.click(within(detail).getByRole('button', { name: 'Close details' }));
      expect(screen.queryByTestId('pulse-insight-detail')).not.toBeInTheDocument();
    });

    it('clicking the band in the chart selects the same event', () => {
      setup();
      const overlay = screen.getByTestId('pulse-overlay');
      const band = screen.getByTestId('pulse-anomaly-band');
      const x = Number(band.getAttribute('x')) + 2;
      fireEvent.mouseDown(overlay, { clientX: x, clientY: 60 });
      fireEvent.mouseUp(overlay, { clientX: x, clientY: 60 });

      expect(screen.getByTestId('pulse-insight-detail')).toBeInTheDocument();
      expect(band.getAttribute('fill-opacity')).toBe('0.28');
    });

    it('the tooltip tells what the detectors think of the hovered point', () => {
      setup();
      const band = screen.getByTestId('pulse-anomaly-band');
      fireEvent.mouseMove(screen.getByTestId('pulse-overlay'), { clientX: Number(band.getAttribute('x')) + 4, clientY: 60 });

      const tooltip = screen.getByTestId('pulse-tooltip');
      expect(tooltip).toHaveTextContent('AI score 3.0× threshold');
      expect(tooltip).toHaveTextContent('z-score flag');
      expect(tooltip).toHaveTextContent('label: anomaly');
    });

    it('shows training progress', () => {
      mockDetection = { status: 'training', progress: 0.42, results: {} };
      setup();
      expect(screen.getByTestId('pulse-insights')).toHaveTextContent('Training autoencoder + z-score… 42%');
    });

    it('hides everything AI related when it is switched off', () => {
      mockDetection = { status: 'off', progress: 0, results: {} };
      setup({}, { ai: { ...DEFAULT_OPTIONS.ai, enabled: false } });
      expect(screen.queryByTestId('pulse-insights')).not.toBeInTheDocument();
      expect(screen.queryByTestId('pulse-anomaly-band')).not.toBeInTheDocument();
    });
  });
});

describe('labelRuns', () => {
  it('finds runs of true values', () => {
    expect(labelRuns([false, true, true, false, true])).toEqual([
      [1, 2],
      [4, 4],
    ]);
    expect(labelRuns([])).toEqual([]);
  });
});
