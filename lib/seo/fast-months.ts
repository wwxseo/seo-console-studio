import { gzipSync, gunzipSync, strFromU8 } from 'fflate';
import { lock, unlock, toBase64, bytesOf } from './seal';
import { dateAt, read, put, siteArg, type Item } from './store';
import { Issue, runTool, check } from './provider';
import { scopedSources, registry } from './source-router';
const dayMs = 86400000;
export async function tabKey(env: Cloudflare.Env, id: string) {
  if (!env.SITE_VAULT_KEY || !env.seo?.strict || !env.DB) return '';
  try {
    const row = await env.DB.prepare(
      "SELECT pref_key,updated FROM preferences WHERE user_id=? AND (pref_key GLOB '@bindings:*' OR pref_key GLOB '@map-queue:*' OR pref_key GLOB '@owned:v1:*' OR pref_key IN ('@sites:registry:v1','@official-refresh:v1','workspace:changes','profile')) ORDER BY pref_key",
    )
      .bind(id)
      .all<{ pref_key: string; updated: number }>();
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.SITE_VAULT_KEY),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    return toBase64(
      new Uint8Array(
        await crypto.subtle.sign(
          'HMAC',
          key,
          new TextEncoder().encode(JSON.stringify(['reports-v1', id, row.results, dateAt()])),
        ),
      ),
    );
  } catch {
    return '';
  }
}
export const windowMonths = (now: string) =>
  Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.slice(0, 7) + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + i - 12);
    return d.toISOString().slice(0, 7);
  });
export async function monthPack(env: Cloudflare.Env, id: string, b: Item) {
  const site = siteArg(b.site),
    type = b.type || 'web',
    months = windowMonths(dateAt());
  if (
    !env.seo?.strict ||
    !Array.isArray(b.months) ||
    !b.months.length ||
    b.months.length > 4 ||
    new Set(b.months).size !== b.months.length ||
    !b.months.every((m: string) => months.includes(m))
  )
    throw new Issue(400, '请检查月份范围。');
  const book = await registry(env, id);
  if (!book.value.entries.some((e) => e.site === site)) throw new Issue(403, '未登记站点。');
  const binding = await read<Item>(env, id, '@bindings:' + site, {});
  const live = !!binding.value.gsc?.sealed && !binding.value.gsc?.disabled;
  const secret = env.SITE_VAULT_KEY;
  const now = Date.now();
  // Read the entire batch in one round trip. Old storage adapters may only support first().
  const monthKeys = new Map<string, string>();
  const saved = new Map<string, { value: string; updated: number }>();
  let prefetched = false;
  if (live && secret) {
    await Promise.all(
      b.months.map(async (m: string) =>
        monthKeys.set(
          m,
          '@month-v2:' +
            toBase64(
              new Uint8Array(
                await crypto.subtle.digest(
                  'SHA-256',
                  new TextEncoder().encode(JSON.stringify([site, type, m])),
                ),
              ),
            ),
        ),
      ),
    );
    try {
      const slots = Array.from(monthKeys.values());
      const items = await env
        .DB!.prepare(
          'SELECT pref_key,value,updated FROM preferences WHERE user_id=? AND pref_key IN (' +
            slots.map(() => '?').join(',') +
            ')',
        )
        .bind(id, ...slots)
        .all<{ pref_key: string; value: string; updated: number }>();
      for (const row of items.results)
        saved.set(row.pref_key, { value: JSON.parse(row.value), updated: row.updated });
      prefetched = true;
    } catch {}
  }
  const run = async (m: string) => {
    const d = new Date(m + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + 1);
    const end = dateAt(-1, d.toISOString().slice(0, 10));
    const args = {
      site_url: site,
      start_date: m + '-01',
      end_date: end,
      search_type: type,
      dimensions: ['page'],
      row_limit: 25000,
    };
    check('query_gsc', args);
    const key = monthKeys.get(m) || '';
    const context = JSON.stringify([id, key, binding.updated, book.updated]);
    const ttl = end > dateAt(-5) ? 300000 : m === months[11] ? dayMs : 30 * dayMs;
    let version = 0;
    if (live && secret)
      try {
        const old = prefetched
          ? (saved.get(key) ?? { updated: 0, value: '' })
          : await read<string>(env, id, key, '');
        version = old.updated;
        if (!b.force && version <= now && version > now - ttl) {
          const compressed = await unlock(old.value, secret, context);
          return JSON.parse(strFromU8(gunzipSync(bytesOf(compressed))));
        }
      } catch {}
    const value = await runTool(env, 'query_gsc', args);
    if (!Array.isArray(value.rows)) throw new Issue(502, '缺少页面数据。');
    const result = {
      rows: value.rows.map((r: Item) =>
        r.position == null
          ? [r.page, r.clicks, r.impressions]
          : [r.page, r.clicks, r.impressions, r.position],
      ),
      has_more: !!(value.has_more || value.truncated),
    };
    if (secret && live && value.source === 'google' && !result.has_more)
      try {
        const raw = new TextEncoder().encode(JSON.stringify(result));
        if (raw.length < 5000000) {
          const payload = toBase64(gzipSync(raw, { level: 1 }));
          if (payload.length < 800000) await put(env, id, key, await lock(payload, secret, context), version);
        }
      } catch {}
    return result;
  };
  // At most two upstream reads per group. Stop scheduling on auth or quota errors.
  const data: PromiseSettledResult<any>[] = [];
  const width = live ? 2 : 1;
  for (let i = 0; i < b.months.length; i += width) {
    const wave = await Promise.allSettled(b.months.slice(i, i + width).map(run));
    for (const result of wave) {
      if (result.status === 'rejected' && [401, 403, 429].includes(result.reason?.status))
        throw result.reason;
      data.push(result);
    }
  }
  return {
    items: data.map((v) =>
      v.status === 'fulfilled'
        ? v.value
        : { error: v.reason instanceof Issue ? v.reason.message : '月度读取失败' },
    ),
  };
}
// The daily collection is already committed. Warming a report cannot change its outcome.
export async function warmLast(env: Cloudflare.Env, owner: string, site: string) {
  try {
    const start = Date.now();
    const scoped = await scopedSources(
      { ...env, DB: env.DB, SITE_VAULT_KEY: env.SITE_VAULT_KEY, seo: undefined },
      owner,
      { enabled: true, refresh: false, hit: false },
    );
    if (!scoped.seo?.strict) return;
    await scoped.DB?.prepare(
      "DELETE FROM preferences WHERE user_id=? AND pref_key GLOB '@month-v[12]:*' AND updated<?",
    )
      .bind(owner, Date.now() - 31 * dayMs)
      .run();
    // Use the existing daily job only. Bound extra work and stop on errors.
    const opts = { site_url: site, search_type: 'web' };
    await runTool(scoped, 'query_gsc', { ...opts, days: 28, dimensions: ['date'], row_limit: 500 });
    if (Date.now() - start < 9000) await runTool(scoped, 'get_dashboard', { ...opts, days: 28, limit: 100 });
    if (Date.now() - start < 9000)
      await monthPack(scoped, owner, { site, type: 'web', months: windowMonths(dateAt()).slice(-1) });
    if (Date.now() - start < 9000)
      await runTool(scoped, 'get_rank_tracking', { ...opts, days: 90, limit: 100, view: 'all' });
  } catch {}
}
