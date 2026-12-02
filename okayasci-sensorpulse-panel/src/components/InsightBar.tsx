import React from 'react';
import { css, cx } from '@emotion/css';
import { dateTimeFormat, GrafanaTheme2 } from '@grafana/data';
import { TimeZone } from '@grafana/schema';
import { Icon, Spinner, useStyles2 } from '@grafana/ui';

import { Metrics } from '../ai/evaluate';
import { AnomalyInsight } from '../ai/insights';
import { DetectionState } from '../hooks/useAnomalyDetection';
import { Detector } from '../types';

export const INSIGHT_ROW_HEIGHT = 26;
export const INSIGHT_DETAIL_HEIGHT = 24;

interface Props {
  width: number;
  detection: DetectionState;
  detector: Detector;
  insights: AnomalyInsight[];
  selected?: AnomalyInsight;
  onSelect: (id: string | undefined) => void;
  onZoom?: (insight: AnomalyInsight) => void;
  /** formats a value of the given series with its unit */
  format: (seriesKey: string, value: number) => string;
  /** detector scores against ground truth, summed over all series (if labels exist) */
  metrics?: { autoencoder?: Metrics; zscore?: Metrics };
  anomalyColor: string;
  timeZone: TimeZone;
}

const DETECTOR_NAME: Record<Detector, string> = {
  autoencoder: 'autoencoder',
  zscore: 'z-score',
  both: 'autoencoder + z-score',
};

