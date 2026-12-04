import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryEditor } from './QueryEditor';
import { DataSource } from '../datasource';
import { CampusQuery, DEFAULT_QUERY } from '../types';

// only what the editor imports from @grafana/runtime, the rest of the package is not needed here
jest.mock('@grafana/runtime', () => ({
  getTemplateSrv: () => ({ replace: (v: string) => v, getVariables: () => [{ name: 'sensor' }] }),
}));

const catalog = {
  sensors: [{ id: 'lab-a201', name: 'Bilgisayar Lab A-201', building: 'Mühendislik Fakültesi', floor: 2, metrics: ['co2'] }],
  metrics: [{ id: 'co2', name: 'CO₂', unit: 'ppm', decimals: 0 }],
};

function setup(query: Partial<CampusQuery> = {}, getCatalog = jest.fn().mockResolvedValue(catalog)) {
  const onChange = jest.fn();
  const onRunQuery = jest.fn();
  const datasource = { api: { getCatalog } } as unknown as DataSource;
  render(
    <QueryEditor
      query={{ ...DEFAULT_QUERY, refId: 'A', ...query }}
      onChange={onChange}
      onRunQuery={onRunQuery}
      datasource={datasource}
    />
  );
  return { onChange, onRunQuery, getCatalog };
}

describe('QueryEditor', () => {
  it('shows the author of the plugin', async () => {
    const { getCatalog } = setup();
    await waitFor(() => expect(getCatalog).toHaveBeenCalled());
    expect(screen.getByTestId('campus-query-footer')).toHaveTextContent('developed by Okay Aşcı');
  });

  it('switching the query kind updates the query and runs it', async () => {
    const { onChange, onRunQuery, getCatalog } = setup();
    await waitFor(() => expect(getCatalog).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('Latest values'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ kind: 'latest', refId: 'A' }));
    expect(onRunQuery).toHaveBeenCalledTimes(1);
  });

  it('shows the readings options only for readings', async () => {
    const { getCatalog } = setup({ kind: 'events' });
    await waitFor(() => expect(getCatalog).toHaveBeenCalled());

    expect(screen.queryByText('Resolution')).not.toBeInTheDocument();
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
    expect(screen.getByText('Metric')).toBeInTheDocument();
  });

  it('turns live mode off when the source is changed to CSV', async () => {
    const { onChange, getCatalog } = setup({ live: true });
    await waitFor(() => expect(getCatalog).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('CSV'));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ source: 'csv', live: false }));
  });

  it('warns when the sensor list can not be loaded', async () => {
    setup({}, jest.fn().mockRejectedValue(new Error('The campus API is unreachable.')));
    expect(await screen.findByText('Could not load the sensor list')).toBeInTheDocument();
    expect(screen.getByText('The campus API is unreachable.')).toBeInTheDocument();
  });
});
