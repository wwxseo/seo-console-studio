import { Issue, check } from './provider';
import { type Item, dateAt, siteArg } from './store';
import { googleCredential, googleToken, fetchJSON, readGoogleGrant } from './cloud-data';

// Keep the property fixed to the verified binding. OAuth requests never use token URLs supplied by the client.
const resource = (s: string) =>
  'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(siteArg(s));
const auth = async (c: Item) => ({
  Authorization: 'Bearer ' + (await googleToken(c, 'webmasters.readonly')),
  'content-type': 'application/json',
});
export async function gscConnect(site: string, b: Item) {
  return verifyGscSite(site, b.method === 'refresh' ? readGoogleGrant(b.token) : googleCredential(b));
}
export async function verifyGscSite(site: string, credential: Item) {
  const info = await fetchJSON('Google Search Console', resource(site), { headers: await auth(credential) });
  if (
    info.siteUrl !== site ||
    !['siteOwner', 'siteFullUser', 'siteRestrictedUser'].includes(info.permissionLevel)
  )
    throw new Issue(403, '请核对 Search Console 属性和只读权限。');
  return credential;
}
export function isBrandQuery(args: Item) {
  return (
    Array.isArray(args?.dimension_filter_groups) &&
    args.dimension_filter_groups.some(
      (g: Item) =>
        Array.isArray(g?.filters) && g.filters.some((f: Item) => f?.dimension === 'brandedClassification'),
    )
  );
}
export function checkBranded(args: Item) {
  if (!isBrandQuery(args)) throw new Issue(400, '请选择品牌分类。');
  let count = 0;
  const groups = args.dimension_filter_groups.map((g: Item) => {
    if (!Array.isArray(g?.filters)) throw new Issue(400, '筛选条件无效。');
    return {
      ...g,
      filters: g.filters.map((f: Item) => {
        if (f?.dimension === 'query') throw new Issue(400, '品牌分类不能与查询词筛选同时使用。');
        if (f?.dimension !== 'brandedClassification') return f;
        if (f.operator !== 'equals' || !['BRANDED', 'NON_BRANDED'].includes(f.expression) || ++count > 1)
          throw new Issue(400, '请选择一项品牌分类。');
        return { ...f, dimension: 'searchAppearance' };
      }),
    };
  });
  // Validate pagination, dates, operators, dimensions and other filters with the common schema.
  check('query_gsc', { ...args, dimension_filter_groups: groups });
  if (args.search_type && ['genai', 'discover'].includes(args.search_type))
    throw new Issue(400, '当前搜索类型不支持品牌分类。');
}
export async function brandQuery(credential: Item, args: Item) {
  checkBranded(args);
  return googleAnalytics(credential, args);
}
export async function googleAnalytics(credential: Item, args: Item) {
  const branded = isBrandQuery(args);
  if (branded) checkBranded(args);
  else check('query_gsc', args);
  const site = siteArg(args.site_url);
  const hourly = args.data_state === 'hourly_all';
  const end = args.end_date || (hourly ? new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()) : dateAt(-2));
  const start = args.start_date || dateAt(1 - (args.days || (hourly ? 2 : 28)), end);
  if (hourly && start < dateAt(-9, end)) throw new Issue(400, '按小时查询最多支持 10 天。');
  const dimensions: string[] = args.dimensions || [];
  const body = {
    startDate: start,
    endDate: end,
    type: args.search_type === 'genai' ? 'web' : args.search_type || 'web',
    ...(args.search_type === 'genai' ? { scope: 'generativeAi' } : {}),
    dimensions,
    dimensionFilterGroups: args.dimension_filter_groups,
    rowLimit: args.row_limit || 1000,
    startRow: args.start_row || 0,
    ...(args.aggregation_type ? { aggregationType: args.aggregation_type } : {}),
    dataState: args.data_state || 'final',
  };
  const source =
    (branded && end < '2026-02-21') || (args.search_type === 'genai' && end < '2026-05-18')
      ? {}
      : await fetchJSON('Search Console', resource(site) + '/searchAnalytics/query', {
          method: 'POST',
          headers: await auth(credential),
          body: JSON.stringify(body),
        });
  const rows = (source.rows || []).map((x: Item) => ({
    keys: x.keys || [],
    ...Object.fromEntries(dimensions.map((k, i) => [k, x.keys?.[i] ?? ''])),
    clicks: x.clicks,
    impressions: x.impressions,
    ctr: x.ctr == null ? null : Math.round(1000 * x.ctr) / 10,
    position: x.position == null ? null : branded ? Math.round(x.position * 10) / 10 : x.position,
  }));
  return {
    site_url: site,
    start_date: start,
    end_date: end,
    dimensions,
    search_type: args.search_type || 'web',
    source: 'google',
    aggregation_type: source.responseAggregationType || body.aggregationType || 'auto',
    ...(source.metadata ? { metadata: source.metadata } : {}),
    row_limit: body.rowLimit,
    start_row: body.startRow,
    data_state: body.dataState,
    row_count: rows.length,
    has_more: rows.length === body.rowLimit,
    rows,
  };
}

function ownsPage(site: string, page: string) {
  try {
    const u = new URL(page);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.hash) return false;
    if (site.startsWith('sc-domain:')) {
      const dns = site.slice(10).toLowerCase();
      return u.hostname === dns || u.hostname.endsWith('.' + dns);
    }
    const property = new URL(site);
    return property.origin === u.origin && u.href.startsWith(property.href);
  } catch {
    return false;
  }
}

export async function googleInspect(credential: Item, args: Item) {
  check('inspect_urls', args);
  const site = siteArg(args.site_url);
  if (!args.urls.every((url: string) => ownsPage(site, url)))
    throw new Issue(400, '网址必须位于已授权的 Search Console 属性中。');
  const headers = await auth(credential);
  const results: Item[] = [];
  for (const url of [...new Set<string>(args.urls)]) {
    const d = await fetchJSON(
      'Google URL Inspection',
      'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ inspectionUrl: url, siteUrl: site, languageCode: 'en-US' }),
      },
    );
    const status = d.inspectionResult?.indexStatusResult;
    if (!status) throw new Issue(502, 'Google 未返回可解析的索引状态。');
    results.push({
      url,
      verdict: status.verdict,
      coverage_state: status.coverageState,
      last_crawl: status.lastCrawlTime?.slice(0, 10)?.replaceAll('-', '/') || '—',
      page_fetch: status.pageFetchState,
      indexing_state: status.indexingState,
      google_canonical: status.googleCanonical || '—',
      user_canonical: status.userCanonical || '—',
      rich_results: (d.inspectionResult.richResultsResult?.detectedItems || [])
        .map((i: Item) => i.richResultType)
        .filter(Boolean),
      robots: status.robotsTxtState,
      sitemaps: status.sitemap || [],
      referring_urls: status.referringUrls || [],
    });
  }
  return { site_url: site, source: 'google', results };
}
export async function googleSitemaps(credential: Item, site: string) {
  const { sitemap = [] } = await fetchJSON('Google Sitemaps', resource(site) + '/sitemaps', {
    headers: await auth(credential),
  });
  return sitemap.map((s: Item) => ({
    url: s.path,
    submitted: s.lastSubmitted,
    last_downloaded: s.lastDownloaded,
    pending: !!s.isPending,
    index: !!s.isSitemapsIndex,
    errors: Number(s.errors) || 0,
    warnings: Number(s.warnings) || 0,
    count: (s.contents || []).reduce((n: number, x: Item) => n + Number(x.submitted || 0), 0),
  }));
}
