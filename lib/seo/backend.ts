import { reports, readReport, diagnostics } from './mcp-reports';
import { evidence } from './mcp-evidence';
import { guide } from './mcp-guide';
import { version } from './version';
import { bingSources } from './bing-sources';
import { indexNow } from './indexnow';
import {cloudTools,cloudView} from './cloud-ops';
import type { EdgeLocation } from './visit-location';
import {historyTools,visitorHistory} from './visitor-history';
import { collectVisit, visitorControl } from './visitors';
import { recordReviewTool } from './experiment-schema';
import { recordReview } from './workspace';
import { gaTool, gaRead, gaControl } from './ga';
import { noteTools, noteChange } from './workspace';
import { refreshSearchHistory } from './refresh';
import { scopedSources, dataCenter } from './source-router';
import { summarizeLanguageDays, validLanguageBatch } from './language';
import { childFeeds } from './bing-feeds';
import { history as detailHistory } from './detail-archive';
import { yandexSearch } from './yandex-search';
import { combineEvents } from './yandex';
import { templates, renderPrompt } from './prompts';
import { preference } from './preferences';
import { connections, webmasterRead } from './connections';
import { mailControl } from './mail';
import { indexControl } from './coverage';
import { manageKeys, serviceIdentity, usesLocalKey, documentation } from './keys';
import { getAccount, accounts } from './accounts';
import { monthPack, tabKey } from './fast-months';
import { browserRead } from './browser-reads';
import { manageAccess, reader, teamBoard } from './access';
import { editedRead, workspaceEdit, restoreKeywords } from './workspace';
import { graph } from './suggestions';
import { recordKeywords, withKeywords, addedKeywords } from './tracking';
import { baseline } from './baseline';
import { validate, clean, Issue, runTool, tools, writes } from './provider';
type Params = Record<string, any>;
const headers = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  vary: 'Cookie',
};
const json = (data: any, status = 200, more: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { ...headers, ...more } });
function owner(req: Request, env: Cloudflare.Env) {
  const id = req.headers.get('x-workspace-user-id');
  const email = req.headers.get('x-workspace-user-email');
  if (!id || !email) throw new Issue(401, '请先用管理员账号登录。');
  if (!env.SITE_OWNER_EMAIL || email.toLowerCase() !== env.SITE_OWNER_EMAIL.toLowerCase())
    throw new Issue(403, '此工作台只向站点所有者开放。');
  let name = req.headers.get('x-workspace-user-full-name') || email.split('@')[0];
  if (req.headers.get('x-workspace-user-full-name-encoding') === 'percent-encoded-utf-8')
    try {
      name = decodeURIComponent(name);
    } catch {}
  return { id, email, name };
}
async function payload(req: Request) {
  if (!req.headers.get('content-type')?.toLowerCase().includes('application/json'))
    throw new Issue(415, '请发送 JSON。');
  const limit = ['/api/prefs', '/api/access'].includes(new URL(req.url).pathname) ? 8_000_000 : 768000;
  if (Number(req.headers.get('content-length')) > limit) throw new Issue(413, '请求内容过大。');
  const s = await req.text();
  if (s.length > limit) throw new Issue(413, '请求内容过大。');
  try {
    let d = JSON.parse(s);
    if (d && typeof d === 'object' && !Array.isArray(d)) return d;
  } catch {}
  throw new Issue(400, '请求内容格式不正确。');
}
function sameOrigin(req: Request) {
  const u = new URL(req.url);
  const origin = req.headers.get('origin');
  if (
    !origin ||
    origin !== u.origin ||
    (!origin.startsWith('https://') && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) ||
    req.headers.get('sec-fetch-site') === 'cross-site'
  )
    throw new Issue(403, '仅允许从当前站点发起操作。');
}
async function invoke(env: Cloudflare.Env, user: string, name: string, args: Params, receipt?: string) {
  const platform = await webmasterRead(env, user, name, args);
  if (platform != null) return platform;
  const adjusted = await editedRead(env, user, name, args);
  if (adjusted != null) return adjusted;
  const result = await runTool(env, name, args, receipt);
  if (name === 'add_rank_tracking_keywords') {
    // A search-hint failure cannot turn an already completed write into an error.
    try {
      await Promise.allSettled([
        recordKeywords(env, user, args.site_url, args.keywords, result),
        restoreKeywords(env, user, args.site_url, addedKeywords(args.keywords, result)),
      ]);
    } catch {}
  }
  return result;
}
const catalog = [
  ...tools.map((t) => ({
    ...t,
    annotations: {
      readOnlyHint: !writes.has(t.name) && t.name !== 'inspect_urls',
      destructiveHint: t.name === 'save_topic_clusters',
      openWorldHint: true,
      idempotentHint: !writes.has(t.name) && t.name !== 'inspect_urls',
    },
  })),
  ...noteTools,
  recordReviewTool,
  gaTool,
  ...historyTools,
  ...cloudTools,
  ...reports,
];
const mainOnly = (name: string) =>
  cloudTools.some((t) => t.name === name) || name.startsWith('get_indexnow_');
