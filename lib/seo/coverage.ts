import { Issue, runTool } from './provider';
import { read, put, siteArg, once, dateAt, type Item } from './store';
import { baseline } from './baseline';
import { preference } from './preferences';
import { mergeHistory, parseInspection, indexVerdict, normalizeCheck } from './inspection';
type Plan = {
  enabled: boolean;
  limit: number;
  mode: string;
  date: string;
  used: number;
  manual?: number;
  delay: number;
  error: string;
  source: string;
  last: string;
};
type Page = { url: string; indexed: boolean | null; checked: string; status: string; [k: string]: any };
const initial = (): Plan => ({
  enabled: false,
  limit: 10,
  mode: 'priority',
  date: dateAt(),
  used: 0,
  delay: 0,
  error: '',
  source: '',
  last: '',
});
const rootUrl = (site: string) => (site.startsWith('sc-domain:') ? 'https://' + site.slice(10) + '/' : site);
const siteOrigin = (site: string) => {
  try {
    const u = new URL(rootUrl(site));
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) ||
      /\.(test|local|internal|localhost|home|lan|invalid)$/i.test(u.hostname)
    )
      throw Error();
    return u;
  } catch {
    throw new Issue(400, '请选择有公开网址的站点。');
  }
};
export function within(site: string, raw: string) {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash || raw.length > 2048)
      return false;
    const h = site.slice(10);
    return site.startsWith('sc-domain:')
      ? url.hostname === h || url.hostname.endsWith('.' + h)
      : url.href.startsWith(site);
  } catch {
    return false;
  }
}
export function records(site: string, base: Item, local: Item) {
  const data = new Map<string, Page>();
  for (const r of local.rows || []) if (r.url) data.set(r.url, normalizeCheck(r));
  for (const [path, reason, rich, last, checked] of base.rows || []) {
    const status = reason.split('\n')[0],
      url = rootUrl(site).replace(/\/$/, '') + path;
    if (!data.has(url))
      data.set(url, {
        url,
        checked,
        indexed: indexVerdict(status),
        status,
        rich_results: rich,
        last_crawl: last,
      });
  }
  return data;
}
export function chooseBatch(rows: Page[], other: string[], plan: Plan, today: string, seedCount: number) {
  const checked = rows.filter((r) => r.checked?.startsWith(today)).length;
  const remaining = Math.max(
    0,
    Math.min(plan.limit - plan.used, 1800 - Math.max(checked, seedCount + plan.used + (plan.manual || 0))),
  );
  const order = rows
    .filter((r) => !r.checked?.startsWith(today))
    .sort((a, b) => String(a.checked || '').localeCompare(b.checked || '') || a.url.localeCompare(b.url));
  const size = Math.min(remaining, 10);
  const priority = plan.mode === 'priority';
  // Keep part of each batch for the oldest records so a large backlog cannot starve them.
  const urgent = priority
    ? [
        ...order.filter((r) => r.indexed === false && r.change === 'loss').map((r) => r.url),
        ...other,
        ...order.filter((r) => r.indexed !== true).map((r) => r.url),
      ]
    : other;
  const oldest = order.map((r) => r.url);
  const slots = priority ? size - Math.floor(size / 4) : size;
  const pending = [...new Set([...urgent.slice(0, slots), ...oldest, ...urgent])];
  return { remaining, checked, next: pending.slice(0, size), backlog: pending.length };
}
export function mergeChecks(site: string, seed: Item, local: Item, batch: Page[]) {
  return mergeHistory(
    [...records(site, seed, local).values()],
    batch,
    local.rows || [],
    local.series || [],
    dateAt(),
  );
}
async function checkedSite(env: Cloudflare.Env, site: string) {
  const data = await runTool(env, 'list_sites', {});
  if (!data.sites?.some((s: Item | string) => (typeof s === 'string' ? s : s.site_url) === site))
    throw new Issue(403, '此账号未连接该站点。');
}
function safeMap(site: string, input: string) {
  const u = siteOrigin(site);
  let x: URL;
  try {
    x = new URL(input, u.origin);
  } catch {
    throw new Issue(400, '无效的站点地图。');
  }
  if (
    x.protocol !== 'https:' ||
    u.origin !== x.origin ||
    x.username ||
    x.password ||
    x.hash ||
    x.href.length > 1024 ||
    !/\/[a-z0-9_-]*sitemap[a-z0-9_.-]*\.xml$/i.test(x.pathname)
  )
    throw new Issue(400, '请使用当前站点的 HTTPS XML 站点地图。');
  return x.href;
}
export async function readMap(site: string, src: string) {
  const data = await fetch(safeMap(site, src), {
    redirect: 'error',
    headers: { accept: 'application/xml,text/xml', 'User-Agent': 'SearchConsoleStudio/2.34 (Sitemap)' },
    signal: AbortSignal.timeout(14000),
  });
  if (!data.ok || !data.body) throw new Issue(502, '无法读取站点地图，请检查地址与权限。');
  const input = data.body.getReader(),
    decoder = new TextDecoder();
  let raw = '';
  while (true) {
    const part = await input.read();
    if (part.done) break;
    raw += decoder.decode(part.value, { stream: true });
    if (raw.length > 6000000) {
      await input.cancel();
      throw new Issue(413, '站点地图过大，请分批导入。');
    }
  }
  if (!/<(?:urlset|sitemapindex)\b/i.test(raw)) throw new Issue(400, '站点未返回有效的 XML 地图。');
  const urls = Array.from(raw.matchAll(/<loc\b[^>]*>\s*([^<]+)\s*<\/loc>/gi), (m) =>
    m[1].trim().replaceAll('&amp;', '&'),
  ).filter((u) => within(site, u));
  return { urls, raw, index: /<sitemapindex\b/i.test(raw) };
}
async function mapPages(env: Cloudflare.Env, site: string, source: string) {
  await checkedSite(env, site);
  const first = await readMap(site, source);
  if (!first.index) return { urls: first.urls, skipped: 0 };
  const candidates = first.urls.filter((u) => {
    try {
      return !!safeMap(site, u);
    } catch {
      return false;
    }
  });
  const resources = candidates.slice(0, 24);
  let skipped = first.urls.length - resources.length;
  const urls: string[] = [];
  for (let i = 0; i < resources.length && urls.length < 10000; i += 3) {
    const parts = await Promise.allSettled(resources.slice(i, i + 3).map((s) => readMap(site, s)));
    for (const part of parts)
      if (part.status === 'fulfilled' && !part.value.index) urls.push(...part.value.urls);
      else skipped++;
    if (urls.length >= 10000) skipped += Math.max(0, resources.length - i - 3);
  }
  return { urls, skipped };
}

