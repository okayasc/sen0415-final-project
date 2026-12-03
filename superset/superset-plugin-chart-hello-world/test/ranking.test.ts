/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import { toRankingRows } from '../src/ranking';

describe('toRankingRows', () => {
  const data = [
    { gender: 'boy', state: 'CA', sum__num: 120 },
    { gender: 'girl', state: 'CA', sum__num: 300 },
    { gender: 'boy', state: 'NY', sum__num: 60 },
  ];

  it('sorts by the metric and scales the bars to the largest value', () => {
    expect(toRankingRows(data, ['gender', 'state'], 'sum__num')).toEqual([
      { label: 'girl · CA', value: 300, share: 1 },
      { label: 'boy · CA', value: 120, share: 0.4 },
      { label: 'boy · NY', value: 60, share: 0.2 },
    ]);
  });

  it('uses "Total" when there is no group-by column', () => {
    expect(toRankingRows([{ sum__num: 42 }], [], 'sum__num')).toEqual([
      { label: 'Total', value: 42, share: 1 },
    ]);
  });

  it('drops rows without a numeric value and skips empty label parts', () => {
    const rows = toRankingRows(
      [
        { name: 'a', other: null, m: 'n/a' },
        { name: 'b', other: null, m: 5 },
        { name: 'c', other: null, m: null },
      ],
      ['name', 'other'],
      'm',
    );
    expect(rows).toEqual([{ label: 'b', value: 5, share: 1 }]);
  });

  it('handles negative values and an all-zero result', () => {
    const shares = toRankingRows([{ m: -10 }, { m: 5 }], [], 'm').map(
      row => row.share,
    );
    expect(shares).toEqual([0.5, 1]);
    expect(toRankingRows([{ m: 0 }], [], 'm')[0].share).toBe(0);
  });
});
