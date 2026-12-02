import { FieldColorModeId, FieldConfigProperty, PanelPlugin } from '@grafana/data';
import { SensorPulsePanel } from './components/SensorPulsePanel';
import { DEFAULT_AI, DEFAULT_OPTIONS, PulseOptions } from './types';

const AI_CATEGORY = ['AI anomaly detection'];

export const plugin = new PanelPlugin<PulseOptions>(SensorPulsePanel)
  .useFieldConfig({
    // unit, min/max, decimals, thresholds and series colours come from Grafana's standard options
    standardOptions: {
      [FieldConfigProperty.Color]: {
        settings: { byValueSupport: false, bySeriesSupport: true, preferThresholdsMode: false },
        defaultValue: { mode: FieldColorModeId.PaletteClassic },
      },
    },
    disableStandardOptions: [FieldConfigProperty.NoValue, FieldConfigProperty.Mappings, FieldConfigProperty.Links],
  })
  .setPanelOptions((builder) => {
    return builder
      .addTextInput({
        path: 'title',
        name: 'Header text',
        description: 'Shown above the chart. Leave empty to hide it.',
        defaultValue: DEFAULT_OPTIONS.title,
        settings: { placeholder: 'e.g. Lab A-201 air quality' },
      })
      .addRadio({
        path: 'drawStyle',
        name: 'Draw style',
        defaultValue: DEFAULT_OPTIONS.drawStyle,
        settings: {
          options: [
            { value: 'line', label: 'Line' },
            { value: 'area', label: 'Area' },
            { value: 'points', label: 'Points' },
          ],
        },
      })
      .addSliderInput({
        path: 'lineWidth',
        name: 'Line width',
        defaultValue: DEFAULT_OPTIONS.lineWidth,
        settings: { min: 1, max: 6, step: 1 },
        showIf: (o) => o.drawStyle !== 'points',
      })
      .addSliderInput({
        path: 'fillOpacity',
        name: 'Fill opacity',
        defaultValue: DEFAULT_OPTIONS.fillOpacity,
        settings: { min: 0, max: 80, step: 5 },
        showIf: (o) => o.drawStyle === 'area',
      })
      .addBooleanSwitch({
        path: 'showPoints',
        name: 'Show points',
        description: 'Draw a dot on every data point',
        defaultValue: DEFAULT_OPTIONS.showPoints,
        showIf: (o) => o.drawStyle !== 'points',
      })
      .addBooleanSwitch({
        path: 'showThresholds',
        name: 'Show thresholds',
        description: 'Draw the threshold steps of the first series as horizontal lines',
        defaultValue: DEFAULT_OPTIONS.showThresholds,
      })
      .addBooleanSwitch({
        path: 'showLegend',
        name: 'Show legend',
        description: 'Click a legend item to hide or show its series, Ctrl+click to show only that one',
        defaultValue: DEFAULT_OPTIONS.showLegend,
      })
      .addBooleanSwitch({
        path: 'showStats',
        name: 'Legend values',
        description: 'Last / min / max next to every series',
        defaultValue: DEFAULT_OPTIONS.showStats,
        showIf: (o) => o.showLegend,
      })
      .addBooleanSwitch({
        path: 'showStudentNo',
        name: 'Student number in footer',
        defaultValue: DEFAULT_OPTIONS.showStudentNo,
      })
      .addBooleanSwitch({
        path: 'ai.enabled',
        name: 'Detect anomalies',
        description: 'Runs in the browser on the data of this panel, nothing is sent anywhere',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.enabled,
      })
      .addRadio({
        path: 'ai.detector',
        name: 'Detector',
        description: 'Autoencoder: neural network trained on this series. Z-score: classical rolling statistics. Both: compare them.',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.detector,
        settings: {
          options: [
            { value: 'autoencoder', label: 'Autoencoder' },
            { value: 'zscore', label: 'Z-score' },
            { value: 'both', label: 'Both' },
          ],
        },
        showIf: (o) => o.ai?.enabled,
      })
      .addSliderInput({
        path: 'ai.sensitivity',
        name: 'Sensitivity',
        description: 'Higher flags more points (and more false alarms)',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.sensitivity,
        settings: { min: 1, max: 10, step: 1 },
        showIf: (o) => o.ai?.enabled,
      })
      .addSliderInput({
        path: 'ai.windowSize',
        name: 'Window size',
        description: 'How many consecutive points the autoencoder looks at',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.windowSize,
        settings: { min: 6, max: 32, step: 2 },
        showIf: (o) => o.ai?.enabled && o.ai?.detector !== 'zscore',
      })
      .addSliderInput({
        path: 'ai.epochs',
        name: 'Training epochs',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.epochs,
        settings: { min: 10, max: 100, step: 10 },
        showIf: (o) => o.ai?.enabled && o.ai?.detector !== 'zscore',
      })
      .addColorPicker({
        path: 'anomalyColor',
        name: 'Anomaly colour',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_OPTIONS.anomalyColor,
        showIf: (o) => o.ai?.enabled,
      })
      .addTextInput({
        path: 'ai.labelField',
        name: 'Ground-truth field',
        description:
          'Optional. Name of a boolean field with known anomalies; when the query returns it, the detectors are scored against it.',
        category: AI_CATEGORY,
        defaultValue: DEFAULT_AI.labelField,
        showIf: (o) => o.ai?.enabled,
      });
  });
