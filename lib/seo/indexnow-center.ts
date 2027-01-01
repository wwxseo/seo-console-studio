import { needDB, type Item } from './store';
import { eligible, type Versions } from './indexnow-plan';
import { boundSecret } from './connections';
import { Issue } from './provider';
import { fetchJSON } from './cloud-data';
import { cloudStatus, remote } from './bing-cloud';
import { registry } from './source-router';
const day = 86400000,
  hour = 3600000,
  steps = [1, 3, 7, 14];
export function language(path: string) {
  return path.match(/^\/([^/]+)\/(?:blogs|pages)\//i)?.[1].toLowerCase() || 'default';
}
export async function reserve(env: Cloudflare.Env, user: string, site: string, at: number, batch: Versions) {
  const db = needDB(env);
  const rows = Object.entries(batch).map(([path, stamp]) => ({ path, stamp, lang: language(path) }));
  const packed = JSON.stringify(rows);
  if (new TextEncoder().encode(packed).length > 350000)
    throw new Issue(413, '本批网址过长，请缩小提交批次。');
  await db
    .prepare(
      `INSERT INTO indexnow_receipts(owner,site,path,stamp,at,lang,state,attempt)
 SELECT ?,?,json_extract(j.value,'$.path'),json_extract(j.value,'$.stamp'),?,json_extract(j.value,'$.lang'),'unknown',
 1+(SELECT count(*) FROM indexnow_receipts r WHERE r.owner=? AND r.site=? AND r.path=json_extract(j.value,'$.path') AND r.stamp=json_extract(j.value,'$.stamp') AND r.state='failed')
 FROM json_each(?) j`,
    )
    .bind(user, site, at, user, site, packed)
    .run();
}
export async function acknowledge(
  env: Cloudflare.Env,
  user: string,
  site: string,
  at: number,
  code: number,
  retry: number,
) {
  const state = code === 200 ? 'accepted' : code === 202 ? 'pending' : 'failed',
    db = needDB(env);
  await db.batch([
    db
      .prepare(
        `UPDATE indexnow_receipts SET retry=0 WHERE owner=? AND site=? AND retry>0 AND path IN (SELECT path FROM indexnow_receipts WHERE owner=? AND site=? AND at=?)`,
      )
      .bind(user, site, user, site, at),
    db
      .prepare(
        'UPDATE indexnow_receipts SET state=?,code=?,retry=?,due=? WHERE owner=? AND site=? AND at=? AND state=?',
      )
      .bind(
        state,
        code,
        state === 'failed' ? retry : 0,
        state === 'failed' ? 0 : at + day,
        user,
        site,
        at,
        'unknown',
      ),
  ]);
}
export async function center(env: Cloudflare.Env, user: string, site: string, input: Item) {
  const db = needDB(env);
  if (input.action === 'track') {
    const path = typeof input.url === 'string' && eligible(site, input.url),
      at = Number(input.at);
    if (
      input.confirmed !== true ||
      !path ||
      !Number.isSafeInteger(at) ||
      at < Date.now() - 14 * day ||
      at > Date.now() ||
      !(await boundSecret(env, user, site, 'bing'))?.sites?.includes(site)
    )
      throw new Issue(400, '请填写本站文章或独立页面和最近 14 天的实际提交时间。');
    await db
      .prepare(
        `INSERT OR IGNORE INTO indexnow_receipts(owner,site,path,stamp,at,lang,state,due)
   SELECT ?,?,?,0,?,?,'external',? WHERE NOT EXISTS(SELECT 1 FROM indexnow_receipts WHERE owner=? AND site=? AND path=? AND abs(at-?)<60000)`,
      )
      .bind(user, site, path, at, language(path), at + day, user, site, path, at)
      .run();
  }
  const offset = Math.min(500000, Math.max(0, Math.floor(Number(input.offset) || 0)));
  const lang = String(input.lang || '').slice(0, 36),
    q = String(input.q || '')
      .trim()
      .slice(0, 300);
  const filter = String(input.filter || '');
  const clause =
    filter === 'waiting'
      ? ' AND due>0'
      : filter === 'indexed'
        ? " AND evidence='indexed'"
        : filter === 'failed'
          ? " AND state IN ('failed','unknown')"
          : filter === 'not_indexed'
            ? " AND evidence='not_indexed'"
            : '';
  const where = " WHERE owner=? AND site=? AND (?='' OR lang=?) AND instr(lower(path),lower(?))>0" + clause;
  const args = [user, site, lang, lang, q];
  const list = await db
    .prepare(
      'SELECT path,at,lang,state,code,attempt,retry,due,checks,evidence,crawled FROM indexnow_receipts' +
        where +
        ' ORDER BY at DESC,path LIMIT 31 OFFSET ?',
    )
    .bind(...args, offset)
    .all<Item>();
  const stats = await db
    .prepare(
      `SELECT lang,count(*) total,sum(due>0) waiting,sum(evidence='indexed') AS [indexed],sum(evidence='not_indexed') excluded,sum(state IN ('unknown','failed')) errors FROM indexnow_receipts WHERE owner=? AND site=? GROUP BY lang ORDER BY total DESC`,
    )
    .bind(user, site)
    .all<Item>();
  return {
    rows: list.results.slice(0, 30).map((r) => ({ ...r, checks: JSON.parse(r.checks) })),
    more: list.results.length > 30,
    stats: stats.results,
  };
}
export function interpret(info: Item, url: string, at: number) {
  if (!info?.Url || info.Url !== url) return { state: 'unknown', crawled: 0 };
  const raw = String(info.LastCrawledDate || ''),
    tick = raw.match(/^\/Date\((\d+)(?:[+-]\d{4})?\)\/$/);
  const n = tick ? Number(tick[1]) : Date.parse(raw),
    crawled = n > 0 && n <= Date.now() ? n : 0;
  const state =
    info.IsIndexed === true
      ? 'indexed'
      : info.IsIndexed === false
        ? 'not_indexed'
        : crawled >= at
          ? 'recrawled'
          : crawled
            ? 'older'
            : 'unknown';
  return { state, crawled };
}
export async function checkReceipts(env: Cloudflare.Env, user: string) {
  if (user === 'demo' || user.includes('::') || env.profileRef) return;
  const db = needDB(env),
    now = Date.now();
  await db
    .prepare(
      'DELETE FROM indexnow_receipts WHERE rowid IN (SELECT rowid FROM indexnow_receipts WHERE owner=? AND at<? LIMIT 250)',
    )
    .bind(user, now - 90 * day)
    .run();
  const due = (
    await db
      .prepare(
        'SELECT site,path,at,due,checks FROM indexnow_receipts WHERE owner=? AND due>0 AND due<=? AND lease<=? ORDER BY due,at,path LIMIT 5',
      )
      .bind(user, now, now)
      .all<Item>()
  ).results;
  if (!due.length) return;
  const sites = (await registry(env, user)).value.entries;
  const site = due[0].site,
    rows = due.filter((r) => r.site === site),
    lease = now + 5 * 60000;
  const claims = await db.batch(
    rows.map((r) =>
      db
        .prepare(
          'UPDATE indexnow_receipts SET lease=? WHERE owner=? AND site=? AND path=? AND at=? AND due=? AND lease<=?',
        )
        .bind(lease, user, site, r.path, r.at, r.due, now),
    ),
  );
  const chosen = rows.filter((r, i) => claims[i].meta.changes);
  if (!chosen.length) return;
  const c = sites.some((e) => e.site === site) ? await boundSecret(env, user, site, 'bing') : null;
  if (!c?.sites?.includes(site)) {
    await db
      .prepare('UPDATE indexnow_receipts SET lease=? WHERE owner=? AND site=? AND lease=?')
      .bind(now + day, user, site, lease)
      .run();
    return;
  }
  const results = await Promise.all(
    chosen.map(async (r) => {
      const url = new URL(r.path, site).href;
      try {
        const query = new URLSearchParams({ siteUrl: site, url, apikey: c.token });
        const v = await fetchJSON(
          'Bing Webmaster',
          'https://ssl.bing.com/webmaster/api.svc/json/GetUrlInfo?' + query,
          { headers: { accept: 'application/json' } },
        );
        return interpret(v.d, url, r.at);
      } catch {
        return { state: 'error', crawled: 0 };
      }
    }),
  );
  const cloud = await cloudStatus(env, user, site, site);
  if (cloud?.state === 'ready') {
    try {
      const evidence = await remote(env, user, site, site, 'inspect', { paths: chosen.map((r) => r.path) });
      chosen.forEach((r, i) => {
        const v = evidence.statuses?.[r.path];
        if (v === 'indexed' || v === 'not_indexed') results[i].state = v;
      });
    } catch {
      /* Keep the API observation, never infer indexing from a crawl. */
    }
  }
  await db.batch(
    chosen.map((r, i) => {
      const checks = JSON.parse(r.checks),
        step = steps.filter((n) => r.at + n * day <= now).at(-1)!;
      const { state, crawled } = results[i];
      const attempts = (checks[step]?.attempts || 0) + 1;
      checks[step] = { at: now, state, attempts, crawled };
      const later = steps.find((n) => n > step);
      const next = state === 'error' && attempts < 3 ? now + hour : later ? r.at + later * day : 0;
      return db
        .prepare(
          'UPDATE indexnow_receipts SET due=?,lease=0,checks=?,evidence=?,crawled=max(crawled,?) WHERE owner=? AND site=? AND path=? AND at=? AND lease=?',
        )
        .bind(next, JSON.stringify(checks), state, crawled, user, site, r.path, r.at, lease);
    }),
  );
}
