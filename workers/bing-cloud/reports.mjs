export const reportUrl = (site) =>
  'https://www.bing.com/webmasters/searchperf?siteUrl=' + encodeURIComponent(site);
const sources = [
  ['WebAndChat', /^(Web\s*和聊天|Web\s*(?:&|and)\s*Chat)$/i],
  ['Images', /^(图片|Images?)$/i],
  ['News', /^(资讯|News)$/i],
  ['Videos', /^(视频|Videos?)$/i],
  ['Knowledge', /^(知识面板|Knowledge\s*Panel)$/i],
];
export const hasDashboard = (page) =>
  page
    .getByText(/^(30\s*日|30\s*days)$/i)
    .first()
    .waitFor({ state: 'visible', timeout: 14000 })
    .then(
      () => true,
      () => false,
    );
export async function collect(page, site) {
  page.setDefaultTimeout(12000);
  await page.goto(reportUrl(site), { waitUntil: 'domcontentloaded', timeout: 25000 });
  if (!(await hasDashboard(page))) {
    const login = await page
      .getByText(/^(登录|Sign in|Log in)$/i)
      .first()
      .isVisible();
    throw Error(login || /login|signin|\/auth/i.test(page.url()) ? 'login' : 'unavailable');
  }
  await page
    .getByText(/^(30\s*日|30\s*days)$/i)
    .first()
    .click();
  const files = [];
  for (const [code, label] of sources) {
    const filter = page.getByLabel(/^(筛选条件|Filter(s)?|Filter by)$/i).first();
    if (await filter.evaluate((el) => el.tagName === 'SELECT')) {
      const index = (await filter.locator('option').allTextContents()).findIndex((s) => label.test(s.trim()));
      if (index < 0) throw Error('format');
      await filter.selectOption({ index });
    } else {
      await filter.click();
      await page
        .getByRole('option', { name: label })
        .or(page.getByRole('menuitem', { name: label }))
        .or(page.getByText(label, { exact: true }))
        .filter({ visible: true })
        .first()
        .click();
    }
    await page.waitForTimeout(1200);
    await page
      .locator('[aria-busy=true]:visible,[role=progressbar]:visible')
      .first()
      .waitFor({ state: 'hidden' });
    if (new URL(page.url()).origin !== 'https://www.bing.com') throw Error('login');
    // Browser Run has no local filesystem. Read only the overview CSV produced by this download.
    await page.evaluate(() => {
      const a = HTMLAnchorElement.prototype,
        original = a.click;
      window.__studioCsv = null;
      a.click = function (...args) {
        const name = this.download;
        if (/_SearchPerformanceOverview_.*\.csv$/i.test(name) && /^(blob:|data:)/.test(this.href)) {
          a.click = original;
          fetch(this.href)
            .then((r) => r.text())
            .then((text) => {
              window.__studioCsv = { name, text };
            })
            .catch(() => {});
          return;
        }
        return original.apply(this, args);
      };
    });
    const file = page
      .waitForFunction(() => window.__studioCsv, null, { timeout: 12000 })
      .then((x) => x.jsonValue());
    const download = page.waitForEvent('download', { timeout: 12000 }).then(async (d) => {
      const stream = await d.createReadStream(),
        decoder = new TextDecoder();
      let text = '';
      for await (const chunk of stream) {
        text += decoder.decode(chunk, { stream: true });
        if (text.length > 118000) throw Error('format');
      }
      return { name: d.suggestedFilename(), text: text + decoder.decode() };
    });
    const data = Promise.any([file, download]);
    data.catch(() => {});
    await page.getByRole('button', { name: /^(下载|Download)$/i }).click();
    const { name, text } = await data;
    const prefix = new URL(site).hostname + '_SearchPerformanceOverview_' + code + '_';
    if (
      !name.toLowerCase().startsWith(prefix.toLowerCase()) ||
      !name.endsWith('.csv') ||
      !text ||
      text.length > 118000
    )
      throw Error('format');
    files.push({ name, text });
  }
  return files;
}

// Use only the explicit verdict for the requested URL. Ignore live crawl tests and snippets.
export function verdict(text) {
  const yes =
    /^(URL is (?:on Bing|indexed(?: successfully)?|indexed by Bing|in Bing)|此?URL 已(?:被 Bing )?(?:编入索引|收录)|URL 已在 Bing 上)[.!。！]?$/i;
  const no =
    /^(URL is not (?:on Bing|indexed|indexed by Bing|in Bing)|此?URL (?:尚未|未)(?:被 Bing )?(?:编入索引|收录)|URL 不在 Bing 上)[.!。！]?$/i;
  const lines = text.split('\n').map((l) => l.trim());
  const a = lines.some((l) => yes.test(l)),
    b = lines.some((l) => no.test(l));
  return a === b ? 'unknown' : a ? 'indexed' : 'not_indexed';
}
export async function inspect(ctx, site, paths) {
  const statuses = {};
  await Promise.all(
    paths.map(async (path) => {
      if (
        !/^\/(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*\/)?(?:blogs\/[^/]+\/[^/]+|pages\/[^/]+)$/i.test(path) ||
        /[?#\\]/.test(path)
      )
        return;
      const url = new URL(path, site);
      if (url.origin !== new URL(site).origin || url.pathname !== path) return;
      const p = await ctx.newPage();
      try {
        p.setDefaultTimeout(11000);
        await p.goto('https://www.bing.com/webmasters/urlinspection?siteUrl=' + encodeURIComponent(site), {
          waitUntil: 'domcontentloaded',
          timeout: 16000,
        });
        if (new URL(p.url()).origin !== 'https://www.bing.com') return;
        const input = p
          .getByPlaceholder(/(inspect|enter|检查|输入).*(URL|网址)/i)
          .or(p.getByRole('textbox', { name: /inspect.*url|检查.*网址/i }))
          .first();
        await input.fill(url.href);
        await input.press('Enter');
        const report = p.getByRole('main');
        await report
          .getByText(/^(URL is (?:not )?(?:on Bing|indexed|in Bing)|此?URL (已|尚未|未|不在))/i)
          .first()
          .waitFor();
        const text = await report.innerText();
        if (new URL(p.url()).origin === 'https://www.bing.com' && text.split(/\s+/).includes(url.href))
          statuses[path] = verdict(text);
      } catch {
      } finally {
        await p.close().catch(() => {});
      }
    }),
  );
  return statuses;
}
