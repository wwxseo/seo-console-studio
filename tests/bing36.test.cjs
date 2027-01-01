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
const { bingSources } = require('../lib/seo/bing-sources.ts');
const { candidates, languageGroups, withWebRanking } = require('../components/console/bing-signals.ts');
const { encrypt } = require('../lib/seo/accounts.ts');
const { randomSecret } = require('../lib/seo/seal.ts');
const { dateAt } = require('../lib/seo/store.ts');
const site = 'https://example.org/';
const start = dateAt(-3),
  end = dateAt(-2);
test('Five-source ledger enforces scope, all channels, totals, freshness and idempotence', async (t) => {
  const table = new Map();
  const env = {
    SITE_VAULT_KEY: randomSecret(),
    DB: {
      prepare(sql) {
        return {
          bind(...v) {
            return {
              async first() {
                return table.get(v[1]);
              },
              async run() {
                const [k, value, ts, prior] = sql.startsWith('INSERT')
                  ? [v[1], v[2], v[3], 0]
                  : [v[3], v[0], v[1], v[4]];
                if ((table.get(k)?.updated || 0) !== prior) return { meta: { changes: 0 } };
                table.set(k, { value, updated: ts });
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  };
  const key = '@bindings:' + site;
  table.set(key, {
    value: JSON.stringify({
      bing: { sealed: await encrypt(env, 'u', key + '|bing', { sites: [site], token: 'example' }) },
    }),
    updated: 1,
  });
  const orig = global.fetch;
  t.after(() => (global.fetch = orig));
  let extra = 0,
    offline = false;
  global.fetch = async (url) => {
    const u = new URL(url);
    if (offline) return new Response('', { status: 403 });
    if (u.pathname.endsWith('GetRankAndTrafficStats'))
      return Response.json({
        d: [
          { Date: start, Clicks: 5, Impressions: 102 },
          { Date: end, Clicks: 4 + extra, Impressions: 98 },
        ],
      });
    if (u.pathname.endsWith('GetQueryPageStats') && u.searchParams.get('query') === 'hello & hi')
      return Response.json({
        d: [
          { Date: start, Query: site + 'page', Clicks: 8, Impressions: 99, AvgImpressionPosition: 3 },
          { Date: start, Query: 'https://other.example/', Clicks: 1, Impressions: 99 },
          { Date: dateAt(-6), Query: site + 'outside', Clicks: 1, Impressions: 50 },
        ],
      });
    if (u.pathname.endsWith('GetPageQueryStats') && u.searchParams.get('page') === site + 'page')
      return Response.json({
        d: [{ Date: end, Query: 'related', Clicks: 4, Impressions: 98, AvgImpressionPosition: 7 }],
      });
    throw Error('wrong request');
  };
  const files = ['News', 'WebAndChat', 'Images', 'Videos', 'Knowledge'].map((k, i) => ({
    name: 'example.org_SearchPerformanceOverview_' + k + '_' + dateAt().replaceAll('-', '_') + ' (1).csv',
    text:
      '日期,点击次数,印象数,平均排名\n' +
      start +
      ',' +
      (i === 1 ? '3,100,3' : i === 2 ? '2,2,6' : '0,0,') +
      '\n' +
      end +
      ',' +
      (i === 1 ? '4,98,10' : '0,0,'),
  }));
  const call = (kind, fields = {}) =>
    bingSources(env, 'u', { kind, site_url: site, bing_site: site, ...fields });
  assert.equal((await call('read')).snapshot, null);
  await assert.rejects(call('read', { bing_site: 'https://another.example/' }));
  await assert.rejects(call('sync', { files: files.slice(1) }));
  await assert.rejects(call('sync', { files: [...files.slice(0, 4), files[0]] }));
  await assert.rejects(call('sync', { files: files.map((x) => ({ ...x, name: 'other' + x.name })) }));
  await assert.rejects(
    call('sync', {
      files: files.map((x) => ({ ...x, name: x.name.replace(dateAt().replaceAll('-', '_'), '2000_01_01') })),
    }),
  );
  await assert.rejects(
    call('sync', {
      files: files.map((x, i) => (i === 0 ? { ...x, text: x.text.replace(start, dateAt(-4)) } : x)),
    }),
  );
  assert.equal((await call('sync', { files })).changed, 2);
  assert.equal((await call('sync', { files })).changed, 0);
  const { snapshot: s } = await call('read');
  assert.equal(s.channels.images[0].position, null);
  assert.equal(s.channels.images[1].clicks, 0);
  assert.equal(s.clicks, 9);
  assert.equal(s.channels.web[1].position, 10);
  assert.ok(![...table.values()].some((r) => r.value.includes(start)));
  extra = 1;
  const revised = files.map((f) => ({
    ...f,
    text: f.text.replace('4,98,10', '4,98,15').replace('3,100,3', '3,100,5'),
  }));
  assert.deepEqual((await call('sync', { files: revised })).skipped, [end]);
  assert.deepEqual(
    (await call('read')).snapshot.channels.web.map((r) => r.position),
    [5, 10],
  );
  offline = true;
  await assert.rejects(call('sync', { files }));
  assert.equal((await call('read')).snapshot.clicks, 5);
  offline = false;
  const args = { start, end, by: 'query', value: 'hello & hi' };
  assert.deepEqual(
    (await call('related', args)).rows.map((r) => r.text),
    [site + 'page'],
  );
  assert.equal(
    (await call('related', { ...args, by: 'page', value: site + 'page' })).rows[0].text,
    'related',
  );
  await assert.rejects(call('related', { ...args, by: 'page', value: 'https://other.example/' }));
});
test('Report coverage and weights never mix Web and sample ranks', () => {
  const daily = [
    { date: start, impressions: 7 },
    { date: end, impressions: 20 },
  ];
  const a = { daily, period: { start, end }, summary: { position: 4 }, position_source: 'pages' };
  const web = [
    { date: start, impressions: 5, position: 2 },
    { date: end, impressions: 15, position: 6 },
  ];
  assert.equal(withWebRanking(a, web.slice(1)), a);
  const b = withWebRanking(a, web);
  assert.equal(b.summary.position, 5);
  assert.equal(b.position_source, 'web');
  assert.equal(a.summary.position, 4);
});
test('Weekly signals exclude invalid CTR, distinguish missing weeks and group exact localized paths', () => {
  const rows = [
    { text: site + 'blogs/a', impressions: 210, clicks: 3, position: 8, trend: [12, 9, 4] },
    { text: site + 'fr-ca/blogs/a', impressions: 120, clicks: 4, position: 12, status: 'new' },
    { text: site + 'ja/blogs/b', impressions: 110, clicks: 111, position: 5 },
    { text: site + 'pages/b', clicks: null, impressions: null },
  ];
  for (const [mode, n] of Object.entries({ issues: 1, decline: 1, rank: 2, ctr: 1, new: 1 }))
    assert.equal(candidates(rows, mode).length, n);
  assert.equal(candidates([{ ...rows[0], trend: [9, null, 0] }], 'decline').length, 0);
  const groups = languageGroups(rows);
  assert.deepEqual(groups[0].locales, ['默认', 'fr-ca']);
  assert.equal(groups[0].clicks, 7);
});
