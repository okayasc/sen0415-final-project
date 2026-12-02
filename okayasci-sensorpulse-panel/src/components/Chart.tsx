import React, { useId, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { dateTimeFormat, GrafanaTheme2 } from '@grafana/data';
import { TimeZone } from '@grafana/schema';
import { useStyles2, useTheme2 } from '@grafana/ui';

import { AnomalyInsight } from '../ai/insights';
import { SeriesDetection } from '../ai/detectAll';
import { buildYAxes } from '../chart/axes';
import { areaPath, linePath } from '../chart/path';
import { linearScale, timeAxis } from '../chart/scale';
import { medianStep, nearestIndex, PulseSeries } from '../data/series';
import { PulseOptions } from '../types';
import { HoverRow, HoverTooltip } from './HoverTooltip';

export interface ChartProps {
  width: number;
  height: number;
  series: PulseSeries[];
  results: Record<string, SeriesDetection>;
  insights: AnomalyInsight[];
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  xDomain: [number, number];
  timeZone: TimeZone;
  options: PulseOptions;
  anomalyColor: string;
  compact: boolean;
  onZoom?: (from: number, to: number) => void;
}

interface Hover {
  /** pixel inside the plot area */
  x: number;
  y: number;
  time: number;
}

const DRAG_THRESHOLD_PX = 6;
const AUTO_POINTS_BELOW = 40;

/**
 * UTC offset of the dashboard time zone at that moment.
 * It is read from the same formatter that writes the tick labels, so "browser", "utc"
 * and named zones (Europe/Istanbul, Asia/Kolkata...) all put the ticks on round local times.
 */
function utcOffsetMs(timeZone: TimeZone, at: number): number {
  const match = /^([+-])(\d\d):(\d\d)$/.exec(dateTimeFormat(at, { timeZone, format: 'Z' }));
  if (!match) {
    return 0;
  }
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return (match[1] === '-' ? -minutes : minutes) * 60000;
}

/** flag of a detector at a given time; detector arrays can lag one update behind a live series */
function flagAt(detection: SeriesDetection | undefined, kind: 'autoencoder' | 'zscore', time: number): boolean {
  const out = detection?.[kind];
  if (!detection || !out) {
    return false;
  }
  const i = nearestIndex(detection.times, time);
  return i >= 0 && detection.times[i] === time && Boolean(out.flags[i]);
}

export const Chart: React.FC<ChartProps> = (props) => {
  const { width, height, series, results, insights, selectedId, xDomain, timeZone, options, anomalyColor, compact } = props;
  const theme = useTheme2();
  const styles = useStyles2(getStyles);

  const [hover, setHover] = useState<Hover | null>(null);
  const [pinnedAt, setPinned] = useState<number | null>(null);
  // A pinned time can leave the visible range (live data scrolls on, the dashboard range changes).
  // The tooltip would then show the values of the nearest remaining point under the old time,
  // so a pin outside the x domain counts as released.
  const pinned = pinnedAt !== null && pinnedAt >= xDomain[0] && pinnedAt <= xDomain[1] ? pinnedAt : null;
  const [brush, setBrush] = useState<{ from: number; to: number } | null>(null);
  const dragStart = useRef<number | null>(null);
  const clipId = `pulse-clip-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const yTickCount = Math.max(2, Math.min(6, Math.floor(height / 45)));
  const provisional = useMemo(() => buildYAxes(series, 100, yTickCount), [series, yTickCount]);
  const primary = provisional.primary;

  // the left margin follows the longest tick label, so big numbers are not cut off
  const longestLabel = primary ? Math.max(...provisional.ticks.map((t) => primary.format(t).length), 2) : 2;
  const margin = { top: 8, right: 10, bottom: 20, left: Math.min(90, 10 + longestLabel * 6.5) };
  const plotW = Math.max(10, width - margin.left - margin.right);
  const plotH = Math.max(10, height - margin.top - margin.bottom);

  const axes = useMemo(() => buildYAxes(series, plotH, yTickCount), [series, plotH, yTickCount]);
  const x = useMemo(() => linearScale(xDomain, [0, plotW]), [xDomain, plotW]);
  const xAxis = useMemo(
    () => timeAxis(xDomain[0], xDomain[1], Math.max(2, Math.floor(plotW / (compact ? 70 : 90))), utcOffsetMs(timeZone, xDomain[0])),
    [xDomain, plotW, compact, timeZone]
  );

  const drawn = useMemo(
    () =>
      series.map((s) => {
        const y = axes.scales[s.key];
        const xs = s.times.map((t) => x(t));
        const ys = s.values.map((v) => (v === null ? null : y(v)));
        return { s, xs, ys };
      }),
    [series, axes, x]
  );

  const visibleKeys = useMemo(() => new Set(series.map((s) => s.key)), [series]);
  const bands = insights.filter((i) => visibleKeys.has(i.seriesKey));
  const halfStep = (series[0] ? medianStep(series[0].times) : 0) / 2;
  const clampX = (px: number) => Math.min(plotW, Math.max(0, px));

  /* ---------- mouse handling ---------- */

  /** time of the data point closest to the cursor */
  const snapTime = (time: number): number | null => {
    if (!primary || primary.times.length === 0) {
      return null;
    }
    return primary.times[nearestIndex(primary.times, time)];
  };

  const locate = (e: React.MouseEvent<SVGRectElement>): Hover => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = clampX(e.clientX - box.left);
    return { x: px, y: e.clientY - box.top, time: x.invert(px) };
  };

  const onMouseDown = (e: React.MouseEvent<SVGRectElement>) => {
    if (e.button === 0) {
      dragStart.current = locate(e).x;
    }
  };

  const onMouseMove = (e: React.MouseEvent<SVGRectElement>) => {
    const at = locate(e);
    setHover(at);
    if (dragStart.current !== null && Math.abs(at.x - dragStart.current) > DRAG_THRESHOLD_PX) {
      setBrush({ from: Math.min(dragStart.current, at.x), to: Math.max(dragStart.current, at.x) });
    }
  };

  const onMouseUp = (e: React.MouseEvent<SVGRectElement>) => {
    const at = locate(e);
    const start = dragStart.current;
    dragStart.current = null;

    if (brush && start !== null) {
      // drag = zoom the dashboard time range to the selection
      setBrush(null);
      props.onZoom?.(Math.round(x.invert(brush.from)), Math.round(x.invert(brush.to)));
      return;
    }
    // click on a detected event selects it, anywhere else pins / unpins the tooltip
    const hit = bands.find((b) => at.time >= b.from - halfStep && at.time <= b.to + halfStep);
    if (hit) {
      props.onSelect(hit.id === selectedId ? undefined : hit.id);
      return;
    }
    if (selectedId) {
      props.onSelect(undefined);
    }
    setPinned(pinned === null ? snapTime(at.time) : null);
  };

  const onMouseLeave = () => {
    setHover(null);
    setBrush(null);
    dragStart.current = null;
  };

  /* ---------- tooltip ---------- */

  const cursorTime = pinned ?? (hover ? snapTime(hover.time) : null);
  const tooltipRows: HoverRow[] = [];
  if (cursorTime !== null) {
    for (const s of series) {
      const i = nearestIndex(s.times, cursorTime);
      const value = i >= 0 ? s.values[i] : null;
      if (value === null) {
        continue;
      }
      const detection = results[s.key];
      const ae = detection?.autoencoder;
      const j = detection ? nearestIndex(detection.times, s.times[i]) : -1;
      const aligned = detection && j >= 0 && detection.times[j] === s.times[i];
      tooltipRows.push({
        key: s.key,
        name: s.name,
        color: s.color,
        value: s.format(value),
        x: x(s.times[i]),
        y: axes.scales[s.key](value),
        flaggedByAutoencoder: flagAt(detection, 'autoencoder', s.times[i]),
        flaggedByZScore: flagAt(detection, 'zscore', s.times[i]),
        label: s.labels?.[i],
        scoreRatio: aligned && ae && Number.isFinite(ae.scores[j]) ? ae.scores[j] / ae.threshold : undefined,
        reconstruction:
          aligned && ae?.reconstruction && Number.isFinite(ae.reconstruction[j]) ? s.format(ae.reconstruction[j]) : undefined,
      });
    }
  }
  const cursorX = cursorTime !== null ? x(cursorTime) : null;

  const showPoints = options.drawStyle === 'points' || options.showPoints || (series[0]?.times.length ?? 0) < AUTO_POINTS_BELOW;
  const fillOpacity = options.fillOpacity / 100;

  return (
    <div className={styles.wrapper} style={{ width, height }}>
      <svg width={width} height={height} role="img" aria-label="Time series chart" data-testid="sensor-pulse-chart">
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        <g transform={`translate(${margin.left},${margin.top})`}>
          {/* grid + axis labels */}
          {axes.ticks.map((tick) => {
            const y = primary ? axes.scales[primary.key](tick) : 0;
            return (
              <g key={`y${tick}`}>
                <line x1={0} x2={plotW} y1={y} y2={y} className={styles.grid} />
                <text x={-6} y={y} dy="0.32em" textAnchor="end" className={styles.tick}>
                  {primary?.format(tick)}
                </text>
              </g>
            );
          })}
          {xAxis.ticks.map((tick) => (
            <g key={`x${tick}`}>
              <line x1={x(tick)} x2={x(tick)} y1={0} y2={plotH} className={styles.grid} />
              <text x={x(tick)} y={plotH + 14} textAnchor="middle" className={styles.tick}>
                {dateTimeFormat(tick, { format: xAxis.format, timeZone })}
              </text>
            </g>
          ))}

          <g clipPath={`url(#${clipId})`}>
            {/* detected events: a band over the whole height */}
            {bands.map((band) => {
              const x0 = clampX(x(band.from - halfStep));
              const x1 = clampX(x(band.to + halfStep));
              const selected = band.id === selectedId;
              return (
                <rect
                  key={band.id}
                  data-testid="pulse-anomaly-band"
                  x={x0}
                  y={0}
                  width={Math.max(3, x1 - x0)}
                  height={plotH}
                  fill={anomalyColor}
                  fillOpacity={selected ? 0.28 : 0.13}
                  stroke={selected ? anomalyColor : 'none'}
                  strokeWidth={1}
                />
              );
            })}

            {/* ground truth from the data source: thin strip along the top */}
            {series.map((s) =>
              s.labels
                ? labelRuns(s.labels).map(([from, to]) => (
                    <rect
                      key={`${s.key}-label-${from}`}
                      data-testid="pulse-label-strip"
                      x={clampX(x(s.times[from] - halfStep))}
                      y={0}
                      width={Math.max(2, clampX(x(s.times[to] + halfStep)) - clampX(x(s.times[from] - halfStep)))}
                      height={4}
                      fill={theme.colors.text.primary}
                      fillOpacity={0.55}
                    />
                  ))
                : null
            )}

            {options.showThresholds &&
              primary?.thresholds.map((t) => {
                const y = axes.scales[primary.key](t.value);
                return (
                  <line key={`th${t.value}`} x1={0} x2={plotW} y1={y} y2={y} stroke={t.color} strokeDasharray="6 4" strokeWidth={1} />
                );
              })}

            {drawn.map(({ s, xs, ys }) => (
              <g key={s.key} data-testid="pulse-series">
                {options.drawStyle === 'area' && <path d={areaPath(xs, ys, plotH)} fill={s.color} fillOpacity={fillOpacity} stroke="none" />}
                {options.drawStyle !== 'points' && (
                  <path
                    d={linePath(xs, ys)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={options.lineWidth}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {showPoints &&
                  ys.map((y, i) =>
                    y === null ? null : <circle key={i} cx={xs[i]} cy={y} r={Math.max(1.5, options.lineWidth * 0.9)} fill={s.color} />
                  )}
              </g>
            ))}

            {/* points flagged by the detectors */}
            {drawn.map(({ s }) => {
              const detection = results[s.key];
              if (!detection) {
                return null;
              }
              const y = axes.scales[s.key];
              const main = detection.autoencoder ?? detection.zscore;
              const second = detection.autoencoder ? detection.zscore : undefined;
              return (
                <g key={`${s.key}-flags`}>
                  {main?.flags.map((flag, i) =>
                    flag && i < detection.values.length ? (
                      <circle
                        key={i}
                        cx={x(detection.times[i])}
                        cy={y(detection.values[i])}
                        r={3.2}
                        fill={anomalyColor}
                        stroke={theme.colors.background.primary}
                        strokeWidth={1}
                      />
                    ) : null
                  )}
                  {/* the baseline, when compared with the autoencoder: small triangles on the time axis */}
                  {second?.segments.map((segment) => {
                    const cx = x(detection.times[segment.peak]);
                    return (
                      <path
                        key={`z${segment.start}`}
                        data-testid="pulse-zscore-mark"
                        d={`M${cx - 4},${plotH}L${cx + 4},${plotH}L${cx},${plotH - 7}Z`}
                        fill={theme.colors.warning.main}
                      />
                    );
                  })}
                </g>
              );
            })}

            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={plotH}
                stroke={theme.colors.text.secondary}
                strokeWidth={1}
                strokeDasharray={pinned !== null ? undefined : '3 3'}
              />
            )}
            {tooltipRows.map((row) => (
              <circle key={row.key} cx={row.x} cy={row.y} r={4.5} fill={row.color} stroke={theme.colors.background.primary} strokeWidth={2} />
            ))}

            {brush && (
              <rect
                x={brush.from}
                y={0}
                width={brush.to - brush.from}
                height={plotH}
                fill={theme.colors.primary.main}
                fillOpacity={0.15}
                stroke={theme.colors.primary.border}
              />
            )}
          </g>

          <rect x={0} y={0} width={plotW} height={plotH} className={styles.frame} />

          {/* transparent layer on top that receives all mouse events of the plot */}
          <rect
            data-testid="pulse-overlay"
            x={0}
            y={0}
            width={plotW}
            height={plotH}
            fill="transparent"
            style={{ cursor: brush ? 'ew-resize' : 'crosshair' }}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onMouseLeave={onMouseLeave}
          />
        </g>
      </svg>

      {cursorTime !== null && cursorX !== null && tooltipRows.length > 0 && !brush && (
        <HoverTooltip
          time={dateTimeFormat(cursorTime, { format: 'YYYY-MM-DD HH:mm:ss', timeZone })}
          rows={tooltipRows}
          pinned={pinned !== null}
          anomalyColor={anomalyColor}
          anchorX={margin.left + cursorX}
          anchorY={margin.top + (hover?.y ?? 12)}
          containerWidth={width}
          containerHeight={height}
        />
      )}
    </div>
  );
};

/** [firstIndex, lastIndex] of every run of true values */
export function labelRuns(flags: boolean[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= flags.length; i++) {
    if (i < flags.length && flags[i]) {
      if (start === -1) {
        start = i;
      }
    } else if (start !== -1) {
      runs.push([start, i - 1]);
      start = -1;
    }
  }
  return runs;
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    position: 'relative',
    userSelect: 'none',
  }),
  grid: css({
    stroke: theme.colors.border.weak,
    strokeWidth: 1,
    shapeRendering: 'crispEdges',
  }),
  frame: css({
    fill: 'none',
    stroke: theme.colors.border.weak,
    shapeRendering: 'crispEdges',
    pointerEvents: 'none',
  }),
  tick: css({
    fill: theme.colors.text.secondary,
    fontSize: 11,
    fontFamily: theme.typography.fontFamily,
  }),
});
