import { createTheme, FieldType, toDataFrame } from '@grafana/data';
import { buildCards, downsample, gridFor, sparkPoints, trendOf } from './rooms';

const theme = createTheme();

const frame = (name: string, sensor: string, values: Array<number | null>) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'time', type: FieldType.time, values: values.map((_, i) => i * 60000) },
      {
        name: 'co2',
        type: FieldType.number,
        values,
        labels: { sensor },
        config: { unit: 'ppm', displayNameFromDS: name },
      },
    ],
  });

describe('trendOf', () => {
  it('compares the newest values with the ones before', () => {
    expect(trendOf([1, 1, 1, 1, 1, 1, 1, 1, 5, 9])).toBe('up');
    expect(trendOf([9, 9, 9, 9, 9, 9, 9, 9, 5, 1])).toBe('down');
  });

  it('ignores small wobbles and short or flat series', () => {
    expect(trendOf([10, 50, 10, 50, 30, 30, 30, 30, 30, 31])).toBe('steady');
    expect(trendOf([1, 2, 3])).toBe('steady');
    expect(trendOf(new Array(20).fill(4))).toBe('steady');
  });
});

describe('downsample', () => {
  it('keeps short series as they are', () => {
    expect(downsample([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it('averages buckets of long series', () => {
    expect(downsample([1, 3, 5, 7, 9, 11], 3)).toEqual([2, 6, 10]);
    expect(downsample(Array.from({ length: 1000 }, (_, i) => i))).toHaveLength(48);
  });
});

describe('buildCards', () => {
  it('creates one card per series with the latest value', () => {
    const cards = buildCards([frame('Lab A-201 · CO₂', 'lab-a201', [600, 640, 910]), frame('Kütüphane · CO₂', 'library', [480, null, 470])], theme, 'sensor');

    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ name: 'Lab A-201 · CO₂', text: '910 ppm', value: 910, min: '600 ppm', max: '910 ppm', variableValue: 'lab-a201' });
    expect(cards[1]).toMatchObject({ text: '470 ppm', variableValue: 'library', spark: [480, 470] });
  });

  it('survives a series without values', () => {
    const [card] = buildCards([frame('Empty', 'x', [null, null])], theme, 'sensor');
    expect(card).toMatchObject({ text: 'No data', value: null, min: '-', trend: 'steady' });
  });

  it('has no variable value when the label does not exist', () => {
    expect(buildCards([frame('Lab', 'lab-a201', [1, 2])], theme, 'room')[0].variableValue).toBeUndefined();
  });
});

describe('sparkPoints', () => {
  it('scales the values into the box, highest value at the top', () => {
    expect(sparkPoints([0, 10, 5], 100, 20)).toBe('0.0,19.0 50.0,1.0 100.0,10.0');
  });

  it('draws nothing for a single point and a flat line for constant values', () => {
    expect(sparkPoints([5], 100, 20)).toBe('');
    expect(sparkPoints([5, 5], 100, 20)).toBe('0.0,19.0 100.0,19.0');
  });
});

describe('gridFor', () => {
  it('uses one row when the panel is wide enough', () => {
    expect(gridFor(5, 1200, 150, 190, 8)).toMatchObject({ columns: 5, rows: 1, cardHeight: 150 });
  });

  it('wraps to more rows when it gets narrower', () => {
    expect(gridFor(5, 620, 300, 190, 8)).toMatchObject({ columns: 3, rows: 2 });
    expect(gridFor(5, 150, 300, 190, 8)).toMatchObject({ columns: 1, rows: 5, cardHeight: 56 });
  });
});
