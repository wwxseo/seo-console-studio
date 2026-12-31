import type { Obj } from './data';

type Measure = { impressions: number; clicks: number; points: number; rated: number };
type Metric = { impressions: number; clicks: number; position: number | null; ctr: number | null };
type Entry = { all: Measure; pages: Map<string, Measure>; urls: Obj[] };
type NewEntry = { sum: Measure; first: string; firstClick: string; daily: number[] };
const create = (): Measure => ({ impressions: 0, clicks: 0, points: 0, rated: 0 });
const update = (sum: Measure, row: Obj) => {
  sum.clicks += row.clicks || 0;
  sum.impressions += row.impressions || 0;
  if (Number.isFinite(row.position)) {
    sum.points += row.impressions * row.position;
    sum.rated += row.impressions;
  }
};
// Use nearest-even for an exactly representable tie. For one decimal,
// a positive .25 is the only exact tie where toFixed rounds the other way.
export function reportDecimal(n: number) {
  const a = Math.abs(n);
  return Math.sign(n) * (a % 1 === 0.25 ? Math.floor(a) + 0.2 : Number(a.toFixed(1)));
}
const metric = (s: Measure): Metric => ({
  impressions: s.impressions,
  clicks: s.clicks,
  position: s.rated ? reportDecimal(s.points / s.rated) : null,
  ctr: s.impressions ? Number(((100 * s.clicks) / s.impressions).toFixed(2)) : null,
});
const localePath = /^\/[a-z]{2}(?:-[a-z]{2,4})?(?:\/|$)/i;
const localeHost = /^[a-z]{2}(?:-[a-z]{2,4})?\./i;
function allowPage(site: string, skip: boolean) {
  if (!skip) return () => true;
  if (!site.startsWith('sc-domain:')) {
    try {
      if (localePath.test(new URL(site).pathname)) return () => true;
    } catch {}
  }
  const domain = site.startsWith('sc-domain:') ? site.slice(10) : '';
  return (url: string) => {
    try {
      const link = new URL(url);
      if (localePath.test(link.pathname)) return false;
      return !(domain && link.hostname !== domain && localeHost.test(link.hostname));
    } catch {
      return true;
    }
  };
}
export function kindOfPage(url: string) {
  let pathname = '';
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  if (/\/(?:product|products|shop|p|item|items|goods)\//i.test(pathname)) return 'product';
  if (/\/(?:blog|blogs|article|articles|news|posts?|20\d\d\/\d\d)\//i.test(pathname)) return 'article';
  return null;
}
export class QueryPages {
  readonly groups = new Map<string, Entry>();
  readonly accept: (url: string) => boolean;
  readonly leading = new Map<string, { query: string; impressions: number }>();
  constructor(site: string, skipLocale: boolean) {
    this.accept = allowPage(site, skipLocale);
  }
  append(rows: Obj[]) {
    for (const row of rows) {
      if (!row.query || !row.page) continue;
      const url = row.page.split('#', 1)[0];
      if (!this.accept(url)) continue;
      let entry = this.groups.get(row.query);
      if (!entry) {
        entry = { all: create(), pages: new Map(), urls: [] };
        this.groups.set(row.query, entry);
      }
      entry.urls.push({
        url: row.page,
        clicks: row.clicks,
        impressions: row.impressions,
        position: row.position,
      });
      let page = entry.pages.get(url);
      if (!page) {
        page = create();
        entry.pages.set(url, page);
      }
      update(entry.all, row);
      update(page, row);
      const best = this.leading.get(url);
      if (!best || page.impressions > best.impressions)
        this.leading.set(url, { query: row.query, impressions: page.impressions });
    }
  }
  opportunities(lo: number, hi: number) {
    const result: Obj[] = [];
    for (const [query, g] of this.groups) {
      const info = metric(g.all);
      if (info.position == null || info.position < lo || info.position > hi || info.impressions < 1) continue;
      let best_page = '',
        best = -1;
      for (const [page, stats] of g.pages)
        if (stats.impressions > best) {
          best_page = page;
          best = stats.impressions;
        }
      const urls = [...g.urls].sort((a, b) => b.impressions - a.impressions);
      result.push({ query, ...info, best_page, urls });
    }
    return result.sort((a, b) => b.impressions - a.impressions);
  }
  // The 30-day trend column covers the site's 50 most-seen queries before
  // filtering on position or on the query text. Both filters keep that cohort.
  trendQueries() {
    return new Set(
      Array.from(this.groups)
        .sort((a, b) => b[1].all.impressions - a[1].all.impressions)
        .slice(0, 50)
        .map(([query]) => query),
    );
  }
  // The service returns exact metrics for its leading competing URLs.
  // Outside that range, combine small daily samples before rounding a
  // canonical page that appeared under several result anchors.
  multiPageQueries(min: number, known: Obj[]) {
    const exact = new Map(known.map((r) => [r.query, new Set((r.pages || []).map((p: Obj) => p.url))]));
    const keys: string[] = [];
    for (const { query, pages } of this.cannibals(min).rows) {
      const g = this.groups.get(query)!;
      if (g.urls.length === g.pages.size) continue;
      const repeated = new Set<string>(),
        seen = new Set<string>();
      for (const row of g.urls) {
        const url = row.url.split('#', 1)[0];
        if (seen.has(url)) repeated.add(url);
        else seen.add(url);
      }
      if (pages.some((p: Obj) => repeated.has(p.url) && !exact.get(query)?.has(p.url))) keys.push(query);
    }
    return keys;
  }
  cannibals(min: number, includeMixed = false) {
    const result: Obj[] = [];
    let excluded = 0;
    for (const [query, g] of this.groups) {
      if (g.pages.size < 2) continue;
      const sorted = Array.from(g.pages).sort((a, b) => b[1].impressions - a[1].impressions);
      const threshold = Math.max(min, sorted[0][1].impressions * 0.1);
      if (sorted[1][1].impressions < threshold) continue;
      const pages = sorted
        .filter(([, v]) => v.impressions >= threshold)
        .map(([url, v]) => ({
          url,
          ...metric(v),
          type: kindOfPage(url),
          core: this.leading.get(url)?.query ?? query,
        }));
      if (
        !includeMixed && pages.length === 2 &&
        pages.some((p) => p.type === 'product') &&
        pages.some((p) => p.type === 'article')
      ) {
        excluded++;
        continue;
      }
      result.push({
        query,
        page_count: pages.length,
        pages,
        total_clicks: g.all.clicks,
        total_impressions: g.all.impressions,
        avg_position: metric(g.all).position,
      });
    }
    return { rows: result.sort((a, b) => b.total_impressions - a.total_impressions), excluded };
  }
}
// Expected CTR by the best observed Search position. The web report models
// a shift of 0.8 position and applies 55% of the resulting CTR improvement.
export function projectedRate(position: number) {
  const cutoffs = [1.5, 2.5, 3.5, 4.5, 5.5, 7.5, 10.5, 15.5, 20.5, Infinity];
  const rates = [0.28, 0.15, 0.1, 0.07, 0.05, 0.035, 0.022, 0.011, 0.006, 0.0025];
  return rates[cutoffs.findIndex((c) => position <= c)] ?? 0.0025;
}
export function loss(row: Obj): Obj {
  const complete = row.pages.length === row.page_count;
  const total_impressions = complete
    ? row.pages.reduce((s: number, p: Obj) => s + p.impressions, 0)
    : row.total_impressions;
  const total_clicks = complete ? row.pages.reduce((s: number, p: Obj) => s + p.clicks, 0) : row.total_clicks;
  const avg_position =
    complete && total_impressions
      ? row.pages.reduce((s: number, p: Obj) => s + p.position * p.impressions, 0) / total_impressions
      : row.avg_position;
  const best = Math.max(0, ...row.pages.map((p: Obj) => (p.impressions ? p.clicks / p.impressions : 0)));
  const topRank = Math.min(...row.pages.map((p: Obj) => p.position || Infinity));
  const baseline = projectedRate(topRank);
  const improved = projectedRate(Math.max(1, topRank - 0.8));
  const positionGain = 0.55 * Math.max(0.004, improved - baseline) * total_impressions;
  const potential =
    row.potential_loss ??
    Math.round(
      Math.min(total_impressions * 0.05, Math.max(positionGain, best * total_impressions - total_clicks)),
    );
  return { ...row, total_clicks, total_impressions, avg_position, potential, topRank };
}
const index = (s: string) => Math.round(Date.parse(s) / 86400000);
export class NewPageRows {
  readonly items = new Map<string, NewEntry>();
  readonly accept: (url: string) => boolean;
  readonly start: number;
  readonly span: number;
  constructor(
    site: string,
    skipLocale: boolean,
    readonly previous: Set<string>,
    dateRange: { start: string; end: string },
  ) {
    this.accept = allowPage(site, skipLocale);
    this.start = index(dateRange.start);
    this.span = index(dateRange.end) - this.start + 1;
  }
  append(rows: Obj[]) {
    for (const row of rows) {
      const page = row.page;
      if (!page || page.includes('#') || this.previous.has(page) || !this.accept(page) || !row.date) continue;
      const day = index(row.date) - this.start;
      if (day < 0 || day >= this.span) continue;
      let entry = this.items.get(page);
      if (!entry) {
        entry = { sum: create(), first: row.date, firstClick: '', daily: Array(this.span).fill(0) };
        this.items.set(page, entry);
      }
      update(entry.sum, row);
      entry.daily[day] += row.impressions;
      if (row.date < entry.first) entry.first = row.date;
      if (row.clicks && (!entry.firstClick || row.date < entry.firstClick)) entry.firstClick = row.date;
    }
  }
  pages() {
    const sum = (arr: number[]) => arr.reduce((s, n) => s + n, 0);
    return Array.from(this.items, ([page, e]) => {
      const start = index(e.first) - this.start;
      const days_live = this.span - start;
      const weekly = Array.from({ length: Math.ceil(days_live / 7) }, (_, i) =>
        sum(e.daily.slice(start + i * 7, start + i * 7 + 7)),
      );
      const last = sum(e.daily.slice(-7)),
        prior = sum(e.daily.slice(-14, -7));
      return {
        page,
        ...metric(e.sum),
        first_seen: e.first,
        days_live,
        days_to_first_click: e.firstClick ? index(e.firstClick) - index(e.first) : null,
        impressions_weekly: weekly,
        trend_pct: days_live >= 14 && prior ? reportDecimal(((last - prior) * 100) / prior) : null,
        daily: e.daily,
      };
    }).sort((a, b) => b.impressions - a.impressions);
  }
}

// Combine fragments of one URL before comparing its daily mean rank.
// A leading URL outside the competition set remains an uncoloured day.
export function addCandidate(group: Map<string, Measure>, row: Obj) {
  const canonical = row.page?.split('#', 1)[0];
  if (!canonical || row.position == null) return;
  let page = group.get(canonical);
  if (!page) {
    page = create();
    group.set(canonical, page);
  }
  update(page, row);
}
export function leader(date: string, group: Map<string, Measure>) {
  let page = '',
    position = Infinity,
    impressions = 0;
  for (const [url, entry] of group) {
    if (!entry.rated) continue;
    const rank = entry.points / entry.rated;
    if (rank < position || (rank === position && entry.impressions > impressions)) {
      page = url;
      position = rank;
      impressions = entry.impressions;
    }
  }
  return { date, page, position: page ? position : null, impressions };
}

// The opportunities list uses 90 days for totals but only the latest 30
// calendar days with reported impressions for its small inline plot.
export function recentImpressions(rows: Obj[]) {
  return rows
    .slice(-30)
    .map((r) => r.impressions)
    .filter((v: number) => v > 0);
}
export function sparkPoints(series: (number | null)[], width: number, height: number, rank = false) {
  const values = series.filter((v): v is number => v != null && Number.isFinite(v));
  if (values.length < 2) return '';
  const max = Math.max(0, ...values);
  const range = (rank ? max + 1 : max) || 1;
  return values
    .map((v, i) =>
      [(width * i) / (values.length - 1), height - 2 - ((height - 4) * (rank ? max - v : v)) / range].join(
        ',',
      ),
    )
    .join(' ');
}

export class FoldedRanks {
  private map = new Map<string, Map<string, Measure>>();
  append(rows: Obj[]) {
    for (const r of rows) {
      if (!r.query || !r.page || !r.impressions || !Number.isFinite(r.position)) continue;
      const url = r.page.split('#', 1)[0];
      let g = this.map.get(r.query);
      if (!g) {
        g = new Map();
        this.map.set(r.query, g);
      }
      let v = g.get(url);
      if (!v) {
        v = create();
        g.set(url, v);
      }
      // For a single day with fewer than ten impressions and a one-decimal
      // mean, at most one integer sum of ranks can produce that mean.
      const total = r.position * r.impressions;
      const resolved =
        r.impressions < 10 && Math.abs(total - Math.round(total)) <= 0.05000001 * r.impressions;
      v.points += resolved ? Math.round(total) : total;
      v.rated += r.impressions;
      v.clicks += r.clicks || 0;
    }
  }
  rank(query: string, p: Obj) {
    const v = this.map.get(query)?.get(p.url);
    return v && v.rated > 0 && p.impressions === v.rated && p.clicks === v.clicks
      ? reportDecimal(v.points / v.rated)
      : p.position;
  }
}
export function dailyChanges(row: Obj, daily: Obj[] | undefined) {
  if (!daily?.length) return null;
  let previous = '',
    changes = 0;
  const choices = new Set(row.pages.map((p: Obj) => p.url));
  for (const day of daily) {
    if (!day.page || !choices.has(day.page)) continue;
    if (previous && day.page !== previous) changes++;
    previous = day.page;
  }
  return changes;
}

export function newTrend(r: Obj, series: number[]) {
  const n = series.slice(-14).reduce((a, b) => a + b, 0),
    v = r.trend_pct;
  const color =
    series.length < 14 || n < 20 || v == null
      ? '#9ca3af'
      : v <= -10
        ? '#dc2626'
        : v >= 10
          ? '#16a34a'
          : '#9ca3af';
  const title = v == null ? '' : (v > 0 ? '+' : '') + v + '%';
  return { color, title };
}

export const insightColumns = {
  new: {
    page: 'Page',
    first_seen: 'First Seen',
    impressions: 'Impressions',
    clicks: 'Clicks',
    position: 'Position',
  },
  strike: {
    query: 'Query',
    clicks: 'Clicks',
    impressions: 'Impressions',
    position: 'Position',
    ctr: 'CTR',
    url: 'URL',
    url_clicks: 'URL Clicks',
    url_impressions: 'URL Impressions',
    url_position: 'URL Position',
    url_ctr: 'URL CTR',
  },
  canni: {
    query: 'Query',
    page_count: 'Pages',
    total_clicks: 'Total Clicks',
    total_impressions: 'Total Impressions',
    avg_position: 'Avg Position',
    changes: 'Lead Changes',
    potential: "Screening",
    url: 'URL',
    clicks: 'URL Clicks',
    impressions: 'URL Impressions',
    share: 'URL Impression Share',
    position: 'URL Position',
    core: 'URL Top Query',
  },
};
function pagePath(value: string) {
  try {
    const u = new URL(value);
    return u.pathname + u.search;
  } catch {
    return value;
  }
}
function percent(r: Obj) {
  return r.impressions ? reportDecimal((r.clicks / r.impressions) * 100) + '%' : null;
}
export function insightCSV(mode: keyof typeof insightColumns, rows: Obj[]): Obj[] {
  if (mode === 'new') return rows;
  if (mode === 'strike')
    return rows.flatMap((r) =>
      (r.urls?.length ? r.urls : [{ url: r.best_page }]).map((p: Obj) => ({
        query: r.query,
        clicks: r.clicks,
        impressions: r.impressions,
        position: r.position,
        ctr: percent(r),
        url: p.url,
        url_clicks: p.clicks,
        url_impressions: p.impressions,
        url_position: p.position,
        url_ctr: percent(p),
      })),
    );
  return rows.flatMap((r) =>
    r.pages.map((p: Obj) => ({
      query: r.query,
      page_count: r.page_count,
      total_clicks: r.total_clicks,
      total_impressions: r.total_impressions,
      avg_position: r.avg_position?.toFixed(1),
      changes: r.changes,
      potential: r.potential,
      url: pagePath(p.url),
      clicks: p.clicks,
      impressions: p.impressions,
      share: (r.volume ?? r.total_impressions) ? Math.round((p.impressions * 100) / (r.volume ?? r.total_impressions)) + '%' : '',
      position: p.position,
      core: p.core ?? r.query,
    })),
  );
}

export const escapeRE = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
export const exactRE = (words: string[]) => '^(?:' + words.map(escapeRE).join('|') + ')$';
