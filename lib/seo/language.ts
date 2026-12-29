type Row = Record<string, any>;

// Keep the language summary's exact group names, including regional folders
// and domain-property language hosts. Never classify an unrelated host by suffix.
export function summarizeLanguageDays(rows: Row[], names: string[]) {
  const groups = new Map(names.map((name) => [name.toLowerCase().replace(/\/$/, ''), name]));
  const totals = new Map<string, Row>();
  const seen = new Map<string, string>();
  for (const r of rows) {
    if (!r.date || typeof r.page !== 'string' || !r.page) continue;
    let group = seen.get(r.page);
    if (group === undefined) {
      let path = '',
        host = '';
      try {
        const u = new URL(r.page);
        path = '/' + (u.pathname.split('/')[1] || '').toLowerCase();
        host = u.hostname.toLowerCase();
      } catch {
        continue;
      }
      group = groups.get(host) ?? groups.get(path) ?? '__other__';
      seen.set(r.page, group);
    }
    const key = r.date + '|' + group;
    const o = totals.get(key) ?? { date: r.date, group_name: group, clicks: 0, impressions: 0 };
    o.clicks += r.clicks || 0;
    o.impressions += r.impressions || 0;
    totals.set(key, o);
  }
  return [...totals.values()];
}

// One page per request keeps the raw rows outside the browser and prevents
// a Worker from holding large GSC payloads for several months simultaneously.
export function validLanguageBatch(b: Row) {
  return (
    typeof b.site_url === 'string' &&
    typeof b.search_type === 'string' &&
    [b.start_date, b.end_date].every((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)) &&
    Date.parse(b.end_date) >= Date.parse(b.start_date) &&
    Date.parse(b.end_date) - Date.parse(b.start_date) <= 29 * 86400000 &&
    Array.isArray(b.names) &&
    b.names.length > 0 &&
    b.names.length <= 500 &&
    b.names.every(
      (x: unknown) => typeof x === 'string' && x.length <= 255 && x.length > 0 && !x.includes('|'),
    ) &&
    (b.start_row === 0 || b.start_row === 25000)
  );
}
