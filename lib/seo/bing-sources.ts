import { cloudStatus,manageCloud,runBingCloud } from './bing-cloud';
import { boundSecret } from './connections';
import { decrypt, encrypt } from './accounts';
import { read, put, siteArg, localDate, dateAt, type Item } from './store';
import { Issue } from './provider';
import { bingDate, bingRelated, bingTotals } from './webmaster';
import { parseBingReport, type PerformanceRow } from './bing-report';

const labels = { web: 'WebAndChat', images: 'Images', news: 'News', video: 'Videos', panel: 'Knowledge' };
type Source = keyof typeof labels;
const keys = Object.keys(labels) as Source[];
type Sources = Record<Source, PerformanceRow[]>;
type Snapshot = {
  channels: Sources;
  checked: number;
  start: string;
  end: string;
  exportDate: string;
  count: number;
  clicks: number;
  impressions: number;
  changed: number;
  skipped: string[];
};

function readBatch(files: Item[], host: string) {
  if (!Array.isArray(files) || files.length !== 5) throw new Issue(400, '请一次同步五种不同来源。');
  const channels = {} as Sources;
  let exportDate = '',
    calendar = '';
  for (const file of files) {
    const parts =
      typeof file?.name === 'string' &&
      /^([a-z0-9.-]+)_SearchPerformanceOverview_(WebAndChat|Images|News|Videos|Knowledge)_(\d{4})_(\d\d?)_(\d\d?)(?: \(\d+\))?\.csv$/i.exec(
        file.name,
      );
    if (
      !parts ||
      parts[1].toLowerCase() !== new URL(host).hostname ||
      typeof file.text !== 'string' ||
      file.text.length > 118000
    )
      throw new Issue(400, '报表文件名、站点或大小不符合要求。');
    const id = keys.find((k) => labels[k].toLowerCase() === parts[2].toLowerCase());
    if (!id || channels[id]) throw new Issue(400, '报表来源重复。');
    const day = localDate(parts[3] + '-' + parts[4].padStart(2, '0') + '-' + parts[5].padStart(2, '0'));
    if ((exportDate && day !== exportDate) || day > dateAt(1))
      throw new Issue(400, '请同步同一批导出的报表。');
    exportDate = day;
    let rows;
    try {
      rows = parseBingReport(file.text);
    } catch {
      throw new Issue(400, '无法解析必应日报，历史数据已保留。');
    }
    const dates = rows.map((r) => r.date).join(',');
    if (
      (calendar && calendar !== dates) ||
      rows.at(-1)!.date > exportDate ||
      rows[0].date < dateAt(-800, exportDate)
    )
      throw new Issue(400, '五个来源的报告日期不一致。');
    calendar = dates;
    if (id === 'web' && rows.some((r) => r.impressions > 0) && !rows.some((r) => r.position != null))
      throw new Issue(400, 'Web 报表缺少有效排名。');
    channels[id] = id === 'web' ? rows : rows.map((r) => ({ ...r, position: null }));
  }
  return { channels, exportDate };
}

// Only publish reconciled days. Revisions replace all five channels for a day together.
export function reconcileBatch(
  batch: ReturnType<typeof readBatch>,
  totals: Item[],
  previous?: Snapshot,
): Snapshot {
  const api = new Map(totals.map((v) => [bingDate(v.Date), v]));
  const { channels, exportDate } = batch;
  const accepted: number[] = [],
    skipped: string[] = [];
  let clicks = 0,
    impressions = 0;
  channels.web.forEach(({ date }, i) => {
    const v = api.get(date);
    const sum = (metric: 'clicks' | 'impressions') => keys.reduce((n, k) => n + channels[k][i][metric], 0);
    if (
      v?.Clicks == null ||
      v.Impressions == null ||
      Number(v.Clicks) !== sum('clicks') ||
      Number(v.Impressions) !== sum('impressions')
    ) {
      skipped.push(date);
      return;
    }
    accepted.push(i);
    clicks += Number(v.Clicks);
    impressions += Number(v.Impressions);
  });
  if (!accepted.length) throw new Issue(409, '与必应合计没有可核对的日期，保留原数据。');
  const start = channels.web[accepted[0]].date,
    end = channels.web[accepted.at(-1)!].date;
  const merged = {} as Sources;
  const changed = new Set<string>();
  for (const key of keys) {
    const rows = new Map(previous?.channels[key].map((r) => [r.date, r]));
    for (const i of accepted) {
      const r = channels[key][i],
        old = rows.get(r.date);
      if (old && exportDate < (previous?.exportDate || ''))
        throw new Issue(409, '较早的导出不能覆盖新数据。');
      if (!old || r.impressions !== old.impressions || r.clicks !== old.clicks || r.position !== old.position)
        changed.add(r.date);
      rows.set(r.date, r);
    }
    merged[key] = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-1500);
  }
  return {
    channels: merged,
    checked: Date.now(),
    exportDate,
    start,
    end,
    count: accepted.length,
    clicks,
    impressions,
    changed: changed.size,
    skipped,
  };
}

