import type { Obj } from './data';
import { Observations, compileSummary } from './search-summary';
import { getNiceTickValues } from 'recharts';

export function rankDates(report?: Obj | null): string[] {
  if (!report?.period) return [];
  return [
    ...new Set<string>(
      (report.daily || [])
        .filter((r: Obj) => r.position > 0 && r.date >= report.period.start && r.date <= report.period.end)
        .map((r: Obj) => r.date),
    ),
  ].sort();
}

// Bing publishes position data on specific reporting dates, rather than on
// every date in the traffic graph. Read each distinct date once across periods.
export async function collectBing(
  current: Obj,
  previous: Obj | null,
  read: (date: string) => Promise<Obj>,
  cancelled: () => boolean = () => false,
) {
  const unique = [...new Set([...rankDates(current), ...rankDates(previous)])].sort();
  const samples = new Map<string, Obj>();
  for (let i = 0; i < unique.length; i += 2) {
    if (cancelled()) throw new Error('已刷新');
    await Promise.all(
      unique.slice(i, i + 2).map(async (date) => {
        const result = await read(date);
        if (
          result.site_url !== current.site_url ||
          result.bing_site !== current.bing_site ||
          result.period?.start !== date ||
          result.period?.end !== date
        )
          throw new Error('排名日期或站点不一致，请刷新。');
        samples.set(date, result);
      }),
    );
  }
  return buildBingWindow(current, previous, samples);
}
function windowRows(data: Obj, samples: Map<string, Obj>, key: 'query' | 'page') {
  const series = key === 'query' ? 'queries' : 'pages';
  const range = new Observations(data.period.start, data.period.end);
  for (const date of rankDates(data)) {
    const report = samples.get(date);
    if (!report) continue;
    const rows: Obj[] = report[series] || [];
    if (rows.length < report['total_' + series]) range.capped = true;
    range.add(
      rows.map((r) => ({
        query: r[key],
        date,
        clicks: r.clicks,
        position: r.position,
        impressions: r.impressions,
      })),
    );
  }
  if (data['total_' + series] != null && range.terms.size !== data['total_' + series]) range.capped = true;
  return range;
}
const pos = (o: { mass: number; impressions: number }) => o.mass / o.impressions;
const pct = (n: number, b: number) => (b ? 100 * (n / b - 1) : null);
// Bing converts the aggregated click ratio to two decimal places before the
// one-decimal tooltip formatter runs. Keep raw counts for all calculations.
export const bingListCtr = (clicks: number, impressions: number) =>
  impressions > 0 ? Math.round((10000 * clicks) / impressions) / 100 : null;
