import { Issue } from './provider';
export type Item = Record<string, any>;
export function needDB(env: Cloudflare.Env) {
  if (!env.DB) throw new Issue(503, '暂时无法访问站内存储。');
  return env.DB;
}
export async function read<T>(env: Cloudflare.Env, user: string, key: string, initial: T) {
  const row = await needDB(env)
    .prepare('SELECT value,updated FROM preferences WHERE user_id=? AND pref_key=?')
    .bind(user, key)
    .first<{ value: string; updated: number }>();
  return { value: (row ? JSON.parse(row.value) : initial) as T, updated: row?.updated || 0 };
}
export async function put(env: Cloudflare.Env, user: string, key: string, value: unknown, version: number) {
  const db = needDB(env);
  const v = JSON.stringify(value);
  if (!v || new TextEncoder().encode(v).length > 1200000)
    throw new Issue(413, '已超出单项容量，请减少记录条数。');
  const ts = Math.max(Date.now(), version + 1);
  const save = version
    ? db
        .prepare('UPDATE preferences SET value=?, updated=? WHERE user_id=? AND pref_key=? AND updated=?')
        .bind(v, ts, user, key, version)
    : db
        .prepare('INSERT OR IGNORE INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?)')
        .bind(user, key, v, ts);
  if (!(await save.run()).meta.changes) throw new Issue(409, '数据已在其他窗口更新，请刷新后重试。');
  return ts;
}
export async function modify<T>(
  env: Cloudflare.Env,
  user: string,
  key: string,
  initial: T,
  edit: (v: T) => T,
  version?: number,
) {
  const current = await read(env, user, key, initial);
  if (version != null && current.updated !== version) throw new Issue(409, '数据已更新，请刷新后再操作。');
  const value = edit(current.value);
  const updated = await put(env, user, key, value, current.updated);
  return { value, updated };
}
export function siteArg(site: any) {
  if (
    typeof site !== 'string' ||
    !site ||
    site.length > 520 ||
    !/^(?:https?:\/\/|sc-domain:|sc-creator-profile:)[^\s<>]+$/i.test(site)
  )
    throw new Issue(400, '请选择站点');
  return site;
}
export function textArg(input: any, max = 200, optional = false) {
  if (optional && input == null) return '';
  if (typeof input !== 'string' || (!optional && !input.trim()) || input.length > max)
    throw new Issue(400, '请检查必填项与内容长度。');
  return input.trim();
}
export const dateAt = (n = 0, d?: string) =>
  new Date((d ? Date.parse(d + 'T00:00:00Z') : Date.now() + 8 * 3600000) + n * 86400000)
    .toISOString()
    .slice(0, 10);
export function localDate(v: any) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    dateAt(0, v) !== v
  )
    throw new Issue(400, '无效日期');
  return v;
}
export async function once(env: Cloudflare.Env, action: string, id: unknown, until = Date.now() + 86400000) {
  if (typeof id !== 'string' || !/^[a-z0-9:._-]{12,180}$/i.test(id))
    throw new Issue(400, '缺少本次操作的编号。');
  const db = needDB(env);
  const r = await db.batch([
    db.prepare('DELETE FROM operations WHERE until<?').bind(Date.now()),
    db.prepare('INSERT OR IGNORE INTO operations(id,until) VALUES (?,?)').bind(action + ':' + id, until),
  ]);
  if (!r[1].meta.changes) throw new Issue(409, '本次操作已提交，请勿重复执行。');
}
