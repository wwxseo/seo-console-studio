import { type Item, dateAt, localDate, needDB } from './store';
import { Issue } from './provider';
import { decrypt, encrypt } from './accounts';
import { toBase64, bytesOf } from './seal';

export const sources = ['google', 'bing', 'yandex', 'bridge', 'import'] as const;
export type Source = (typeof sources)[number];
export const dimensions: Record<string, string[]> = {
  performance: ['date'],
  terms: ['query'],
  pages: ['page'],
  countries: ['country'],
  devices: ['device'],
  appearances: ['searchAppearance'],
  paths: ['query', 'page'],
  breakdown: ['query', 'page', 'device', 'country'],
  surfaces: ['page', 'device', 'country'],
  termDays: ['query', 'date'],
  pageDays: ['page', 'date'],
  markets: ['country', 'page'],
};
export const platformNames: Record<string, string> = {
  bingSearch: 'get_bing_search',
  bingCrawl: 'get_bing_crawl',
  yandexIndex: 'get_yandex_indexing',
  yandexLinks: 'get_yandex_links',
  yandexHealth: 'get_yandex_diagnostics',
  yandexSearch: 'yandex_search',
};
export type Slice = { site: string; dataset: string; channel: string; start: string; end: string };
export type WindowRecord = Slice & {
  source: Source;
  collected: number;
  row_count: number;
  clipped: number;
  parts: number;
};
export function span(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
}
export function validateRange(start: string, end: string, max = 480) {
  const days = span(localDate(start), localDate(end));
  if (days < 1 || days > max || end > dateAt(0) || start < '2000-01-01')
    throw new Issue(400, '请选择有效的历史日期，单次最多 ' + max + ' 天。');
  return days;
}
export function validateSlice(s: Slice) {
  validateRange(s.start, s.end);
  if (!Object.hasOwn(dimensions, s.dataset) && !Object.hasOwn(platformNames, s.dataset))
    throw new Issue(400, '无效的数据类型。');
  if (
    !['web', 'image', 'video', 'news', 'discover', 'genai'].includes(s.channel) ||
    (!Object.hasOwn(dimensions, s.dataset) && s.channel !== 'web')
  )
    throw new Issue(400, '不支持此搜索类型。');
}
const num = (x: any, integer = false) => {
  if (x === null || x === undefined) return null;
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || (integer && !Number.isSafeInteger(x)))
    throw new Issue(422, '来源包含无效指标，未更新已有数据。');
  return x;
};
export type DayPoint = {
  date: string;
  clicks: number | null;
  impressions: number | null;
  position: number | null;
  [k: string]: any;
};
export function dayRows(rows: Item[], window: Slice) {
  const unique = new Map<string, DayPoint>();
  for (const row of rows) {
    const date = localDate(row.date);
    if (date < window.start || date > window.end) continue;
    const clicks = num(row.clicks, true),
      impressions = num(row.impressions, true),
      position = num(row.position);
    const fields: Item = {};
    for (const [k, v] of Object.entries(row))
      if (
        !['date', 'position', 'clicks', 'impressions', 'ctr', 'keys', 'source', 'collected'].includes(k) &&
        /^[a-zA-Z][a-zA-Z_0-9]{0,55}$/.test(k) &&
        typeof v === 'number' &&
        Number.isFinite(v)
      )
        fields[k] = v;
    if (window.dataset==='bingSearch' && row.position_impressions>0 && clicks==null && impressions==null) continue;
    if (
      ['performance', 'bingSearch', 'yandexSearch'].includes(window.dataset) &&
      (clicks == null || impressions == null)
    )
      throw new Issue(422, '缺少点击或展示数据。');
    if (clicks == null && impressions == null && !Object.keys(fields).length) continue;
    const point = { date, clicks, impressions, position, ...fields };
    if (unique.has(date) && JSON.stringify(point) !== JSON.stringify(unique.get(date)))
      throw new Issue(422, '同一天出现冲突的统计数据，未更新。');
    unique.set(date, point);
  }
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
}
const key = (owner: string, s: Slice) => [owner, s.site, s.dataset, s.channel];
const args = (owner: string, s: Slice) => [...key(owner, s), s.start, s.end];
const sealedKey = (s: Slice, t: number, i: number) =>
  JSON.stringify(['history', s.site, s.dataset, s.channel, s.start, s.end, t, i]);
