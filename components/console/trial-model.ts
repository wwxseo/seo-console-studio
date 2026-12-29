import type { Obj } from './data';
import { pageRuleExpression } from './segment-model';
export type UrlRule = { type: string; value: string };
export function trialRules(entries: UrlRule[]) {
  const rows = entries.map((r) => ({ ...r, value: r.value.trim() })).filter((r) => r.value);
  if (!rows.length) return '';
  if (rows.length === 1 && rows[0].type === 'regex') return rows[0].value;
  return pageRuleExpression(rows);
}
export function trialFilters(include: string, omit?: string) {
  return [
    { dimension: 'page', operator: 'includingRegex', expression: include },
    ...(omit ? [{ dimension: 'page', operator: 'excludingRegex', expression: omit }] : []),
  ];
}
export function balancePages(rows: Obj[], prefix: string) {
  const key = prefix.trim() || '/';
  const path = key.startsWith('/') ? key : '/' + key;
  const seen = new Set<string>(),
    pool: Obj[] = [];
  // GSC truncates the candidate list in its own order. Only the first
  // forty matches participate, then impressions break click ties.
  for (const row of rows) {
    if (!row.page || seen.has(row.page)) continue;
    let u: URL;
    try {
      u = new URL(row.page);
    } catch {
      continue;
    }
    if (!['http:', 'https:'].includes(u.protocol)) continue;
    if (/^https?:\/\//i.test(key) ? !u.href.startsWith(key) : !u.pathname.startsWith(path)) continue;
    seen.add(row.page);
    pool.push(row);
    if (pool.length === 40) break;
  }
  pool.sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions);
  const count = Math.floor(pool.length / 2),
    pair: Obj[][] = [[], []],
    sums = [0, 0];
  for (const row of pool.slice(0, count * 2)) {
    const which = pair[0].length === count ? 1 : pair[1].length === count ? 0 : sums[0] <= sums[1] ? 0 : 1;
    pair[which].push(row);
    sums[which] += row.clicks || 0;
  }
  const gap = Math.abs(sums[0] - sums[1]);
  return { count, pair, sums, gap: sums[0] + sums[1] ? (200 * gap) / (sums[0] + sums[1]) : 0 };
}
