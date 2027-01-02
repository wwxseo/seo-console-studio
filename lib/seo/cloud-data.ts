import { Issue } from './provider';
import { type Item, dateAt, textArg } from './store';
import { toBase64 } from './seal';

export async function fetchJSON(label: string, url: string, opts: RequestInit = {}): Promise<Item> {
  let res;
  try {
    res = await fetch(url, { ...opts, redirect: 'error', signal: AbortSignal.timeout(24000) });
  } catch {
    throw new Issue(502, label + ' 连接中断，请稍后重试。');
  }
  if (!res.ok) {
    const message = [401, 403].includes(res.status)
      ? '请检查凭据、所选账号与读取权限。'
      : res.status === 429
        ? '已达到接口请求上限。'
        : '暂时无法读取数据。';
    throw new Issue(
      [401, 403, 429].includes(res.status) ? res.status : 502,
      label + ' HTTP ' + res.status + ' · ' + message,
    );
  }
  const obj = (await res.json().catch(() => null)) as Item;
  if (!obj || typeof obj !== 'object' || obj.error || obj.success === false)
    throw new Issue(502, label + ' 未返回可用的数据。请核对账号和权限。');
  return obj;
}
const cfbase = 'https://api.cloudflare.com/client/v4/';
const mcbase = 'https://merchantapi.googleapis.com/';
export const hostname = (site: string) => {
  if (site.startsWith('sc-domain:')) return site.slice('sc-domain:'.length).toLowerCase();
  try {
    return new URL(site).hostname.toLowerCase();
  } catch {
    throw new Issue(400, '此属性没有可连接的域名。');
  }
};
export const tokenArg = (token: any) => {
  const v = textArg(token, 6000);
  if (!/^[A-Za-z0-9._~+/=-]{12,6000}$/.test(v)) throw new Issue(400, '请检查访问令牌。');
  return v;
};
const bearer = (token: string) => ({ Authorization: 'Bearer ' + token, 'content-type': 'application/json' });
export async function cfConnect(site: string, token: string) {
  const h = hostname(site),
    names = h.split('.');
  for (let i = 0; i < Math.min(5, names.length - 1); i++) {
    const name = names.slice(i).join('.');
    const r = await fetchJSON(
      'Cloudflare',
      cfbase + 'zones?name=' + encodeURIComponent(name) + '&per_page=50',
      { headers: bearer(token) },
    );
    const zone = (r.result || []).find((z: Item) => z.name === name && /^[0-9a-f]{32}$/i.test(z.id));
    if (zone) {
      const details = { zone: zone.id, token, host: h, domain: name };
      await cloudDay(details, 'Googlebot', dateAt(-1), 2);
      return details;
    }
  }
  throw new Issue(400, '未找到此站点的 Cloudflare 区域。请核对区域读取和分析读取权限。');
}
export const botList = [
  'Googlebot',
  'Bingbot',
  'YandexBot',
  'Baiduspider',
  'GPTBot',
  'OAI-SearchBot',
  'ClaudeBot',
  'Applebot',
  'DuckDuckBot',
  'AhrefsBot',
  'SemrushBot',
  'Bytespider',
];
async function cloudDay(details: Item, bot: string, date: string, max = 600) {
  const chosen = bot === 'all' ? botList : botList.filter((k) => k === bot);
  if (!chosen.length) throw new Issue(400, '请选择爬虫。');
  const queries = chosen
    .map(
      (b, i) =>
        'b' +
        i +
        ':httpRequestsAdaptiveGroups(filter:{datetime_geq:"' +
        date +
        'T00:00:00Z",datetime_lt:"' +
        dateAt(1, date) +
        'T00:00:00Z",clientRequestHTTPHost:' +
        JSON.stringify(details.host) +
        ',userAgent_like:"%' +
        (b === 'Bingbot' ? 'bingbot' : b) +
        '%"},limit:' +
        max +
        ',orderBy:[count_DESC]){count dimensions{clientRequestPath edgeResponseStatus}}',
    )
    .join(' ');
  const query = 'query BotPaths($zoneTag:string){viewer{zones(filter:{zoneTag:$zoneTag}){' + queries + '}}}';
  const res = await fetchJSON('Cloudflare', cfbase + 'graphql', {
    method: 'POST',
    headers: bearer(details.token),
    body: JSON.stringify({ query, variables: { zoneTag: details.zone } }),
  });
  const result = res.data?.viewer?.zones?.[0];
  if (res.errors?.length || !result)
    throw new Issue(
      502,
      'Cloudflare 无法读取当前范围的访问日志，请核对 Analytics Read 权限、可用历史区间及套餐。',
    );
  let truncated = false;
  const rows = chosen.flatMap((b, i) => {
    const data = result['b' + i];
    if (!Array.isArray(data)) throw new Issue(502, '爬虫数据不完整。');
    if (data.length === max) truncated = true;
    return data.map((r: Item) => ({
      bot: b,
      date,
      path: String(r.dimensions.clientRequestPath || '/'),
      status: r.dimensions.edgeResponseStatus,
      visits: Number(r.count),
    }));
  });
  return { rows, truncated };
}
export async function cloudLog(connection: Item, args: Item) {
  const bot = args.bot || 'Googlebot',
    days = args.days || 7;
  if (![1, 7, 30].includes(days)) throw new Issue(400, '请选择 1 天、7 天或 30 天。');
  const end = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const rows: Item[] = [],
    missing: string[] = [];
  let truncated = false,
    earliestError: unknown;
  for (let i = 0; i < days; i += 3) {
    const dates = Array.from({ length: Math.min(3, days - i) }, (_, j) => dateAt(-i - j, end));
    const list = await Promise.allSettled(
      dates.map((date) => cloudDay(connection, bot, date, bot === 'all' ? 160 : 700)),
    );
    list.forEach((r, j) => {
      if (r.status === 'fulfilled') {
        rows.push(...r.value.rows);
        truncated ||= r.value.truncated;
      } else {
        missing.push(dates[j]);
        earliestError = r.reason;
      }
    });

    if (rows.length >= 16000) {
      truncated = true;
      for (let j = i + dates.length; j < days; j++) missing.push(dateAt(-j, end));
      break;
    }
  }
  if (missing.length === days && earliestError) throw earliestError;
  return { rows, missing, truncated, host: connection.host, end, days };
}
const utf8 = new TextEncoder();
const gscScope = 'https://www.googleapis.com/auth/webmasters.readonly';
type Expiring = { token: string; validUntil: number };
// Only short-lived access tokens are cached. The key covers the exact client,
// refresh credential and scope. Never retain a Worker request's in-flight I/O.
const accessCache = new Map<string, Expiring>();
export function readGoogleGrant(raw: unknown, required = gscScope): Item {
  let parsed: Item;
  try {
    parsed = JSON.parse(textArg(raw, 16000));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error();
  } catch {
    throw new Issue(400, '请提供有效的只读 OAuth JSON。');
  }
  const { client_id, client_secret, refresh_token, scope, token_uri } = parsed;
  const scopes = scope ?? parsed.scopes;
  if (
    (scopes !== undefined && (Array.isArray(scopes) ? scopes.join(' ') : scopes) !== required) ||
    (token_uri !== undefined && token_uri !== 'https://oauth2.googleapis.com/token') ||
    typeof client_id !== 'string' ||
    !/^[-a-zA-Z0-9_]{4,384}\.apps\.googleusercontent\.com$/.test(client_id)
  )
    throw new Issue(400, '请检查 Google OAuth 只读权限。');
  return {
    method: 'refresh',
    client_id,
    client_secret: tokenArg(client_secret),
    refresh_token: tokenArg(refresh_token),
  };
}
export function analyticsToken(info: Item) {
  return renewReadOnly(info, 'https://www.googleapis.com/auth/analytics.readonly');
}
async function renewReadOnly(info: Item, gscScope = 'https://www.googleapis.com/auth/webmasters.readonly') {
  const fingerprint = toBase64(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        utf8.encode(JSON.stringify([gscScope, info.client_id, info.client_secret, info.refresh_token])),
      ),
    ),
  );
  const now = Date.now();
  for (const [key, v] of accessCache) if (v.validUntil <= now) accessCache.delete(key);
  const active = accessCache.get(fingerprint);
  if (active) return active.token;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: info.client_id,
    client_secret: info.client_secret,
    refresh_token: info.refresh_token,
  });
  let response: Response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(22000),
    });
  } catch {
    throw new Issue(502, 'Google 授权服务暂时无法连接。');
  }
  const result = (await response.json().catch(() => null)) as Item | null;
  if (response.status === 429) throw new Issue(429, 'Google 授权服务限流，请稍后重试。');
  if (!response.ok || !result?.access_token) {
    if (
      result?.error === 'invalid_grant' ||
      result?.error === 'invalid_client' ||
      [400, 401, 403].includes(response.status)
    )
      throw new Issue(401, 'Google 只读授权失效，请重新授权。');
    throw new Issue(502, '无法续期 Google 授权，请稍后重试。');
  }
  if (result.scope !== gscScope || String(result.token_type || '').toLowerCase() !== 'bearer')
    throw new Issue(403, 'Google 未确认所需的单一只读权限，连接已停止。');
  const token = tokenArg(result.access_token);
  const lifetime = Math.min(Number(result.expires_in), 3600) - 120;
  if (Number.isFinite(lifetime) && lifetime > 0) {
    if (accessCache.size >= 24) accessCache.delete(accessCache.keys().next().value!);
    accessCache.set(fingerprint, { token, validUntil: now + lifetime * 1000 });
  }
  return token;
}

