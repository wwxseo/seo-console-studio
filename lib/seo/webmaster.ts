import {rankSample,rankedTraffic} from './bing-rank';
import { fetchJSON, hostname } from './cloud-data';
import { Issue } from './provider';
import { type Item, dateAt } from './store';
const yurl = 'https://api.webmaster.yandex.net/v4/user';
const bbase = 'https://ssl.bing.com/webmaster/api.svc/json/';
function matches(site: string, target: string) {
  try {
    const h = hostname(site),
      u = hostname(target);
    return h === u || (site.startsWith('sc-domain:') && u.endsWith('.' + h));
  } catch {
    return false;
  }
}
async function bing(token: string, method: string, site?: string, feedUrl?: string, filter?: {page:string}|{query:string}) {
  const params = new URLSearchParams({
    ...(site ? { siteUrl: site } : {}),
    ...(feedUrl ? { feedUrl } : {}),
    ...filter,
    apikey: token,
  });
  const v = await fetchJSON('Bing Webmaster', bbase + method + '?' + params, {
    headers: { accept: 'application/json' },
  });
  if (!Array.isArray(v.d)) throw new Issue(502, '无法读取 Bing Webmaster 数据。');
  return v.d as Item[];
}
export const bingTotals = (token:string, site:string) => bing(token,'GetRankAndTrafficStats',site);
export const bingRelated = (token:string, site:string, by:'query'|'page', value:string) =>
  by==='query' ? bing(token,'GetQueryPageStats',site,undefined,{query:value}) :
    bing(token,'GetPageQueryStats',site,undefined,{page:value});
const ya = (token: string, path: string) =>
  fetchJSON('Yandex Webmaster', yurl + path, {
    headers: { Authorization: 'OAuth ' + token, accept: 'application/json' },
  });
