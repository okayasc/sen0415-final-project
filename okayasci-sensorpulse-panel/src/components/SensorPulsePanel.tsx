import React, { useCallback, useMemo, useState } from 'react';
import { css, keyframes } from '@emotion/css';
import { GrafanaTheme2, LoadingState, PanelProps } from '@grafana/data';
import { PanelDataErrorView } from '@grafana/runtime';
import { useStyles2, useTheme2 } from '@grafana/ui';

import { Metrics } from '../ai/evaluate';
import { AnomalyInsight, buildInsights } from '../ai/insights';
import { buildYAxes } from '../chart/axes';
import { extractSeries, medianStep } from '../data/series';
import { useAnomalyDetection } from '../hooks/useAnomalyDetection';
import { AUTHOR, COURSE, DEFAULT_AI, PulseOptions, STUDENT_NO } from '../types';
import { Chart } from './Chart';
import { INSIGHT_DETAIL_HEIGHT, INSIGHT_ROW_HEIGHT, InsightBar } from './InsightBar';
import { Legend } from './Legend';

interface Props extends PanelProps<PulseOptions> {}

const HEADER_HEIGHT = 26;
const FOOTER_HEIGHT = 18;
const LEGEND_ROW_HEIGHT = 20;
const MIN_CHART_HEIGHT = 70;

/** adds up the per-series scores so the bar can show one number per detector */
function sumMetrics(list: Array<Metrics | undefined>): Metrics | undefined {
  const present = list.filter((m): m is Metrics => Boolean(m));
  if (present.length === 0) {
    return undefined;
  }
  const truth = present.reduce((n, m) => n + m.truth, 0);
  const predicted = present.reduce((n, m) => n + m.predicted, 0);
  const hits = present.reduce((n, m) => n + m.hits, 0);
  const falseAlarms = present.reduce((n, m) => n + m.falseAlarms, 0);
  const precision = predicted ? (predicted - falseAlarms) / predicted : truth ? 0 : 1;
  const recall = truth ? hits / truth : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { truth, predicted, hits, falseAlarms, precision, recall, f1 };
}