const rowsFor = (d: D1Database, owner: string, s: Slice, rows: DayPoint[], source: Source, when: number) => {
  const tasks: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const values = rows
      .slice(i, i + 100)
      .map(({ date, clicks, impressions, position, ...extra }) => [
        date,
        clicks,
        impressions,
        position,
        JSON.stringify(extra),
      ]);
    tasks.push(
      d
        .prepare(
          'INSERT INTO search_days(owner,site,dataset,channel,source,collected,day,clicks,impressions,position,extra) ' +
            "SELECT ?,?,?,?,?,?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]') FROM json_each(?) WHERE 1 " +
            'ON CONFLICT(owner,site,dataset,channel,day) DO UPDATE SET source=excluded.source,collected=excluded.collected,clicks=excluded.clicks,impressions=excluded.impressions,position=excluded.position,extra=excluded.extra ' +
            "WHERE search_days.collected<=excluded.collected AND (search_days.source IN ('bridge','import') OR excluded.source NOT IN ('bridge','import')) AND (search_days.source='import' OR excluded.source!='import')",
        )
        .bind(...key(owner, s), source, when, JSON.stringify(values)),
    );
  }
  return tasks;
};

const sql = 'owner=? AND site=? AND dataset=? AND channel=?';
const windowsSQL = sql + ' AND start=? AND end=?';
export async function readDays(env: Cloudflare.Env, owner: string, s: Slice) {
  const result = await needDB(env)
    .prepare(
      'SELECT day,clicks,impressions,position,extra,source,collected FROM search_days WHERE ' +
        sql +
        ' AND day BETWEEN ? AND ? ORDER BY day LIMIT 5000',
    )
    .bind(...args(owner, s))
    .all<Item>();
  return result.results.map(
    ({ day, clicks, impressions, position, extra, source, collected }) =>
      ({
        date: day,
        clicks,
        impressions,
        position,
        ctr: impressions ? (100 * clicks) / impressions : clicks == null ? null : 0,
        ...JSON.parse(extra),
        source,
        collected,
      }) as DayPoint,
  );
}
export async function packedWindow(env: Cloudflare.Env, owner: string, s: Slice) {
  const chunks = (
    await needDB(env)
      .prepare(
        'SELECT payload,part,parts,source,collected,row_count,clipped FROM search_windows WHERE ' +
          windowsSQL +
          ' ORDER BY part',
      )
      .bind(...args(owner, s))
      .all<Item>()
  ).results;
  if (!chunks?.length) return null;
  const meta = chunks[0];
  if (
    chunks.length !== meta.parts ||
    chunks.some((c, i) => c.part !== i || c.collected !== meta.collected || c.parts !== meta.parts)
  )
    throw new Issue(409, '历史文件不完整，请重新采集。');
  const decoded = await Promise.all(
    chunks.map((c, i) => decrypt(env, owner, sealedKey(s, c.collected, i), c.payload)),
  );
  return {
    source: meta.source as Source,
    collected: Number(meta.collected),
    clipped: !!meta.clipped,
    count: Number(meta.row_count),
    parts: decoded as string[],
  };
}
export async function readWindow(env: Cloudflare.Env, owner: string, s: Slice) {
  const meta = await packedWindow(env, owner, s);
  if (!meta) return null;
  const blob = new Blob(meta.parts.map((x) => bytesOf(x)));
  const data = (await new Response(
    blob.stream().pipeThrough(new DecompressionStream('gzip') as any),
  ).json()) as Item;
  return {
    source: meta.source as Source,
    collected: meta.collected as number,
    clipped: !!meta.clipped,
    count: meta.count,
    data,
  };
}
export async function historyStatus(env: Cloudflare.Env, owner: string, site: string, all = false) {
  const db = needDB(env);
  const [days, windows, runs] = await db.batch([
    db
      .prepare(
        'SELECT dataset,channel,source,min(day) AS first,max(day) AS last,count(*) AS days,max(collected) AS collected FROM search_days WHERE owner=? AND site=? GROUP BY dataset,channel,source ORDER BY dataset,channel,source',
      )
      .bind(owner, site),
    db
      .prepare(
        'SELECT dataset,channel,start,end,source,collected,row_count,clipped FROM search_windows WHERE owner=? AND site=? AND part=0 ORDER BY collected DESC,dataset,start,end,channel' +
          (all ? '' : ' LIMIT 240'),
      )
      .bind(owner, site),
    db
      .prepare(
        'SELECT dataset,channel,start,end,source,state,detail,row_count,started,finished FROM search_runs WHERE owner=? AND site=? ORDER BY started DESC LIMIT 40',
      )
      .bind(owner, site),
  ]);
  return { days: days.results, windows: windows.results, runs: runs.results };
}
export function runLog(
  env: Cloudflare.Env,
  owner: string,
  s: Slice,
  source: Source,
  start: number,
  state: string,
  count: number,
  detail: string,
) {
  return needDB(env)
    .prepare(
      'INSERT INTO search_runs(owner,site,started,id,dataset,channel,start,end,source,state,row_count,detail,finished) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    )
    .bind(
      owner,
      s.site,
      start,
      crypto.randomUUID(),
      s.dataset,
      s.channel,
      s.start,
      s.end,
      source,
      state,
      count,
      detail.slice(0, 190),
      Date.now(),
    );
}
export async function saveResult(
  env: Cloudflare.Env,
  owner: string,
  s: Slice,
  source: Source,
  started: number,
  rows: DayPoint[],
  body: Item | null,
  count: number,
  clipped = false,
) {
  validateSlice(s);
  const db = needDB(env);
  const jobs = rowsFor(db, owner, s, rows, source, started);
  let skipped = false;
  if (body) {
    const content = JSON.stringify(body);
    if (content.length > 24_000_000) throw new Issue(413, '数据量过大，请减少单次采集行数。');
    const zipped = await new Response(
      new Blob([content]).stream().pipeThrough(new CompressionStream('gzip') as any),
    ).arrayBuffer();
    const partSize = 280000,
      parts = Math.ceil(zipped.byteLength / partSize);
    if (parts > 26) throw new Issue(413, '压缩后仍超过单次容量，请缩短区间。');
    const old = await db
      .prepare('SELECT source,collected,row_count FROM search_windows WHERE ' + windowsSQL + ' AND part=0')
      .bind(...args(owner, s))
      .first<Item>();
    skipped =
      !!old &&
      (old.collected > started ||
        (source === 'import' && old.source !== 'import') ||
        (source === 'bridge' && !['bridge', 'import'].includes(old.source)) ||
        (count === 0 && old.row_count > 0));
    if (!skipped) {
      // Exactly one version can replace a window. On a racing insert the entire batch rolls back.
      if (old)
        jobs.push(
          db
            .prepare('DELETE FROM search_windows WHERE ' + windowsSQL + ' AND collected=?')
            .bind(...args(owner, s), old.collected),
        );
      for (let n = 0; n < parts; n++) {
        const buf = new Uint8Array(zipped.slice(n * partSize, (n + 1) * partSize));
        const payload = await encrypt(env, owner, sealedKey(s, started, n), toBase64(buf));
        jobs.push(
          db
            .prepare(
              'INSERT INTO search_windows(owner,site,dataset,channel,start,end,part,parts,source,collected,row_count,clipped,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
            )
            .bind(...args(owner, s), n, parts, source, started, count, Number(clipped), payload),
        );
      }
    }
  }
  const state = skipped ? 'preserved' : clipped ? 'partial' : !count ? 'empty' : 'ok';
  const detail = skipped
    ? '已保留原有窗口'
    : clipped
      ? '来源或采集上限，仅保存已返回的明细'
      : !count
        ? '来源没有返回匹配记录'
        : '';
  jobs.push(runLog(env, owner, s, source, started, state, count, detail));
  const results = await db.batch(jobs);
  const updated = results
    .slice(0, Math.ceil(rows.length / 100))
    .reduce((a, r) => a + Number(r.meta.changes), 0);
  return { ...s, source, state, detail, count, updated, clipped, started };
}
export function summarize(rows: Item[]) {
  let clicks = 0,
    impressions = 0,
    weighted = 0,
    positionWeight = 0;
  for (const r of rows) {
    clicks += Number(r.clicks) || 0;
    impressions += Number(r.impressions) || 0;
    if (r.position != null && Number.isFinite(r.position) && r.impressions > 0) {
      const weight = r.position_impressions > 0 ? r.position_impressions : r.impressions;
      weighted += r.position * weight;
      positionWeight += weight;
    }
  }
  return {
    clicks,
    impressions,
    ctr: impressions ? (100 * clicks) / impressions : 0,
    position: positionWeight ? weighted / positionWeight : null,
  };
}
export const comparePct = (now: number, then: number) => (then > 0 ? ((now - then) * 100) / then : null);
export function compareDays(list: DayPoint[], s: Slice) {
  const days = span(s.start, s.end),
    before = dateAt(-days, s.start);
  const curr = list.filter((r) => r.date >= s.start && r.date <= s.end),
    prev = list.filter((r) => r.date < s.start && r.date >= before);
  const a = summarize(curr),
    b = summarize(prev);
  return {
    current: { ...a, observed: curr.length, start: s.start, end: s.end },
    previous: { ...b, observed: prev.length, start: before, end: dateAt(-1, s.start) },
    days,
    comparable: curr.length === days && prev.length === days,
    changes:
      curr.length === days && prev.length === days
        ? {
            clicks: comparePct(a.clicks, b.clicks),
            impressions: comparePct(a.impressions, b.impressions),
            ctr: a.ctr - b.ctr,
            position: a.position != null && b.position != null ? b.position - a.position : null,
          }
        : null,
  };
}