function sameProperty(value: unknown, host: string) {
  try {
    if (typeof value !== 'string') return false;
    const u = new URL(value),
      root = new URL(host);
    return (
      !u.username &&
      !u.password &&
      u.origin === root.origin &&
      (root.pathname === '/' ||
        u.pathname === root.pathname ||
        u.pathname.startsWith(root.pathname.replace(/\/$/, '') + '/'))
    );
  } catch {
    return false;
  }
}
async function related(token: string, host: string, b: Item) {
  const { by, value } = b,
    start = localDate(b.start),
    end = localDate(b.end);
  if (
    start > end ||
    start < dateAt(-731, end) ||
    end > dateAt(0) ||
    !['page', 'query'].includes(by) ||
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 2048 ||
    (by === 'page' && !sameProperty(value, host))
  )
    throw new Issue(400, '请检查必应站点、明细和日期。');
  const raw = await bingRelated(token, host, by, value);
  const map = new Map<
    string,
    { text: string; clicks: number; impressions: number; mass: number; weight: number; dates: Set<string> }
  >();
  const dates = new Set<string>();
  for (const r of raw) {
    const date = bingDate(r.Date);
    const text = by === 'query' ? r.Url || r.Page || r.Query : r.Query;
    if (
      typeof text !== 'string' ||
      !text ||
      (by === 'query' && !sameProperty(text, host)) ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      date < start ||
      date > end ||
      !Number.isSafeInteger(r.Clicks) ||
      !Number.isSafeInteger(r.Impressions) ||
      r.Clicks < 0 ||
      r.Impressions < 0
    )
      continue;
    const o = map.get(text) ?? {
      text,
      clicks: 0,
      impressions: 0,
      mass: 0,
      weight: 0,
      dates: new Set<string>(),
    };
    dates.add(date);
    o.dates.add(date);
    o.clicks += r.Clicks;
    o.impressions += r.Impressions;
    if (Number.isFinite(r.AvgImpressionPosition) && r.AvgImpressionPosition > 0) {
      o.weight += r.Impressions;
      o.mass += r.AvgImpressionPosition * r.Impressions;
    }
    map.set(text, o);
  }
  const rows = Array.from(map.values(), ({ mass, weight, dates, ...r }) => ({
    ...r,
    days: dates.size,
    position: weight ? mass / weight : null,
    ctr: r.impressions ? (100 * r.clicks) / r.impressions : null,
  })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  return { dates: [...dates].sort(), rows: rows.slice(0, 500), total: rows.length };
}
export async function bingSources(env: Cloudflare.Env, user: string, b: Item):Promise<Item> {
  const site = siteArg(b.site_url),
    c = await boundSecret(env, user, site, 'bing');
  const host = b.bing_site || c?.sites[0];
  if (!c || !host || !c.sites.includes(host)) throw new Issue(403, '请先连接 Bing Webmaster。');
  if(b.kind==='cloud' && b.confirmed===true) return manageCloud(env,user,site,host,b.op,(v)=>bingSources(env,user,v));
  if (b.kind === 'related') return related(c.token, host, b);
  const key = '@bing:sources:' + JSON.stringify([site, host]);
  const saved = await read<string>(env, user, key, '');
  const previous: Snapshot | undefined = saved.value ? await decrypt(env, user, key, saved.value) : undefined;
  if (b.kind === 'read') return { host, snapshot: previous ?? null, cloud:await cloudStatus(env,user,site,host) };
  if (b.kind !== 'sync' || user === 'demo') throw new Issue(403, '不支持此操作。');
  const batch = readBatch(b.files, host);
  if (batch.exportDate < dateAt(-3) || batch.channels.web.at(-1)!.date < dateAt(-10))
    throw new Issue(409, '自动同步需要近期日报。');
  const snapshot = reconcileBatch(batch, await bingTotals(c.token, host), previous);
  await put(env, user, key, await encrypt(env, user, key, snapshot), saved.updated);
  const { channels, ...result } = snapshot;
  return result;
}

export const pollBing=(env:Cloudflare.Env,user:string)=>runBingCloud(env,user,b=>bingSources(env,user,b));
