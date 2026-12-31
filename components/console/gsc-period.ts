// Google filters dates in Pacific time but returns offset-qualified hour keys.
// Never parse these keys as a local wall clock or assume a fixed UTC offset.
type Row = Record<string, any>;
export type LiveRange = '24h' | 'today' | 'yesterday';
export const liveRanges = { '24h': '近 24 小时', today: '今天', yesterday: '昨天' };
export const HOUR = 3600000;
const pacific = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function ptDate(ts: number) {
  const parts = pacific.formatToParts(ts);
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k)!.value).join('-');
}
const pad = (n: number) => String(n).padStart(2, '0');
export function localHour(ts: number) {
  const d = new Date(ts);
  return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
export function hourStamp(r: Row) {
  return Date.parse(r.hour || r.keys?.[0] || '');
}
export type HourWindow = {
  now: number[];
  before: number[];
  latest: number | null;
  incomplete: number | null;
};
export function hourWindow(mode: LiveRange, result: Row, clock = Date.now()): HourWindow {
  const hours = (result.rows || []).map(hourStamp).filter((t: number) => Number.isFinite(t) && t <= clock);
  const latest = hours.length ? Math.max(...hours) : null;
  const boundary = Date.parse(result.metadata?.firstIncompleteHour ?? result.metadata?.first_incomplete_hour ?? '');
  const now: number[] = [], before: number[] = [];
  if (latest != null && mode === '24h') {
    for (let i = 23; i >= 0; i--) {
      now.push(latest - i * HOUR);
      before.push(latest - (24 + i) * HOUR);
    }
  } else if (latest != null) {
    // Calendar boundaries can be 23 or 25 hours apart. Attribute each bucket
    // to its local start time, including in half-hour time zones.
    const midnight = new Date(clock);
    midnight.setHours(0, 0, 0, 0);
    if (mode === 'yesterday') midnight.setDate(midnight.getDate() - 1);
    const next = new Date(midnight);
    next.setDate(next.getDate() + 1);
    const prior = new Date(midnight);
    prior.setDate(prior.getDate() - 1);
    for (let t = Math.ceil(+midnight / HOUR) * HOUR; t < +next && t <= latest; t += HOUR) now.push(t);
    for (let t = Math.ceil(+prior / HOUR) * HOUR; t < +midnight; t += HOUR) {
      if (latest + HOUR >= +next || localHour(t).slice(-5) <= localHour(latest).slice(-5)) before.push(t);
    }
    if (!now.length) before.length = 0;
  }
  return { now, before, latest, incomplete: Number.isFinite(boundary) ? boundary : null };
}
// A rolling interval has 24 absolute buckets, even across a DST transition.
export function weekBefore(slots: number[]) {
  return slots.map(stamp => stamp - 7 * 24 * HOUR);
}
export function hourQuery(window: HourWindow, dim: string, compare: boolean) {
  const first = compare ? window.before[0] ?? window.now[0] : window.now[0];
  return {
    dimensions: dim === 'date' ? ['hour'] : ['hour', dim],
    start_date: ptDate(first), end_date: ptDate(window.now.at(-1)!),
    data_state: 'hourly_all', row_limit: 25000,
  };
}
export const gap = { clicks: null, impressions: null, position: null, ctr: null };
export function calendarRows(rows: Row[], start: string, end: string, incomplete?: string) {
  const map = new Map(rows?.map(r => [r.date, r]));
  if (!start || !end) return rows || [];
  const first = Date.parse(start);
  const n = Math.min(490, Math.max(0, (Date.parse(end) - first) / 86400000 + 1));
  return Array.from({ length: n }, (_, i): Row => {
    const date = new Date(first + i * 86400000).toISOString().slice(0, 10);
    const r = map.get(date);
    return { ...(r || { date, ...gap, missing: true }), ...(incomplete && date >= incomplete ? { partial: true } : {}) };
  });
}
export function hourRows(rows: Row[], slots: number[], dim: string, incomplete: number | null,
  aggregate: (rows: Row[]) => Row): Row[] {
  const keep = new Set(slots);
  const groups = new Map<string | number, Row[]>();
  for (const r of rows) {
    const ts = hourStamp(r);
    if (!keep.has(ts)) continue;
    const k = dim === 'date' ? ts : r[dim];
    if (k == null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  if (dim !== 'date') return [...groups].map(([key, values]): Row => ({
    [dim]: key, ...aggregate(values),
  })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  return slots.map(ts => ({
    ...(groups.get(ts)?.[0] || { ...gap, missing: true }),
    date: localHour(ts), hourLabel: localHour(ts).slice(-5), stamp: ts,
    partial: incomplete != null && ts >= incomplete,
  }));
}
export function previousHours(current: Row[], previous: Row[], rolling: boolean) {
  if (rolling) return previous;
  // Match local clock hours and do not reuse either side of a repeated DST hour.
  const byTime = new Map<string, Row[]>();
  for (const r of previous) {
    if (!byTime.has(r.hourLabel)) byTime.set(r.hourLabel, []);
    byTime.get(r.hourLabel)!.push(r);
  }
  return current.map(r => byTime.get(r.hourLabel)?.shift());
}
