// The public tool returns at most 100 records. For the private report only, a
// previously imported set may complete the list if the live prefix still matches.
type Item = Record<string, any>;
const date = /^\d{4}-\d{2}-\d{2}$/;
const reasonLabel: Record<string, string> = {
  LOW_QUALITY: '低质量页面',
  REDIRECT_NOTSEARCHABLE: '重定向至其他页面',
  NOINDEX: '页面含 noindex 标记',
  META_NO_INDEX: '页面含 noindex 标记',
  ROBOTS_TXT: 'robots.txt 禁止抓取',
  DUPLICATE: '重复页面',
  HTTP_ERROR: 'HTTP 错误',
  NOT_CANONICAL: '非规范页面',
};
export function exclusion(row: Item): string {
  return (
    row.excluded_label ||
    (Object.hasOwn(reasonLabel, row.excluded_status)
      ? reasonLabel[row.excluded_status]
      : row.excluded_status) ||
    (row.bad_http_status ? 'HTTP ' + row.bad_http_status : '—')
  );
}
function urlHost(value: unknown) {
  if (typeof value !== 'string') return '';
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}
function identity(e: Item) {
  return JSON.stringify([e.url, e.event, e.event_date]);
}
export function combineEvents(report: Item, saved?: Item | null) {
  const events = report?.events;
  if (
    !Array.isArray(events) ||
    !events.length ||
    saved?.version !== 1 ||
    saved.site !== report.site_url ||
    saved.host !== report.yandex_site ||
    !Array.isArray(saved.rows) ||
    saved.rows.length > 1000 ||
    !date.test(saved.asOf) ||
    !date.test(report.period?.start) ||
    !date.test(report.period?.end)
  )
    return report;
  const domain = urlHost(report.yandex_site);
  if (!domain || report.total_matching_samples <= events.length) return report;
  const rows: Item[] = [],
    seen = new Set<string>();
  for (const item of saved.rows) {
    if (!Array.isArray(item) || item.length !== 6 || item.some((v) => typeof v !== 'string')) return report;
    const [url, caption, type, reason, when, last] = item;
    if (
      !date.test(when) ||
      when > saved.asOf ||
      urlHost(url) !== domain ||
      (!date.test(last) && last !== '—')
    )
      return report;
    const event = type === '新收录' ? 'APPEARED_IN_SEARCH' : type === '被移除' ? 'REMOVED_FROM_SEARCH' : null;
    if (!event) return report;
    if (
      when < report.period.start ||
      when > report.period.end ||
      (report.event_filter && event !== report.event_filter)
    )
      continue;
    const redirect = reason === '重定向至其他页面' && urlHost(caption);
    const row = {
      url,
      title: redirect || caption === '—' ? null : caption,
      target_url: redirect ? caption : null,
      event,
      event_date: when,
      last_access: last === '—' ? null : last,
      excluded_label: reason === '—' ? null : reason,
    };
    const id = identity(row);
    if (seen.has(id)) return report;
    seen.add(id);
    rows.push(row);
  }
  // Require the complete reported count and a matching prefix in the same order.
  // A new event or changed site invalidates the supplemental list immediately.
  if (
    rows.length !== report.total_matching_samples ||
    rows.length <= events.length ||
    !events.every((r, i) => r && identity(r) === identity(rows[i]))
  )
    return report;
  return {
    ...report,
    events: [...events, ...rows.slice(events.length)],
    events_imported: rows.length - events.length,
    events_as_of: saved.asOf,
  };
}
export function bySourceHost(links: Item[]) {
  const byHost = new Map<string, { host: string; count: number; discovered: string }>();
  for (const { source, discovered } of links) {
    const host = urlHost(source);
    if (!host) continue;
    const row = byHost.get(host) || { host, count: 0, discovered: '' };
    row.count++;
    if (typeof discovered === 'string' && discovered > row.discovered) row.discovered = discovered;
    byHost.set(host, row);
  }
  return Array.from(byHost.values()).sort(
    (a, b) => b.count - a.count || b.discovered.localeCompare(a.discovered) || a.host.localeCompare(b.host),
  );
}
export function sourceHost(input: string) {
  return urlHost(input);
}
