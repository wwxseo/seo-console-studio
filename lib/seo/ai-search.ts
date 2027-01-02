import { dateAt, needDB, type Item } from './store';
import { readWindow, span, summarize, comparePct } from './warehouse';
import { assess, validPoint } from './decay-model';
import { monthIntervals } from './page-reports';
import { candidates, locale } from '../../components/console/diagnose';
import { pagePath } from './ai-url';

type Range = { start: string; end: string };
type Point = ReturnType<typeof summarize>;
type Period = {
  range: Range;
  totals: Map<string, Point>;
  daily: Map<string, { days: number; clicks: number; impressions: number; weighted: number; weight: number }>;
};
const valid = (r: Item) => Number.isFinite(r.clicks) && Number.isFinite(r.impressions);
const band = (position: number | null) =>
  position == null || position < 3 || position > 15
    ? null
    : position <= 5
      ? '3–5'
      : position <= 10
        ? '5–10'
        : '10–15';
function median(values: number[]) {
  const mid = Math.floor(values.length / 2);
  return (values[mid] + values[values.length - 1 - mid]) / 2;
}
function windowData(p: Period, path: string) {
  const days = span(p.range.start, p.range.end),
    daily = p.daily.get(path),
    total = p.totals.get(path);
  if (total)
    return {
      ...p.range,
      ...total,
      ctr: total.impressions ? total.ctr : null,
      observed: days,
      complete: true,
    };
  return {
    ...p.range,
    clicks: daily?.clicks ?? null,
    impressions: daily?.impressions ?? null,
    ctr: daily?.impressions ? (100 * daily.clicks) / daily.impressions : null,
    position: daily?.weight ? daily.weighted / daily.weight : null,
    observed: daily?.days ?? 0,
    complete: daily?.days === days,
  };
}
export async function searchArchive(
  env: Cloudflare.Env,
  user: string,
  site: string,
  days: number,
  end: string,
  warnings: string[],
) {
  const start = dateAt(1 - days, end),
    split = dateAt(-days, end);
  const ranges = [
    { start, end },
    { start: dateAt(1 - days, split), end: split },
    { start: dateAt(-27, end), end },
    { start: dateAt(-55, end), end: dateAt(-28, end) },
    ...monthIntervals(end, 3),
  ];
  // Deduplicate identical 28-day windows and keep only one running total per page.
  const unique = new Map<string, Period>();
  const periods = ranges.map((range) => {
    const key = range.start + ':' + range.end;
    if (!unique.has(key)) unique.set(key, { range, totals: new Map(), daily: new Map() });
    return unique.get(key)!;
  });
  const begin = ranges.map((r) => r.start).sort()[0];
  const plans = (
    await needDB(env)
      .prepare(
        "SELECT dataset,start,end,collected FROM search_windows WHERE owner=? AND site=? AND channel='web' AND dataset IN ('pages','pageDays','paths') AND part=0 AND clipped=0 AND end>=? AND start<=? ORDER BY collected DESC LIMIT 1200",
      )
      .bind(user, site, begin, end)
      .all<Item>()
  ).results;
  const paths = new Set<string>(),
    seen = new Set<string>();
  const load = async (s: Item) => {
    const w = await readWindow(env, user, {
      site,
      dataset: s.dataset,
      channel: 'web',
      start: s.start,
      end: s.end,
    });
    if (!w || w.clipped || !Array.isArray(w.data.rows)) return [];
    return (w.data.rows as Item[]).filter(
      (r) => valid(r) && typeof r.page === 'string' && !r.page.includes('#'),
    );
  };
  const pathOf = (page: string) => {
    try {
      return pagePath(site, page);
    } catch {
      return '';
    }
  };
  // Do not sum overlapping snapshots. A period total can only be used for that exact interval.
  for (const p of unique.values()) {
    const plan = plans.find(
      (s) => s.dataset === 'pages' && s.start === p.range.start && s.end === p.range.end,
    );
    if (!plan) continue;
    const groups = new Map<string, Item[]>();
    for (const r of await load(plan)) {
      const path = pathOf(r.page);
      if (!path) continue;
      if (!groups.has(path)) groups.set(path, []);
      groups.get(path)!.push(r);
    }
    for (const [path, rows] of groups) {
      paths.add(path);
      p.totals.set(path, summarize(rows));
    }
  }
  // Rolling seven-day exports overlap. Prefer the broadest remaining coverage
  // and break ties by freshness. A missing date can still come from another export.
  const remaining = plans
    .filter((s) => s.dataset === 'pageDays')
    .map((plan) => {
      const dates: string[] = [];
      for (let d = plan.start < begin ? begin : plan.start; d <= plan.end && d <= end; d = dateAt(1, d))
        dates.push(d);
      return { plan, dates };
    });
  for (let reads = 0; remaining.length; reads++) {
    let best = -1,
      size = 0;
    for (const [i, x] of remaining.entries()) {
      const fresh = x.dates.reduce((n, d) => n + Number(!seen.has(d)), 0);
      if (fresh > size) {
        size = fresh;
        best = i;
      }
    }
    if (best < 0) break;
    const [next] = remaining.splice(best, 1),
      s = next.plan;
    const dates = new Set(next.dates.filter((d) => !seen.has(d)));
    if (reads >= 180) {
      warnings.push('逐日搜索窗口达到读取上限，仅使用已覆盖日期。');
      break;
    }
    const data = new Map<string, { path: string; date: string; rows: Item[] }>();
    for (const r of await load(s)) {
      if (!dates.has(r.date)) continue;
      const path = pathOf(r.page);
      if (!path) continue;
      const key = r.date + ':' + path;
      if (!data.has(key)) data.set(key, { path, date: r.date, rows: [] });
      data.get(key)!.rows.push(r);
    }
    for (const { path, date, rows } of data.values()) {
      seen.add(date);
      paths.add(path);
      const row = summarize(rows);
      const weight = rows.reduce((n, r) => n + (Number.isFinite(r.position) ? r.impressions : 0), 0);
      for (const p of unique.values()) {
        if (p.range.start > date || p.range.end < date || p.totals.has(path)) continue;
        const t = p.daily.get(path) ?? { days: 0, clicks: 0, impressions: 0, weight: 0, weighted: 0 };
        t.days++;
        t.clicks += row.clicks;
        t.impressions += row.impressions;
        t.weight += weight;
        t.weighted += weight * (row.position ?? 0);
        p.daily.set(path, t);
      }
    }
  }
  // A shorter archived query slice must never be attributed to the full page interval.
  async function queries(range: Range) {
    const plan = plans
      .filter((s) => s.dataset === 'paths' && s.start >= range.start && s.end <= range.end)
      .sort((a, b) => span(b.start, b.end) - span(a.start, a.end) || b.collected - a.collected)[0];
    const terms = new Map<string, Item[]>(),
      overlap = new Map<string, Item[]>();
    if (!plan) return { terms, overlap, window: null };
    const rows = (await load(plan)).filter((r) => r.query && pathOf(r.page));
    for (const r of rows) {
      const path = pathOf(r.page);
      paths.add(path);
      if (!terms.has(path)) terms.set(path, []);
      terms.get(path)!.push({ query: r.query, ...summarize([r]) });
    }
    for (const c of candidates(site, false, rows, 10)) {
      if (new Set(c.pages.map((p: Item) => locale(p.url, site))).size > 1) continue;
      if (new Set(c.pages.map((p: Item) => pathOf(p.url))).size < 2) continue;
      for (const p of c.pages) {
        const path = pathOf(p.url);
        if (!overlap.has(path)) overlap.set(path, []);
        overlap.get(path)!.push({
          query: c.query,
          pages: c.pages.length,
          same_intent:
            c.pages.length === 2 &&
            ['article', 'product', 'collection'].includes(p.type) &&
            c.pages.every((x: Item) => x.type === p.type),
          impressions: c.volume,
        });
      }
    }
    return { terms, overlap, window: { start: plan.start, end: plan.end } };
  }
  const q = await queries(ranges[0]),
    prior = await queries(ranges[1]);
  if (!q.window) warnings.push('缺少查询词与页面的联合归档，不能判断关键词机会与蚕食。');
  else if (!prior.window) warnings.push('缺少上期查询词与页面联合归档，无法判断展示是否稳定。');
  if (!paths.size) warnings.push('没有可用的页面搜索归档。');
  const bands = new Map<string, number[]>();
  for (const path of paths) {
    const m = windowData(periods[0], path),
      b = band(m.position);
    if (!m.complete || !b || !m.impressions || m.impressions < 200 || m.ctr == null) continue;
    if (!bands.has(b)) bands.set(b, []);
    bands.get(b)!.push(m.ctr);
  }
  for (const v of bands.values()) v.sort((a, b) => a - b);
  function report(path: string) {
    const [current, previous, recent, before, ...months] = periods.map((p) => windowData(p, path));
    const comparable = current.complete && previous.complete;
    const b = band(current.position),
      pool = b ? (bands.get(b) ?? []) : [];
    const decay = assess(months.map((m) => (m.complete ? validPoint(m) : null)));
    const rolling = assess(
      [before, recent].map((m) => (m.complete ? validPoint(m) : null)),
      5,
      true,
    );
    const recovering =
      decay.level === 'recovering' ||
      (decay.priority > 0 && recent.complete && before.complete && recent.clicks! > before.clicks!);
    const overlap = q.overlap.get(path) ?? [];
    const terms = (q.terms.get(path) ?? []).sort((a, b) => b.impressions - a.impressions).slice(0, 10);
    const stable =
      q.window &&
      prior.window &&
      span(q.window.start, q.window.end) === span(prior.window.start, prior.window.end) &&
      span(q.window.start, q.window.end) >= 7;
    const opportunities = terms.filter(
      (r) =>
        stable &&
        r.position >= 4 &&
        r.position <= 15 &&
        r.impressions >= 50 &&
        prior.terms.get(path)?.some((x) => x.query === r.query && x.impressions >= 50),
    );
    return {
      available: !!(
        current.observed ||
        previous.observed ||
        terms.length ||
        months.some((m) => m.observed) ||
        recent.observed ||
        before.observed
      ),
      current,
      previous,
      comparable,
      changes: comparable
        ? {
            clicks_pct: comparePct(current.clicks!, previous.clicks!),
            impressions_pct: comparePct(current.impressions!, previous.impressions!),
            ctr_pp: current.ctr != null && previous.ctr != null ? current.ctr - previous.ctr : null,
            position:
              current.position != null && previous.position != null
                ? current.position - previous.position
                : null,
          }
        : null,
      ctr_baseline: { band: b, pages: pool.length, median: pool.length >= 5 ? median(pool) : null },
      query_window: q.window,
      previous_query_window: prior.window,
      top_queries: terms,
      striking: opportunities.slice(0, 3),
      cannibalization: q.window && terms.length ? overlap.slice(0, 5) : null,
      monthly_decay:
        decay.level === 'insufficient'
          ? null
          : {
              level: decay.level,
              loss: decay.clicks_lost,
              drop_pct: decay.drop_pct,
              months: months.map((m) => m.start.slice(0, 7)),
            },
      recent_decay:
        rolling.level === 'insufficient'
          ? null
          : { level: rolling.level, loss: rolling.clicks_lost, drop_pct: rolling.drop_pct },
      recently_recovering: recovering,
    };
  }
  return { paths, report };
}
