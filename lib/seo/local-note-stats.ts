import { dateAt, needDB, type Item } from './store';
import { readDays, readWindow, summarize, comparePct } from './warehouse';

// An annotation is compared only with observations from the same scope.
// A missing day is not a day with zero clicks. Ignore the day of the change.
function compareNote(date: string, rows: Item[]) {
  const last = rows.reduce<string>((d, r) => (r.date > d ? r.date : d), '');
  const n = Math.min(28, Math.floor((Date.parse(last) - Date.parse(date)) / 86400000));
  if (!(n > 0)) return null;
  const aggregate = (start: string, end: string) => {
    const observed = rows.filter((r) => r.date >= start && r.date <= end);
    if (new Set(observed.map((r) => r.date)).size !== n) return null;
    const s = summarize(observed);
    return {
      start,
      end,
      ...s,
      ctr: s.impressions ? +s.ctr.toFixed(2) : null,
      position: s.position == null ? null : +s.position.toFixed(1),
    };
  };
  const b = aggregate(dateAt(-n, date), dateAt(-1, date));
  const a = aggregate(dateAt(1, date), dateAt(n, date));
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

export async function addNoteStats(env: Cloudflare.Env, id: string, notes: Item[]) {
  if (!env.DB) return;
  for (const site of new Set<string>(notes.map((n) => n.site_url))) {
    const group = notes.filter((n) => n.site_url === site && Number.isFinite(Date.parse(n.date)));
    if (!group.length) continue;
    const dates = group.map((n) => n.date).sort();
    const start = dateAt(-28, dates[0]),
      end = dateAt(28, dates.at(-1));
    const general = group.filter((n) => n.scope !== 'specific');
    if (general.length) {
      const days = await readDays(env, id, { site, channel: 'web', dataset: 'performance', start, end });
      for (const note of general) note.before_after = compareNote(note.date, days);
    }
    const scoped = group.filter((n) => n.scope === 'specific' && n.page_urls?.length);
    if (!scoped.length) continue;
    const pages = new Set<string>(scoped.flatMap((n) => n.page_urls));
    const windows = (
      await needDB(env)
        .prepare(
          "SELECT start,end FROM search_windows WHERE owner=? AND site=? AND dataset='pageDays' AND channel='web' AND part=0 AND clipped=0 AND end>=? AND start<=? ORDER BY collected DESC LIMIT 18",
        )
        .bind(id, site, start, end)
        .all<{ start: string; end: string }>()
    ).results;
    const seen = new Set<string>(),
      selected: Item[] = [];
    for (const range of windows) {
      const value = await readWindow(env, id, { site, dataset: 'pageDays', channel: 'web', ...range });
      if (!value || value.clipped || !Array.isArray(value.data.rows)) continue;
      for (const row of value.data.rows) {
        if (row.date < start || row.date > end || seen.has(row.date) || !pages.has(row.page)) continue;
        selected.push(row);
      }
      // A newer full window wins even if a page is absent from it.
      for (let d = range.start; d <= range.end; d = dateAt(1, d)) seen.add(d);
    }
    for (const note of scoped) {
      const urls = new Set(note.page_urls);
      note.before_after = compareNote(
        note.date,
        selected.filter((r) => urls.has(r.page)),
      );
    }
  }
}
