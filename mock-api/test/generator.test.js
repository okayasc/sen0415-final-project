'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const gen = require('../src/generator');

const lab = gen.getSensor('lab-a201');
const co2 = gen.METRICS.co2;
// fixed "now" so the tests do not depend on the wall clock
const NOW = Date.UTC(2026, 10, 18, 12, 0, 0);
const HOUR = 60 * 60 * 1000;

test('same input always gives the same reading', () => {
  const a = gen.sample(lab, co2, 1_795_000_000);
  const b = gen.sample(lab, co2, 1_795_000_000);
  assert.deepEqual(a, b);
});

test('readings are aligned to the step and never in the future', () => {
  const { points, step } = gen.readings({ sensor: lab, metric: co2, fromMs: NOW - HOUR, toMs: NOW + HOUR, stepSec: 60, nowMs: NOW });
  assert.equal(step, 60);
  assert.equal(points.length, 61);
  assert.ok(points.every((p) => p.t % 60000 === 0));
  assert.ok(points.every((p) => p.t <= NOW));
});

test('step is widened when the range would return too many points', () => {
  const { points, step } = gen.readings({
    sensor: lab,
    metric: co2,
    fromMs: NOW - 24 * HOUR,
    toMs: NOW,
    stepSec: 1,
    maxPoints: 500,
    nowMs: NOW,
  });
  assert.ok(step > 1);
  assert.ok(points.length <= 501);
});

test('values stay inside the physical limits of the metric', () => {
  for (const metric of Object.values(gen.METRICS)) {
    for (const sensor of gen.SENSORS) {
      const { points } = gen.readings({ sensor, metric, fromMs: NOW - 48 * HOUR, toMs: NOW, stepSec: 300, nowMs: NOW });
      for (const p of points) {
        assert.ok(p.v >= metric.min && p.v <= metric.max, `${sensor.id}/${metric.id} = ${p.v}`);
      }
    }
  }
});

test('a full classroom has more CO2 than an empty one', () => {
  // Wednesday 18 Nov 2026, 10:30 vs 03:00 Istanbul time
  const busy = gen.sample(lab, co2, Date.UTC(2026, 10, 18, 7, 30) / 1000).v;
  const empty = gen.sample(lab, co2, Date.UTC(2026, 10, 18, 0, 0) / 1000).v;
  assert.ok(busy > empty + 300, `busy=${busy} empty=${empty}`);
});

test('flagged points match the event list', () => {
  const range = { fromMs: NOW - 72 * HOUR, toMs: NOW, nowMs: NOW };
  const events = gen.events({ sensors: [lab], metrics: [co2], ...range });
  assert.ok(events.length > 0, 'expected at least one generated anomaly in 3 days');

  const { points } = gen.readings({ sensor: lab, metric: co2, stepSec: 60, ...range });
  const flagged = points.filter((p) => p.anomaly);
  assert.ok(flagged.length > 0);
  for (const p of flagged) {
    const inside = events.some((ev) => p.t + 60000 >= ev.start * 1000 && p.t <= ev.end * 1000);
    assert.ok(inside, `flagged point at ${new Date(p.t).toISOString()} is outside every event`);
  }
});

test('injected anomaly shows up in samples and events', () => {
  gen.clearInjected();
  const ev = gen.inject({ sensor: lab, metric: co2, durationSec: 60, magnitude: 900, nowMs: NOW });
  const mid = ev.start + 30;
  assert.equal(gen.sample(lab, co2, mid).anomaly, true);

  const listed = gen.events({ sensors: [lab], metrics: [co2], fromMs: NOW - HOUR, toMs: NOW + HOUR, nowMs: NOW + HOUR });
  assert.ok(listed.some((e) => e.id === ev.id));
  gen.clearInjected();
});
