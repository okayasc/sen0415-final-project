import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';
import { RoomStatusPanel } from './RoomStatusPanel';
import { DEFAULT_OPTIONS, RoomOptions } from '../types';

const mockPartial = jest.fn();
// only what the panel imports from @grafana/runtime, the rest of the package is not needed here
jest.mock('@grafana/runtime', () => ({
  locationService: { partial: (...args: unknown[]) => mockPartial(...args) },
  PanelDataErrorView: () => <div>No data</div>,
}));

const room = (name: string, sensor: string, values: number[]) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'time', type: FieldType.time, values: values.map((_, i) => i * 60000) },
      { name: 'temperature', type: FieldType.number, values, labels: { sensor }, config: { unit: 'celsius', displayNameFromDS: name } },
    ],
  });

const series = [
  room('Bilgisayar Lab A-201', 'lab-a201', [22, 22.1, 22.2, 22.4, 22.3, 22.5, 22.8, 23.4, 24.1, 24.9]),
  room('Kütüphane', 'library', [21.5, 21.6, 21.5, 21.6, 21.5, 21.6, 21.5, 21.6, 21.5, 21.6]),
  room('Sunucu Odası', 'server-room', [18.6, 18.7, 18.6, 18.5, 18.6, 18.7, 18.6, 18.5, 18.6, 18.7]),
];

function setup(overrides: Partial<PanelProps<RoomOptions>> = {}, options: Partial<RoomOptions> = {}, current = 'library') {
  const props = {
    id: 1,
    data: { series, state: LoadingState.Done } as unknown as PanelData,
    width: 900,
    height: 180,
    options: { ...DEFAULT_OPTIONS, ...options },
    fieldConfig: { defaults: {}, overrides: [] },
    replaceVariables: (value: string) => value.replace('${sensor}', current),
    ...overrides,
  } as unknown as PanelProps<RoomOptions>;
  return render(<RoomStatusPanel {...props} />);
}

describe('RoomStatusPanel', () => {
  beforeEach(() => mockPartial.mockReset());

  it('shows the developer name', () => {
    setup();
    expect(screen.getByTestId('room-footer')).toHaveTextContent('Developed by Okay Aşcı · 1900004115');
  });

  it('renders one card per room with the latest value and the trend', () => {
    setup();
    const lab = screen.getByRole('button', { name: /Bilgisayar Lab A-201/ });

    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(lab).toHaveTextContent('24.9 °C');
    expect(lab).toHaveTextContent('min 22 °C · max 24.9 °C');
    expect(lab.querySelector('[data-trend]')?.getAttribute('data-trend')).toBe('up');
    expect(screen.getAllByTestId('room-sparkline')).toHaveLength(3);
  });

  it('highlights the room that the dashboard variable points to', () => {
    setup();
    expect(screen.getByRole('button', { name: /Kütüphane/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Sunucu Odası/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('clicking a card writes the room into the dashboard variable', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Sunucu Odası/ }));
    expect(mockPartial).toHaveBeenCalledWith({ 'var-sensor': 'server-room' }, true);
  });

  it('without a variable a click only selects the card', () => {
    setup({}, { variableName: '' });
    const card = screen.getByRole('button', { name: /Sunucu Odası/ });

    fireEvent.click(card);
    expect(mockPartial).not.toHaveBeenCalled();
    expect(card).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'false');
  });

  it('wraps the cards and hides details when the panel is small', () => {
    setup({ width: 300, height: 220 });
    expect(screen.getByTestId('room-grid').getAttribute('data-columns')).toBe('1');
    expect(screen.queryByTestId('room-sparkline')).not.toBeInTheDocument();
    expect(screen.getByTestId('room-footer')).toHaveTextContent('Developed by Okay Aşcı');
  });

  it('options switch the sparkline and the range off', () => {
    setup({}, { showSparkline: false, showRange: false });
    expect(screen.queryByTestId('room-sparkline')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kütüphane/ })).not.toHaveTextContent('min');
  });

  it('keeps the name visible without data', () => {
    setup({ data: { series: [], state: LoadingState.Done } as unknown as PanelData });
    expect(screen.getByText('No data')).toBeInTheDocument();
    expect(screen.getByTestId('room-footer')).toHaveTextContent('Developed by Okay Aşcı');
  });
});
