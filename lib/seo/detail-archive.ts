import { boundSecret } from './connections';
import { fetchJSON } from './cloud-data';
import { Issue } from './provider';
import { encrypt, decrypt } from './accounts';
import { dateAt, siteArg, needDB, localDate, type Item } from './store';
import { validateRange, summarize } from './warehouse';

import { bingDetails, bingDate } from './webmaster';
import { toBase64 } from './seal';
type Kind = 'QUERY' | 'URL';
type Point = [string, string, number | null, number, number | null];
type Days = Map<string, Map<string, Point>>;
const prefix = (site: string, host: Item, kind: Kind) =>
  '@ya-days:' + JSON.stringify([site, host.id, kind]) + ':';

export function unpack(entries: Item[]) {
  const days: Days = new Map();
  for (const e of entries) {
    const name = e.text_indicator?.value;
    if (typeof name !== 'string' || !name || !Array.isArray(e.statistics))
      throw new Issue(502, 'Yandex 明细格式异常');
    const stats = new Map<string, Item>();
    for (const s of e.statistics) {
      if (!['CLICKS', 'IMPRESSIONS', 'POSITION'].includes(s.field) || !Number.isFinite(s.value)) continue;
      const date = String(s.date).slice(0, 10);
      localDate(date);
      stats.set(date, { ...stats.get(date), [s.field]: s.value });
    }
    for (const [date, s] of stats) {
      if (s.IMPRESSIONS == null) continue;
      const rows = days.get(date) ?? new Map<string, Point>();
      rows.set(name, [
        name,
        e.popular_complementary_indicator?.value || '',
        s.CLICKS ?? null,
        s.IMPRESSIONS,
        s.POSITION > 0 ? s.POSITION : null,
      ]);
      days.set(date, rows);
    }
  }
  return days;
}

// Finish all pages before replacing any day. One transaction per day, isolated by account and host.
async function save(
  env: Cloudflare.Env,
  user: string,
  key: string,
  days: Days,
  marker?: { id: string; hash: string },
) {
  const db = needDB(env);
  let count = 0,
    retained = 0;
  for (const [date, rows] of days) {
    const k = key + date + ':';
    // A top list is not a deletion feed. Keep omitted observations and replace
    // matching values (never sum snapshots). Keep the previous encrypted chunks
    // under a separate namespace, with their original encryption context.
    const old = await db
      .prepare(
        'SELECT pref_key,value,updated FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? ORDER BY pref_key',
      )
      .bind(user, k, k + '~')
      .all<Item>();
    let revision = 0;
    const before = retained;
    for (const chunk of old.results) {
      revision = Math.max(revision, chunk.updated);
      for (const point of (await decrypt(env, user, chunk.pref_key, JSON.parse(chunk.value))) as Point[]) {
        const next = rows.get(point[0]);
        if (!next) {
          rows.set(point[0], point);
          retained++;
        } else if (next[2] == null && point[2] != null) {
          rows.set(point[0], point);
          retained++;
        }
      }
    }
    const stamp = Math.max(Date.now(), revision + 1);
    const backup = '@previous:' + k;
    const jobs = [
      db
        .prepare('DELETE FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<?')
        .bind(user, backup, backup + '~'),
      db
        .prepare(
          "INSERT INTO preferences(user_id,pref_key,value,updated) SELECT user_id,'@previous:'||pref_key,value,updated FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<?",
        )
        .bind(user, k, k + '~'),
      // A concurrent newer write keeps its first chunk, so INSERT conflicts
      // and the entire batch rolls back instead of overwriting that snapshot.
      db
        .prepare('DELETE FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? AND updated<=?')
        .bind(user, k, k + '~', revision),
    ];
    let index = 0;
    let part: string[] = [],
      size = 0;
    async function flush() {
      const chunkKey = k + ++index;
      jobs.push(
        db
          .prepare('INSERT INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?)')
          .bind(
            user,
            chunkKey,
            JSON.stringify(await encrypt(env, user, chunkKey, JSON.parse('[' + part.join(',') + ']'))),
            stamp,
          ),
      );
      part = [];
      size = 0;
    }
    for (const r of rows.values()) {
      const json = JSON.stringify(r);
      if (size + json.length > 150000 && part.length) await flush();
      part.push(json);
      size += json.length + 1;
    }
    if (part.length) await flush();
    const flag = '@incomplete:' + key + date;
    jobs.push(
      retained === before
        ? db.prepare('DELETE FROM preferences WHERE user_id=? AND pref_key=?').bind(user, flag)
        : db
            .prepare('INSERT OR REPLACE INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?)')
            .bind(user, flag, 'true', stamp),
    );
    if (marker)
      jobs.push(
        db
          .prepare(
            'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value, updated=excluded.updated',
          )
          .bind(user, marker.id, retained === before ? JSON.stringify([marker.hash, index]) : 'null', stamp),
      );
    await db.batch(jobs);
    count += rows.size;
  }
  return { count, retained };
}

