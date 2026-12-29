import { type Item, dateAt, read, put, siteArg, needDB, localDate } from './store';
import { localBook } from './owned-records';
import { runTool, Issue, check } from './provider';
import { boundSecret, connections } from './connections';
import { googleSitemaps } from './gsc';
import { forgetReports } from './browser-reads';
import { ingestWindow, windowArgs } from './ingestion';
import {
  historyStatus,
  packedWindow,
  readDays,
  readWindow,
  compareDays,
  span,
  dimensions,
  validateRange,
  platformNames,
} from './warehouse';
import { resolveNative, localInventory, importWork } from './native';
const registryKey = '@sites:registry:v1';
type Registration = { site: string; origin: 'bridge' | 'user'; registered: number };
type Registry = { independent: boolean; entries: Registration[] };
export const registry = (env: Cloudflare.Env, id: string) =>
  read<Registry>(env, id, registryKey, { independent: false, entries: [] });
export function registerSite(value: unknown) {
  const s = siteArg(value);
  // Search Console also exports creator-profile property identifiers.
  // These are opaque keys for archived reports, not fetch destinations.
  if (s.startsWith('sc-creator-profile:')) {
    const profile = s.slice('sc-creator-profile:'.length);
    if (
      !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+\/[a-z0-9._~@%/-]+$/i.test(profile) ||
      profile.split('/').some((v) => v === '.' || v === '..')
    )
      throw new Issue(400, '请检查创作者属性。');
    return s;
  }
  if (s.startsWith('sc-domain:')) {
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+$/i.test(s.slice(10)))
      throw new Issue(400, '请检查域名属性。');
    return s.toLowerCase();
  }
  try {
    const u = new URL(s);
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !u.hostname.includes('.') ||
      u.port
    )
      throw Error();
    return u.href;
  } catch {
    throw new Issue(400, '请输入完整的网站地址或 sc-domain: 域名属性。');
  }
}
const oldEnv = (env: Cloudflare.Env) => ({
  ...env,
  DB: env.DB,
  FSEO_API_KEY: env.FSEO_API_KEY,
  seo: undefined,
});
export async function scopedSources(env: Cloudflare.Env, id: string): Promise<Cloudflare.Env> {
  if (!env.DB || env.seo?.user === id) return env;
  const book = (await registry(env, id)).value;
  const strict = book.independent || !env.FSEO_API_KEY;
  const base: Cloudflare.Env = {
    ...env,
    DB: env.DB,
    BUCKET: env.BUCKET,
    SITE_VAULT_KEY: env.SITE_VAULT_KEY,
    SITE_BOOTSTRAP: env.SITE_BOOTSTRAP,
    SITE_OWNER_EMAIL: env.SITE_OWNER_EMAIL,
    SITE_INDEX_HINTS: env.SITE_INDEX_HINTS,
    FSEO_API_KEY: strict ? undefined : env.FSEO_API_KEY,
  };
  const stored = book.entries.map((e) => e.site);
  const direct = new Map<string, Promise<Item | null>>();
  const secret = (site: string) => {
    if (!direct.has(site)) direct.set(site, boundSecret(base, id, site, 'gsc'));
    return direct.get(site)!;
  };
  base.seo = {
    user: id,
    strict,
    hasBridge: !!env.FSEO_API_KEY,
    async resolve(name, a, receipt) {
      if (name === 'list_sites') {
        const sites = stored.map((site_url) => ({ site_url }));
        if (strict) {
          const tags = (await read<Item>(base, id, 'profile', {})).value.tags || {};
          const selected = a.tag ? sites.filter((x) => tags[x.site_url]?.includes?.(a.tag)) : sites;
          return { data: { sites: selected, total: selected.length, source: 'local' } };
        }
        if (!stored.length) return null;
        try {
          const remote = await runTool(oldEnv(base), name, a);
          if (!Array.isArray(remote.sites)) throw new Issue(502, '无法获取远程站点列表。');
          if (a.tag) return { data: remote };
          const out = [
            ...remote.sites,
            ...sites.filter((v) => !remote.sites.some((x: Item) => (x.site_url || x) === v.site_url)),
          ];
          return { data: { ...remote, sites: out, total: out.length } };
        } catch (e) {
          if (a.tag) throw e;
          return { data: { sites, total: sites.length, source: 'local', remote_unavailable: true } };
        }
      }
      const site = a.site_url;
      if (site && strict && !stored.includes(site)) throw new Issue(403, '请先在本站登记并选择该站点。');
      const registered = book.entries.find((x) => x.site === site);
      const managed = strict || registered?.origin === 'user';
      if (name.startsWith('get_bing_') || name.startsWith('get_yandex_')) {
        if (!managed) return null;
        return { data: await storedPlatform(base, id, name, a) };
      }
      if (
        !managed &&
        (!site ||
          ['create_note', 'get_notes', 'add_rank_tracking_keywords', 'save_topic_clusters'].includes(name))
      )
        return null;
      const auth = site ? await secret(site) : null;
      if (!auth && !managed) return null;
      if (!managed && ['get_rank_tracking', 'get_topic_clusters', 'get_segment_trends'].includes(name))
        return null;
      return { data: await resolveNative(base, id, name, a, auth, stored, receipt) };
    },
  };
  return base;
}

