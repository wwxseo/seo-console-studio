import { Issue, runTool } from './provider';
const rowName = (kind: string, site: string) => 'baseline:' + kind + ':' + site;
const shared = 'site-baseline-v1';
export async function baseline(env: Cloudflare.Env, b: { kind: string; site: string }) {
  if (!env.DB || !['history', 'tracking'].includes(b.kind) || typeof b.site !== 'string')
    throw new Issue(400, '未指定正确的站点');
  if (env.profileRef) return {};
  const row = await env.DB.prepare('SELECT value FROM preferences WHERE user_id=? AND pref_key=?')
    .bind(shared, rowName(b.kind, b.site))
    .first<{ value: string }>();
  if (!row) return {};
  const raw = Uint8Array.from(atob(row.value), (c) => c.charCodeAt(0));
  const data = (await new Response(
    new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip') as any),
  ).json()) as any;
  if (data.site !== b.site) throw new Issue(500, '无法读取本站历史');
  if (b.kind === 'history' && env.SITE_INDEX_HINTS) {
    const hint = JSON.parse(env.SITE_INDEX_HINTS);
    if (hint.site === b.site) data.ignoredPaths = hint.ignored;
  }
  return data;
}
