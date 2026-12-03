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
import { DataRecord } from '@superset-ui/core';

export interface RankingRow {
  label: string;
  value: number;
  /** bar length, 0..1 relative to the largest absolute value */
  share: number;
}

/**
 * Turns the rows of the query result into bars:
 * the label is built from the group-by columns, the value is the first metric.
 * Rows without a numeric value are dropped, the rest is sorted from high to low.
 */
export function toRankingRows(
  data: DataRecord[],
  labelColumns: string[],
  metricName: string,
): RankingRow[] {
  const rows = data
    .map(record => ({
      label:
        labelColumns
          .map(column => record[column])
          .filter(part => part !== null && part !== undefined)
          .join(' · ') || 'Total',
      value:
        typeof record[metricName] === 'number'
          ? (record[metricName] as number)
          : NaN,
    }))
    .filter(row => Number.isFinite(row.value))
    .sort((a, b) => b.value - a.value);

  const max = Math.max(0, ...rows.map(row => Math.abs(row.value)));
  return rows.map(row => ({
    ...row,
    share: max > 0 ? Math.abs(row.value) / max : 0,
  }));
}
