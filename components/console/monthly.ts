import type { Obj } from './data';

export function monthPath(url: string): string {
  let name: string;
  try {
    name = new URL(url, 'https://monthly.invalid').pathname;
  } catch {
    name = url.split(/[?#]/)[0];
  }
  try {
    return decodeURI(name) || '/';
  } catch {
    return name || '/';
  }
}

export const monthIdentity = (url: string) => monthPath(url).replace(/\/+$/, '') || '/';

export function monthMatches(page: string, allowed: Set<string> | null, excludeLanguages: boolean) {
  const path = monthPath(page);
  if (allowed && !allowed.has(monthIdentity(page))) return false;
  if (excludeLanguages && /^\/[a-z]{2}(?:-[a-z]{2,4})?(?:\/|$)/i.test(path)) return false;
  return true;
}

// Insert URLs in calendar order. Request completion order must not affect
// the relative order of rows with the same period total.
export function collectMonths(months: string[], responses: (Obj[] | null)[]) {
  const entries = new Map<string, Obj>();
  for (const [i, batch] of responses.entries()) {
    if (!batch) continue;
    const month = months[i];
    for (const item of batch) {
      if (!item.page || !month) continue;
      const row = entries.get(item.page) ?? { page: item.page };
      row[month] = { clicks: item.clicks, impressions: item.impressions, position: item.position };
      entries.set(item.page, row);
    }
  }
  return [...entries.values()];
}

export function buildMonthRows(
  entries: Obj[],
  months: string[],
  missing: string[],
  field: string,
  allowed: Set<string> | null,
  excludeLanguages: boolean,
) {
  const result: Obj[] = [];
  const absent = new Set(missing);
  for (const entry of entries) {
    if (!monthMatches(entry.page, allowed, excludeLanguages)) continue;
    const row: Obj = { page: entry.page, total: 0 };
    let seen = false;
    for (const m of months) {
      if (entry[m]) seen = true;
      row[m] = !seen || absent.has(m) ? null : entry[m]?.[field] || 0;
      row.total += row[m] ?? 0;
    }
    result.push(row);
  }
  return result;
}

// The six shades are based on a page's own mean over non-zero months.
export function heatLevel(value: number, total: number, positiveMonths: number) {
  if (!(value > 0) || !(total > 0) || !(positiveMonths > 0)) return 0;
  const scaled = value * positiveMonths * 10;
  return scaled < total * 4
    ? 1
    : scaled < total * 7
      ? 2
      : scaled < total * 10
        ? 3
        : scaled < total * 13
          ? 4
          : scaled < total * 20
            ? 5
            : 6;
}

export function monthSpans(months: string[]) {
  const years: { year: string; span: number }[] = [];
  for (const month of months) {
    const year = month.slice(0, 4);
    const last = years.at(-1);
    if (last?.year === year) last.span++;
    else years.push({ year, span: 1 });
  }
  return years;
}

export function calendarMonths(end: string, n = 12) {
  const d = new Date(end.slice(0, 7) + '-01T00:00:00Z');
  return Array.from({ length: n }, (_, i) => {
    const t = new Date(d);
    t.setUTCMonth(d.getUTCMonth() + i - n);
    return t.toISOString().slice(0, 7);
  });
}
