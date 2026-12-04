# Sensor Pulse (Grafana panel plugin)

Time series panel with in-browser AI anomaly detection. Part of my SEN0415 final project, see the
[main README](../README.md) for the whole picture and [src/README.md](src/README.md) for the feature list that Grafana
shows on the plugin page.

```bash
npm install
npm run dev          # watch build into dist/
npm run build        # production build
npm run test:ci      # unit tests (Jest)
npm run experiment   # autoencoder vs. z-score on simulated data, prints a markdown table (takes five to ten minutes)
npm run typecheck
npm run lint
```

| Folder | |
| --- | --- |
| `src/components` | the panel, the SVG chart, legend, tooltip and the AI bar |
| `src/chart` | scales, ticks and SVG paths |
| `src/data` | data frames → chart series |
| `src/ai` | preprocessing, autoencoder (TensorFlow.js), z-score baseline, thresholds, evaluation, explanations |
| `src/hooks` | `useAnomalyDetection`: runs the detectors when data or options change |
| `experiments` | the offline comparison of the two detectors |

Developed by Okay Aşcı (1900004115).
