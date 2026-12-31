import { area, line, curveMonotoneX } from 'victory-vendor/d3-shape';
import type { Obj } from './data';

type Sample = number | null;
const valid = (v: Sample): v is number => v != null && Number.isFinite(v);

// Use the main chart's x positions and scale. Each continuous run closes to its own baseline.
export function trendArea(values: Sample[], x: (i: number) => number,
  y: (v: number) => number, baseline: number) {
  return area<Sample>().defined(valid).curve(curveMonotoneX)
    .x((_, i) => x(i)).y0(baseline).y1(v => y(v!))(values) || '';
}

export const plotWidth = 252, plotHeight = 64;
export function tileTrend(rows: Obj[], metric: string) {
  const values: Sample[] = rows.map(r => r.missing || !Number.isFinite(r[metric]) ? null : r[metric]);
  const observed = values.filter(valid);
  const lo = Math.min(...observed), hi = Math.max(...observed);
  const x = (i: number) => values.length < 2 ? plotWidth / 2 : 2 + i * (plotWidth - 4) / (values.length - 1);
  const y = (v: number) => {
    if (hi === lo) return v === 0 ? plotHeight - 3 : plotHeight / 2;
    const t = metric === 'position' ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo);
    return (lo === 0 ? 61 : 53) * (1 - t) + 5 * t;
  };
  const draw = line<Sample>().defined(valid).curve(curveMonotoneX)
    .x((_, i) => x(i)).y(v => y(v!));
  const dots: { x: number; y: number; partial: boolean }[] = [];
  values.forEach((v, i) => {
    if (valid(v) && !valid(values[i-1]) && !valid(values[i+1]))
      dots.push({ x: x(i), y: y(v), partial: !!rows[i].partial });
  });
  // Google marks the unfinalized suffix, including the join with the last finalized sample.
  const start = rows.findIndex(r => r.partial);
  return {
    x, y, values, dots,
    solid: draw(start < 0 ? values : values.map((v, i) => i < start ? v : null)) || '',
    partial: start < 0 ? '' : draw(values.map((v, i) => i >= start - 1 ? v : null)) || '',
    fill: trendArea(values, x, y, plotHeight),
  };
}
