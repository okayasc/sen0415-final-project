# Campus Sensors: Grafana plugins for campus room monitoring

**SEN0415 Advanced Web Programming, Final Project**
**Okay Aşcı · 1900004115** · individual project (no group)

Work in progress. The idea is a small monitoring setup for rooms on a campus (a lab, an amphitheatre, the library,
the cafeteria and the server room), built as Grafana plugins.

What is in the repository so far:

| Part | What it is |
| --- | --- |
| `okayasci-sensorpulse-panel` | **Panel plugin.** Time series panel drawn in SVG, with hover / click / drag interactions and an anomaly detector (TensorFlow.js autoencoder) that is trained in the browser on the data Grafana gives to the panel. |
| `okayasci-roomstatus-panel` | **Second panel plugin.** One status card per room; clicking a card switches the whole dashboard to that room. |
| `okayasci-campussensors-datasource` | **Data source plugin.** Reads the API (JSON or CSV), has a query editor with several parameters, returns time series or tables, streams live data over WebSocket. |
| `mock-api` | A Node.js server that simulates the room sensors (temperature, humidity, CO2, noise) over REST and WebSocket. |
| `provisioning/` | Data source + a ready dashboard (`campus-overview.json`), loaded automatically. |
| `superset/` | **Superset chart plugin**, generated with the steps of the assignment sheet and then turned into a small ranking chart. |

Every plugin shows my name in its UI: the footer of both panels, the query editor and the settings page of the data
source, and the Superset chart (which is also *named* after me in the chart type list).

Still to come: screenshots and the demo video.

## Running it

Requirements: Docker Desktop, and Node (22 or newer) to build the plugins.

```bash
# once, after cloning: build the plugins
for p in okayasci-*; do (cd "$p" && npm install && npm run build); done

docker compose up --build
```

Then open <http://localhost:3000>. There is no login (anonymous admin, development only) and the
**Campus Sensors Overview** dashboard is the home page.

| Container | Port | |
| --- | --- | --- |
| `campus-grafana` | 3000 | Grafana 13.2.4 with the three plugins mounted from their `dist/` folders |
| `campus-mock-api` | 4000 | REST API for the Grafana server, WebSocket for the browser |

Things to try once it runs:

- click a room card at the top: every panel follows
- hover the big chart, click a red chip under it, press **Zoom**
- drag over a chart to zoom the dashboard time range
- inject an anomaly and watch the live panel react within a few seconds:

  ```bash
  curl -X POST http://localhost:4000/api/inject -H "Content-Type: application/json" \
    -H "X-API-Key: campus-demo-key" -d '{"sensor":"lab-a201","metric":"co2","durationSec":40}'
  ```

The dashboard has six panels: the room cards, the Sensor Pulse panel three times (history with anomaly detection,
live stream over WebSocket, two metrics from the CSV source) and two built-in Grafana panels (Table and Time series)
on the same data source.

## Sensor Pulse panel

`okayasci-sensorpulse-panel` · type `panel`

The chart is my own SVG (scales, ticks, paths are in `src/chart/`), not a chart library and not Grafana's built-in
time series component. I wanted to control exactly what is drawn on top of the data (bands, markers, the label strip).

**Real data from the query.** Every numeric field of a frame that has a time field becomes a series
(`src/data/series.ts`). Names, units, decimals, colours, min/max and thresholds come from Grafana's field config.
Series with different units (°C and ppm) get separate y scales.

**Panel options:** header text, draw style (line / area / points), line width, fill opacity, points, thresholds,
legend and legend values, and a second group for the AI part (on/off, detector, sensitivity, window size, training
epochs, anomaly colour, ground-truth field).

**Interactivity**

- *hover*: crosshair that snaps to the nearest point, tooltip with the value of every series and what the detectors
  say about that point
- *click*: pins the tooltip; click again to release it
- *click on a red band or on a chip* in the AI bar: selects that event and explains it in a sentence, with a **Zoom** button
- *drag*: zooms the dashboard time range to the selection
- *legend*: click an entry to hide / show its series, Ctrl+click (or Shift+click) to show only that one

**Responsive.** The panel decides what fits from the `width` and `height` Grafana gives it: on a small panel the
legend goes first, then the AI bar, and the footer shortens step by step. The chart and my name always stay.

**Live data.** When the query is streaming, the panel shows a LIVE badge and the time axis follows the newest point.

### AI: anomaly detection in the browser

Everything in `okayasci-sensorpulse-panel/src/ai/` runs in the dashboard's JavaScript, on the data the panel receives.
Nothing leaves the browser.

