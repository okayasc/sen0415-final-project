# superset-plugin-chart-hello-world

Superset chart plugin of my SEN0415 final project. It was generated with `yo @superset-ui/superset` as described in
the assignment sheet (that is where the package name comes from) and then changed into a small ranking chart: one
horizontal bar per row of the query result, sorted by the first metric. In Superset's chart list it appears under my
name, **Okay Aşcı**.

It lives inside the Superset repo at `superset-frontend/packages/superset-plugin-chart-hello-world` and is registered
in `superset-frontend/src/visualizations/presets/MainPreset.js`:

```js
import { SupersetPluginChartHelloWorld } from 'superset-plugin-chart-hello-world';
// ...
new SupersetPluginChartHelloWorld().configure({ key: 'ext-hello-world' }),
```

Build and test (inside the `superset_node` container):

```bash
cd /app/superset-frontend/packages/superset-plugin-chart-hello-world
npm run build     # babel (lib + esm), type declarations, then the tests
npm test
```

| File | |
| --- | --- |
| `src/plugin/index.ts` | chart metadata (the display name) |
| `src/plugin/controlPanel.ts` | controls: columns, metrics, filters, row limit, header text, bold, font size, show values |
| `src/plugin/transformProps.ts` | query result + controls → props of the component |
| `src/ranking.ts` | rows → sorted bars |
| `src/SupersetPluginChartHelloWorld.tsx` | the chart |

The steps and the patch for the Superset repo are in the [main README](../../README.md#superset-chart-plugin).

Developed by Okay Aşcı (1900004115).
