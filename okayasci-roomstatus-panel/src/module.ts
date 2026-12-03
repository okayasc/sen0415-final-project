import { FieldColorModeId, FieldConfigProperty, PanelPlugin } from '@grafana/data';
import { RoomStatusPanel } from './components/RoomStatusPanel';
import { DEFAULT_OPTIONS, RoomOptions } from './types';

export const plugin = new PanelPlugin<RoomOptions>(RoomStatusPanel)
  .useFieldConfig({
    // the card colour follows the standard thresholds of the field
    standardOptions: {
      [FieldConfigProperty.Color]: {
        settings: { byValueSupport: true, bySeriesSupport: false, preferThresholdsMode: true },
        defaultValue: { mode: FieldColorModeId.Thresholds },
      },
    },
    disableStandardOptions: [FieldConfigProperty.NoValue, FieldConfigProperty.Links],
  })
  .setPanelOptions((builder) => {
    return builder
      .addTextInput({
        path: 'variableName',
        name: 'Dashboard variable',
        description: 'Clicking a card writes the room into this variable, so the other panels follow. Leave empty to disable.',
        defaultValue: DEFAULT_OPTIONS.variableName,
        settings: { placeholder: 'sensor' },
      })
      .addTextInput({
        path: 'labelName',
        name: 'Series label',
        description: 'Label of the series that holds the value for the variable',
        defaultValue: DEFAULT_OPTIONS.labelName,
        showIf: (o) => Boolean(o.variableName),
      })
      .addBooleanSwitch({
        path: 'showSparkline',
        name: 'Sparkline',
        description: 'Small history line on every card',
        defaultValue: DEFAULT_OPTIONS.showSparkline,
      })
      .addBooleanSwitch({
        path: 'showRange',
        name: 'Min / max',
        defaultValue: DEFAULT_OPTIONS.showRange,
      })
      .addSliderInput({
        path: 'minCardWidth',
        name: 'Minimum card width',
        description: 'Cards wrap to more rows when the panel gets narrower',
        defaultValue: DEFAULT_OPTIONS.minCardWidth,
        settings: { min: 120, max: 320, step: 10 },
      });
  });
