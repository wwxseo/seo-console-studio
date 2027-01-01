type Row = Record<string, any>;
type Period = { start: string; end: string };
export function rankSample(
  daily: Row[],
  pages: Row[],
  queries: Row[],
  period: Period,
  date: (v: any) => string,
) {
  // Keep a single population throughout a period. Never weight a sample by site traffic.
  for (const [source, rows] of [
    ['traffic', daily],
    ['pages', pages],
    ['queries', queries],
  ] as const) {
    const points = new Map<string, { mass: number; weight: number }>();
    let mass = 0,
      weight = 0,
      count = 0;
    for (const r of rows) {
      const day = date(r.Date),
        n = Number(r.Impressions),
        pos = Number(r.AvgImpressionPosition);
      if (day < period.start || day > period.end || !(pos > 0 && n > 0 && Number.isFinite(pos * n))) continue;
      const point = points.get(day) || { mass: 0, weight: 0 };
      point.mass += n * pos;
      point.weight += n;
      points.set(day, point);
      mass += n * pos;
      weight += n;
      count++;
    }
    if (weight) return { source, position: mass / weight, count, weight, points };
  }
  return {
    source: 'none',
    position: null,
    count: 0,
    weight: 0,
    points: new Map<string, { mass: number; weight: number }>(),
  };
}
export function rankedTraffic(data: Row[], sample: ReturnType<typeof rankSample>, period: Period) {
  const rows = new Map<string, Row>();
  for (const r of data)
    if (r.date >= period.start && r.date <= period.end) rows.set(r.date, { ...r, position: null });
  for (const [date, p] of sample.points) {
    const row = rows.get(date) || { date, clicks: null, impressions: null, ctr: null };
    rows.set(date, { ...row, position: p.mass / p.weight, position_impressions: p.weight });
  }
  return Array.from(rows.values()).sort((a, b) => a.date.localeCompare(b.date));
}