export const SensorPulsePanel: React.FC<Props> = ({
  options,
  data,
  width,
  height,
  timeRange,
  timeZone,
  fieldConfig,
  id,
  onChangeTimeRange,
}) => {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  // panels saved before an option existed do not have it in their JSON
  const ai = useMemo(() => ({ ...DEFAULT_AI, ...options.ai }), [options.ai]);

  const allSeries = useMemo(() => extractSeries(data.series, theme, ai.labelField), [data.series, theme, ai.labelField]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string>();

  const streaming = data.state === LoadingState.Streaming;
  const detection = useAnomalyDetection(allSeries, ai, streaming);

  const visible = useMemo(() => allSeries.filter((s) => !hidden.has(s.key)), [allSeries, hidden]);
  const anomalyColor = theme.visualization.getColorByName(options.anomalyColor || 'red');

  const insights = useMemo(
    () =>
      buildInsights(
        visible
          .filter((s) => detection.results[s.key])
          .map((s) => ({ seriesKey: s.key, seriesName: s.name, color: s.color, ...detection.results[s.key] }))
      ),
    [visible, detection.results]
  );
  const selected = insights.find((i) => i.id === selectedId);

  const metrics = useMemo(() => {
    const perSeries = visible.map((s) => detection.results[s.key]?.metrics);
    const autoencoder = sumMetrics(perSeries.map((m) => m?.autoencoder));
    const zscore = sumMetrics(perSeries.map((m) => m?.zscore));
    return autoencoder || zscore ? { autoencoder, zscore } : undefined;
  }, [visible, detection.results]);

  const toggleSeries = useCallback(
    (key: string, only = false) => {
      setHidden((prev) => {
        if (only) {
          // show just this series; doing it again on the series that is already alone brings all back
          const others = allSeries.filter((s) => s.key !== key).map((s) => s.key);
          const alone = !prev.has(key) && others.length > 0 && others.every((k) => prev.has(k));
          return new Set(alone ? [] : others);
        }
        const next = new Set(prev);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      });
    },
    [allSeries]
  );

  const format = useCallback(
    (seriesKey: string, value: number) => allSeries.find((s) => s.key === seriesKey)?.format(value) ?? String(value),
    [allSeries]
  );

  // A live query keeps appending points after "now" of the last refresh,
  // so the visible window follows the newest point instead of the query range.
  const xDomain = useMemo<[number, number]>(() => {
    const from = timeRange.from.valueOf();
    const to = timeRange.to.valueOf();
    if (!streaming) {
      return [from, to];
    }
    const newest = Math.max(to, ...allSeries.map((s) => s.times[s.times.length - 1] ?? 0));
    return [newest - (to - from), newest];
  }, [timeRange, streaming, allSeries]);

  const zoomTo = useCallback(
    (insight: AnomalyInsight) => {
      const step = medianStep(allSeries.find((s) => s.key === insight.seriesKey)?.times ?? []) || 60000;
      const pad = Math.max(10 * step, (insight.to - insight.from) * 2);
      onChangeTimeRange({ from: Math.round(insight.from - pad), to: Math.round(insight.to + pad) });
    },
    [allSeries, onChangeTimeRange]
  );

  /* ---------- responsive layout: decide what fits, the chart gets the rest ---------- */

  const compact = width < 380 || height < 220;
  const showHeader = (Boolean(options.title) || streaming) && height >= 150;
  const hasData = allSeries.length > 0;

  let showInsights = ai.enabled && hasData && height >= 170;
  let showLegend = options.showLegend && hasData && height >= 200;
  const showStats = options.showStats && width >= 520;

  const legendChars = allSeries.reduce((n, s) => n + s.name.length + (showStats ? 34 : 4), 0) + (ai.enabled ? 40 : 0);
  const legendRows = Math.max(1, Math.min(3, Math.ceil((legendChars * 6.3) / Math.max(1, width))));
  const insightHeight = INSIGHT_ROW_HEIGHT + (selected ? INSIGHT_DETAIL_HEIGHT : 0) + 1;

  const chartHeightWith = (legend: boolean, insightsOn: boolean) =>
    height -
    FOOTER_HEIGHT -
    (showHeader ? HEADER_HEIGHT : 0) -
    (legend ? legendRows * LEGEND_ROW_HEIGHT : 0) -
    (insightsOn ? insightHeight : 0);

  // not enough room: the legend goes first, then the AI bar; the chart and the footer always stay
  if (chartHeightWith(showLegend, showInsights) < MIN_CHART_HEIGHT) {
    showLegend = false;
  }
  if (chartHeightWith(showLegend, showInsights) < MIN_CHART_HEIGHT) {
    showInsights = false;
  }
  const chartHeight = Math.max(30, chartHeightWith(showLegend, showInsights));

  const ownScale = useMemo(() => buildYAxes(visible, 100, 4).ownScale, [visible]);
  const primaryStats = visible[0]?.stats;

  const footer = (
    <div className={styles.footer} style={{ height: FOOTER_HEIGHT }} data-testid="pulse-footer">
      <span className={styles.credit}>
        Developed by <strong>{AUTHOR}</strong>
        {options.showStudentNo && width >= 260 && <> · {STUDENT_NO}</>}
        {width >= 560 && <> · {COURSE}</>}
      </span>
      {width >= 400 && <span>Sensor Pulse</span>}
    </div>
  );

  if (!hasData) {
    return (
      <div className={styles.wrapper} style={{ width, height }} data-testid="sensor-pulse-panel">
        <div className={styles.empty}>
          <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} needsTimeField needsNumberField />
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div className={styles.wrapper} style={{ width, height }} data-testid="sensor-pulse-panel">
      {showHeader && (
        <div className={styles.header} style={{ height: HEADER_HEIGHT }}>
          <span className={styles.title}>{options.title}</span>
          {streaming && (
            <span className={styles.live} data-testid="pulse-live" title="Receiving live data over WebSocket">
              <span className={styles.liveDot} /> LIVE
            </span>
          )}
          {primaryStats && width >= 300 && (
            <span className={styles.headline} style={{ color: visible[0].color }}>
              {visible[0].format(primaryStats.last)}
            </span>
          )}
        </div>
      )}

      {visible.length > 0 ? (
        <Chart
          width={width}
          height={chartHeight}
          series={visible}
          results={detection.results}
          insights={insights}
          selectedId={selectedId}
          onSelect={setSelectedId}
          xDomain={xDomain}
          timeZone={timeZone}
          options={options}
          anomalyColor={anomalyColor}
          compact={compact}
          onZoom={(from, to) => onChangeTimeRange({ from, to })}
        />
      ) : (
        <div className={styles.allHidden} style={{ height: chartHeight }}>
          All series are hidden. Click a legend item to show it again.
        </div>
      )}

      {showLegend && (
        <Legend
          series={allSeries}
          hidden={hidden}
          onToggle={toggleSeries}
          showStats={showStats}
          ownScale={ownScale}
          markers={{
            anomaly: ai.enabled && insights.length > 0,
            zscore: ai.enabled && ai.detector === 'both',
            labels: ai.enabled && visible.some((s) => s.labels?.some(Boolean)),
          }}
          anomalyColor={anomalyColor}
          maxHeight={legendRows * LEGEND_ROW_HEIGHT}
        />
      )}

      {showInsights && (
        <InsightBar
          width={width}
          detection={detection}
          detector={ai.detector}
          insights={insights}
          selected={selected}
          onSelect={setSelectedId}
          onZoom={zoomTo}
          format={format}
          metrics={metrics}
          anomalyColor={anomalyColor}
          timeZone={timeZone}
        />
      )}

      {footer}
    </div>
  );
};

const pulse = keyframes({
  '0%': { opacity: 1, transform: 'scale(1)' },
  '50%': { opacity: 0.35, transform: 'scale(0.8)' },
  '100%': { opacity: 1, transform: 'scale(1)' },
});

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    fontFamily: theme.typography.fontFamily,
  }),
  header: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(0, 0.5),
    flexShrink: 0,
  }),
  title: css({
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: theme.typography.fontWeightMedium,
    fontSize: theme.typography.body.fontSize,
  }),
  live: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightBold,
    letterSpacing: '0.06em',
    color: theme.colors.success.text,
  }),
  liveDot: css({
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: theme.colors.success.main,
    [theme.transitions.handleMotion('no-preference')]: {
      animation: `${pulse} 1.4s ease-in-out infinite`,
    },
  }),
  headline: css({
    fontSize: theme.typography.h5.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  }),
  empty: css({
    flex: 1,
    minHeight: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }),
  allHidden: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  footer: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    flexShrink: 0,
    marginTop: 'auto',
    padding: theme.spacing(0, 0.5),
    fontSize: 11,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
  }),
  credit: css({
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    strong: {
      color: theme.colors.text.primary,
      fontWeight: theme.typography.fontWeightMedium,
    },
  }),
});
