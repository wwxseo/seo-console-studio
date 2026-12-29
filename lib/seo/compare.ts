// Calendar math is independent of the browser's time zone and DST.
const shift = (when: string, d: number) =>
  new Date(Date.parse(when + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
export function compareWindow(start: string, end: string, latest: string) {
  const last = end || latest;
  const stop = shift(last, 14);
  return {
    days: 14,
    start: shift(last, 1),
    end: stop,
    prevStart: shift(start, -14),
    prevEnd: shift(start, -1),
    pending: !end ? null : Math.max(0, Math.round((Date.parse(stop) - Date.parse(latest)) / 864e5)),
  };
}
type Rollout = { start: string; end: string };
type PeriodInfo = {
  compare_days?: number;
  before_period?: Rollout;
  after_period?: Rollout;
};
function isDate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && shift(s, 0) === s;
}
// The portfolio allows a shorter symmetric window when the rollout ended recently.
// In contrast, a note's timeline comparison always waits for 14 complete days.
export function rolloutWindow(update: Rollout, through: string, info?: PeriodInfo) {
  if (!isDate(update.start) || !isDate(update.end) || update.end < update.start || !isDate(through))
    return null;
  const available = Math.min(14, Math.round((Date.parse(through) - Date.parse(update.end)) / 864e5));
  if (available < 1) return null;
  const days = Number(info?.compare_days ?? available);
  if (!Number.isInteger(days) || days < 1 || days > available) return null;
  const win = {
    days,
    start: shift(update.end, 1),
    end: shift(update.end, days),
    prevStart: shift(update.start, -days),
    prevEnd: shift(update.start, -1),
  };
  if (
    info?.before_period &&
    (info.before_period.start !== win.prevStart || info.before_period.end !== win.prevEnd)
  )
    return null;
  if (info?.after_period && (info.after_period.start !== win.start || info.after_period.end !== win.end))
    return null;
  return win;
}

type Point = {
  date: string;
  clicks: number;
  impressions: number;
  prev_date?: string;
  prev_clicks?: number;
  prev_impressions?: number;
};
// Use either 91-day series only if it covers the entire requested interval.
// Missing dates trigger a date-scoped Search Console read rather than invented values.
export function rolloutSeries(source: Point[], from: string, to: string) {
  if (!isDate(from) || !isDate(to) || to < from) return null;
  const length = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  if (length > 490) return null;
  const values = new Map<string, Point>();
  const record = (date?: string, clicks?: number, impressions?: number) => {
    if (
      date &&
      date >= from &&
      date <= to &&
      clicks != null &&
      impressions != null &&
      Number.isFinite(clicks) &&
      Number.isFinite(impressions)
    ) {
      values.set(date, { date, clicks, impressions });
    }
  };
  for (const row of source) record(row.prev_date, row.prev_clicks, row.prev_impressions);
  for (const row of source) record(row.date, row.clicks, row.impressions);
  const points: Point[] = [];
  for (let i = 0; i < length; i++) {
    const point = values.get(shift(from, i));
    if (!point) return null;
    points.push(point);
  }
  return points;
}
// Keep long lists inside the GSC filter length limit. Each URL is read once.
export function noteExpressions(urls: string[]) {
  const groups: string[][] = [];
  const literal = (url: string) => url.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const pattern = (g: string[]) => '^(?:' + g.join('|') + ')$';
  for (const url of new Set(urls)) {
    const text = literal(url);
    const last = groups.at(-1);
    if (last && pattern([...last, text]).length <= 3800) last.push(text);
    else groups.push([text]);
  }
  return groups.map(pattern);
}

// Only compact oversized sets. Common paths are factored before escaping
// because escaped fragments cannot be split at arbitrary character offsets.
export function compactScope(urls: string[]) {
  const literal = (s: string) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  function group(items: string[], depth: number): string {
    if (items.length === 1) return literal(items[0]);
    let prefix = 0;
    const first = items[0];
    while (prefix < first.length && items.every((u) => u[prefix] === first[prefix])) prefix++;
    const buckets = new Map<string, string[]>();
    for (const url of items) {
      const rest = url.slice(prefix),
        key = rest.charAt(0);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(rest);
    }
    const branches = Array.from(buckets.values()).map((b) =>
      depth > 12 ? b.map(literal).join('|') : group(b, depth + 1),
    );
    return literal(first.slice(0, prefix)) + '(' + branches.join('|') + ')';
  }
  return '^' + group([...new Set(urls)], 0) + '$';
}
export function scopePages(
  filters: { dimension: string; expression: string; operator: string }[],
  urls: string[] = [],
) {
  if (!urls.length) return filters;
  const escaped = [...new Set(urls)].map((s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'));
  const filter =
    escaped.length === 1
      ? { dimension: 'page', operator: 'equals', expression: urls[0] }
      : { dimension: 'page', operator: 'includingRegex', expression: '^(' + escaped.join('|') + ')$' };
  if (filter.expression.length > 4096 && escaped.length > 1) filter.expression = compactScope(urls);
  if (filter.expression.length > 4096)
    throw new Error('页面筛选超出单次查询的长度限制。请在笔记中查看范围。');
  return [...filters.filter((f) => f.dimension !== 'page'), filter];
}
