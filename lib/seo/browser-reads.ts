import { lock, unlock, toBase64 } from './seal';
import { dateAt, type Item } from './store';
import { check } from './provider';

// Short-lived copies of stable, automatic browser reads only. The public
// API, MCP, live checks, edits, reminders and third-party reports bypass this.
const allowed = new Set([
  'list_sites',
  'get_dashboard',
  'get_site_sparkline',
  'get_portfolio_summary',
  'query_gsc',
  'get_new_pages',
  'get_cannibalization',
  'get_striking_distance',
  'get_core_update_impact',
  'get_decay_map',
  'get_international_seo',
  'get_query_changes',
  'get_migration_compare',
]);
const lifetime = 120000;
const maxEntries = 40;
const prefix = '@recent-report:';
const bytes = new TextEncoder();

async function digest(user: string, credential: string, name: string, args: Item) {
  const source = JSON.stringify([user, credential, dateAt(), name, args]);
  const hash = await crypto.subtle.digest('SHA-256', bytes.encode(source));
  return prefix + toBase64(new Uint8Array(hash));
}
export async function forgetReports(env: Cloudflare.Env, user: string) {
  if (!env.DB) return;
  await env.DB.prepare('DELETE FROM preferences WHERE user_id=? AND pref_key GLOB ?')
    .bind(user, prefix + '*')
    .run();
}
export async function browserRead(
  env: Cloudflare.Env,
  user: string,
  name: string,
  args: Item,
  fresh: () => Promise<any>,
  refresh = false,
) {
  const db = env.DB,
    secret = env.SITE_VAULT_KEY;
  const live = async () => ({ data: await fresh(), reused: false });
  if (
    !db ||
    !secret ||
    !env.FSEO_API_KEY ||
    env.seo?.strict ||
    args.dimension_filter_groups?.some?.((g: Item) =>
      g?.filters?.some?.((v: Item) => v?.dimension === 'brandedClassification'),
    ) ||
    !allowed.has(name) ||
    args.data_state === 'all' ||
    args.data_state === 'hourly_all'
  )
    return live();
  check(name, args);
  const key = await digest(user, env.FSEO_API_KEY, name, args);
  const started = Date.now();
  if (!refresh)
    try {
      const row = await db
        .prepare('SELECT value,updated FROM preferences WHERE user_id=? AND pref_key=?')
        .bind(user, key)
        .first<{ value: string; updated: number }>();
      if (row && row.updated <= started && row.updated > started - lifetime) {
        const data = await unlock(row.value, secret, JSON.stringify([user, key, row.updated]));
        return { data, reused: true };
      }
    } catch {
      /* A cache read or key change must not block a fresh report. */
    }
  // A failed read, a null response or an upstream rate limit never produces an entry.
  const result = await live();
  try {
    const d = result.data;
    if (
      !d ||
      typeof d !== 'object' ||
      Array.isArray(d) ||
      d.error ||
      d.isError ||
      d.rows?.length > 4000 ||
      Date.now() - started >= lifetime
    )
      return result;
    if (bytes.encode(JSON.stringify(d)).length > 320000) return result;
    const sealed = await lock(d, secret, JSON.stringify([user, key, started]));
    await db.batch([
      db
        .prepare(
          'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value,updated=excluded.updated WHERE preferences.updated<=excluded.updated',
        )
        .bind(user, key, sealed, started),
      db
        .prepare(
          'DELETE FROM preferences WHERE user_id=? AND pref_key GLOB ? AND (updated<=? OR pref_key NOT IN (SELECT pref_key FROM preferences WHERE user_id=? AND pref_key GLOB ? ORDER BY updated DESC,pref_key ASC LIMIT ?))',
        )
        .bind(user, prefix + '*', Date.now() - lifetime, user, prefix + '*', maxEntries),
    ]);
  } catch {
    /* Rendering a successful live result does not depend on a cache write. */
  }
  return result;
}
