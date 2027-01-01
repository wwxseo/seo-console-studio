import {reserve,acknowledge,center} from './indexnow-center';
import { read, put, siteArg, type Item } from './store';
import { Issue } from './provider';
import { boundSecret } from './connections';
import { encrypt, decrypt } from './accounts';
import { readMap } from './coverage';
import { registry } from './source-router';
import { contentMaps, planBatch, versions, type Versions } from './indexnow-plan';

type Log = {
  at: number;
  state: string;
  count: number;
  status?: number;
  fresh?: number;
  changed?: number;
  paths?: string[];
};
type State = {
  sealed?: string;
  enabled?: boolean;
  known?: Versions;
  checked?: number;
  next?: number;
  lease?: number;
  total?: number;
  pending?: number;
  errors?: number;
  history?: Log[];
  sending?: Versions;
  languages?: number;
  articles?: number;
  verified?: number;
};
const prefix = '@indexnow:',
  hour = 3600000;
const valid = (key: unknown): key is string => typeof key === 'string' && /^[a-zA-Z0-9-]{8,128}$/.test(key);
function provision(env: Cloudflare.Env, site: string) {
  try {
    const v = JSON.parse((env as any).STUDIO_INDEXNOW || '{}');
    if (v.site === site && valid(v.key)) return v.key as string;
  } catch {}
}
async function verify(site: string, key: string, onResponse: (status: number) => void) {
  const file = site + key + '.txt';
  const get = async (url: string) => {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'SearchConsoleStudio/2.34 (IndexNow verification)', Accept: 'text/plain' },
      redirect: 'manual',
      signal: AbortSignal.timeout(9000),
    });
    onResponse(response.status);
    return response;
  };
  let r = await get(file);
  if ([301, 302, 307, 308].includes(r.status)) {
    const target = new URL(r.headers.get('location') || '', site);
    await r.body?.cancel().catch(() => {});
    if (
      target.origin !== new URL(site).origin ||
      target.username ||
      target.password ||
      target.pathname !== '/cdn/shop/files/' + key + '.txt'
    )
      return false;
    r = await get(target.href);
  }
  if (r.status !== 200 || !r.body || Number(r.headers.get('content-length')) > 1024) return false;
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let body = '';
  for (;;) {
    const p = await reader.read();
    if (p.done) break;
    body += decoder.decode(p.value, { stream: true });
    if (body.length > 256) {
      await reader.cancel();
      return false;
    }
  }
  return (body + decoder.decode()).trim() === key;
}
export async function scanContent(site: string) {
  const root = await readMap(site, site + 'sitemap.xml');
  if (!root.index) return versions(site, root.raw);
  const files = contentMaps(site, root.urls);
  if (!files.length || files.length > 40 || !/<\/sitemapindex\s*>/i.test(root.raw))
    throw Error('Invalid content map index');
  const items: Versions = {};
  for (let i = 0; i < files.length; i += 3) {
    const group = await Promise.all(
      files.slice(i, i + 3).map(async (file) => versions(site, (await readMap(site, file)).raw)),
    );
    for (const set of group)
      for (const [url, stamp] of Object.entries(set)) items[url] = Math.max(items[url] || 0, stamp);
  }
  return items;
}
export async function indexNow(env: Cloudflare.Env, user: string, input: Item, automatic = false) {
  const site = siteArg(input.site),
    k = prefix + site;
  if (
    user.includes('::') ||
    user === 'demo' ||
    env.profileRef ||
    !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/$/.test(site) ||
    !(await registry(env, user)).value.entries.some((e) => e.site === site)
  )
    throw new Issue(403, '仅支持主账号已连接的 HTTPS 根站点。');
  const { action } = input;
  if(action==='center'||action==='track')return center(env,user,site,input);
  const saved = await read<State>(env, user, k, {});
  const s = saved.value,
    preset = provision(env, site);
  const now = Date.now();
  const status = () => ({
    configured: !!(s.sealed || preset),
    enabled: s.enabled ?? !!preset,
    baseline: !!s.known,
    total: s.total,
    articles: s.articles,
    languages: s.languages,
    checked: s.checked,
    verified: s.verified,
    next: s.next,
    busy: (s.lease || 0) > Date.now(),
    pending: s.pending || 0,
    history: s.history || [],
  });
  if (action === 'status') return status();
  if (!automatic && input.confirmed !== true) throw new Issue(403, '请确认本次操作。');
  if ((s.lease || 0) > now) throw new Issue(409, '扫描中，请稍后刷新。');
  async function save() {
    saved.updated = await put(env, user, k, s, saved.updated);
  }
  if (action === 'pause') {
    s.enabled = false;
    await save();
    return status();
  }
  if (!['enable', 'scan', 'baseline'].includes(action)) throw new Issue(400, '无效的操作。');
  // A stale first-run button must never submit changes, even if the scheduler just seeded the site.
  if (action === 'baseline') {
    if (s.known) return status();
    if (s.checked && now - s.checked < 60000) throw new Issue(429, '暂缓重试，请稍后再试。');
  }
  if (automatic && (!status().enabled || (s.next || 0) > now)) return status();
  if (s.errors && (s.next || 0) > now && action === 'scan') throw new Issue(429, '暂缓重试，请稍后再试。');
  const binding = await boundSecret(env, user, site, 'bing');
  if (!binding?.sites?.includes(site)) throw new Issue(403, '请先连接同域已验证的 Bing 站点。');
  const key =
    action === 'enable' && input.key ? input.key : s.sealed ? await decrypt(env, user, k, s.sealed) : preset;
  if (!valid(key)) throw new Issue(400, '请配置 8 至 128 位 IndexNow 验证密钥。');
  const log = (row: Log) => {
    s.history = [row, ...(s.history || [])].slice(0, 24);
  };
  if (s.sending) {
    // A previous worker stopped after reserving a batch. Do not replay an unknown result.
    log({ at: now, state: 'unknown', count: Object.keys(s.sending).length });
    delete s.sending;
  }
  s.lease = now + 10 * 60000;
  await save();
  const finish = async () => {
    s.lease = 0;
    s.checked = now;
    await save();
    return status();
  };
  let failure = 'verify';
  let verifyStatus: number | undefined;
  try {
    if (
      !(await verify(site, key, (code) => {
        verifyStatus = code;
      }))
    )
      throw Error('verification');
    s.verified = now;
    if (action === 'enable') {
      if (input.key) s.sealed = await encrypt(env, user, k, key);
      s.enabled = true;
    }
    failure = 'map';
    const current = await scanContent(site),
      paths = Object.keys(current);
    if (!paths.length) throw Error('No eligible URLs');
    const first = !s.known;
    const { batch, next, pending, fresh, changed } = planBatch(s.known, current);
    const urls = Object.keys(batch);
    s.total = paths.length;
    s.pending = pending;
    s.articles = paths.filter((p) => p.includes('/blogs/')).length;
    s.languages = new Set(paths.map((p) => p.match(/^\/([^/]+)\/(?:blogs|pages)\//)?.[1] || 'default')).size;
    s.next = now + hour;
    if (!pending || (action === 'scan' && !status().enabled)) {
      s.known = next;
      s.errors = 0;
      log({ at: now, state: first ? 'baseline' : pending ? 'preview' : 'idle', count: pending });
      return finish();
    }
    // Reserve exact URL versions before the network call, under the storage CAS lease.
    // Reject oversized ledgers before sending anything.
    const reserved = { ...next, ...batch };
    if (new TextEncoder().encode(JSON.stringify(reserved)).length > 960000) throw Error('ledger');
    await reserve(env,user,site,now,batch);
    s.sending = batch;
    s.known = reserved;
    await save();
    failure = 'unknown';
    const result = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'User-Agent': 'SearchConsoleStudio/2.34',
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        host: new URL(site).hostname,
        key,
        keyLocation: site + key + '.txt',
        urlList: urls.map((path) => new URL(path, site).href),
      }),
    });
    const code = result.status;
    await result.body?.cancel().catch(() => {});
    const ok = code === 200 || code === 202;
    if (!ok) {
      s.known = next;
      s.errors = (s.errors || 0) + 1;
      if (code >= 400 && code < 500 && code !== 429) s.enabled = false;
      s.next = now + hour * Math.min(24, 2 ** Math.min(s.errors, 5));
    } else {
      s.errors = 0;
      s.pending = pending - urls.length;
    }
    await acknowledge(env,user,site,now,code,ok||s.enabled===false?0:s.next).catch(()=>console.warn('IndexNow receipt unavailable'));
    delete s.sending;
    log({
      at: now,
      state: code === 200 ? 'accepted' : code === 202 ? 'pending' : 'error',
      count: urls.length,
      status: code,
      fresh,
      changed,
      paths: urls.slice(0, 3),
    });
    return finish();
  } catch (e) {
    if (e instanceof Issue && [409, 413].includes(e.status)) throw e;
    s.errors = (s.errors || 0) + 1;
    s.next = now + hour * Math.min(24, 2 ** Math.min(s.errors, 5));
    const paths = Object.keys(s.sending || {});
    delete s.sending;
    log({
      at: now,
      state: failure,
      count: paths.length,
      paths: paths.slice(0, 3),
      status: failure === 'verify' ? verifyStatus : undefined,
    });
    return finish();
  }
}
export async function runIndexNow(env: Cloudflare.Env, user: string) {
  if (user.includes('::') || user === 'demo') return;
  const sites = (await registry(env, user)).value.entries;
  let candidate = '',
    oldest = Infinity;
  for (const { site } of sites) {
    const { value: s } = await read<State>(env, user, prefix + site, {});
    const next = Math.max(s.next || 0, s.lease || 0);
    if ((s.enabled ?? !!provision(env, site)) && next <= Date.now() && next < oldest) {
      candidate = site;
      oldest = next;
    }
  }
  if (candidate) await indexNow(env, user, { site: candidate, action: 'scan' }, true);
}
