import { boundSecret } from './connections';
import { Issue, runTool } from './provider';
import { googleAnalytics } from './gsc';
import { bingData, yandexData } from './webmaster';
import { type Item, dateAt } from './store';
import {
  dayRows,
  dimensions,
  platformNames,
  runLog,
  saveResult,
  span,
  validateSlice,
  type Source,
  type Slice,
} from './warehouse';

const limits = [1000, 5000, 10000, 25000, 50000];
export function windowArgs(b: Item): Slice {
  const s = { site: b.site, dataset: b.dataset, channel: b.channel || 'web', start: b.start, end: b.end };
  validateSlice(s);
  return s;
}
export function rowShape(raw: Item, keys: string[], s: Slice) {
  const out: Item = {};
  for (const dim of keys) {
    if (typeof raw[dim] !== 'string' || !raw[dim] || raw[dim].length > 4096)
      throw new Issue(422, '缺少所需维度。');
    if (dim === 'date' && (!/^\d{4}-\d\d-\d\d$/.test(raw.date) || raw.date < s.start || raw.date > s.end))
      throw new Issue(422, '日期超出采集范围。');
    out[dim] = raw[dim];
  }
  if (
    ![raw.clicks, raw.impressions].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    (raw.position != null && (!Number.isFinite(raw.position) || raw.position < 0))
  )
    throw new Issue(422, '无效的点击、展示或排名。');
  return {
    ...out,
    clicks: raw.clicks,
    impressions: raw.impressions,
    position: raw.position ?? null,
    ctr: raw.impressions ? (100 * raw.clicks) / raw.impressions : 0,
  };
}
export async function ingestWindow(env: Cloudflare.Env, owner: string, b: Item) {
  const s = windowArgs(b);
  const limit = b.limit ?? 5000;
  if (!limits.includes(limit)) throw new Issue(400, '请选择有效的采集上限。');
  const days = span(s.start, s.end),
    started = Date.now();
  const provider = s.dataset.startsWith('bing') ? 'bing' : s.dataset.startsWith('yandex') ? 'yandex' : 'gsc';
  const source: Source =
    b.action === 'import'
      ? 'import'
      : b.mode === 'bridge'
        ? 'bridge'
        : provider === 'gsc'
          ? 'google'
          : provider;
  if (source === 'bridge' && (env.seo?.strict || !env.FSEO_API_KEY || s.dataset === 'yandexSearch'))
    throw new Issue(409, '此来源不可用，请使用直连。');
  try {
    const credential =
      source === 'bridge' || source === 'import' ? null : await boundSecret(env, owner, s.site, provider);
    if (!credential && source !== 'bridge' && source !== 'import')
      throw new Issue(409, '请先在数据连接中完成该平台的授权。');
    // Bridge reads are explicit. Bypass the product router to avoid recursion and accidental source changes.
    const bridge = { ...env, DB: env.DB, seo: undefined, FSEO_API_KEY: env.FSEO_API_KEY };
    if (source === 'import') {
      if (!Array.isArray(b.rows) || b.rows.length > 5000 || !b.rows.length)
        throw new Issue(400, '导入应包含 1 至 5,000 行。');
      if (
        !['performance', 'bingSearch', 'yandexSearch', 'bingCrawl', 'yandexIndex', 'yandexLinks'].includes(
          s.dataset,
        )
      )
        throw new Issue(400, '仅支持日序列导入。');
      const rows = dayRows(b.rows, s);
      if (rows.length !== b.rows.length) throw new Issue(400, '文件包含重复日期或超出区间，请检查后再导入。');
      return await saveResult(env, owner, s, source, started, rows, null, rows.length);
    }
    if (provider === 'gsc') {
      const dims = dimensions[s.dataset],
        rows: Item[] = [];
      let more = false;
      do {
        const args = {
          site_url: s.site,
          search_type: s.channel,
          dimensions: dims,
          start_date: s.start,
          end_date: s.end,
          row_limit: s.dataset === 'performance' ? 500 : Math.min(limit - rows.length, 25000),
          start_row: rows.length,
          data_state: 'final',
        };
        const r = credential
          ? await googleAnalytics(credential, args)
          : await runTool(bridge, 'query_gsc', args);
        if (
          !Array.isArray(r.rows) ||
          r.site_url !== s.site ||
          r.start_date !== s.start ||
          r.end_date !== s.end ||
          r.search_type !== s.channel ||
          r.rows.length > args.row_limit
        )
          throw new Issue(502, '数据来源返回的站点或区间不符。');
        const page = r.rows.map((v: Item) => rowShape(v, dims, s));
        rows.push(...page);
        more = r.has_more === true || (r.has_more == null && args.row_limit === page.length);
        if (!page.length || page.length < args.row_limit || s.dataset === 'performance') break;
      } while (more && rows.length < limit);
      if (s.dataset === 'performance') {
        const daily = dayRows(rows, s);
        return await saveResult(
          env,
          owner,
          s,
          source,
          started,
          daily,
          null,
          daily.length,
          daily.length > 0 && daily.length < days,
        );
      }
      const unique = new Set<string>();
      for (const r of rows) {
        const key = JSON.stringify(dims.map((k) => r[k]));
        if (unique.has(key)) throw new Issue(409, '数据正在更新，分页之间存在重复，请稍后重试。');
        unique.add(key);
      }
      return await saveResult(
        env,
        owner,
        s,
        source,
        started,
        [],
        { dimensions: dims, rows },
        rows.length,
        more || rows.length >= limit,
      );
    }
    const method = platformNames[s.dataset];
    let args: Item = { site_url: s.site, days, end_date: s.end, include_daily: true, limit: 100 };
    if (s.dataset === 'yandexHealth') args = { site_url: s.site, include_absent: true };
    if (s.dataset === 'bingCrawl') args = { site_url: s.site, include_daily: true, limit: 100 };
    const r: Item = credential
      ? provider === 'bing'
        ? await bingData(credential, method, { ...args, limit: 1000 })
        : await yandexData(credential, method, { ...args, limit: 1000 })
      : await runTool(bridge, method, args);
    if (!r || r.site_url !== s.site) throw new Issue(502, '返回的站点无效。');
    if (r.period && (r.period.start !== s.start || r.period.end !== s.end))
      throw new Issue(409, '平台的实际结果区间与选定日期不同，请改用已出数日期。');
    const daily = dayRows(r.daily || [], s);
    const count =
      s.dataset === 'yandexHealth'
        ? r.problems?.length || Number(!!r.summary)
        : s.dataset === 'yandexIndex'
          ? r.events?.length || daily.length
          : s.dataset === 'yandexLinks'
            ? r.links?.length || daily.length
            : daily.length;
    const clipped =
      r.total_matching_samples > (r.events || []).length ||
      r.total_queries > (r.queries || []).length ||
      r.total_pages > (r.pages || []).length ||
      r.total_issues > (r.issues || []).length ||
      r.sampled_links > (r.links || []).length;
    return await saveResult(env, owner, s, source, started, daily, r, count, clipped);
  } catch (e) {
    const detail = e instanceof Issue ? e.message : '来源异常，未完成采集。';
    await runLog(env, owner, s, source, started, 'error', 0, detail)
      .run()
      .catch(() => {});
    throw e;
  }
}
export function periodArgs(days: number, end = dateAt(-2)) {
  return { start: dateAt(1 - days, end), end, days };
}