function list(now: Observations, prior: Observations | undefined, key: 'query' | 'page') {
  return Array.from(now.terms.values(), (r) => {
    const old = prior?.terms.get(r.query),
      prev = old ? pos(old) : null;
    return {
      [key]: r.query,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: bingListCtr(r.clicks, r.impressions),
      position: pos(r),
      ...(prior
        ? {
            prev_clicks: old?.clicks || 0,
            prev_impressions: old?.impressions || 0,
            prev_position: prev,
            prev_ctr: old ? bingListCtr(old.clicks, old.impressions) : null,
            click_change_pct: pct(r.clicks, old?.clicks || 0),
            position_change: prev == null ? null : pos(r) - prev,
          }
        : {}),
      first: r.first,
      last: r.last,
    };
  }).sort((a, b) => b.clicks - a.clicks);
}
function departed(now: Observations, prior: Observations | undefined, key: 'query' | 'page') {
  if (!prior) return undefined;
  return Array.from(prior.terms.values())
    .filter((r) => !now.terms.has(r.query))
    .map((r) => ({
      [key]: r.query,
      prev_position: pos(r),
      prev_clicks: r.clicks,
      prev_impressions: r.impressions,
    }))
    .sort((a, b) => b.prev_clicks - a.prev_clicks || b.prev_impressions - a.prev_impressions);
}
// Aggregate reports embed the adjacent period. Only reuse that comparison
// when its dates match. A missing key in a capped list is unknown.
export function aggregatePair(current: Obj, prior: Obj | null, series: 'queries' | 'pages') {
  const key = series === 'queries' ? 'query' : 'page';
  const rows: Obj[] = current[series] || [];
  if (
    prior?.period &&
    current.previous_period?.start === prior.period.start &&
    current.previous_period?.end === prior.period.end
  )
    return { rows, lost: current['lost_' + series] || [], total: current['total_lost_' + series] };
  const old: Obj[] = prior?.[series] || [];
  const index = new Map(old.map((r) => [r[key], r]));
  const seen = new Set(rows.map((r) => r[key]));
  const lost =
    rows.length === current['total_' + series]
      ? old
          .filter((v) => !seen.has(v[key]))
          .map((v) => ({
            [key]: v[key],
            prev_clicks: v.clicks,
            prev_impressions: v.impressions,
            prev_position: v.position,
            prev_ctr: v.ctr,
          }))
      : [];
  const full = prior && old.length === prior['total_' + series];
  return {
    lost,
    total: full && rows.length === current['total_' + series] ? lost.length : null,
    rows: rows.map((r) => {
      const prev = index.get(r[key]);
      return {
        ...r,
        prev_clicks: prev?.clicks ?? (full ? 0 : null),
        prev_impressions: prev?.impressions ?? (full ? 0 : null),
        prev_position: prev?.position ?? null,
        prev_ctr: prev?.ctr ?? null,
        click_change_pct: prev ? pct(r.clicks, prev.clicks) : null,
        impression_change_pct: prev ? pct(r.impressions, prev.impressions) : null,
        position_change: prev?.position && r.position ? r.position - prev.position : null,
      };
    }),
  };
}
export function buildBingWindow(current: Obj, previous: Obj | null, samples: Map<string, Obj>) {
  const q = windowRows(current, samples, 'query'),
    p = windowRows(current, samples, 'page');
  const prevQ = previous ? windowRows(previous, samples, 'query') : undefined;
  const prevP = previous ? windowRows(previous, samples, 'page') : undefined;
  // Do not turn missing records into gains or losses if any daily list was capped.
  const partial = q.capped || !!prevQ?.capped,
    pagesPartial = p.capped || !!prevP?.capped;
  const movements = partial ? null : compileSummary(q, prevQ);
  return {
    queries: partial
      ? previous
        ? aggregatePair(current, previous, 'queries').rows
        : current.queries
      : list(q, prevQ, 'query'),
    pages: pagesPartial
      ? previous
        ? aggregatePair(current, previous, 'pages').rows
        : current.pages
      : list(p, prevP, 'page'),
    movements,
    partial,
    pagesPartial,
    lost_queries: partial ? aggregatePair(current, previous, 'queries').lost : departed(q, prevQ, 'query'),
    lost_pages: pagesPartial ? aggregatePair(current, previous, 'pages').lost : departed(p, prevP, 'page'),
  };
}
export const responseGroups = ['c301', 'c302', 'c4xx', 'c5xx', 'other'] as const;
export function crawlSeries(rows: Obj[], key: string) {
  const points: Obj[] = [];
  for (let i = 0; i < rows.length; i++) {
    const values = rows
      .slice(Math.max(0, i - 6), i + 1)
      .map((d) => d[key])
      .filter((n) => Number.isFinite(n));
    const avg = values.length ? Math.round(values.reduce((a, n) => a + n, 0) / values.length) : null;
    points.push({
      ...rows[i],
      daily: rows[i][key] ?? null,
      avg,
      total: responseGroups.reduce((v, k) => v + (rows[i][k] || 0), 0),
    });
  }
  const peak = Math.max(0, ...points.map((x) => x.total));
  const max = peak ? getNiceTickValues([0, peak], 3).at(-1) || peak : 2;
  return { points, max };
}

export function crawlTicks(n: number, width: number) {
  const span = width - 54;
  if (n <= 0 || span <= 0) return [];
  const values: { index: number; position: number }[] = [];
  const center = (i: number) => 46 + ((i + 0.5) * span) / n;
  const last = Math.min(width - 17.7265625, center(n - 1));
  for (let i = n - 1; i >= 0; i--) {
    const x = i === n - 1 ? last : center(i);
    if (!values.length || values.at(-1)!.position - x >= 75.4) values.push({ index: i, position: x });
  }
  return values.reverse();
}
