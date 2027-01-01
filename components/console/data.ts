'use client';
import { calendarRows, type LiveRange } from './gsc-period';
import type { GscPeriod } from './gsc-view';
import { activeView, shareReport, viewSlot, cacheable, resetViews, startViews } from './quick-view';
import { useCallback, useState, useEffect, createContext, useContext, useRef } from 'react';
import snapshot from '../../lib/seo/updates.json';
import { rolloutWindow } from '../../lib/seo/compare';
export type Obj = Record<string, any>;
export type Filter = { dimension: string; operator: string; expression: string };
export type View = {
  site: string;
  tab: string;
  days: number;
  compare: string;
  type: string;
  start: string;
  end: string;
  filters: Filter[];
  prevStart?: string;
  prevEnd?: string;
  update?: string;
  live?: LiveRange;
  finalOnly?: '1';
  gsc?: GscPeriod;
  noteCompare?: { id: number; before: View };
};
export type State = { data: any; error: string; loading: boolean; retry: () => void };
export type Nav = (changes: Partial<View>, replace?: boolean) => void;
export type ContextType = View & {
  gscClock?: State;
  nav: Nav;

  profile: Obj;
  user: Obj;
  sites: string[];
  setProfile: (o: Obj) => void;
  refresh: () => void;
  notify: (s: string) => void;
  detail: (type: string, val: any) => void;
  revision: number;
};
export const Work = createContext<ContextType>(null!);
export function useWork() {
  return useContext(Work);
}
export const blankView: View = {
  site: '',
  tab: '',
  days: 28,
  compare: 'previous',
  type: 'web',
  start: '',
  end: '',
  filters: [],
};
export const searchTypes: Record<string, string> = {
  web: '网页',
  image: '图片',
  video: '视频',
  news: '新闻',
  discover: 'Discover',
  genai: 'AI 功能',
};
export const dims: Record<string, string> = {
  query: '查询词',
  page: '页面',
  country: '国家',
  device: '设备',
  date: '日期',
  searchAppearance: '搜索外观',
};
export const ops: Record<string, string> = {
  contains: '包含',
  notContains: '不包含',
  equals: '完全匹配',
  notEquals: '不等于',
  includingRegex: '正则',
  excludingRegex: '非正则',
};
export const queryless = (t: string) => t === 'discover' || t === 'genai';
export const domain = (s: string) => s?.replace(/^(?:https?:\/\/|sc-domain:)/, '').replace(/\/$/, '') || '';
export const path = (s: string) => {
  try {
    const u = new URL(s);
    return decodeURI(u.pathname + u.search);
  } catch {
    return s || '—';
  }
};
export const day = (n: number, s?: string) =>
  new Date((s ? Date.parse(s + 'T00:00:00Z') : Date.now() + 28800000) + n * 86400000)
    .toISOString()
    .slice(0, 10);
export const countDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
export const dateZH = (s: string, year = true) =>
  !s
    ? '—'
    : (year ? s.slice(0, 4) + '年' : '') + Number(s.slice(5, 7)) + '月' + Number(s.slice(8, 10)) + '日';
export const num = (v: any) =>
  v == null || v === '' || !isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const fixed = (v: any, n = 1) =>
  v == null || v === '' || !isFinite(Number(v)) ? '—' : Number(v).toFixed(n);
export const pct = (v: any, n = 1) => (v == null || !isFinite(Number(v)) ? '—' : fixed(v, n) + '%');
export const compact = (v: any) =>
  v == null || !Number.isFinite(Number(v))
    ? '—'
    : Math.abs(v) >= 1e9
      ? +(v / 1e9).toFixed(1) + 'B'
      : Math.abs(v) >= 1e6
        ? +(v / 1e6).toFixed(1) + 'M'
        : Math.abs(v) >= 1e3
          ? +(v / 1e3).toFixed(1) + 'k'
          : num(v);
