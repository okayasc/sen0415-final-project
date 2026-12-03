// Writes the readings of every room from the mock campus API as one CSV file,
// so Superset can chart the same data that Grafana shows.
//
//   node superset/export-campus-readings.mjs > campus_readings.csv
//
// Optional: CAMPUS_API, CAMPUS_API_KEY, HOURS (default 24), STEP in seconds (default 900)

const API = process.env.CAMPUS_API ?? 'http://localhost:4000';
const KEY = process.env.CAMPUS_API_KEY ?? 'campus-demo-key';
const HOURS = Number(process.env.HOURS ?? 24);
const STEP = Number(process.env.STEP ?? 900);

async function get(path) {
  const res = await fetch(API + path, { headers: { 'X-API-Key': KEY } });
  if (!res.ok) {
    throw new Error(`${path}: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

const quote = (text) => `"${String(text).replaceAll('"', '""')}"`;

const to = Date.now();
const from = to - HOURS * 60 * 60 * 1000;
const [sensors, metrics] = await Promise.all([get('/api/sensors'), get('/api/metrics')]);

const lines = ['time,room,building,metric,unit,value,anomaly'];
for (const sensor of sensors) {
  for (const metric of metrics) {
    const { points } = await get(`/api/readings?sensor=${sensor.id}&metric=${metric.id}&from=${from}&to=${to}&step=${STEP}`);
    for (const p of points) {
      lines.push(
        [new Date(p.t).toISOString(), quote(sensor.name), quote(sensor.building), metric.id, metric.unit, p.v, p.anomaly ? 1 : 0].join(',')
      );
    }
  }
}
process.stdout.write(lines.join('\n') + '\n');
