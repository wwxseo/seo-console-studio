'use client';
import { useEffect, useState } from 'react';
import {
  activeAccount, aggregate, day, grantId, keyOf, loadData, pair, previous,
  rawArgs, useAsync, type Obj, type View,
} from './data';
import {
  calendarRows, gap, weekBefore, hourQuery, hourRows, hourWindow, ptDate, previousHours,
  type HourWindow,
} from './gsc-period';

import { canCompare } from './gsc-ranges';

export type GscPeriod = {
  end: string;
  state: 'all' | 'final';
  incomplete?: string;
  hours?: HourWindow;
  fallback?: boolean;
};

export function useGscClock(w: View, enabled: boolean, revision: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled || !w.live) return;
    let last = Date.now();
    const refresh = () => {
      if (document.hidden || Date.now() - last < 900000) return;
      last = Date.now();
      setTick(t => t + 1);
    };
    const interval = setInterval(refresh, 900000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, w.site, w.live]);
  const key = keyOf('gsc-clock', [w.site, w.type, w.live, w.finalOnly, !!w.start, tick, revision]);
  return useAsync(key, async (): Promise<GscPeriod> => {
    const clock = Date.now(), end = ptDate(clock);
    const base = { site_url: w.site, search_type: w.type, end_date: end };
    if (w.live) {
      const hourly = await loadData('query_gsc', {
        ...base, start_date: day(-4, end), data_state: 'hourly_all', dimensions: ['hour'], row_limit: 150,
      });
      if (hourly.data_state !== 'hourly_all' || hourly.rows?.some((r: Obj) => !r.hour))
        throw Error('当前数据源不支持小时数据，请使用 Google 直连。');
      return { end, state: 'all', hours: hourWindow(w.live, hourly, clock) };
    }
    const state = w.finalOnly ? 'final' : 'all';
    const dates = await loadData('query_gsc', {
      ...base, start_date: day(-13, end), data_state: state, dimensions: ['date'], row_limit: 14,
    }).catch(err => {
      if (String(err?.message).includes('本地历史按最终数据')) return null;
      throw err;
    });
    if (!dates) return { end, state: 'final', fallback: true };
    const latest = (dates.rows || []).map((r: Obj) => r.date).filter(Boolean).sort().at(-1);
    const incomplete = dates.metadata?.firstIncompleteDate || dates.metadata?.first_incomplete_date;
    if (!latest && !w.start && state === 'final') throw Error('最近两周暂无完整数据，请选择自定义日期。');
    return { end: latest || end, state, incomplete };
  }, enabled, true);
}

// No intermediate local-window fields are sent to Google or persisted in the shared cache.
async function hourlyPair(w: View, dim: string, limit: number) {
  const window = w.gsc!.hours!, compare = w.compare !== 'off';
  const owner = activeAccount(), grant = grantId();
  // Query a distant comparison independently so the intervening six days
  // cannot consume the pagination budget for queries and pages.
  if (w.live === '24h' && w.compare === 'week') {
    const prior = weekBefore(window.now);
    const [a, b] = await Promise.all([
      fetchHours(window, false),
      ptDate(prior[0]) < day(-9, w.gsc!.end) ? null : fetchHours({ ...window, now: prior }, false),
    ]);
    return { a: a.a, b: b?.a || null };
  }
  return fetchHours(window, compare);

  async function fetchHours(window: HourWindow, compare: boolean) {
    const query = hourQuery(window, dim, compare);
    const params = rawArgs(w, [], query);
    const rows: Obj[] = [];
    let more = false, incomplete = window.incomplete;
    for (let i = 0; i < 3; i++) {
      if (activeAccount() !== owner || grantId() !== grant) throw Error('已切换账号');
      const batch = await loadData('query_gsc', { ...params, start_row: rows.length });
      rows.push(...(batch.rows || []));
      const first = Date.parse(batch.metadata?.firstIncompleteHour || batch.metadata?.first_incomplete_hour || '');
      if (Number.isFinite(first)) incomplete = first;
      more = !!batch.has_more;
      if (!more || !batch.rows?.length) break;
    }
    const make = (slots: number[]): Obj => {
      const grouped = hourRows(rows, slots, dim, incomplete, aggregate);
      return {
        rows: grouped.slice(0, limit), has_more: more || grouped.length > limit,
        start_date: ptDate(slots[0]), end_date: ptDate(slots.at(-1)!),
      };
    };
    return { a: make(window.now), b: compare && window.before.length ? make(window.before) : null };
  }
}

export async function pairQueries(w: View, dim: string[], limit = 1000): Promise<{a: Obj; b: Obj | null}> {
  if (w.live && !w.gsc?.hours) return { a: { rows: [] }, b: null };
  if (w.gsc?.hours) {
    if (!w.gsc.hours.now.length) return { a: { rows: [] }, b: null };
    return hourlyPair(w, dim[0], limit);
  }
  const raw = rawArgs(w, dim, { row_limit: limit });
  const compare = canCompare(w);
  // Archive-only accounts may have a different last available day.
  if (!w.end && !w.gsc) {
    const a = await loadData('query_gsc', raw);
    const b = compare ? await loadData('query_gsc', { ...raw, ...previous(w, a.end_date) }) : null;
    return { a, b };
  }
  const [a, b] = await Promise.all([
    loadData('query_gsc', raw),
    compare ? loadData('query_gsc', { ...raw, ...previous(w, w.end || w.gsc?.end) }) : null,
  ]);
  return { a, b };
}
export function seriesData(w: View, a: Obj, b: Obj | null) {
  const series = (v: Obj): Obj[] => w.gsc?.hours ? v.rows :
    calendarRows(v.rows, v.start_date, v.end_date, v.metadata?.firstIncompleteDate ||
      v.metadata?.first_incomplete_date || w.gsc?.incomplete);
  const first = series(a), last = b ? series(b) : [];
  const aligned = w.gsc?.hours ? previousHours(first, last, w.live === '24h') : last;
  const rows = first.map((r, i) => ({ ...pair(r, aligned[i]), prev_date: aligned[i]?.date }));
  const sum = (list: Obj[]) => list.some(r => r.clicks != null || r.impressions != null) ? aggregate(list) : gap;
  return {
    rows, totals: pair(sum(first), b ? sum(last) : {}), start: a.start_date, end: a.end_date,
    hasCompare: !!b, partial: first.some(r => r.partial && !r.missing),
    missing: first.some(r => r.missing), empty: first.every(r => r.missing),
  };
}