export async function indexControl(env: Cloudflare.Env, user: string, b: Item) {
  const site = siteArg(b.site),
    key = '@rotation:' + site,
    history = 'inspections:' + site,
    queueKey = '@map-queue:' + site;
  const s = await read<Plan>(env, user, key, initial());
  const plan = s.value,
    today = dateAt();
  if (plan.date !== today) Object.assign(plan, { date: today, manual: 0, used: 0, error: '', delay: 0 });
  const info = () => ({ ...plan, updated: s.updated });
  const save = async () => {
    s.updated = await put(env, user, key, plan, s.updated);
  };
  const status = async () => {
    const queue = await read<string[]>(env, user, queueKey, []);
    return { ...info(), queued: queue.value.length, queue: queue.value };
  };
  if (b.action === 'status') return status();
  if (b.action === 'lookup') {
    if (typeof b.url !== 'string' || !within(site, b.url)) throw new Issue(400, '请选择本站网址。');
    const [seed, local] = await Promise.all([
      baseline(env, { kind: 'history', site }),
      preference(env, user, { key: history }),
    ]);
    return { row: records(site, seed, (local as Item).value || {}).get(b.url) || null };
  }
  if (b.action === 'discovery') {
    if (b.confirmed !== true || b.updated !== s.updated) throw new Issue(409, '请刷新设置。');
    let urls: string[] = [],
      skipped = 0;
    if (b.method === 'map') {
      const source = safeMap(site, b.source || '/sitemap.xml');
      const found = await mapPages(env, site, source);
      urls = found.urls;
      skipped = found.skipped;
      plan.source = source;
    } else if (b.method === 'gsc') {
      const found = await runTool(env, 'query_gsc', {
        site_url: site,
        dimensions: ['page'],
        days: 90,
        row_limit: 10000,
      });
      urls = (found.rows || []).map((x: Item) => x.page);
    } else throw new Issue(400, '请指定网址来源。');
    const prior = await read<string[]>(env, user, queueKey, []);
    const distinct = [...new Set<string>(urls.filter((x) => within(site, x)))];
    if (!distinct.length) throw new Issue(400, '未能发现符合条件的网址。');
    const joined = [...new Set([...distinct, ...prior.value])],
      queue: string[] = [];
    let used = 0;
    const enc = new TextEncoder();
    for (const u of joined) {
      used += enc.encode(JSON.stringify(u)).length + 1;
      if (used > 1150000 || queue.length >= 10000) break;
      queue.push(u);
    }
    await put(env, user, queueKey, queue, prior.updated);
    await save();
    return {
      ...info(),
      found: distinct.length,
      queued: queue.length,
      skipped,
      truncated: joined.length - queue.length,
    };
  }
  if (b.action === 'save') {
    if (b.confirmed !== true || b.updated !== s.updated) throw new Issue(409, '请重新加载设置再确认。');
    if (
      !Number.isInteger(b.limit) ||
      b.limit < 1 ||
      b.limit > 1800 ||
      !['oldest', 'priority'].includes(b.mode) ||
      typeof b.enabled !== 'boolean'
    )
      throw new Issue(400, '请检查每日上限和轮转顺序。');
    if ((b.enabled && !plan.enabled) || (b.enabled && b.limit > plan.limit)) {
      if (b.consent !== true) throw new Issue(403, '启用自动检查会消耗当前站点的每日配额，请先确认。');
      await checkedSite(env, site);
    }
    Object.assign(plan, { enabled: b.enabled, mode: b.mode, limit: b.limit, error: '' });
    await save();
    return status();
  }
  const manual = b.action === 'inspect';
  if (!['next', 'inspect', 'tick'].includes(b.action)) throw new Issue(400, '无效的检查请求。');
  if (
    b.action === 'tick' &&
    (!plan.enabled || plan.error || plan.delay > Date.now() || plan.used >= plan.limit)
  )
    return info();
  const [seed, stored, queue] = await Promise.all([
    baseline(env, { kind: 'history', site }),
    preference(env, user, { key: history }),
    read<string[]>(env, user, queueKey, []),
  ]);
  const local = (stored as Item).value || {};
  const prior = records(site, seed, local),
    extra = queue.value.filter((url) => !prior.has(url));
  const seedCount = (seed.rows || []).filter((r: string[]) => r[4]?.startsWith(today)).length;
  const selection = chooseBatch([...prior.values()], extra, plan, today, seedCount);
  if (b.action === 'next')
    return { ...info(), ...selection, discovered: prior.size + extra.length, queued: queue.value.length };
  const urls = manual ? b.urls : selection.next;
  if (manual) {
    if (
      b.confirmed !== true ||
      !Array.isArray(urls) ||
      !urls.length ||
      urls.length > 10 ||
      urls.some((u) => !within(site, u))
    )
      throw new Issue(400, '请确认 1 到 10 个本站网址。');
    await once(env, 'inspect', b.requestId);
  } else if (!urls.length) {
    plan.delay = Date.now() + 3600000;
    await save();
    return { ...info(), done: true };
  }
  if (
    manual &&
    (new Set(urls).size !== urls.length ||
      Math.max(selection.checked, seedCount + plan.used + (plan.manual || 0)) + urls.length > 1800)
  )
    throw new Issue(400, '请去除重复网址并确认今日检查额度。');
  if (manual) {
    plan.manual = (plan.manual || 0) + urls.length;
    await save();
  } else {
    plan.used += urls.length;
    plan.delay = Date.now() + 120000;
    await save();
  }
  try {
    const raw = await runTool(env, 'inspect_urls', { site_url: site, urls });
    const batch = parseInspection(raw).filter((r: Page) => within(site, r.url) && urls.includes(r.url));
    if (!batch.length) {
      if (manual) return { ...info(), raw };
      throw new Issue(502, '未收到有效的检查结果，已暂停本次轮转。');
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = attempt ? await preference(env, user, { key: history }) : stored;
      try {
        await preference(env, user, {
          key: history,
          updated: current.updated,
          value: mergeChecks(site, seed, (current as Item).value || {}, batch),
        });
        break;
      } catch (e) {
        if (!(e instanceof Issue && e.status === 409 && attempt < 2)) throw e;
      }
    }
    if (!manual) {
      plan.delay = Date.now() + 12000;
      plan.last = new Date().toISOString();
      if (batch.length !== urls.length) plan.error = '部分网址没有返回结果，已暂停。';
      try {
        await save();
      } catch (e) {
        if (!(e instanceof Issue && e.status === 409)) throw e;
      }
    }
    return { ...info(), rows: batch, raw: batch.length === urls.length ? undefined : raw };
  } catch (e) {
    const msg = e instanceof Issue ? e.message : '无法保存检查结果。请核对剩余额度。';
    if (!manual) {
      plan.error = msg;
      try {
        await save();
      } catch {}
    }
    throw new Issue(e instanceof Issue ? e.status : 502, msg);
  }
}
