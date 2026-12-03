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
import {
  ChartProps,
  DataRecord,
  getColumnLabel,
  getMetricLabel,
} from '@superset-ui/core';

/**
 * Called after the chart data endpoint answered. Picks what the component
 * needs out of the form data (the controls) and the query result.
 *
 * Note: Superset caches this function when the app loads, so after changing
 * it the dev server has to be restarted.
 */
export default function transformProps(chartProps: ChartProps) {
  const { width, height, formData, queriesData } = chartProps;
  const { boldText, headerFontSize, headerText, showValues, cols, metrics } =
    formData;
  const data = (queriesData[0]?.data || []) as DataRecord[];

  // columns and metrics can be plain column names or ad-hoc definitions,
  // the helpers return the name the backend used in the result rows
  const labelColumns: string[] = (cols || []).map(getColumnLabel);
  const metricName: string = metrics?.length ? getMetricLabel(metrics[0]) : '';

  return {
    width,
    height,
    data,
    labelColumns,
    metricName,
    boldText,
    headerFontSize,
    headerText,
    showValues: showValues ?? true,
  };
}
