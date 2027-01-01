import { getNiceTickValues } from 'recharts';

// Keep click, impression, CTR and position series on independent five-tick axes.
export function axisMax(peak: number) {
  if (!Number.isFinite(peak) || peak <= 0) return 4;
  const ticks = getNiceTickValues([0, peak], 5);
  const top = ticks.at(-1);
  return top && Number.isFinite(top) && top >= peak ? top : peak;
}

// Reserve space for the visible click axis when clicks lead the selection.
// Tick labels use the same 11px tabular figures as the chart.
export function searchAxis(rows: { clicks?: number; prev_clicks?: number }[], compare: boolean) {
  const peak = rows.reduce((n, r) => Math.max(n, r.clicks || 0, compare ? r.prev_clicks || 0 : 0), 0);
  const cap = axisMax(peak);
  const labels = Array.from({ length: 5 }, (_, i) => String((cap * (4 - i)) / 4));
  const length = Math.max(...labels.map((x) => x.length));
  return { cap, left: Math.min(78, 14 + Math.ceil(length * 7.1328125)) };
}

// Indexes are shared with the daily values and hover targets. Only the label at
// the far edge moves inward, so the last date is visible even on a 7-day chart.
export function dayTicks(length: number, width: number, left: number, plotWidth: number) {
  if (!Number.isInteger(length) || length < 1 || width < 1) return [];
  const step = Math.max(1, Math.floor(length / 7));
  const halfLabel = 16.25;
  const ticks: { index: number; position: number }[] = [];
  for (let index = 0; index < length; index += step) {
    const raw = left + (length === 1 ? 0.5 : index / (length - 1)) * plotWidth;
    const position = Math.max(halfLabel, Math.min(raw, width - halfLabel));
    const previous = ticks.at(-1);
    if (!previous || position - previous.position >= 33) ticks.push({ index, position });
  }
  return ticks;
}

// These reports retain a date slot on days with no value for the selected
// indicator. Keep the last tick, and work backwards with space for each label.
export function platformTicks(length: number, width: number, left: number, plotWidth: number) {
  if (!Number.isInteger(length) || length < 1 || width < 1) return [];
  const ticks: { index: number; position: number }[] = [];
  for (let index = length - 1; index >= 0; index--) {
    const raw = left + (length === 1 ? 0.5 : index / (length - 1)) * plotWidth;
    const position = Math.max(17.7265625, Math.min(raw, width - 17.7265625));
    if (!ticks.length || ticks.at(-1)!.position - position >= 70) ticks.push({ index, position });
  }
  return ticks.reverse();
}

export type StackKind = 'rank' | 'brand' | 'movement';
export function toggleBand(hidden: number[], index: number, total: number) {
  if (index < 0 || index >= total) return hidden;
  if (hidden.includes(index)) return hidden.filter((k) => k !== index);
  return hidden.length < total - 1 ? [...hidden, index] : hidden;
}
export function bandLayout(width: number, n: number, kind: StackKind, visible = 4) {
  const axis = kind === 'rank',
    brand = kind === 'brand';
  const left = axis ? (visible === 1 ? 29 : 36) : 0,
    plot = Math.max(0, width - left - (axis ? 5 : 0));
  const step = plot / Math.max(1, n);
  const gap = step * (axis ? 0.2 : brand ? 0.16 : 0.22);
  const inner = step - 2 * gap;
  const bar = inner >= 1 ? Math.floor(inner) : inner;
  const height = axis ? 220 : brand ? 136 : 104;
  const top = axis ? 8 : brand ? 4 : 6;
  const base = height - (axis ? 32 : 0);
  return { left, plot, step, gap, bar, height, top, base };
}
export function bandTicks(n: number, step: number) {
  if (n <= 0 || step <= 0) return [];
  const stride = Math.max(1, Math.ceil(n / 7), Math.ceil(37 / step));
  return Array.from({ length: Math.ceil(n / stride) }, (_, i) => i * stride);
}
export function bandPath(x: number, y: number, w: number, h: number, round: boolean) {
  const r = round ? Math.min(h / 2, w / 2, 2) : 0;
  if (!r) return 'M ' + x + ',' + y + ' h ' + w + ' v ' + h + ' h -' + w + ' Z';
  return (
    'M' +
    x +
    ',' +
    (y + r) +
    'A ' +
    r +
    ',' +
    r +
    ',0,0,1,' +
    (x + r) +
    ',' +
    y +
    'L ' +
    (x + w - r) +
    ',' +
    y +
    'A ' +
    r +
    ',' +
    r +
    ',0,0,1,' +
    (x + w) +
    ',' +
    (y + r) +
    'L ' +
    (x + w) +
    ',' +
    (y + h) +
    'H ' +
    x +
    'Z'
  );
}
export function bandValues(values: number[], hidden: number[], cap: number, top: number, base: number) {
  let total = 0;
  return values.map((value, i) => {
    const visible = Number.isFinite(value) && value > 0 && !hidden.includes(i) ? value : 0;
    total += visible;
    return {
      y: base - (total / Math.max(1, cap)) * (base - top),
      height: (visible / Math.max(1, cap)) * (base - top),
      value: visible,
    };
  });
}
