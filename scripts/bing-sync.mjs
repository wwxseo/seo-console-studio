// Optional local runner. Use a separate profile, never attach to an everyday Chrome session.
import { resolve, join, basename } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const home = resolve(homedir(), '.seo-studio-bing');
const require = createRequire(join(home, 'package.json'));
const flags = new Set(process.argv.slice(2));
const { STUDIO_URL, BING_SITE, STUDIO_SITE = BING_SITE } = process.env;
if (!STUDIO_URL || !BING_SITE) throw Error('Set STUDIO_URL and BING_SITE first.');
const base = new URL(STUDIO_URL),
  site = new URL(BING_SITE);
if (
  (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) ||
  base.username ||
  base.password ||
  base.search ||
  base.hash ||
  site.protocol !== 'https:' ||
  site.username ||
  site.password ||
  site.hash ||
  site.search
)
  throw Error('Invalid origin or site.');
const report = 'https://www.bing.com/webmasters/searchperf?siteUrl=' + encodeURIComponent(site.href);
const studio = new URL('/app', base);
studio.searchParams.set('site', STUDIO_SITE);
studio.searchParams.set('tab', 'bing');
studio.searchParams.set('days', '30');
mkdirSync(home, { recursive: true, mode: 0o700 });
const profile = join(home, 'profile');
if (!flags.has('--setup') && !existsSync(profile))
  throw Error('Run --setup to sign in with the isolated browser.');
const { chromium } = require('playwright');
const sources = [
  ['WebAndChat', /^(Web\s*和聊天|Web\s*(?:&|and)\s*Chat)$/i],
  ['Images', /^(图片|Images?)$/i],
  ['News', /^(资讯|News)$/i],
  ['Videos', /^(视频|Videos?)$/i],
  ['Knowledge', /^(知识面板|Knowledge\s*Panel)$/i],
];

async function run() {
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: !flags.has('--setup') && !flags.has('--headed'),
    locale: 'zh-CN',
    acceptDownloads: true,
  });
  const folder = mkdtempSync(join(tmpdir(), 'bing-daily-'));
  try {
    const bing = ctx.pages()[0] || (await ctx.newPage()),
      app = await ctx.newPage();
    await Promise.all([
      bing.goto(report, { waitUntil: 'domcontentloaded' }),
      app.goto(studio.href, { waitUntil: 'domcontentloaded' }),
    ]);
    if (flags.has('--setup')) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        await rl.question('请在独立窗口登录 Bing 和工作台。完成后按回车核对并首次同步。');
      } finally {
        rl.close();
      }
      await bing.goto(report, { waitUntil: 'domcontentloaded' });
      await app.goto(studio.href, { waitUntil: 'domcontentloaded' });
    }
    const scope = app.locator('[data-bing-host]');
    await scope.waitFor({ timeout: 60000 });
    if (
      new URL(app.url()).origin !== base.origin ||
      new URL(await scope.getAttribute('data-bing-host')).href !== site.href
    )
      throw Error('Studio property mismatch');
    const thirty = bing.getByText(/^(30\s*日|30\s*days)$/i, { exact: true }).first();
    await thirty.click();
    const files = [];
    for (const [code, label] of sources) {
      const filter = bing.getByLabel(/^(筛选条件|Filter(s)?|Filter by)$/i).first();
      if ((await filter.evaluate((el) => el.tagName)) === 'SELECT') {
        const ix = (await filter.locator('option').allTextContents()).findIndex((s) => label.test(s.trim()));
        if (ix < 0) throw Error('Source unavailable');
        await filter.selectOption({ index: ix });
      } else {
        await filter.click();
        await bing
          .getByRole('option', { name: label })
          .or(bing.getByRole('menuitem', { name: label }))
          .or(bing.getByText(label, { exact: true }))
          .filter({ visible: true })
          .first()
          .click();
      }
      await bing
        .locator('[aria-busy=true]:visible,[role=progressbar]:visible')
        .first()
        .waitFor({ state: 'hidden' });
      await sleep(1200);
      if (new URL(bing.url()).origin !== 'https://www.bing.com') throw Error('Unexpected origin');
      const [download] = await Promise.all([
        bing.waitForEvent('download'),
        bing.getByRole('button', { name: /^(下载|Download)$/i }).click(),
      ]);
      const name = basename(download.suggestedFilename());
      if (
        !name
          .toLowerCase()
          .startsWith((site.hostname + '_SearchPerformanceOverview_' + code + '_').toLowerCase()) ||
        !name.endsWith('.csv')
      )
        throw Error('Wrong source or property');
      const file = join(folder, name);
      await download.saveAs(file);
      files.push(file);
    }
    if (new URL(app.url()).origin !== base.origin) throw Error('Studio session expired');
    await scope.locator('input[type=file][multiple]').setInputFiles(files);
    await scope.locator('[data-bing-receipt=saved]').waitFor({ timeout: 60000 });
    if (await scope.locator('details[open]').count()) throw Error('Review delayed or unreconciled dates');
    const receipt = await scope.locator('[role=status]').innerText();
    await app.reload({ waitUntil: 'domcontentloaded' });
    await scope.locator('.bs-sources button:nth-child(5)').waitFor({ timeout: 60000 });
    console.log(new Date().toISOString(), receipt);
  } finally {
    await ctx.close();
    rmSync(folder, { recursive: true, force: true });
  }
}
do {
  try {
    await run();
  } catch {
    console.error(new Date().toISOString(), '同步未通过，请检查登录、站点选择、报表格式和核对结果。');
    if (!flags.has('--daily')) process.exitCode = 1;
  }
  if (!flags.has('--daily')) break;
  await sleep(86400000);
} while (true);
