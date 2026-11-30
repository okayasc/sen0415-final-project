# Campus Sensors (Grafana data source plugin)

Reads the campus sensor API: REST (JSON or CSV) for history, WebSocket for live data. Part of my SEN0415 final project,
see the [main README](../README.md) and [src/README.md](src/README.md).

```bash
npm install
npm run dev          # watch build into dist/
npm run build
npm run test:ci
npm run typecheck
npm run lint
```

| File | |
| --- | --- |
| `src/datasource.ts` | query routing, template variables, annotations, *Save & test* |
| `src/api.ts` | typed REST client (through the Grafana proxy) and error messages |
| `src/frames.ts` | API responses / CSV → Grafana data frames |
| `src/live.ts` | WebSocket stream with reconnect |
| `src/components` | query editor and settings page |
| `src/plugin.json` | proxy route that adds the `X-API-Key` header on the server side |

It is a frontend-only data source, the API it talks to is in [`../mock-api`](../mock-api).

Developed by Okay Aşcı (1900004115).
