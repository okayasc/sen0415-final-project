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
import React, { useMemo } from 'react';
import { getNumberFormatter, styled } from '@superset-ui/core';
import { toRankingRows } from './ranking';
import {
  AUTHOR,
  STUDENT_NO,
  SupersetPluginChartHelloWorldProps,
  SupersetPluginChartHelloWorldStylesProps,
} from './types';

// Class names are prefixed with "rank-": Superset still loads Bootstrap, and
// plain names like .row or .label pick up its styles (white text, negative margins).
//
// Theming variables come from the ThemeProvider of @superset-ui/core,
// so the chart follows the colours of the Superset installation.
const Styles = styled.div<SupersetPluginChartHelloWorldStylesProps>`
  display: flex;
  flex-direction: column;
  height: ${({ height }) => height}px;
  width: ${({ width }) => width}px;
  padding: ${({ theme }) => theme.gridUnit * 3}px;
  border-radius: ${({ theme }) => theme.gridUnit * 2}px;
  background-color: ${({ theme }) => theme.colors.grayscale.light5};
  overflow: hidden;

  h3 {
    margin: 0 0 ${({ theme }) => theme.gridUnit * 2}px;
    font-size: ${({ theme, headerFontSize }) =>
      theme.typography.sizes[headerFontSize]}px;
    font-weight: ${({ theme, boldText }) =>
      theme.typography.weights[boldText ? 'bold' : 'normal']};
  }

  .rank-bars {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .rank-row {
    display: grid;
    grid-template-columns: minmax(80px, 30%) 1fr auto;
    align-items: center;
    column-gap: ${({ theme }) => theme.gridUnit * 2}px;
    padding: ${({ theme }) => theme.gridUnit / 2}px 0;
    font-size: ${({ theme }) => theme.typography.sizes.s}px;
  }

  .rank-row:hover .rank-bar {
    background-color: ${({ theme }) => theme.colors.primary.dark1};
  }

  .rank-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rank-track {
    height: ${({ theme }) => theme.gridUnit * 3}px;
    border-radius: ${({ theme }) => theme.gridUnit}px;
    background-color: ${({ theme }) => theme.colors.grayscale.light3};
  }

  .rank-bar {
    display: block;
    height: 100%;
    min-width: 2px;
    border-radius: ${({ theme }) => theme.gridUnit}px;
    background-color: ${({ theme }) => theme.colors.primary.base};
    transition: width 200ms ease;
  }

  .rank-value {
    font-variant-numeric: tabular-nums;
    font-weight: ${({ theme }) => theme.typography.weights.bold};
  }

  .rank-empty {
    color: ${({ theme }) => theme.colors.grayscale.base};
  }

  footer {
    display: flex;
    justify-content: space-between;
    margin-top: ${({ theme }) => theme.gridUnit * 2}px;
    padding-top: ${({ theme }) => theme.gridUnit}px;
    border-top: 1px solid ${({ theme }) => theme.colors.grayscale.light2};
    font-size: ${({ theme }) => theme.typography.sizes.xs}px;
    color: ${({ theme }) => theme.colors.grayscale.base};
  }
`;

const formatValue = getNumberFormatter('SMART_NUMBER');

/**
 * A small ranking chart: one horizontal bar per row of the query result,
 * sorted by the first metric. The footer shows who wrote the plugin.
 */
export default function SupersetPluginChartHelloWorld(
  props: SupersetPluginChartHelloWorldProps,
) {
  const {
    data,
    height,
    width,
    labelColumns,
    metricName,
    headerText,
    boldText,
    headerFontSize,
    showValues,
  } = props;

  const rows = useMemo(
    () => toRankingRows(data, labelColumns, metricName),
    [data, labelColumns, metricName],
  );

  return (
    <Styles
      boldText={boldText}
      headerFontSize={headerFontSize}
      height={height}
      width={width}
    >
      <h3>{headerText}</h3>
      <div className="rank-bars">
        {rows.length === 0 && (
          <div className="rank-empty">The query returned no rows.</div>
        )}
        {rows.map((row, index) => (
          <div
            className="rank-row"
            key={`${row.label}-${index}`}
            title={`${row.label}: ${row.value}`}
          >
            <span className="rank-label">{row.label}</span>
            <span className="rank-track">
              <span className="rank-bar" style={{ width: `${row.share * 100}%` }} />
            </span>
            {showValues && (
              <span className="rank-value">{formatValue(row.value)}</span>
            )}
          </div>
        ))}
      </div>
      <footer>
        <span>
          Developed by {AUTHOR} · {STUDENT_NO}
        </span>
        <span>
          {metricName} · {rows.length} rows
        </span>
      </footer>
    </Styles>
  );
}
