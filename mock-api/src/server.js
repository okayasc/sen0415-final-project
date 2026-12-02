'use strict';

const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const gen = require('./generator');

const VERSION = require('../package.json').version;
const MIN_LIVE_INTERVAL_MS = 250;
const MAX_RANGE_MS = 90 * 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireSensor(id) {
  const sensor = gen.getSensor(String(id || ''));
  if (!sensor) {
    throw new HttpError(404, `unknown sensor "${id}"`);
  }
  return sensor;
}

function requireMetric(id) {
  const metric = gen.METRICS[String(id || '')];
  if (!metric) {
    throw new HttpError(404, `unknown metric "${id}"`);
  }
  return metric;
}

/** from/to are epoch milliseconds; defaults to the last hour */
function parseRange(query) {
  const now = Date.now();
  const to = query.to === undefined ? now : Number(query.to);
  const from = query.from === undefined ? to - 60 * 60 * 1000 : Number(query.from);
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    throw new HttpError(400, 'from and to must be epoch milliseconds');
  }
  if (from >= to) {
    throw new HttpError(400, 'from must be before to');
  }
  if (to - from > MAX_RANGE_MS) {
    throw new HttpError(400, 'time range is limited to 90 days');
  }
  return { from, to };
}

function parseStep(query) {
  if (query.step === undefined) {
    return 60;
  }
  const step = Number(query.step);
  if (!Number.isFinite(step) || step < 1) {
    throw new HttpError(400, 'step must be a number of seconds (>= 1)');
  }
  return step;
}

/** optional number in a JSON body: missing is fine, present but not a number is the caller's mistake */
function optionalNumber(body, name) {
  const value = body[name];
  if (value === undefined || value === null) {
    return undefined;
  }
  const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(number)) {
    throw new HttpError(400, `${name} must be a number`);
  }
  return number;
}

function publicSensor(sensor) {
  return {
    id: sensor.id,
    name: sensor.name,
    building: sensor.building,
    floor: sensor.floor,
    metrics: Object.keys(gen.METRICS),
  };
}

function publicMetric(metric) {
  return { id: metric.id, name: metric.name, unit: metric.unit, decimals: metric.decimals };
}

function publicEvent(ev) {
  return {
    id: ev.id,
    sensor: ev.sensor,
    metric: ev.metric,
    kind: ev.kind,
    source: ev.source,
    start: ev.start * 1000,
    end: ev.end * 1000,
  };
}

