// Restore trusted, locally exported JSONL backups into a *new* standalone database.
// The staging DB is encrypted with the receiving installation's vault key.
import { createReadStream, existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import { type Item, localDate, put } from '../lib/seo/store';
import { registerSite } from '../lib/seo/source-router';
import { rowShape } from '../lib/seo/ingestion';
import {
  sources,
  dayRows,
  dimensions,
  historyStatus,
  saveResult,
  validateSlice,
  span,
  type Slice,
} from '../lib/seo/warehouse';
import { settings } from './config';
import { Store } from './store';

const owner = 'owner';
process.umask(0o077);
function requireValid(ok: unknown, message = '清单与备份内容不匹配。'): asserts ok {
  if (!ok) throw new Error(message);
}
function parse(line: string): Item {
  return JSON.parse(line, (key, value) => {
    requireValid(!['__proto__', 'constructor', 'prototype'].includes(key));
    return value;
  });
}
const windowId = (d: Item) => JSON.stringify([d.dataset, d.channel, d.start, d.end]);
const seriesId = (d: Item) =>
  JSON.stringify([d.dataset, d.channel, d.source, d.first, d.last, d.days, d.collected]);
const stamp = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;

async function daily(env: Cloudflare.Env, r: Item) {
  requireValid(Array.isArray(r.days) && r.days.length <= 5000);
  const groups = new Map<string, Item[]>(),
    dates = new Set<string>();
  for (const row of r.days) {
    const key = JSON.stringify([row.collected, row.source]);
    requireValid(stamp(row.collected) && sources.includes(row.source) && !dates.has(localDate(row.date)));
    dates.add(row.date);
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  for (const rows of groups.values()) {
    rows.sort((a, b) => a.date.localeCompare(b.date));
    let next = 0;
    while (next < rows.length) {
      const first = next++;
      const start = rows[first].date;
      while (next < rows.length && span(start, rows[next].date) <= 480) next++;
      const batch = rows.slice(first, next);
      const s = { site: r.site, dataset: r.dataset, channel: r.channel, start, end: rows[next - 1].date };
      const values = dayRows(batch, s);
      requireValid(values.length === batch.length);
      await saveResult(env, owner, s, rows[first].source, rows[first].collected, values, null, values.length);
    }
  }
}
async function unpack(env: Cloudflare.Env, r: Item, entry: Item | undefined) {
  const s: Slice = { site: r.site, dataset: r.dataset, channel: r.channel, start: r.start, end: r.end };
  validateSlice(s);
  requireValid(
    entry &&
      r.source === entry.source &&
      sources.includes(r.source) &&
      r.collected === entry.collected &&
      stamp(r.collected) &&
      entry.row_count === r.count &&
      Number.isSafeInteger(r.count) &&
      r.count >= 0 &&
      !!entry.clipped === !!r.clipped,
  );
  requireValid(
    r.encoding === 'gzip+base64url-parts' &&
      Array.isArray(r.parts) &&
      r.parts.length > 0 &&
      r.parts.length <= 26,
  );
  const zipped = Buffer.concat(
    r.parts.map((p: unknown) => {
      requireValid(typeof p === 'string' && /^[A-Za-z0-9_-]+$/.test(p) && p.length <= 375000);
      const chunk = Buffer.from(p, 'base64url');
      requireValid(chunk.toString('base64url') === p);
      return chunk;
    }),
  );
  const body = parse(gunzipSync(zipped, { maxOutputLength: 96_000_000 }).toString('utf8'));
  requireValid(body && typeof body === 'object' && !Array.isArray(body));
  const dims = dimensions[s.dataset];
  if (dims) {
    requireValid(
      Array.isArray(body.rows) &&
        body.rows.length === r.count &&
        JSON.stringify(body.dimensions) === JSON.stringify(dims),
    );
    for (const value of body.rows) rowShape(value, dims, s);
  } else requireValid(body.site_url === s.site);
  await saveResult(env, owner, s, r.source, r.collected, [], body, r.count, !!r.clipped);
}
async function restoreFile(env: Cloudflare.Env, file: string, sites: Set<string>, changes: Item) {
  const stat = statSync(file);
  requireValid(stat.isFile() && stat.size > 0 && stat.size <= 2_147_483_648);
  const input = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let manifest: Item | undefined,
    haveWork = false;
  const expected = new Map<string, Item>(),
    seenSeries = new Set<string>();
  for await (const line of input) {
    if (!line.trim()) continue;
    requireValid(line.length < 16_000_000);
    const r = parse(line);
    if (!manifest) {
      requireValid(
        r.kind === 'manifest' &&
          r.version === 1 &&
          registerSite(r.site) === r.site &&
          Array.isArray(r.windows) &&
          Array.isArray(r.days) &&
          !sites.has(r.site),
      );
      sites.add(r.site);
      for (const w of r.windows) expected.set(windowId(w), w);
      requireValid(expected.size === r.windows.length);
      manifest = r;
      continue;
    }
    requireValid(r.site === manifest.site);
    if (r.kind === 'work') {
      requireValid(!haveWork && r.version === 1 && r.stored && r.edits && Array.isArray(r.groups));
      const { notes, words, groups, topics, imports } = r.stored;
      requireValid([notes, words, groups, topics].every(Array.isArray));
      await put(
        env,
        owner,
        '@owned:v1:' + r.site,
        { notes, words, groups, topics, imports: imports || {} },
        0,
      );
      await put(env, owner, 'groups:' + r.site, r.groups, 0);
      if (Object.keys(r.edits).length) changes[r.site] = r.edits;
      haveWork = true;
    } else if (r.kind === 'daily') {
      const key = JSON.stringify([r.dataset, r.channel]);
      requireValid(!seenSeries.has(key));
      seenSeries.add(key);
      await daily(env, r);
    } else if (r.kind === 'window') {
      const key = windowId(r);
      await unpack(env, r, expected.get(key));
      expected.delete(key);
    } else requireValid(false);
  }
  requireValid(manifest && haveWork && !expected.size);
  const status = await historyStatus(env, owner, manifest.site, true);
  requireValid(
    status.windows.length === manifest.windows.length &&
      JSON.stringify(status.days.map(seriesId).sort()) === JSON.stringify(manifest.days.map(seriesId).sort()),
  );
}
async function restore() {
  const files = process.argv.slice(2);
  if (!files.length || files.length > 150) {
    console.error('用法  npm run restore -- /path/site1.jsonl [/path/site2.jsonl ...]');
    process.exitCode = 2;
    return;
  }
  const config = settings(),
    target = join(config.dir, 'studio.sqlite');
  if (['', '-wal', '-shm', '-journal'].some((ext) => existsSync(target + ext))) {
    console.error('目标库已存在，未写入。请使用全新的 DATA_DIR。');
    process.exitCode = 2;
    return;
  }
  mkdirSync(config.dir, { recursive: true, mode: 0o700 });
  const temp = mkdtempSync(join(config.dir, '.restore-'));
  let at = 0;
  try {
    const db = new Store(temp),
      sites = new Set<string>(),
      changes: Item = {};
    const env: Cloudflare.Env = { DB: db, SITE_VAULT_KEY: config.vault, SITE_OWNER_EMAIL: config.admin };
    let totals: Item;
    try {
      for (const file of files) {
        at++;
        await restoreFile(env, file, sites, changes);
      }
      await put(
        env,
        owner,
        '@sites:registry:v1',
        {
          independent: true,
          entries: [...sites].map((site) => ({ site, registered: Date.now(), origin: 'user' })),
        },
        0,
      );
      if (Object.keys(changes).length) await put(env, owner, 'workspace:changes', changes, 0);
      const count = (sql: string) => Number((db.sql.prepare(sql).get() as Item).n);
      totals = {
        sites: sites.size,
        daily: count('SELECT count(*) n FROM search_days'),
        windows: count('SELECT count(*) n FROM search_windows WHERE part=0'),
      };
      requireValid(db.sql.prepare('PRAGMA quick_check').get()?.quick_check === 'ok');
      db.sql.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE');
    } finally {
      db.close();
    }
    // Same-filesystem, atomic and fails if a server created the destination meanwhile.
    linkSync(join(temp, 'studio.sqlite'), target);
    console.log('已恢复并校验。请在启动后重新授权数据源。', totals);
  } catch {
    console.error('恢复失败，未覆盖目标数据库。请检查第 ' + at + ' 个文件、清单完整性和目标目录权限。');
    process.exitCode = 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
restore().catch(() => {
  console.error('无法打开新库，请检查 .env、运行目录和 DATA_DIR。');
  process.exitCode = 1;
});
