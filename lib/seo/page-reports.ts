import {
  assess,
  ctrOf,
  observedSlope,
  validPoint,
  loadRecentPeriods,
  recentMetrics,
  type RecentData,
  type Trend,
} from './decay-model';
import { monthIdentity, monthMatches } from '../../components/console/monthly';
import { type Item, dateAt, read } from './store';
import { Issue } from './provider';
import {
  type Runner,
  type Range,
  period,
  prior,
  metrics,
  byClicks,
  pathOf,
  pctDelta,
  emptyPoint,
} from './source-query';
import { summarize, span } from './warehouse';
import { QueryPages, NewPageRows } from '../../components/console/discovery';
import { remapPages } from '../../components/console/migration-model';

export const language = (page: string) => {
  try {
    const u = new URL(page),
      part = u.pathname.split('/')[1];
    return /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(part) ? '/' + part.toLowerCase() : '__other__';
  } catch {
    return '__other__';
  }
};
export async function countries(q: Runner, a: Range, b: Range) {
  const [pages, old, countries, prior] = await Promise.all([
    q.read(['page'], a),
    q.optional(['page'], b),
    q.read(['country'], a, 500),
    q.optional(['country'], b, 500),
  ]);
  function grouped(list: Item[]) {
    const map = new Map<string, Item[]>();
    for (const page of list) {
      const lang = language(page.page);
      if (!map.has(lang)) map.set(lang, []);
      map.get(lang)!.push(page);
    }
    return map;
  }
  const groups = grouped(pages),
    past = grouped(old);
  const countryMap = new Map(prior.map((v) => [v.country, v])),
    total = summarize(countries).clicks;
  return {
    current_period: a,
    previous_period: b,
    groups: Array.from(groups.entries(), ([group_name, list]) => {
      const now = summarize(list),
        before = summarize(past.get(group_name) || []);
      return {
        group_name,
        page_count: list.length,
        ...metrics(now, before),
        clicks_change: now.clicks - before.clicks,
        impressions_change: now.impressions - before.impressions,
      };
    }).sort(byClicks),
    country_count: countries.length,
    countries: countries.map((r) => ({
      country: r.country,
      ...metrics(r, countryMap.get(r.country)),
      click_share: total ? (100 * r.clicks) / total : null,
    })),
    group_name_legend: '语言目录按网址前缀识别',
    country_legend: 'Search Console',
  };
}
export async function pageReports(
  q: Runner,
  a: Range,
  b: Range,
  name: string,
  args: Item,
  urls: Set<string>,
) {
  const limit = args.limit || 20,
    noLocale = !!args.exclude_locale_prefix,
    useMap = !!args.sitemap_only;
  let locale = 0,
    other = 0;
  const include = (x: Item) => {
    if (noLocale && language(x.page) !== '__other__') {
      locale++;
      return false;
    }
    if (useMap && urls.size && !urls.has(x.page.split('#')[0])) {
      other++;
      return false;
    }
    return true;
  };
  const common = () => ({
    exclude_locale_prefix: noLocale,
    sitemap_only: useMap,
    sitemap_filter_status: useMap ? (urls.size ? 'applied' : 'not_configured') : 'not_requested',
    locale_excluded_count: locale,
    non_sitemap_excluded_count: other,
  });
  if (name === 'get_core_update_impact') {
    const [left, right, lt, rt] = await Promise.all([
      q.read(['page'], b),
      q.read(['page'], a),
      q.optional(['date'], b, 500),
      q.optional(['date'], a, 500),
    ]);
    const cur = new Map(right.filter(include).map((p) => [p.page, p])),
      old = new Map(left.filter(include).map((p) => [p.page, p]));
    const rows = [...new Set([...cur.keys(), ...old.keys()])].map((page) => {
      const x = cur.get(page) || emptyPoint,
        y = old.get(page) || emptyPoint;
      return {
        page,
        path: pathOf(page),
        before_clicks: y.clicks,
        after_clicks: x.clicks,
        click_delta: x.clicks - y.clicks,
        click_change_pct: pctDelta(x.clicks, y.clicks),
        before_position: y.position,
        after_position: x.position,
      };
    });
    const x = summarize(rt.length ? rt : right),
      y = summarize(lt.length ? lt : left);
    return {
      ...common(),
      update: {
        start: args.update_date,
        end: args.update_end || args.update_date,
        before_period: b,
        after_period: a,
      },
      totals: {
        before_clicks: y.clicks,
        after_clicks: x.clicks,
        click_change_pct: pctDelta(x.clicks, y.clicks),
        before_impressions: y.impressions,
        after_impressions: x.impressions,
        impression_change_pct: pctDelta(x.impressions, y.impressions),
      },
      winners: rows
        .filter((i) => i.click_delta > 0)
        .sort((l, r) => r.click_delta - l.click_delta)
        .slice(0, limit),
      losers: rows
        .filter((i) => i.click_delta < 0)
        .sort((l, r) => l.click_delta - r.click_delta)
        .slice(0, limit),
      total_pages_analyzed: rows.length,
      truncated: rows.length > limit,
    };
  }
  if (name === 'get_new_pages') {
    const base = period(Math.min(365, 480 - span(a.start, a.end)), dateAt(-1, a.start));
    const [old, cur, days] = await Promise.all([
      q.read(['page'], base),
      q.read(['page', 'date'], a, q.live ? 50000 : 180000),
      q.optional(['date'], a, 500),
    ]);
    const build = new NewPageRows(
      q.site,
      noLocale,
      new Set(old.filter((r) => r.impressions > 0).map((r) => r.page)),
      a,
    );
    build.append(cur.filter(include));
    const pages = build.pages(),
      active = pages.filter((p) => p.clicks > 0),
      wait = active
        .map((p) => p.days_to_first_click)
        .filter((x): x is number => x != null)
        .sort((x, y) => x - y),
      mid = Math.floor(wait.length / 2);
    return {
      ...common(),
      window: a,
      baseline: base,
      new_pages: pages.length,
      with_clicks: active.length,
      new_clicks: summarize(active).clicks,
      site_clicks: days.length ? summarize(days).clicks : null,
      median_days_to_first_click: !wait.length
        ? null
        : wait.length % 2
          ? wait[mid]
          : (wait[mid - 1] + wait[mid]) / 2,
      pages: pages.slice(0, args.limit || 20).map(({ daily, ...r }) => r),
      truncated: pages.length > limit,
      baseline_truncated: q.info.truncated,
    };
  }
  const table = new QueryPages(q.site, noLocale);
  const list = await q.read(['query', 'page'], a);
  table.append(list.filter(include));
  const base = { ...common(), days_analyzed: span(a.start, a.end) };
  if (name === 'get_cannibalization') {
    const out = table.cannibals(args.min_impressions ?? 10),
      chosen = out.rows.slice(0, limit);
    return {
      ...base,
      cannibalized_query_count: out.rows.length,
      returned_count: chosen.length,
      queries: chosen.map((r) => ({
        ...r,
        pages: r.pages.map((x: Item) => ({ ...x, path: pathOf(x.url) })),
      })),
      product_article_excluded: out.excluded,
      truncated: out.rows.length > limit,
    };
  }
  const lo = args.min_position ?? 3,
    hi = args.max_position ?? 20,
    min = args.min_impressions ?? 1;
  const rows = table.opportunities(lo, hi).filter((r) => r.impressions >= min);
  return {
    ...base,
    position_range: [lo, hi],
    min_impressions_filter: min,
    striking_query_count: rows.length,
    returned_count: Math.min(rows.length, limit),
    truncated: rows.length > limit,
    queries: rows.slice(0, limit).map(({ urls, ...r }) => ({ ...r, best_page_path: pathOf(r.best_page) })),
  };
}

