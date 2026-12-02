import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';

export interface HoverRow {
  key: string;
  name: string;
  color: string;
  value: string;
  /** position of the point inside the plot, used for the highlight dot */
  x: number;
  y: number;
  flaggedByAutoencoder: boolean;
  flaggedByZScore: boolean;
  /** ground truth, when available */
  label?: boolean;
  /** autoencoder score divided by its threshold */
  scoreRatio?: number;
  reconstruction?: string;
}

interface Props {
  time: string;
  rows: HoverRow[];
  pinned: boolean;
  anomalyColor: string;
  anchorX: number;
  anchorY: number;
  containerWidth: number;
  containerHeight: number;
}

const WIDTH = 230;

export const HoverTooltip: React.FC<Props> = ({ time, rows, pinned, anomalyColor, anchorX, anchorY, containerWidth, containerHeight }) => {
  const styles = useStyles2(getStyles);
  const width = Math.min(WIDTH, containerWidth - 8);
  // open to the right of the cursor, flip to the left when there is no room
  const left = anchorX + 14 + width > containerWidth ? Math.max(4, anchorX - 14 - width) : anchorX + 14;
  const estimatedHeight = 30 + rows.length * 38;
  const top = Math.max(2, Math.min(anchorY - 10, containerHeight - estimatedHeight));

  return (
    <div className={styles.box} style={{ left, top, width }} data-testid="pulse-tooltip" role="tooltip">
      <div className={styles.time}>
        {time}
        {pinned && <span className={styles.pin}>pinned · click to release</span>}
      </div>
      {rows.map((row) => (
        <div key={row.key} className={styles.row}>
          <div className={styles.main}>
            <span className={styles.swatch} style={{ background: row.color }} />
            <span className={styles.name} title={row.name}>
              {row.name}
            </span>
            <span className={styles.value}>{row.value}</span>
          </div>
          {(row.scoreRatio !== undefined || row.flaggedByZScore || row.label !== undefined) && (
            <div className={styles.detail}>
              {row.scoreRatio !== undefined && (
                <span style={row.flaggedByAutoencoder ? { color: anomalyColor, fontWeight: 500 } : undefined}>
                  AI score {row.scoreRatio.toFixed(1)}× threshold
                  {row.reconstruction && row.flaggedByAutoencoder ? ` · reconstructed as ≈ ${row.reconstruction}` : ''}
                </span>
              )}
              {row.flaggedByZScore && <span> · z-score flag</span>}
              {row.label !== undefined && <span> · label: {row.label ? 'anomaly' : 'normal'}</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  box: css({
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: 2,
    background: theme.colors.background.elevated,
    border: `1px solid ${theme.colors.border.medium}`,
    borderRadius: theme.shape.radius.default,
    boxShadow: theme.shadows.z2,
    padding: theme.spacing(0.75, 1),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.primary,
  }),
  time: css({
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing(0.5),
    display: 'flex',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    fontVariantNumeric: 'tabular-nums',
  }),
  pin: css({
    fontStyle: 'italic',
    whiteSpace: 'nowrap',
  }),
  row: css({
    marginTop: theme.spacing(0.25),
  }),
  main: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
  }),
  swatch: css({
    width: 10,
    height: 3,
    borderRadius: 2,
    flexShrink: 0,
  }),
  name: css({
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  value: css({
    fontWeight: theme.typography.fontWeightMedium,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  }),
  detail: css({
    color: theme.colors.text.secondary,
    paddingLeft: 16,
    lineHeight: 1.3,
  }),
});
