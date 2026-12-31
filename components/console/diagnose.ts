import type { Obj } from './data';
import { QueryPages } from './discovery';

// A fragment may be a sitelink in the same impression. Never sum it into the base URL.
export function candidates(
  site: string,
  skip: boolean,
  raw: Obj[],
  minimum: number,
  allowed?: Map<string, Set<string>>,
) {
  const pool = new QueryPages(site, skip);
  const fragments = new Set<string>();
  for (const x of raw) {
    if (!x.page || !x.query) continue;
    if (x.page.includes('#')) {
      fragments.add(x.query);
      continue;
    }
    if (allowed && !allowed.get(x.query)?.has(x.page)) continue;
    pool.append([x]);
  }
  return pool.cannibals(minimum, true).rows.map(
    (r): Obj => ({
      ...r,
      fragment: fragments.has(r.query),
      volume: sum(r.pages, 'impressions'),
      total_impressions: null,
      total_clicks: null,
      avg_position: null,
    }),
  );
}
export function locale(url: string, site: string) {
  const u = new URL(url),
    host = site.startsWith('sc-domain:') ? site.slice(10) : new URL(site).hostname;
  const tag = (s: string) => (/^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(s) ? s.toLowerCase() : '');
  return (
    tag(u.pathname.split('/')[1]) ||
    (u.hostname.endsWith('.' + host) ? tag(u.hostname.split('.')[0]) : '') ||
    '默认'
  );
}
export function compareDays(days: Obj[], urls: string[]) {
  let changes = 0,
    pairs = 0,
    previous = '';
  let last = new Set<string>();
  const series = days.map((d) => {
    const rank = urls
      .map((page) => d.pages?.get(page))
      .filter((x) => x?.impressions >= 3 && x.position > 0)
      .sort((a, b) => a.position - b.position);
    const page = rank.length >= 2 && rank[1].position - rank[0].position >= 1 ? rank[0].page : '';
    if (page && previous && last.has(page) && rank.some((r) => r.page === previous)) {
      pairs++;
      if (page !== previous) changes++;
    }
    last = new Set(rank.map((r) => r.page));
    previous = page;
    return {
      ...d,
      page,
      position: page ? rank[0].position : null,
      impressions: page ? rank[0].impressions : null,
    };
  });
  return { series, changes: pairs ? changes : null, pairs };
}
const sum = (rows: Obj[], k: string) => rows.reduce((n, x) => n + x[k], 0);
export const market = (r: Obj) => r.country + ' · ' + r.device;
export function diagnose(days: Obj[], pages: Obj[], totals: Obj[], target: string, partial: boolean) {
  const urls = pages.map((p) => p.url);
  const { changes, pairs } = compareDays(days, urls);
  const seen = days.filter((d) => urls.every((u) => d.pages?.get(u)?.impressions >= 3)).length;
  const group = (p: Obj) => p.type || (/\/collections\//.test(p.url) ? 'collection' : 'unknown');
  const intent =
    pages.length === 2 &&
    pages.every((p) => group(p) === group(pages[0])) &&
    ['article', 'product', 'collection'].includes(group(pages[0]));
  const mixed = pages.some((p) => group(p) === 'product') && pages.some((p) => group(p) === 'article');
  const end = days.at(-1)?.date;
  const split = days.at(-28)?.date,
    before = days.at(-56)?.date;
  const cur = totals.filter((r) => r.date >= split && r.date <= end),
    prev = totals.filter((r) => r.date >= before && r.date < split);
  const now = sum(cur, 'clicks'),
    old = sum(prev, 'clicks'),
    n = sum(cur, 'impressions'),
    m = sum(prev, 'impressions');
  const enough = !partial && cur.length >= 14 && prev.length >= 14 && m >= 100 && n >= 100;
  const drop = enough && old >= 10 && now <= old * 0.8 && n >= m * 0.85 && now / n < old / m;
  const lead = (slice: Obj[]) =>
    slice.filter((d) => {
      const a = d.pages?.get(target);
      return (
        a?.impressions >= 3 &&
        a.position > 0 &&
        urls.some((u) => {
          const b = d.pages?.get(u);
          return u !== target && b?.impressions >= 3 && b.position > 0 && a.position - b.position >= 1;
        })
      );
    }).length;
  const behind = lead(days.slice(-28)),
    prior = lead(days.slice(-56, -28));
  const risk =
    !enough || !pairs || seen < 7
      ? '证据不足'
      : mixed
        ? '可能互补'
        : !intent
          ? '意图待核对'
          : changes !== null && changes >= 3 && pairs >= 6 && changes / pairs >= 0.25
            ? drop
              ? '高风险待核实'
              : '疑似重叠'
            : drop
              ? '表现下降待查'
              : '多页覆盖';
  // Compare this property's own query CTR in the same market and position band.
  const band = (x: Obj) => [1.5, 3.5, 5.5, 10.5, 20.5, Infinity].find((v) => x.position <= v);
  const base = totals.filter((r) => r.date < split && r.position > 0);
  const bucket = band({ position: cur.reduce((s, r) => s + r.position * r.impressions, 0) / n });
  const sample = base.filter((r) => band(r) === bucket),
    k = sum(sample, 'impressions'),
    c = sum(sample, 'clicks');
  let gain = '—';
  if (
    enough &&
    cur.every((r) => r.position > 0) &&
    sample.length >= 14 &&
    k >= 200 &&
    c >= 10 &&
    now / n < c / k &&
    drop &&
    risk === '高风险待核实'
  ) {
    const p = c / k,
      z = 1.96,
      center = p + (z * z) / (2 * k),
      delta = z * Math.sqrt((p * (1 - p)) / k + (z * z) / (4 * k * k));
    gain = [-1, 1]
      .map((sign) => Math.max(0, Math.round((n * (center + sign * delta)) / (1 + (z * z) / k) - now)))
      .join('–');
  }
  return { risk, changes, pairs, seen, gain, old, now, n, m, k, behind, prior, enough };
}
