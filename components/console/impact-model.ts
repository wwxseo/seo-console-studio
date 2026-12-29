import type { Obj } from './data';

export const phases = ['趋势基线', '更新前', '推送期', '更新后'];
export const notePhases = ['', '变更前', '', '变更后'];

// Notes have a single change date. The chart includes that day in the
// right-hand average. The comparison cards use the two complete windows
// returned by Search Console and omit the day of the change.
export function noteSeries(event: Obj) {
  const data: Obj[] = event.rows;
  const pivot = data.findIndex((r) => r.date >= event.start);
  const count = pivot < 0 ? data.length : pivot;
  const mean = (rows: Obj[]) =>
    rows.reduce((sum, r) => sum + (Number(r.clicks) || 0), 0) / Math.max(1, rows.length);
  const before = mean(data.slice(0, count)),
    after = mean(data.slice(count));
  const points = data.map((row, i) => ({
    date: String(row.date),
    value: Number(row.clicks) || 0,
    phase: i < count ? 1 : 3,
    before: i < count ? before : null,
    expected: i < count ? null : after,
  }));
  const segments = [
    ...(count ? [{ phase: 1, label: notePhases[1], from: 0, to: Math.min(count, points.length - 1) }] : []),
    ...(count < points.length
      ? [{ phase: 3, label: notePhases[3], from: count, to: points.length - 1 }]
      : []),
  ];
  return {
    points,
    segments,
    historic: points.map((r, i) => (i <= count ? r.value : null)),
    recent: points.map((r, i) => (i >= count ? r.value : null)),
    highest: points.reduce((m, r) => Math.max(m, r.value), 0),
  };
}

// The first post-update sample joins the two solid lines. The expectation
// has a break during the rollout, and is omitted for incomplete windows.
export function impactSeries(event: Obj) {
  const rows: Obj[] = event.rows.filter((d: Obj) => !event.waiting || d.date >= event.from);
  const points = rows.map((d: Obj) => {
    const phase =
      d.date < event.from ? 0 : d.date < event.start ? 1 : !event.end || d.date <= event.end ? 2 : 3;
    return {
      date: String(d.date),
      value: Number(d.clicks) || 0,
      phase,
      before: phase === 1 ? d.prev_clicks : null,
      expected: phase === 3 && !event.waiting ? d.prev_clicks : null,
    };
  });
  const firstAfter = points.findIndex((d) => d.phase === 3);
  const segments = phases.flatMap((label, phase) => {
    const from = points.findIndex((d) => d.phase === phase);
    if (from === -1) return [];
    const next = points.findIndex((d) => d.phase > phase);
    return [{ phase, label, from, to: next < 0 ? points.length - 1 : next }];
  });
  const historic = points.map((d, i) => (firstAfter === -1 || i <= firstAfter ? d.value : null));
  const recent = points.map((d, i) => (firstAfter !== -1 && i >= firstAfter ? d.value : null));
  const highest = points.reduce((max, d) => Math.max(max, d.value, d.expected ?? 0, d.before ?? 0), 0);
  return { points, segments, highest, historic, recent };
}

export function impactDates(length: number, width: number) {
  const labels: { index: number; x: number }[] = [];
  const last = width - 17.83203125;
  if (width < 72 || length < 1) return labels;
  for (let index = length - 1; index >= 0; index--) {
    const raw = 44 + (width - 52) * (length === 1 ? 0.5 : index / (length - 1));
    const x = Math.min(raw, last);
    if (!labels.length || labels[labels.length - 1].x - x >= 67.6640625) labels.push({ index, x });
  }
  return labels.reverse();
}

export function largestChanges(now: Obj[], before: Obj[], dim: string, limit = 15) {
  const prev = new Map(before.map((r) => [r[dim], r.clicks ?? 0]));
  const rows = now.map((r) => {
    const old = prev.get(r[dim]) ?? 0;
    prev.delete(r[dim]);
    return { key: r[dim], clicks: r.clicks ?? 0, prev_clicks: old, impact: (r.clicks ?? 0) - old };
  });
  for (const [key, old] of prev) rows.push({ key, clicks: 0, prev_clicks: old, impact: -old });
  return rows
    .filter((x) => x.impact !== 0)
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
    .slice(0, limit);
}
