import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DataSourceSettings } from '@grafana/data';
import { ConfigEditor, isValidUrl } from './ConfigEditor';
import { CampusOptions, CampusSecureJsonData } from '../types';

function setup(jsonData: CampusOptions = {}) {
  const onOptionsChange = jest.fn();
  const options = {
    url: '',
    jsonData,
    secureJsonFields: {},
    secureJsonData: {},
  } as unknown as DataSourceSettings<CampusOptions, CampusSecureJsonData>;
  render(<ConfigEditor options={options} onOptionsChange={onOptionsChange} />);
  return { onOptionsChange };
}

describe('ConfigEditor', () => {
  it('shows who developed the plugin', () => {
    setup();
    expect(screen.getByTestId('campus-config-credit')).toHaveTextContent('developed by Okay Aşcı (1900004115)');
  });

  it('stores the API URL in jsonData and in the standard url field', () => {
    const { onOptionsChange } = setup();
    fireEvent.change(screen.getByPlaceholderText('http://mock-api:4000'), { target: { value: ' http://localhost:4000 ' } });

    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'http://localhost:4000', jsonData: { apiUrl: 'http://localhost:4000' } })
    );
  });

  it('stores the WebSocket URL', () => {
    const { onOptionsChange } = setup({ apiUrl: 'http://mock-api:4000' });
    fireEvent.change(screen.getByPlaceholderText('ws://localhost:4000'), { target: { value: 'ws://localhost:4000' } });

    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({ jsonData: { apiUrl: 'http://mock-api:4000', wsUrl: 'ws://localhost:4000' } })
    );
  });

  it('keeps the API key in secureJsonData only', () => {
    const { onOptionsChange } = setup();
    fireEvent.change(screen.getByPlaceholderText('Leave empty if the API has no key'), { target: { value: 'secret' } });

    const saved = onOptionsChange.mock.calls[0][0];
    expect(saved.secureJsonData).toEqual({ apiKey: 'secret' });
    expect(JSON.stringify(saved.jsonData)).not.toContain('secret');
  });

  it('marks a WebSocket URL with the wrong protocol', () => {
    setup({ wsUrl: 'http://localhost:4000' });
    expect(screen.getByText('Must start with ws:// or wss://')).toBeInTheDocument();
  });
});

describe('isValidUrl', () => {
  it('checks the protocol', () => {
    expect(isValidUrl('http://mock-api:4000', ['http:', 'https:'])).toBe(true);
    expect(isValidUrl('ws://localhost:4000', ['http:', 'https:'])).toBe(false);
    expect(isValidUrl('localhost', ['http:', 'https:'])).toBe(false);
  });

  it('does not complain about an empty value', () => {
    expect(isValidUrl('', ['ws:', 'wss:'])).toBe(true);
    expect(isValidUrl(undefined, ['ws:', 'wss:'])).toBe(true);
  });
});
