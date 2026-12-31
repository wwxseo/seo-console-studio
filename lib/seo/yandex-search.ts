import { boundSecret } from './connections';
import { fetchJSON } from './cloud-data';
import { Issue } from './provider';
import { dateAt, siteArg, type Item } from './store';
import { readDays, validateRange, summarize } from './warehouse';
import { yandexData } from './webmaster';

export function searchSeries(start: string, end: string, stored: Item[], live: Item[]) {
  const days = validateRange(start, end);
  const map = new Map<string, Item>();
  for (const r of [...stored, ...live]) {
    if (!Number.isFinite(r.clicks) || !Number.isFinite(r.impressions)) continue;
    map.set(r.date, {
      date: r.date,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.impressions ? (100 * r.clicks) / r.impressions : null,
      position: r.position > 0 ? r.position : null,
    });
  }
  const daily = Array.from({ length: days }, (_, i) => {
    const date = dateAt(i, start);
    return map.get(date) ?? { date, clicks: null, impressions: null, ctr: null, position: null };
  });
  const valid = daily.filter((r) => r.clicks != null);
  const total = summarize(valid);
  return {
    daily,
    start,
    end,
    observed: valid.length,
    days,
    summary: valid.length ? { ...total, ctr: total.impressions ? total.ctr : null } : {},
  };
}

export function searchDetails(raw: Item, offset: number) {
  const entries = raw.text_indicator_to_statistics;
  if (!Array.isArray(entries)) throw new Issue(502, 'Yandex 未返回明细列表。');
  const dates = new Set<string>();
  const indexed = entries.map((entry: Item) => {
    const byDate = new Map<string, Item>();
    for (const s of entry.statistics ?? []) {
      const dt = String(s.date).slice(0, 10);
      if (
        !/^\d{4}-\d\d-\d\d$/.test(dt) ||
        !Number.isFinite(s.value) ||
        !['CLICKS', 'IMPRESSIONS', 'POSITION'].includes(s.field)
      )
        continue;
      dates.add(dt);
      byDate.set(dt, { ...byDate.get(dt), [s.field]: s.value });
    }
    return {
      text: entry.text_indicator?.value,
      related: entry.popular_complementary_indicator?.value,
      byDate,
    };
  });
  const end = [...dates].sort().at(-1);
  const start = end ? dateAt(-6, end) : '',
    prior = end ? dateAt(-13, end) : '';
  const rows = indexed
    .filter((e: Item) => typeof e.text === 'string' && e.text)
    .map((e: Item) => {
      const sum = (lo: string, hi: string) => {
        const points: Item[] = [];
        for (const [date, s] of e.byDate)
          if (date >= lo && date <= hi && s.IMPRESSIONS != null)
            points.push({
              clicks: s.CLICKS,
              impressions: s.IMPRESSIONS,
              position: s.POSITION > 0 ? s.POSITION : null,
            });
        if (!points.length) return { clicks: null, impressions: null, ctr: null, position: null };
        const v = summarize(points);
        const clicks = points.some((p) => p.clicks == null && p.impressions > 0) ? null : v.clicks;
        return { ...v, clicks, ctr: clicks != null && v.impressions ? (100 * clicks) / v.impressions : null };
      };
      const now = sum(start, end || ''),
        old = sum(prior, end ? dateAt(-7, end) : '');
      return {
        text: e.text,
        related: e.related || '',
        ...now,
        prev_position: old.position,
        gain:
          old.position != null && now.position != null
            ? Number((old.position - now.position).toFixed(2))
            : null,
      };
    });
  return { rows, start, end, prior, count: raw.count ?? entries.length, offset };
}

export async function yandexSearch(env: Cloudflare.Env, user: string, b: Item) {
  const site = siteArg(b.site_url);
  const c = await boundSecret(env, user, site, 'yandex');
  if (!c) throw new Issue(403, '请先连接 Yandex Webmaster。');
  const host = c.sites.find((v: Item) => v.url === (b.yandex_site || c.sites[0].url));
  if (!host) throw new Issue(403, '此站点不在当前连接中。');
  if (b.kind === 'QUERY' || b.kind === 'URL') {
    const offset = b.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483000)
      throw new Issue(400, '无效的分页参数。');
    const url =
      'https://api.webmaster.yandex.net/v4/user/' +
      c.user +
      '/hosts/' +
      encodeURIComponent(host.id) +
      '/query-analytics/list';
    const raw = await fetchJSON('Yandex Webmaster', url, {
      method: 'POST',
      headers: {
        Authorization: 'OAuth ' + c.token,
        'Content-Type': 'application/json; charset=UTF-8',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        text_indicator: b.kind,
        device_type_indicator: 'ALL',
        search_location: 'WEB_LOCATION',
        offset,
        limit: 500,
      }),
    });
    return searchDetails(raw, offset);
  }
  const { start, end } = b;
  const days = validateRange(start, end);
  // Daily archives have no host dimension. Never mix verified hosts.
  const stored =
    c.sites.length === 1
      ? (await readDays(env, user, { site, start, end, dataset: 'yandexSearch', channel: 'web' })).filter(
          (r) => r.source === 'yandex',
        )
      : [];
  const cached = searchSeries(start, end, stored, []);
  if (cached.observed === days) return cached;
  const missing = cached.daily.filter((r) => r.clicks == null);
  const last = missing.at(-1)!.date;
  try {
    const live = await yandexData(c, 'yandex_search', {
      site_url: site,
      yandex_site: host.url,
      end_date: last,
      days: validateRange(missing[0].date, last),
    });
    return searchSeries(start, end, stored, 'daily' in live ? (live.daily ?? []) : []);
  } catch (err) {
    if (!cached.observed) throw err;
    return { ...cached, partial: true };
  }
}
