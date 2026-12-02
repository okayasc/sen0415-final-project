'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../src/server');
const { clearInjected } = require('../src/generator');

const API_KEY = 'test-key';
let ctx;
let base;

test.before(async () => {
  ctx = await start({ port: 0, apiKey: API_KEY });
  base = `http://127.0.0.1:${ctx.port}`;
});

test.after(() => {
  clearInjected();
  ctx.wss.close();
  ctx.server.close();
});

const get = (path, headers = { 'x-api-key': API_KEY }) => fetch(base + path, { headers });

test('health works without an api key', async () => {
  const res = await get('/api/health', {});
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('other endpoints reject a wrong api key', async () => {
  const res = await get('/api/sensors', { 'x-api-key': 'nope' });
  assert.equal(res.status, 401);
});

test('sensor list', async () => {
  const sensors = await (await get('/api/sensors')).json();
  assert.equal(sensors.length, 5);
  assert.ok(sensors[0].metrics.includes('temperature'));
});

test('readings for a sensor/metric', async () => {
  const to = Date.now();
  const from = to - 30 * 60 * 1000;
  const res = await get(`/api/readings?sensor=library&metric=temperature&from=${from}&to=${to}&step=60`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.metric.unit, 'celsius');
  assert.ok(body.points.length >= 29 && body.points.length <= 31);
  assert.equal(typeof body.points[0].v, 'number');
});

test('unknown sensor gives 404 with a message', async () => {
  const res = await get('/api/readings?sensor=roof&metric=temperature');
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /unknown sensor/);
});

test('bad time range gives 400', async () => {
  const res = await get('/api/readings?sensor=library&metric=temperature&from=200&to=100');
  assert.equal(res.status, 400);
});

test('csv export has a header and one line per point', async () => {
  const to = Date.now();
  const res = await get(`/api/export.csv?sensor=library&metric=noise&from=${to - 10 * 60 * 1000}&to=${to}&step=60`);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const lines = (await res.text()).trim().split('\n');
  assert.equal(lines[0], 'time,value,anomaly');
  assert.ok(lines.length >= 10);
  assert.match(lines[1], /^\d{4}-\d\d-\d\dT[\d:.]+Z,[\d.]+,[01]$/);
});

const post = (path, body) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'x-api-key': API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

test('inject starts an event that shows up in the event list', async () => {
  const res = await post('/api/inject', { sensor: 'library', metric: 'humidity', durationSec: 30 });
  assert.equal(res.status, 201);
  const ev = await res.json();
  assert.equal(ev.source, 'injected');
  assert.equal(ev.end - ev.start, 30000);

  const now = Date.now();
  const list = await (await get(`/api/events?sensor=library&metric=humidity&from=${now - 60000}&to=${now + 60000}`)).json();
  assert.ok(list.some((e) => e.id === ev.id));
});

test('inject without a duration uses the default', async () => {
  const res = await post('/api/inject', { sensor: 'library', metric: 'humidity' });
  assert.equal(res.status, 201);
  const ev = await res.json();
  assert.equal(ev.end - ev.start, 45000);
});

test('inject rejects values that are not numbers', async () => {
  for (const body of [{ durationSec: 'long' }, { durationSec: -5 }, { magnitude: 'big' }, { magnitude: '' }]) {
    const res = await post('/api/inject', { sensor: 'library', metric: 'humidity', ...body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match((await res.json()).error, /durationSec|magnitude/);
  }
});

test('websocket pushes live readings', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/live?sensor=server-room&metric=temperature&interval=250`);
  const messages = [];
  await new Promise((resolve, reject) => {
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()));
      if (messages.length === 3) {
        resolve();
      }
    });
    ws.on('error', reject);
  });
  ws.close();
  assert.equal(messages[0].type, 'hello');
  assert.equal(messages[1].type, 'reading');
  assert.equal(messages[1].sensor, 'server-room');
  assert.ok(messages[2].t >= messages[1].t);
});

test('websocket closes on an unknown sensor', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/live?sensor=nope&metric=temperature`);
  const code = await new Promise((resolve) => ws.on('close', resolve));
  assert.equal(code, 1008);
});