const bingPrefix = (site: string, url: string, kind: Kind) =>
  '@bing-report:' + JSON.stringify([site, url, kind]) + ':';

export function bingReports(input: Item[], kind: Kind) {
  const days: Days = new Map();
  for (const r of input) {
    const date = localDate(bingDate(r.Date));
    const name = kind === 'QUERY' ? r.Query : r.Url || r.Page || r.Query;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      !Number.isSafeInteger(r.Impressions) ||
      r.Impressions < 0 ||
      !Number.isSafeInteger(r.Clicks) ||
      r.Clicks < 0
    )
      throw new Issue(502, 'Bing 报告缺少有效的明细，保留已有记录。');
    const rows = days.get(date) ?? new Map<string, Point>();
    const rank =
      Number.isFinite(r.AvgImpressionPosition) && r.AvgImpressionPosition > 0
        ? r.AvgImpressionPosition
        : null;
    rows.set(name, [name, '', r.Clicks, r.Impressions, rank]);
    days.set(date, rows);
  }
  return days;
}

export async function collectBingDetails(
  env: Cloudflare.Env,
  user: string,
  site: string,
  kind: Kind,
  selected?: string,
) {
  const c = await boundSecret(env, user, site, 'bing');
  if (!c) throw new Issue(403, '请先连接 Bing Webmaster。');
  const sites: string[] = c.sites.filter((url: string) => !selected || url === selected);
  if (!sites.length) throw new Issue(403, '此站点不在当前连接中。');
  let count = 0,
    coverage = 0,
    empty = false;
  for (const url of sites) {
    const key = bingPrefix(site, url, kind);
    const days = bingReports(await bingDetails(c.token, url, kind), kind);
    if (!days.size) {
      empty = true;
      continue;
    }
    coverage += days.size;
    for (const rows of days.values()) count += rows.size;
    // Keep the fingerprint inside the same transaction as its dated report.
    const markers = await needDB(env)
      .prepare('SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<?')
      .bind(user, '@hash:' + key, '@hash:' + key + '~')
      .all<Item>();
    const known = new Map(markers.results.map((r) => [r.pref_key, JSON.parse(r.value)]));
    const chunks = await needDB(env)
      .prepare('SELECT pref_key FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<?')
      .bind(user, key, key + '~')
      .all<Item>();
    const keys = new Set(chunks.results.map((r) => r.pref_key));
    for (const [date, rows] of days) {
      const id = '@hash:' + key + date;
      const bytes = new TextEncoder().encode(JSON.stringify([...rows.values()]));
      const hash = JSON.stringify(toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
      const prior = known.get(id);
      if (
        Array.isArray(prior) &&
        prior[0] === hash &&
        prior[1] > 0 &&
        Array.from({ length: prior[1] }, (_, i) => keys.has(key + date + ':' + (i + 1))).every(Boolean)
      )
        continue;
      const result = await save(env, user, key, new Map([[date, rows]]), { id, hash });
      if (result.retained) empty = true;
    }
  }
  return { count, coverage, state: count ? (empty ? 'partial' : 'ok') : 'empty' };
}

function weeklyCoverage(period: { dates: string[]; start: string; end: string }) {
  const dates = period.dates;
  return (
    dates.length > 0 &&
    dates[0] <= dateAt(6, period.start) &&
    dates[dates.length - 1] >= dateAt(-6, period.end) &&
    dates.every((d, i) => !i || dateAt(7, dates[i - 1]) === d)
  );
}

export async function collectDetails(
  env: Cloudflare.Env,
  user: string,
  site: string,
  kind: Kind,
  selected?: string,
) {
  const c = await boundSecret(env, user, site, 'yandex');
  if (!c) throw new Issue(403, '请先连接 Yandex Webmaster。');
  const hosts = c.sites.filter((h: Item) => !selected || h.url === selected);
  if (!hosts.length) throw new Issue(403, '此站点不在当前连接中。');
  let count = 0,
    coverage = 14,
    retained = 0;
  for (const host of hosts) {
    const entries: Item[] = [];
    let total: number | undefined;
    do {
      const raw = await fetchJSON(
        'Yandex Webmaster',
        'https://api.webmaster.yandex.net/v4/user/' +
          c.user +
          '/hosts/' +
          encodeURIComponent(host.id) +
          '/query-analytics/list',
        {
          method: 'POST',
          headers: {
            Authorization: 'OAuth ' + c.token,
            'Content-Type': 'application/json; charset=UTF-8',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            text_indicator: kind,
            device_type_indicator: 'ALL',
            search_location: 'WEB_LOCATION',
            offset: entries.length,
            limit: 500,
          }),
        },
      );
      const page = raw.text_indicator_to_statistics;
      if (
        !Array.isArray(page) ||
        !Number.isSafeInteger(raw.count) ||
        raw.count < 0 ||
        (total != null && total !== raw.count) ||
        (!page.length && entries.length < raw.count)
      )
        throw new Issue(502, 'Yandex 分页不完整，请重试。');
      total = Number(raw.count);
      entries.push(...page);
    } while (entries.length < total);
    if (new Set(entries.map((e) => e.text_indicator?.value)).size !== total || entries.length !== total)
      throw new Issue(502, 'Yandex 分页有重复，请重试。');
    const days = unpack(entries);
    coverage = Math.min(coverage, days.size);
    const result = await save(env, user, prefix(site, host, kind), days);
    count += result.count - result.retained;
    retained += result.retained;
  }
  return { state: count ? (coverage < 14 || retained ? 'partial' : 'ok') : 'empty', count, coverage };
}

