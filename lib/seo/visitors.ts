import {behaviorReport,ingestBehavior} from './behavior';
import { classify, attributed } from './traffic';
import {locate, type EdgeLocation} from './visit-location';
import { encrypt, decrypt } from './accounts';
import { read, put, needDB, siteArg, dateAt, localDate, type Item } from './store';
import { registry } from './source-router';
import { Issue } from './provider';

const directory = '@visitor-installations';
const valid = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{10,64}$/.test(v);
const prefix = (site: string, day: string) => '@visits:' + encodeURIComponent(site) + ':' + day + ':';
const sources = [
  'Google 搜索',
  'Bing 搜索',
  'Google Ads',
  'Bing Ads',
  'ChatGPT',
  'Gemini',
  'Claude',
  'Perplexity',
  'Pinterest',
  'Facebook',
  'Instagram',
  '直接访问',
  '其他来源',
];
const events = ['WhatsApp', '复制邮箱', '点击邮箱', '开始填表', '提交表单'];
export function mergeVisit(old: Item | null, b: Item, now: number, edge:EdgeLocation={}) {
  if (
    !valid(b.sid) ||
    !valid(b.pid) ||
    typeof b.path !== 'string' ||
    !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?(?:(?:products|collections|blogs|pages|policies)\/[\p{L}\p{N}_./-]+|cart|search)?$/iu.test(
      b.path,
    ) ||
    b.path.length > 240 ||
    b.path.includes('..')
  )
    return null;
  const pages: Item[] = old?.pages || [];
  const page = pages.find((p) => p.id === b.pid);
  if (!page && pages.length >= 100) return null;
  const p = page || {
    id: b.pid,
    path: b.path,
    at: Math.min(now, Math.max(now - 1800000, Number(b.at) || now)),
    seconds: 0,
    events: [],
  };
  if (p.path !== b.path) return null;
  p.seconds = Math.max(p.seconds, Math.min(1800, Math.round(Number(b.seconds) || 0)));
  p.events = events.filter((e) => p.events.includes(e) || (Array.isArray(b.events) && b.events.includes(e)));
  // Snapshots are cumulative per page. Retries and older reports must not add clicks.
  if (p.events.includes('WhatsApp') && Number.isInteger(b.waClicks) && b.waClicks > 0 && b.waClicks <= 120)
    p.waClicks = Math.max(p.waClicks || 0, b.waClicks);
  // The client resends cumulative counts. Ignore stale snapshots and unknown fields.
  for (const key of ['contact_copy', 'contact_click', 'footer_click']) {
    const value = b.emailActions?.[key];
    if (!Number.isInteger(value) || value < 1 || value > 120) continue;
    if (!p.events.includes(key === 'contact_copy' ? '复制邮箱' : '点击邮箱')) continue;
    (p.emailActions ??= {})[key] = Math.max(p.emailActions?.[key] || 0, value);
  }
  if (!page) pages.push(p);
  pages.sort((a, b) => a.at - b.at);
  return {
    sid: b.sid,
    last: now,
    pages,
    ...(old ? {
      source:old.source, via:old.via, host:old.host,
      utm:old.utm, medium:old.medium, click:old.click,
      marks:old.marks, conflict:old.conflict, inferred:old.inferred, restored:old.restored,
    } : b.signals===1 ? classify(b) : {
    via: ['来源域名', 'UTM', '广告标识', '无来源信息'].includes(b.via) ? b.via : '',
    host: b.via === '来源域名' && typeof b.host === 'string' &&
      /^(?:google\.(?:com|cat|[a-z]{2}|(?:co|com)\.[a-z]{2})|(?:[a-z0-9-]+\.){0,2}(?:bing\.com|chatgpt\.com|perplexity\.ai|claude\.ai|pinterest\.com|pin\.it|facebook\.com|fb\.com|instagram\.com)|(?:gemini|bard)\.google\.com|chat\.openai\.com)$/.test(b.host) && b.host.length <= 90 ? b.host : '',
    source: (sources.includes(b.source) ? b.source : '其他来源'),
    }),
    automatedClient:old?.automatedClient===true||b.automatedClient===true,
    device: old?.device || (['手机', '电脑', '平板'].includes(b.device) ? b.device : '未知'),
    repeat: old?.repeat ?? (typeof b.repeat === 'boolean' ? b.repeat : null),
    ...locate(old,b,edge),
  };
}
async function accept(req: Request, env: Cloudflare.Env, edge:EdgeLocation) {
  const behavior=new URL(req.url).pathname==='/api/behavior';
  const origin = req.headers.get('origin');
  if (
    req.method !== 'POST' ||
    !origin ||
    !origin.startsWith('https://') ||
    !req.body ||
    /bot|crawler|spider|headless|lighthouse|preview/i.test(req.headers.get('user-agent') || '')
  )
    return;
  const reader = req.body.getReader(),
    decoder = new TextDecoder();
  let raw = '',
    bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((bytes += value.length) > (behavior ? (new URL(req.url).searchParams.get('rr')==='1'?465000:40960) : 2048)) {
      await reader.cancel();
      return;
    }
    raw += decoder.decode(value, { stream: true });
  }
  const b = JSON.parse(raw + decoder.decode());
  if (bytes>40960 && (b?.format!==2||(!b.rr&&!b.changes)))return;
  if (!valid(b?.install) || !valid(b.sid)) return;
  // Store a single diagnostic flag, never the raw browser string.
  b.automatedClient=/curl\/|wget\/|python-requests|httpclient|playwright|puppeteer|selenium|phantomjs|scrapy/i.test(req.headers.get('user-agent')||'');
  const entry = await read(env, directory, b.install, '');
  if (!entry.value) return;
  const { user, site } = await decrypt(env, directory, b.install, entry.value);
  if (new URL(site).origin !== origin) return;
  if(behavior){if(!b.automatedClient)await ingestBehavior(env,user,site,b);return;}
  const start = prefix(site, dateAt()),
    key = start + b.sid;
  for (let i = 0; i < 3; i++) {
    const row = await read(env, user, key, '');
    const old = row.value ? await decrypt(env, user, key, row.value) : null;
    const visit = mergeVisit(old, b, Date.now(), edge);
    if (!visit) return;
    if (
      !old &&
      (await needDB(env)
        .prepare(
          'SELECT 1 FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? LIMIT 1 OFFSET 4999',
        )
        .bind(user, start, start + '~')
        .first())
    )
      return;
    try {
      await put(env, user, key, await encrypt(env, user, key, visit), row.updated);
      return;
    } catch (e) {
      if (!(e instanceof Issue && e.status === 409)) throw e;
    }
  }
}
export async function collectVisit(req: Request, env: Cloudflare.Env,edge:EdgeLocation={}) {
  try {
    await accept(req, env, edge);
  } catch {
    /* Never reflect visitor data or installation status. */
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
export async function visitorControl(env: Cloudflare.Env, user: string, b: Item) {
  const site = siteArg(b.site_url),
    day = b.day ? localDate(b.day) : dateAt();
  const config = '@visit-id:' + site;
  const saved = await read(env, user, config, '');
  let install = saved.value;
  if (b.action === 'enable' && !install) {
    if (
      !/^https:\/\/[^/]+\/?$/.test(site) ||
      !(await registry(env, user)).value.entries.some((e) => e.site === site)
    )
      throw new Issue(403, '请先登记 HTTPS 站点根地址。');
    install = crypto.randomUUID();
    await put(env, user, config, install, saved.updated);
  }
  if (install && ['enable', 'disable'].includes(b.action)) {
    const row = await read(env, directory, install, '');
    await put(
      env,
      directory,
      install,
      b.action === 'disable' ? '' : await encrypt(env, directory, install, { user, site }),
      row.updated,
    );
  }
  const enabled = !!install && !!(await read(env, directory, install, '')).value;
  if(b.action==='behavior'||b.action==='replay')return behaviorReport(env,user,site,day,b,enabled);
  const start = prefix(site, day);
  const rows = await needDB(env)
    .prepare(
      'SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>? AND pref_key<? ORDER BY pref_key LIMIT 101',
    )
    .bind(user, start + (valid(b.cursor) ? b.cursor : ''), start + '~')
    .all<{ pref_key: string; value: string }>();
  const visits = await Promise.all(
    rows.results.slice(0, 100).map((r) => decrypt(env, user, r.pref_key, JSON.parse(r.value))),
  );
  return {
    enabled,
    install,
    day,
    visits: visits.map(attributed),
    cursor: rows.results.length > 100 ? rows.results[99].pref_key.slice(start.length) : '',
  };
}
