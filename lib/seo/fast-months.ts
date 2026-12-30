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
      "SELECT pref_key,updated FROM preferences WHERE user_id=? AND (pref_key GLOB '@bindings:*' OR pref_key IN ('@sites:registry:v1','@official-refresh:v1','workspace:changes','profile')) ORDER BY pref_key",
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
    const key =
      '@month-v1:' +
      toBase64(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([site, type, m]))),
        ),
      );
    const context = JSON.stringify([id, key, binding.updated, book.updated]);
    const ttl = end > dateAt(-5) ? 300000 : m === months[11] ? dayMs : 30 * dayMs;
    let version = 0;
    if (live && secret)
      try {
        const old = await read<string>(env, id, key, '');
        version = old.updated;
        if (!b.force && version <= now && version > now - ttl) {
          const compressed = await unlock(old.value, secret, context);
          return JSON.parse(strFromU8(gunzipSync(bytesOf(compressed))));
        }
      } catch {}
    const value = await runTool(env, 'query_gsc', args);
    if (!Array.isArray(value.rows)) throw new Issue(502, '缺少页面数据。');
    const result = {
      rows: value.rows.map((r: Item) => [r.page, r.clicks, r.impressions]),
      has_more: !!value.has_more,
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
  // Three UI batches run in parallel. Keep just one upstream query active per batch.
  const data: PromiseSettledResult<any>[] = [];
  for (const m of b.months) {
    const [result] = await Promise.allSettled([run(m)]);
    if (result.status === 'rejected' && [401, 403, 429].includes(result.reason?.status)) throw result.reason;
    data.push(result);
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
    const scoped = await scopedSources(env, owner);
    if (!scoped.seo?.strict) return;
    await scoped.DB?.prepare(
      "DELETE FROM preferences WHERE user_id=? AND pref_key GLOB '@month-v1:*' AND updated<?",
    )
      .bind(owner, Date.now() - 31 * dayMs)
      .run();
    await monthPack(scoped, owner, { site, type: 'web', months: windowMonths(dateAt()).slice(-1) });
  } catch {}
}
