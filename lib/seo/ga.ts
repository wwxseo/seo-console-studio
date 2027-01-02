import { comparisons, rates, hourlyRows, priorRange, routeInfo } from './ga-model';
import { kind } from './review-model';
import { effective } from './journal';
import { crossFilters, filterKeys } from './ga-client';
import { localDate } from './store';
import { aggregateDetail, detailRead, detailViews, backfillDetail } from './ga-history';
import { encrypt, decrypt } from './accounts';
import { boundSecret } from './connections';
import { dataset, interactive, dimensions } from './ga-client';
import { Issue, runTool } from './provider';
import { dateAt, read, put, siteArg, type Item } from './store';
import { validateRange } from './warehouse';
type Env = Cloudflare.Env;
async function credential(env: Env, user: string, site: string) {
  const c = await boundSecret(env, user, site, 'ga4');
  if (!c) throw new Issue(409, '请先连接 Google Analytics');
  return c;
}
async function archive(env: Env, user: string, site: string, c: Item, year: string) {
  const key = '@ga:' + c.property + ':' + year + ':' + site;
  const saved = await read(env, user, key, '');
  const days: Item = saved.value ? await decrypt(env, user, key, saved.value) : {};
  return { days, save: async () => put(env, user, key, await encrypt(env, user, key, days), saved.updated) };
}
export async function collectGA(env: Env, user: string, site: string, from?: string, to?: string) {
  const c = await credential(env, user, site);
  const end = to || dateAt(-1);
  let start = from || dateAt(-7);
  if (!from) {
    const last = Object.keys((await archive(env, user, site, c, end.slice(0, 4))).days)
      .sort()
      .pop();
    if (!last) {
      const prior = String(Number(end.slice(0, 4)) - 1);
      const previous = Object.keys((await archive(env, user, site, c, prior)).days)
        .sort()
        .pop();
      if (!previous) start = c.first;
      else if (previous < start) start = previous;
    } else if (last < start) start = last;
  }
  if (start < c.first) start = c.first;
  if (start > end) return { count: 0, state: 'empty', end };
  const stop = dateAt(365, start) < end ? dateAt(365, start) : end;
  const data = await dataset(c, 'overview', start, stop);
  if (data.limited) throw new Issue(502, 'GA4 数据受限，已保留已有归档');
  const byYear = new Map<string, Item[]>();
  for (const r of data.rows) {
    if (!r.date || r.date < start || r.date > stop) throw new Issue(502, '日期异常');
    const y = r.date.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(r);
  }
  for (const [y, rows] of byYear) {
    const a = await archive(env, user, site, c, y);
    for (const r of rows) a.days[r.date] = r;
    await a.save();
  }
  return { state: data.rows.length ? 'ok' : 'empty', count: data.rows.length, end: stop };
}
export function joinSEO(traffic: Item[], pages: Item[], host: string) {
  const map = new Map<string, Item>();
  for (const r of pages) {
    let u: URL;
    try {
      u = new URL(r.page);
    } catch {
      continue;
    }
    if (u.hostname !== host) continue;
    const path = u.pathname;
    const x = map.get(path) || { name: path, clicks: 0, impressions: 0, weight: 0 };
    x.clicks += r.clicks;
    x.impressions += r.impressions;
    x.weight += r.position * r.impressions;
    map.set(path, x);
  }
  const out: Item[] = [];
  for (const r of traffic) {
    const p = r.name.startsWith('/') ? new URL('https://' + host + r.name).pathname : r.name;
    const x = map.get(p);
    out.push({ ...x, ...r, name: p });
    map.delete(p);
  }
  out.push(...map.values());
  return out
    .map(({ weight, ...raw }): Item => {
      const r = rates(raw),
        ctr = r.impressions ? r.clicks / r.impressions : null;
      const opportunity =
        r.sessions == null
          ? '仅GSC无GA4'
          : r.clicks == null
            ? '仅GA4无GSC'
            : r.sessions >= 20 && r.contact_events === 0
              ? '高流量无联系'
              : r.impressions >= 100 && ctr != null && ctr < 0.01
                ? '高曝光低CTR'
                : r.sessions >= 10 && r.bounceRate >= 0.8
                  ? '高跳出需优化'
                  : r.sessions >= 20 &&
                      r.contact_events == null &&
                      r.generate_lead === 0 &&
                      r.whatsapp_click === 0
                    ? '检查联系入口'
                    : '';
      return {
        ...r,
        ...routeInfo(r.name),
        ctr,
        position: r.impressions ? weight / r.impressions : null,
        opportunity,
      };
    })
    .sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
}

