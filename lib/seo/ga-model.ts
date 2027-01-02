import type { Item } from './store';
export const eventFields = [
  'whatsapp_click',
  'generate_lead',
  'email_click',
  'email_copy',
  'form_start',
  'form_submit',
];
const sums = [
  'sessions',
  'engagedSessions',
  'screenPageViews',
  'keyEvents',
  'userEngagementDuration',
  'eventCount',
  ...eventFields,
];
export function addMetrics(to: Item, row: Item) {
  for (const key of sums) {
    const n = row[key];
    to[key] = !Number.isFinite(n) || to[key] === null ? null : (to[key] ?? 0) + n;
  }
  return to;
}
export function rates(r: Item): Item {
  const engagementRate =
    r.sessions > 0 && r.engagedSessions != null
      ? r.engagedSessions / r.sessions
      : r.bounceRate != null
        ? 1 - r.bounceRate
        : null;
  return {
    ...r,
    engagementRate,
    bounceRate: engagementRate == null ? null : 1 - engagementRate,
    avgSeconds:
      r.sessions > 0 && r.userEngagementDuration != null ? r.userEngagementDuration / r.sessions : null,
    contact_events: eventFields.every((k) => Number.isFinite(r[k]))
      ? eventFields.reduce((n, k) => n + r[k], 0)
      : null,
  };
}
export function aggregateRows(rows: Item[]) {
  const sum = rows.reduce(addMetrics, {});
  return rates(sum);
}
export function routeInfo(path: string) {
  const parts = path.split('/').filter(Boolean);
  const lang = /^[a-z]{2}(-[a-z]{2,4})?$/i.test(parts[0]) ? parts.shift()!.toLowerCase() : 'en';
  const type: Item = { products: 'product', collections: 'collection', blogs: 'blog', pages: 'page' };
  return {
    locale: lang,
    page_type: !parts.length ? 'home' : Object.hasOwn(type, parts[0]) ? type[parts[0]] : 'other',
  };
}
export function dateShift(s: string, n: number) {
  return new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10);
}
export function preset(today: string, n: number) {
  const end = dateShift(today, n === 0 ? 0 : -1);
  return { start: dateShift(end, 1 - Math.max(n, 1)), end };
}
export function priorRange(start: string, end: string, compare: string) {
  const shift =
    compare === 'week'
      ? -7
      : compare === 'year'
        ? Math.round((Date.parse(String(+end.slice(0, 4) - 1) + end.slice(4)) - Date.parse(end)) / 86400000)
        : Math.round((Date.parse(start) - Date.parse(end)) / 86400000) - 1;
  return { start: dateShift(start, shift), end: dateShift(end, shift) };
}
export function hourlyRows(rows: Item[], date: string, stop = 23) {
  const byHour = new Map(rows.map((r) => [String(r.hour).padStart(2, '0'), r]));
  return Array.from({ length: 24 }, (_, i) => {
    const hour = String(i).padStart(2, '0'),
      row = i <= stop && byHour.get(hour);
    return {
      date,
      ...(row || {
        missing: true,
        ...Object.fromEntries(
          [
            ...sums,
            'activeUsers',
            'newUsers',
            'totalUsers',
            'avgSeconds',
            'bounceRate',
            'engagementRate',
            'sessionKeyEventRate',
          ].map((k) => [k, null]),
        ),
      }),
      hour,
      name: hour + ':00',
    };
  });
}
export function comparisons(
  rows: Item[],
  prior: Item[] | null,
  view: string,
  limited = false,
  shiftDays = 0,
) {
  const key = view === 'events' ? 'eventCount' : 'sessions',
    base = new Map(prior?.map((r) => [r.name, r]));
  const dated = new Map(prior?.filter((r) => r.date).map((r) => [Date.parse(r.date), r]));
  const sum = rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  return rows.map((r, i) => {
    const out: Item = {
      ...r,
      share_pct: sum > 0 && r[key] != null && !limited ? (r[key] * 100) / sum : null,
    };
    if (prior) {
      const p =
        view === 'overview' && r.date && r.hour == null
          ? dated.get(Date.parse(r.date) + shiftDays * 86400000)
          : view === 'overview' || view === 'funnel'
            ? prior[i]
            : base.get(r.name);
      for (const k of ['sessions', 'keyEvents', 'eventCount', 'activeUsers', 'screenPageViews']) {
        const prev = limited ? null : (p?.[k] ?? null);
        out['prev_' + k] = prev;
        out[k + '_delta_pct'] = prev > 0 && r[k] != null ? (r[k] / prev - 1) * 100 : null;
      }
    }
    return out;
  });
}
