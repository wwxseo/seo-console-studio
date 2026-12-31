import { dateAt, needDB, put, read, type Item } from './store';
import { Issue } from './provider';
import { registry } from './source-router';
import { collectBingDetails, collectDetails } from './detail-archive';
import { ingestWindow } from './ingestion';
import { warmLast } from './fast-months';
import { forgetReports } from './browser-reads';
import { toBase64 } from './seal';

import { collectDetail, detailViews } from './ga-history';
import { collectGA } from './ga';
type SourceName = 'gsc' | 'bing' | 'yandex' | 'ga4';
type SliceJob = {
  id: string;
  slot: number;
  source: SourceName;
  site: string;
  dataset: string;
  start: string;
  end: string;
  limit: number;
};
type Outcome = {
  state: 'ok' | 'empty' | 'partial' | 'preserved' | 'error';
  rows: number;
  code?: number;
  at: number;
  attempts: number;
};
type Ledger = {
  day: string;
  done: Record<string, Outcome>;
  lease?: { id: string; until: number; source?: SourceName };
  last?: number;
};
const ledgerKey = '@official-refresh:v1';
const sources = ['gsc', 'bing', 'yandex', 'ga4'] as const;
// Re-read overlapping periods to pick up late, corrected and finalized values. A
// date dimension makes adjacent windows reusable without adding overlapping rows.
const ranges: Record<SourceName, Array<[string, number, number?]>> = {
  gsc: [
    ['performance', 35],
    ['countries', 28, 1000],
    ['devices', 28, 1000],
    ['termDays', 7, 25000],
    ['pageDays', 7, 25000],
  ],
  bing: [
    ['bingSearch', 28],
    ['bingCrawl', 180],
    ['bingQueries', 180],
    ['bingPages', 180],
  ],
  ga4: [['gaDaily', 7], ...detailViews.map((v): [string, number] => ['gaDetail-' + v, 7])],
  yandex: [
    ['yandexSearch', 90],
    ['yandexIndex', 28, 1000],
    ['yandexLinks', 28, 1000],
    ['yandexHealth', 28],
    ['yandexQueries', 14],
    ['yandexPages', 14],
  ],
};
const active = (provider: SourceName) =>
  "CASE WHEN json_extract(value,'$." +
  provider +
  ".sealed') IS NOT NULL AND COALESCE(json_extract(value,'$." +
  provider +
  ".disabled'),0)=0 THEN COALESCE(json_extract(value,'$." +
  provider +
  ".date'),1) END AS " +
  provider;
async function plan(env: Cloudflare.Env, owner: string, day: string) {
  const book = (await registry(env, owner)).value;
  // Only read binding timestamps. No secrets, URLs or actions are accepted from the caller.
  const bindings = await needDB(env)
    .prepare(
      'SELECT pref_key,' +
        sources.map(active).join(',') +
        " FROM preferences WHERE user_id=? AND pref_key GLOB '@bindings:*'",
    )
    .bind(owner)
    .all<Item>();
  const bySite = new Map(bindings.results.map((r) => [r.pref_key.slice('@bindings:'.length), r]));
  const out: SliceJob[] = [],
    end = dateAt(-2, day);
  let slot = 0;
  for (const entry of book.entries) {
    const site = entry.site,
      row = bySite.get(site);
    slot++;
    if (!row) continue;
    const property = toBase64(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(site))),
    );
    for (const source of sources) {
      if (!Number.isSafeInteger(row[source]) || row[source] < 1) continue;
      for (const [dataset, n, limit = 5000] of ranges[source])
        out.push({
          // Recheck only the two datasets whose archived schema changed.
          id:
            [property, source, row[source], dataset].join('.') +
            (['yandexIndex', 'yandexLinks'].includes(dataset) ? '.v2' : ''),
          slot,
          site,
          source,
          dataset,
          start: dateAt(1 - n, end),
          end,
          limit,
        });
    }
  }
  return out;
}
const fresh = (day: string): Ledger => ({ day, done: {} });
const pauseMs = 60000 * 60;
function summary(ledger: Ledger, jobs: SliceJob[], now: number) {
  const covered = { gsc: 0, bing: 0, yandex: 0, ga4: 0 };
  // Count all jobs before diagnostics are truncated to the first 20 samples.
  const sourceStats = () => ({ total: 0, failed: 0, warnings: 0 });
  const bySource = { gsc: sourceStats(), bing: sourceStats(), yandex: sourceStats(), ga4: sourceStats() };
  const progress = { gsc: 0, bing: 0, yandex: 0, ga4: 0 };
  const failed: { property: number; source: string; dataset: string; code: number; retryAfter: number }[] =
    [];
  const warnings: { property: number; dataset: string; state: string; rows: number }[] = [];
  let complete = 0,
    rows = 0,
    remaining = 0,
    retryable = 0;
  for (const j of jobs) {
    const source = bySource[j.source];
    source.total++;
    if (j.dataset === ranges[j.source][0][0]) covered[j.source]++;
    const v = ledger.done[j.id];
    if (!v) {
      remaining++;
      continue;
    }
    if (v.state === 'error') {
      const retryAfter = Math.max(0, Math.ceil((v.at + (v.code === 429 ? pauseMs : 0) - now) / 1000));
      source.failed++;
      if (retryAfter === 0) retryable++;
      failed.push({
        property: j.slot,
        source: j.source,
        dataset: j.dataset,
        code: v.code || 500,
        retryAfter,
      });
      continue;
    }
    complete++;
    rows += v.rows;
    progress[j.source]++;
    if (v.state !== 'ok') {
      source.warnings++;
      warnings.push({ property: j.slot, dataset: j.dataset, state: v.state, rows: v.rows });
    }
  }
  const running = (ledger.lease?.until || 0) > now;
  return {
    day: ledger.day,
    through: dateAt(-2, ledger.day),
    timeZone: 'Asia/Shanghai',
    state: running
      ? 'running'
      : !jobs.length
        ? 'no_connections'
        : remaining
          ? 'pending'
          : failed.length
            ? 'needs_attention'
            : 'completed',
    total: jobs.length,
    complete,
    remaining,
    rows,
    covered,
    progress,
    bySource,
    activeSource: running ? ledger.lease?.source ?? null : null,
    failed: failed.length,
    retryable,
    issues: failed.slice(0, 20),
    warnings: warnings.length,
    samples: warnings.slice(0, 20),
    updated: ledger.last || 0,
    ...(running ? { leaseUntil: ledger.lease?.until } : {}),
  };
}

