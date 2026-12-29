import type { Obj } from './data';
import { monthPath } from './monthly';
import { green, statusColor } from './inspection-data';

export const paperKeys: Record<string, string> = {
  totals: '指标总览',
  series: '每日趋势图',
  query: '查询词前 10',
  page: '页面前 10',
  country: '国家前 10',
  device: '设备',
  notes: '周期内的笔记',
  decay: '内容衰退',
  pages: '新晋页面',
  rank: '排名追踪',
  striking: '排名机会',
  canni: '蚕食检测',
  intl: '语言分析',
  groups: '分组趋势',
  clusters: '主题分组',
  index: '索引情况',
};
export function paperPath(url: string) {
  return url ? monthPath(url) : '—';
}
// Several provider methods operate on a rolling, site-wide window only.
export function scopeNotice(
  period: Obj | undefined,
  start: string,
  end: string,
  filters: number,
  compare: string,
) {
  if (!period || (period.start === start && period.end === end && !filters && compare === 'previous')) return;
  return {
    start: period.start,
    end: period.end,
    filtered: filters > 0,
    fixedComparison: compare !== 'previous',
  };
}
// Preserve simultaneous notes in the order supplied by the account.
export function reportNotes(notes: Obj[], start: string, end: string) {
  return notes
    .filter((n) => n.date >= start && n.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, title }) => ({ date, title }));
}
export function reportScale(max: number) {
  const peak = Math.max(1, Number.isFinite(max) ? max : 0);
  const base = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => v * base * 4 >= peak) ?? 10;
  return tick * 4 * base;
}
export function reportLine(values: number[], cap: number, height: number) {
  const point = (v: number, i: number) => [
    values.length === 1 ? 500 : (1000 * i) / (values.length - 1),
    height - (v / Math.max(1, cap)) * height,
  ];
  const points = values.map(point);
  if (!points.length) return '';
  let line = 'M' + points[0].join(',');
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1],
      [x, y] = points[i],
      m = (x0 + x) / 2;
    line += ' C' + m + ',' + y0 + ' ' + m + ',' + y + ' ' + x + ',' + y;
  }
  return line;
}
export function chartTicks(n: number) {
  return !n ? [] : [...new Set([0, 1, 2, 3, 4].map((i) => Math.round((i * (n - 1)) / 4)))];
}
export function paperSpark(seq: (number | null)[], rank = false, ceiling?: number) {
  const a = seq.filter((x): x is number => x != null && Number.isFinite(x));
  if (a.length < 2) return '';
  const m = ceiling ?? Math.max(0, ...a);
  return a
    .map((v, i) => [(i / (a.length - 1)) * 90, 20 - 18 * (rank ? (m - v) / (m + 1) : v / (m || 1))].join(','))
    .join(' ');
}
export function reportIndex(local: Obj[], recorded: string[][]) {
  const urls = new Map<string, Obj>();
  for (const v of local) {
    if (!v.url) continue;
    const path = paperPath(v.url);
    urls.set(path, {
      path,
      status: v.status || v.coverage_state || '',
      indexed: !!v.indexed,
      last: v.last_crawl || '',
      error: !!v.error,
    });
  }
  for (const x of recorded) {
    const path = x[0],
      status = (x[1] || '').split('\n')[0];
    if (!urls.has(path))
      urls.set(path, {
        path,
        status,
        indexed: statusColor(status) === green,
        last: x[3] || '',
        error: false,
      });
  }
  const reasons = new Map<string, number>();
  let indexed = 0,
    failed = 0;
  for (const r of urls.values()) {
    if (r.error) failed++;
    else if (r.indexed) indexed++;
    else reasons.set(r.status, (reasons.get(r.status) || 0) + 1);
  }
  return {
    total: urls.size,
    indexed,
    failed,
    reasons: [...reasons].sort((a, b) => b[1] - a[1]),
    rows: [...urls.values()].slice(0, 50).map((r) => ({
      ...r,
      last:
        r.last
          ?.replaceAll('/', '-')
          .split(/[ T]/)[0]
          .split('-')
          .map((x: string) => x.padStart(2, '0'))
          .join('-') || '—',
    })),
  };
}
// Selecting a section twice or changing a caption must not refetch a month's raw rows.
export function partCache() {
  const reads = new Map<string, Promise<unknown>>();
  const settled = new Map<string, unknown>();
  const lookup = <T>(key: string, fetch: () => Promise<T>) => {
    const existing = reads.get(key);
    if (existing) return existing as Promise<T>;
    const pending = Promise.resolve()
      .then(fetch)
      .then((value) => {
        if (key.startsWith('part:')) settled.set(key.slice(5), value);
        return value;
      })
      .catch((e) => {
        if (reads.get(key) === pending) reads.delete(key);
        throw e;
      });
    reads.set(key, pending);
    return pending;
  };
  return Object.assign(lookup, {
    preview(keys: string[]) {
      return Object.fromEntries(keys.filter((k) => settled.has(k)).map((k) => [k, settled.get(k)]));
    },
  });
}
