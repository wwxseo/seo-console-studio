// Pure presentation rules shared by trend charts, filters, export and the inspector.
type Row = Record<string, any>;
export type RankPoint = [string, number | null, number, number];
const DAY = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const distance = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export function rankStart(end: string, months: number) {
  const d = new Date(Date.parse(end) + DAY);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return iso(+d);
}
export function rankURL(raw: string, site: string) {
  if (!/^(?:https?:\/\/|\/(?!\/))/i.test(raw.trim())) return '';
  try {
    const scoped = site.startsWith('sc-domain:');
    const base = new URL(scoped ? 'https://' + site.slice(10) + '/' : site);
    const u = new URL(raw.trim(), base);
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      raw.length > 2048 ||
      (scoped
        ? u.hostname !== base.hostname && !u.hostname.endsWith('.' + base.hostname)
        : u.origin !== base.origin || !u.pathname.startsWith(base.pathname))
    )
      return '';
    u.hash = '';
    return u.href;
  } catch {
    return '';
  }
}
export function rankBuckets(start: string, end: string, unit: string) {
  const groups: { start: string; end: string; key: string }[] = [];
  for (let ms = Date.parse(start); ms <= Date.parse(end); ms += DAY) {
    const s = iso(ms);
    const key =
      unit === 'month'
        ? s.slice(0, 7)
        : unit === 'week'
          ? iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY)
          : s;
    const last = groups.at(-1);
    if (last?.key === key) last.end = s;
    else groups.push({ start: s, end: s, key });
  }
  return groups;
}
export function bucketPoints(points: RankPoint[], groups: ReturnType<typeof rankBuckets>) {
  let i = 0;
  return groups.map(({ start, end }) => {
    let clicks = 0,
      impressions = 0,
      weight = 0,
      sum = 0;
    while (i < points.length && points[i][0] <= end) {
      const [date, rank, c, v] = points[i++];
      if (date < start) continue;
      clicks += c;
      impressions += v;
      if (rank != null && rank > 0) {
        weight += v;
        sum += rank * v;
      }
    }
    return { start, end, clicks, impressions, position: weight ? sum / weight : null };
  });
}
export function sampleLevel(n: number, days: number | null, window: number) {
  if (!n) return 'none';
  if (n < 10 || (days != null && days < Math.min(3, window))) return 'thin';
  if (n < 50 || (days != null && days < Math.min(7, window))) return 'low';
  return n < 200 || days == null ? 'fair' : 'high';
}
export function rankSignals(r: Row, target: string, span: number, compare: boolean, complete = true) {
  const level =
    r.observed_days == null && span > 28
      ? 'unknownSample'
      : sampleLevel(r.recent_impressions, r.observed_days, Math.min(28, span));
  const usable = complete && ['fair', 'high'].includes(level);
  const comparable =
    usable &&
    compare &&
    r.prev_impressions >= 50 &&
    r.position != null &&
    r.prev_position != null &&
    r.position_change != null;
  const changed = !!r.prev_page && !!r.page && r.prev_page !== r.page;
  const mismatch = !!target && !!r.page && target !== r.page;
  const pageState = !r.page
    ? 'unknown'
    : mismatch
      ? 'off'
      : target
        ? changed
          ? 'takeover'
          : 'on'
        : changed
          ? 'changed'
          : 'plain';
  const competing =
    !!r.pages?.[1] &&
    r.page_impressions >= 50 &&
    r.pages.filter((p: Row) => p.impressions >= r.page_impressions * 0.25).length >= 2;
  const flags: string[] = [];
  if (level === 'thin' || level === 'low') flags.push('weak');
  if (comparable) {
    if (r.prev_position > 10 && r.position <= 10) flags.push('entered');
    if (r.prev_position <= 10 && r.position > 10) flags.push('exited');
    if (r.position_change >= 3) flags.push('drop');
    if (r.position_change <= -3) flags.push('gain');
  }
  if (usable && r.impressions >= 100 && r.position > 10 && r.position <= 15) flags.push('near');
  if (usable && r.impressions >= 100 && r.position > 0 && r.position <= 10 && r.clicks === 0)
    flags.push('quiet');
  if (usable && mismatch) flags.push('mismatch');
  if (usable && competing) flags.push('competition');
  if (changed && complete) flags.push('switched');
  if (usable && span >= 21) {
    const series = bucketPoints(
      r.daily || [],
      [2, 1, 0].map((i) => ({
        key: String(i),
        start: iso(Date.parse(r.last_day) - (i * 7 + 6) * DAY),
        end: iso(Date.parse(r.last_day) - i * 7 * DAY),
      })),
    );
    const [a, b, c] = series.map((x) => x.position ?? 0);
    if (series.every((x) => x.impressions >= 10) && a > b && b > c && c > 0 && a - c >= 2)
      flags.push('rising');
  }
  return { ...r, target, level, flags, pageState, competing, comparable };
}
export function rankBand(r: Row, key: string, prev = false) {
  const n = r[prev ? 'prev_position' : 'position'];
  if (key === 'all') return true;
  if (key === 'empty') return !r[prev ? 'prev_impressions' : 'impressions'];
  if (!(n > 0)) return false;
  return key === 'three'
    ? n <= 3
    : key === 'ten'
      ? n <= 10
      : key === 'twenty'
        ? n > 10 && n <= 20
        : key === 'fifty'
          ? n > 20 && n <= 50
          : false;
}
