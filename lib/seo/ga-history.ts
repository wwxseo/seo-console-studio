import { addMetrics, rates } from './ga-model';
import { encrypt, decrypt } from './accounts';
import { boundSecret } from './connections';
import { dataset, interactive, dimensions } from './ga-client';
import { Issue } from './provider';
import { dateAt, read, put, siteArg, type Item } from './store';
import { validateRange } from './warehouse';
import { toBase64, bytesOf } from './seal';
type Env = Cloudflare.Env;
export const detailViews = [
  ...Object.keys(dimensions).filter((k) => !['totals', 'overview'].includes(k)),
  'funnel',
  'realtime',
];
type Snapshot = { rows: Item[]; at: number };
type Month = Record<string, Snapshot>;
async function context(env: Env, user: string, site: string, view: string) {
  if (!detailViews.includes(view)) throw new Issue(400, '未知归档维度');
  const c = await boundSecret(env, user, site, 'ga4');
  if (!c) throw new Issue(409, '请先连接 Google Analytics');
  return c;
}
function dates(start: string, end: string) {
  const days: string[] = [];
  for (let d = start; d <= end; d = dateAt(1, d)) days.push(d);
  return days;
}
async function month(env: Env, user: string, site: string, c: Item, view: string, m: string) {
  const key = '@ga-detail:v1:' + c.property + ':' + view + ':' + m + ':' + site;
  const old = await read(env, user, key, '');
  let days: Month = {};
  if (old.value) {
    const compressed = bytesOf(await decrypt(env, user, key, old.value));
    days = (await new Response(
      new Response(compressed).body!.pipeThrough(new DecompressionStream('gzip')),
    ).json()) as Month;
  }
  return {
    days,
    save: async () => {
      const stream = new Response(JSON.stringify(days)).body!.pipeThrough(new CompressionStream('gzip'));
      const packed = toBase64(new Uint8Array(await new Response(stream).arrayBuffer()));
      await put(env, user, key, await encrypt(env, user, key, packed), old.updated);
    },
  };
}
export async function collectDetail(
  env: Env,
  user: string,
  site: string,
  view: string,
  from?: string,
  to?: string,
) {
  const c = await context(env, user, site, view);
  const live = view === 'realtime';
  const end = live ? dateAt() : to || dateAt(-1);
  const first = live ? end : from || dateAt(-7);
  validateRange(first, end, 31);
  if (from && live) throw new Issue(400, '实时数据不支持历史补采');
  const start = first < c.first ? c.first : first;
  const list = dates(start, end);
  let count = 0,
    kept = 0;
  for (const m of new Set(list.map((d) => d.slice(0, 7)))) {
    const store = await month(env, user, site, c, view, m);
    const part = list.filter((d) => d.startsWith(m));
    const pending = part.filter((d) => !(from || live) || !store.days[d]);
    if (!pending.length) continue;
    let changed = false;
    function replace(d: string, rows: Item[], limited: boolean) {
      if (limited || (!rows.length && store.days[d]?.rows.length)) {
        kept++;
        return;
      }
      store.days[d] = { at: Date.now(), rows };
      count += rows.length;
      changed = true;
    }
    if (view === 'funnel' || live) {
      for (let i = 0; i < pending.length; i += 3) {
        await Promise.all(
          pending.slice(i, i + 3).map(async (d) => {
            const x = await interactive(c, view, d, d, 'form');
            replace(
              d,
              x.rows.map((r) => ({ ...r, date: d })),
              x.limited,
            );
          }),
        );
      }
    } else {
      const x = await dataset(c, view, pending[0], pending[pending.length - 1], true);
      if (x.rows.some((r) => !r.date || !part.includes(r.date))) throw new Issue(502, '日期异常');
      for (const d of pending)
        replace(
          d,
          x.rows.filter((r) => r.date === d),
          x.limited,
        );
    }
    if (changed) await store.save();
  }
  return { count, state: kept ? 'partial' : 'ok', kept };
}
export async function detailRead(env: Env, user: string, b: Item, mcp = false) {
  const view = b.detail,
    site = siteArg(b.site_url),
    c = await context(env, user, site, view);
  const end = b.end_date || dateAt(view === 'realtime' ? 0 : -1),
    start = b.start_date || dateAt(-27, end);
  validateRange(start, end);
  const list = dates(start, end);
  const offset = b.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Issue(400, '分页位置无效');
  const rows: Item[] = [],
    missing: string[] = [];
  let count = 0,
    empty = 0;
  const limit = mcp ? 500 : 3000;
  for (const m of new Set(list.map((d) => d.slice(0, 7)))) {
    const { days } = await month(env, user, site, c, view, m);
    for (const d of list.filter((d) => d.startsWith(m))) {
      const x = days[d];
      if (!x) {
        missing.push(d);
        continue;
      }
      if (!x.rows.length) empty++;
      if (!b.summary && rows.length < limit && count + x.rows.length > offset) {
        const from = Math.max(0, offset - count);
        for (const r of x.rows.slice(from, from + limit - rows.length))
          rows.push(view === 'realtime' ? { ...r, captured: new Date(x.at).toISOString() } : r);
      }
      count += x.rows.length;
    }
  }
  return {
    first: c.first,
    zone: c.zone,
    property: c.property,
    start,
    end,
    view,
    rows,
    count,
    empty,
    missing,
    covered: list.length - missing.length,
    limited: offset + rows.length < count,
  };
}
export async function backfillDetail(env: Env, user: string, b: Item) {
  if (b.confirmed !== true) throw new Issue(403, '请确认补采');
  validateRange(b.start_date, b.end_date, b.detail === 'funnel' ? 7 : 31);
  if (b.end_date >= dateAt()) throw new Issue(400, '只可补采至昨日');
  return collectDetail(env, user, siteArg(b.site_url), b.detail, b.start_date, b.end_date);
}

