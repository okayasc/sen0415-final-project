# Campus Sensors: Grafana plugins for campus room monitoring

**SEN0415 Advanced Web Programming, Final Project**
**Okay Aşcı · 1900004115** · individual project (no group)

A small monitoring setup for rooms on a campus (a lab, an amphitheatre, the library, the cafeteria and the server
room), built as Grafana plugins, plus a Superset chart plugin on the same data. I chose the Grafana track and did the
Superset track on top of it.

![Dashboard](docs/screenshots/01-grafana-dashboard.png)

- Demo video (1:26): <https://youtu.be/1oEBJJxw7Lo> (YouTube) · the same file: [docs/demo-video.webm](docs/demo-video.webm)
- Repository: <https://github.com/okayasc/sen0415-final-project>

What is in the repository:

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

## Contents

1. [Running it](#running-it)
2. [Sensor Pulse panel](#sensor-pulse-panel) and its [AI part](#ai-anomaly-detection-in-the-browser)
3. [Room Status panel](#room-status-panel)
4. [Mock API](#mock-api)
5. [Campus Sensors data source](#campus-sensors-data-source)
6. [Superset chart plugin](#superset-chart-plugin)
7. [Tests and code quality](#tests-and-code-quality)
8. [How it is built](#how-it-is-built)
9. [Bonus checklist](#bonus-checklist)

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

![Sensor Pulse with a selected anomaly and the tooltip](docs/screenshots/02-sensor-pulse-ai.png)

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

How it works, step by step:

1. **Preprocess** (`preprocess.ts`): gaps are filled and the series is scaled with median and IQR, because the data
   being scaled already contains the anomalies.
2. **Train** (`autoencoder.ts`): windows of `w` points (default 12) go through
   `dense(0.6w, tanh) → dense(2..4, tanh) → dense(0.6w, tanh) → dense(w)`. After 60% of the epochs the worst
   reconstructed windows are left out and training continues without them, so the network does not learn the anomalies
   as "normal". Shuffle and weight initialisation are seeded: the same data gives the same result after a refresh.
3. **Decide** (`detect.ts`, `threshold.ts`): a point is flagged when its error is above `median + k·σ` of the scores
   (σ from the MAD, `k` from the sensitivity slider). Flagged points are joined into events.
4. **Explain** and **evaluate** as listed above.

Making it usable inside a dashboard:

- TensorFlow.js is loaded with a dynamic `import()`, so it is a separate chunk (624 KB) next to a 47 KB `module.js`
  and is only downloaded when detection is switched on. Only the CPU backend is registered.
- Training yields to the browser between epochs and is cancelled when the panel is removed. On my machine the panels
  of the dashboard train in about half a second to a few seconds.
- Live data: a model is kept for 60 seconds and new points are only scored with it. It is dropped at once when the
  series under the same query is a different one (the room variable was switched).
- At most four series are analysed, and a series needs at least `4 × window` points.

### Does it work? An experiment

`npm run experiment` in the panel folder runs exactly the detector code of the panel on data from the mock API's
generator, for all 20 sensor/metric series, and compares the result with the generator's labels
(`experiments/evaluate.experiment.ts`). It takes five to ten minutes. Scoring is per event, not per point.

24 hours at 2-minute resolution, 96 labelled events, window size 12:

| Detector | Sensitivity | Found | False alarms | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- | --- |
| z-score baseline | 4 | 76 | 32 | 0.70 | 0.79 | 0.75 |
| z-score baseline | 6 | 78 | 45 | 0.63 | 0.81 | 0.71 |
| z-score baseline | 8 | 80 | 66 | 0.55 | 0.83 | 0.66 |
| **autoencoder** | 4 | 84 | 7 | 0.92 | 0.88 | **0.90** |
| **autoencoder** | 6 | 85 | 14 | 0.86 | 0.89 | 0.87 |
| **autoencoder** | 8 | 87 | 39 | 0.69 | 0.91 | 0.78 |

6 hours at 1-minute resolution, 30 labelled events (what the dashboard panel does):

| Detector | Sensitivity | Found | False alarms | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- | --- |
| z-score baseline | 4 | 24 | 11 | 0.69 | 0.80 | 0.74 |
| z-score baseline | 6 | 24 | 18 | 0.57 | 0.80 | 0.67 |
| **autoencoder** | 4 | 25 | 1 | 0.96 | 0.83 | **0.89** |
| **autoencoder** | 6 | 25 | 4 | 0.87 | 0.83 | 0.85 |

What the tables say:

- Both methods find roughly the same events (recall 0.8 to 0.9). The difference is in the false alarms: the z-score
  raises several times as many at the same sensitivity.
- Window size 8, 12 and 16 give F1 0.88 / 0.90 / 0.88 on the 24-hour set at sensitivity 4; on the 6-hour set 16 is
  clearly worse (0.80). The default is 12.
- The default sensitivity is 5, between the two best rows.

### Limits

- **Fast but normal changes can be flagged.** When a lecture starts or ends, CO₂ moves by several hundred ppm within
  minutes. If the visible range contains only one or two such changes, both detectors may report them. In the
  dashboard screenshot at the top the rise at 13:42 is such a case: flagged, not labelled, and the panel says so
  (`F1 vs labels AE 0.67`).
- The model only knows the visible time range. An anomaly that fills most of it becomes the "normal".
- When the range has no labelled event there is nothing to score against; the panel then shows
  "no labelled events in range" instead of an F1 value.
- The labels come from my own simulator, so the numbers say how the method behaves on this kind of data, not on real
  sensors.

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

![Query editor](docs/screenshots/03-query-editor.png)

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

![Data source settings](docs/screenshots/04-datasource-settings.png)

**Data conversion** (`src/frames.ts`): readings become time series frames with unit, decimals, display name and labels
set; "table" format returns one long table; latest values and events are tables. The events frame uses the field names
Grafana expects for annotations, so the same query works as a dashboard annotation (the orange regions in the built-in
Time series panel of the dashboard).

**Live mode over WebSocket** (`src/live.ts`): the first packet is the REST history, then the browser opens
`ws://…/live?sensor=…&metric=…` and every message appends one point to a sliding window. A dropped connection is
retried a few times with growing pauses; after the last attempt the query fails with a readable message.

**Error handling** (`src/api.ts`): unreachable API, rejected key, bad request / unknown sensor (the message of the API
is passed on), missing WebSocket URL, lost live connection, broken CSV lines. *Save & test* also checks the key,
because the health endpoint alone is public.

**Dashboard variables**: `sensors`, `metrics`.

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

![Superset: Select a visualization type](docs/screenshots/06-superset-chart-type.png)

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

![Superset: the chart on the campus data](docs/screenshots/05-superset-chart.png)

The table has to be created by the `examples` user (as above); created by another database user, Superset answers
"permission denied for table campus_readings".

## Tests and code quality

| Package | Tests | What they cover |
| --- | --- | --- |
| `mock-api` | 19 (`node --test`) | generator is deterministic and stays in range, labels match events, REST endpoints, API key, CSV, inject, WebSocket |
| data source | 62 (Jest) | frame conversion, CSV parser, every query kind, template variables, error messages, *Save & test*, WebSocket stream with a fake socket (reconnect, give up, cancel), both editors |
| Sensor Pulse | 88 (Jest) | statistics, preprocessing, thresholds, segments, baseline, evaluation, insights, a real autoencoder training run, model caching, scales / ticks / paths, and the panel itself: options, hover, pin, drag-zoom, legend, time zone, responsive layout, live mode, AI results |
| Room Status | 19 (Jest) | trend, down-sampling, grid, cards, variable click, responsive layout |
| Superset plugin | 9 (Jest) | `transformProps`, `buildQuery`, ranking rows |

`npm run typecheck` and `npm run lint` are clean in all three Grafana plugins (strict TypeScript, Grafana's ESLint
config). `.github/workflows/ci.yml` runs typecheck, lint, tests and build for the three plugins and the tests of the
mock API on each push. The Superset plugin is tested inside the Superset repo, so it is not part of the workflow.

## How it is built

1. The three Grafana plugins are scaffolded with `npx @grafana/create-plugin@latest` (v10, Grafana 13.2, React 19).
   The scaffold's sample code and per-plugin compose files are not used; one `docker-compose.yaml` at the top runs
   Grafana with all three `dist/` folders mounted.
2. The mock API came first, so there was data with a known truth to develop against.
3. Data source: REST → frames, the query editor, CSV, variables, annotations, and the WebSocket stream.
4. Sensor Pulse panel: the chart, the interactions, then the AI part (baseline → autoencoder → evaluation →
   explanations).
5. Room Status panel, the dashboard and its provisioning, then the Superset plugin and the export of the campus data.

Structure decisions:

- Logic is kept out of the React components: `src/ai`, `src/chart`, `src/data` in the panel, `rooms.ts` in Room Status
  and `api.ts`, `frames.ts`, `live.ts` in the data source are plain functions, which is why they are easy to test.
- The WebSocket code takes the function that creates the socket as an option, so the tests use a fake socket and fake
  timers.
- The detectors are the same code in the panel, in the unit tests and in the experiment.
- React's scheduler needs a `MessageChannel` in the Jest environment. The one from `worker_threads` keeps the Jest
  process alive after the last test; `jest-setup.js` of each plugin wraps it so its ports are `unref()`ed.

## Bonus checklist

The assignment says to indicate the bonuses I think I deserve:

| Category (from the bonus guide) | In this project |
| --- | --- |
| Required: plugin builds, loads, shows my name | Sensor Pulse panel (footer "Developed by Okay Aşcı"), also in the other two plugins |
| Datasource usage | the dashboard also uses built-in Table and Time series panels on my data source |
| Datasource ops | query editor with 8 parameters, JSON and CSV, time series and table output, template variables, annotations, error handling, *Save & test*, proxy route with encrypted API key |
| Datasource add | `okayasci-campussensors-datasource` is a new data source plugin |
| Panel ops | real query data, panel options + standard field options, hover / click / pin / drag-zoom / legend toggle / event selection, responsive layout, thresholds, multiple units, live mode |
| Additional panel | `okayasci-roomstatus-panel` |
| AI | autoencoder trained in the browser on the panel's data, compared with a baseline, self-evaluation against labels, explanations, experiment with results and limits |
| GitHub | public repository (link at the top) |
| Documentation | this README, a README per plugin (shown in Grafana's plugin page), screenshots, demo video |
| Good code | strict TypeScript, lint clean, logic separated from components, CI workflow |
| Superset | chart plugin following the sheet, extended to a ranking chart, on the campus data |
| WebSocket | live queries of the data source (`src/live.ts`) + `WS /live` of the mock API |
| YouTube | demo video: <https://youtu.be/1oEBJJxw7Lo> |
| Test | 197 unit tests in total (see above) |

Dashboard JSON using the plugins: `provisioning/dashboards/campus-overview.json`.