export async function webmasterConnect(site: string, provider: string, token: string) {
  if (provider === 'bing') {
    const all = await bing(token, 'GetUserSites');
    const sites = all.filter((x) => x.IsVerified !== false && matches(site, x.Url)).map((s) => s.Url);
    if (!sites.length) throw new Issue(400, '此 Bing 账号中没有当前已验证的站点。');
    return { sites, token };
  }
  const user = (await ya(token, '')).user_id;
  if (!/^\d+$/.test(user)) throw new Issue(502, '无法读取 Yandex 账号。');
  const data = await ya(token, '/' + user + '/hosts');
  const sites = (data.hosts || [])
    .filter((x: Item) => x.verified && matches(site, x.ascii_host_url || x.unicode_host_url))
    .map((x: Item) => ({ url: x.ascii_host_url || x.unicode_host_url, id: x.host_id }));
  if (!sites.length) throw new Issue(400, '此 Yandex 账号中没有当前已验证的站点。');
  return { sites, token, user };
}
const iso = (d: any) => {
  const ms = /\/Date\((\d{8,})/.exec(String(d))?.[1];
  return ms ? new Date(+ms).toISOString().slice(0, 10) : String(d || '').slice(0, 10);
};
export const bingDate = iso;
export const bingDetails = (token: string, url: string, kind: 'QUERY' | 'URL') =>
  bing(token, kind === 'QUERY' ? 'GetQueryStats' : 'GetPageStats', url);
const dates = (end: string, days: number) => ({
  period: { start: dateAt(1 - days, end), end, days },
  previous_period: { start: dateAt(1 - 2 * days, end), end: dateAt(-days, end) },
});
const inside = (date: string, period: Item) => date >= period.start && date <= period.end;
const total = (list: Item[], k: string) => list.reduce((n, r) => n + (+r[k] || 0), 0);
function bingMetric(list: Item[]) {
  const clicks = total(list, 'Clicks'),
    impressions = total(list, 'Impressions');
  const active = list.filter((v) => v.AvgImpressionPosition > 0);
  const weight = total(active, 'Impressions');
  const position = weight
    ? active.reduce((a, v) => a + v.Impressions * v.AvgImpressionPosition, 0) / weight
    : null;
  return { clicks, impressions, ctr: impressions ? (clicks * 100) / impressions : 0, position };
}
const pct = (a: number, b: number) => (b ? 100 * (a / b - 1) : null);
function compared(rows: Item[], range: Item) {
  const a = bingMetric(rows.filter((x) => inside(iso(x.Date), range.period))),
    b = bingMetric(rows.filter((x) => inside(iso(x.Date), range.previous_period)));
  return {
    ...a,
    prev_clicks: b.clicks,
    prev_impressions: b.impressions,
    prev_ctr: b.ctr,
    prev_position: b.position,
    click_change_pct: pct(a.clicks, b.clicks),
    impression_change_pct: pct(a.impressions, b.impressions),
    position_change: a.position && b.position ? a.position - b.position : null,
  };
}
function subsets(rows: Item[], field: string, range: Item, limit: number) {
  const keys = new Map<string, Item[]>();
  for (const r of rows) {
    const value = r.Query || r.Url || r.Page;
    if (value) keys.set(value, [...(keys.get(value) || []), r]);
  }
  const data = Array.from(keys, ([k, items]) => ({ [field]: k, ...compared(items, range) }));
  const old = data
    .filter((x) => !x.impressions && x.prev_impressions)
    .sort((a, b) => b.prev_clicks - a.prev_clicks);
  const list = data
    .filter((x) => x.impressions)
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  const name = field === 'query' ? 'queries' : 'pages';
  return {
    [name]: list.slice(0, limit),
    ['total_' + name]: list.length,
    ['lost_' + name]: old.slice(0, limit),
    ['total_lost_' + name]: old.length,
  };
}
function feed(r: Item) {
  return {
    url: r.Url || r.FeedUrl,
    type: r.Type || r.FeedType,
    status: r.Status,
    url_count: r.UrlCount,
    submitted: iso(r.Submitted),
    last_crawled: iso(r.LastCrawled),
  };
}
export async function bingChildren(c: Item, site: string, url: string) {
  if (!c.sites.includes(site)) throw new Issue(403, '此站点不在当前连接中。');
  const feeds = await bing(c.token, 'GetFeeds', site);
  if (!feeds.some((r) => feed(r).url === url)) throw new Issue(403, '未找到这张站点地图。');
  return { children: (await bing(c.token, 'GetFeedDetails', site, url)).map(feed) };
}
export async function bingData(c: Item, name: string, a: Item) {
  const site = a.bing_site || c.sites[0];
  if (!c.sites.includes(site)) throw new Issue(403, '此站点不在当前连接中。');
  const meta = { site_url: a.site_url, bing_site: site, bing_sites: c.sites };
  const call = (method: string) => bing(c.token, method, site);
  const limit = a.limit || 20;
  if (name === 'get_bing_crawl') {
    const [daily, issues, maps] = await Promise.all([
      call('GetCrawlStats'),
      call('GetCrawlIssues'),
      call('GetFeeds'),
    ]);
    const history = daily
      .map((r) => ({
        date: iso(r.Date),
        crawled: r.CrawledPages,
        c2xx: r.Code2xx,
        c301: r.Code301,
        c302: r.Code302,
        c4xx: r.Code4xx,
        c5xx: r.Code5xx,
        other: Math.max(0, r.CrawledPages - r.Code2xx - r.Code301 - r.Code302 - r.Code4xx - r.Code5xx),
        robots: r.BlockedByRobotsTxt,
        errors: r.CrawlErrors,
        malware: r.ContainsMalware,
        in_index: r.InIndex,
      }))
      .sort((l, r) => l.date.localeCompare(r.date));
    const breakdown: Item = {};
    for (const r of issues) breakdown[r.Issue || r.HttpCode] = (breakdown[r.Issue || r.HttpCode] || 0) + 1;
    return {
      ...meta,
      latest_day: history.at(-1),
      total_issues: issues.length,
      issue_breakdown: breakdown,
      date_range: { first: history[0]?.date, last: history.at(-1)?.date, days_count: history.length },
      issues: issues.slice(0, limit).map((r) => ({
        url: r.Url || r.URL,
        http_code: r.HttpCode || r.HttpStatus,
        issue: r.Issue || r.IssueType,
        inlinks: r.InLinks || r.Inlinks || 0,
      })),
      sitemaps: maps.map(feed),
      daily: a.include_daily ? history : undefined,
    };
  }
  const [daily, q, p] = await Promise.all([
    call('GetRankAndTrafficStats'),
    call('GetQueryStats'),
    call('GetPageStats'),
  ]);
  const data = daily
    .map((v) => ({ date: iso(v.Date), ...bingMetric([v]) }))
    .sort((x, y) => x.date.localeCompare(y.date));
  const range = dates(a.end_date || data.at(-1)?.date || dateAt(-2), a.days || 28);
  const now=rankSample(daily,p,q,range.period,iso);
  const old=rankSample(daily,p,q,range.previous_period,iso);
  const prior=old.source===now.source?old.position:null;
  return {
    ...meta,
    ...range,
    traffic_days:data.filter(r=>inside(r.date,range.period)).length,
    prev_traffic_days: data.filter(r=>inside(r.date,range.previous_period)).length, prev_position_days:old.points.size,
    position_source:now.source, position_days:now.points.size, position_samples:now.count,
    position_impressions:now.weight, prev_position_source:old.source,
    summary: {...compared(daily, range),
        ...(!data.some(r=>inside(r.date,range.period))?{clicks:null,impressions:null,ctr:null,click_change_pct:null,impression_change_pct:null}:{}),
        ...(!data.some(r=>inside(r.date,range.previous_period))?{prev_clicks:null,prev_impressions:null,prev_ctr:null,click_change_pct:null,impression_change_pct:null}:{}),
        position:now.position,prev_position:prior,
        position_change:now.position&&prior?now.position-prior:null},
    daily: a.include_daily ? rankedTraffic(data, now, range.period) : undefined,
    ...subsets(q, 'query', range, limit),
    ...subsets(p, 'page', range, limit),
  };
}

export async function yandexData(c: Item, name: string, a: Item) {
  const site = a.yandex_site || c.sites[0].url;
  const host = c.sites.find((v: Item) => v.url === site);
  if (!host) throw new Issue(403, '此站点不在当前连接中。');
  const meta = { site_url: a.site_url, yandex_site: site, yandex_sites: c.sites.map((v: Item) => v.url) };
  const range = dates(a.end_date || dateAt(-1), a.days || 28),
    cap = a.limit || 20;
  const call = (method: string) =>
    ya(c.token, '/' + c.user + '/hosts/' + encodeURIComponent(host.id) + '/' + method);
  const period = '?date_from=' + range.previous_period.start + '&date_to=' + range.period.end;
  if (name === 'get_yandex_diagnostics') {
    const [summary, diag] = await Promise.all([call('summary'), call('diagnostics')]);
    const problems = Object.entries(diag.problems || {}).map(
      ([code, v]) => ({ code, ...(v as Item) }) as Item,
    );
    const problem_counts: Item = {
      total_present: 0,
      FATAL: 0,
      CRITICAL: 0,
      POSSIBLE_PROBLEM: 0,
      RECOMMENDATION: 0,
    };
    for (const p of problems)
      if (p.state === 'PRESENT') {
        problem_counts.total_present++;
        problem_counts[p.severity] = (problem_counts[p.severity] || 0) + 1;
      }
    return {
      ...meta,
      summary,
      problem_counts,
      include_absent: a.include_absent || false,
      problems: problems.filter(
        (x) => (a.include_absent || x.state === 'PRESENT') && (!a.severity || x.severity === a.severity),
      ),
    };
  }
  const data = new Map<string, Item>();
  function merge(input: Item) {
    for (const [k, arr] of Object.entries(input || {}))
      if (Array.isArray(arr))
        for (const r of arr) {
          const d = iso(r.date);
          if (d && r.value != null && r.value !== '' && Number.isFinite(+r.value))
            data.set(d, { ...data.get(d), date: d, [k]: +r.value });
        }
  }
  const sorted = () => Array.from(data.values()).sort((a, b) => a.date.localeCompare(b.date));
  if (name === 'yandex_search') {
    const indicators = ['TOTAL_CLICKS', 'TOTAL_SHOWS', 'AVG_SHOW_POSITION', 'AVG_CLICK_POSITION'];
    const params = new URLSearchParams({ date_from: range.period.start, date_to: range.period.end });
    for (const i of indicators) params.append('query_indicator', i);
    const history = await call('search-queries/all/history?' + params);
    merge(history.indicators);
    return {
      ...meta,
      ...range,
      daily: sorted()
        .filter((x) => x.TOTAL_CLICKS != null && x.TOTAL_SHOWS != null && inside(x.date, range.period))
        .map((x) => ({
          date: x.date,
          clicks: x.TOTAL_CLICKS,
          impressions: x.TOTAL_SHOWS,
          position: x.AVG_SHOW_POSITION ?? null,
          click_position: x.AVG_CLICK_POSITION ?? null,
        })),
    };
  }
  function stats(key: string) {
    const valid = sorted().filter((r) => r[key] != null);
    const end = (dt: string) => valid.filter((r) => r.date <= dt).at(-1)?.[key] ?? null;
    const value = end(range.period.end),
      prev = end(range.previous_period.end);
    return {
      value,
      prev,
      change: value != null && prev != null ? value - prev : null,
      change_pct: value == null ? null : pct(value, prev),
    };
  }
  const sampleCap = cap >= 5000 ? 5000 : 1000;
  const samples = async (method: string, key: string) => {
    let count = 0;
    const rows: Item[] = [];
    for (let i = 0; i < sampleCap / 100; i++) {
      const d = await call(method + '?limit=100&offset=' + i * 100);
      const arr = d[key] || [];
      rows.push(...arr);
      count = d.count ?? d.total ?? rows.length;
      if (arr.length < 100 || rows.length >= count) break;
    }
    return { count, rows };
  };
  const summaryData = () => {
    const rows = sorted();
    return {
      ...meta,
      ...range,
      available_range: { first: rows[0]?.date, last: rows.at(-1)?.date },
      daily: a.include_daily ? rows.filter((x) => inside(x.date, range.period)) : undefined,
    };
  };
  if (name === 'get_yandex_links') {
    const [h, result] = await Promise.all([
      // This endpoint requires an explicit indicator. The provider returns
      // a sparse series; only include observed points in the selected range.
      call('links/external/history?indicator=LINKS_TOTAL_COUNT'),
      samples('links/external/samples', 'links'),
    ]);
    merge(h.indicators);
    return {
      ...summaryData(),
      total_links: result.count,
      history_total: stats('LINKS_TOTAL_COUNT'),
      sampled_links: result.rows.length,
      sample_cap: sampleCap,
      links: result.rows.slice(0, cap).map((v) => ({
        source: v.source_url,
        destination: v.destination_url,
        discovered: iso(v.discovery_date),
        last_access: iso(v.source_last_access_date),
      })),
    };
  }
  const [summary, h, e, t, sample] = await Promise.all([
    call('summary'),
    call('indexing/history' + period),
    call('search-urls/events/history' + period),
    call('search-urls/in-search/history' + period),
    samples('search-urls/events/samples', 'samples'),
  ]);
  merge(h.indicators);
  merge(e.indicators);
  merge({ IN_SEARCH: t.history });
  const daily = sorted().filter((x) => inside(x.date, range.period));
  const totals = (names: string[]) => Object.fromEntries(names.map((k) => [k, total(daily, k)]));
  const matches = sample.rows.filter(
    (x) => inside(iso(x.event_date), range.period) && (!a.event || x.event === a.event),
  );
  return {
    ...summaryData(),
    summary,
    in_search_total: stats('IN_SEARCH'),
    events_totals: totals(['APPEARED_IN_SEARCH', 'REMOVED_FROM_SEARCH']),
    http_totals: totals(['HTTP_2XX', 'HTTP_3XX', 'HTTP_4XX', 'HTTP_5XX', 'OTHER']),
    event_filter: a.event,
    sample_cap: sampleCap,
    total_events_reported: sample.count,
    sampled_events: sample.rows.length,
    total_matching_samples: matches.length,
    events: matches.slice(0, cap).map((x) => ({
      url: x.url,
      title: x.title,
      event: x.event,
      event_date: iso(x.event_date),
      last_access: iso(x.last_access),
      excluded_status: x.excluded_url_status,
      bad_http_status: x.bad_http_status,
      target_url: x.target_url,
    })),
  };
}
