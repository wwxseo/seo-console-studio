import { gzipSync, gunzipSync, strFromU8 } from 'fflate';
import { bytesOf, toBase64, lock, unlock } from './seal';
import { read, dateAt, type Item } from './store';
export type SnapshotMode = { enabled: boolean; refresh: boolean; hit: boolean; rankRequest?: Item };
const prefix = '@view15:';
const lifetime = 6 * 3600000;
const names = new Set([
  'query_gsc',
  'get_dashboard',
  'get_decay_map',
  'get_rank_tracking',
  'get_topic_clusters',
  'get_segment_trends',
  'get_site_sparkline',
  'get_new_pages',
  'get_cannibalization',
  'get_striking_distance',
  'get_query_changes',
  'get_core_update_impact',
  'get_international_seo',
]);
const encode = new TextEncoder();
export function sliceRanks(data: Item, a: Item) {
  const search = a.search?.toLowerCase().trim();
  const selected = data.keywords.filter(
    (r: Item) =>
      (!search || r.keyword.toLowerCase().trim().includes(search)) &&
      (!a.view ||
        a.view === 'all' ||
        (a.view === 'improved' ? r.position_change < 0 : r.position_change > 0)),
  );
  const limit = a.limit || 20;
  return {
    ...data,
    keywords: selected.slice(0, limit),
    matched: selected.length,
    truncated: !!data.truncated || selected.length > limit,
  };
}
// Only merge complete daily series. Requery the recent tail for late GSC corrections.
export function tailRange(old: Item, start: string, end: string) {
  if (
    old.has_more ||
    old.truncated ||
    old.metadata ||
    !Array.isArray(old.rows) ||
    old.start_date > start ||
    old.end_date >= end ||
    old.end_date < dateAt(-6, end)
  )
    return;
  const from = dateAt(-6, end);
  if (from <= start || old.end_date < dateAt(-1, from)) return;
  const rows = old.rows.filter((r: Item) => r.date >= start && r.date < from);
  if (
    rows.length !== (Date.parse(from) - Date.parse(start)) / 86400000 ||
    rows.some((r: Item, i: number) => r.date !== dateAt(i, start))
  )
    return;
  return { rows, from };
}
export async function snapshot(
  env: Cloudflare.Env,
  id: string,
  name: string,
  a: Item,
  mode: SnapshotMode,
  fetch: (args: Item) => Promise<Item>,
) {
  const db = env.DB,
    secret = env.SITE_VAULT_KEY,
    site = a.site_url;
  if (
    !mode.enabled ||
    !db ||
    !secret ||
    !site ||
    !names.has(name) ||
    (a.sitemap_only && name !== 'get_decay_map') ||
    (a.data_state && a.data_state !== 'final')
  )
    return fetch(a);
  const rank = name === 'get_rank_tracking',
    today = dateAt(),
    now = Date.now();
  const full = rank ? { ...a, search: '', view: 'all', limit: 10000 } : a;
  const daily =
    name === 'query_gsc' &&
    a.dimensions?.length === 1 &&
    a.dimensions[0] === 'date' &&
    !a.start_row &&
    !a.start_date &&
    !a.end_date &&
    (a.days || 28) <= 365 &&
    (a.row_limit || 1000) > (a.days || 28);
  const deliver = (data: Item) =>
    rank ? sliceRanks(data, mode.rankRequest === a ? { ...a, limit: 10000 } : a) : data;
  let key: string, ctx: string, prior: Item | undefined;
  try {
    const useHistory = name === 'get_decay_map' && a.sitemap_only !== false && !env.profileRef;
    const versions = await db
      .prepare(
        'SELECT pref_key,updated FROM preferences WHERE (user_id=? AND pref_key IN (?,?,?)) OR (user_id=? AND pref_key=?) ORDER BY pref_key',
      )
      .bind(
        id,
        '@sites:registry:v1',
        '@bindings:' + site,
        rank || name === 'get_topic_clusters' || name === 'get_segment_trends'
          ? '@owned:v1:' + site
          : '@sites:registry:v1',
        useHistory ? 'site-baseline-v1' : id,
        useHistory ? 'baseline:history:' + site : '@sites:registry:v1',
      )
      .all();
    const fingerprint = JSON.stringify([
      id,
      ...(name === 'get_decay_map' ? ['decay-v3'] : name === 'get_portfolio_decay_overview' ? ['decay-v2'] : []),
      name,
      Object.entries(full).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)),
      versions.results,
    ]);
    key =
      prefix + toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(fingerprint))));
    ctx = JSON.stringify([id, key]);
    if (!mode.refresh) {
      const row = await read<string>(env, id, key, '');
      if (row.value && row.updated <= now && row.updated > now - 7 * 86400000) {
        const raw = await unlock(row.value, secret, ctx);
        const saved = JSON.parse(strFromU8(gunzipSync(bytesOf(raw))));
        if (saved.day === today && now - row.updated < lifetime) {
          const result = deliver(saved.data);
          mode.hit = true;
          return result;
        }
        if (daily && saved.day < today && now - saved.base < 7 * 86400000) prior = saved;
      }
    }
  } catch {
    return fetch(a);
  }
  let data: Item | undefined,
    base = now;
  if (prior) {
    const end = dateAt(-2),
      start = dateAt(1 - (a.days || 28), end);
    const tail = tailRange(prior.data, start, end);
    if (tail) {
      const { days, ...args } = a;
      const next = await fetch({ ...args, start_date: tail.from, end_date: end });
      if (
        next.source === 'google' &&
        !next.has_more &&
        !next.metadata &&
        next.aggregation_type === prior.data.aggregation_type &&
        next.rows?.every((r: Item) => r.date >= tail.from && r.date <= end)
      ) {
        const rows = [...tail.rows, ...next.rows];
        data = { ...next, start_date: start, rows, row_count: rows.length };
        base = prior.base;
      }
    }
  }
  data ??= await fetch(full);
  if (
    data.source === 'google' &&
    !data.error &&
    !data.partial &&
    !data.partial_failure &&
    (!data.truncated ||
      (name === 'get_topic_clusters' && data.unclustered?.matched_queries?.length === a.unclustered_limit)) &&
    !data.groups?.some?.((g: Item) => g.error) &&
    !data.has_more &&
    dateAt() === today
  ) {
    try {
      const raw = encode.encode(JSON.stringify({ day: today, base, data }));
      if (raw.length <= 4000000) {
        const packed = toBase64(gzipSync(raw, { level: 1 }));
        if (packed.length < 750000) {
          const value = JSON.stringify(await lock(packed, secret, ctx));
          await db.batch([
            db
              .prepare(
                'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value,updated=excluded.updated WHERE preferences.updated<=excluded.updated',
              )
              .bind(id, key, value, now),
            db
              .prepare(
                'DELETE FROM preferences WHERE user_id=? AND pref_key GLOB ? AND (updated<? OR pref_key NOT IN (SELECT pref_key FROM preferences WHERE user_id=? AND pref_key GLOB ? ORDER BY updated DESC,pref_key LIMIT 64))',
              )
              .bind(id, prefix + '*', now - 7 * 86400000, id, prefix + '*'),
          ]);
        }
      }
    } catch {
      /* Successful upstream reads must survive cache write failures. */
    }
  }
  return deliver(data);
}
