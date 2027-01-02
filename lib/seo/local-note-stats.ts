import { dateAt, needDB, type Item } from './store';
import { readDays, readWindow, summarize, comparePct } from './warehouse';
import { kind, horizons, family, localeOf, shift } from './review-model';

const dayCount = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / 86400000);
function period(start: string, end: string, rows: Item[]) {
  const list = rows.filter(
    (x) => x.date >= start && x.date <= end && Number.isFinite(x.clicks) && Number.isFinite(x.impressions),
  );
  if (new Set(list.map((x) => x.date)).size !== dayCount(start, end) + 1) return null;
  const s = summarize(list);
  return {
    start,
    end,
    ...s,
    ctr: s.impressions ? +s.ctr.toFixed(2) : null,
    position: s.position == null ? null : +s.position.toFixed(1),
  };
}
export function compareNote(date: string, rows: Item[], n: number) {
  if (!(n > 0)) return null;
  const b = period(shift(date, -n), shift(date, -1), rows),
    a = period(shift(date, 1), shift(date, n), rows);
  if (!a || !b) return null;
  const pct = (v: number, p: number) => {
    const d = comparePct(v, p);
    return d == null ? null : +d.toFixed(1);
  };
  return {
    before: b,
    after: a,
    click_change_pct: pct(a.clicks, b.clicks),
    impression_change_pct: pct(a.impressions, b.impressions),
    position_change: a.position == null || b.position == null ? null : +(a.position - b.position).toFixed(1),
  };
}
// Only the journal response needs a sparkline. Do not enlarge saved review snapshots.
function rollingClicks(m: Item, rows: Item[]) {
  const { before, after } = m;
  const daily = new Map<string, number>();
  for (const r of rows) {
    if (!Number.isFinite(r.clicks) || !Number.isFinite(r.impressions)) continue;
    if ((r.date >= before.start && r.date <= before.end) || (r.date >= after.start && r.date <= after.end))
      daily.set(r.date, (daily.get(r.date) ?? 0) + r.clicks);
  }
  // Slide one observation at a time, skipping the edit date just like compareNote.
  const days = [...daily.keys()].sort();
  const width = dayCount(before.start, before.end) + 1;
  if (days.length !== 2 * width) return;
  const values = [before.clicks];
  for (let i = 0; i < width; i++) {
    values.push(values[i] - daily.get(days[i])! + daily.get(days[i + width])!);
  }
  return { start: before.start, end: after.end, values };
}
export function observe(note: Item, rows: Item[], through: string, review = false, failed = false) {
  const d = note.date;
  const age = dayCount(d, through);
  const n = through ? Math.min(28, age) : 0;
  note.before_after = compareNote(d, rows, n);
  if (!review) return;
  note.observedThrough = through || null;
  const recent = rows
    .filter((x) => x.date > d && x.date <= shift(d, 90))
    .sort((a, b) => a.date.localeCompare(b.date));
  note.firstImpression = recent.find((x) => x.impressions > 0)?.date || null;
  note.firstClick = recent.find((x) => x.clicks > 0)?.date || null;
  const diff = dayCount(d, dateAt());
  note.stages = {};
  note.gaps = {};
  for (const h of horizons) {
    if (h > diff) break;
    const m = compareNote(d, rows, h);
    if (m) note.stages[h] = m;
    else if (failed) note.gaps[h] = '归档读取失败';
    else if (age < h && diff - h <= 3) note.gaps[h] = '等待数据更新';
    else if (!through || age < h) note.gaps[h] = '后期归档缺失';
    else if (!period(shift(d, -h), shift(d, -1), rows)) note.gaps[h] = '基线不完整';
    else note.gaps[h] = '后期记录不完整';
  }
  const latest = note.stages[Math.max(0, ...Object.keys(note.stages).map(Number))] ?? note.before_after;
  note.clickTrend = latest ? rollingClicks(latest, rows) : undefined;
  note.statsIssue = note.before_after
    ? ''
    : failed
      ? '部分归档读取失败，可重试'
      : diff < 3 && (!through || age < 1)
        ? ''
        : !through || age < 1
          ? '缺少变更后归档'
          : !period(shift(d, -n), shift(d, -1), rows)
            ? '缺少基线记录，未补零'
            : '缺少变更后的逐日记录，未补零';
  if (!note.baseline) note.baseline = period(shift(d, -28), shift(d, -1), rows);
}
function control(note: Item, pool: Map<string, Item[]>, blocked: Map<string, string[]>, allDates: string[]) {
  if (note.page_urls?.length !== 1 || !note.stages[28] || !note.stages[28].before.clicks) return;
  const m = note.stages[28],
    low = m.before.start,
    high = m.after.end;
  if (allDates.some((d) => d >= low && d <= high)) return;
  const f = family(note.page_urls[0]),
    base = m.before.clicks;
  let best = Infinity;
  for (const [url, rows] of pool) {
    if (
      family(url) !== f ||
      url === note.page_urls[0] ||
      blocked.get(url)?.some((d) => d >= low && d <= high)
    )
      continue;
    const other = compareNote(note.date, rows, 28);
    if (!other || other.click_change_pct == null) continue;
    const gap = Math.abs(other.before.clicks / base - 1);
    if (gap <= 0.3 && gap < best) {
      best = gap;
      note.control = {
        url,
        change: other.click_change_pct,
        delta: +(m.click_change_pct - other.click_change_pct).toFixed(1),
      };
    }
  }
}
// Return only per-page differences for the journal. Cached review checkpoints
// stay unchanged, and an incomplete page is never counted as zero traffic.
export function pageChanges(note: Item, urls: string[], rows: Map<string, Item[]>) {
  const output: Item = {};
  for (const [h, m] of Object.entries(note.stages || {}) as [string, Item][]) {
    const deltas = urls.map((url) => {
      const x = compareNote(note.date, rows.get(url) || [], +h);
      return x && x.before.clicks > 0 ? x.after.clicks - x.before.clicks : null;
    });
    output[h] = { start: m.before.start, end: m.after.end, before: m.before.clicks,
      after: m.after.clicks, deltas };
  }
  return output;
}
// Each complete time slice is decoded once. Keep only target URLs and a bounded
// sample for optional reference pages. An absent observation is never zero.
export async function addNoteStats(env: Cloudflare.Env, id: string, notes: Item[], review = false) {
  if (!env.DB) return;
  for (const site of new Set<string>(notes.map((n) => n.site_url))) {
    const group = notes.filter((n) => n.site_url === site && Number.isFinite(Date.parse(n.date)));
    if (!group.length) continue;
    const dates = group.map((n) => n.date).sort(),
      radius = review ? 90 : 28;
    const start = dateAt(-radius, dates[0]),
      end = [dateAt(radius, dates.at(-1)), dateAt(-2)].sort()[0];
    const general = group.filter((n) => n.scope !== 'specific');
    if (general.length) {
      const days = await readDays(env, id, { site, channel: 'web', dataset: 'performance', start, end });
      for (const n of general) observe(n, days, days.at(-1)?.date || '', review);
    }
    const scoped = group.filter((n) => n.scope === 'specific' && n.page_urls?.length);
    if (!scoped.length) continue;
    const blocked = new Map<string, string[]>();
    for (const n of scoped)
      for (const url of n.page_urls) blocked.set(url, [...(blocked.get(url) || []), n.date]);
    const candidates = (
      await needDB(env)
        .prepare(
          "SELECT start,end,collected FROM search_windows WHERE owner=? AND site=? AND dataset='pageDays' AND channel='web' AND part=0 AND clipped=0 AND end>=? AND start<=? ORDER BY collected DESC LIMIT 1200",
        )
        .bind(id, site, start, end)
        .all<{ start: string; end: string; collected: number }>()
    ).results;
    const seen = new Set<string>(),
      rows = new Map<string, Item[]>(),
      pool = new Map<string, Item[]>();
    let failed = false,
      through = '',
      reads = 0;
    const areas = new Set(Array.from(blocked.keys(), family));
    for (const slice of candidates) {
      const low = slice.start < start ? start : slice.start,
        high = slice.end > end ? end : slice.end;
      const todo: string[] = [];
      for (let d = low; d <= high; d = shift(d, 1)) if (!seen.has(d)) todo.push(d);
      if (!todo.length) continue;
      if (++reads > 90) {
        failed = true;
        break;
      }
      try {
        const snap = await readWindow(env, id, {
          site,
          dataset: 'pageDays',
          channel: 'web',
          start: slice.start,
          end: slice.end,
        });
        if (!snap || snap.clipped || !Array.isArray(snap.data.rows)) {
          failed = true;
          continue;
        }
        for (const r of snap.data.rows) {
          if (!r.date || r.date < low || r.date > high || seen.has(r.date) || !r.page) continue;
          if (r.date > through) through = r.date;
          const target = blocked.has(r.page) ? rows : pool;
          if (
            target === pool &&
            (!review || (!pool.has(r.page) && (pool.size >= 160 || !areas.has(family(r.page)))))
          )
            continue;
          if (!target.has(r.page)) target.set(r.page, []);
          target.get(r.page)!.push(r);
        }
        for (const d of todo) seen.add(d);
      } catch {
        failed = true;
      }
    }
    for (const note of scoped) {
      const urls = Array.from(new Set<string>(note.page_urls)),
        list = urls.flatMap((u) => rows.get(u) || []);
      observe(note, list, through, review, failed);
      if (review) {
        if (urls.length > 1) note.pageChanges = pageChanges(note, urls, rows);
        control(
          note,
          pool,
          blocked,
          general.filter(x=>(x.review?.kind||kind(x.title))!=='访客追踪').map((x) => x.date),
        );
        const langs = new Map<string, Item[]>();
        for (const url of urls) {
          const l = localeOf(url);
          langs.set(l, (langs.get(l) || []).concat(rows.get(url) || []));
        }
        if (langs.size > 1)
          note.languages = Array.from(langs, ([language, x]) => ({
            language,
            change: compareNote(note.date, x, 28)?.click_change_pct ?? null,
          }));
      }
    }
  }
}
