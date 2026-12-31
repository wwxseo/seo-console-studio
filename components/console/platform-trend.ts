import type { Obj } from './data';

const DAY = 86400000;
const localDay = (at: number) => new Date(at + 8 * 3600000).toISOString().slice(0, 10);

// Operations are snapshots. Retries replace the earlier counters for that day.
export function cloudCalendar(d: Obj, now = Date.now()) {
  const dates = new Map<string, Obj>();
  for (let i = 29; i >= 0; i--) {
    const date = localDay(now - i * DAY);
    dates.set(date, { date });
  }
  for (const r of d.samples || []) {
    const cell = dates.get(r.day);
    if (cell && r.bytes > 0) cell.mib = r.bytes / 1048576;
  }
  for (const op of d.operations || []) {
    if (!Number.isFinite(op.at)) continue;
    const cell = dates.get(localDay(op.at));
    if (!cell) continue;
    cell.runs = (cell.runs ?? 0) + 1;
    cell.failures = (cell.failures ?? 0) + (op.ok ? 0 : 1);
    if (op.kind === 'backup' && op.ok && Number.isFinite(op.changed))
      cell.changes = (cell.changes ?? 0) + op.changed;
    if (['daily', 'retry'].includes(op.kind) && (op.ok || op.reason === 'collect')
      && op.at > (cell.at ?? 0)) {
      Object.assign(cell, { at: op.at, complete: op.complete, failed: op.failed, warnings: op.warnings });
    }
  }
  const c = d.current;
  const current = c && dates.get(c.day);
  if (current && c.total > 0) Object.assign(current, { complete: c.complete, failed: c.failed, warnings: c.warnings });
  const days = [...dates.values()];
  const start = days.findIndex(r => r.runs != null || r.mib != null || r.complete != null);
  return start < 0 ? [] : days.slice(start);
}

export const statusKey = (status: number) =>
  status >= 500 ? 'error' : status >= 400 ? 'clientError' : status >= 300 ? 'redirect' : 'ok';

// Keep HTTP 4xx counts separate from the chart's "missing" marker.
export function crawlerSummary(rows: Obj[]) {
  const channels = { ok: 0, redirect: 0, clientError: 0, error: 0 };
  const paths = new Set<string>();
  let visits = 0;
  for (const row of rows) {
    const n = Number(row.visits) || 0;
    visits += n;
    channels[statusKey(row.status)] += n;
    paths.add(row.path);
  }
  return { ...channels, visits, urls: paths.size };
}

export function crawlerCalendar(rows: Obj[], end: string, days: number, missing: string[], status: string) {
  const byDate = new Map<string, Obj[]>();
  for (const row of rows) {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date)!.push(row);
  }
  return Array.from({ length: days }, (_, i): Obj => {
    const date = new Date(Date.parse(end) + (i + 1 - days) * DAY).toISOString().slice(0, 10);
    if (missing.includes(date)) return { date, missing: true };
    const subset = byDate.get(date) || [];
    const all = crawlerSummary(subset);
    const filtered = status === 'all' ? all : crawlerSummary(subset.filter(x => statusKey(x.status) === status));
    return { date, ...all, visits: filtered.visits, urls: filtered.urls,
      filtered4xx: filtered.clientError, filtered5xx: filtered.error };
  });
}
