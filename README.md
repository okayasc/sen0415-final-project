# Campus Sensors: Grafana plugins for campus room monitoring

**SEN0415 Advanced Web Programming, Final Project**
**Okay Aşcı · 1900004115** · individual project (no group)

Work in progress. The idea is a small monitoring setup for rooms on a campus (a lab, an amphitheatre, the library,
the cafeteria and the server room), built as Grafana plugins.

What is in the repository so far:

| Part | What it is |
| --- | --- |
| `mock-api` | A Node.js server that simulates the room sensors (temperature, humidity, CO2, noise) over REST and WebSocket. |
| `okayasci-campussensors-datasource` | **Data source plugin.** Reads the API (JSON or CSV), has a query editor with several parameters, returns time series or tables, streams live data over WebSocket. |
| `provisioning/` | Adds the data source to Grafana automatically. |

Still to come: the panel plugin(s), a ready dashboard and the documentation with screenshots.

## Running it

Requirements: Docker Desktop, and Node 24 to build the plugin.

```bash
# once, after cloning
(cd okayasci-campussensors-datasource && npm install && npm run build)

docker compose up --build
```

Then open <http://localhost:3000>. There is no login (anonymous admin, development only). The **Campus Sensors** data
source is already configured: open *Explore*, or add a built-in Time series panel to a dashboard, and pick a sensor
and a metric in the query editor.

| Container | Port | |
| --- | --- | --- |
| `campus-grafana` | 3000 | Grafana 13.2.4 with the plugin mounted from its `dist/` folder |
| `campus-mock-api` | 4000 | REST API for the Grafana server, WebSocket for the browser |

## Mock API

`mock-api` · Node.js, Express, `ws`

| Endpoint | |
| --- | --- |
| `GET /api/health` | public, used by docker and *Save & test* |
| `GET /api/sensors`, `GET /api/metrics` | catalogue |
| `GET /api/readings?sensor&metric&from&to&step` | aggregated readings with an `anomaly` flag per point |
| `GET /api/export.csv?…` | the same as CSV |
| `GET /api/latest[?sensor]` | current value of every metric |
| `GET /api/events?from&to[&sensor][&metric]` | anomaly windows |
| `POST /api/inject` | starts an artificial spike now (for demos) |
| `WS /live?sensor&metric&interval` | pushes one reading per interval |

All endpoints except health need the `X-API-Key` header when `API_KEY` is set.

The data is not random: every value is a pure function of (sensor, metric, second), so a refresh or a zoom never
changes the past, and the WebSocket stream continues exactly where the REST history ends. The generator also places
anomalies (spikes, drops, a "stuck" sensor) and knows where it put them, which will be useful later for the panel.

```bash
cd mock-api
npm install
npm test
npm start      # http://localhost:4000/api/health
```

## Campus Sensors data source

`okayasci-campussensors-datasource` · type `datasource` (frontend only)

| Query editor parameter | Values |
| --- | --- |
| Query | Readings / Latest values / Anomaly events |
| Sensor | list loaded from the API, or a dashboard variable |
| Metric | temperature, humidity, co2, noise |
| Resolution | Auto, 10s, 1m, 5m, 15m, 1h |
| Source | JSON / CSV |
| Format | Time series / Table |
| Live | keeps the series updated over WebSocket |
| Anomaly labels | adds the ground-truth flag of the simulator as a hidden field |

REST calls go through Grafana's data source proxy (a `routes` entry in `plugin.json`), which adds the `X-API-Key`
header on the server side, so the key never reaches the browser. The WebSocket has to be opened by the browser, which
is why it has its own URL in the settings page.

More in [okayasci-campussensors-datasource/README.md](okayasci-campussensors-datasource/README.md).

```bash
cd okayasci-campussensors-datasource
npm run test:ci
npm run typecheck && npm run lint
```