export async function refreshSearchHistory(env: Cloudflare.Env, owner: string, args: Item) {
  if (
    !args ||
    typeof args !== 'object' ||
    Array.isArray(args) ||
    Object.keys(args).some((k) => k !== 'action') ||
    !['status', 'next', 'retry'].includes(args.action)
  )
    throw new Issue(400, '请选择查询状态、继续采集或重试失败项。');
  const day = dateAt(),
    start = Date.now(),
    jobs = await plan(env, owner, day);
  const stored = await read<Ledger>(env, owner, ledgerKey, fresh(day));
  if ((stored.value.lease?.until || 0) > Date.now()) {
    const ledger = stored.value.day === day ? stored.value : { ...fresh(day), lease: stored.value.lease };
    return summary(ledger, jobs, Date.now());
  }
  const ledger = stored.value.day === day ? stored.value : fresh(day);
  const status = () => summary(ledger, jobs, Date.now());
  if (args.action === 'status' || !jobs.length) return status();
  const retry = (j: SliceJob) => {
    const last = ledger.done[j.id];
    return last?.state === 'error' && (last.code !== 429 || last.at + pauseMs <= Date.now());
  };
  const reset = args.action === 'retry' ? jobs.filter(retry) : [];
  const first = reset[0] || jobs.find((j) => !ledger.done[j.id]);
  if (!first || (args.action === 'retry' && !reset.length)) return status();
  // A compare-and-set lease serializes dashboard and MCP callers. A crashed
  // worker releases its slot by expiry. Each committed dataset can be resumed.
  const previous = new Map(reset.map((j) => [j.id, ledger.done[j.id].attempts]));
  for (const j of reset) delete ledger.done[j.id];
  const batch = jobs.filter((j) => j.source === first.source && j.site === first.site && !ledger.done[j.id]);
  const lease = { id: crypto.randomUUID(), until: Date.now() + 180000, source: first.source };
  ledger.lease = lease;
  let version = await put(env, owner, ledgerKey, ledger, stored.updated);
  try {
    for (const j of batch) {
      if ((Date.now() - start > 15000 && j !== batch[0]) || dateAt() !== day) break;
      const attempts = (previous.get(j.id) || 0) + 1;
      let outcome: Outcome;
      try {
        const r = j.dataset.startsWith('gaDetail-')
          ? await collectDetail(env, owner, j.site, j.dataset.slice(9))
          : j.dataset === 'gaDaily'
            ? await collectGA(env, owner, j.site)
            : j.dataset === 'bingQueries' || j.dataset === 'bingPages'
              ? await collectBingDetails(env, owner, j.site, j.dataset === 'bingQueries' ? 'QUERY' : 'URL')
              : j.dataset === 'yandexQueries' || j.dataset === 'yandexPages'
                ? await collectDetails(env, owner, j.site, j.dataset === 'yandexQueries' ? 'QUERY' : 'URL')
                : await ingestWindow(env, owner, {
                    action: 'sync',
                    mode: 'direct',
                    site: j.site,
                    dataset: j.dataset,
                    channel: 'web',
                    start: j.start,
                    end: j.end,
                    limit: j.limit,
                  });
        outcome = { state: r.state as Outcome['state'], rows: r.count, at: Date.now(), attempts };
      } catch (e) {
        const code = e instanceof Issue ? e.status : 500;
        outcome = { state: 'error', rows: 0, code, at: Date.now(), attempts };
        // Back off a throttled provider. A property-specific access error does not
        // prevent independent properties and other engines from completing.
        if ([401, 403, 429].includes(code))
          for (const other of jobs)
            if (
              other.source === j.source &&
              (code === 429 || j.site === other.site) &&
              !ledger.done[other.id]
            )
              ledger.done[other.id] = outcome;
      }
      ledger.done[j.id] = outcome;
      ledger.last = Date.now();
      lease.until = ledger.last + 180000;
      version = await put(env, owner, ledgerKey, ledger, version);
      if (outcome.code && [401, 403, 429].includes(outcome.code)) break;
    }
    await forgetReports(env, owner).catch(() => {});
  } finally {
    delete ledger.lease;
    await put(env, owner, ledgerKey, ledger, version);
  }
  if (
    first.source === 'gsc' &&
    Date.now() - start < 12000 &&
    batch.some((j) => j.dataset === 'pageDays' && ledger.done[j.id]?.state === 'ok') &&
    batch.every((j) => !ledger.done[j.id]?.code)
  )
    await warmLast(env, owner, first.site);
  return status();
}
