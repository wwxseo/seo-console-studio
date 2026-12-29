import type { Obj, View } from './data';
import type { DailyBar } from './search-summary';
import { escapeRx } from './filter-model';

export const brandHistoryKey = (site: string) => 'history:google-brand:v1:' + site;
export type BrandDay = [string, number, number, number];
export type BrandResult = { query: string; clicks: number; change?: number };
export type BrandHistory = {
  site: string;
  type: string;
  source: 'google';
  rows: BrandDay[];
  aliases?: string[];
  panels?: { start: string; end: string; total: number; top: [BrandResult[], BrandResult[]] }[];
};
export function brandAliases(site: string, custom: string | undefined, history?: BrandHistory | null) {
  const stored = history?.site === site && Array.isArray(history?.aliases) ? history.aliases.join(', ') : '';
  return custom?.trim() || stored || site.replace(/^(?:sc-domain:|https?:\/\/)(?:www\.)?/, '').split('.')[0];
}
export function aliasRule(alias: string, branded: boolean) {
  const names = Array.from(
    new Set(
      alias
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ).map(escapeRx);
  if (!names.length) throw Error('请填写品牌名称或别名。');
  return {
    dimension: 'query',
    operator: branded ? 'includingRegex' : 'excludingRegex',
    expression: '(?i)(' + names.join('|') + ')',
  };
}
export function eligibleHistory(hist: BrandHistory | null | undefined, w: View) {
  if (
    !hist ||
    hist.source !== 'google' ||
    hist.site !== w.site ||
    w.type !== hist.type ||
    w.filters.length ||
    !Array.isArray(hist.rows)
  )
    return null;
  return hist;
}

export function coveredDays(history: BrandHistory | null, rows: Obj[], prior = false) {
  const mapped = new Map<string, number[]>();
  if (!history || !rows.length) return mapped;
  const index = new Map(history.rows.map(([date, ...values]) => [date, values]));
  for (const row of rows) {
    const date = prior ? row.prev_date : row.date;
    const expected = prior ? row.prev_clicks : row.clicks;
    const values = index.get(date);
    // Date and source must still agree. Never apply a snapshot to a changed total.
    if (!values || values.length !== 3 || !values.every((v) => Number.isSafeInteger(v) && v >= 0)) continue;
    if (Number.isSafeInteger(expected) && values.reduce((a, b) => a + b, 0) === expected)
      mapped.set(date, values);
  }
  return mapped;
}
export function withHistory(fallback: DailyBar[], stored: Map<string, number[]>): DailyBar[] {
  return fallback.map((x) => ({ date: x.date, values: stored.get(x.date) ?? x.values }));
}
export function historicalList(history: BrandHistory | null, dates: Obj, comparison: string) {
  if (!history || !Array.isArray(history.panels)) return null;
  const p = history.panels.find(
    (p) => p.start === dates.start && p.end === dates.end && p.total === dates.totals?.clicks,
  );
  if (
    !p ||
    !Array.isArray(p.top) ||
    p.top.length !== 2 ||
    !p.top.every(
      (x) =>
        Array.isArray(x) &&
        x.every(
          (r) =>
            r &&
            typeof r.query === 'string' &&
            r.query.length &&
            Number.isSafeInteger(r.clicks) &&
            r.clicks >= 0,
        ),
    )
  )
    return null;
  return p.top.map((list) =>
    list.map((r) => ({ ...r, change: comparison === 'previous' ? r.change : undefined })),
  );
}