function createApp({ apiKey = '' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '10kb' }));

  // health is open on purpose, docker / Grafana "Save & test" can call it without a key
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', version: VERSION, uptime: Math.round(process.uptime()), sensors: gen.SENSORS.length });
  });

  app.use('/api', (req, res, next) => {
    if (apiKey && req.get('x-api-key') !== apiKey) {
      return next(new HttpError(401, 'missing or wrong X-API-Key header'));
    }
    next();
  });

  app.get('/api/sensors', (req, res) => {
    res.json(gen.SENSORS.map(publicSensor));
  });

  app.get('/api/metrics', (req, res) => {
    res.json(Object.values(gen.METRICS).map(publicMetric));
  });

  app.get('/api/readings', (req, res) => {
    const sensor = requireSensor(req.query.sensor);
    const metric = requireMetric(req.query.metric);
    const { from, to } = parseRange(req.query);
    const { step, points } = gen.readings({ sensor, metric, fromMs: from, toMs: to, stepSec: parseStep(req.query) });
    res.json({ sensor: publicSensor(sensor), metric: publicMetric(metric), from, to, step, points });
  });

  // same data as /api/readings, as a CSV file (time,value,anomaly)
  app.get('/api/export.csv', (req, res) => {
    const sensor = requireSensor(req.query.sensor);
    const metric = requireMetric(req.query.metric);
    const { from, to } = parseRange(req.query);
    const { points } = gen.readings({ sensor, metric, fromMs: from, toMs: to, stepSec: parseStep(req.query) });
    const lines = ['time,value,anomaly'];
    for (const p of points) {
      lines.push(`${new Date(p.t).toISOString()},${p.v},${p.anomaly ? 1 : 0}`);
    }
    res.type('text/csv').set('Content-Disposition', `inline; filename="${sensor.id}-${metric.id}.csv"`);
    res.send(lines.join('\n') + '\n');
  });

  // latest value of every metric, one row per sensor/metric (handy for tables)
  app.get('/api/latest', (req, res) => {
    const sensors = req.query.sensor ? [requireSensor(req.query.sensor)] : gen.SENSORS;
    const tSec = Math.floor(Date.now() / 1000);
    const rows = [];
    for (const sensor of sensors) {
      for (const metric of Object.values(gen.METRICS)) {
        const r = gen.sample(sensor, metric, tSec);
        rows.push({
          sensor: sensor.id,
          sensorName: sensor.name,
          building: sensor.building,
          metric: metric.id,
          unit: metric.unit,
          t: tSec * 1000,
          v: r.v,
          anomaly: r.anomaly,
        });
      }
    }
    res.json(rows);
  });

  app.get('/api/events', (req, res) => {
    const { from, to } = parseRange(req.query);
    const sensors = req.query.sensor ? [requireSensor(req.query.sensor)] : undefined;
    const metrics = req.query.metric ? [requireMetric(req.query.metric)] : undefined;
    res.json(gen.events({ sensors, metrics, fromMs: from, toMs: to }).map(publicEvent));
  });

  // demo helper: start an artificial spike right now
  app.post('/api/inject', (req, res) => {
    const body = req.body || {};
    const sensor = requireSensor(body.sensor);
    const metric = requireMetric(body.metric);
    const durationSec = optionalNumber(body, 'durationSec');
    if (durationSec !== undefined && durationSec <= 0) {
      throw new HttpError(400, 'durationSec must be greater than 0');
    }
    const ev = gen.inject({ sensor, metric, durationSec, magnitude: optionalNumber(body, 'magnitude') });
    res.status(201).json(publicEvent(ev));
  });

  app.use('/api', (req, res, next) => next(new HttpError(404, `no such endpoint: ${req.method} ${req.path}`)));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) {
      console.error(err);
    }
    res.status(status).json({ error: status >= 500 ? 'internal server error' : err.message });
  });

  return app;
}

/**
 * WebSocket endpoint: ws://host/live?sensor=lab-a201&metric=co2&interval=1000
 * The server pushes one {type:"reading"} message per interval.
 */
function attachLive(server) {
  const wss = new WebSocketServer({ server, path: '/live' });

  wss.on('connection', (socket, req) => {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const sensor = gen.getSensor(params.get('sensor') || '');
    const metric = gen.METRICS[params.get('metric') || ''];
    if (!sensor || !metric) {
      socket.send(JSON.stringify({ type: 'error', message: 'unknown sensor or metric' }));
      socket.close(1008, 'unknown sensor or metric');
      return;
    }
    const interval = Math.max(MIN_LIVE_INTERVAL_MS, Number(params.get('interval')) || 1000);

    const push = () => {
      const now = Date.now();
      const r = gen.sample(sensor, metric, Math.floor(now / 1000));
      socket.send(
        JSON.stringify({ type: 'reading', sensor: sensor.id, metric: metric.id, t: now, v: r.v, anomaly: r.anomaly })
      );
    };

    socket.send(JSON.stringify({ type: 'hello', sensor: sensor.id, metric: metric.id, unit: metric.unit, interval }));
    push();
    const timer = setInterval(push, interval);

    socket.isAlive = true;
    socket.on('pong', () => (socket.isAlive = true));
    socket.on('close', () => clearInterval(timer));
    socket.on('error', () => clearInterval(timer));
  });

  // drop clients that silently disappeared (closed laptop, lost wifi...)
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

function start({ port = 4000, apiKey = '' } = {}) {
  const server = http.createServer(createApp({ apiKey }));
  const wss = attachLive(server);
  return new Promise((resolve) => {
    server.listen(port, () => resolve({ server, wss, port: server.address().port }));
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 4000;
  const apiKey = process.env.API_KEY || '';
  start({ port, apiKey }).then(() => {
    console.log(`campus sensor mock api listening on :${port} (api key ${apiKey ? 'required' : 'disabled'})`);
  });
}

module.exports = { createApp, attachLive, start };