export const delta = (a: any, b: any) => (a == null || b == null ? null : a - b);
export const change = (v: any, p: any) => (v == null || !p ? null : (100 * (v - p)) / p);
export const errorText = (e: any) => e?.message || '请求失败，请稍后重试。';
export function uniq<T>(xs: T[]) {
  return Array.from(new Set(xs));
}
export function split(s: string) {
  return uniq(
    s
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
  );
}
export function readView(search = location.search): View {
  const p = new URLSearchParams(search);
  let filters: Filter[] = [];
  try {
    const f = JSON.parse(p.get('filters') || '[]');
    if (Array.isArray(f))
      filters = f.filter(
        (x: Filter) =>
          (Object.hasOwn(dims, x?.dimension) || x?.dimension === 'brandedClassification') &&
          Object.hasOwn(ops, x?.operator) &&
          typeof x?.expression === 'string',
      );
  } catch {}
  const d = (k: string) => (/^\d{4}-\d\d-\d\d$/.test(p.get(k) || '') ? p.get(k)! : '');
  const live = !p.get('tab') && !p.get('report') && !d('start') ? p.get('live') : '';
  const hourly = live === 'today' || live === 'yesterday' || live === '24h' ? live : undefined;
  let compare = p.get('compare') || 'previous';
  if (compare === 'week' && hourly !== '24h') compare = 'previous';
  if (hourly && compare !== 'off' && compare !== 'week') compare = 'previous';
  const update = d('update');
  const known = update ? snapshot.find((item) => item.start === update) : null;
  const window = known && !d('start') ? rolloutWindow(known, day(-2)) : null;
  return {
    ...blankView,
    site: p.get('site') || '',
    tab: p.has('report')
      ? 'report'
      : p.get('tab') || (['teams', 'changelog'].includes(p.get('view') || '') ? p.get('view')! : ''),
    days: Math.min(p.get('tab')==='bing'?732:486, Math.max(1, Number(p.get('days')) || (p.get('tab')==='bing'?30:28))),
    type: Object.hasOwn(searchTypes, p.get('type') || '') ? p.get('type')! : 'web',
    ...(hourly ? { live: hourly } : !p.get('tab') && p.get('finalOnly') === '1' ? { finalOnly: '1' as const } : {}),
    compare,
    start: d('start'),
    end: d('end'),
    prevStart: d('prevStart'),
    prevEnd: d('prevEnd'),
    ...(update ? { update } : {}),
    ...(window ? { ...window, compare: 'custom' } : {}),
    filters,
  };
}
export function href(v: Partial<View>) {
  const p = new URLSearchParams();
  for (const [k, val] of Object.entries(v)) {
    if (k === 'noteCompare' || k === 'gsc' || k === 'gscClock') continue;
    if (k === 'filters') {
      if (Array.isArray(val) && val.length) p.set(k, JSON.stringify(val));
    } else if (val && ((blankView as Obj)[k] !== val || (k === 'days' && v.tab === 'bing'))) p.set(k, String(val));
  }
  return '/app' + (p.size ? '?' + p : '');
}
export function download(name: string, content: BlobPart, mime: string) {
  const u = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
}
export function csv(name: string, rows: Obj[], columns?: Record<string, string>) {
  if (!rows.length) return;
  const keys = columns ? Object.keys(columns) : uniq(rows.slice(0, 200).flatMap((r) => Object.keys(r)));
  const q = (v: any) => {
    let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (typeof v === 'string' && /^\s*[=+@\-\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [
    keys.map((k) => q(columns?.[k] || k)).join(','),
    ...rows.map((r) => keys.map((k) => q(r[k])).join(',')),
  ];
  download(name + '-' + day(0) + '.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
    public wait = 0,
  ) {
    super(message);
  }
}
export function retrySeconds(value: string | null, now = Date.now()) {
  if (!value?.trim()) return 60;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Math.max(1, Math.ceil(Number(v)));
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(1, Math.ceil((t - now) / 1000)) : 60;
}
export function reportRead(name: string) {
  return name === 'list_sites' || name === 'query_gsc' || name.startsWith('get_');
}
export function activeAccount() {
  if (typeof window === 'undefined') return '';
  try {
    return sessionStorage.getItem('seo-account') || '';
  } catch {
    return '';
  }
}
export function openAccount(id: string) {
  if (id) sessionStorage.setItem('seo-account', id);
  else sessionStorage.removeItem('seo-account');
  clearReads();
  location.assign('/app');
}
export function linkScope() {
  const key = activeAccount();
  return key ? '&account=' + encodeURIComponent(key) : '';
}
export function grantId() {
  if (typeof window === 'undefined') return '';
  const p = new URLSearchParams(location.search);
  return p.get('report') || p.get('invite') || '';
}
export async function request(route: string, b?: any): Promise<any> {
  const grant = grantId();
  if (grant && route !== 'reader') {
    if (route === 'data') {
      if (b.name === 'get_notes' && !new URLSearchParams(location.search).has('invite'))
        return { data: { notes: [], total: 0 } };
      return request('reader', { action: 'data', id: grant, name: b.name, args: b.args }) as Promise<any>;
    }
    if (route === 'prefs' && !Object.hasOwn(b, 'value')) {
      const m = /^(experiments|groups):(.+)$/.exec(b.key);
      if (m && new URLSearchParams(location.search).has('invite'))
        return request('reader', { id: grant, action: 'shared', key: m[1], site: m[2] }) as Promise<any>;
      return { value: null, updated: 0 };
    }
    if (
      route === 'connect' &&
      ['list', 'data'].includes(b.action) &&
      new URLSearchParams(location.search).has('invite')
    ) {
      return request('reader', {
        action: 'platform',
        id: grant,
        site: b.site,
        mode: b.action,
        provider: b.provider,
        view: b.view,
        bot: b.bot,
        days: b.days,
      });
    }
    if (route === 'changes' && b.action === 'list') return { notes: [], removed: [] };
    if (route === 'baseline' && b.kind === 'tracking')
      return request('reader', { action: 'hints', id: grant, site: b.site }) as Promise<any>;
    if (route === 'updates') return snapshot;
    throw new Failure(403, '只读报告不支持此操作。');
  }
  if (route === 'reader' && b)
    b = { ...b, account: new URLSearchParams(location.search).get('account') || '' };
  const account = activeAccount();
  const attrs: Record<string, string> = account && route !== 'reader' ? { 'x-seo-account': account } : {};
  if (route === 'session') attrs['x-studio-start'] = '1';
  const res = await fetch(
    '/api/' + route,
    b === undefined
      ? { cache: 'no-store', headers: attrs }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...attrs },
          body: JSON.stringify(b),
          cache: 'no-store',
        },
  );
  if (res.status === 401 || res.status === 403) resetViews();
  if (res.redirected && res.url.includes('signin')) throw new Failure(401, '请登录后继续。');
  const data: any = await res.json().catch(() => null);
  if (!res.ok || data == null)
    throw new Failure(
      res.status,
      data?.message || '暂时无法读取数据 (' + res.status + ')。',
      res.status === 429 ? retrySeconds(res.headers.get('retry-after')) : 0,
    );
  if (route === 'session' && !grantId()) {
    startViews(data.viewKey || '', account);
    delete data.viewKey;
    if (data.initialReads && activeAccount() === account) {
      const { sites, profile } = data.initialReads;
      if (sites) cache.set(keyOf('list_sites', {}), { value: sites, until: Date.now() + 300000 });
      if (profile)
        cache.set(keyOf('@prefs', { key: 'profile' }), { value: profile, until: Date.now() + 300000 });
    }
    delete data.initialReads;
  }
  return data;
}
const cache = new Map<string, { value: any; until: number }>(),
  pending = new Map<string, Promise<any>>();
const backoff = new Map<string, number>();
// On explicit refresh, skip the shared short-lived result for the keys that
// this view has actually used. Keep coalescing reads and respecting quotas.
let reloadReports = new Set<string>();
let active = 0,
  queue: (() => void)[] = [],
  epoch = 0;
const delayed = async <T>(fn: () => Promise<T>) => {
  if (active >= 4) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
};
export function clearReads(refreshReports = false) {
  resetViews();
  reloadReports = refreshReports ? new Set([...cache.keys(), ...pending.keys()]) : new Set();
  epoch++;
  cache.clear();
  pending.clear();
}
export function registeredSite(site: string) {
  return cache.get(keyOf('list_sites', {}))?.value?.sites?.some((row: any) => (row.site_url || row) === site);
}
export function keyOf(name: string, args: Obj) {
  return activeAccount() + ' ' + grantId() + ' ' + name + ' ' + JSON.stringify(args);
}
// Reopening the breakdown should not transfer the four raw query pages again.
// Keep at most one compact result in the existing account-scoped memory cache.
export function loadBreakdown<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (grantId()) return run();
  const old = cache.get(key);
  if (old && old.until > Date.now()) return Promise.resolve(old.value);
  const busy = pending.get(key);
  if (busy) return busy;
  const stamp = epoch;
  const p = Promise.resolve()
    .then(run)
    .then((value) => {
      if (stamp === epoch && pending.get(key) === p) {
        for (const k of cache.keys()) if (k.startsWith('search-counts:')) cache.delete(k);
        cache.set(key, { value, until: Date.now() + 300000 });
      }
      return value;
    })
    .finally(() => {
      if (pending.get(key) === p) pending.delete(key);
    });
  pending.set(key, p);
  return p;
}
export function loadData(name: string, args: Obj = {}, force = false): Promise<any> {
  const key = keyOf(name, args),
    requestKey = force ? 'manual:' + key : key,
    old = cache.get(key),
    busy = pending.get(requestKey),
    stamp = epoch;
  if (!force && pending.has('manual:' + key)) return pending.get('manual:' + key)!;
  if (busy) return busy;
  if (!force && !reloadReports.has(key) && old && old.until > Date.now()) return Promise.resolve(old.value);
  if (force) {
    pending.delete(key);
    cache.delete(key);
  }
  let p!: Promise<any>;
  p = (async () => {
    if (stamp !== epoch) throw new Error('已刷新');
    const eligible = activeView(activeAccount()) && !grantId() && cacheable(name, args);
    const slot = eligible ? await viewSlot(activeAccount(), key, shareReport(name, args)) : undefined;
    const refresh = force || reloadReports.has(key);
    const recent = refresh || !slot ? undefined : await slot.get();
    if (stamp !== epoch) throw new Error('已刷新');
    let value: any;
    if (recent !== undefined) value = recent.value;
    else
      value = await delayed(async () => {
        if (stamp !== epoch) throw new Error('已刷新');
        let value: any;
        if (name === '@month-pack') {
          value = await request('month-pack', { ...args, force: refresh });
          reloadReports.delete(key);
        } else if (name[0] === '@')
          value = await request(name.slice(1), name === '@session' ? undefined : args);
        else {
          const passive = !force && !grantId() && reportRead(name);
          const scope = activeAccount();
          const remaining = Math.ceil(((backoff.get(scope) || 0) - Date.now()) / 1000);
          if (passive && remaining <= 0) backoff.delete(scope);
          if (passive && remaining > 0)
            throw new Failure(429, '正在等待接口配额恢复，请稍后重试。', remaining);
          try {
            value = (
              await request('data', {
                name,
                args,
                ...(passive ? { viewRead: true } : {}),
                ...(passive && name === 'get_rank_tracking' && args.limit === 100 && args.days === 90
                  ? { completeRanks: true }
                  : {}),
                ...(passive && reloadReports.has(key) ? { refreshView: true } : {}),
              })
            ).data;
            if (stamp === epoch) reloadReports.delete(key);
          } catch (e) {
            if (passive && e instanceof Failure && e.status === 429 && e.wait > 0) {
              backoff.set(scope, Math.max(backoff.get(scope) || 0, Date.now() + e.wait * 1000));
            }
            throw e;
          }
        }
        return value;
      });
    if (
      stamp === epoch &&
      pending.get(requestKey) === p &&
      name !== 'inspect_urls' &&
      args.data_state !== 'all' &&
      args.data_state !== 'hourly_all' &&
      !(name === 'query_gsc' && value?.rows?.length > 4000)
    ) {
      if (cache.size >= 170) cache.delete(cache.keys().next().value!);
      if (!value?.items?.some?.((v: any) => v.error)) {
        if (recent === undefined && slot) void slot.save(value);
        if (name.startsWith('@')) reloadReports.delete(key);
        cache.set(key, {
          value,
          until: recent?.until ?? Date.now() + (name === '@updates' ? 1800000 : 300000),
        });
      }
    }
    if (
      recent &&
      name !== '@month-pack' &&
      recent.until - Date.now() < 180000 &&
      pending.get(requestKey) === p &&
      stamp === epoch &&
      !backoff.has(activeAccount())
    ) {
      setTimeout(() => {
        if (stamp === epoch && cache.get(key)?.value === value && !pending.has('manual:' + key))
          void loadData(name, args, true)
            .then((fresh) => {
              if (stamp === epoch && cache.get(key)?.value === fresh)
                for (const cb of listeners.get(key) ?? []) cb(fresh);
            })
            .catch(() => {});
      }, 0);
    }
    return value;
  })().finally(() => {
    if (pending.get(requestKey) === p) pending.delete(requestKey);
  });
  pending.set(requestKey, p);
  return p;
}
export async function mutate(name: string, args: Obj, requestId = crypto.randomUUID()) {
  const d = await request('data', { name, args, confirmed: true, requestId });
  clearReads();
  return d.data;
}
const listeners = new Map<string, Set<(value: any) => void>>();
export function useAsync(key: string, fn: () => Promise<any>, enabled = true, recoverRead = false): State {
  const work = useContext(Work);
  const version = work?.revision || 0;
  const [reload, setReload] = useState(0);
  const token = key + '-' + version + '-' + reload;
  const [r, set] = useState<{ data: any; error: string; id: string }>({ id: '', data: null, error: '' });
  const run = useRef(fn);
  run.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    const stamp = epoch;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (first: boolean) =>
      Promise.resolve()
        .then(() => {
          if (off) return;
          return run.current();
        })
        .then((data) => {
          if (!off) set({ id: token, data, error: '' });
        })
        .catch((e) => {
          if (
            !off &&
            first &&
            recoverRead &&
            e instanceof Failure &&
            e.status === 429 &&
            e.wait > 0 &&
            e.wait <= 300
          ) {
            set({ id: token, data: null, error: '接口请求较多，额度恢复后会自动重试一次。' });
            timer = setTimeout(
              () => {
                if (off || stamp !== epoch) return;
                set({ id: '', data: null, error: '' });
                void read(false);
              },
              e.wait * 1000 + 150,
            );
            return;
          }
          if (!off) set({ id: token, data: null, error: errorText(e) });
        });
    const notify = (data: any) => {
      if (!off && stamp === epoch) set({ id: token, data, error: '' });
    };
    const callbacks = listeners.get(key) ?? new Set<(value: any) => void>();
    callbacks.add(notify);
    listeners.set(key, callbacks);
    void read(true);
    return () => {
      callbacks.delete(notify);
      if (!callbacks.size) listeners.delete(key);
      off = true;
      clearTimeout(timer);
    };
  }, [token, enabled, recoverRead]);
  return {
    data: enabled && r.id === token ? r.data : null,
    error: enabled && r.id === token ? r.error : '',
    loading: enabled && r.id !== token,
    retry: () => {
      cache.delete(key);
      reloadReports.add(key);
      setReload((x) => x + 1);
    },
  };
}
export function useRead(name: string, args: Obj = {}, enabled = true): State {
  return useAsync(keyOf(name, args), () => loadData(name, args), enabled, reportRead(name) && !grantId());
}
export function usePref<T>(key: string, initial: T, enabled = true) {
  const [s, set] = useState<{ key: string; data: T; updated: number; err: string }>({
    key: '',
    data: initial,
    updated: 0,
    err: '',
  });
  const version = useRef(0);
  const [stamp, refreshPref] = useState(0);
  useEffect(() => {
    if (!key.startsWith('inspections:')) return;
    const on = (e: Event) => {
      const { site, rows } = (e as CustomEvent).detail || {};
      if (rows && key === 'inspections:' + site) {
        cache.delete(keyOf('@prefs', { key }));
        refreshPref((n) => n + 1);
      }
    };
    window.addEventListener('seo:coverage', on);
    return () => window.removeEventListener('seo:coverage', on);
  }, [key]);
  const next = useRef(Promise.resolve());
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    const source = keyOf('@prefs', { key });
    loadData('@prefs', { key })
      .then((r) => {
        if (!off) {
          version.current = r.updated;
          set({ key, data: r.value ?? initial, updated: r.updated, err: '' });
        }
      })
      .catch((e) => {
        if (!off) set({ key, data: initial, updated: 0, err: errorText(e) });
      });
    return () => {
      off = true;
      cache.delete(source);
    };
  }, [key, enabled, stamp]);
  const save = useCallback(
    (d: T) => {
      set((old) => ({ ...old, data: d, key, err: '' }));
      const p = next.current
        .catch(() => {})
        .then(async () => {
          try {
            const r = await request('prefs', { key, value: d, updated: version.current });
            version.current = r.updated;
            cache.delete(keyOf('@prefs', { key }));
            set((old) => (old.key === key ? { ...old, updated: r.updated } : old));
          } catch (e) {
            set((old) => (old.key === key ? { ...old, err: errorText(e) } : old));
            throw e;
          }
        });
      next.current = p;
      return p;
    },
    [key],
  );
  return { loading: s.key !== key && enabled, value: s.key === key ? s.data : initial, save, error: s.err };
}
export function useUpdates() {
  const res = useRead('@updates');
  return (res.data?.length ? res.data : snapshot) as typeof snapshot;
}
export function rawArgs(
  w: Pick<View, 'site' | 'type' | 'days' | 'start' | 'end' | 'filters' | 'gsc'>,
  dimensions: string[],
  extra: Obj = {},
) {
  const filters = w.filters.filter((v) => v.expression.trim());
  return {
    site_url: w.site,
    search_type: w.type,
    ...(w.start && w.end ? { start_date: w.start, end_date: w.end } :
      w.gsc ? { start_date: day(1 - w.days, w.gsc.end), end_date: w.gsc.end } : { days: w.days }),
    ...(w.gsc ? { data_state: w.gsc.state } : {}),
    ...(dimensions.length ? { dimensions } : {}),
    ...(filters.length ? { dimension_filter_groups: [{ filters }] } : {}),
    ...extra,
  };
}
// Keep the end date aligned through leap years and use equal numbers of days.
export function annualWindow(end: string, days: number) {
  const year = Number(end.slice(0, 4)) - 1;
  const date = year + end.slice(4);
  const end_date = day(0, date) === date ? date : year + '-02-28';
  return { start_date: day(1 - days, end_date), end_date };
}

