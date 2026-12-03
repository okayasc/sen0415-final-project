'use strict';

/**
 * Deterministic sensor data generator.
 *
 * Every value is a pure function of (sensor, metric, unix second), so the same
 * time range always returns the same series. That matters for two reasons:
 *  - Grafana re-queries on every refresh / zoom, the chart must not "jump"
 *  - the live WebSocket stream and the REST history line up exactly
 *
 * Anomalies are also generated deterministically and returned together with a
 * ground-truth flag, which the panel uses to score its detectors.
 */

const TZ_OFFSET_HOURS = 3; // Europe/Istanbul (no DST)
const EVENT_BLOCK_SEC = 2 * 60 * 60; // at most one generated anomaly per 2h block
const EVENT_PROBABILITY = 0.45;

const SENSORS = [
  { id: 'lab-a201', name: 'Bilgisayar Lab A-201', building: 'Mühendislik Fakültesi', floor: 2, pattern: 'classroom' },
  { id: 'amfi-3', name: 'Amfi 3', building: 'Mühendislik Fakültesi', floor: 0, pattern: 'classroom' },
  { id: 'library', name: 'Kütüphane Okuma Salonu', building: 'Merkez Kütüphane', floor: 1, pattern: 'library' },
  { id: 'cafeteria', name: 'Yemekhane', building: 'Sosyal Tesisler', floor: 0, pattern: 'cafeteria' },
  { id: 'server-room', name: 'Sunucu Odası', building: 'Bilgi İşlem', floor: -1, pattern: 'machine' },
];

// unit ids are Grafana unit ids so the data source can pass them through as-is
const METRICS = {
  // one decimal: room temperature sensors do not resolve hundredths of a degree
  temperature: { id: 'temperature', name: 'Sıcaklık', unit: 'celsius', decimals: 1, drift: 0.35, jitter: 0.08, anomaly: 5.5, min: -10, max: 60 },
  humidity: { id: 'humidity', name: 'Nem', unit: 'humidity', decimals: 1, drift: 1.8, jitter: 0.35, anomaly: 16, min: 5, max: 100 },
  co2: { id: 'co2', name: 'CO₂', unit: 'ppm', decimals: 0, drift: 28, jitter: 7, anomaly: 650, min: 380, max: 5000 },
  noise: { id: 'noise', name: 'Gürültü', unit: 'dB', decimals: 1, drift: 2.2, jitter: 1.1, anomaly: 24, min: 25, max: 110 },
};

// base = resting level, daily = amplitude of the day/night wave, occ = effect of a full room
const PROFILES = {
  'lab-a201': {
    temperature: { base: 22.4, daily: 0.9, occ: 2.1 },
    humidity: { base: 44, daily: -2.0, occ: 5 },
    co2: { base: 430, daily: 0, occ: 720 },
    noise: { base: 34, daily: 0, occ: 22 },
  },
  'amfi-3': {
    temperature: { base: 21.8, daily: 1.1, occ: 2.8 },
    humidity: { base: 46, daily: -2.5, occ: 7 },
    co2: { base: 440, daily: 0, occ: 980 },
    noise: { base: 36, daily: 0, occ: 27 },
  },
  library: {
    temperature: { base: 22.0, daily: 0.7, occ: 1.2 },
    humidity: { base: 42, daily: -1.5, occ: 3 },
    co2: { base: 425, daily: 0, occ: 420 },
    noise: { base: 31, daily: 0, occ: 9 },
  },
  cafeteria: {
    temperature: { base: 23.1, daily: 1.0, occ: 2.6 },
    humidity: { base: 48, daily: -1.0, occ: 11 },
    co2: { base: 435, daily: 0, occ: 640 },
    noise: { base: 40, daily: 0, occ: 33 },
  },
  'server-room': {
    temperature: { base: 18.6, daily: 0.3, occ: 2.4 },
    humidity: { base: 38, daily: -0.5, occ: -3 },
    co2: { base: 415, daily: 0, occ: 25 },
    noise: { base: 58, daily: 0, occ: 6 },
  },
};

