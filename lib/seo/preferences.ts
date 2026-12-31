import { Issue } from './provider';
import type { Item as Params } from './store';
export async function preference(env: Cloudflare.Env, who: string, b: Params) {
  const db = env.DB;
  if (!db) throw new Issue(503, '个性化设置暂不可用。');
  if (
    typeof b.key !== 'string' ||
    !/^(profile|filters|tracking|groups|experiments|inspections|comparison|shares|history|configs|notes)(:.*)?$/.test(
      b.key,
    ) ||
    b.key.length > 650
  )
    throw new Issue(400, '设置项无效。');
  const row = await db
    .prepare('SELECT value,updated FROM preferences WHERE user_id=? AND pref_key=?')
    .bind(who, b.key)
    .first<{ value: string; updated: number }>();
  if (!Object.hasOwn(b, 'value')) {
    let value = null;
    if (row && row.value.startsWith('gz:')) {
      const bytes = Uint8Array.from(atob(row.value.slice(3)), (c) => c.charCodeAt(0));
      value = await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip') as any),
      ).json();
    } else if (row) value = JSON.parse(row.value);
    return { value, updated: row?.updated || 0 };
  }
  let v = JSON.stringify(b.value);
  if (v.length > 180000 && (b.key.startsWith('inspections:') || b.key.startsWith('configs:'))) {
    const bytes = new Uint8Array(
      await new Response(
        new Blob([v]).stream().pipeThrough(new CompressionStream('gzip') as any),
      ).arrayBuffer(),
    );
    let buffer = '';
    for (let n = 0; n < bytes.length; n += 10000)
      buffer += String.fromCharCode(...bytes.subarray(n, n + 10000));
    v = 'gz:' + btoa(buffer);
  }
  if (new TextEncoder().encode(v).length > (b.key.startsWith('inspections:') ? 1600000 : 700000))
    throw new Issue(413, '设置容量已满，请先导出并移除较早的记录。');
  const ts = Math.max((row?.updated || 0) + 1, Date.now());
  if (b.updated != null && b.updated !== (row?.updated || 0))
    throw new Issue(409, '设置在其他窗口中发生了变化，请刷新。');
  const up = await db
    .prepare(
      'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES (?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value, updated=excluded.updated WHERE preferences.updated=?',
    )
    .bind(who, b.key, v, ts, row?.updated || 0)
    .run();
  if (!up.meta.changes) throw new Issue(409, '内容已经更新，请刷新。');
  return { updated: ts };
}
