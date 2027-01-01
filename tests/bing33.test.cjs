const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  ts = require('typescript');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );
const { rankSample, rankedTraffic } = require('../lib/seo/bing-rank.ts');
const { eligible, contentMaps, versions, planBatch } = require('../lib/seo/indexnow-plan.ts');
const { monthsInDays, parseBingReport } = require('../components/console/bing-import.ts');
const site = 'https://example.com/';
test('Bing preserves traffic and weights one position population before truncation', () => {
  const period = { start: '2026-12-01', end: '2026-12-28' },
    date = (x) => x;
  const point = (i, n, p) => ({ Date: '2026-12-' + i, Impressions: n, AvgImpressionPosition: p });
  const p = [point(11, 90, 5), point(11, 10, 10), point(18, 100, 2.5), point(18, 3, 0), point(30, 300, 11)];
  const q = [point(11, 10, 11)];
  const s = rankSample([], p, q, period, date);
  assert.deepEqual([s.position, s.weight, s.source, s.points.size], [4, 200, 'pages', 2]);
  const r = rankedTraffic(
    [
      { date: '2026-12-11', impressions: 900 },
      { date: '2026-12-12', clicks: 0 },
    ],
    s,
    period,
  );
  assert.deepEqual(
    r.map((d) => [d.position, d.impressions]),
    [
      [5.5, 900],
      [null, undefined],
      [2.5, null],
    ],
  );
  assert.equal(rankSample([], [], q, period, date).source, 'queries');
  assert.equal(rankSample(q, p, [], period, date).source, 'traffic');
  assert.equal(rankSample([], [], [], period, date).position, null);
});
test('Only same-domain article/page maps and distinct clean language URLs are tracked', () => {
  const names = [
    'sitemap_articles_1.xml',
    'fr-ca/sitemap_pages_2.xml?from=1&to=3',
    'sitemap_products_1.xml',
    'sitemap_blogs_1.xml',
    'sitemap_collections_1.xml',
  ];
  assert.deepEqual(
    contentMaps(
      site,
      names.map((n) => site + n),
    ),
    names.slice(0, 2).map((n) => site + n),
  );
  for (const p of [
    'fr/products/a',
    'collections/b',
    'blogs/guide',
    'pages/abc?track=1',
    'pages/a#part',
    'fr/pages/a%2Fb',
    'ja/blogs/guide/x/comments',
  ])
    assert.equal(eligible(site, site + p), '');
  assert.equal(eligible(site, 'https://example.net/pages/a'), '');
  const xml =
    '<urlset>' +
    ['blogs/g/a', 'fr-ca/blogs/g/a', 'zh-Hant/pages/a', 'products/x', 'blogs/g/a']
      .map(
        (p) =>
          '<url><loc>' +
          site +
          p +
          '</loc><lastmod>2026-12-11</lastmod><image:loc>https://example.com/pages/ads</image:loc></url>',
      )
      .join('') +
    '</urlset>';
  const v = versions(site, xml);
  assert.equal(Object.keys(v).length, 3);
  const first = planBatch(undefined, v);
  assert.equal(first.pending, 0);
  assert.equal(planBatch(first.next, v).pending, 0);
  const delta = planBatch(first.next, {
    ...v,
    '/fr-ca/blogs/g/a': Date.parse('2026-12-13'),
    '/pages/a': 0,
    '/blogs/g/a': 0,
  });
  assert.deepEqual([delta.pending, delta.fresh, delta.changed], [2, 1, 1]);
  assert.equal(planBatch({ ...delta.next, ...delta.batch }, v).pending, 0);
  const many = Object.fromEntries(Array.from({ length: 145 }, (_, i) => ['/pages/p' + i, 1]));
  const batch = planBatch({}, many);
  assert.equal(Object.keys(batch.batch).length, 100);
  assert.equal(planBatch({ ...batch.next, ...batch.batch }, many).pending, 45);
  assert.throws(() => versions(site, xml.slice(0, -4)));
});
test('Official CSV accepts localized headers, quoted thousands, true zero and missing rank', () => {
  const [row] = parseBingReport('\uFEFF日期,总点击次数,总印象数,平均排名\n2026/3/1,0,"1,280",—');
  assert.deepEqual(row, { date: '2026-03-01', clicks: 0, impressions: 1280, ctr: 0, position: null });
  assert.equal(
    parseBingReport('Date;Clicks;Impressions;Avg. Position\n12/25/2026;12;24;4.6')[0].position,
    4.6,
  );
  assert.throws(() => parseBingReport('Date,Clicks,Impressions\n2026-02-30,1,2'));
  assert.throws(() => parseBingReport('Date,Clicks,Impressions\n2026-02-12,1,2\n2026-02-12,3,4'));
  assert.equal(monthsInDays('2024-02-29', 24), 731);
  assert.equal(monthsInDays('2024-05-31', 3), 92);
});
test('Integration: verified root, first-run silence, manual/cron CAS, pending, backoff and pause', async (t) => {
  const { indexNow, runIndexNow } = require('../lib/seo/indexnow.ts');
  const { encrypt } = require('../lib/seo/accounts.ts');
  const { randomSecret } = require('../lib/seo/seal.ts');
  const table = new Map();
  const ledger = new (require('node:sqlite').DatabaseSync)(':memory:');
  ledger.exec(require('node:fs').readFileSync(require('node:path').join(__dirname,'../drizzle/0002_loose_rattler.sql'),'utf8'));
  t.after(()=>ledger.close());
  const db = {
    async batch(stmts) {return Promise.all(stmts.map(stmt=>stmt.run()))},
    prepare(sql) {
      if (sql.includes('indexnow_receipts')) {
        const run=(...args)=>({meta:ledger.prepare(sql).run(...args)});
        return {run, bind:(...args)=>({run:()=>run(...args)})}
      }
      return {
        bind(...values) {
          return {
            async first() {
              return table.get(values[1]) || null;
            },
            async run() {
              const insert = sql.includes('INSERT'),
                [k, value, updated, v] = insert
                  ? [values[1], values[2], values[3], 0]
                  : [values[3], values[0], values[1], values[4]];
              const ok = (table.get(k)?.updated || 0) === v;
              if (ok) table.set(k, { value, updated });
              return { meta: { changes: ok ? 1 : 0 } };
            },
          };
        },
      };
    },
  };
  const key = 'demoIndexNow42',
    env = { SITE_VAULT_KEY: randomSecret(), DB: db, STUDIO_INDEXNOW: JSON.stringify({ site, key }) };
  const put = (k, v) => table.set(k, { value: JSON.stringify(v), updated: 1 });
  put('@sites:registry:v1', { entries: [{ site }] });
  put('@bindings:' + site, {
    bing: { sealed: await encrypt(env, 'owner', '@bindings:' + site + '|bing', { sites: [site] }) },
  });
  let pages = ['blogs/g/a', 'ja/blogs/g/a', 'products/example'],
    posts = [],
    http = 202,
    broken = false;
  const original = global.fetch;
  t.after(() => (global.fetch = original));
  global.fetch = async (url, o) => {
    if (!new Headers(o.headers).get('User-Agent')?.includes('SearchConsoleStudio'))
      return new Response(null, { status: 403 });
    if (url === site + key + '.txt')
      return new Response(null, {
        status: 301,
        headers: { Location: '/cdn/shop/files/' + key + '.txt?v=1' },
      });
    if (url === site + 'cdn/shop/files/' + key + '.txt?v=1') return new Response(key);
    if (url === site + 'sitemap.xml')
      return new Response(
        '<sitemapindex><sitemap><loc>' + site + 'sitemap_articles_1.xml</loc></sitemap></sitemapindex>',
      );
    if (url === site + 'sitemap_articles_1.xml')
      return new Response(
        broken
          ? 'offline'
          : '<urlset>' + pages.map((p) => '<url><loc>' + site + p + '</loc></url>').join('') + '</urlset>',
      );
    assert.equal(url, 'https://api.indexnow.org/indexnow');
    assert.equal(o.method, 'POST');
    posts.push(JSON.parse(o.body).urlList);
    return new Response(null, { status: http });
  };
  const run = (action = 'scan') => indexNow(env, 'owner', { site, action, confirmed: true });
  await assert.rejects(() => indexNow(env, 'owner::sub', { site, action: 'scan', confirmed: true }));
  await assert.rejects(() => indexNow(env, 'owner', { site, action: 'scan' }));
  const good = global.fetch;
  global.fetch = async () => new Response(null, { status: 403 });
  await runIndexNow(env, 'owner');
  assert.equal((await run('status')).history[0].status, 403);
  assert.equal((await run('status')).baseline, false);
  await assert.rejects(() => run('baseline'));
  const storageKey = '@indexnow:' + site;
  put(storageKey, { ...JSON.parse(table.get(storageKey).value), checked: Date.now() - 61000 });
  global.fetch = good;
  assert.equal((await run('baseline')).total, 2);
  assert.deepEqual(posts, []);
  pages.push('es/pages/new', 'ja/products/a');
  await run('baseline');
  assert.equal(posts.length, 0);
  await runIndexNow(env, 'owner');
  assert.equal(posts.length, 0);
  await Promise.allSettled([run(), run()]);
  assert.deepEqual(posts, [[site + 'es/pages/new']]);
  assert.equal((await run('status')).history[0].status, 202);
  await run();
  assert.equal(posts.length, 1);
  await run('pause');
  pages.push('fr/pages/new');
  await run();
  assert.equal(posts.length, 1);
  broken = true;
  assert.equal((await run('enable')).history[0].state, 'map');
  broken = false;
  http = 429;
  const limited = await run('enable');
  assert.equal(limited.pending, 1);
  await assert.rejects(() => run());
  assert.equal(posts.length, 2);
  assert.deepEqual(ledger.prepare('SELECT state FROM indexnow_receipts ORDER BY at').all().map(x=>x.state),['pending','failed']);
  assert.ok(!JSON.stringify(await run('status')).includes(key));
});