- **Autoencoder** (`autoencoder.ts`, TensorFlow.js): sliding windows of the series go through a network with a narrow
  bottleneck. It learns the usual shapes, so an unusual window comes out badly reconstructed.
- **Decision** (`detect.ts`): a robust threshold on the reconstruction error, then three steps that clean the result
  up (confirm, localise, bridge).
- **Baseline** (`baseline.ts`): a rolling robust z-score with the same sensitivity setting, to compare against.
- **Explanation** (`insights.ts`): every event becomes a sentence: when, the peak value, how far that is from the level
  before, and whether the other detector agrees.
- **Self-evaluation** (`evaluate.ts`): when the query returns a field with known anomalies (the data source can add the
  simulator's labels), the panel scores both detectors against it and shows the F1 values.

`npm run experiment` in the panel folder runs the same detector code on data from the mock API's generator and prints
a comparison table. The results and what I take from them will be written up here.

## Room Status panel

`okayasci-roomstatus-panel` · type `panel`

A second, much smaller panel: one card per series with the latest value, a trend arrow, a sparkline and min / max. The
card colour follows the standard thresholds. Clicking a card writes the `sensor` label of that series into the
dashboard variable `$sensor`, so the cards work as a room switch for the dashboard. The variable name and the label
are panel options. The grid wraps to more rows on narrow panels, hides the sparkline and the range when the cards
become small, and scrolls when the rows do not fit.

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

All REST endpoints except health need the `X-API-Key` header when `API_KEY` is set. The WebSocket is not protected by
the key: a browser can not send custom headers when it opens a WebSocket, and putting the key into the URL would hand
it to the browser, which the proxy route of the data source is there to avoid. `POST /api/inject` answers 400 when
`durationSec` or `magnitude` is not a number.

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

## Superset chart plugin

`superset/superset-plugin-chart-hello-world`

I followed the steps of the assignment sheet on the `4.1` branch (the plugin folder and the key `ext-hello-world` are
the ones from the sheet, the display name of the chart is my name):

```bash
git clone https://github.com/apache/superset.git -b 4.1
# docker-compose.yml: ":rw" on the superset volumes + "./root:/root:rw"
docker compose up
# then, in a shell of the superset_node container:
npm i -g yo
cd /app/superset-frontend/packages/generator-superset && npm i && npm link
mkdir /app/superset-frontend/packages/superset-plugin-chart-hello-world
cd /app/superset-frontend/packages/superset-plugin-chart-hello-world
chmod -R 777 . /root/ /app/superset-frontend/node_modules/
yo @superset-ui/superset
cd /app/superset-frontend && npm i && npm i -S ./packages/superset-plugin-chart-hello-world
# package.json, MainPreset.js and src/plugin/index.ts as in the sheet, then:
cd packages/superset-plugin-chart-hello-world && npm run build
```

- `superset/superset-changes.patch` is the `git diff` of the three files changed in the Superset repo
  (`docker-compose.yml`, `superset-frontend/package.json`, `MainPreset.js`).
- `superset/docker-compose.override.yml` makes the Python containers use the published `apache/superset:4.1.4-dev`
  image instead of building it locally. The source folders are still bind-mounted and the frontend is built by
  `superset_node`, so plugin development works as described in the sheet.

After it worked as "hello world" the chart became a small **ranking chart**: one horizontal bar per row of the query
result, sorted by the first metric, with header text / bold / font size / show values as controls and
"Developed by Okay Aşcı" in the footer. `npm test` in the plugin folder (inside the Superset repo) runs its 9 unit
tests.

### The same rooms in Superset

To keep the two halves of the project about the same thing, the Superset chart ranks the campus rooms and not one of
Superset's example data sets. The readings are exported from the mock API and loaded into Superset's `examples`
database (the mock API and the Superset containers have to be running):

```bash
node superset/export-campus-readings.mjs > campus_readings.csv      # 24 h, all rooms and metrics, 15 min steps
docker cp campus_readings.csv superset_db:/tmp/campus_readings.csv
docker cp superset/campus_readings.sql superset_db:/tmp/campus_readings.sql
docker exec superset_db psql -U examples -d examples -f /tmp/campus_readings.sql
```

Then in Superset: *Datasets → + Dataset* → database `examples`, schema `public`, table `campus_readings`, and a chart
on it with the chart type **Okay Aşcı**: column `room`, metric `AVG(value)`, filter `metric = 'co2'`. The result is
the average CO₂ of every room over the last 24 hours, the amphitheatre first and the server room last.

The table has to be created by the `examples` user (as above); created by another database user, Superset answers
"permission denied for table campus_readings".