export function monthIntervals(end: string, n: number) {
  const d = new Date(end + 'T00:00:00Z');
  const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  if (dateAt(1, end).endsWith('-01')) month.setUTCMonth(month.getUTCMonth() + 1);
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() - n + i, 1));
    const start = date.toISOString().slice(0, 10);
    date.setUTCMonth(date.getUTCMonth() + 1);
    return { start, end: dateAt(-1, date.toISOString().slice(0, 10)) };
  });
}
export async function decayReport(
  q: Runner,
  end: string,
  args: Item,
  urls: Set<string>,
  includeRecent = false,
) {
  const ranges = monthIntervals(end, args.months || 3);
  const months = ranges.map((r) => r.start.slice(0, 7));
  const allowed = args.sitemap_only === false || !urls.size ? null : new Set([...urls].map(monthIdentity));
  const data = new Map<string, Trend>();
  const n = months.length;
  const clipped: string[] = [];
  for (const [i, range] of ranges.entries()) {
    const rows = await q.read(['page'], range, 25000);
    if (rows.length >= 25000) clipped.push(months[i]);
    for (const r of rows) {
      if (!r.page || !monthMatches(r.page, allowed, !!args.exclude_locale_prefix)) continue;
      if (!data.has(r.page)) data.set(r.page, Array(n).fill(null));
      data.get(r.page)![i] = validPoint(r);
    }
  }
  // The portfolio rollup remains monthly. Do not multiply its provider requests per site.
  let recent: RecentData | null = null;
  let recentError = false;
  if (includeRecent && data.size) {
    try {
      recent = await loadRecentPeriods(end, (dimension, range) =>
        q.query([dimension], { start: range.start_date, end: range.end_date }, 25000),
      );
    } catch {
      // Keep the monthly report usable when the additional read is unavailable.
      recentError = true;
    }
  }
  let insufficient = 0,
    recovering = 0;
  const declining_pages = Array.from(data)
    .flatMap(([page, series]) => {
      const model = assess(series, args.min_clicks_lost ?? 5, false, args.min_first_clicks ?? 5);
      if (model.level === 'insufficient') insufficient++;
      if (model.level === 'recovering') recovering++;
      const first = model.base,
        last = series[n - 1];
      if (!first || !last || !model.priority) return [];
      const lost = first.clicks - last.clicks;
      return [
        {
          page,
          path: pathOf(page),
          first_month: months[model.start],
          baseline_months: months.slice(model.start, model.start + model.width),
          first_month_clicks: first.clicks,
          first_month_impressions: first.impressions,
          last_month: months[n - 1],
          last_month_clicks: last.clicks,
          last_month_impressions: last.impressions,
          clicks_lost: lost,
          drop_pct: model.drop_pct,
          delta_clicks: -lost,
          delta_pct: pctDelta(last.clicks, first.clicks),
          status: model.level,
          signal: model.signal,
          ...recentMetrics(model.priority, page, recent),
          historical_priority: model.priority,
          consecutive: model.consecutive,
          monthly_series: months.map((month, i) => ({
            month,
            clicks: series[i]?.clicks ?? null,
            impressions: series[i]?.impressions ?? null,
            position: series[i]?.position ?? null,
          })),
          trend_slope_clicks_per_month: observedSlope(series),
          avg_position_change_weighted:
            first.position && last.position ? +(last.position - first.position).toFixed(2) : null,
          avg_ctr_change_pct_weighted: pctDelta(ctrOf(last), ctrOf(first)),
          competing_pages_count: null,
          yoy_last_month_ratio:
            n >= 13 && series[n - 13]?.clicks ? last.clicks / series[n - 13]!.clicks : null,
          top_losing_queries: null,
        },
      ];
    })
    .sort((a, b) => b.priority - a.priority || b.clicks_lost - a.clicks_lost || a.page.localeCompare(b.page));
  const limit = args.limit || 500;
  const mostLost = declining_pages.reduce<(typeof declining_pages)[number] | undefined>(
    (top, x) => (!top || x.clicks_lost > top.clicks_lost ? x : top),
    undefined,
  );
  return {
    months_analyzed: months,
    data_window: {
      start_month: months[0],
      end_month: months.at(-1),
      months_analyzed: n,
      generated_at: new Date().toISOString(),
      monthly_rows_truncated: clipped.length ? clipped : q.info.truncated ? months : [],
    },
    page_count: data.size,
    insufficient_count: insufficient,
    recovering_count: recovering,
    ...(includeRecent
      ? {
          recent_periods: recent?.ranges ?? null,
          recent_data_status: !data.size
            ? 'empty'
            : recentError
              ? 'unavailable'
              : !recent
                ? 'gap'
                : recent.partial
                  ? 'partial'
                  : 'complete',
          recent_recovering_count: declining_pages.filter((r) => r.recent_status === 'recently_recovering')
            .length,
          review_count: declining_pages.filter((r) => r.priority > 0).length,
          review_clicks_lost: declining_pages.reduce(
            (sum, r) => (r.priority > 0 ? sum + r.clicks_lost : sum),
            0,
          ),
        }
      : {}),
    total_decay_count: declining_pages.length,
    total_clicks_lost: declining_pages.reduce((n, r) => n + r.clicks_lost, 0),
    top_page: mostLost?.page ?? null,
    top_page_clicks_lost: mostLost?.clicks_lost ?? 0,
    returned_count: Math.min(limit, declining_pages.length),
    truncated: declining_pages.length > limit || q.info.truncated,
    sitemap_filter_status:
      args.sitemap_only === false ? 'not_requested' : allowed ? 'applied' : 'not_configured',
    declining_pages: declining_pages.slice(0, limit),
    partial_failure: [
      'monthly_query_enrichment',
      ...(includeRecent && data.size && (!recent || recent.partial) ? ['recent_28d'] : []),
    ],
  };
}
export async function migrationReport(q: Runner, old: Runner, end: string, args: Item) {
  if (!args.migration_date || !args.old_site) return { configured: false };
  const date = args.migration_date,
    days = Math.min(args.days || 28, span(date, end));
  if (days < 1) throw new Issue(400, '迁移后还没有可比较的完整日期。');
  const before = period(days, dateAt(-1, date)),
    recent = period(days, end);
  const bounds = (prefix: string) =>
    prefix
      ? [
          {
            dimension: 'page',
            operator: 'includingRegex',
            expression: '^' + prefix.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&'),
          },
        ]
      : [];
  const [past, now, remain] = await Promise.all([
    old.query(['page'], before, 25000, bounds(args.old_prefix)),
    q.query(['page'], recent, 25000, bounds(args.new_prefix)),
    old.query(['page'], recent, 25000, bounds(args.old_prefix)),
  ]);
  const config = {
    old_site: old.site,
    old_prefix: args.old_prefix || '',
    new_prefix: args.new_prefix || '',
    migration_date: date,
    table: [],
    rules: '',
  };
  const rows = remapPages(config, q.site, past, now, remain),
    counts: Item = {};
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  const selected = rows.filter((r) => !args.status || args.status === 'all' || args.status === r.status);
  const avg = (r: Item) => {
    const t = summarize(r.rows);
    return { clicks_per_day: t.clicks / days, impressions_per_day: t.impressions / days };
  };
  return {
    settings: { ...config, date, rules: [] },
    url_map_rows: 0,
    same_pages: old.site === q.site,
    days_since_migration: span(date, end),
    before_window: { ...before, days },
    recent_window: { ...recent, days },
    totals: {
      before: avg(past),
      before_old: avg(past),
      recent: avg(now),
      recent_new: avg(now),
      recent_old: avg(remain),
    },
    counts,
    matched: selected.length,
    pages: args.view === 'summary' ? [] : selected.slice(0, args.limit || 20),
    truncated: !!past.has_more || !!now.has_more || !!remain.has_more || selected.length > (args.limit || 20),
  };
}