// Read each compressed month once, independent of the public detail pagination limit.
export async function* organicArchive(env: Env, user: string, site: string, start: string, end: string) {
  const c = await context(env, user, site, 'seo');
  const list = dates(start, end);
  for (const m of new Set(list.map((d) => d.slice(0, 7)))) {
    const { days } = await month(env, user, site, c, 'seo', m);
    for (const date of list.filter((d) => d.startsWith(m)))
      if (days[date]) yield { date, zone: c.zone, rows: days[date].rows };
  }
}

// Stream one compressed month at a time, never use the paged detail export for totals.
export async function aggregateDetail(
  env: Env,
  user: string,
  site: string,
  view: string,
  start: string,
  end: string,
) {
  const c = await context(env, user, site, view),
    list = dates(start, end),
    grouped = new Map<string, Item>(),
    missing: string[] = [];
  for (const m of new Set(list.map((d) => d.slice(0, 7)))) {
    const { days } = await month(env, user, site, c, view, m);
    for (const d of list.filter((x) => x.startsWith(m))) {
      if (!days[d]) {
        missing.push(d);
        continue;
      }
      for (const row of days[d].rows) {
        const name = row.name;
        const result = grouped.get(name) ?? { name, [dimensions[view]]: name };
        if (start === end)
          Object.assign(result, {
            activeUsers: row.activeUsers,
            totalUsers: row.totalUsers,
            newUsers: row.newUsers,
            sessionKeyEventRate: row.sessionKeyEventRate,
          });
        else Object.assign(result, { activeUsers: null, totalUsers: null, newUsers: null });
        grouped.set(name, addMetrics(result, row));
      }
    }
  }
  const rows = Array.from(grouped.values(), (r) =>
    rates({
      ...r,
      ...(start !== end
        ? { sessionKeyEventRate: r.sessions > 0 && r.keyEvents != null ? r.keyEvents / r.sessions : null }
        : {}),
    }),
  );
  return { rows, missing, covered: list.length - missing.length, limited: missing.length > 0 };
}