type Range = { start: string; end: string };
async function load(env: Cloudflare.Env, user: string, key: string, range: Range, focus?: string) {
  const { start, end } = range,
    days = validateRange(start, end);
  const items = new Map<string, Item[]>(),
    dates = new Set<string>();
  const flag = '@incomplete:' + key;
  const incomplete = await needDB(env)
    .prepare('SELECT pref_key FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? LIMIT 1')
    .bind(user, flag + start, flag + end + '~')
    .first<Item>();
  let cursor = key + start;
  for (;;) {
    const q = await needDB(env)
      .prepare(
        'SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>? AND pref_key<? ORDER BY pref_key LIMIT 32',
      )
      .bind(user, cursor, key + end + ';')
      .all<Item>();
    for (const row of q.results) {
      cursor = row.pref_key;
      const date = cursor.slice(key.length, key.length + 10);
      dates.add(date);
      for (const [text, related, clicks, impressions, position] of (await decrypt(
        env,
        user,
        cursor,
        JSON.parse(row.value),
      )) as Point[]) {
        if (focus && focus !== text) continue;
        const list = items.get(text) ?? [];
        list.push({
          date,
          related,
          clicks,
          impressions,
          position,
          ctr: clicks != null && impressions ? (100 * clicks) / impressions : null,
        });
        items.set(text, list);
      }
    }
    if (q.results.length < 32) break;
  }
  return {
    items,
    dates: [...dates],
    incomplete: !!incomplete,
    observed: dates.size,
    days,
    start,
    end,
    first: [...dates].at(0),
    last: [...dates].at(-1),
  };
}
function metrics(list: Item[] = []) {
  if (!list.length) return { clicks: null, impressions: null, position: null, ctr: null };
  const v = summarize(list);
  if (list.some((r) => r.clicks == null && r.impressions > 0)) return { ...v, clicks: null, ctr: null };
  return { ...v, ctr: v.impressions ? v.ctr : null };
}
export async function history(env: Cloudflare.Env, user: string, b: Item, bing = false) {
  const site = siteArg(b.site_url);
  if (!['QUERY', 'URL'].includes(b.dimension)) throw new Issue(400, '无效维度');
  if (b.kind === 'collectDetails') {
    if (b.confirmed !== true) throw new Issue(400, '请确认采集');
    if (bing) return collectBingDetails(env, user, site, b.dimension, b.bing_site);
    return collectDetails(env, user, site, b.dimension, b.yandex_site);
  }
  const c = await boundSecret(env, user, site, bing ? 'bing' : 'yandex');
  const host = bing
    ? c?.sites.find((v: string) => v === (b.bing_site || c.sites[0]))
    : c?.sites.find((v: Item) => v.url === (b.yandex_site || c.sites[0].url));
  if (!host) throw new Issue(403, bing ? '请先连接 Bing Webmaster。' : '请先连接 Yandex Webmaster。');
  const key = bing ? bingPrefix(site, host, b.dimension) : prefix(site, host, b.dimension);
  let range = { start: b.start, end: b.end },
    prior = b.prior;
  if (b.recent === true) {
    const latest = await needDB(env)
      .prepare(
        'SELECT pref_key FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? ORDER BY pref_key DESC LIMIT 1',
      )
      .bind(user, key, key + '~')
      .first<Item>();
    const end = latest ? latest.pref_key.slice(key.length, key.length + 10) : dateAt(-2);
    range = { start: dateAt(-6, end), end };
    prior = { start: dateAt(-13, end), end: dateAt(-7, end) };
  }
  const a = await load(env, user, key, range, b.focus);
  const p = prior ? await load(env, user, key, prior, b.focus) : null;
  const complete =
    !!p &&
    !a.incomplete &&
    !p.incomplete &&
    (bing
      ? a.observed === p.observed && weeklyCoverage(a) && weeklyCoverage(p)
      : p.days === p.observed && a.days === a.observed);
  const rows = [];
  for (const text of new Set([...a.items.keys(), ...(p?.items.keys() ?? [])])) {
    const x = a.items.get(text),
      y = p?.items.get(text),
      now = metrics(x),
      old = metrics(y);
    if (!now.impressions && !old.impressions && !now.clicks && !old.clicks) continue;
    const status = !complete
      ? ''
      : !old.impressions && now.impressions
        ? 'new'
        : !now.impressions && old.impressions
          ? 'lost'
          : '';
    const recent = bing && b.signals && !a.incomplete ? a.dates.slice(-3) : [];
    const weeks = recent.map(date => x?.find(point => point.date===date));
    const trend = recent.length===3 && recent.every((d,i)=> !i || dateAt(7,recent[i-1])===d)
      && recent[2] >= dateAt(-6,a.end) && weeks.every(r=>r && r.clicks!=null && r.clicks<=r.impressions)
      ? weeks.map(r=>r!.clicks) : null;
    rows.push({
      ...(bing && b.signals ? {trend,anomaly:x?.some(r=>r.clicks>r.impressions) || false}:{}),
      text,
      related: x?.at(-1)?.related || y?.at(-1)?.related || '',
      ...now,
      status,
      prev_clicks: old.clicks,
      prev_impressions: old.impressions,
      prev_ctr: old.ctr,
      prev_position: old.position,
      delta: complete && now.clicks != null && old.clicks != null ? now.clicks - old.clicks : null,
      gain:
        complete && now.position != null && old.position != null
          ? Number((old.position - now.position).toFixed(2))
          : null,
    });
  }
  const detail = (data: typeof a) => {
    const byDate = new Map(data.items.get(b.focus)?.map((v) => [v.date, v]));
    return Array.from({ length: bing ? data.observed : data.days }, (_, i) => {
      const date = bing ? data.dates[i] : dateAt(i, data.start);
      return byDate.get(date) ?? { date, clicks: null, impressions: null, ctr: null, position: null };
    });
  };
  const period = ({ items, ...rest }: typeof a) => rest;
  return {
    ...period(a),
    prior: p ? period(p) : null,
    complete,
    rows,
    daily: b.focus ? detail(a) : undefined,
    previous: b.focus && p ? detail(p) : undefined,
  };
}
