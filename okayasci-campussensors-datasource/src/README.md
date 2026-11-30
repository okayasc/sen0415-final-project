# Campus Sensors

Data source for the campus sensor API (temperature, humidity, CO₂ and noise of five rooms).

- **Readings** of a sensor over the dashboard time range, as JSON (`/api/readings`) or from the CSV export (`/api/export.csv`)
- **Latest values** of all sensors as a table
- **Anomaly events** as a table, also usable as dashboard annotations
- **Live mode:** after the first load new readings are pushed over WebSocket
- Query options: sensor, metric, resolution, source, format, live, anomaly labels
- Dashboard variables: `sensors`, `sensors(<building>)`, `buildings`, `metrics`
- REST calls go through the Grafana data source proxy, the API key is stored encrypted and never reaches the browser
- Clear error messages for an unreachable API, a wrong key, an unknown sensor and a lost live connection

## Configuration

| Field         | Example                | Used by                              |
| ------------- | ---------------------- | ------------------------------------ |
| API URL       | `http://mock-api:4000` | Grafana server (data source proxy)   |
| WebSocket URL | `ws://localhost:4000`  | browser (live queries)               |
| API key       | `campus-demo-key`      | Grafana server, sent as `X-API-Key`  |

Developed by Okay Aşcı (1900004115) for SEN0415 Advanced Web Programming, İstanbul Kültür University.
