import React, { useMemo, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2, PanelProps } from '@grafana/data';
import { locationService, PanelDataErrorView } from '@grafana/runtime';
import { Icon, useStyles2, useTheme2 } from '@grafana/ui';

import { buildCards, gridFor, RoomCard, sparkPoints } from '../rooms';
import { AUTHOR, RoomOptions, STUDENT_NO } from '../types';

interface Props extends PanelProps<RoomOptions> {}

const FOOTER_HEIGHT = 18;
const GAP = 8;
const SPARK_HEIGHT = 26;

const TREND_ICON = { up: 'arrow-up', down: 'arrow-down', steady: 'minus' } as const;
const TREND_TEXT = { up: 'rising', down: 'falling', steady: 'steady' } as const;

export const RoomStatusPanel: React.FC<Props> = ({ options, data, width, height, fieldConfig, id, replaceVariables }) => {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  const [localSelection, setLocalSelection] = useState<string>();

  const cards = useMemo(() => buildCards(data.series, theme, options.labelName), [data.series, theme, options.labelName]);

  // current value of the dashboard variable, to highlight the matching card
  const variableValue = options.variableName ? replaceVariables(`\${${options.variableName}}`) : undefined;

  const footer = (
    <div className={styles.footer} style={{ height: FOOTER_HEIGHT }} data-testid="room-footer">
      <span>
        Developed by <strong>{AUTHOR}</strong>
        {width >= 300 && <> · {STUDENT_NO}</>}
      </span>
      {width >= 420 && <span>Room Status</span>}
    </div>
  );

  if (cards.length === 0) {
    return (
      <div className={styles.wrapper} style={{ width, height }} data-testid="room-status-panel">
        <div className={styles.empty}>
          <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} needsNumberField />
        </div>
        {footer}
      </div>
    );
  }

  const gridHeight = height - FOOTER_HEIGHT - 4;
  const { columns, cardHeight } = gridFor(cards.length, width, gridHeight, options.minCardWidth, GAP);
  const cardWidth = (width - (columns - 1) * GAP) / columns;
  // what fits on a card depends on its height
  const showSparkline = options.showSparkline && cardHeight >= 104;
  const showRange = options.showRange && cardHeight >= 78 && cardWidth >= 150;
  const valueSize = Math.round(Math.min(34, cardWidth * 0.2, Math.max(16, cardHeight * 0.26)));

  const isActive = (card: RoomCard) =>
    options.variableName && card.variableValue !== undefined ? card.variableValue === variableValue : card.key === localSelection;

  const onCardClick = (card: RoomCard) => {
    if (options.variableName && card.variableValue !== undefined) {
      // updates ?var-<name>=... in the URL, every panel that uses the variable reloads
      locationService.partial({ [`var-${options.variableName}`]: card.variableValue }, true);
    }
    setLocalSelection(card.key === localSelection ? undefined : card.key);
  };

  return (
    <div className={styles.wrapper} style={{ width, height }} data-testid="room-status-panel">
      <div
        className={styles.grid}
        style={{ height: gridHeight, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: cardHeight, gap: GAP }}
        data-columns={columns}
        data-testid="room-grid"
      >
        {cards.map((card) => {
          const active = isActive(card);
          return (
            <button
              key={card.key}
              type="button"
              className={cx(styles.card, active && styles.cardActive)}
              style={{ borderLeftColor: card.color }}
              onClick={() => onCardClick(card)}
              aria-pressed={Boolean(active)}
              title={options.variableName ? `Show ${card.name} on the dashboard` : card.name}
            >
              <span className={styles.name}>{card.name}</span>
              <span className={styles.valueRow}>
                <span className={styles.value} style={{ color: card.color, fontSize: valueSize }}>
                  {card.text}
                </span>
                <span className={styles.trend} title={`Trend: ${TREND_TEXT[card.trend]}`} data-trend={card.trend}>
                  <Icon name={TREND_ICON[card.trend]} size="sm" />
                </span>
              </span>
              {showSparkline && card.spark.length > 1 && (
                <svg
                  className={styles.spark}
                  width="100%"
                  height={SPARK_HEIGHT}
                  viewBox={`0 0 100 ${SPARK_HEIGHT}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  data-testid="room-sparkline"
                >
                  <polyline
                    points={sparkPoints(card.spark, 100, SPARK_HEIGHT)}
                    fill="none"
                    stroke={card.color}
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
              {showRange && (
                <span className={styles.range}>
                  min {card.min} · max {card.max}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {footer}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    fontFamily: theme.typography.fontFamily,
  }),
  grid: css({
    display: 'grid',
    overflowY: 'auto',
    alignContent: 'start',
  }),
  card: css({
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 2,
    minWidth: 0,
    textAlign: 'left',
    padding: theme.spacing(0.75, 1.25),
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderLeft: '4px solid',
    borderRadius: theme.shape.radius.default,
    color: theme.colors.text.primary,
    cursor: 'pointer',
    overflow: 'hidden',
    [theme.transitions.handleMotion('no-preference')]: {
      transition: 'transform 120ms ease, box-shadow 120ms ease, background 120ms ease',
    },
    '&:hover': {
      background: theme.colors.emphasize(theme.colors.background.secondary, 0.03),
      boxShadow: theme.shadows.z2,
      transform: 'translateY(-1px)',
    },
    '&:focus-visible': {
      outline: `2px solid ${theme.colors.primary.main}`,
      outlineOffset: 1,
    },
  }),
  cardActive: css({
    borderColor: theme.colors.primary.border,
    background: theme.colors.action.selected,
    boxShadow: `inset 0 0 0 1px ${theme.colors.primary.border}`,
  }),
  name: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  }),
  valueRow: css({
    display: 'flex',
    alignItems: 'baseline',
    gap: theme.spacing(0.75),
  }),
  value: css({
    fontWeight: theme.typography.fontWeightMedium,
    fontVariantNumeric: 'tabular-nums',
    lineHeight: 1.15,
    whiteSpace: 'nowrap',
  }),
  trend: css({
    color: theme.colors.text.secondary,
  }),
  spark: css({
    display: 'block',
    opacity: 0.85,
  }),
  range: css({
    fontSize: 11,
    color: theme.colors.text.secondary,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  }),
  empty: css({
    flex: 1,
    minHeight: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }),
  footer: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 'auto',
    padding: theme.spacing(0, 0.5),
    fontSize: 11,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    strong: {
      color: theme.colors.text.primary,
      fontWeight: theme.typography.fontWeightMedium,
    },
  }),
});
