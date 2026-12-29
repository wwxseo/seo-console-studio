import type { Obj } from './data';

// These are per-period limits for the GSC overview. Detail reports and API
// tools have independent pagination rules.
export const overviewLimit = (dim: string) => (dim === 'country' ? 500 : 25000);

export function contentCandidates(rows: Obj[]) {
  const clicks = new Map<string, number>();
  for (const row of rows.slice(0, 500)) {
    if (typeof row.page !== 'string') continue;
    const prefix = row.page.replace(/^https?:\/\/[^/]+/i, '').split(/[/?#]/)[1];
    if (prefix && /^[\w-]{2,40}$/.test(prefix))
      clicks.set(prefix, (clicks.get(prefix) || 0) + (Number(row.clicks) || 0));
  }
  return [...clicks]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([prefix, clicks]) => ({ name: prefix[0].toUpperCase() + prefix.slice(1), prefix, clicks }));
}

export function clickChange(clicks: number, previous?: number | null) {
  if (!previous || !Number.isFinite(previous) || !Number.isFinite(clicks)) return null;
  // The source report rounds exact halves towards the nearest even integer.
  const amount = (clicks - previous) * 100;
  const quotient = Math.floor(amount / previous);
  const twice = 2 * (amount - quotient * previous);
  return quotient + Number(twice > previous || (twice === previous && quotient % 2 !== 0));
}

function quote(s: string) {
  const escaped = /^\s*[=+@\-\t\r]/.test(s) ? "'" + s : s;
  return '"' + escaped.replace(/"/g, '""') + '"';
}
const numeric = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '""');

export function dimensionReport(dimension: string, rows: Obj[], hasRank = true) {
  const [field, filename] =
    dimension === 'query'
      ? ['Query', 'gsc_queries.csv']
      : dimension === 'page'
        ? ['Page', 'gsc_pages.csv']
        : dimension === 'country'
          ? ['Country', 'gsc_countries.csv']
          : ['Device', 'gsc_devices.csv'];
  const compare = rows.some((r) => r.prev_clicks != null);
  const header = [
    field,
    'Clicks',
    'Impressions',
    'CTR',
    ...(hasRank ? ['Position'] : []),
    ...(compare ? ['Prev Clicks', 'Change %'] : []),
  ];
  const lines = [header.map(quote).join(',')];
  for (const row of rows) {
    const fields = [
      quote(String(row[dimension] ?? '')),
      numeric(row.clicks),
      numeric(row.impressions),
      numeric(row.ctr),
    ];
    if (hasRank) fields.push(numeric(row.position));
    if (compare) fields.push(numeric(row.prev_clicks), numeric(clickChange(row.clicks, row.prev_clicks)));
    lines.push(fields.join(','));
  }
  return { filename, text: lines.join('\r\n') + '\r\n' };
}
