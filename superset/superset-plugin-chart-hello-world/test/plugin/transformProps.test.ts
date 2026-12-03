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
import { ChartProps, supersetTheme } from '@superset-ui/core';
import transformProps from '../../src/plugin/transformProps';

describe('SupersetPluginChartHelloWorld transformProps', () => {
  const formData = {
    datasource: '3__table',
    cols: ['name'],
    metrics: ['sum__num'],
    boldText: true,
    headerFontSize: 'xs',
    headerText: 'my text',
    showValues: false,
  };
  const chartProps = new ChartProps({
    formData,
    width: 800,
    height: 600,
    theme: supersetTheme,
    queriesData: [
      {
        data: [{ name: 'Hulk', sum__num: 1 }],
      },
    ],
  });

  it('should transform chart props for viz', () => {
    expect(transformProps(chartProps)).toEqual({
      width: 800,
      height: 600,
      boldText: true,
      headerFontSize: 'xs',
      headerText: 'my text',
      showValues: false,
      labelColumns: ['name'],
      metricName: 'sum__num',
      data: [{ name: 'Hulk', sum__num: 1 }],
    });
  });

  it('uses the label of an ad-hoc metric and shows values by default', () => {
    const adhoc = new ChartProps({
      formData: {
        datasource: '3__table',
        cols: [],
        metrics: [
          {
            expressionType: 'SQL',
            sqlExpression: 'COUNT(*)',
            label: 'Row count',
          },
        ],
      },
      width: 400,
      height: 300,
      theme: supersetTheme,
      queriesData: [{ data: [{ 'Row count': 12 }] }],
    });

    expect(transformProps(adhoc)).toMatchObject({
      labelColumns: [],
      metricName: 'Row count',
      showValues: true,
    });
  });

  it('does not fail when the query returned nothing', () => {
    const empty = new ChartProps({
      formData: { datasource: '3__table' },
      width: 400,
      height: 300,
      theme: supersetTheme,
      queriesData: [],
    });
    expect(transformProps(empty)).toMatchObject({
      data: [],
      labelColumns: [],
      metricName: '',
    });
  });
});