export function previous(w: View, end?: string) {
  let from = w.start || day(1 - w.days, end || w.end || day(-2)),
    to = w.end || end || day(-2);
  if (w.compare === 'custom' && w.prevStart && w.prevEnd)
    return { start_date: w.prevStart, end_date: w.prevEnd };
  if (w.compare === 'year' && w.gsc) return annualWindow(to, countDays(from, to));
  if (w.compare === 'year') return { start_date: day(-365, from), end_date: day(-365, to) };
  return { start_date: day(-w.days, from), end_date: day(-1, from) };
}
export function aggregate(rows: Obj[]) {
  const c = rows.reduce((a, r) => a + (r.clicks || 0), 0),
    im = rows.reduce((a, r) => a + (r.impressions || 0), 0);
  const valid = rows.filter((r) => r.position != null && r.impressions),
    weighted = valid.reduce((a, r) => a + r.impressions, 0);
  return {
    clicks: c,
    impressions: im,
    ctr: im ? (100 * c) / im : null,
    position: weighted ? valid.reduce((a, r) => a + r.impressions * r.position, 0) / weighted : null,
  };
}
export function pair(current: Obj, prev: Obj = {}) {
  return {
    ...current,
    prev_clicks: prev.clicks,
    prev_impressions: prev.impressions,
    prev_ctr: prev.ctr,
    prev_position: prev.position,
    click_change_pct: change(current.clicks, prev.clicks),
    impression_change_pct: change(current.impressions, prev.impressions),
    position_change: delta(current.position, prev.position),
  };
}
export const byDay = calendarRows;

export function useDelayed<T>(v: T, ms = 430) {
  const [val, set] = useState(v);
  useEffect(() => {
    const h = setTimeout(() => set(v), ms);
    return () => clearTimeout(h);
  }, [v, ms]);
  return val;
}
