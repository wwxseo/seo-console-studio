import type { Obj } from './data';
export function withWebRanking(report: Obj, web: Obj[] | undefined) {
  if (!web?.length || !report?.period || !report.daily?.length) return report;
  const byDay = new Map(web.map((r) => [r.date, r]));
  const days: Obj[] = report.daily.filter(
    (r: Obj) =>
      r.date >= report.period.start && r.date <= report.period.end && !r.missing && r.impressions != null,
  );
  // Never splice sample positions into the daily Web series.
  if (!days.length || !days.every((r) => byDay.has(r.date))) return report;
  const valid = days.map((r) => byDay.get(r.date)!).filter((r) => r.position > 0 && r.impressions > 0);
  if (!valid.length) return report;
  const weight = valid.reduce((n, r) => n + r.impressions, 0);
  return {
    ...report,
    position_source: 'web',
    position_days: valid.length,
    position_impressions: weight,
    summary: {
      ...report.summary,
      position: valid.reduce((n, r) => n + r.impressions * r.position, 0) / weight,
    },
    daily: report.daily.map((r: Obj) => {
      const row = byDay.get(r.date);
      return {
        ...r,
        position: row?.impressions ? row.position : null,
        position_impressions: row?.impressions ?? null,
      };
    }),
  };
}
export function localePath(page: string) {
  let path: string;
  try {
    path = new URL(page, 'https://example.invalid').pathname;
  } catch {
    return { locale: '—', path: page };
  }
  const prefix = /^\/([a-z]{2}(?:-[a-z]{2,4})?)(?=\/|$)/i.exec(path);
  return {
    locale: prefix ? prefix[1].toLowerCase() : '默认',
    path: prefix ? path.slice(prefix[0].length) || '/' : path,
  };
}
export function anomaly(r: Obj) {
  return !!r.anomaly || (r.clicks != null && r.impressions != null && r.clicks > r.impressions);
}
export function candidates(rows: Obj[], mode: string) {
  if (mode === 'issues') return rows.filter(anomaly);
  const valid = rows.filter((r) => !anomaly(r) && r.impressions > 0 && r.clicks != null);
  if (mode === 'rank')
    return valid
      .filter((r) => r.impressions >= 50 && r.position >= 4 && r.position <= 20)
      .sort((a, b) => b.impressions - a.impressions);
  if (mode === 'ctr')
    return valid
      .filter((r) => r.impressions >= 100 && r.clicks / r.impressions < 0.02)
      .sort((a, b) => b.impressions - a.impressions);
  if (mode === 'new') return valid.filter((r) => r.status === 'new').sort((a, b) => b.clicks - a.clicks);
  if (mode === 'decline')
    return valid
      .filter(
        (r) =>
          r.trend?.length === 3 &&
          r.trend.every(Number.isFinite) &&
          r.trend[0] >= 5 &&
          r.trend[0] > r.trend[1] &&
          r.trend[1] > r.trend[2] &&
          r.trend[2] <= r.trend[0] * 0.7,
      )
      .sort((a, b) => b.trend[0] - b.trend[2] - (a.trend[0] - a.trend[2]));
  return valid;
}
export function languageGroups(rows: Obj[]) {
  const groups = new Map<string, Obj[]>();
  for (const row of rows) {
    if (row.impressions == null) continue;
    const { locale, path } = localePath(row.text);
    const group = groups.get(path) || [];
    group.push({ ...row, locale });
    groups.set(path, group);
  }
  return Array.from(groups, ([text, items]) => {
    const valid = items.filter((r) => r.position > 0 && r.impressions > 0);
    const sum = (key: string) =>
      items.every((r) => r[key] != null) ? items.reduce((n, r) => n + r[key], 0) : null;
    const impressions = sum('impressions'),
      clicks = sum('clicks'),
      weight = valid.reduce((n, r) => n + r.impressions, 0);
    return {
      text,
      items,
      clicks,
      impressions,
      anomaly: items.some(anomaly),
      ctr: impressions && clicks != null ? (100 * clicks) / impressions : null,
      position: weight ? valid.reduce((n, r) => n + r.impressions * r.position, 0) / weight : null,
      locales: [...new Set(items.map((r) => r.locale))],
      prev_clicks: sum('prev_clicks'),
    };
  }).sort((a, b) => b.locales.length - a.locales.length || (b.clicks || 0) - (a.clicks || 0));
}
