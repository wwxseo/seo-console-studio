import type { Obj } from './data';
import { escapeRx } from './filter-model';

type TextRule = { type: string; value: string };
const rootHost = '^https?://[^/]+';

// In the page-group editor a path is anchored to the host boundary. A full
// URL retains its own hostname, including any explicit subdomain or port.
export function pageRuleExpression(items: TextRule[]) {
  return (
    '(?i)(' +
    items
      .map(({ value, type }) => {
        if (type === 'regex') return value;
        const anchored = type === 'exact' || type === 'prefix';
        const url = /^https?:\/\//i.test(value);
        const start = anchored ? (url ? '^' : rootHost + (value.startsWith('/') ? '' : '/')) : '';
        return start + escapeRx(value) + (type === 'exact' || type === 'suffix' ? '$' : '');
      })
      .join('|') +
    ')'
  );
}

export function directoriesFor(rows: Obj[]) {
  const paths = new Map<string, Set<string>>(),
    folders = new Set<string>(),
    clicks = new Map<string, number>();
  for (const row of rows) {
    let pathname: string;
    try {
      pathname = new URL(row.page).pathname;
    } catch {
      continue;
    }
    const first = pathname.split('/')[1] || '';
    if (first && /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(first)) continue;
    if (!first || pathname.slice(1).includes('/')) folders.add(first);
    const known = paths.get(first) ?? new Set<string>();
    known.add(pathname.replace(/\/+$/, '') || '/');
    paths.set(first, known);
    clicks.set(first, (clicks.get(first) || 0) + (row.clicks || 0));
  }
  return [...paths]
    .filter(([name]) => folders.has(name))
    .map(([name, seen]) => ({
      id: 'dir:' + name,
      name: name ? '/' + name + '/' : '/',
      page_count: seen.size,
      dimension: 'page',
      operator: 'includingRegex',
      expression: rootHost + '/' + (name ? escapeRx(name) + '(/|\\?|$)' : '(\\?|$)'),
      clicks: clicks.get(name) || 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.page_count - a.page_count);
}

export function rootBatch(phrases: string[], existing: Obj[]) {
  const seen = new Set(existing.map((x) => String(x.name).trim().toLowerCase()));
  return phrases.flatMap((s) => {
    const name = s.trim(),
      key = name.toLowerCase();
    if (!name || name.length > 100 || seen.has(key)) return [];
    seen.add(key);
    return [{ name, rules: [{ type: 'contains', value: name }] }];
  });
}

export function orderedClusterRows(rows: Obj[], max = 100) {
  return [...rows]
    .filter((x) => x.query)
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, max);
}

export function cardData(rows: Obj[], prev: Obj[]) {
  const stats = (items: Obj[]) => {
    let clicks = 0,
      impressions = 0,
      weights = 0,
      position = 0;
    for (const x of items) {
      clicks += x.clicks || 0;
      impressions += x.impressions || 0;
      if (x.position != null && x.impressions > 0) {
        weights += x.impressions;
        position += x.impressions * x.position;
      }
    }
    return {
      clicks,
      impressions,
      position: weights ? position / weights : null,
      ctr: impressions ? (100 * clicks) / impressions : null,
    };
  };
  const a = stats(rows),
    b = stats(prev);
  return {
    ...a,
    prev_clicks: b.clicks,
    prev_impressions: b.impressions,
    position_change: a.position != null && b.position != null ? a.position - b.position : null,
    daily: rows.map((x, i) => ({
      ...x,
      prev_date: prev[i]?.date,
      prev_clicks: prev[i]?.clicks,
      prev_impressions: prev[i]?.impressions,
    })),
  };
}
