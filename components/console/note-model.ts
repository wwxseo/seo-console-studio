import type { Obj } from './data';
export function noteStatus(n: Obj) {
  const data = n.before_after;
  if (!data?.after || !data.before) return '数据积累中';
  if (Math.max(data.after.clicks, data.before.clicks) < 30) return '样本偏小';
  if (data.click_change_pct == null) return '无明显变化';
  return data.click_change_pct >= 10 ? '可能受益' : data.click_change_pct <= -10 ? '可能受损' : '无明显变化';
}
export function visibleNotes(all: Obj[], term: string, due: Set<number>) {
  const needle = term.trim().toLowerCase();
  return all
    .filter(
      (note) =>
        !needle ||
        [note.title, note.description, ...(note.page_urls || [])].some((s) =>
          s?.toLowerCase().includes(needle),
        ),
    )
    .sort((a, b) => Number(due.has(b.id)) - Number(due.has(a.id)));
}
export function noteClicks(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return n >= 1e6 ? Math.round(n / 1e6) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n);
}
export function noteStats(data: Obj) {
  const { before, after } = data;
  return ['clicks', 'impressions', 'ctr', 'position'].map((metric, i) => {
    const now = after[metric],
      pre = before[metric];
    const raw = i === 0 ? data.click_change_pct : i === 1 ? data.impression_change_pct : null;
    const diff = raw ?? (pre > 0 && now != null ? ((now - pre) * 100) / pre : null);
    return { metric, pre, now, delta: diff == null ? null : diff * (metric === 'position' ? -1 : 1) };
  });
}
export function combineNoteDays(batches: Obj[]) {
  const days = new Map<string, number>();
  for (const batch of batches)
    for (const r of batch.rows || []) {
      if (r.date) days.set(r.date, (days.get(r.date) || 0) + (r.clicks || 0));
    }
  return Array.from(days, ([date, clicks]) => ({ date, clicks })).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
