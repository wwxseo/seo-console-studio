// A missing GSC row is not evidence of zero clicks. Only compare observed points.
export type Point = { clicks: number; impressions: number; position?: number | null };
export type Level =
  | 'severe'
  | 'continuous'
  | 'decline'
  | 'mild'
  | 'sudden'
  | 'recovering'
  | 'insufficient'
  | 'stable';
export type Signal = 'ranking' | 'visibility' | 'ctr' | 'mixed';
export type Trend = (Point | null)[];
export function validPoint(value: any): Point | null {
  return value &&
    Number.isFinite(value.clicks) &&
    value.clicks >= 0 &&
    Number.isFinite(value.impressions) &&
    value.impressions > 0
    ? value
    : null;
}

export function meanPoint(a: Point, b: Point): Point {
  return {
    clicks: (a.clicks + b.clicks) / 2,
    impressions: (a.impressions + b.impressions) / 2,
    position:
      a.position && b.position
        ? (a.position * a.impressions + b.position * b.impressions) / (a.impressions + b.impressions)
        : null,
  };
}
export const ctrOf = (p: Point) => (p.clicks * 100) / p.impressions;
export const pctChange = (value: number, base: number) => (base > 0 ? ((value - base) * 100) / base : null);

function signal(base: Point, last: Point): Signal {
  if (base.position && last.position && last.position - base.position >= 2) return 'ranking';
  if (last.impressions <= base.impressions * 0.8) return 'visibility';
  if (base.clicks && ctrOf(last) <= ctrOf(base) * 0.8) return 'ctr';
  return 'mixed';
}

export function assess(series: Trend, minLoss = 5, rolling = false, minBase = 5) {
  const end = series.length - 1,
    last = series[end],
    prev = series[end - 1],
    earlier = series[end - 2];
  const unknown = {
    level: 'insufficient' as Level,
    base: null,
    start: -1,
    width: 0,
    clicks_lost: null,
    drop_pct: null,
    priority: 0,
    signal: null,
    consecutive: false,
  };
  if (!last || !prev || (!rolling && end >= 2 && !earlier)) return unknown;
  let start = rolling || end === 1 ? end - 1 : end - 2;
  let base = series[start]!,
    width = 1;
  // Longer histories use the best supported two-month mean. Do not bridge gaps
  // or accept an isolated spike when the adjacent month has <50% of its clicks.
  if (!rolling && end >= 3) {
    for (let i = end - 2; i >= 0; i--) {
      const a = series[i],
        b = series[i + 1];
      if (!a || !b) break;
      if (Math.min(a.clicks, b.clicks) * 2 < Math.max(a.clicks, b.clicks)) continue;
      const candidate = meanPoint(a, b);
      if (width === 1 || candidate.clicks > base.clicks) {
        start = i;
        width = 2;
        base = candidate;
      }
    }
  }
  if (base.clicks < Math.max(minBase, 1)) return unknown;
  const loss = base.clicks - last.clicks,
    drop = (loss * 100) / base.clicks;
  const consecutive =
    !!earlier &&
    earlier.clicks > prev.clicks &&
    prev.clicks > last.clicks &&
    (earlier.clicks - last.clicks) * 100 >= earlier.clicks * 20 &&
    earlier.clicks - last.clicks >= minLoss;
  const recovering =
    !!earlier &&
    earlier.clicks - prev.clicks >= minLoss &&
    prev.clicks * 100 <= earlier.clicks * 80 &&
    last.clicks > prev.clicks &&
    last.clicks * 100 >= prev.clicks * 110;
  let level: Level = 'stable';
  if (!rolling && recovering) level = 'recovering';
  else if (loss >= minLoss && drop >= 10) {
    if (rolling && drop >= 40) level = 'sudden';
    else if (!rolling && drop >= 50) level = 'severe';
    else if (!rolling && consecutive) level = 'continuous';
    else level = drop >= 20 ? 'decline' : 'mild';
  }
  const actionable = level !== 'stable' && level !== 'recovering';
  const weight = level === 'severe' || level === 'sudden' ? 1.5 : level === 'continuous' ? 1.25 : 1;
  return {
    level,
    base,
    start,
    width,
    clicks_lost: Math.max(0, loss),
    drop_pct: +Math.max(0, drop).toFixed(1),
    consecutive: !rolling && consecutive,
    priority: actionable ? loss * weight : 0,
    signal: actionable ? signal(base, last) : null,
  };
}
export function observedSlope(series: Trend) {
  const points = series.flatMap((p, i) => (p ? [{ x: i, y: p.clicks }] : []));
  if (points.length < 2) return null;
  const center = points.reduce((n, p) => n + p.x, 0) / points.length;
  return +(
    points.reduce((n, p) => n + (p.x - center) * p.y, 0) / points.reduce((n, p) => n + (p.x - center) ** 2, 0)
  ).toFixed(3);
}
export function queryLoss(batches: Array<Map<string, Point>>) {
  const first = batches[0],
    current = batches.at(-1)!;
  const items = [];
  let unmatched = 0;
  for (const [query, p] of first) {
    const now = current.get(query),
      second = batches.length === 3 ? batches[1].get(query) : p;
    if (!now || !second) {
      if (p.clicks > 0) unmatched++;
      continue;
    }
    const base = meanPoint(p, second);
    if (base.clicks > now.clicks) items.push({ query, base, now, lost: base.clicks - now.clicks });
  }
  return { items: items.sort((a, b) => b.lost - a.lost), unmatched };
}
