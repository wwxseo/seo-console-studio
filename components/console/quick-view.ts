import { lock, unlock, toBase64, bytesOf } from '../../lib/seo/seal';
import { gzipSync, gunzipSync, strFromU8 } from 'fflate';
const prefix = 'studio-view-v1:';
let secret = '',
  account = '',
  generation = 0;
export function startViews(key: string, scope: string) {
  secret = key;
  account = scope;
  generation++;
}
export function resetViews() {
  generation++;
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(prefix)) sessionStorage.removeItem(k);
  } catch {}
}
export function cacheable(name: string, args: Record<string, any>) {
  if (args.data_state === 'all' || args.data_state === 'hourly_all') return false;
  return (
    /^(query_gsc|list_sites|get_(dashboard|site_sparkline|portfolio_summary|query_changes|cannibalization|new_pages|striking_distance|decay_map|core_update_impact|international_seo|migration_compare|page_detail|query_detail|rank_tracking|segment_trends|topic_clusters|bing_search|bing_crawl|yandex_indexing|yandex_links|yandex_diagnostics|portfolio_rank_tracking|portfolio_decay_overview)|@month-pack|@yandex-report|@updates)$/.test(
      name,
    ) ||
    (name === '@connect' && args.action === 'data' && ['cloudflare', 'gmc'].includes(args.provider)) ||
    (name === '@baseline' && args.kind === 'history')
  );
}
export function activeView(scope: string) {
  return !!secret && scope === account;
}
export async function viewSlot(scope: string, key: string) {
  if (!secret || scope !== account) return;
  const token = secret,
    stamp = generation;
  try {
    const slot =
      prefix +
      toBase64(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([token, key]))),
        ),
      );
    const valid = () => generation === stamp && token === secret;
    return {
      async get() {
        try {
          const raw = sessionStorage.getItem(slot);
          if (!raw) return;
          const { until, body } = await unlock(raw, token, slot);
          if (until <= Date.now()) {
            sessionStorage.removeItem(slot);
            return;
          }
          if (valid()) return { value: JSON.parse(strFromU8(gunzipSync(bytesOf(body)))), until };
        } catch {}
      },
      async save(value: any) {
        try {
          if (
            !valid() ||
            !value ||
            value.error ||
            value.isError ||
            value.partial ||
            value.remote_unavailable ||
            value.items?.some?.((v: any) => v.error)
          )
            return;
          const raw = new TextEncoder().encode(JSON.stringify(value));
          if (raw.length > 4000000) return;
          const sealed = await lock(
            { until: Date.now() + 300000, body: toBase64(gzipSync(raw, { level: 1 })) },
            token,
            slot,
          );
          if (!valid() || sealed.length > 1000000) return;
          const entries = Object.keys(sessionStorage).filter((k) => k.startsWith(prefix) && k !== slot);
          let size = entries.reduce((n, k) => n + (sessionStorage.getItem(k)?.length || 0), sealed.length);
          while (entries.length && (entries.length >= 80 || size > 2000000)) {
            const k = entries.shift()!;
            size -= sessionStorage.getItem(k)?.length || 0;
            sessionStorage.removeItem(k);
          }
          sessionStorage.setItem(slot, sealed);
        } catch {}
      },
    };
  } catch {
    return;
  }
}
