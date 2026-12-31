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

export type DecayPeriod = { start_date: string; end_date: string };
export type RecentData = {
  ranges: [DecayPeriod, DecayPeriod];
  values: [Map<string, Point>, Map<string, Point>];
  partial: boolean;
};

// Keep the browser and the single-site report on the same finalized pair of windows.
export async function loadRecentPeriods(
  cutoff: string,
  read: (dimension: 'date' | 'page', period: DecayPeriod) => Promise<Record<string, any>>,
): Promise<RecentData | null> {
  const offset = (n: number, end = cutoff) =>
    new Date(Date.parse(end + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const days = await read('date', { start_date: offset(-69), end_date: cutoff });
  const dates = new Set<string>();
  for (const { date } of days.rows || []) {
    if (date && date <= cutoff) dates.add(date);
  }
  const end = [...dates].sort().at(-1);
  if (!end || end < offset(-7)) return null;
  for (let i = 0; i < 56; i++) if (!dates.has(offset(-i, end))) return null;
  const ranges: RecentData['ranges'] = [
    { start_date: offset(-55, end), end_date: offset(-28, end) },
    { start_date: offset(-27, end), end_date: end },
  ];
  const parts = await Promise.all(ranges.map((range) => read('page', range)));
  function pages(part: Record<string, any>) {
    const map = new Map<string, Point>();
    for (const row of part.rows || []) {
      const point = validPoint(row);
      if (row.page && point) map.set(row.page, point);
    }
    return map;
  }
  return {
    ranges,
    values: [pages(parts[0]), pages(parts[1])],
    partial: parts.some((p) => !!(p.has_more || p.truncated)),
  };
}

// The monthly grade stays intact. Only a page with a qualifying loss can move out of review.
export function recentMetrics(priority: number, page: string, recent?: RecentData | null) {
  const before = recent?.values[0].get(page)?.clicks ?? null;
  const after = recent?.values[1].get(page)?.clicks ?? null;
  const delta = before != null && after != null ? after - before : null;
  const rising = priority > 0 && delta != null && delta > 0;
  return {
    previous_28d_clicks: before,
    clicks_28d: after,
    delta_28d_clicks: delta,
    change_28d_pct: before != null && after != null ? pctChange(after, before) : null,
    recent_status:
      delta == null
        ? 'unknown'
        : rising
          ? 'recently_recovering'
          : delta > 0
            ? 'up'
            : delta < 0
              ? 'down'
              : 'flat',
    priority: rising ? 0 : priority,
  };
}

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
