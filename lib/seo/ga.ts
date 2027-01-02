import { detailRead, detailViews, backfillDetail } from './ga-history';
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
    .map(({ weight, ...r }): Item => ({
      ...r,
      ctr: r.impressions ? r.clicks / r.impressions : null,
      position: r.impressions ? weight / r.impressions : null,
      opportunity:
        r.sessions == null
          ? '仅 GSC'
          : r.sessions >= 20 && r.generate_lead === 0 && r.whatsapp_click === 0
            ? '检查联系入口'
            : r.impressions >= 100 && r.clicks / r.impressions < 0.01
              ? '优化搜索摘要'
              : r.bounceRate >= 0.8 && r.sessions >= 10
                ? '检查落地页体验'
                : r.clicks == null
                  ? '仅 GA4'
                  : '',
    }))
    .sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
}
export async function gaRead(env: Env, user: string, b: Item, mcp = false) {
  if (b.detail) return detailRead(env, user, b, mcp);
  const site = siteArg(b.site_url),
    c = await credential(env, user, site),
    view = b.view || 'overview';
  const end = b.end_date || dateAt(-2),
    start = b.start_date || dateAt(-27, end);
  validateRange(start, end);
  const meta = { first: c.first, zone: c.zone, property: c.property, start, end };
  if (view === 'archive') {
    const rows: Item[] = [];
    for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++)
      rows.push(
        ...Object.values<Item>((await archive(env, user, site, c, String(y))).days).filter(
          (r) => r.date >= start && r.date <= end,
        ),
      );
    return { ...meta, rows: rows.sort((a, b) => a.date.localeCompare(b.date)), limited: false };
  }
  const data = ['realtime', 'funnel'].includes(view)
    ? await interactive(c, view, start, end)
    : await dataset(c, view, start, end);
  let rows: Item[] = data.rows;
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
    data.limited ||= !!g.has_more || g.rows.length >= 25000;
  }
  return {
    ...meta,
    rows: mcp ? rows.slice(0, 500) : rows,
    count: rows.length,
    limited: data.limited || (mcp && rows.length > 500),
  };
}
export async function gaControl(env: Env, user: string, b: Item) {
  if (b.action === 'backfillDetail') return backfillDetail(env, user, b);
  if (b.action !== 'collect') return gaRead(env, user, b);
  if (b.confirmed !== true) throw new Issue(403, '请确认采集');
  validateRange(b.start_date, b.end_date, 366);
  return collectGA(env, user, siteArg(b.site_url), b.start_date, b.end_date);
}
export const gaTool = {
  name: 'get_ga4_report',
  description:
    'GA4 报告，view 与 detail 二选一，offset 仅适用于 detail。实时视图不传日期。常规视图最多 500 行。seo 按路径关联 Google 自然搜索。实时和漏斗为属性级。事件不等于实际询盘。',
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
      view: { type: 'string', enum: [...Object.keys(dimensions), 'archive', 'realtime', 'funnel'] },
      start_date: { type: 'string' },
      end_date: { type: 'string' },
    },
    required: ['site_url'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
};
