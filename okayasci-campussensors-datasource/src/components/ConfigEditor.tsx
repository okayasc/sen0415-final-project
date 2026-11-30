import React, { ChangeEvent } from 'react';
import { css } from '@emotion/css';
import { DataSourcePluginOptionsEditorProps, GrafanaTheme2 } from '@grafana/data';
import { InlineField, Input, SecretInput, useStyles2 } from '@grafana/ui';
import { AUTHOR, CampusOptions, CampusSecureJsonData, STUDENT_NO } from '../types';

interface Props extends DataSourcePluginOptionsEditorProps<CampusOptions, CampusSecureJsonData> {}

const LABEL_WIDTH = 18;

export function isValidUrl(value: string | undefined, protocols: string[]): boolean {
  if (!value) {
    return true; // empty is reported by "Save & test", not while typing
  }
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function ConfigEditor(props: Props) {
  const { onOptionsChange, options } = props;
  const { jsonData, secureJsonFields, secureJsonData } = options;
  const styles = useStyles2(getStyles);

  const onApiUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    const apiUrl = event.target.value.trim();
    // "url" is the standard field of a data source, keep it in sync so the proxy has a valid target
    onOptionsChange({ ...options, url: apiUrl, jsonData: { ...jsonData, apiUrl } });
  };

  const onWsUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    onOptionsChange({ ...options, jsonData: { ...jsonData, wsUrl: event.target.value.trim() } });
  };

  const onApiKeyChange = (event: ChangeEvent<HTMLInputElement>) => {
    onOptionsChange({ ...options, secureJsonData: { apiKey: event.target.value } });
  };

  const onResetApiKey = () => {
    onOptionsChange({
      ...options,
      secureJsonFields: { ...secureJsonFields, apiKey: false },
      secureJsonData: { ...secureJsonData, apiKey: '' },
    });
  };

  const apiUrlOk = isValidUrl(jsonData.apiUrl, ['http:', 'https:']);
  const wsUrlOk = isValidUrl(jsonData.wsUrl, ['ws:', 'wss:']);

  return (
    <>
      <h3 className={styles.heading}>Connection</h3>
      <InlineField
        label="API URL"
        labelWidth={LABEL_WIDTH}
        interactive
        tooltip="Base URL of the campus sensor REST API. Requests are sent by the Grafana server (data source proxy), so use an address the server can reach, e.g. http://mock-api:4000 inside docker compose."
        invalid={!apiUrlOk}
        error="Must start with http:// or https://"
      >
        <Input
          id="config-editor-api-url"
          onChange={onApiUrlChange}
          value={jsonData.apiUrl ?? ''}
          placeholder="http://mock-api:4000"
          width={45}
        />
      </InlineField>
      <InlineField
        label="WebSocket URL"
        labelWidth={LABEL_WIDTH}
        interactive
        tooltip="Used by live queries. The browser connects to it directly, so it must be reachable from your computer, e.g. ws://localhost:4000. Leave empty to disable live mode."
        invalid={!wsUrlOk}
        error="Must start with ws:// or wss://"
      >
        <Input
          id="config-editor-ws-url"
          onChange={onWsUrlChange}
          value={jsonData.wsUrl ?? ''}
          placeholder="ws://localhost:4000"
          width={45}
        />
      </InlineField>

      <h3 className={styles.heading}>Authentication</h3>
      <InlineField
        label="API key"
        labelWidth={LABEL_WIDTH}
        interactive
        tooltip="Sent as the X-API-Key header by the Grafana server. It is stored encrypted and never reaches the browser."
      >
        <SecretInput
          id="config-editor-api-key"
          isConfigured={Boolean(secureJsonFields?.apiKey)}
          value={secureJsonData?.apiKey ?? ''}
          placeholder="Leave empty if the API has no key"
          width={45}
          onReset={onResetApiKey}
          onChange={onApiKeyChange}
        />
      </InlineField>

      <p className={styles.credit} data-testid="campus-config-credit">
        Campus Sensors data source · developed by {AUTHOR} ({STUDENT_NO}) · SEN0415 Advanced Web Programming
      </p>
    </>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  heading: css({
    fontSize: theme.typography.h5.fontSize,
    margin: theme.spacing(2, 0, 1),
  }),
  credit: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    marginTop: theme.spacing(3),
  }),
});
