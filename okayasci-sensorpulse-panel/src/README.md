# Sensor Pulse

Time series panel with anomaly detection that runs in the browser.

- Draws every numeric series of the query as a line, area or points (custom SVG, no chart library)
- Hover for a tooltip, click to pin it, drag to zoom the dashboard time range, click a legend item to hide a series
  (Ctrl+click shows only that one)
- **AI anomaly detection:** a small autoencoder (TensorFlow.js) is trained on the data the panel receives and marks the
  points it can not reconstruct. A rolling z-score can run next to it as a baseline
- Every detected event is explained in one sentence (when, how far from the level before, which detector)
- If the query returns a boolean `anomaly` field with known anomalies, both detectors are scored against it (F1)
- Works with live (streaming) queries: the model is retrained once a minute, new points are only scored
- Adapts to the panel size: legend, values and the AI bar are dropped step by step when the panel gets small

Developed by Okay Aşcı (1900004115) for SEN0415 Advanced Web Programming, İstanbul Kültür University.
