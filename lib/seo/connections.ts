import { gscConnect, verifyGscSite, isBrandQuery, brandQuery } from './gsc';
import { forgetReports } from './browser-reads';
import { Issue, runTool, check } from './provider';
import { read, put, siteArg, type Item } from './store';
import { encrypt, decrypt } from './accounts';
import { cfConnect, cloudLog, merchantConnect, merchantData, tokenArg } from './cloud-data';
import { webmasterConnect, bingData, yandexData, bingChildren } from './webmaster';
type RecordMap = Record<string, Item>;
const key = (site: string) => '@bindings:' + site;
export const readKey = (env: Cloudflare.Env, user: string, site: string) =>
  read<RecordMap>(env, user, key(site), {});
const webmasters = ['bing', 'yandex'];
const metadata = (name: string, v: Item) => ({
  disabled: !!v.disabled,
  connected: !!v.sealed,
  preset: webmasters.includes(name) && !v.sealed && !v.disabled,
  display: v.label || '',
  date: v.date || 0,
});
export async function connections(env: Cloudflare.Env, user: string, b: Item) {
  const site = siteArg(b.site),
    all = await readKey(env, user, site),
    name = b.provider;
  const list = () => ({
    updated: all.updated,
    providers: Object.fromEntries(
      ['bing', 'yandex', 'cloudflare', 'gmc', 'gsc'].map((x) => [
        x,
        { ...metadata(x, all.value[x] || {}), ...(env.seo?.strict ? { preset: false } : {}) },
      ]),
    ),
  });
  if (b.action === 'list') {
    const out = list();
    return { ...out, strict: !!env.seo?.strict };
  }
  if (!['bing', 'yandex', 'cloudflare', 'gmc', 'gsc'].includes(name)) throw new Issue(400, '无效的平台。');
  const k = key(site) + '|' + name;
  const v = all.value[name] || {};
  if (b.action === 'data') {
    if (!v.sealed || v.disabled) throw new Issue(403, '尚未连接此站点。');
    const secret = await decrypt(env, user, k, v.sealed);
    if (name === 'gmc') return merchantData(secret, b);
    if (name === 'cloudflare') return cloudLog(secret, b);
    throw new Issue(400, '请使用数据面板读取。');
  }
  if (!['connect', 'disconnect', 'useProvider'].includes(b.action) || b.confirmed !== true)
    throw new Issue(403, '请确认连接操作。');
  if (all.updated !== b.updated) throw new Issue(409, '连接已更改，请刷新后重试。');
  if (b.action === 'disconnect') all.value[name] = { disabled: true, date: Date.now() };
  else {
    if (b.action === 'useProvider') {
      if (env.seo?.strict) throw new Issue(409, '独立模式不使用旧数据源。');
      const available = await runTool(env, 'list_sites', {});
      if (!available.sites?.some((x: any) => (x.site_url || x) === site))
        throw new Issue(403, '当前站点未授权。');
      if (!webmasters.includes(name)) throw new Issue(400, '请提供连接凭据。');
      await runTool(env, name === 'bing' ? 'get_bing_search' : 'get_yandex_diagnostics', {
        site_url: site,
        ...(name === 'bing' ? { days: 7, limit: 1 } : {}),
      });
      delete all.value[name];
    } else {
      let shared: Item | null = null;
      if (b.reuseSite) {
        const from = siteArg(b.reuseSite);
        if (from === site || !['gsc', 'bing', 'yandex'].includes(name))
          throw new Issue(400, '请选择另一个已连接的站点。');
        shared = await boundSecret(env, user, from, name);
        if (!shared) throw new Issue(409, '该站点没有可复用的授权。');
      }
      const credential: Item = shared
        ? name === 'gsc'
          ? await verifyGscSite(site, shared)
          : await webmasterConnect(site, name, shared.token)
        : name === 'gsc'
          ? await gscConnect(site, b)
          : name === 'gmc'
            ? await merchantConnect(b)
            : name === 'cloudflare'
              ? await cfConnect(site, tokenArg(b.token))
              : await webmasterConnect(site, name, tokenArg(b.token));
      const sealed = await encrypt(env, user, k, credential);
      const label = name === 'gmc' ? credential.account : name === 'cloudflare' ? credential.domain : site;
      all.value[name] = { sealed, label, date: Date.now() };
    }
  }
  all.updated = await put(env, user, key(site), all.value, all.updated);
  if (env.DB) await forgetReports(env, user).catch(() => {});
  return { ...list(), strict: !!env.seo?.strict };
}
export async function webmasterRead(
  env: Cloudflare.Env,
  user: string,
  name: string,
  args: Item,
  fullSample = false,
  feed?: string,
) {
  if (name === 'query_gsc' && isBrandQuery(args)) {
    const site = siteArg(args.site_url),
      row = (await readKey(env, user, site)).value.gsc;
    if (!row?.sealed || row.disabled)
      throw new Issue(403, '请先在品牌分类中连接 Google Search Console 只读权限。');
    return brandQuery(await decrypt(env, user, key(site) + '|gsc', row.sealed), args);
  }
  const kind = name.startsWith('get_bing_') ? 'bing' : name.startsWith('get_yandex_') ? 'yandex' : '';
  if (!kind || !env.DB) return null;
  check(name, args);
  const site = siteArg(args.site_url),
    row = (await readKey(env, user, site)).value[kind];
  if (row?.disabled && env.seo?.strict && !feed) return null;
  if (row?.disabled) throw new Issue(403, '已在本站断开此数据连接。');
  if (!row?.sealed) return null;
  const c = await decrypt(env, user, key(site) + '|' + kind, row.sealed);
  if (kind === 'bing' && feed) return bingChildren(c, args.bing_site || c.sites[0], feed);
  return kind === 'bing'
    ? bingData(c, name, args)
    : yandexData(
        c,
        name,
        fullSample && ['get_yandex_indexing', 'get_yandex_links'].includes(name)
          ? { ...args, limit: 1000 }
          : args,
      );
}

export async function boundSecret(env: Cloudflare.Env, user: string, site: string, provider: string) {
  const entry = (await readKey(env, user, site)).value[provider];
  if (!entry?.sealed || entry.disabled) return null;
  return (await decrypt(env, user, key(site) + '|' + provider, entry.sealed)) as Item;
}
