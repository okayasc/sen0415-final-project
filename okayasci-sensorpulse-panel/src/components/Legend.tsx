import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { PulseSeries } from '../data/series';

interface Props {
  series: PulseSeries[];
  hidden: Set<string>;
  /** `only` is set for ctrl / cmd / shift + click: show just this series */
  onToggle: (key: string, only: boolean) => void;
  showStats: boolean;
  /** keys of series that are drawn on their own (unlabelled) y scale */
  ownScale: string[];
  /** which marker explanations to show */
  markers: { anomaly: boolean; zscore: boolean; labels: boolean };
  anomalyColor: string;
  maxHeight: number;
}

export const Legend: React.FC<Props> = ({ series, hidden, onToggle, showStats, ownScale, markers, anomalyColor, maxHeight }) => {
  const styles = useStyles2(getStyles);

  return (
    <div className={styles.legend} style={{ maxHeight }} data-testid="pulse-legend">
      {series.map((s) => {
        const isHidden = hidden.has(s.key);
        return (
          <button
            key={s.key}
            type="button"
            className={cx(styles.item, isHidden && styles.itemHidden)}
            onClick={(e) => onToggle(s.key, e.ctrlKey || e.metaKey || e.shiftKey)}
            aria-pressed={!isHidden}
            title={`${isHidden ? 'Click to show' : 'Click to hide'} · Ctrl+click to show only this series`}
          >
            <span className={styles.swatch} style={{ background: s.color }} />
            <span className={styles.name}>{s.name}</span>
            {ownScale.includes(s.key) && !isHidden && <span className={styles.note}>(own scale)</span>}
            {showStats && s.stats && !isHidden && (
              <span className={styles.stats}>
                {s.format(s.stats.last)}
                <span className={styles.note}>
                  {' '}
                  min {s.format(s.stats.min)} · max {s.format(s.stats.max)}
                </span>
              </span>
            )}
          </button>
        );
      })}

      {markers.anomaly && (
        <span className={styles.key}>
          <span className={styles.band} style={{ background: anomalyColor }} /> detected anomaly
        </span>
      )}
      {markers.zscore && (
        <span className={styles.key}>
          <span className={styles.triangle} /> z-score flag
        </span>
      )}
      {markers.labels && (
        <span className={styles.key}>
          <span className={styles.strip} /> labelled anomaly
        </span>
      )}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  legend: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing(1.5),
    overflowY: 'auto',
    fontSize: theme.typography.bodySmall.fontSize,
    padding: theme.spacing(0, 0.5),
  }),
  item: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    height: 20,
    padding: 0,
    border: 'none',
    background: 'none',
    color: theme.colors.text.primary,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    '&:hover': { color: theme.colors.text.maxContrast },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}`, outlineOffset: 1 },
  }),
  itemHidden: css({
    opacity: 0.45,
    textDecoration: 'line-through',
  }),
  swatch: css({
    width: 14,
    height: 4,
    borderRadius: 2,
  }),
  name: css({
    maxWidth: 260,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  }),
  stats: css({
    fontVariantNumeric: 'tabular-nums',
    fontWeight: theme.typography.fontWeightMedium,
  }),
  note: css({
    color: theme.colors.text.secondary,
    fontWeight: theme.typography.fontWeightRegular,
  }),
  key: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    height: 20,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
  }),
  band: css({
    width: 10,
    height: 12,
    opacity: 0.35,
    borderRadius: 1,
  }),
  triangle: css({
    width: 0,
    height: 0,
    borderLeft: '5px solid transparent',
    borderRight: '5px solid transparent',
    borderBottom: `8px solid ${theme.colors.warning.main}`,
  }),
  strip: css({
    width: 12,
    height: 4,
    background: theme.colors.text.primary,
    opacity: 0.55,
  }),
});