function signed(percent: number): string {
  const rounded = Math.abs(percent) >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

/** one sentence that explains an event to somebody who did not see the chart */
export function describeInsight(insight: AnomalyInsight, format: (key: string, v: number) => string, timeZone: TimeZone): string {
  const time = (t: number) => dateTimeFormat(t, { format: 'HH:mm:ss', timeZone });
  const range = insight.from === insight.to ? time(insight.from) : `${time(insight.from)} – ${time(insight.to)}`;
  const normal = format(insight.seriesKey, insight.baseline);
  const peak = format(insight.seriesKey, insight.peakValue);
  const percent = insight.deltaPercent === null ? '' : ` (${signed(insight.deltaPercent)})`;

  let what: string;
  if (insight.direction === 'flat') {
    what = `stayed at exactly ${peak} for ${insight.points} readings, the sensor may be stuck`;
  } else {
    const verb = insight.direction === 'above' ? 'rose to' : 'fell to';
    what = `${verb} ${peak}${percent}, the level before was about ${normal}`;
  }
  const how =
    insight.detector === 'autoencoder'
      ? `reconstruction error ${insight.strength.toFixed(1)}× the threshold${insight.confirmed ? ', also flagged by the z-score baseline' : ''}`
      : `${insight.strength.toFixed(1)}× the z-score threshold`;

  return `${insight.seriesName}, ${range}: ${what}. Detected by the ${DETECTOR_NAME[insight.detector]} (${how}).`;
}

function metricsTitle(name: string, m: Metrics): string {
  return `${name}: found ${m.hits} of ${m.truth} labelled events, ${m.falseAlarms} false alarm${m.falseAlarms === 1 ? '' : 's'} (precision ${m.precision.toFixed(2)}, recall ${m.recall.toFixed(2)})`;
}

export const InsightBar: React.FC<Props> = (props) => {
  const { width, detection, detector, insights, selected, onSelect, onZoom, format, metrics, anomalyColor, timeZone } = props;
  const styles = useStyles2(getStyles);
  const time = (t: number) => dateTimeFormat(t, { format: 'HH:mm', timeZone });

  // both detectors are scored against the same labels, so either one tells how many labelled events there are
  const scored = metrics?.autoencoder ?? metrics?.zscore;
  const training = detection.status === 'training';
  const waiting = detection.status === 'waiting';
  // how many event chips fit next to the status text
  const maxChips = Math.max(0, Math.floor((width - (metrics ? 330 : 200)) / 150));
  const chips = insights.slice(0, maxChips);
  const more = insights.length - chips.length;

  return (
    <div className={styles.bar} data-testid="pulse-insights">
      <div className={styles.row} style={{ height: INSIGHT_ROW_HEIGHT }}>
        <span className={styles.status}>
          {detection.status === 'error' ? (
            <>
              <Icon name="exclamation-triangle" size="sm" /> AI failed: {detection.error}
            </>
          ) : training || waiting ? (
            <>
              <Spinner inline size="sm" />{' '}
              {training ? `Training ${DETECTOR_NAME[detector]}… ${Math.round(detection.progress * 100)}%` : 'Preparing AI…'}
            </>
          ) : (
            <span
              title={
                detection.training
                  ? `Autoencoder trained in the browser on ${detection.training.windows} windows in ${(detection.training.durationMs / 1000).toFixed(1)} s. ${detection.hint ?? ''}`
                  : detection.hint
              }
            >
              <Icon name="ai" size="sm" /> {insights.length === 0 ? 'No anomalies' : `${insights.length} anomal${insights.length === 1 ? 'y' : 'ies'}`}
              <span className={styles.muted}> · {DETECTOR_NAME[detector]}</span>
              {detection.hint && <Icon name="info-circle" size="sm" className={styles.hint} />}
            </span>
          )}
        </span>

        <span className={styles.chips}>
          {chips.map((insight) => (
            <button
              key={insight.id}
              type="button"
              className={cx(styles.chip, selected?.id === insight.id && styles.chipSelected)}
              style={{ borderColor: anomalyColor }}
              onClick={() => onSelect(selected?.id === insight.id ? undefined : insight.id)}
              aria-pressed={selected?.id === insight.id}
              title={describeInsight(insight, format, timeZone)}
            >
              <span className={styles.dot} style={{ background: insight.color }} />
              {time(insight.from)}
              {insight.direction === 'flat' ? ' stuck' : insight.deltaPercent !== null ? ` ${signed(insight.deltaPercent)}` : ''}
              {insight.confirmed && <Icon name="check" size="xs" title="Both detectors agree" />}
            </button>
          ))}
          {more > 0 && <span className={styles.muted}>+{more} more</span>}
        </span>

        {scored && scored.truth === 0 && (
          // an F1 score needs something to find: with no labelled event in the range it would read 0.00 or 1.00 by convention
          <span
            className={styles.metrics}
            data-testid="pulse-metrics"
            title="The query returns labels, but no labelled event falls into this time range, so the detectors can not be scored here."
          >
            <span className={styles.muted}>no labelled events in range</span>
          </span>
        )}
        {metrics && scored && scored.truth > 0 && (
          <span className={styles.metrics} data-testid="pulse-metrics">
            <span className={styles.muted}>F1 vs labels </span>
            {metrics.autoencoder && (
              <span title={metricsTitle('Autoencoder', metrics.autoencoder)}>AE {metrics.autoencoder.f1.toFixed(2)}</span>
            )}
            {metrics.autoencoder && metrics.zscore && <span className={styles.muted}> · </span>}
            {metrics.zscore && <span title={metricsTitle('Z-score', metrics.zscore)}>z {metrics.zscore.f1.toFixed(2)}</span>}
          </span>
        )}
      </div>

      {selected && (
        <div className={styles.detail} style={{ height: INSIGHT_DETAIL_HEIGHT }} data-testid="pulse-insight-detail">
          <span className={styles.detailText} title={describeInsight(selected, format, timeZone)}>
            {describeInsight(selected, format, timeZone)}
          </span>
          {onZoom && (
            <button type="button" className={styles.link} onClick={() => onZoom(selected)}>
              <Icon name="search-plus" size="sm" /> Zoom
            </button>
          )}
          <button type="button" className={styles.link} onClick={() => onSelect(undefined)} aria-label="Close details">
            <Icon name="times" size="sm" />
          </button>
        </div>
      )}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  bar: css({
    fontSize: theme.typography.bodySmall.fontSize,
    borderTop: `1px solid ${theme.colors.border.weak}`,
    padding: theme.spacing(0, 0.5),
  }),
  row: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    overflow: 'hidden',
    whiteSpace: 'nowrap',
  }),
  status: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    flexShrink: 0,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  muted: css({
    color: theme.colors.text.secondary,
    fontWeight: theme.typography.fontWeightRegular,
  }),
  hint: css({
    marginLeft: theme.spacing(0.5),
    color: theme.colors.warning.text,
  }),
  chips: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
  }),
  chip: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    height: 20,
    padding: theme.spacing(0, 0.75),
    border: '1px solid',
    borderRadius: 10,
    background: 'transparent',
    color: theme.colors.text.primary,
    cursor: 'pointer',
    fontVariantNumeric: 'tabular-nums',
    '&:hover': { background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}`, outlineOffset: 1 },
  }),
  chipSelected: css({
    background: theme.colors.action.selected,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  dot: css({
    width: 7,
    height: 7,
    borderRadius: '50%',
  }),
  metrics: css({
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    fontWeight: theme.typography.fontWeightMedium,
  }),
  detail: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
  detailText: css({
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  link: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.25),
    border: 'none',
    background: 'none',
    padding: 0,
    color: theme.colors.text.link,
    cursor: 'pointer',
    flexShrink: 0,
    '&:hover': { textDecoration: 'underline' },
  }),
});