async function mcp(req: Request, env: Cloudflare.Env) {
  const { id, method, params } = await payload(req);
  const ok = (result: any) => json({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string) =>
    json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (req.headers.get('origin')) sameOrigin(req);
  if (method === 'server/discover')
    return ok({
      supportedVersions: ['2026-07-28'],
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: 'seo-console-studio', version },
    });
  if (method === 'initialize')
    return ok({
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: 'seo-console-studio', version },
    });
  if (method === 'notifications/initialized') return new Response(null, { status: 202, headers });
  if (method === 'ping') return ok({});
  if (method === 'prompts/list') return ok({ prompts: templates });
  if (method === 'prompts/get') {
    try {
      return ok(renderPrompt(params?.name, params?.arguments));
    } catch (e: any) {
      return err(-32602, e.message || 'Invalid prompt');
    }
  }
  if (method === 'tools/list') {
    const key = usesLocalKey(req) ? await serviceIdentity(req, env, 'mcp', '') : null;
    const available = catalog.filter((t) => {
      if (!key) return true;
      if (t.name === 'refresh_search_history') return false;
      if ((key.env.profileRef || key.id.includes('::')) && mainOnly(t.name)) return false;
      if (noteTools.some((n) => n.name === t.name)) return key.manageNotes && key.scope === 'write';
      return key.scope === 'write' || t.annotations.readOnlyHint;
    });
    return ok({ tools: available });
  }
  if (method !== 'tools/call') return err(-32601, 'Unknown method');
  const name = params?.name;
  const who = usesLocalKey(req) ? await serviceIdentity(req, env, 'mcp', name) : { ...owner(req, env), env };
  if (typeof name !== 'string') return err(-32602, 'Unknown tool');
  if (mainOnly(name) && (who.env.profileRef || who.id.includes('::') || req.headers.has('x-seo-account')))
    throw new Issue(403, '请使用主账号。');
  if (cloudTools.some((tool) => tool.name === name)) {
    validate({ type: 'object', properties: {} }, params.arguments ?? {}, name);
    const data = await cloudView(who.env, who.id);
    const value =
      name === 'get_cloudflare_runs'
        ? data.operations
        : name === 'get_cloudflare_backup'
          ? { database: data.database, capacity: data.capacity, backup: data.backup, io: data.io }
          : data;
    return ok({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  }
  env = await scopedSources(who.env, who.id);
  const args = params.arguments ?? {};
  if (
    name === 'query_gsc' &&
    ((args.days !== undefined && args.start_date !== undefined) ||
      (args.start_date && args.end_date && args.start_date > args.end_date))
  )
    return ok({
      isError: true,
      content: [{ type: 'text', text: '请使用 days 或 start_date，开始日期不能晚于结束日期。' }],
    });
  const readReply = (data: Params) =>
    ok({ content: [{ type: 'text', text: JSON.stringify(evidence(name, args, data)) }] });
  if (
    reports.some((t) => t.name === name) ||
    historyTools.some((t) => t.name === name) ||
    name === gaTool.name
  ) {
    try {
      if (name === gaTool.name) {
        validate(gaTool.inputSchema, args, name);
        if (
          (args.detail && args.view) ||
          (!args.detail && args.offset !== undefined) ||
          (args.view === 'realtime' && (args.start_date || args.end_date))
        )
          throw new Issue(400, 'view 和 detail 二选一，只有 detail 支持翻页，实时视图不接受日期。');
        return readReply(await gaRead(env, who.id, args, true));
      }
      if (historyTools.some((t) => t.name === name))
        return readReply(await visitorHistory(env, who.id, name, args));
      return readReply(await readReport(env, who.id, name, args, !req.headers.has('x-seo-account')));
    } catch (e) {
      if (e instanceof Issue && e.status === 403 && diagnostics.some((t) => t.name === name)) throw e;
      return ok({
        isError: true,
        content: [{ type: 'text', text: e instanceof Issue ? e.message : '查询失败，请核对连接和日期。' }],
      });
    }
  }
  if (name===recordReviewTool.name||noteTools.some((t) => t.name === name)) {
    try {
      const data = name===recordReviewTool.name ? await recordReview(env,who.id,args) : await noteChange(env, who.id, name, params.arguments);
      return ok({ content: [{ type: 'text', text: JSON.stringify(data) }] });
    } catch (e) {
      return ok({
        isError: true,
        content: [{ type: 'text', text: e instanceof Issue ? e.message : '操作失败，请重新查询笔记。' }],
      });
    }
  }

  if (!tools.some((t) => t.name === name)) return err(-32602, 'Unknown tool');
  try {
    const result = await invoke(
      env,
      who.id,
      name,
      params.arguments ?? {},
      typeof id === 'string' && /^[\w.-]{15,100}$/.test(id) ? id : undefined,
    );
    if (!writes.has(name) && typeof result !== 'string') return readReply(result);
    return ok({
      content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }],
    });
  } catch (e) {
    return ok({
      isError: true,
      content: [{ type: 'text', text: e instanceof Issue ? e.message : '未能读取上游数据。' }],
    });
  }
}
async function eventList() {
  const r = await fetch('https://status.search.google.com/incidents.json', {
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw new Issue(502, '无法读取 Google 更新记录。');
  return ((await r.json()) as any[])
    .filter((e) => e.service_name === 'Ranking' && e.begin)
    .map((e) => ({
      name: e.external_desc,
      incident: typeof e.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(e.id) ? e.id : '',
      start: e.begin.slice(0, 10),
      end: e.end?.slice(0, 10) || '',
    }))
    .slice(0, 30);
}
export async function handle(req: Request, env: Cloudflare.Env, location?: EdgeLocation) {
  const url = new URL(req.url);
  try {
    if (url.pathname === '/api/visit' || url.pathname === '/api/behavior') return collectVisit(req, env, location);
    if (url.pathname.startsWith('/api/v1/')) {
      const path = url.pathname.slice(8);
      if (req.method === 'GET') {
        if (path === 'mcp-tools') return json({ version, tool_count:catalog.length, tools:catalog });
        if (path === 'mcp.md') return new Response(guide(url.origin,catalog), {
          headers: { ...headers, 'content-type':'text/markdown;charset=utf-8' },
        });
        const doc = documentation(url.origin, path);
        return typeof doc === 'string'
          ? new Response(doc, { headers: { ...headers, 'content-type': 'text/plain;charset=utf-8' } })
          : json(doc);
      }
      if (req.method !== 'POST' || !/^tools\/[a-z_]+$/.test(path)) throw new Issue(404, '未找到此接口。');
      if (req.headers.has('origin')) sameOrigin(req);
      const name = path.slice('tools/'.length);
      if (!tools.some((t) => t.name === name)) throw new Issue(404, '未找到该工具。');
      const who = await serviceIdentity(req, env, 'api', name);
      const requestId = req.headers.get('idempotency-key') || undefined;
      if (requestId && !/^[\w.-]{12,100}$/.test(requestId)) throw new Issue(400, '无效的请求编号。');
      const data = await invoke(
        await scopedSources(who.env, who.id),
        who.id,
        name,
        await payload(req),
        requestId,
      );
      return json(typeof data === 'string' ? { raw: data } : data);
    }
    if (url.pathname === '/mcp' || url.pathname === '/api/mcp')
      return req.method === 'POST' ? await mcp(req, env) : json({ error: 'POST required' }, 405);

    if (url.pathname === '/api/reader') {
      if (req.method !== 'POST') throw new Issue(405, '请使用 POST。');
      sameOrigin(req);
      const id = req.headers.get('x-workspace-user-id'),
        email = req.headers.get('x-workspace-user-email');
      if (!id || !email) throw new Issue(401, '请登录后打开报告。');
      return json(await reader(env, { id, email }, await payload(req)));
    }
    const user = owner(req, env);
    const principal = user.id;
    if(url.pathname==='/api/cloud-ops'){
      if(req.method!=='POST'||req.headers.has('x-seo-account'))throw new Issue(403,'请使用主账号。')
      sameOrigin(req)
      const input=await payload(req)
      if(input.action!=='status'&&(!['retry','backup'].includes(input.action)||input.confirmed!==true||user.id==='demo'))throw new Issue(400,'无效的操作。')
      return json(await cloudView(env,user.id,input.action))
    }
    if (url.pathname === '/api/accounts') {
      if (req.method !== 'POST') throw new Issue(405, '请使用 POST。');
      sameOrigin(req);
      return json(await accounts(env, principal, await payload(req)));
    }
    const active = await getAccount(env, principal, req.headers.get('x-seo-account'));
    const snapshotMode: import('./snapshots').SnapshotMode = { enabled: false, refresh: false, hit: false };
    env = await scopedSources(active.env, active.id, snapshotMode);
    user.id = active.id;
    if (req.method === 'GET' && url.pathname === '/api/session')
      return json({
        ...(env.seo?.strict && req.headers.get('x-studio-start') === '1'
          ? await Promise.all([
              tabKey(env, user.id),
              runTool(env, 'list_sites', {}).catch(() => null),
              preference(env, user.id, { key: 'profile' }).catch(() => null),
            ]).then(([viewKey, sites, profile]) => ({ viewKey, initialReads: { sites, profile } }))
          : {}),
        bootstrap: { ...JSON.parse(env.SITE_BOOTSTRAP || '{}'), seed: undefined },
        account: env.profileRef || '',
        accountName: env.profileName || '',
        email: user.email,
        name: user.name,
        independent: !!env.seo?.strict,
        connected: !!env.seo?.strict,
        count: tools.length,
      });
    if (req.method !== 'POST') throw new Issue(405, '不支持此请求。');
    sameOrigin(req);
    const b = await payload(req);
    if (url.pathname === '/api/language-days') {
      if (!validLanguageBatch(b)) throw new Issue(400, '请检查语言分析的日期、分组和分页设置。');
      const data = await invoke(env, user.id, 'query_gsc', {
        site_url: b.site_url,
        search_type: b.search_type,
        start_date: b.start_date,
        end_date: b.end_date,
        start_row: b.start_row,
        dimensions: ['date', 'page'],
        row_limit: 25000,
      });
      if (!Array.isArray(data?.rows)) throw new Issue(502, '语言趋势暂时不可用。');
      return json({
        rows: summarizeLanguageDays(data.rows, b.names),
        has_more: !!data.has_more,
        count: data.rows.length,
      });
    }
    if (url.pathname === '/api/refresh') {
      if (b.action !== 'status' && b.confirmed !== true) throw new Issue(403, '请确认本次采集。');
      const { confirmed, ...rest } = b;
      return json(await refreshSearchHistory(env, user.id, rest));
    }
    if (url.pathname === '/api/warehouse') return json(await dataCenter(env, user.id, b));
    if (url.pathname === '/api/bing-sources') return json(await bingSources(env,user.id,b));
    if (url.pathname === '/api/indexnow') return json(await indexNow(env,user.id,b));
    if (url.pathname === '/api/connect') return json(await connections(env, user.id, b));
    if (url.pathname === '/api/visitors' && b.action==='history')
      return json(await visitorHistory(env,user.id,b.report,b.filters));
    if (url.pathname === '/api/visitors') return json(await visitorControl(env, user.id, b));
    if(url.pathname==='/api/ai-diagnostics'){
      if(!diagnostics.some(t=>t.name===b.name))throw new Issue(400,'仅支持只读诊断。');
      const data=await readReport(env,user.id,b.name,b.args,!req.headers.has('x-seo-account'));
      return json(evidence(b.name,b.args,data));
    }
    if (url.pathname === '/api/ga4') return json(await gaControl(env, user.id, b));
    if (url.pathname === '/api/mail') return json(await mailControl(env, user, b));
    if (url.pathname === '/api/bing-history' && ['collectDetails', 'history'].includes(b.kind))
      return json(await detailHistory(env, user.id, b, true));
    if (url.pathname === '/api/bing-feed') {
      if (
        typeof b.parent?.url !== 'string' ||
        !b.parent.url ||
        b.parent.url.length > 2048 ||
        typeof b.bing_site !== 'string'
      )
        throw new Issue(400, '无效的站点地图。');
      const args = { site_url: b.site_url, bing_site: b.bing_site };
      const direct = await webmasterRead(env, user.id, 'get_bing_crawl', args, false, b.parent.url);
      if (direct) return json(direct);
      const saved = await preference(env, user.id, { key: 'history:bing-sitemaps:' + b.site_url });
      return json(childFeeds(saved.value, b.site_url, b.bing_site, b.parent));
    }
    if (url.pathname === '/api/yandex-report') {
      if (['collectDetails', 'history'].includes(b.kind)) return json(await detailHistory(env, user.id, b));
      if (['search', 'QUERY', 'URL'].includes(b.kind)) return json(await yandexSearch(env, user.id, b));
      const links = b.kind === 'links';
      const name = links ? 'get_yandex_links' : 'get_yandex_indexing';
      const args = {
        site_url: b.site_url,
        days: b.days ?? 28,
        include_daily: true,
        limit: 100,
        ...(b.yandex_site ? { yandex_site: b.yandex_site } : {}),
        ...(b.end_date ? { end_date: b.end_date } : {}),
        ...(!links && b.event ? { event: b.event } : {}),
      };
      const direct = await webmasterRead(env, user.id, name, args, true);
      if (direct) return json(direct);
      const live = await runTool(env, name, args);
      if (links || !env.DB || !live?.events?.length || live.total_matching_samples <= live.events.length)
        return json(live);
      const imported = await preference(env, user.id, { key: 'history:yandex:' + args.site_url });
      return json(combineEvents(live, imported.value));
    }
    if (url.pathname === '/api/coverage') return json(await indexControl(env, user.id, b));
    if (url.pathname === '/api/keys') return json(await manageKeys(env, principal, b));
    if (url.pathname === '/api/team-notes') return json(await teamBoard(env, user, b));
    if (url.pathname === '/api/access') return json(await manageAccess(env, user, b));
    if (url.pathname === '/api/month-pack') return json(await monthPack(env, user.id, b));
    if (url.pathname === '/api/baseline') {
      const seed = await baseline(env, b);
      if (b.kind === 'tracking') return json(await withKeywords(env, user.id, b.site, seed));
      return json(seed);
    }
    if (url.pathname === '/api/changes') return json(await workspaceEdit(env, user.id, b));
    if (url.pathname === '/api/prefs') return json(await preference(env, user.id, b));
    if (url.pathname === '/api/graph') return json(await graph(b));
    if (url.pathname === '/api/updates') return json(await eventList());
    if (url.pathname !== '/api/data') throw new Issue(404, '未找到该接口。');
    if (
      writes.has(b.name) &&
      (b.confirmed !== true || typeof b.requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(b.requestId))
    )
      throw new Issue(403, '需要明确确认此次写入。');
    const fresh = () => invoke(env, user.id, b.name, b.args ?? {}, b.requestId);
    if (b.viewRead === true && !writes.has(b.name) && b.name !== 'inspect_urls') {
      snapshotMode.enabled = true;
      if (b.completeRanks === true && b.name === 'get_rank_tracking') snapshotMode.rankRequest = b.args;
      snapshotMode.refresh = b.refreshView === true;
      const result = await browserRead(env, user.id, b.name, b.args ?? {}, fresh, b.refreshView === true);
      return json({ data: result.data }, 200, {
        'x-site-read': snapshotMode.hit ? 'snapshot' : result.reused ? 'recent' : 'live',
      });
    }
    return json({ data: await fresh() });
  } catch (e) {
    const problem = e instanceof Issue ? e : new Issue(502, '数据服务暂时不可用，请重新加载。');
    return json(
      { message: clean(problem.message) },
      problem.status,
      problem.retryAfter ? { 'retry-after': problem.retryAfter } : {},
    );
  }
}
