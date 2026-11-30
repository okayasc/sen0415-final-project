import React, { useEffect, useMemo, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, QueryEditorProps, SelectableValue } from '@grafana/data';
import { getTemplateSrv } from '@grafana/runtime';
import { Alert, Combobox, ComboboxOption, InlineField, InlineSwitch, RadioButtonGroup, Stack, useStyles2 } from '@grafana/ui';

import { Catalog } from '../api';
import { DataSource } from '../datasource';
import { AUTHOR, CampusOptions, CampusQuery, QueryFormat, QueryKind, QuerySource, Resolution, withDefaults } from '../types';

type Props = QueryEditorProps<DataSource, CampusQuery, CampusOptions>;

const KIND_OPTIONS: Array<SelectableValue<QueryKind>> = [
  { label: 'Readings', value: 'readings', description: 'Values of a sensor over the dashboard time range' },
  { label: 'Latest values', value: 'latest', description: 'Current value of every metric, as a table' },
  { label: 'Anomaly events', value: 'events', description: 'Anomaly windows reported by the API (also usable as annotations)' },
];

const SOURCE_OPTIONS: Array<SelectableValue<QuerySource>> = [
  { label: 'JSON', value: 'api', description: 'GET /api/readings' },
  { label: 'CSV', value: 'csv', description: 'GET /api/export.csv, parsed in the browser' },
];

const FORMAT_OPTIONS: Array<SelectableValue<QueryFormat>> = [
  { label: 'Time series', value: 'timeseries' },
  { label: 'Table', value: 'table' },
];

const RESOLUTION_OPTIONS: Array<ComboboxOption<Resolution>> = [
  { label: 'Auto', value: 'auto', description: 'Follows the panel width and time range' },
  { label: '10 seconds', value: '10s' },
  { label: '1 minute', value: '1m' },
  { label: '5 minutes', value: '5m' },
  { label: '15 minutes', value: '15m' },
  { label: '1 hour', value: '1h' },
];

const LABEL_WIDTH = 14;

export function QueryEditor({ query, onChange, onRunQuery, datasource }: Props) {
  const styles = useStyles2(getStyles);
  const q = withDefaults(query);
  const [catalog, setCatalog] = useState<Catalog>();
  const [loadError, setLoadError] = useState<string>();

  // the sensor / metric lists come from the API itself
  useEffect(() => {
    let cancelled = false;
    datasource.api
      .getCatalog()
      .then((loaded) => {
        if (!cancelled) {
          setCatalog(loaded);
          setLoadError(undefined);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setLoadError(err.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [datasource]);

  const variableOptions = useMemo<Array<ComboboxOption<string>>>(
    () =>
      getTemplateSrv()
        .getVariables()
        .map((v) => ({ label: `$${v.name}`, value: `$${v.name}`, description: 'Dashboard variable' })),
    []
  );

  const sensorOptions = useMemo<Array<ComboboxOption<string>>>(
    () => [
      ...variableOptions,
      ...(catalog?.sensors ?? []).map((s) => ({ label: s.name, value: s.id, description: s.building })),
    ],
    [catalog, variableOptions]
  );

  const metricOptions = useMemo<Array<ComboboxOption<string>>>(
    () => [...variableOptions, ...(catalog?.metrics ?? []).map((m) => ({ label: m.name, value: m.id, description: m.unit }))],
    [catalog, variableOptions]
  );

  const update = (patch: Partial<CampusQuery>) => {
    onChange({ ...q, ...patch });
    onRunQuery();
  };

  const isReadings = q.kind === 'readings';
  const liveAllowed = q.source === 'api' && q.format === 'timeseries';

  return (
    <Stack direction="column" gap={0.5}>
      {loadError && (
        <Alert severity="warning" title="Could not load the sensor list">
          {loadError}
        </Alert>
      )}

      <InlineField label="Query" labelWidth={LABEL_WIDTH}>
        <RadioButtonGroup options={KIND_OPTIONS} value={q.kind} onChange={(kind) => update({ kind })} />
      </InlineField>

      <Stack gap={0} wrap="wrap">
        <InlineField
          label="Sensor"
          labelWidth={LABEL_WIDTH}
          tooltip={isReadings ? 'Room to read. A dashboard variable also works.' : 'Leave empty for all rooms.'}
        >
          <Combobox
            id={`campus-sensor-${q.refId}`}
            width={32}
            options={sensorOptions}
            value={q.sensor || null}
            placeholder={isReadings ? 'Choose a sensor' : 'All sensors'}
            isClearable
            createCustomValue
            onChange={(option: ComboboxOption<string> | null) => update({ sensor: option?.value ?? '' })}
          />
        </InlineField>

        {q.kind !== 'latest' && (
          <InlineField label="Metric" labelWidth={10} tooltip={isReadings ? undefined : 'Leave empty for all metrics.'}>
            <Combobox
              id={`campus-metric-${q.refId}`}
              width={22}
              options={metricOptions}
              value={q.metric || null}
              placeholder={isReadings ? 'Choose a metric' : 'All metrics'}
              isClearable
              createCustomValue
              onChange={(option: ComboboxOption<string> | null) => update({ metric: option?.value ?? '' })}
            />
          </InlineField>
        )}

        {isReadings && (
          <InlineField label="Resolution" labelWidth={12} tooltip="Time between two points. The API averages the raw samples.">
            <Combobox
              id={`campus-resolution-${q.refId}`}
              width={18}
              options={RESOLUTION_OPTIONS}
              value={q.resolution}
              onChange={(option) => update({ resolution: option.value })}
            />
          </InlineField>
        )}
      </Stack>

      {isReadings && (
        <Stack gap={0} wrap="wrap">
          <InlineField label="Source" labelWidth={LABEL_WIDTH} tooltip="Same data, loaded as JSON or as a CSV file.">
            <RadioButtonGroup
              options={SOURCE_OPTIONS}
              value={q.source}
              onChange={(source) => update({ source, live: source === 'api' ? q.live : false })}
            />
          </InlineField>
          <InlineField label="Format" labelWidth={10}>
            <RadioButtonGroup
              options={FORMAT_OPTIONS}
              value={q.format}
              onChange={(format) => update({ format, live: format === 'timeseries' ? q.live : false })}
            />
          </InlineField>
          <InlineField
            label="Live"
            labelWidth={8}
            disabled={!liveAllowed}
            tooltip="After the first load, new readings are pushed over WebSocket. Only for JSON + time series."
          >
            <InlineSwitch
              id={`campus-live-${q.refId}`}
              value={q.live && liveAllowed}
              onChange={(e) => update({ live: e.currentTarget.checked })}
            />
          </InlineField>
          <InlineField
            label="Anomaly labels"
            labelWidth={18}
            tooltip="Adds the ground-truth anomaly flag of the simulator as an extra (hidden) field. The Sensor Pulse panel uses it to score its detectors."
          >
            <InlineSwitch
              id={`campus-labels-${q.refId}`}
              value={q.withLabels}
              onChange={(e) => update({ withLabels: e.currentTarget.checked })}
            />
          </InlineField>
        </Stack>
      )}

      <div className={styles.footer} data-testid="campus-query-footer">
        Campus Sensors data source · developed by {AUTHOR}
      </div>
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  footer: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    marginTop: theme.spacing(0.5),
  }),
});
