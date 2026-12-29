import type { Obj } from './data';

// GSC country totals include the entire period. Computing a percentage against
// the first screen would inflate every row and would hide markets with zero clicks.
export function mergeCountries(current: Obj[], prior: Obj[], summary: Obj[] = []) {
  const key = (x: Obj) => String(x.country || '').toLowerCase();
  const previous = new Map(prior.map((row) => [key(row), row]));
  const leaders = new Map(summary.map((row) => [key(row), row]));
  const total = current.reduce((n, r) => n + (Number(r.clicks) || 0), 0);
  const valid = (n: any) => n != null && Number.isFinite(+n);
  return current.map((r): Obj => {
    const country = key(r),
      before = previous.get(country),
      leader = leaders.get(country);
    return {
      country,
      clicks: r.clicks,
      prev_clicks: before?.clicks ?? 0,
      click_share: total ? (100 * r.clicks) / total : 0,
      impressions: r.impressions,
      prev_impressions: before?.impressions ?? 0,
      ctr: r.ctr,
      position: r.position,
      position_change:
        valid(r.position) && valid(before?.position)
          ? Number((r.position - before!.position).toFixed(1))
          : null,
      ...(leader && leader.clicks === r.clicks && leader.impressions === r.impressions ? leader : {}),
    };
  });
}

export function periodLabel(start: string, end: string, lang = 'zh') {
  if (!start || !end) return '';
  const [y, m, d] = start.split('-'),
    [ay, am, ad] = end.split('-');
  if (lang === 'en') return start + ' – ' + end;
  return (
    y +
    '年' +
    Number(m) +
    '月' +
    Number(d) +
    '日 – ' +
    (y === ay ? '' : ay + '年') +
    (y === ay && m === am ? '' : Number(am) + '月') +
    Number(ad) +
    '日'
  );
}

export function countryDetailsArgs(site: string, type: string, period: Obj) {
  return {
    site_url: site,
    search_type: type,
    dimensions: ['country'],
    start_date: period.start,
    end_date: period.end,
    row_limit: 500,
  };
}

export function languageCalendar(days: Obj[], batches: Obj[][]) {
  const dict = new Map(days.map((d) => [d.date, { date: d.date } as Obj]));
  for (const rows of batches) {
    for (const r of rows) {
      const target = dict.get(r.date);
      if (!target || !r.group_name || !(r.impressions || r.clicks)) continue;
      const old = Object.hasOwn(target, r.group_name) ? target[r.group_name] : null;
      Object.defineProperty(target, r.group_name, {
        configurable: true,
        enumerable: true,
        value: {
          clicks: (old?.clicks || 0) + (r.clicks || 0),
          impressions: (old?.impressions || 0) + (r.impressions || 0),
        },
      });
    }
  }
  return [...dict.values()];
}
