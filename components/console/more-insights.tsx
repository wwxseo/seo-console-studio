'use client';
import { useText } from './i18n';
import React, { useMemo } from 'react';
import { loadData, activeAccount, grantId, useAsync, useWork, num, type Obj, type State } from './data';
import { NewPageRows, QueryPages, FoldedRanks, exactRE, loss } from './discovery';
import { Btn } from './ui';

// Keep only the aggregate in memory once a raw page has been processed. A new
// account, site, search type or explicit refresh never reuses another result.
const computed = new Map<string, { expires: number; value: Promise<any> }>();
async function reuse<T>(key: string, read: () => Promise<T>) {
  const previous = computed.get(key);
  if (previous && previous.expires > Date.now()) return previous.value as Promise<T>;
  if (computed.size >= 3) computed.delete(computed.keys().next().value!);
  const value = read().catch((e) => {
    if (computed.get(key)?.value === value) computed.delete(key);
    throw e;
  });
  computed.set(key, { value, expires: Date.now() + 300000 });
  return value;
}
const chunk = 25000;
export async function readRows(filters: Obj, consume: (rows: Obj[]) => void, maximum = 4) {
  for (let page = 0; page < maximum; page++) {
    const response = await loadData('query_gsc', { ...filters, row_limit: chunk, start_row: page * chunk });
    const rows: Obj[] = response.rows || [];
    consume(rows);
    if (!response.has_more || !rows.length) return true;
  }
  return false;
}
function fill(all: Obj[], raw: Obj[], key: string, count: number) {
  if (!raw.length || raw.length > count) return all;
  const known = new Map(all.map((r) => [r[key], r]));
  const merged: Obj[] = [];
  for (const r of raw) {
    const item = known.get(r[key]);
    if (item) {
      // Prefer a more precise upstream measurement to a rounded GSC average.
      const completePages = !!r.pages && r.pages.length === item.page_count;
      merged.push({
        ...r,
        ...item,
        ...(completePages ? { pages: r.pages } : {}),
        ...(r.daily ? { daily: r.daily } : {}),
      });
      known.delete(r[key]);
    } else merged.push(r);
  }
  if (known.size) return all;
  return merged;
}
export function useNewPageList(summary?: Obj) {
  const w = useWork();
  const key = JSON.stringify([
    'new',
    activeAccount(),
    grantId(),
    w.user.email,
    w.site,
    w.type,
    w.profile.localeNew ?? true,
    w.revision,
    summary?.window,
    summary?.new_pages,
  ]);
  const extra = useAsync(
    key,
    () =>
      reuse(key, async () => {
        const ranges = summary!;
        const previous = new Set<string>();
        const site = { site_url: w.site, search_type: w.type };
        await readRows(
          { ...site, start_date: ranges.baseline.start, end_date: ranges.baseline.end, dimensions: ['page'] },
          (rows) => rows.forEach((r) => previous.add(r.page)),
        );
        const pages = new NewPageRows(w.site, w.profile.localeNew ?? true, previous, ranges.window);
        await readRows(
          {
            ...site,
            start_date: ranges.window.start,
            end_date: ranges.window.end,
            dimensions: ['page', 'date'],
          },
          (rows) => pages.append(rows),
        );
        return pages.pages();
      }),
    !!summary?.baseline?.start &&
      !!summary?.window?.end &&
      summary.new_pages > summary.pages.length &&
      !summary.sitemap_only &&
      !summary.baseline_truncated,
    !grantId(),
  );
  const rows = useMemo(
    () => fill(summary?.pages || [], extra.data || [], 'page', summary?.new_pages),
    [summary, extra.data],
  );
  return { rows, extra };
}
export function useQueryPool(
  summary: Obj | undefined,
  mode: 'opportunity' | 'cannibal',
  minimum: number,
  maximum = 0,
) {
  const w = useWork(),
    locale = !!w.profile.locale;
  const count = mode === 'opportunity' ? summary?.striking_query_count : summary?.cannibalized_query_count;
  const key = JSON.stringify([
    'pairs',
    activeAccount(),
    grantId(),
    w.user.email,
    w.site,
    w.type,
    locale,
    w.revision,
    summary?.days_analyzed,
  ]);
  const rawFilters = { site_url: w.site, days: summary?.days_analyzed, search_type: w.type };
  const extra = useAsync(
    key,
    () =>
      reuse(key, async () => {
        const data = new QueryPages(w.site, locale);
        const complete = await readRows({ ...rawFilters, dimensions: ['query', 'page'] }, (rows) =>
          data.append(rows),
        );
        return { data, complete };
      }),
    !!summary?.queries?.length && !summary.sitemap_only,
    !grantId(),
  );
  const pool = extra.data?.data as QueryPages | undefined;
  const trendQueries = useMemo(
    () => (mode === 'opportunity' && pool ? pool.trendQueries() : undefined),
    [mode, pool],
  );
  const folded = useMemo(
    () => (mode === 'cannibal' && pool && summary ? pool.multiPageQueries(minimum, summary.queries) : []),
    [mode, pool, minimum, summary],
  );
  const precisionKey = key + '-fold-' + JSON.stringify(folded);
  const exact = useAsync(
    precisionKey,
    () =>
      reuse(precisionKey, async () => {
        const result = new FoldedRanks();
        const groups: string[][] = [];
        for (const q of folded) {
          const last = groups.at(-1);
          if (last && last.length < 50 && exactRE([...last, q]).length < 3820) last.push(q);
          else groups.push([q]);
        }
        for (const values of groups) {
          await readRows(
            {
              ...rawFilters,
              dimensions: ['query', 'page', 'date'],
              dimension_filter_groups: [
                {
                  filters: [{ dimension: 'query', operator: 'includingRegex', expression: exactRE(values) }],
                },
              ],
            },
            (r) => result.append(r),
          );
        }
        return result;
      }),
    folded.length > 0,
    !grantId(),
  );
  const rows = useMemo(() => {
    const fallback: Obj[] = summary?.queries || [];
    if (mode === 'opportunity') {
      // The interactive report uses the weighted positions of the URL rows
      // for both inclusion and export. Its rounded cutoffs can differ from
      // the summary, particularly at the exact ends of the interval.
      if (!pool) return fallback;
      const all = pool.opportunities(minimum, maximum);
      if (extra.data.complete) return all;
      const keys = new Set(all.map((x) => x.query));
      return [...all, ...fallback.filter((x) => !keys.has(x.query))].sort(
        (a, b) => b.impressions - a.impressions,
      );
    }
    const raw = pool?.cannibals(minimum).rows ?? [];
    const source = new Map(fallback.map((r) => [r.query, r]));
    return fill(fallback, raw, 'query', count).map((r) => {
      const exactPages = source.get(r.query)?.pages || [];
      const pages = r.pages.map((p: Obj) => {
        const value = exactPages.find(
          (x: Obj) => x.url === p.url && x.impressions === p.impressions && x.clicks === p.clicks,
        );
        const position = value?.position ?? exact.data?.rank(r.query, p) ?? p.position;
        return { ...p, position };
      });
      return loss({ ...r, pages });
    });
  }, [mode, pool, extra.data, exact.data, summary, minimum, maximum, count]);
  return {
    rows,
    extra,
    loading: extra.loading || exact.loading,
    complete: mode === 'opportunity' && extra.data?.complete,
    precision: exact,
    trendQueries,
  };
}
export function PartialRows({ all, shown, extra }: { all: number; shown: number; extra: State }) {
  const tx = useText();
  if (all <= shown) return null;
  return (
    <>
      {' '}
      {tx('· 已读取 ')}
      {num(shown)} / {num(all)}
      {extra.loading ? (
        tx(' · 正在加载更多…')
      ) : extra.error ? (
        <Btn sm title={extra.error} onClick={extra.retry}>
          {tx('重试加载')}
        </Btn>
      ) : (
        tx(' · 当前为部分数据')
      )}
    </>
  );
}