async function storedPlatform(env: Cloudflare.Env, user: string, name: string, args: Item) {
  const dataset = Object.keys(platformNames).find((k) => platformNames[k] === name);
  if (!dataset) throw new Issue(409, '请授权相应站长平台。');
  const db = needDB(env);
  let stmt =
    'SELECT start,end FROM search_windows WHERE owner=? AND site=? AND dataset=? AND channel=? AND part=0';
  const vals = [user, args.site_url, dataset, 'web'];
  if (!['bingCrawl', 'yandexHealth'].includes(dataset)) {
    stmt += ' AND (julianday(end)-julianday(start)+1)=?';
    vals.push(args.days || 28);
    if (args.end_date) {
      stmt += ' AND end=?';
      vals.push(args.end_date);
    }
  }
  const row = await db
    .prepare(stmt + ' ORDER BY end DESC,collected DESC LIMIT 1')
    .bind(...vals)
    .first<Item>();
  // Daily imports can support time series even when the requested dimension
  // snapshot was never collected. Do not infer queries or pages from totals.
  if (!row && dataset === 'bingSearch' && !args.bing_site) {
    const latest =
      args.end_date ||
      (
        await db
          .prepare(
            "SELECT max(day) AS date FROM search_days WHERE owner=? AND site=? AND dataset='bingSearch' AND channel='web'",
          )
          .bind(user, args.site_url)
          .first<Item>()
      )?.date;
    if (latest) {
      const end = localDate(latest),
        days = args.days || 28;
      const start = dateAt(1 - days, end);
      const s = { site: args.site_url, dataset, channel: 'web', start, end };
      const all = await readDays(env, user, { ...s, start: dateAt(-days, start) });
      const daily = all.filter((r) => r.date >= start);
      if (daily.length) {
        const { current, previous, comparable } = compareDays(all, s);
        return {
          source: 'history',
          daily_only: true,
          site_url: args.site_url,
          as_of: daily.at(-1)?.date,
          truncated: daily.length < days,
          period: { start, end, days },
          previous_period: { start: previous.start, end: previous.end, days },
          summary: {
            ...current,
            prev_clicks: comparable ? previous.clicks : null,
            prev_impressions: comparable ? previous.impressions : null,
            prev_ctr: comparable ? previous.ctr : null,
            prev_position: comparable ? previous.position : null,
          },
          daily: args.include_daily ? daily : undefined,
          queries: [],
          pages: [],
          lost_queries: [],
          lost_pages: [],
        };
      }
    }
  }
  if (!row) throw new Issue(409, '此时段没有历史记录，请直连平台或在数据中心采集。');
  const result = await readWindow(env, user, {
    site: args.site_url,
    dataset,
    channel: 'web',
    start: row.start,
    end: row.end,
  });
  if (!result) throw new Issue(409, '此时段历史不可用。');
  const r = result.data;
  if (
    (args.bing_site && args.bing_site !== r.bing_site) ||
    (args.yandex_site && args.yandex_site !== r.yandex_site)
  )
    throw new Issue(409, '没有对应站点的历史记录。');
  if (args.event && r.events) r.events = r.events.filter((e: Item) => e.event === args.event);
  if (r.problems)
    r.problems = r.problems.filter(
      (e: Item) =>
        (!args.severity || e.severity === args.severity) && (args.include_absent || e.state === 'PRESENT'),
    );
  if (!args.include_daily) delete r.daily;
  for (const k of ['links', 'issues', 'queries', 'pages', 'events', 'lost_queries', 'lost_pages'])
    if (Array.isArray(r[k])) r[k] = r[k].slice(0, args.limit || 20);
  return {
    ...r,
    source: 'history',
    original_source: result.source,
    as_of: row.end,
    truncated: result.clipped,
  };
}
export async function dataCenter(env: Cloudflare.Env, id: string, b: Item) {
  const { value: book, updated } = await registry(env, id);
  const strict = !!env.seo?.strict;
  const site = b.site ? siteArg(b.site) : '';
  const known = book.entries.some((x) => x.site === site);
  if (b.action === 'reusable') {
    const name = b.provider;
    if (!known || !['gsc', 'bing', 'yandex'].includes(name))
      throw new Issue(400, '请选择已登记的站点和平台。');
    const list = await needDB(env)
      .prepare(
        "SELECT pref_key FROM preferences WHERE user_id=? AND pref_key GLOB '@bindings:*' AND json_extract(value, ?) IS NOT NULL AND COALESCE(json_extract(value, ?),0)=0",
      )
      .bind(id, '$.' + name + '.sealed', '$.' + name + '.disabled')
      .all<{ pref_key: string }>();
    const existing = new Set(list.results.map((r) => r.pref_key.slice('@bindings:'.length)));
    return { sites: book.entries.map((x) => x.site).filter((s) => s !== site && existing.has(s)) };
  }
  if (b.action === 'status') {
    return {
      strict,
      canBridge: env.seo?.hasBridge ?? !!env.FSEO_API_KEY,
      updated,
      entries: book.entries,
      registered: known,
      ...(site
        ? {
            ...(await historyStatus(env, id, site)),
            providers: ((await connections(env, id, { site, action: 'list' })) as Item).providers,
            local: await localInventory(env, id, site),
          }
        : {}),
    };
  }
  const change = () => {
    if (b.confirmed !== true) throw new Issue(403, '请先确认此操作。');
    if (b.updated !== updated) throw new Issue(409, '站点设置已更新，请重新加载。');
  };
  if (['register', 'discover', 'mode'].includes(b.action)) {
    change();
    if (b.action === 'mode') {
      if (!b.strict && !env.seo?.hasBridge) throw new Issue(409, '未配置旧数据源。');
      if (typeof b.strict !== 'boolean' || (!book.entries.length && b.strict))
        throw new Issue(409, '请先登记站点。');
      book.independent = b.strict;
    } else {
      let incoming: string[];
      if (b.action === 'discover') {
        if (strict || !env.FSEO_API_KEY) throw new Issue(409, '已关闭旧数据源。');
        const list = await runTool(oldEnv(env), 'list_sites', {});
        if (!Array.isArray(list.sites)) throw new Issue(502, '无法读取站点列表。');
        incoming = list.sites.map((x: Item) => siteArg(x.site_url || x));
      } else incoming = [registerSite(site)];
      for (const s of incoming)
        if (!book.entries.some((x) => x.site === s))
          book.entries.push({
            site: s,
            registered: Date.now(),
            origin: b.action === 'register' ? 'user' : 'bridge',
          });
      if (book.entries.length > 150) throw new Issue(413, '最多登记 150 个属性。');
    }
    const saved = await put(env, id, registryKey, book, updated);
    await forgetReports(env, id).catch(() => {});
    return { updated: saved, entries: book.entries, independent: book.independent };
  }
  if (!site || !known) throw new Issue(403, '请先在数据中心登记站点。');
  if (b.action === 'sync' || b.action === 'import') {
    if (
      b.confirmed !== true ||
      !['direct', 'bridge', 'file'].includes(b.mode) ||
      (b.action === 'import') !== (b.mode === 'file')
    )
      throw new Issue(403, '请检查数据来源并确认采集。');
    if (b.mode === 'bridge' && !book.entries.some((e) => e.site === site && e.origin === 'bridge'))
      throw new Issue(403, '仅可从原账号中已登记的站点迁入。');
    return ingestWindow(env, id, b);
  }
  if (b.action === 'work') {
    if (b.confirmed !== true || strict || !book.entries.some((e) => e.site === site && e.origin === 'bridge'))
      throw new Issue(403, '请确认从已授权站点导入。');
    return importWork(oldEnv(env), id, site, b.kind);
  }
  if (b.action === 'preview') {
    const allowed = [
      'get_dashboard',
      'get_query_changes',
      'get_site_sparkline',
      'get_rank_tracking',
      'get_notes',
      'get_topic_clusters',
      'get_international_seo',
      'get_query_counting',
      'get_cannibalization',
      'get_striking_distance',
      'get_segment_trends',
      'get_new_pages',
      'get_decay_map',
      'get_page_detail',
      'get_query_detail',
      'get_yandex_links',
      'get_yandex_indexing',
      'get_yandex_diagnostics',
      'get_bing_search',
      'get_bing_crawl',
    ];
    if (!allowed.includes(b.name)) throw new Issue(400, '请选择只读报表。');
    const args = { ...(b.args || {}), site_url: site };
    check(b.name, args);
    const asOf = b.asOf ? localDate(b.asOf) : undefined;
    if (asOf && asOf > dateAt(0)) throw new Issue(400, '请选择截至今天的日期。');
    const standalone = await scopedSources(
      { ...env, seo: undefined, DB: env.DB, FSEO_API_KEY: undefined },
      id,
    );
    const archive: Cloudflare.Env = {
      ...standalone,
      DB: env.DB,
      seo: {
        strict: true,
        user: id,
        resolve: async (name, a) => {
          if (name.startsWith('get_bing_') || name.startsWith('get_yandex_'))
            return { data: await storedPlatform(archive, id, name, a) };
          if (
            !['query_gsc', 'get_notes', 'get_rank_tracking', 'get_segment_trends'].includes(name) &&
            name !== b.name
          )
            throw new Issue(400, '该历史功能不可用。');
          return { data: await resolveNative(archive, id, name, a, null, [site], undefined, asOf) };
        },
      },
    };
    return { data: await runTool(archive, b.name, args), mode: 'archive' };
  }
  if (b.action === 'manifest') {
    const index = await historyStatus(env, id, site, true);
    return { site, version: 1, days: index.days, windows: index.windows };
  }
  if (b.action === 'packed') {
    const s = windowArgs(b);
    const value = await packedWindow(env, id, s);
    if (!value || value.collected !== b.collected) throw new Issue(409, '历史记录已改变，请重新导出。');
    return { ...s, ...value, encoding: 'gzip+base64url-parts' };
  }
  if (b.action === 'records') {
    const stored = await localBook(env, id, site);
    const edits = (await read<Item>(env, id, 'workspace:changes', {})).value[site] || {};
    const groups = (await read<Item[]>(env, id, 'groups:' + site, [])).value;
    return { version: 1, site, stored, edits, groups, exported: new Date().toISOString() };
  }
  if (b.action === 'maps') {
    const token = await boundSecret(env, id, site, 'gsc');
    if (!token) throw new Issue(409, '请先直连 Search Console。');
    return { sitemaps: await googleSitemaps(token, site) };
  }
  if (b.action === 'days') {
    const s = windowArgs(b),
      n = span(s.start, s.end);
    const all = await readDays(env, id, { ...s, start: dateAt(-n, s.start) });
    return { rows: all.filter((r) => r.date >= s.start), ...compareDays(all, s) };
  }
  if (b.action === 'window') {
    const s = windowArgs(b),
      res = await readWindow(env, id, s);
    if (!res) throw new Issue(404, '当前时段没有匹配的记录。');
    if (!res.data.rows) return res;
    const offset = Number.isInteger(b.offset) && b.offset >= 0 ? b.offset : 0;
    const limit = Number.isInteger(b.limit) && b.limit > 0 && b.limit <= 5000 ? b.limit : 100;
    return { ...res, data: { ...res.data, rows: res.data.rows.slice(offset, offset + limit) } };
  }
  if (b.action === 'export') {
    const dataset = b.dataset,
      channel = b.channel || 'web',
      start = localDate(b.start),
      end = localDate(b.end);
    validateRange(start, end, 5000);
    if (!Object.hasOwn(dimensions, dataset) && !Object.hasOwn(platformNames, dataset))
      throw new Issue(400, '无效类型。');
    return { site, dataset, channel, days: await readDays(env, id, { site, dataset, channel, start, end }) };
  }
  throw new Issue(400, '无效的数据操作。');
}
