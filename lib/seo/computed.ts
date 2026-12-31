import { type Item, dateAt } from './store';
import { Issue } from './provider';
import {
  type Runner,
  period,
  prior,
  pageFilter,
  type Range,
  metrics,
  pctDelta,
  emptyPoint,
  pathOf,
  byClicks,
  combine,
} from './source-query';
import { summarize, span } from './warehouse';
import { rules, testRule } from './owned-records';
import { rankStart, type RankPoint } from './rank-model';
import { distribution } from './workspace';

const lower = (s: string) => s.toLowerCase().trim();
const escape = (s: string) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
export async function rankWindows(q: Runner, args: Item, cutoff: string) {
  // Probe the whole property with dataState=final, never an individual (possibly sparse) term.
  const latest = q.live
    ? (await q.read(['date'], period(14, cutoff)))
        .map((x) => x.date)
        .filter((d) => d <= cutoff)
        .sort()
        .at(-1)
    : cutoff;
  if (!latest) throw new Issue(409, '最近两周没有站点已结算日记录，暂时无法确定排名区间。');
  const end = args.end_date || latest;
  if (end > latest) throw new Issue(400, '所选区间尚未结算，最新可用日期为 ' + latest + '。');
  const current = args.months ? { start: rankStart(end, args.months), end } : period(args.days || 28, end);
  const lowerBound = dateAt(-485);
  if (q.live && current.start < lowerBound) throw new Issue(400, '所选区间超过可用历史范围，请缩短日期。');
  const prev = prior(current);
  return {
    latest,
    current,
    previous: span(current.start, end) > 240 || (q.live && prev.start < lowerBound) ? null : prev,
  };
}
export async function rankReport(
  q: Runner,
  a: Range,
  b: Range | null,
  words: string[],
  args: Item,
  topics: Item[] = [],
) {
  const detailed = !!args.insights;
  const filters: Item[] = [];
  if (args.country)
    filters.push({ dimension: 'country', operator: 'equals', expression: args.country.toLowerCase() });
  if (args.device) filters.push({ dimension: 'device', operator: 'equals', expression: args.device });
  const daily = new Map<string, Map<string, Item>>();
  const fetchList = async (range: Range | null, dim: string[]): Promise<Item[]> => {
    if (!words.length || !range) return [];
    if (!q.live) return q.optional(dim, range, 50000, filters);
    const maxTerms = dim.includes('date') ? Math.floor(24000 / span(range.start, range.end)) : 1000;
    const groups: string[][] = [];
    let part: string[] = [];
    for (const w of words) {
      if (part.length && (part.length >= maxTerms || part.join('|').length + escape(w).length > 3500)) {
        groups.push(part);
        part = [];
      }
      part.push(escape(w));
    }
    if (part.length) groups.push(part);
    if (groups.length > (detailed ? 32 : 7))
      throw new Issue(413, '追踪词过多，请分批采集关键词后使用历史计算。');
    const out: Item[] = [];
    for (const g of groups) {
      out.push(
        ...(await q.read(dim, range, detailed ? 50000 : 25000, [
          ...filters,
          { dimension: 'query', operator: 'includingRegex', expression: '(?i)^(' + g.join('|') + ')$' },
        ])),
      );
    }
    return out;
  };
  const [cur, prev, dates, landing, oldPages] = await Promise.all([
    fetchList(a, ['query']),
    fetchList(b, ['query']),
    fetchList(a, ['query', 'date']),
    fetchList(a, ['query', 'page']),
    fetchList(b, ['query', 'page']),
  ]);
  if (
    words.length &&
    !q.live &&
    !cur.length &&
    q.info.unavailable.some((s) => s === 'query ' + a.start + ' – ' + a.end)
  )
    throw new Issue(409, '请为当前时段采集查询词明细。追踪清单已保留。');
  const ix = (rows: Item[]) => new Map(rows.map((r) => [lower(r.query), r]));
  const active = ix(cur),
    old = ix(prev);
  for (const r of dates) {
    const id = lower(r.query);
    if (!daily.has(id)) daily.set(id, new Map());
    if (r.impressions > 0) daily.get(id)?.set(r.date, r);
  }
  const unavailable = (dims: string, win: Range) =>
    q.info.unavailable.includes(dims + ' ' + win.start + ' – ' + win.end);
  if (detailed && b && unavailable('query', b)) b = null;
  const daysKnown = !unavailable('query+date', a);
  const recentStart = dateAt(-27, a.end);
  const topicTests = detailed
    ? topics.map((g) => ({
        name: g.name,
        include: rules(g.rules).map(testRule),
        skip: rules(g.exclude).map(testRule),
      }))
    : [];
  function pagesByTerm(rows: Item[]) {
    const out = new Map<string, Item[]>();
    for (const row of combine(
      rows.map((x) => ({ ...x, query: lower(x.query), page: x.page.split('#')[0] })),
      ['query', 'page'],
    ).sort(byClicks)) {
      if (!out.has(row.query)) out.set(row.query, []);
      out.get(row.query)!.push(row);
    }
    return out;
  }
  const pages = detailed ? pagesByTerm(landing) : new Map<string, Item[]>();
  const prevPages = detailed ? pagesByTerm(oldPages) : new Map<string, Item[]>();
  const best = (list: Item[]) => {
    const out = new Map<string, string>();
    for (const x of list.sort(byClicks)) {
      const k = lower(x.query);
      if (!out.has(k)) out.set(k, x.page);
    }
    return out;
  };
  const nowPages = best(detailed ? [] : landing),
    thenPages = best(detailed ? [] : oldPages);
  const length = span(a.start, a.end),
    step = Math.max(1, Math.ceil(length / 90));
  const sample = Array.from({ length: Math.ceil(length / step) }, (_, i) => dateAt(i * step, a.start));
  const list = words
    .map((keyword) => {
      const k = lower(keyword),
        r = active.get(k) || emptyPoint,
        prev = old.get(k) || emptyPoint,
        perDay = daily.get(k);
      const series: RankPoint[] = detailed
        ? Array.from(perDay?.values() || [])
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((p) => [p.date, p.position ?? null, p.clicks, p.impressions])
        : [];
      const recent = series.filter((d) => d[0] >= recentStart);
      const urls = pages.get(k) || [];
      const extra = detailed
        ? {
            daily: series,
            recent_impressions: length <= 28 ? r.impressions : recent.reduce((n, d) => n + d[3], 0),
            observed_days: daysKnown ? recent.length : null,
            pages: urls.slice(0, 5),
            page_impressions: urls.reduce((n, p) => n + p.impressions, 0),
            groups: topicTests
              .filter((t) => t.include.some((f) => f(keyword)) && !t.skip.some((f) => f(keyword)))
              .map((t) => t.name),
          }
        : {};
      return {
        keyword,
        ...extra,
        ...metrics(r, b ? prev : undefined),
        status: r.impressions
          ? !b || prev.impressions
            ? 'ranking'
            : 'new'
          : prev.impressions
            ? 'lost'
            : 'no_data',
        page: (detailed ? urls[0]?.page : nowPages.get(k)) || null,
        prev_page: (b && (detailed ? prevPages.get(k)?.[0]?.page : thenPages.get(k))) || null,
        trend: sample.map((t) => perDay?.get(t)?.position ?? null),
      };
    })
    .sort((a: Item, b: Item) => (a.position ?? 1e4) - (b.position ?? 1e4) || b.impressions - a.impressions);
  const selected = list.filter(
    (r: Item) =>
      (!args.search || lower(r.keyword).includes(lower(args.search))) &&
      (!args.view ||
        args.view === 'all' ||
        (args.view === 'improved' ? r.position_change < 0 : r.position_change > 0)),
  );
  const limit = args.limit || 20;
  return {
    window: a,
    previous_window: b,
    trend_step_days: step,
    tracked_keywords: list.length,
    distribution: distribution(list),
    prev_distribution: b ? distribution(list, 'prev_position') : null,
    ...(detailed ? { topic_names: topicTests.map((t) => t.name), daily_available: daysKnown } : {}),
    no_impressions: list.filter((r: Item) => !r.impressions).length,
    matched: selected.length,
    keywords: selected.slice(0, limit),
    truncated: selected.length > limit,
  };
}
export async function clusterReport(q: Runner, a: Range, b: Range, groups: Item[], args: Item) {
  const [now, before] = await Promise.all([q.read(['query'], a), q.optional(['query'], b)]);
  const claimed = new Set<string>();
  const matched = (r: Item[]) =>
    r.map((v) => ({
      query: v.query,
      clicks: v.clicks,
      impressions: v.impressions,
      position: v.position,
      ctr: v.ctr,
      matched_rule: v.matched_rule,
    }));
  const measure = (cur: Item[], old: Item[]) => {
    const z = metrics(summarize(cur), summarize(old));
    return { ...z, query_count: cur.length, impr_change_pct: z.impression_change_pct };
  };
  const clusters = groups.map((g) => {
    const include = rules(g.rules),
      tests = include.map(testRule),
      skip = rules(g.exclude).map(testRule);
    const check = (rows: Item[]) =>
      rows.flatMap((r) => {
        const index = tests.findIndex((t) => t(r.query));
        if (index < 0 || skip.some((t) => t(r.query))) return [];
        claimed.add(r.query);
        return [{ ...r, matched_rule: include[index].value }];
      });
    const cur = check(now),
      old = check(before);
    return {
      ...g,
      ...measure(cur, old),
      ...(args.include_queries !== false ? { matched_queries: matched(cur).slice(0, 1000) } : {}),
    };
  });
  const rest = now.filter((r) => !claimed.has(r.query)),
    prior = before.filter((r) => !claimed.has(r.query));
  const phrases = new Map<string, Item>();
  for (const r of rest.slice(0, 5000)) {
    const tokens = lower(r.query).match(/[\p{L}\p{N}]+/gu) || [];
    for (const phrase of new Set<string>(
      tokens.slice(0, -1).map((w: string, i: number) => w + ' ' + tokens[i + 1]),
    )) {
      const rec: Item = phrases.get(phrase) || {
        phrase,
        query_count: 0,
        clicks: 0,
        impressions: 0,
        sample_queries: [],
      };
      rec.query_count++;
      rec.clicks += r.clicks;
      rec.impressions += r.impressions;
      if (rec.sample_queries.length < 3) rec.sample_queries.push(r.query);
      phrases.set(phrase, rec);
    }
  }
  const suggestions = [...phrases.values()]
    .filter((x) => x.query_count >= 2)
    .sort(byClicks)
    .slice(0, 20);
  const n = args.unclustered_limit ?? 50;
  return {
    window: { ...a, days: span(a.start, a.end) },
    previous_window: b,
    cluster_count: clusters.length,
    totals: measure(now, before),
    clusters,
    unclustered: {
      ...measure(rest, prior),
      ...(args.include_queries !== false ? { matched_queries: matched(rest.slice(0, n)) } : {}),
    },
    suggestions,
    truncated: rest.length > n,
  };
}
export async function keywordReport(
  q: Runner,
  a: Range,
  b: Range,
  name: string,
  args: Item,
  urls = new Set<string>(),
) {
  const limit = args.limit || 20,
    base = { current_period: a, previous_period: b, days_analyzed: span(a.start, a.end) };
  if (name === 'get_query_changes' || name === 'get_query_counting') {
    const dim = args.counting_type || 'query';
    if (name === 'get_query_counting') {
      const groups = ['1-3', '4-10', '11-20', '21+'];
      const count = async (range: Range) => {
        const set = new Set<string>(),
          buckets = groups.map(() => new Set<string>());
        let method = 'date',
          clicks = 0,
          impressions = 0;
        const include = (x: Item) => {
          const p = x.position,
            v = x[dim];
          set.add(v);
          if (p > 0) buckets[p <= 3 ? 0 : p <= 10 ? 1 : p <= 20 ? 2 : 3].add(v);
          clicks += x.clicks;
          impressions += x.impressions;
        };
        const series = await q.optional([dim, 'date'], range, q.live ? 50000 : 180000);
        if (series.length) {
          for (const x of series) include(x);
        } else if (!q.live) {
          method = 'period';
          for (const x of await q.read([dim], range)) include(x);
        }
        return {
          method,
          clicks,
          impressions,
          distinct: set.size,
          counts: Object.fromEntries(groups.map((k, i) => [k, buckets[i].size])),
        };
      };
      const cur = await count(a),
        past = await count(b);
      const total = dim === 'query' ? await q.optional(['date'], a, 500) : [];
      const coverage: Item = {};
      if (total.length) {
        const t = summarize(total);
        const clicks = Math.max(0, t.clicks - cur.clicks),
          impressions = Math.max(0, t.impressions - cur.impressions);
        coverage.anonymized_queries = {
          clicks,
          impressions,
          total_clicks: t.clicks,
          total_impressions: t.impressions,
          clicks_share_pct: t.clicks ? (100 * clicks) / t.clicks : null,
          impressions_share_pct: t.impressions ? (100 * impressions) / t.impressions : null,
          definition: '日总计减去已返回的明细，包含被隐藏及被截断的数据。',
        };
      }
      return {
        ...base,
        ...coverage,
        counting_type: dim,
        method: cur.method === past.method ? cur.method : 'mixed',
        current_totals: cur.counts,
        previous_totals: past.counts,
        current_total_distinct: cur.distinct,
        previous_total_distinct: past.distinct,
        total_change_pct: pctDelta(cur.distinct, past.distinct),
        changes_pct: Object.fromEntries(groups.map((k) => [k, pctDelta(cur.counts[k], past.counts[k])])),
      };
    }
    const [rows, prev] = await Promise.all([q.read([dim], a), q.read([dim], b)]);
    const now = new Map(rows.map((r) => [r.query, r])),
      past = new Map(prev.map((r) => [r.query, r]));
    const all = [...new Set([...now.keys(), ...past.keys()])]
      .map((query) => {
        const r = now.get(query) || emptyPoint,
          p = past.get(query) || emptyPoint;
        const x = metrics(r, p);
        return {
          query,
          category:
            r.clicks === p.clicks
              ? 'stable'
              : !p.clicks
                ? 'gained'
                : !r.clicks
                  ? 'lost'
                  : r.clicks > p.clicks
                    ? 'rising'
                    : 'falling',
          cur_clicks: r.clicks,
          prev_clicks: p.clicks,
          click_delta: r.clicks - p.clicks,
          click_change_pct: x.click_change_pct,
          cur_position: r.position,
          prev_position: p.position,
          position_change: x.position_change,
        };
      })
      .filter((r) => r.click_delta)
      .sort((a, b) => Math.abs(b.click_delta) - Math.abs(a.click_delta));
    return { ...base, queries: all.slice(0, limit), count: all.length, truncated: all.length > limit };
  }
  const isPage = name === 'get_page_detail';
  const dimension = isPage ? 'page' : 'query',
    group = isPage ? 'query' : 'page',
    expression = isPage ? args.page_url : args.query;
  const filter = [{ dimension, operator: 'equals', expression }];
  const [rows, candidates, dates] = await Promise.all([
    q.read([], a, 1, filter),
    q.queryless && isPage ? [] : q.optional([group], a, 25000, filter),
    q.optional(['date'], a, 500, filter),
  ]);
  const pages = pageFilter(args, urls);
  const list = isPage ? candidates : candidates.filter(pages.keep);
  const totals = rows[0] || emptyPoint,
    seen = summarize(list);
  const basic = { ...base, total_clicks: totals.clicks, total_impressions: totals.impressions };
  return isPage
    ? {
        ...basic,
        page_url: expression,
        query_count: list.length,
        anonymized_queries: {
          clicks: Math.max(0, totals.clicks - seen.clicks),
          impressions: Math.max(0, totals.impressions - seen.impressions),
        },
        top_queries: list.slice(0, limit),
        daily: dates,
      }
    : {
        ...basic,
        query: expression,
        ...pages.details(),
        page_count: list.length,
        top_pages: list.slice(0, limit).map((x) => ({ ...x, path: pathOf(x.page) })),
        daily_position_trend: dates,
      };
}
