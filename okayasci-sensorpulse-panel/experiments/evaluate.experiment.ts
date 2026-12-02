/**
 * Offline experiment: autoencoder vs. rolling z-score on the simulated campus data.
 *
 *   npm run experiment
 *
 * It is a jest file only so that it runs through the same TypeScript setup as
 * the unit tests; it is not part of `npm test`. Uses exactly the detector code of the panel (src/ai) and the generator of the
 * mock API, which knows where the anomalies are. Results are printed as a
 * markdown table (this is where the numbers in the README come from).
 */
import path from 'path';
import { trainAutoencoder } from '../src/ai/autoencoder';
import { detectWithAutoencoder, detectWithBaseline } from '../src/ai/detect';
import { evaluateSegments, Metrics } from '../src/ai/evaluate';
import { Segment, toSegments } from '../src/ai/segments';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const gen = require(path.resolve(__dirname, '../../mock-api/src/generator.js'));

const HOUR = 60 * 60 * 1000;
// fixed point in time, so the experiment is reproducible
const END = Date.UTC(2026, 10, 20, 15, 0, 0);

interface Scenario {
  name: string;
  hours: number;
  stepSec: number;
}

const SCENARIOS: Scenario[] = [
  { name: '6h @ 1m', hours: 6, stepSec: 60 },
  { name: '24h @ 2m', hours: 24, stepSec: 120 },
];
const SENSITIVITIES = [4, 6, 8];
const WINDOW_SIZES = [8, 12, 16];
const EPOCHS = 40;

function sum(list: Metrics[]): Metrics {
  const total = list.reduce(
    (acc, m) => ({
      truth: acc.truth + m.truth,
      predicted: acc.predicted + m.predicted,
      hits: acc.hits + m.hits,
      falseAlarms: acc.falseAlarms + m.falseAlarms,
    }),
    { truth: 0, predicted: 0, hits: 0, falseAlarms: 0 }
  );
  const precision = total.predicted ? (total.predicted - total.falseAlarms) / total.predicted : 0;
  const recall = total.truth ? total.hits / total.truth : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { ...total, precision, recall, f1 };
}

const fmt = (x: number) => x.toFixed(2);
const row = (label: string, m: Metrics) =>
  `| ${label} | ${m.truth} | ${m.hits} | ${m.falseAlarms} | ${fmt(m.precision)} | ${fmt(m.recall)} | ${fmt(m.f1)} |`;

const print = (line: string) => process.stdout.write(`${line}\n`);

async function main() {
  for (const scenario of SCENARIOS) {
    const series: Array<{ values: number[]; truth: Segment[] }> = [];
    for (const sensor of gen.SENSORS) {
      for (const metric of Object.values<any>(gen.METRICS)) {
        const { points } = gen.readings({
          sensor,
          metric,
          fromMs: END - scenario.hours * HOUR,
          toMs: END,
          stepSec: scenario.stepSec,
          nowMs: END,
        });
        const labels: boolean[] = points.map((p: any) => p.anomaly);
        series.push({
          values: points.map((p: any) => p.v),
          truth: toSegments(labels, new Array(labels.length).fill(0), 0),
        });
      }
    }
    const events = series.reduce((n, s) => n + s.truth.length, 0);
    print(`\n### ${scenario.name} (${series.length} series, ${series[0].values.length} points each, ${events} labelled events)\n`);
    print('| detector | events | found | false alarms | precision | recall | F1 |');
    print('|---|---|---|---|---|---|---|');

    for (const sensitivity of SENSITIVITIES) {
      const baseline = series.map((s) => evaluateSegments(s.truth, detectWithBaseline(s.values, sensitivity).segments));
      print(row(`z-score, sensitivity ${sensitivity}`, sum(baseline)));
    }

    for (const windowSize of WINDOW_SIZES) {
      const started = Date.now();
      const perSensitivity: Record<number, Metrics[]> = {};
      for (const s of series) {
        const model = await trainAutoencoder(s.values, { windowSize, epochs: EPOCHS });
        for (const sensitivity of SENSITIVITIES) {
          const out = detectWithAutoencoder(model, s.values, sensitivity);
          (perSensitivity[sensitivity] ??= []).push(evaluateSegments(s.truth, out.segments));
        }
        model.dispose();
      }
      const avgMs = Math.round((Date.now() - started) / series.length);
      for (const sensitivity of SENSITIVITIES) {
        print(row(`autoencoder w=${windowSize}, sensitivity ${sensitivity} (${avgMs} ms/series)`, sum(perSensitivity[sensitivity])));
      }
    }
  }
}

test('autoencoder vs. rolling z-score on simulated data', main, 15 * 60 * 1000);
