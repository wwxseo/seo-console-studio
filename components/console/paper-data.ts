import { path, loadData, byDay, day, rawArgs, queryless, type View, type Obj, type Filter } from './data';
import { pairQueries, alignRows } from './dashboard';
import { paperPath, reportIndex, reportNotes, partCache, scopeNotice } from './paper-model';
import { languageCalendar } from './intl-report';
import { collectMonths, buildMonthRows, monthIdentity } from './monthly';
import { QueryPages, NewPageRows, exactRE } from './discovery';

type PartRead = ReturnType<typeof partCache>;
const batch = 25000;
async function pages(q: Obj, use: (rows: Obj[]) => void, maximum = 4) {
  for (let i = 0; i < maximum; i++) {
    const a = await loadData('query_gsc', { ...q, row_limit: batch, start_row: batch * i });
    if (!Array.isArray(a.rows)) throw Error('返回数据不完整，请重试。');
    use(a.rows);
    if (!a.has_more || !a.rows.length) return true;
  }
  return false;
}
function dates(start: string, end: string) {
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return Array.from({ length: Math.max(0, days) }, (_, i) => day(i, start));
}
async function trends(view: View, key: string, items: string[], start: string, end: string) {
  const groups: string[][] = [];
  for (const item of items) {
    if (!item) continue;
    const tail = groups.at(-1);
    if (tail && exactRE([...tail, item]).length < 3800) tail.push(item);
    else groups.push([item]);
  }
  const calendar = dates(start, end);
  const index = new Map(calendar.map((v, i) => [v, i]));
  const result = new Map<string, number[]>(
    items.map((t) => [t, Array(calendar.length).fill(key === 'query' ? NaN : 0)]),
  );
  for (const group of groups) {
    const filter = { dimension: key, operator: 'includingRegex', expression: exactRE(group) };
    const q = rawArgs({ ...view, start, end, filters: [...view.filters, filter] }, [key, 'date']);
    await pages(q, (rows) => {
      for (const r of rows) {
        const a = result.get(r[key]),
          i = index.get(r.date);
        if (a && i != null) a[i] = (a[i] || 0) + r.impressions;
      }
    });
  }
  return result;
}
const short = (r: Obj, k: string) => ({
  key: k === 'page' ? paperPath(r.page) : r[k],
  clicks: r.clicks,
  prev: r.prev_clicks,
  impressions: r.impressions,
  position: r.position,
  prevPosition: r.prev_position,
});
async function heatmap(w: View, profile: Obj, lookup: PartRead) {
  const month = day(0).slice(0, 7);
  const months = Array.from({ length: 13 }, (_, i) => {
    const t = new Date(month + '-01T00:00:00Z');
    t.setUTCMonth(t.getUTCMonth() + i - 12);
    return t.toISOString().slice(0, 7);
  });
  let allowed: Set<string> | null = null;
  if (profile.sitemapDecay ?? true) {
    const d = await lookup('history', () => loadData('@baseline', { kind: 'history', site: w.site }));
    if (d?.rows?.length) allowed = new Set(d.rows.map((r: string[]) => monthIdentity(r[0])));
  }
  const periods = months.slice(0, -1);
  const data = await Promise.all(
    periods.map((m, i) =>
      lookup('month:' + m, async () => {
        const r = await loadData('query_gsc', {
          site_url: w.site,
          start_date: m + '-01',
          end_date: day(-1, months[i + 1] + '-01'),
          search_type: w.type,
          dimensions: ['page'],
          row_limit: 25000,
        });
        return r.rows as Obj[];
      }),
    ),
  );
  const rows = buildMonthRows(
    collectMonths(periods, data),
    periods,
    [],
    'clicks',
    allowed,
    !!profile.localeDecay,
  )
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  return {
    months: periods,
    total: rows.length,
    rows: rows
      .slice(0, 50)
      .map((r) => ({ path: paperPath(r.page), values: periods.map((m) => r[m]), total: r.total })),
  };
}
async function languages(view: View, summary: Obj) {
  const range = summary.current_period,
    calendar = byDay([], range.start, range.end),
    names = summary.groups.map((g: Obj) => g.group_name);
  if (!names.length) return { ...summary, daily: [] };
  const slices = await Promise.all(
    calendar
      .filter((_, i) => i % 30 === 0)
      .map(async (first, i) => {
        const q = {
          site_url: view.site,
          search_type: view.type,
          names,
          start_date: first.date,
          end_date: calendar[Math.min(i * 30 + 29, calendar.length - 1)].date,
        };
        const a = await loadData('@language-days', { ...q, start_row: 0 });
        if (!a.has_more) return a.rows;
        const b = await loadData('@language-days', { ...q, start_row: 25000 });
        return [...a.rows, ...b.rows];
      }),
  );
  const rows = languageCalendar(calendar, slices);
  return {
    groups: summary.groups,
    countries: summary.countries.slice(0, 20),
    country_count: summary.country_count,
    daily: rows.map((r) => ({ date: r.date, points: names.map((s: string) => r[s]?.clicks || 0) })),
  };
}
async function segmentDates(w: View, r: Obj) {
  const f: Filter = { dimension: r.dimension, operator: r.operator, expression: r.expression };
  const { a, b } = await pairQueries({ ...w, filters: [...w.filters, f] }, ['date'], 500);
  const curr = byDay(a.rows, a.start_date, a.end_date);
  const before = b ? byDay(b.rows, b.start_date, b.end_date) : [];
  function sum(arr: Obj[]) {
    const clicks = arr.reduce((n, v) => n + v.clicks, 0),
      impressions = arr.reduce((n, v) => n + v.impressions, 0);
    return {
      clicks,
      impressions,
      ctr: impressions ? (100 * clicks) / impressions : null,
      position: impressions
        ? arr.reduce((n, v) => n + (v.position || 0) * v.impressions, 0) / impressions
        : null,
    };
  }
  const now = sum(curr),
    prior = sum(before);
  return {
    ...r,
    ...now,
    prev_clicks: b ? prior.clicks : null,
    prev_impressions: b ? prior.impressions : null,
    prev_position: prior.position,
    position_change: now.position && prior.position ? now.position - prior.position : null,
    daily: curr.map((x, i) => ({ date: x.date, clicks: x.clicks, prev_clicks: before[i]?.clicks })),
  };
}
export async function reportPart(
  w: View,
  profile: Obj,
  k: string,
  start: string,
  end: string,
  lookup: PartRead,
  siteClicks = 0,
): Promise<any> {
  if (['query', 'page', 'country', 'device'].includes(k)) {
    if (queryless(w.type) && k === 'query') return [];
    const { a, b } = await pairQueries(w, [k], 1000);
    return alignRows(a, b, k)
      .rows.slice(0, 10)
      .map((r: Obj) => short(r, k));
  }
  const site = w.site,
    type = w.type;
  if (k === 'notes') {
    const data = await loadData('get_notes', { site_url: site, limit: 500 });
    return reportNotes(data.notes, start, end);
  }
  if (k === 'index') {
    const [a, b] = await Promise.all([
      lookup('history', () => loadData('@baseline', { kind: 'history', site })),
      loadData('@prefs', { key: 'inspections:' + site }),
    ]);
    return reportIndex(b.value?.rows || [], a.rows || []);
  }
  if (k === 'decay') return heatmap(w, profile, lookup);
  const common = { site_url: site, days: w.days, search_type: type };
  const scope = (period: Obj) => scopeNotice(period, start, end, w.filters.length, w.compare);
  const current = !w.start && !w.end && !w.filters.length;
  const raw = { ...w, start, end };
  const simple = current && w.days >= 7 && w.days <= 180;
  const locale = !!profile.locale,
    sitemap = !!profile.sitemapOnly;
  const rawPool = () =>
    lookup('query-pages', async () => {
      const data = new QueryPages(site, locale);
      const complete = await pages(rawArgs(raw, ['query', 'page']), (r) => data.append(r));
      return { data, complete };
    });
  if (k === 'striking') {
    const { data, complete } = await rawPool();
    const hits = data.opportunities(3, 20),
      rows = hits.slice(0, 50),
      top = data.trendQueries();
    const span = await trends(
      w,
      'query',
      rows.filter((r) => top.has(r.query)).map((r) => r.query),
      day(-29, end),
      end,
    );
    return {
      total: hits.length,
      partial: !complete,
      rows: rows.map((r) => ({
        query: r.query,
        clicks: r.clicks,
        impressions: r.impressions,
        position: r.position,
        urls: r.urls.map((v: Obj) => ({
          path: paperPath(v.url),
          clicks: v.clicks,
          impressions: v.impressions,
          position: v.position,
        })),
        spark: span.get(r.query)?.filter(Number.isFinite),
      })),
    };
  }
  if (k === 'canni') {
    let queries: Obj[],
      total: number,
      partial = false;
    if (simple) {
      const result = await loadData('get_cannibalization', {
        ...common,
        min_impressions: 10,
        limit: 100,
        exclude_locale_prefix: locale,
        sitemap_only: sitemap,
      });
      queries = result.queries;
      // The summary caps competing URLs at five per query.
      if (queries.slice(0, 50).some((r) => r.page_count > r.pages.length)) {
        const { data, complete } = await rawPool();
        const matched = new Map<string, Obj>(data.cannibals(10).rows.map((r) => [r.query, r]));
        queries = queries.map((r) => {
          if (r.page_count === r.pages.length) return r;
          const x = matched.get(r.query);
          if (!x || x.page_count !== r.page_count) {
            partial = true;
            return r;
          }
          const best = new Map<string, Obj>(r.pages.map((p: Obj) => [p.url, p]));
          return { ...r, pages: x.pages.map((p: Obj) => best.get(p.url) ?? p) };
        });
        partial = partial || !complete;
      }
      total = result.cannibalized_query_count;
    } else {
      const { data, complete } = await rawPool();
      queries = data.cannibals(10).rows;
      total = queries.length;
      partial = !complete;
    }
    return {
      total,
      partial,
      rows: queries.slice(0, 50).map((r) => ({
        query: r.query,
        clicks: r.total_clicks,
        impressions: r.total_impressions,
        position: r.avg_position,
        count: r.page_count,
        pages: r.pages.map((v: Obj) => ({
          best: v.clicks > 0 && r.pages.every((x: Obj) => x === v || x.clicks < v.clicks),
          path: v.path || path(v.url),
          clicks: v.clicks,
          impressions: v.impressions,
          position: v.position,
        })),
      })),
    };
  }
  if (k === 'pages') {
    const skip = profile.localeNew ?? true;
    let a: Obj;
    if (simple) {
      a = await loadData('get_new_pages', {
        ...common,
        limit: 100,
        exclude_locale_prefix: skip,
        sitemap_only: sitemap,
      });
    } else {
      const baseline = { start: day(-365, start), end: day(-1, start) },
        before = new Set<string>();
      const fetched = await pages(rawArgs({ ...w, ...baseline }, ['page']), (r) =>
        r.forEach((x) => before.add(x.page)),
      );
      const pool = new NewPageRows(site, skip, before, { start, end });
      const done = await pages(rawArgs(raw, ['page', 'date']), (r) => pool.append(r));
      const list = pool.pages();
      a = {
        new_pages: list.length,
        with_clicks: list.filter((x) => x.clicks).length,
        new_clicks: list.reduce((n, x) => n + x.clicks, 0),
        site_clicks: siteClicks,
        pages: list,
        baseline,
        partial: !fetched || !done,
      };
    }
    const rows: Obj[] = a.pages.slice(0, 50);
    const spark = await trends(
      w,
      'page',
      rows.filter((r) => !r.daily).map((r) => r.page),
      start,
      end,
    );
    return {
      total: a.new_pages,
      baseline: a.baseline,
      partial: a.partial,
      clicks: a.new_clicks,
      withClicks: a.with_clicks,
      site: a.site_clicks,
      rows: rows.map((r) => ({
        path: paperPath(r.page),
        date: r.first_seen,
        clicks: r.clicks,
        impressions: r.impressions,
        position: r.position,
        trend_pct: r.trend_pct,
        spark: (r.daily || spark.get(r.page) || []).slice(-r.days_live),
      })),
    };
  }
  if (k === 'rank') {
    const a = await loadData('get_rank_tracking', {
      ...common,
      days: Math.max(7, w.days),
      limit: 100,
      view: 'all',
    });
    return {
      scope: scope(a.window),
      total: a.tracked_keywords,
      none: a.no_impressions,
      dist: a.distribution,
      prior: a.prev_distribution,
      rows: a.keywords.slice(0, 50).map((r: Obj) => ({
        ...r,
        page: paperPath(r.page),
        prev_page: r.prev_page && r.prev_page !== r.page ? paperPath(r.prev_page) : undefined,
      })),
    };
  }
  if (k === 'intl') {
    const a = await loadData('get_international_seo', { ...common, days: Math.min(90, Math.max(7, w.days)) });
    return { ...(await languages(w, a)), scope: scope(a.current_period) };
  }
  if (k === 'groups') {
    const a = await loadData('get_segment_trends', { ...common, include_daily: true });
    // Compute the change before rounding either period to one decimal.
    const rows = await Promise.all(a.groups.map((r: Obj) => segmentDates(w, r)));
    return { rows };
  }
  if (k === 'clusters') {
    const a = await loadData('get_topic_clusters', { ...common, include_queries: false });
    return {
      scope: scope(a.window),
      rows: a.clusters.map(
        ({
          id,
          name,
          query_count,
          clicks,
          prev_clicks,
          impressions,
          prev_impressions,
          ctr,
          position,
          position_change,
        }: Obj) => ({
          id,
          name,
          query_count,
          clicks,
          prev_clicks,
          impressions,
          prev_impressions,
          ctr,
          position,
          position_change,
        }),
      ),
    };
  }
  throw Error('未知报告板块');
}
