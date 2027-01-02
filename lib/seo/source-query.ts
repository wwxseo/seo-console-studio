import { Issue, check } from './provider';
import { type Item, dateAt, needDB } from './store';
import { dimensions, readDays, readWindow, summarize, span, comparePct } from './warehouse';
import { googleAnalytics } from './gsc';
import { safeTest } from './owned-records';

export type Range = { start: string; end: string };
export const period = (days: number, end: string) => ({ start: dateAt(1 - days, end), end });
export const prior = (r: Range) => period(span(r.start, r.end), dateAt(-1, r.start));
export const pathOf = (p: string) => {
  try {
    return new URL(p).pathname + new URL(p).search;
  } catch {
    return p;
  }
};
export const pctDelta = (a: number, b: number) => {
  const v = comparePct(a, b);
  return v === null ? null : +v.toFixed(1);
};
export const metrics = (a: Item, b?: Item) => ({
  clicks: a.clicks ?? 0,
  impressions: a.impressions ?? 0,
  ctr: a.ctr ?? null,
  position: a.position ?? null,
  prev_clicks: b?.clicks ?? null,
  prev_impressions: b?.impressions ?? null,
  prev_ctr: b?.ctr ?? null,
  prev_position: b?.position ?? null,
  click_change_pct: pctDelta(a.clicks, b?.clicks),
  impression_change_pct: pctDelta(a.impressions, b?.impressions),
  position_change: a.position != null && b?.position != null ? +(a.position - b.position).toFixed(1) : null,
});
export const point = (row: Item) => ({
  clicks: row.clicks,
  impressions: row.impressions,
  ctr: row.ctr,
  position: row.position,
});
export const emptyPoint = { clicks: 0, impressions: 0, ctr: null, position: null };
export const combine = (rows: Item[], group: string[]) => {
  const map = new Map<string, Item[]>();
  for (const x of rows) {
    const k = JSON.stringify(group.map((d) => x[d]));
    const a = map.get(k);
    if (a) a.push(x);
    else map.set(k, [x]);
  }
  return Array.from(map.values(), (list) => ({
    ...Object.fromEntries(group.map((k) => [k, list[0][k]])),
    ...summarize(list),
  })) as Item[];
};
export const byClicks = (a: Item, b: Item) => b.clicks - a.clicks || b.impressions - a.impressions;
export function rowFilter(test: Item) {
  const v = String(test.expression ?? ''),
    op = test.operator || 'equals',
    key = test.dimension;
  const regex = op === 'includingRegex' || op === 'excludingRegex' ? safeTest(v) : null;
  return (r: Item) => {
    if (typeof r[key] !== 'string') return false;
    const val = r[key];
    if (regex) return regex(val) === (op === 'includingRegex');
    if (op === 'contains' || op === 'notContains')
      return val.toLowerCase().includes(v.toLowerCase()) === (op === 'contains');
    return (val === v) === (op === 'equals');
  };
}
export async function latestDay(env: Cloudflare.Env, id: string, site: string, channel: string) {
  const row = await needDB(env)
    .prepare(
      "SELECT MAX(day) AS end FROM search_days WHERE owner=? AND site=? AND dataset='performance' AND channel=?",
    )
    .bind(id, site, channel)
    .first<{ end: string }>();
  return row?.end || dateAt(-2);
}
export async function archiveQuery(env: Cloudflare.Env, owner: string, args: Item, internalLimit?: number) {
  check('query_gsc', args);
  const site = args.site_url,
    channel = args.search_type || 'web';
  const end: string = args.end_date || (await latestDay(env, owner, site, channel)),
    start: string = args.start_date || dateAt(1 - (args.days || 28), end);
  const group: string[] = args.dimensions || [],
    filters: Item[] = (args.dimension_filter_groups || []).flatMap((g: Item) => g.filters);
  const fields = Array.from(new Set([...group, ...filters.map((f) => f.dimension)]));
  const offset = args.start_row || 0,
    limit = internalLimit || args.row_limit || 1000;
  if (
    ![undefined, 'final'].includes(args.data_state) ||
    (args.aggregation_type && args.aggregation_type !== 'auto')
  )
    throw new Issue(409, '本地历史按最终数据和默认聚合方式保存，请直连 Google 使用此选项。');
  let rows: Item[],
    truncated = false,
    origins: string[] = [];
  if (fields.every((x) => x === 'date')) {
    const daily = await readDays(env, owner, { site, dataset: 'performance', channel, start, end });
    if (!daily.length) throw new Issue(409, '当前时段没有总览历史，请在数据中心采集 Google 每日表现。');
    truncated = daily.length < span(start, end);
    origins = Array.from(new Set(daily.map((d) => String(d.source))));
    rows = group.length ? daily.map((d) => ({ date: d.date, ...point(d) })) : [summarize(daily)];
  } else {
    const list = Object.entries(dimensions)
      .filter(
        ([, keys]) =>
          fields.every((k) => keys.includes(k)) && keys.every((k) => fields.includes(k) || k === 'date'),
      )
      .sort((left, right) => left[1].length - right[1].length);
    const tests = filters.map(rowFilter);
    let raw: Item[] | undefined;
    const matches = (x: Item) => (!x.date || (x.date >= start && x.date <= end)) && tests.every((f) => f(x));
    for (const [dataset, keys] of list) {
      const ranges: Range[] = [];
      if (keys.includes('date')) {
        const candidates = (
          await needDB(env)
            .prepare(
              'SELECT start,end,clipped,collected FROM search_windows WHERE owner=? AND site=? AND dataset=? AND channel=? AND part=0 AND end>=? AND start<=? ORDER BY clipped, end DESC, collected DESC LIMIT 700',
            )
            .bind(owner, site, dataset, channel, start, end)
            .all<Item>()
        ).results;
        let cursor = start;
        const plan: { start: string; end: string; low: string; high: string }[] = [];
        while (cursor <= end && plan.length < 18) {
          const window = candidates.find((c) => c.start <= cursor && c.end >= cursor && !c.clipped);
          if (!window) break;
          const high = window.end < end ? window.end : end;
          plan.push({ start: window.start, end: window.end, low: cursor, high });
          cursor = dateAt(1, high);
        }
        if (cursor > end) {
          raw = [];
          for (const v of plan) {
            const result = await readWindow(env, owner, {
              site,
              channel,
              dataset,
              start: v.start,
              end: v.end,
            });
            if (!result) throw new Issue(409, '这些历史记录已改变，请重试。');
            if (result.clipped) truncated = true;
            if (!origins.includes(result.source)) origins.push(result.source);
            for (const x of result.data.rows)
              if (x.date >= v.low && x.date <= v.high && matches(x)) raw.push(x);
            if (raw.length > 210000) throw new Issue(413, '单次读取过大，请缩短日期或添加筛选条件。');
          }
          break;
        }
        const parent = candidates.find((c) => c.start <= start && c.end >= end);
        if (parent) ranges.push({ start: parent.start, end: parent.end });
      } else ranges.push({ start, end });
      if (!ranges[0]) continue;
      const data = await readWindow(env, owner, { site, channel, dataset, ...ranges[0] });
      if (data) {
        origins = [data.source];
        truncated = data.clipped;
        raw = data.data.rows.filter(matches);
        break;
      }
    }
    if (!raw) throw new Issue(409, '没有与所选日期和维度匹配的完整明细，请在数据中心采集或直连 Google。');
    rows =
      raw.length &&
      group.length > 0 &&
      Object.values(dimensions).some(
        (d) =>
          d.length === group.length &&
          d.every((k) => group.includes(k)) &&
          Object.keys(raw![0]).every(
            (k) => ['ctr', 'position', 'clicks', 'impressions'].includes(k) || d.includes(k),
          ),
      )
        ? raw
        : combine(raw, group);
    if (group.length === 1 && group[0] === 'date') rows.sort((a, b) => a.date.localeCompare(b.date));
    else rows.sort(byClicks);
  }
  const selected = rows.slice(offset, offset + limit).map((r) => ({ keys: group.map((k) => r[k]), ...r }));
  return {
    site_url: site,
    search_type: channel,
    start_date: start,
    end_date: end,
    dimensions: group,
    data_state: 'final',
    row_limit: limit,
    start_row: offset,
    row_count: selected.length,
    has_more: rows.length > offset + limit,
    rows: selected,
    source: 'history',
    origins,
    truncated,
  };
}
export function queryRunner(
  env: Cloudflare.Env,
  owner: string,
  site: string,
  channel: string,
  credential: Item | null,
) {
  const query = async (dims: string[], range: Range, limit = 25000, filters: Item[] = [], offset = 0) => {
    const args = {
      site_url: site,
      search_type: channel,
      dimensions: dims,
      start_date: range.start,
      end_date: range.end,
      row_limit: Math.min(limit, 25000),
      start_row: offset,
      ...(filters.length ? { dimension_filter_groups: [{ filters }] } : {}),
    };
    return (
      credential ? googleAnalytics(credential, args) : archiveQuery(env, owner, args, limit)
    ) as Promise<Item>;
  };
  const read = async (dims: string[], range: Range, limit = 50000, filters: Item[] = []): Promise<Item[]> => {
    const r = await query(dims, range, limit, filters);
    let more = r.has_more;
    if (credential && more && limit > 25000 && r.rows.length === 25000) {
      const next = await query(dims, range, limit - 25000, filters, 25000);
      more = next.has_more;
      r.rows.push(...next.rows);
    }
    if ((more && limit >= 25000) || r.truncated) info.truncated = true;
    return r.rows;
  };
  const info = { truncated: false, unavailable: [] as string[] };
  const optional = async (dims: string[], r: Range, limit = 50000, filters: Item[] = []): Promise<Item[]> => {
    try {
      return await read(dims, r, limit, filters);
    } catch (e) {
      if (!(e instanceof Issue) || e.status !== 409 || credential) throw e;
      info.unavailable.push((dims.join('+') || 'total') + ' ' + r.start + ' – ' + r.end);
      return [];
    }
  };
  return {
    read,
    query,
    optional,
    info,
    channel,
    site,
    queryless: ['discover', 'genai'].includes(channel),
    live: !!credential,
  };
}
export type Runner = ReturnType<typeof queryRunner>;
export function pairSeries(cur: Item[], prev: Item[], a: Range, b: Range) {
  const map = new Map(prev.map((r) => [r.date, r]));
  return cur.map((x) => {
    const prev_date = dateAt(span(a.start, x.date) - 1, b.start);
    const y = map.get(prev_date);
    return {
      date: x.date,
      clicks: x.clicks,
      impressions: x.impressions,
      prev_date,
      prev_clicks: y?.clicks ?? null,
      prev_impressions: y?.impressions ?? null,
    };
  });
}
export function pageFilter(args: Item, urls: Set<string>) {
  let locale = 0,
    missing = 0;
  const keep = (row: Item) => {
    const p = String(row.page || '');
    if (args.exclude_locale_prefix && /^\/[a-z]{2}(?:-[a-z]{2,4})?(?:\/|$)/i.test(pathOf(p))) {
      locale++;
      return false;
    }
    if (args.sitemap_only && urls.size && !urls.has(p.split('#')[0])) {
      missing++;
      return false;
    }
    return true;
  };
  return {
    keep,
    details: () => ({
      exclude_locale_prefix: !!args.exclude_locale_prefix,
      sitemap_only: !!args.sitemap_only,
      sitemap_filter_status: !args.sitemap_only ? 'not_requested' : urls.size ? 'applied' : 'not_configured',
      locale_excluded_count: locale,
      non_sitemap_excluded_count: missing,
    }),
  };
}
export async function simpleReport(
  q: Runner,
  name: string,
  a: Range,
  b: Range,
  limit: number,
  args: Item = {},
  urls = new Set<string>(),
) {
  const pages = pageFilter(args, urls);
  const day = name === 'get_site_sparkline';
  const [now, prev] = await Promise.all([q.read(['date'], a, 500), q.optional(['date'], b, 500)]);
  const current = summarize(now),
    previous = prev.length ? summarize(prev) : undefined;
  const days = span(a.start, a.end),
    base = { site_url: q.site, days, search_type: q.channel, current_period: a, previous_period: b,
      observed_days: new Set(now.map(r => r.date)).size, previous_observed_days: new Set(prev.map(r => r.date)).size };
  if (day)
    return {
      ...base,
      total_clicks: current.clicks,
      prev_total_clicks: previous?.clicks ?? null,
      click_change_pct: pctDelta(current.clicks, previous?.clicks as number),
      series: pairSeries(now, prev, a, b),
    };
  const totals = metrics(current, previous);
  const top = async (k: string, n: number) => {
    const filter = k === 'page' && (args.exclude_locale_prefix || args.sitemap_only);
    const [all, old] = await Promise.all([
      q.optional([k], a, filter ? 25000 : n),
      q.optional([k], b, Math.max(1000, n)),
    ]);
    const rows = filter ? all.filter(pages.keep) : all;
    const lookup = new Map(old.map((x) => [x[k], x]));
    return rows.slice(0, n).map((x) => ({
      [k]: x[k],
      ...(k === 'page' ? { path: pathOf(x.page) } : {}),
      ...metrics(x, lookup.get(x[k])),
      click_share: current.clicks ? (100 * x.clicks) / current.clicks : null,
    }));
  };
  const [top_queries, top_pages, top_countries, devices] = await Promise.all([
    q.queryless ? [] : top('query', limit),
    top('page', limit),
    top('country', 20),
    top('device', 10),
  ]);
  return {
    ...base,
    period: { current: a, previous: b, days },
    totals,
    top_queries,
    top_pages,
    top_countries,
    devices,
    ...pages.details(),
  };
}
