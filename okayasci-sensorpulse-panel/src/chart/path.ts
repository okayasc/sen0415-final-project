const round = (n: number) => Math.round(n * 10) / 10;

/**
 * SVG path of a line through the points. A null y starts a new sub-path,
 * so gaps in the data stay gaps on the screen.
 */
export function linePath(xs: number[], ys: Array<number | null>): string {
  let d = '';
  let penDown = false;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || y === undefined || Number.isNaN(y)) {
      penDown = false;
      continue;
    }
    d += `${penDown ? 'L' : 'M'}${round(xs[i])},${round(y)}`;
    penDown = true;
  }
  return d;
}

/** same line, closed down to `baseY` so it can be filled */
export function areaPath(xs: number[], ys: Array<number | null>, baseY: number): string {
  let d = '';
  let start = -1;
  const close = (end: number) => {
    if (start !== -1) {
      d += `L${round(xs[end])},${round(baseY)}L${round(xs[start])},${round(baseY)}Z`;
      start = -1;
    }
  };
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || y === undefined || Number.isNaN(y)) {
      close(i - 1);
      continue;
    }
    d += `${start === -1 ? 'M' : 'L'}${round(xs[i])},${round(y)}`;
    if (start === -1) {
      start = i;
    }
  }
  close(xs.length - 1);
  return d;
}
