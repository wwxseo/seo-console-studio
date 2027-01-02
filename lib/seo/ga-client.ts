import { aiPattern as ai } from './ai-sources';
import { analyticsToken, fetchJSON, hostname, readGoogleGrant } from './cloud-data';
import { Issue } from './provider';
import { type Item, localDate } from './store';
export const scopeGA = 'https://www.googleapis.com/auth/analytics.readonly';
export async function gaConnect(site: string, b: Item) {
  const property = String(b.property);
  if (!/^[1-9]\d{0,15}$/.test(property)) throw new Issue(400, '请输入数字属性 ID');
  const grant = readGoogleGrant(b.token, scopeGA);
  const headers = { Authorization: 'Bearer ' + (await analyticsToken(grant)) };
  const url = 'https://analyticsadmin.googleapis.com/v1beta/properties/' + property;
  const [meta, streams] = await Promise.all([
    fetchJSON('GA4', url, { headers }),
    fetchJSON('GA4', url + '/dataStreams?pageSize=200', { headers }),
  ]);
  const host = hostname(site);
  const match = (streams.dataStreams || []).some((s: Item) => {
    try {
      const h = new URL(s.webStreamData.defaultUri).hostname;
      return h === host || (site.startsWith('sc-domain:') && h.endsWith('.' + host));
    } catch {
      return false;
    }
  });
  if (!match || meta.name !== 'properties/' + property)
    throw new Issue(403, 'GA4 网站数据流与所选站点不匹配');
  const zone = meta.timeZone;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(meta.createTime));
  const first = localDate(
    ['year', 'month', 'day'].map((k) => parts.find((x) => x.type === k)?.value).join('-'),
  );
  return { ...grant, property, first, zone, host };
}
export const dimensions: Record<string, string> = {
  totals: 'hostName',
  overview: 'date',
  channels: 'sessionDefaultChannelGroup',
  sources: 'sessionSourceMedium',
  ai: 'sessionSource',
  countries: 'country',
  languages: 'language',
  devices: 'deviceCategory',
  landing: 'landingPage',
  seo: 'landingPage',
  events: 'eventName',
  aiPages: 'landingPage',
};
export { eventFields as events } from './ga-model';
import { eventFields as events } from './ga-model';
export const filterKeys: Record<string, string> = {
  channel: 'sessionDefaultChannelGroup',
  source_medium: 'sessionSourceMedium',
  country: 'country',
  device: 'deviceCategory',
  language: 'language',
  path_prefix: 'landingPage',
  source: 'sessionSource',
};
export function crossFilters(input: Item = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Issue(400, '无效筛选');
  return Object.entries(input).map(([key, value]) => {
    const path = key === 'path_prefix';
    if (
      !Object.hasOwn(filterKeys, key) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value !== value.trim() ||
      value.length > (path ? 300 : 160) ||
      !/^[\p{L}\p{M}\p{N} .,_()'’&+%:/~-]+$/u.test(value) ||
      (path && (!/^\/(?!\/)/.test(value) || value.includes('..') || /\s/.test(value)))
    )
      throw new Issue(400, 'GA4 筛选值无效');
    return {
      filter: {
        fieldName: filterKeys[key],
        stringFilter: { matchType: path ? 'BEGINS_WITH' : 'EXACT', value, caseSensitive: true },
      },
    };
  });
}

const metrics =
  'sessions engagedSessions activeUsers totalUsers newUsers userEngagementDuration screenPageViews keyEvents sessionKeyEventRate'.split(
    ' ',
  );
const filter = (fieldName: string, value: string) => ({
  filter: { fieldName, stringFilter: { matchType: 'EXACT', value } },
});
export async function api(c: Item, body: Item, method = 'runReport') {
  const uri =
    'https://analyticsdata.googleapis.com/' +
    (method === 'runFunnelReport' ? 'v1alpha' : 'v1beta') +
    '/properties/' +
    c.property +
    ':' +
    method;
  return fetchJSON('GA4', uri, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await analyticsToken(c)), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
export function rowsOf(raw: Item) {
  const dims = raw.dimensionHeaders || [],
    ms = raw.metricHeaders || [];
  return (raw.rows || []).map((r: Item) => {
    const row: Item = {};
    dims.forEach((h: Item, i: number) => {
      row[h.name] = r.dimensionValues[i]?.value ?? '';
    });
    ms.forEach((h: Item, i: number) => {
      // A funnel can repeat its header list while returning just one set of values.
      if (i >= r.metricValues.length && Object.hasOwn(row, h.name)) return;
      const v = r.metricValues[i]?.value;
      row[h.name] = v == null || v === '' ? null : Number(v);
    });
    return row;
  }) as Item[];
}
export async function dataset(
  c: Item,
  view: string,
  startDate: string,
  endDate: string,
  byDate = false,
  selection: Item = {},
  hourly = false,
) {
  if (!Object.hasOwn(dimensions, view)) throw new Issue(400, '未知 GA4 维度');
  const dim = hourly ? 'hour' : dimensions[view],
    dims = [...new Set([...(byDate ? ['date'] : []), dim])];
  const filters: Item[] = [filter('hostName', c.host), ...crossFilters(selection)];
  if (view === 'seo') filters.push(filter('sessionSource', 'google'), filter('sessionMedium', 'organic'));
  if (view === 'ai' || view === 'aiPages')
    filters.push({
      filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'FULL_REGEXP', value: ai } },
    });
  let limited = false;
  async function read(names: string[], measures: string[], extra: Item[] = []) {
    const out: Item[] = [];
    for (;;) {
      const raw = await api(c, {
        dateRanges: [{ startDate, endDate }],
        dimensions: names.map((name) => ({ name })),
        metrics: measures.map((name) => ({ name })),
        dimensionFilter: { andGroup: { expressions: [...filters, ...extra] } },
        orderBys: names.map((dimensionName) => ({ dimension: { dimensionName } })),
        limit: '25000',
        offset: String(out.length),
      });
      if (
        raw.metadata?.dataLossFromOtherRow ||
        raw.metadata?.subjectToThresholding ||
        raw.metadata?.samplingMetadatas?.length
      )
        limited = true;
      const data = rowsOf(raw);
      out.push(...data);
      if (out.length === (raw.rowCount || 0)) return out;
      if (!data.length || out.length >= 100000 || out.length > raw.rowCount)
        throw new Issue(502, 'GA4 分页不完整，请缩短区间');
    }
  }
  const data = await read(dims, view === 'events' ? ['eventCount', 'totalUsers', 'keyEvents'] : metrics);
  const id = (r: Item) => JSON.stringify(dims.map((k) => r[k]));
  if (view !== 'events') {
    const index = new Map(data.map((r) => [id(r), r]));
    const actions = await read(
      [...dims, 'eventName'],
      ['eventCount'],
      [{ filter: { fieldName: 'eventName', inListFilter: { values: events, caseSensitive: true } } }],
    );
    for (const a of actions) {
      const row = index.get(id(a));
      if (row && events.includes(a.eventName)) row[a.eventName] = a.eventCount;
    }
  }
  return {
    limited,
    rows: data.map((r: Item) => ({
      ...r,
      name: r[dim],
      ...(r.date ? { date: r.date.replace(/^(....)(..)(..)$/, '$1-$2-$3') } : {}),
      ...(view === 'events'
        ? {}
        : {
            ...Object.fromEntries(events.map((k) => [k, r[k] ?? (limited ? null : 0)])),
            bounceRate: r.sessions && r.engagedSessions != null ? 1 - r.engagedSessions / r.sessions : null,
            avgSeconds:
              r.sessions && r.userEngagementDuration != null ? r.userEngagementDuration / r.sessions : null,
          }),
    })),
  };
}
export async function interactive(
  c: Item,
  view: string,
  startDate: string,
  endDate: string,
  funnel_type = 'contact',
  selection: Item = {},
) {
  if (view === 'realtime') {
    const raw = await api(
      c,
      {
        dimensions: [{ name: 'country' }, { name: 'deviceCategory' }, { name: 'unifiedScreenName' }],
        metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
        limit: '1000',
      },
      'runRealtimeReport',
    );
    return {
      rows: rowsOf(raw).map((r) => ({
        ...r,
        name: [r.country, r.deviceCategory, r.unifiedScreenName].join(' · '),
      })),
      limited: raw.rowCount > 1000,
    };
  }

  const expressions = crossFilters(selection);
  const raw = await api(
    c,
    {
      dateRanges: [{ startDate, endDate }],
      funnel: { isOpenFunnel: false, steps: funnelSteps(funnel_type) },
      ...(expressions.length ? { dimensionFilter: { andGroup: { expressions } } } : {}),
    },
    'runFunnelReport',
  );
  const rows = rowsOf(raw.funnelTable || {}).filter(
    (r) => r.funnelStepName && !/RESERVED_/.test(r.funnelStepName),
  );
  return {
    rows: rows.map((r, i) => {
      const prev = rows[i - 1]?.activeUsers,
        n = r.activeUsers;
      const retention = n != null && prev > 0 ? n / prev : null;
      return {
        ...r,
        name: r.funnelStepName,
        total_rate: rows[0]?.activeUsers > 0 && n != null ? n / rows[0].activeUsers : null,
        retention,
        loss_rate: retention == null ? null : 1 - retention,
        lost: prev != null && n != null ? prev - n : null,
      };
    }),
    limited: !!raw.funnelTable?.metadata?.subjectToThresholding,
  };
}
export function funnelSteps(type: string) {
  const event = (eventName: string) => ({ funnelEventFilter: { eventName } });
  const step = (name: string) => ({ name, filterExpression: event(name) });
  if (type === 'form') return ['page_view', 'form_start', 'form_submit', 'generate_lead'].map(step);
  if (type !== 'contact') throw new Issue(400, '漏斗类型无效');
  return [
    step('page_view'),
    {
      name: 'core_view',
      filterExpression: {
        andGroup: {
          expressions: [
            event('page_view'),
            {
              funnelFieldFilter: {
                // GA4 funnel steps support pageLocation, but reject pagePath.
                fieldName: 'pageLocation',
                stringFilter: {
                  matchType: 'FULL_REGEXP',
                  value: '^https?://[^/?#]+/([a-z]{2}(-[a-z]{2,4})?/)?(products|collections|pages)/.*',
                },
              },
            },
          ],
        },
      },
    },
    {
      name: 'contact_intent',
      filterExpression: { orGroup: { expressions: events.filter((k) => k !== 'generate_lead').map(event) } },
    },
  ];
}
