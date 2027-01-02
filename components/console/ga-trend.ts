import type { Obj } from './data';

export const gaCards = [
  'sessions',
  'activeUsers',
  'screenPageViews',
  'engagementRate',
  'avgSeconds',
  'whatsapp_click',
  'form_start',
  'keyEvents',
] as const;
const DAY = 86_400_000;

// Dimension reports can be sparse or ordered by metric. Only the chart gets a calendar spine.
export function gaCalendar(rows: Obj[], start: string, end: string): Obj[] {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const result: Obj[] = [];
  const stop = Date.parse(end);
  for (let t = Date.parse(start); t <= stop; t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    result.push(byDate.get(date) ?? { date, missing: true });
  }
  return result;
}

const reading = (row: Obj | undefined, metric: string): number | null =>
  row && !row.missing && Number.isFinite(row[metric]) ? row[metric] : null;

export function gaSeries(days: Obj[], metric: string, prior: Obj[], priorStart: string) {
  const hourly = days[0]?.hour != null;
  const origin = Date.parse(priorStart);
  const byOffset = new Map(
    prior.map((row) => [hourly ? Number(row.hour) : (Date.parse(row.date) - origin) / DAY, row]),
  );
  return days.map((row, i) => ({
    date: row.date,
    now: reading(row, metric),
    before: reading(byOffset.get(i), metric),
    beforeDate: byOffset.get(i)?.date,
  }));
}

// Interval users are deduplicated by GA4. Never derive a card total from daily counts.
export function gaCardValues(current: Obj | undefined, previous: Obj | undefined, metric: string) {
  const value = reading(current, metric);
  const before = reading(previous, metric);
  const diff = value != null && before != null && before > 0 ? (100 * (value - before)) / before : null;
  return { value, before, diff };
}

export function rollingWeek(data: ReturnType<typeof gaSeries>) {
  return data.map((point, i) => {
    const week = data.slice(Math.max(0, i - 6), i + 1);
    const mean = (key: 'now' | 'before') =>
      week.length === 7 && week.every((r) => r[key] != null)
        ? week.reduce((n, r) => n + r[key]!, 0) / 7
        : null;
    return { ...point, now: mean('now'), before: mean('before') };
  });
}
