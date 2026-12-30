import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { settings } from './config';
import { accounts, getAccount } from '../lib/seo/accounts';
import { Store } from './store';
import { network } from './network';
import { jobsFor, plans, sources, type Provider, type Plan } from './collection-plan';
import { dateAt, localDate } from '../lib/seo/store';
import { registerSite, registry } from '../lib/seo/source-router';
import { readKey } from '../lib/seo/connections';
import { ingestWindow } from '../lib/seo/ingestion';
import { forgetReports } from '../lib/seo/browser-reads';
import { refreshSearchHistory } from '../lib/seo/refresh';
import { Issue } from '../lib/seo/provider';

const usage =
  'npm run collect -- --site https://example.com/ [--account name] [--source gsc|bing|yandex|all] [--end YYYY-MM-DD] [--plan core|detail|months] [--dry-run]\nnpm run refresh -- [--account name] [--status | --retry]';
async function main() {
  process.umask(0o077);
  const { values: v } = parseArgs({
    strict: true,
    options: {
      site: { type: 'string' },
      account: { type: 'string' },
      source: { type: 'string', default: 'all' },
      end: { type: 'string' },
      plan: { type: 'string', default: 'core' },
      'dry-run': { type: 'boolean' },
      all: { type: 'boolean' },
      status: { type: 'boolean' },
      retry: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (v.help) {
    console.log(usage);
    return;
  }
  if (
    (v.all
      ? v.site !== undefined ||
        v.end !== undefined ||
        v['dry-run'] ||
        v.source !== 'all' ||
        v.plan !== 'core' ||
        (v.status && v.retry)
      : !v.site || v.retry || v.status) ||
    (v.account !== undefined && !v.account.trim()) ||
    !plans.includes(v.plan as Plan) ||
    !(v.source === 'all' || sources.includes(v.source as Provider))
  )
    throw Error();
  const site = v.site ? registerSite(v.site) : '',
    end = localDate(v.end || dateAt(-2));
  if (end > dateAt()) throw Error();
  const selected = sources.filter((p) => v.source === 'all' || p === v.source);
  const plan = v.plan as Plan;
  if (v['dry-run']) {
    const jobs = jobsFor(plan, selected, end);
    if (!jobs.length) throw Error();
    for (const j of jobs) console.log(j.provider, j.dataset, j.start, j.end);
    console.log('仅预览。共 ' + jobs.length + ' 项，实际采集只读取已连接的平台。');
    return;
  }
  const config = settings();
  if (!existsSync(join(config.dir, 'studio.sqlite'))) throw Error();
  const db = new Store(config.dir),
    dispatcher = network(false);
  try {
    const env: Cloudflare.Env = { DB: db, SITE_OWNER_EMAIL: config.admin, SITE_VAULT_KEY: config.vault };
    let owner = 'owner';
    if (v.account !== undefined) {
      const profile = (await accounts(env, owner, { action: 'list' })).accounts.find(
        (x) => x.local && !x.disabled && x.name === v.account!.trim(),
      );
      if (!profile) {
        console.error('未找到已启用的独立账号，请核对名称。');
        process.exitCode = 2;
        return;
      }
      owner = (await getAccount(env, owner, profile.id)).id;
    }
    if (v.all) {
      const refresh = (action: 'status' | 'next' | 'retry') => refreshSearchHistory(env, owner, { action });
      let info = await refresh('status');
      const day = info.day,
        budget = info.total;
      if (!v.status) {
        if (v.retry && info.retryable) info = await refresh('retry');
        for (let i = 0; i < budget && info.state === 'pending' && info.day === day && dateAt() === day; i++) {
          const previous = info.complete + info.failed;
          info = await refresh('next');
          if (info.complete + info.failed <= previous) break;
        }
        if (info.state !== 'completed' || info.day !== day)
          process.exitCode = info.state === 'no_connections' ? 2 : 1;
      }
      console.log(JSON.stringify(info));
      return;
    }
    if (!(await registry(env, owner)).value.entries.some((x) => x.site === site)) {
      console.error('请先在所选账号的数据中心登记该属性。');
      process.exitCode = 2;
      return;
    }
    const keys = (await readKey(env, owner, site)).value;
    const enabled = selected.filter((p) => keys[p]?.sealed && !keys[p].disabled);
    const jobs = jobsFor(plan, enabled, end);
    if (!jobs.length) {
      console.error('没有匹配的授权，请先连接对应的官方平台。');
      process.exitCode = 2;
      return;
    }
    let ok = 0,
      failed = 0;
    for (const job of jobs) {
      try {
        const r = await ingestWindow(env, owner, { ...job, site, action: 'sync', mode: 'direct' });
        console.log(job.dataset, job.start, job.end, r.state, r.count);
        ok++;
      } catch (e) {
        const code = e instanceof Issue ? e.status : 500;
        failed++;
        console.error(job.dataset, '采集失败', code);
        if ([401, 403, 429].includes(code)) break;
      }
    }
    if (ok) await forgetReports(env, owner);
    if (failed) process.exitCode = 1;
    console.log(
      '完成 ' + ok + ' 项，失败 ' + failed + ' 项，未执行 ' + (jobs.length - ok - failed) + ' 项。',
    );
  } finally {
    db.close();
    await dispatcher.close();
  }
}
main().catch(() => {
  console.error('检查参数、数据库与账号配置。\n' + usage);
  process.exitCode = 2;
});