export async function googleToken(
  info: Item,
  scope: 'content' | 'webmasters.readonly' = 'content',
): Promise<string> {
  if (info.method === 'refresh') {
    if (scope !== 'webmasters.readonly') throw new Issue(403, '只读搜索授权不能用于其他服务。');
    return renewReadOnly(info);
  }
  if (info.method === 'token') return info.token;
  if (info.method !== 'service') throw new Issue(400, '未指定 Merchant Center 凭据类型。');
  const url = 'https://oauth2.googleapis.com/token',
    now = Math.floor(Date.now() / 1000);
  const data = (obj: Item) => toBase64(utf8.encode(JSON.stringify(obj)));
  const head = data({ alg: 'RS256', typ: 'JWT' });
  const body = data({
    iss: info.email,
    scope: 'https://www.googleapis.com/auth/' + scope,
    aud: url,
    iat: now,
    exp: now + 3300,
  });
  const message = head + '.' + body;
  let signature;
  try {
    const bytes = Uint8Array.from(atob(info.pem.replace(/-----[^-]+-----|\s/g, '')), (x) => x.charCodeAt(0));
    const key = await crypto.subtle.importKey(
      'pkcs8',
      bytes,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    signature = toBase64(
      new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, utf8.encode(message))),
    );
  } catch {
    throw new Issue(400, '无法读取服务账号凭据。');
  }
  const d = await fetchJSON('Google OAuth', url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: message + '.' + signature,
    }),
  });
  return tokenArg(d.access_token);
}
export function googleCredential(args: Item) {
  const connection: Item = { method: args.method };
  if (connection.method === 'service') {
    let svc;
    try {
      svc = JSON.parse(textArg(args.token, 16000));
    } catch {
      throw new Issue(400, '请选择有效的服务账号 JSON 文件。');
    }
    if (
      svc.type !== 'service_account' ||
      !String(svc.client_email).endsWith('.gserviceaccount.com') ||
      !svc.private_key
    )
      throw new Issue(400, '请选择有效的服务账号 JSON 文件。');
    connection.email = svc.client_email;
    connection.pem = svc.private_key;
  } else if (connection.method === 'token') connection.token = tokenArg(args.token);
  else throw new Issue(400, '请选择授权类型。');
  return connection;
}
export async function merchantConnect(args: Item) {
  const account = textArg(args.account, 22);
  if (!/^[0-9]{1,22}$/.test(account)) throw new Issue(400, '请填写 Merchant Center 的数字账号 ID。');
  const connection: Item = { ...googleCredential(args), account };
  const token = await googleToken(connection);
  const check = await fetchJSON('Google Merchant Center', mcbase + 'accounts/v1/accounts/' + account, {
    headers: bearer(token),
  });
  if (check.name !== 'accounts/' + account && String(check.accountId) !== account)
    throw new Issue(400, '当前账号未获得此 Merchant Center 权限。');
  return connection;
}
const cost = (p: Item) => (p?.amountMicros == null ? null : Number(p.amountMicros) / 1e6);
export async function merchantData(connection: Item, b: Item) {
  const { account } = connection,
    token = await googleToken(connection);
  const days = [7, 28, 30, 90].includes(b.days) ? b.days : 28;
  const start = dateAt(-days - 1),
    end = dateAt(-2);
  const view = b.view || 'performance';
  const queries: Item = {
    performance:
      "SELECT offer_id, title, marketing_method, clicks, impressions, click_through_rate FROM product_performance_view WHERE date BETWEEN '" +
      start +
      "' AND '" +
      end +
      "' ORDER BY clicks DESC",
    prices:
      'SELECT id, title, brand, price, report_country_code, benchmark_price FROM price_competitiveness_product_view',
  };
  const label = 'Google Merchant Center';
  if (!['performance', 'products', 'sources', 'prices'].includes(view))
    throw new Issue(400, '无效的商品报告。');
  const out: Item[] = [];
  let pageToken = '';
  for (let i = 0; i < 8; i++) {
    const query = queries[view];
    const parameters = new URLSearchParams({ pageSize: view === 'sources' ? '100' : '500' });
    if (pageToken) parameters.set('pageToken', pageToken);
    const resource = query
      ? 'reports/v1/accounts/' + account + '/reports:search'
      : (view === 'products'
          ? 'products/v1/accounts/' + account + '/products'
          : 'datasources/v1/accounts/' + account + '/dataSources') +
        '?' +
        parameters;
    const r = await fetchJSON(label, mcbase + resource, {
      headers: bearer(token),
      ...(query
        ? {
            method: 'POST',
            body: JSON.stringify({ query, pageSize: 500, ...(pageToken ? { pageToken } : {}) }),
          }
        : {}),
    });
    const group = query ? r.results : view === 'products' ? r.products : r.dataSources;
    for (const row of group || []) {
      if (view === 'performance') {
        const v = row.productPerformanceView;
        if (v)
          out.push({
            id: v.offerId,
            title: v.title,
            method: v.marketingMethod,
            clicks: +(v.clicks || 0),
            impressions: +(v.impressions || 0),
            ctr:
              v.clickThroughRate != null
                ? 100 * Number(v.clickThroughRate)
                : v.impressions
                  ? (100 * v.clicks) / v.impressions
                  : 0,
          });
      }
      if (view === 'prices') {
        const v = row.priceCompetitivenessProductView;
        if (v) {
          const price = cost(v.price),
            benchmark = cost(v.benchmarkPrice);
          out.push({
            id: v.id,
            title: v.title,
            brand: v.brand,
            country: v.reportCountryCode,
            price,
            benchmark,
            currency: v.price?.currencyCode,
            delta:
              price != null && benchmark && v.benchmarkPrice?.currencyCode === v.price?.currencyCode
                ? (price / benchmark - 1) * 100
                : null,
          });
        }
      }
      if (view === 'products') {
        const a = row.productAttributes || row.attributes || {},
          p = row.productStatus || {};
        const issues = (p.itemLevelIssues || []).map((e: Item) => ({
          code: e.code,
          severity: e.severity,
          detail: e.description || e.detail,
          context: e.reportingContext,
        }));
        const blocked =
          issues.some((x: Item) => x.severity === 'DISAPPROVED') ||
          (p.destinationStatuses || []).some((s: Item) => s.disapprovedCountries?.length);
        out.push({
          id: row.offerId,
          title: a.title,
          url: a.link || a.canonicalLink || '',
          blocked,
          issues,
          issue: issues.map((i: Item) => i.detail || i.code).join(' · '),
          updated: p.lastUpdateDate,
        });
      }
      if (view === 'sources') {
        out.push({
          id: row.dataSourceId,
          name: row.displayName,
          method: row.input || '—',
          type: Object.keys(row).find((x) => x.endsWith('DataSource')) || '—',
          country: row.primaryProductDataSource?.countries?.join(', '),
          language: row.primaryProductDataSource?.contentLanguage,
          file: row.fileInput?.fileName,
        });
      }
    }
    pageToken = r.nextPageToken || '';
    if (!pageToken) break;
  }
  if (view === 'sources') {
    const allFiles = out.filter((x) => /^\d+$/.test(x.id) && (x.method === 'FILE' || x.file));
    const files = allFiles.slice(0, 20);
    for (const x of allFiles.slice(20)) x.status = '本次未查询';
    for (let i = 0; i < files.length; i += 4)
      await Promise.all(
        files.slice(i, i + 4).map(async (x) => {
          try {
            const status = await fetchJSON(
              label,
              mcbase + 'datasources/v1/accounts/' + account + '/dataSources/' + x.id + '/fileUploads/latest',
              { headers: bearer(token) },
            );
            x.status = status.processingState;
            x.updated = status.uploadTime;
            x.total = status.itemsTotal;
            x.created = status.itemsCreated;
            x.changed = status.itemsUpdated;
            x.errors = status.issues?.length ?? 0;
          } catch {
            x.status = '暂不可用';
          }
        }),
      );
  }
  return {
    rows: out,
    truncated: !!pageToken || out.some((x) => x.status === '本次未查询' || x.status === '暂不可用'),
    start,
    end,
    account,
  };
}