/** anomalies injected at runtime through POST /api/inject (kept in memory only) */
const injected = [];

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** integer hash -> float in [0, 1) */
function rand(seed, n) {
  let x = (seed ^ Math.imul(n >>> 0, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** smooth 1D value noise in [-1, 1], used for the slow drift of a sensor */
function valueNoise(seed, x) {
  const i = Math.floor(x);
  const f = x - i;
  const a = rand(seed, i);
  const b = rand(seed, i + 1);
  const u = f * f * (3 - 2 * f);
  return (a + (b - a) * u) * 2 - 1;
}

function smooth(x) {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

/** 0..1 plateau between hours a and b with soft edges */
function bump(hour, a, b, edge) {
  return smooth((hour - a) / edge) * smooth((b - hour) / edge);
}

const OCCUPANCY = {
  classroom: (h, weekend) => (weekend ? 0.04 : Math.max(bump(h, 9, 12.25, 0.4), bump(h, 13.5, 17, 0.4))),
  library: (h, weekend) => (weekend ? 0.45 : 1) * bump(h, 8.5, 22, 1.5) * (0.75 + 0.25 * bump(h, 13, 18, 1)),
  cafeteria: (h) => Math.max(bump(h, 11.5, 13.75, 0.5), 0.7 * bump(h, 17.5, 19.25, 0.5), 0.25 * bump(h, 8, 10, 0.5)),
  machine: (h) => 0.35 + 0.25 * bump(h, 9, 18, 2),
};

function localHour(tSec) {
  return (((tSec / 3600 + TZ_OFFSET_HOURS) % 24) + 24) % 24;
}

function isWeekend(tSec) {
  const day = (Math.floor((tSec + TZ_OFFSET_HOURS * 3600) / 86400) + 4) % 7; // 0 = Sunday
  return day === 0 || day === 6;
}

function getSensor(id) {
  return SENSORS.find((s) => s.id === id);
}

function seedFor(sensorId, metricId) {
  return fnv1a(`${sensorId}/${metricId}`);
}

/** value without measurement noise and without anomalies */
function baseline(sensor, metric, tSec) {
  const profile = PROFILES[sensor.id][metric.id];
  const seed = seedFor(sensor.id, metric.id);
  const hour = localHour(tSec);
  const occupancy = OCCUPANCY[sensor.pattern](hour, isWeekend(tSec));
  const dayWave = Math.sin((2 * Math.PI * (hour - 9)) / 24);
  // two layers of smooth noise: slow drift (minutes) and a faster ripple (seconds)
  const drift = valueNoise(seed, tSec / 300) * metric.drift;
  const ripple = valueNoise(seed ^ 0x1b873593, tSec / 25) * metric.jitter * 1.6;
  return profile.base + profile.daily * dayWave + profile.occ * occupancy + drift + ripple;
}

/** the generated anomaly (if any) of the 2h block that contains tSec */
function blockEvent(sensor, metric, block) {
  const seed = seedFor(sensor.id, metric.id) ^ 0xa5a5a5a5;
  if (rand(seed, block) >= EVENT_PROBABILITY) {
    return null;
  }
  const duration = 180 + Math.floor(rand(seed + 1, block) * 420); // 3..10 min
  const start = block * EVENT_BLOCK_SEC + 600 + Math.floor(rand(seed + 2, block) * (EVENT_BLOCK_SEC - 1800));
  const k = rand(seed + 3, block);
  const kind = k < 0.6 ? 'spike' : k < 0.85 ? 'drop' : 'stuck';
  const magnitude = metric.anomaly * (0.7 + rand(seed + 4, block) * 0.8);
  return {
    id: `${sensor.id}:${metric.id}:${block}`,
    sensor: sensor.id,
    metric: metric.id,
    kind,
    start,
    end: start + duration,
    magnitude: kind === 'drop' ? -magnitude * 0.6 : kind === 'stuck' ? 0 : magnitude,
    source: 'generated',
  };
}

function eventAt(sensor, metric, tSec) {
  for (const ev of injected) {
    if (ev.sensor === sensor.id && ev.metric === metric.id && tSec >= ev.start && tSec <= ev.end) {
      return ev;
    }
  }
  const ev = blockEvent(sensor, metric, Math.floor(tSec / EVENT_BLOCK_SEC));
  return ev && tSec >= ev.start && tSec <= ev.end ? ev : null;
}

/** 0..1 envelope: quick ramp up, plateau, ramp down */
function envelope(ev, tSec) {
  const p = (tSec - ev.start) / Math.max(1, ev.end - ev.start);
  return Math.min(1, smooth(p / 0.2), smooth((1 - p) / 0.25));
}

function round(value, decimals) {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/** one raw reading at a given unix second */
function sample(sensor, metric, tSec) {
  const seed = seedFor(sensor.id, metric.id);
  const ev = eventAt(sensor, metric, tSec);
  let value;
  if (ev && ev.kind === 'stuck') {
    // frozen sensor: repeats the last good value, no noise at all
    value = baseline(sensor, metric, ev.start);
  } else {
    // measurement noise of the sensor itself, different for every sample
    const white = (rand(seed ^ 0x5bd1e995, tSec) - 0.5) * 2 * metric.jitter * 0.4;
    value = baseline(sensor, metric, tSec) + white;
    if (ev) {
      value += ev.magnitude * envelope(ev, tSec);
    }
  }
  value = Math.min(metric.max, Math.max(metric.min, value));
  return { v: round(value, metric.decimals), anomaly: Boolean(ev) };
}

/**
 * Aggregated readings for a time range.
 * Each bucket is the mean of up to 6 raw samples; a bucket is flagged
 * anomalous if any of its samples falls inside an anomaly window.
 */
function readings({ sensor, metric, fromMs, toMs, stepSec = 60, maxPoints = 5000, nowMs = Date.now() }) {
  const toSec = Math.floor(Math.min(toMs, nowMs) / 1000);
  const fromSec = Math.floor(fromMs / 1000);
  let step = Math.max(1, Math.round(stepSec));
  if ((toSec - fromSec) / step > maxPoints) {
    step = Math.ceil((toSec - fromSec) / maxPoints);
  }
  const sub = Math.max(1, Math.floor(step / 6));
  const points = [];
  for (let t = Math.ceil(fromSec / step) * step; t <= toSec; t += step) {
    let sum = 0;
    let n = 0;
    let anomaly = false;
    for (let s = t; s < t + step && s <= toSec; s += sub) {
      const r = sample(sensor, metric, s);
      sum += r.v;
      n++;
      anomaly = anomaly || r.anomaly;
    }
    points.push({ t: t * 1000, v: round(sum / n, metric.decimals), anomaly });
  }
  return { step, points };
}

/** anomaly windows (generated + injected) that overlap a time range */
function events({ sensors = SENSORS, metrics = Object.values(METRICS), fromMs, toMs, nowMs = Date.now() }) {
  const fromSec = Math.floor(fromMs / 1000);
  const toSec = Math.floor(Math.min(toMs, nowMs) / 1000);
  const found = [];
  for (const sensor of sensors) {
    for (const metric of metrics) {
      for (let b = Math.floor(fromSec / EVENT_BLOCK_SEC); b <= Math.floor(toSec / EVENT_BLOCK_SEC); b++) {
        const ev = blockEvent(sensor, metric, b);
        if (ev && ev.end >= fromSec && ev.start <= toSec) {
          found.push(ev);
        }
      }
    }
  }
  for (const ev of injected) {
    const sensorOk = sensors.some((s) => s.id === ev.sensor);
    const metricOk = metrics.some((m) => m.id === ev.metric);
    if (sensorOk && metricOk && ev.end >= fromSec && ev.start <= toSec) {
      found.push(ev);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** adds a manual anomaly starting now, used to demo the live detection */
function inject({ sensor, metric, durationSec = 45, magnitude, nowMs = Date.now() }) {
  const start = Math.floor(nowMs / 1000);
  const ev = {
    id: `${sensor.id}:${metric.id}:manual-${start}`,
    sensor: sensor.id,
    metric: metric.id,
    kind: 'spike',
    start,
    end: start + Math.max(5, Math.min(600, durationSec)),
    magnitude: Number.isFinite(magnitude) ? magnitude : metric.anomaly,
    source: 'injected',
  };
  injected.push(ev);
  // forget very old ones so the list can not grow forever
  while (injected.length > 200) {
    injected.shift();
  }
  return ev;
}

function clearInjected() {
  injected.length = 0;
}

module.exports = {
  SENSORS,
  METRICS,
  getSensor,
  sample,
  readings,
  events,
  inject,
  clearInjected,
  // exported for the unit tests
  _internal: { rand, valueNoise, bump, localHour, isWeekend, blockEvent, EVENT_BLOCK_SEC },
};