function gaClock(c: Item) {
  const zone = c.zone || 'Asia/Shanghai';
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const stamp = fmt.format(new Date());
  return {
    today: stamp.slice(0, 10),
    hour: Number(stamp.slice(-2)),
    zone,
    first: c.first,
    property: c.property,
  };
}
export async function gaRead(env: Env, user: string, b: Item, mcp = false): Promise<Item & { rows: Item[] }> {
  const site = siteArg(b.site_url),
    c = await credential(env, user, site),
    clock = { ...gaClock(c), site_url: site };
  const { today, hour } = clock;
  const filtered = crossFilters(b.filters).length > 0;
  if (b.detail) {
    if (filtered || (b.compare && b.compare !== 'off')) throw new Issue(400, '原始归档不支持筛选或对比');
    return { ...(await detailRead(env, user, b, mcp)), site_url: site, data_source: 'archive' };
  }
  const view = b.view || 'overview',
    source = b.source ?? 'auto',
    compare = b.compare ?? 'off';
  if (
    !['auto', 'archive', 'live'].includes(source) ||
    !['previous', 'week', 'year', 'custom', 'off'].includes(compare)
  )
    throw new Issue(400, '未知数据源或对比模式');
  if ((view === 'archive' || view === 'realtime') && filtered) throw new Issue(400, '该视图不支持维度筛选');
  if (b.funnel_type != null && view !== 'funnel') throw new Issue(400, '仅漏斗支持 funnel_type');
  function range(start: string, end: string) {
    const span = (Date.parse(localDate(end)) - Date.parse(localDate(start))) / 86400000 + 1;
    if (span < 1 || span > 480 || end > today || start < '2000-01-01')
      throw new Issue(400, '请选择属性时区内不超过 480 天的日期');
    return span;
  }
  const end = b.end_date || dateAt(-1, today),
    start = b.start_date || dateAt(-27, end);
  const length = range(start, end),
    hourly = view === 'overview' && start === end;
  const prev =
    compare === 'custom'
      ? { start: b.prev_start_date, end: b.prev_end_date }
      : priorRange(start, end, compare);
  const comparing = compare !== 'off' && !['archive', 'realtime'].includes(view);
  if (comparing && range(prev.start, prev.end) !== length) throw new Issue(400, '对比期天数须与本期一致');
  async function period(start: string, end: string): Promise<Item> {
    const meta = {
      ...clock,
      start,
      end,
      includes_today: end === today,
      granularity: hourly ? 'hour' : 'day',
      days: length,
    };
    const raw = view === 'archive',
      tryLocal = source !== 'live' && !filtered && end < today && !hourly;
    let local: Item | undefined;
    if (raw || (tryLocal && view === 'overview')) {
      const rows: Item[] = [];
      for (let y = +start.slice(0, 4); y <= +end.slice(0, 4); y++)
        rows.push(
          ...Object.values<Item>((await archive(env, user, site, c, String(y))).days).filter(
            (r) => r.date >= start && r.date <= end,
          ),
        );
      rows.sort((a, b) => a.date.localeCompare(b.date));
      const observed = new Set(rows.map((r) => r.date));
      const missing = Array.from({ length }, (_, i) => dateAt(i, start)).filter((d) => !observed.has(d));
      local = { rows, covered: observed.size, missing, limited: false };
      if (raw) return { ...meta, ...local, data_source: 'archive' };
    } else if (tryLocal && detailViews.includes(view) && !['realtime', 'funnel'].includes(view)) {
      local = await aggregateDetail(env, user, site, view, start, end);
    }
    const archived = !!local && !local.missing.length;
    const data = archived
      ? local!
      : ['realtime', 'funnel'].includes(view)
        ? await interactive(c, view, start, end, b.funnel_type, b.filters)
        : await dataset(c, view, start, end, false, b.filters, hourly);
    let rows: Item[] = data.rows;
    if (!['realtime', 'funnel', 'events'].includes(view)) rows = rows.map(rates);
    if (hourly) rows = hourlyRows(rows, start, end === today ? hour : 23);
    if (view === 'seo') {
      const g = await runTool(env, 'query_gsc', {
        site_url: site,
        start_date: start,
        end_date: end,
        dimensions: ['page'],
        row_limit: 25000,
        search_type: 'web',
      });
      if (!Array.isArray(g.rows)) throw new Issue(502, 'GSC 页面数据不可用');
      rows = joinSEO(rows, g.rows, c.host);
      if (filtered) rows = rows.filter((r) => r.sessions != null);
      data.limited ||= !!g.has_more || g.rows.length >= 25000;
    } else if (view === 'landing' || view === 'aiPages')
      rows = rows.map((r) => ({ ...r, ...routeInfo(r.name) }));
    return {
      ...meta,
      rows,
      limited: data.limited,
      covered: local?.covered ?? null,
      missing: local?.missing ?? [],
      data_source: archived ? 'archive' : 'live',
      ...(view === 'funnel' ? { funnel_type: b.funnel_type ?? 'contact' } : {}),
      ...(archived && length > 1 && view !== 'overview' ? { archive_aggregation: true } : {}),
    };
  }
  const current = await period(start, end);
  if (view === 'archive') return { ...current, rows: current.rows };
  const previous = comparing ? await period(prev.start, prev.end) : null;
  const clipped = (data: Item) => ({
    ...data,
    rows: mcp ? data.rows.slice(0, 500) : data.rows,
    count: data.rows.length,
    limited: data.limited || (mcp && data.rows.length > 500),
  });
  const result = clipped(current);
  result.rows = comparisons(
    current.rows,
    previous?.rows ?? null,
    view,
    current.limited || previous?.limited,
    previous ? (Date.parse(prev.start) - Date.parse(start)) / 86400000 : 0,
  ).slice(0, result.rows.length);
  const markers =
    !mcp && view === 'overview'
      ? (await effective(env, user, site)).notes
          .filter((n) => n.date >= start && n.date <= end)
          .map((n) => ({
            id: n.id,
            title: n.title,
            date: n.date,
            scope: n.scope,
            description: n.description,
            page_urls: n.page_urls,
            category: n.review?.kind || kind(n.title),
          }))
      : undefined;
  return { ...result, ...(previous ? { previous: clipped(previous) } : {}), markers };
}
export async function gaControl(env: Env, user: string, b: Item) {
  if (b.action === 'clock') return gaClock(await credential(env, user, siteArg(b.site_url)));
  if (b.action === 'backfillDetail') return backfillDetail(env, user, b);
  if (b.action !== 'collect') return gaRead(env, user, b);
  if (b.confirmed !== true) throw new Issue(403, '请确认采集');
  validateRange(b.start_date, b.end_date, 366);
  return collectGA(env, user, siteArg(b.site_url), b.start_date, b.end_date);
}
export const gaTool = {
  name: 'get_ga4_report',
  description:
    'GA4 报告，view 与 detail 二选一，offset 仅适用于 detail。实时视图不传日期。常规视图最多 500 行。seo 按路径关联 Google 自然搜索。实时和漏斗为属性级。漏斗默认 contact，旧表单传 form。自动优先完整归档，跨日归档用户数为空。事件不等于实际询盘。',
  inputSchema: {
    type: 'object',
    properties: {
      site_url: { type: 'string' },
      detail: {
        type: 'string',
        enum: detailViews,
        description: '读取已归档的逐日 GA4 明细，seo 仅含 Google 自然搜索落地页。实时为每日一次快照。',
      },
      offset: { type: 'integer', minimum: 0 },
      filters: {
        type: 'object',
        properties: Object.fromEntries(
          Object.keys(filterKeys).map((k) => [
            k,
            { type: 'string', minLength: 1, maxLength: k === 'path_prefix' ? 300 : 160 },
          ]),
        ),
        additionalProperties: false,
      },
      source: { type: 'string', enum: ['auto', 'live', 'archive'] },
      compare: { type: 'string', enum: ['off', 'previous', 'year', 'week', 'custom'] },
      prev_start_date: { type: 'string' },
      prev_end_date: { type: 'string' },
      funnel_type: { type: 'string', enum: ['contact', 'form'] },
      view: { type: 'string', enum: [...Object.keys(dimensions), 'archive', 'realtime', 'funnel'] },
      start_date: { type: 'string' },
      end_date: { type: 'string' },
    },
    required: ['site_url'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
};
