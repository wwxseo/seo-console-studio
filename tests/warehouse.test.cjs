'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { createHash, randomUUID } = require('node:crypto');
const catalog = require('../lib/seo/schema.json');
require.extensions['.ts'] = (m, file) => {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
  }).outputText;
  m._compile(output, file);
};
const { randomSecret } = require('../lib/seo/seal.ts');
const { handle } = require('../lib/seo/backend.ts');
const { check, runTool, tools, writes } = require('../lib/seo/provider.ts');
const origin = 'https://example.test';
const owner = { 'x-workspace-user-id': 'u1', 'x-workspace-user-email': 'test@example.test' };
const site_url = 'https://www.example.com/';
const argsFor = {
  get_migration_compare: { old_site: site_url, migration_date: '2026-05-05' },
  get_core_update_impact: { update_date: '2026-05-02', update_end: '2026-05-09' },
  get_page_detail: { page_url: site_url + 'news' },
  get_query_detail: { query: 'example' },
  inspect_urls: { urls: [site_url] },
  add_rank_tracking_keywords: { keywords: ['example', 'example 2'] },
  create_note: {
    title: 'Page title changed',
    note_date: '2026-05-12',
    page_scope: 'specific',
    page_urls: [site_url],
    shared: false,
  },
  save_topic_clusters: {
    clusters: [{ name: 'News', rules: ['news', { type: 'prefix', value: 'today' }], exclude: [] }],
  },
};
function parameters(t) {
  return { ...('site_url' in t.inputSchema.properties ? { site_url } : {}), ...argsFor[t.name] };
}
function environment() {
  const sql = new DatabaseSync(':memory:');
  const migration = fs
    .readdirSync(path.resolve(__dirname, '../drizzle'))
    .filter((p) => p.endsWith('.sql'))
    .sort();
  migration.forEach((p) => sql.exec(fs.readFileSync(path.resolve(__dirname, '../drizzle', p), 'utf8')));
  const db = {
    prepare(statement) {
      const stmt = sql.prepare(statement);
      return {
        bind(...values) {
          return {
            async all() {
              return { results: stmt.all(...values) };
            },
            async first() {
              return stmt.get(...values) ?? null;
            },
            async run() {
              if (/^\s*select\s/i.test(statement)) return this.all();
              return { meta: { changes: Number(stmt.run(...values).changes) } };
            },
          };
        },
      };
    },
    async batch(queries) {
      let all = [];
      sql.exec('BEGIN');
      try {
        for (const q of queries) all.push(await q.run());
        sql.exec('COMMIT');
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
      return all;
    },
  };
  return {
    DB: db,
    SITE_OWNER_EMAIL: owner['x-workspace-user-email'],
    SITE_BOOTSTRAP: '{}',
    SITE_VAULT_KEY: randomSecret(),
    sql,
  };
}
function call(env, uri, data, extra = {}, user = owner) {
  const method = data === undefined ? 'GET' : 'POST';
  return handle(
    new Request(origin + uri, {
      method,
      headers: {
        ...user,
        ...(method === 'POST'
          ? { 'content-type': 'application/json', ...(!uri.startsWith('/mcp') ? { origin } : {}) }
          : {}),
        ...extra,
      },
      ...(method === 'POST' ? { body: JSON.stringify(data) } : {}),
    }),
    env,
  );
}

const token = 'synthetic-mock-credential-338';
const historyDay = '2026-12-20';
const sample = {
  site: site_url,
  channel: 'web',
  dataset: 'performance',
  start: '2026-12-01',
  end: '2026-12-28',
};
const network = [];
const forbidden = [];
let offline = false;
const searchPayload = [];
global.fetch = async (url, init) => {
  const u = new URL(url),
    path = u.pathname;
  network.push(u.hostname);
  if (
    offline ||
    ![
      'www.googleapis.com',
      'searchconsole.googleapis.com',
      'ssl.bing.com',
      'api.webmaster.yandex.net',
    ].includes(u.hostname)
  ) {
    forbidden.push(u.hostname);
    throw Error('unexpected host');
  }
  if (u.hostname === 'www.googleapis.com') {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token);
    if (path.endsWith('/sitemaps')) return Response.json({ sitemap: [{ path: site_url + 'sitemap.xml' }] });
    if (!path.endsWith('/searchAnalytics/query'))
      return Response.json({ siteUrl: site_url, permissionLevel: 'siteFullUser' });
    const b = JSON.parse(init.body);
    searchPayload.push(b);
    const record = {
      date: b.endDate,
      page: site_url + 'news',
      query: 'example',
      country: 'usa',
      device: 'MOBILE',
      searchAppearance: 'VIDEO',
    };
    return Response.json({
      rows:
        b.startRow > 0
          ? []
          : [
              {
                keys: b.dimensions.map((d) => record[d]),
                clicks: 6,
                impressions: 60,
                position: 7.25,
                ctr: 0.1,
              },
            ],
    });
  }
  if (u.hostname === 'searchconsole.googleapis.com')
    return Response.json({
      inspectionResult: { indexStatusResult: { verdict: 'PASS', coverageState: 'Indexed' } },
    });
  if (u.hostname === 'ssl.bing.com') {
    assert.equal(u.searchParams.get('apikey'), token);
    const data = {
      GetUserSites: [{ Url: site_url, IsVerified: true }],
      GetRankAndTrafficStats: [{ Date: historyDay, Clicks: 7, Impressions: 30, AvgImpressionPosition: 3 }],
      GetCrawlStats: [
        {
          Date: historyDay,
          CrawledPages: 20,
          Code2xx: 18,
          Code301: 2,
          Code302: 0,
          Code4xx: 0,
          Code5xx: 0,
          InIndex: 580,
        },
      ],
    };
    return Response.json({ d: data[path.split('/').at(-1)] || [] });
  }
  assert.equal(new Headers(init.headers).get('authorization'), 'OAuth ' + token);
  if (path.endsWith('/user')) return Response.json({ user_id: 13 });
  if (path.endsWith('/hosts'))
    return Response.json({
      hosts: [{ verified: true, ascii_host_url: site_url, host_id: 'https:www.example.com:443' }],
    });
  if (path.endsWith('/query-analytics/list')) {
    const b = JSON.parse(init.body);
    return Response.json({
      count: 1,
      text_indicator_to_statistics: [
        {
          text_indicator: { value: b.text_indicator === 'QUERY' ? 'demo' : '/demo' },
          statistics: ['2026-12-19', '2026-12-20'].flatMap((date, i) =>
            ['CLICKS', 'IMPRESSIONS', 'POSITION'].map((field, k) => ({
              date,
              field,
              value: [1 + i, 10, 5 - i][k],
            })),
          ),
        },
      ],
    });
  }
  if (path.endsWith('/search-queries/all/history')) {
    assert.equal(u.searchParams.getAll('query_indicator').length, 4);
    const sample = (value) => [{ date: historyDay, value }];
    return Response.json({
      indicators: { TOTAL_SHOWS: sample(90), TOTAL_CLICKS: sample(11), AVG_SHOW_POSITION: sample(2.25) },
    });
  }
  return Response.json({ problems: {}, samples: [], history: [], indicators: {}, links: [], count: 0 });
};
async function post(env, route, b, status = 200) {
  const res = await call(env, '/api/' + route, b);
  const result = await res.json();
  assert(!JSON.stringify(result).includes(token));
  if (status)
    assert.equal(
      res.status,
      status,
      route +
        ' ' +
        (b.name || b.provider || b.action) +
        ' ' +
        b.dataset +
        ' ' +
        JSON.stringify(result).slice(0, 280),
    );
  return result;
}
const wh = (env, data, status) => post(env, 'warehouse', { site: site_url, ...data }, status);
const setup = async (env, providers = []) => {
  const initial = await wh(env, { action: 'status' });
  assert.equal(initial.strict, true);
  await wh(env, { action: 'register', confirmed: true, updated: initial.updated });
  let opts = { updated: 0 };
  for (const provider of providers) {
    opts = await post(env, 'connect', {
      site: site_url,
      provider,
      action: 'connect',
      method: 'token',
      token,
      confirmed: true,
      updated: opts.updated,
    });
    assert.equal(opts.providers[provider].connected, true);
  }
  return opts;
};
const sync = (env, dataset = 'performance', extra = {}) =>
  wh(env, { ...sample, dataset, action: 'sync', mode: 'direct', confirmed: true, ...extra });
const fileImport = (env, rows, extra = {}, status) =>
  wh(env, { ...sample, action: 'import', mode: 'file', confirmed: true, rows, ...extra }, status);
const operation = (env, name, args = {}, receipt = randomUUID()) =>
  post(env, 'data', { name, args, confirmed: true, requestId: receipt });
test('standalone settings enforce owner, origin, site name, confirmation and version', async () => {
  const env = environment();
  const other = await call(
    env,
    '/api/warehouse',
    { action: 'status' },
    {},
    { ...owner, 'x-workspace-user-email': 'other@example.test', 'x-workspace-user-id': 'u2' },
  );
  assert.ok([401, 403].includes(other.status));
  assert.equal(
    (await call(env, '/api/warehouse', { action: 'status' }, { origin: 'https://other.test' })).status,
    403,
  );
  await wh(env, { action: 'register', confirmed: false, updated: 0 }, 403);
  for (const site of ['javascript:alert(1)', 'sc-domain:*.bad.test', 'https://a:b@example.test/'])
    await wh(env, { site, action: 'register', confirmed: true, updated: 0 }, 400);
  await setup(env);
  await wh(env, { action: 'register', confirmed: true, updated: 0 }, 409);
  await wh(env, { action: 'preview', name: 'create_note', args: {} }, 400);
  assert.equal((await operation(env, 'list_sites')).data.sites[0].site_url, site_url);
});
test('Google, Bing and Yandex connections save independently and never return cleartext', async () => {
  const env = environment();
  await setup(env, ['gsc', 'bing', 'yandex']);
  for (const dataset of [
    'performance',
    'terms',
    'pages',
    'devices',
    'countries',
    'paths',
    'termDays',
    'pageDays',
    'markets',
    'bingSearch',
    'bingCrawl',
    'yandexSearch',
    'yandexHealth',
    'yandexIndex',
    'yandexLinks',
  ])
    await sync(env, dataset);
  const s = await wh(env, { action: 'status' });
  assert(s.providers.gsc.connected && s.providers.yandex.connected && s.providers.bing.connected);
  for (const [dataset, expected] of [
    ['performance', 6],
    ['bingSearch', 7],
    ['yandexSearch', 11],
  ]) {
    const d = await wh(env, { ...sample, dataset, action: 'days' });
    assert.equal(d.current.clicks, expected, dataset);
  }
  const w = await wh(env, { ...sample, action: 'window', dataset: 'terms' });
  assert.equal(w.data.rows[0].query, 'example');
  assert(
    !env.sql
      .prepare('SELECT payload FROM search_windows')
      .all()
      .some((r) => r.payload.includes('example')),
  );
  assert.equal((await wh(env, { action: 'maps' })).sitemaps.length, 1);
  assert.deepEqual(forbidden, []);
});
test('standalone keeps direct rows above file imports and rejects duplicate or invalid data', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  await sync(env);
  const point = { date: sample.end, clicks: 5, impressions: 80, position: 3 };
  await fileImport(env, [point]);
  await fileImport(env, [point, point], {}, 400);
  await fileImport(env, [{ ...point, clicks: -1 }], {}, 422);
  await fileImport(env, [{ ...point, date: '2026-12-29' }], {}, 400);
  const data = await wh(env, { ...sample, action: 'export' });
  assert.equal(data.days[0].clicks, 6);
  assert.equal(data.days[0].source, 'google');
  await wh(env, { ...sample, action: 'sync', mode: 'bridge', confirmed: true }, 403);
});
test('archive computes weighted positions and distinguishes gaps, with no upstream requests', async () => {
  const env = environment();
  await setup(env);
  offline = true;
  try {
    await fileImport(env, [
      { date: '2026-12-02', clicks: 5, impressions: 50, position: 2 },
      { date: '2026-12-03', clicks: 5, impressions: 150, position: 4 },
    ]);
    const data = await wh(env, { ...sample, action: 'days' });
    assert.equal(data.current.observed, 2);
    assert.equal(data.current.position, 3.5);
    assert.equal(data.current.ctr, 5);
    const preview = await wh(env, { action: 'preview', name: 'get_dashboard', args: { days: 28 } });
    assert.equal(preview.mode, 'archive');
    const query = (
      await operation(env, 'query_gsc', {
        site_url,
        dimensions: ['date'],
        start_date: sample.start,
        end_date: sample.end,
      })
    ).data;
    assert.equal(query.rows.length, 2);
    assert.equal(query.rows[0].clicks, 5);
    assert.deepEqual(forbidden, []);
  } finally {
    offline = false;
  }
});
for (const tool of catalog)
  test('no legacy key, independent ' + tool.name, async () => {
    const env = environment();
    await setup(env, ['gsc', 'bing', 'yandex']);
    const id = randomUUID();
    const result = await operation(env, tool.name, parameters(tool), id);
    assert.ok(result.data);
    if (writes.has(tool.name)) {
      await post(
        env,
        'data',
        { name: tool.name, args: parameters(tool), confirmed: true, requestId: id },
        409,
      );
    }
    assert.deepEqual(forbidden, []);
  });

test('obsolete bridge settings cannot reactivate a remote provider from web, MCP or importer', async () => {
  const env = environment();
  env.FSEO_API_KEY = 'unused';
  const first = await wh(env, { action: 'status' });
  assert.equal(first.canBridge, false);
  const added = await wh(env, { action: 'register', confirmed: true, updated: first.updated });
  const changed = await wh(env, { action: 'mode', confirmed: true, strict: true, updated: added.updated });
  const s = await wh(env, { action: 'status' });
  assert.equal(s.strict, true);
  assert.equal(s.canBridge, false);
  assert(!s.providers.bing.preset);
  await fileImport(env, [{ date: sample.end, clicks: 40, impressions: 80, position: 3 }]);
  const response = await call(env, '/mcp', {
    id: randomUUID(),
    jsonrpc: '2.0',
    method: 'tools/call',
    params: { name: 'query_gsc', arguments: { site_url, dimensions: ['date'], days: 28 } },
  });
  assert.equal(response.status, 200);
  const rpc = await response.json();
  assert.equal(rpc.result?.isError || false, false);
  assert.match(JSON.stringify(rpc.result), /"clicks\\?":40/);
  const d = await post(env, 'data', {
    name: 'query_gsc',
    viewRead: true,
    args: { site_url, dimensions: ['date'], days: 28 },
  });
  assert.equal(d.data.rows[0].clicks, 40);
  await wh(env, { action: 'discover', confirmed: true, updated: changed.updated }, 409);
  await wh(env, { action: 'mode', confirmed: true, strict: false, updated: changed.updated }, 409);
  await post(
    env,
    'accounts',
    { action: 'add', name: 'old', token: 'fseo_' + randomSecret(), confirmed: true, updated: 0 },
    403,
  );
  assert.equal((await wh(env, { action: 'status' })).strict, true);
  assert.deepEqual(forbidden, []);
});
test('daily records and dimensions survive a connection removal, other dates remain unavailable', async () => {
  const env = environment();
  const c = await setup(env, ['gsc']);
  await sync(env);
  await sync(env, 'terms');
  await sync(env, 'pages');
  await post(env, 'connect', {
    action: 'disconnect',
    provider: 'gsc',
    updated: c.updated,
    confirmed: true,
    site: site_url,
  });
  offline = true;
  try {
    const p = await wh(env, {
      action: 'preview',
      name: 'get_dashboard',
      args: { days: 28 },
      asOf: sample.end,
    });
    assert.equal(p.data.totals.clicks, 6);
    assert.equal(p.data.top_queries[0].query, 'example');
    await wh(env, { action: 'preview', name: 'get_dashboard', args: { days: 28 }, asOf: '2026-11-01' }, 409);
    await wh(env, { action: 'window', ...sample, dataset: 'terms', end: '2026-12-27' }, 404);
    await post(env, 'data', { name: 'inspect_urls', args: { site_url, urls: [site_url] } }, 409);
    assert.deepEqual(forbidden, []);
  } finally {
    offline = false;
  }
});

test('compressed window backup is portable, bound to the current version and excludes tokens', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  await sync(env, 'terms');
  const m = await wh(env, { action: 'manifest' });
  assert.equal(m.windows.length, 1);
  const w = await wh(env, { action: 'packed', ...m.windows[0] });
  const raw = require('node:zlib').gunzipSync(Buffer.concat(w.parts.map((x) => Buffer.from(x, 'base64url'))));
  assert.equal(JSON.parse(raw).rows[0].query, 'example');
  assert(!raw.toString().includes(token));
  await wh(env, { action: 'packed', ...m.windows[0], collected: 0 }, 409);
});
test('reuse requires an actual permission check on the destination property', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  const target = 'https://not-verified.example.org/';
  const s = await wh(env, { action: 'status' });
  await wh(env, { action: 'register', site: target, updated: s.updated, confirmed: true });
  assert.deepEqual((await wh(env, { action: 'reusable', provider: 'gsc', site: target })).sites, [site_url]);
  await post(
    env,
    'connect',
    { action: 'connect', site: target, provider: 'gsc', reuseSite: site_url, updated: 0, confirmed: true },
    403,
  );
  assert.equal((await wh(env, { action: 'status', site: target })).providers.gsc.connected, false);
});
test('non-overlapping weekly series replace a clipped parent without duplicating dates', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  await sync(env, 'termDays');
  env.sql.exec('UPDATE search_windows SET clipped=1');
  for (const [start, end] of [
    ['2026-12-01', '2026-12-14'],
    ['2026-12-15', '2026-12-28'],
  ])
    await sync(env, 'termDays', { start, end });
  const b = await wh(env, {
    action: 'preview',
    name: 'get_query_counting',
    args: { days: 14 },
    asOf: sample.end,
  });
  assert.equal(b.data.current_totals['4-10'], 1);
  assert.equal(b.data.previous_total_distinct, 1);
  const { archiveQuery } = require('../lib/seo/source-query.ts');
  const v = await archiveQuery(env, 'u1', {
    site_url,
    dimensions: ['query', 'date'],
    start_date: sample.start,
    end_date: sample.end,
  });
  assert.equal(v.rows.length, 2);
  assert.equal(v.truncated, false);
});

test('annotation comparisons exclude the edit day, honor exact page scope and distinguish gaps', async () => {
  const { saveResult } = require('../lib/seo/warehouse.ts');
  const { put, dateAt } = require('../lib/seo/store.ts');
  const { notesFor } = require('../lib/seo/owned-records.ts');
  const env = environment(),
    tag = 'local',
    site = site_url,
    date = '2026-03-13';
  const period = { site, channel: 'web', start: dateAt(-2, date), end: dateAt(2, date) };
  const days = [2, 3, 5000, 1, 9].map((clicks, i) => ({
    date: dateAt(i - 2, date),
    clicks,
    impressions: clicks * 10,
    position: i + 1,
  }));
  const pages = days.flatMap((r) => [
    { ...r, page: site + 'guide', clicks: 1 },
    { ...r, page: site + 'guide-other' },
  ]);
  const notes = [
    { id: 1, date, scope: 'all' },
    { id: 2, date, scope: 'specific', page_urls: [site + 'guide'] },
    { id: 3, date, scope: 'specific', page_urls: [site + 'missing'] },
  ];
  await put(env, tag, '@owned:v1:' + site, { notes, groups: [], words: [], topics: [], imports: {} }, 0);
  await saveResult(env, tag, { ...period, dataset: 'performance' }, 'google', 10, days, null, 5);
  await saveResult(
    env,
    tag,
    { ...period, dataset: 'pageDays' },
    'google',
    10,
    [],
    { rows: pages },
    pages.length,
  );
  const get = async (opts = {}) =>
    Object.fromEntries((await notesFor(env, tag, [site], opts)).notes.map((n) => [n.id, n.before_after]));
  const results = await get();
  assert.equal(results[1].before.clicks, 5);
  assert.equal(results[1].after.clicks, 10);
  assert.equal(results[1].before.position, 1.6);
  assert.equal(results[1].click_change_pct, 100);
  assert.equal(results[2].before.clicks, 2);
  assert.equal(results[2].click_change_pct, 0);
  assert.equal(results[3], null);
  assert.equal((await get({ include_metrics: false }))[1], null);
  env.sql.prepare('DELETE FROM search_days WHERE day=?').run(period.start);
  assert.equal((await get())[1], null);
  assert.equal((await get())[2].after.clicks, 2);
  env.sql.close();
});

test('Bing daily imports can be read without synthesizing dimension data', async () => {
  const env = environment();
  await setup(env);
  await fileImport(env, [{ date: sample.end, clicks: 4, impressions: 50, position: 4.5 }], {
    dataset: 'bingSearch',
  });
  const result = (await operation(env, 'get_bing_search', { site_url, days: 28, include_daily: true })).data;
  assert.equal(result.daily_only, true);
  assert.equal(result.truncated, true);
  assert.equal(result.summary.clicks, 4);
  assert.equal(result.summary.prev_clicks, null);
  assert.equal(result.daily[0].date, sample.end);
  assert.deepEqual(result.queries, []);
  assert.deepEqual(result.pages, []);
  env.sql.close();
});
test('detaching Bing keeps the independent archive accessible with zero network calls', async () => {
  const env = environment();
  const c = await setup(env, ['bing']);
  await sync(env, 'bingSearch');
  await post(env, 'connect', {
    action: 'disconnect',
    provider: 'bing',
    updated: c.updated,
    confirmed: true,
    site: site_url,
  });
  const n = network.length;
  const result = (await operation(env, 'get_bing_search', { site_url, days: 28, include_daily: true })).data;
  assert.equal(result.source, 'history');
  assert.equal(result.summary.clicks, 7);
  assert.equal(network.length, n);
  env.sql.close();
});

test('creator profiles round-trip as opaque property identities', () => {
  const { registerSite } = require('../lib/seo/source-router.ts');
  const v = 'sc-creator-profile:social.example/profile/sample.user';
  assert.equal(registerSite(v), v);
  assert.throws(() => registerSite('sc-creator-profile:invalid'));
  assert.throws(() => registerSite('sc-creator-profile:social.example/../a'));
});
test('a local profile isolates its sources, data and API key from a connected primary account', async () => {
  const env = environment();
  const prev = global.fetch;
  let network = 0;
  global.fetch = async () => {
    network++;
    throw Error('unexpected network');
  };
  try {
    const profiles = (action, updated = 0, extra = {}) =>
      call(env, '/api/accounts', { action, confirmed: true, updated, ...extra });
    const name = 'Local Profile';
    await setup(env);
    env.FSEO_API_KEY = 'fseo_' + randomSecret();
    assert.equal((await profiles('create-local', 0, { name, token: env.FSEO_API_KEY })).status, 400);
    assert.equal((await profiles('create-local', 0, { name, confirmed: false })).status, 409);
    const created = await (await profiles('create-local', 0, { name })).json();
    const entry = created.accounts[0],
      id = entry.id,
      h = { 'x-seo-account': id };
    assert.ok(entry.local && !entry.sealed);
    assert.ok(!JSON.stringify(created).includes(env.FSEO_API_KEY));
    assert.equal((await profiles('create-local', created.updated, { name })).status, 400);
    const get = async (path, data) => {
      const r = await call(env, '/api/' + path, data, h);
      assert.equal(r.status, 200, path);
      return r.json();
    };
    assert.equal((await get('session')).independent, true);
    const list = async () => (await get('data', { name: 'list_sites', args: {} })).data.sites;
    assert.deepEqual(await list(), []);
    const site = 'https://project.example/';
    await get('warehouse', { action: 'register', site, confirmed: true, updated: 0 });
    assert.deepEqual(await list(), [{ site_url: site }]);
    const app = await get('keys', {
      action: 'create',
      name: 'example',
      kind: 'api',
      scope: 'read',
      confirmed: true,
      updated: 0,
    });
    const client = () =>
      call(env, '/api/v1/tools/list_sites', {}, { authorization: 'Bearer ' + app.token }, {});
    assert.deepEqual((await (await client()).json()).sites, [{ site_url: site }]);
    assert.equal((await profiles('remove', created.updated, { id })).status, 400);
    const disabled = await (await profiles('disable', created.updated, { id })).json();
    assert.equal(disabled.accounts[0].disabled, true);
    assert.equal((await call(env, '/api/session', undefined, h)).status, 410);
    assert.equal((await client()).status, 410);
    assert.equal((await profiles('enable', created.updated, { id })).status, 409);
    assert.equal((await profiles('enable', disabled.updated, { id })).status, 200);
    assert.deepEqual((await (await client()).json()).sites, [{ site_url: site }]);
    env.FSEO_API_KEY = undefined;
    assert.deepEqual((await operation(env, 'list_sites')).data.sites, [{ site_url }]);
    assert.equal(network, 0);
  } finally {
    global.fetch = prev;
  }
});

test('Google read-only refresh is scoped to the official service and persisted encrypted', async () => {
  const env = environment();
  await setup(env);
  const scope = 'https://www.googleapis.com/auth/webmasters.readonly';
  const grant = {
    client_id: 'sample.apps.googleusercontent.com',
    client_secret: randomSecret(),
    refresh_token: randomSecret(),
    scope,
  };
  const initial = {
    site: site_url,
    provider: 'gsc',
    method: 'refresh',
    action: 'connect',
    confirmed: true,
    updated: 0,
  };
  const prev = global.fetch;
  let n = 0;
  const oauthToken = randomSecret();
  global.fetch = async (url, opts) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.method, 'POST');
      assert.equal(opts.body.get('grant_type'), 'refresh_token');
      assert.equal(opts.body.get('refresh_token'), grant.refresh_token);
      n++;
      return Response.json({ access_token: oauthToken, expires_in: 3600, scope, token_type: 'Bearer' });
    }
    assert.ok(String(url).startsWith('https://www.googleapis.com/webmasters/v3/sites/'));
    assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer ' + oauthToken);
    if (String(url).endsWith('/searchAnalytics/query')) {
      const b = JSON.parse(opts.body);
      return Response.json({
        rows: [{ keys: [b.endDate], clicks: 7, impressions: 35, position: 4, ctr: 0.2 }],
      });
    }
    return Response.json({ siteUrl: site_url, permissionLevel: 'siteFullUser' });
  };
  try {
    for (const bad of [
      { scope: scope + ' extra' },
      { token_uri: 'https://example.test/token' },
      { client_secret: '' },
    ]) {
      await post(env, 'connect', { ...initial, token: JSON.stringify({ ...grant, ...bad }) }, 400);
    }
    assert.equal(n, 0);
    const saved = await post(env, 'connect', { ...initial, token: JSON.stringify(grant) });
    assert.equal(saved.providers.gsc.authKind, 'refresh');
    const row = await sync(env);
    assert.equal(row.source, 'google');
    assert.equal(n, 1);
    const view = JSON.stringify([
      saved,
      await wh(env, { action: 'status' }),
      env.sql.prepare('select value from preferences').all(),
    ]);
    for (const secret of [grant.refresh_token, grant.client_secret, oauthToken])
      assert.ok(!view.includes(secret));
    const { googleToken } = require('../lib/seo/cloud-data.ts');
    await assert.rejects(googleToken({ method: 'refresh', ...grant }), (e) => e.status === 403);
  } finally {
    global.fetch = prev;
  }
});
test('unconfirmed scopes and revoked Google grants fail closed without disclosing secrets', async () => {
  const env = environment();
  await setup(env);
  const grant = {
    client_id: 'sample.apps.googleusercontent.com',
    client_secret: randomSecret(),
    refresh_token: randomSecret(),
  };
  const args = {
    site: site_url,
    provider: 'gsc',
    method: 'refresh',
    action: 'connect',
    confirmed: true,
    updated: 0,
    token: JSON.stringify(grant),
  };
  const old = global.fetch;
  try {
    global.fetch = async () =>
      Response.json({ access_token: randomSecret(), token_type: 'Bearer', scope: 'other' });
    await post(env, 'connect', args, 403);
    global.fetch = async () =>
      Response.json({ error: 'invalid_grant', error_description: grant.refresh_token }, { status: 400 });
    const error = await post(env, 'connect', args, 401);
    assert.ok(!JSON.stringify(error).includes(grant.refresh_token));
    assert.equal(
      (await post(env, 'connect', { action: 'list', site: site_url })).providers.gsc.connected,
      false,
    );
  } finally {
    global.fetch = old;
  }
});

test('TUN resolver compatibility is opt-in and isolated to fixed webmaster HTTPS endpoints', () => {
  const { validDestination, officialEndpoint } = require('../server/network.ts');
  for (const addr of ['198.18.0.1', '198.19.255.255', '::ffff:198.18.0.2']) {
    assert.equal(validDestination(addr, false), false);
    assert.equal(validDestination(addr, true), true);
  }
  for (const addr of [
    '::1',
    '127.0.0.1',
    '::ffff:127.0.0.1',
    '0.0.0.0',
    '192.168.1.1',
    '169.254.169.254',
    'fe80::10',
    '10.0.0.1',
    'invalid',
  ])
    assert.equal(validDestination(addr, true), false);
  for (const url of [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/webmasters/v3/sites/abc',
    'https://ssl.bing.com/webmaster/api.svc/json/GetUserSites',
    'https://api.webmaster.yandex.net/v4/user',
    'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
  ])
    assert.equal(officialEndpoint(new URL(url)), true);
  for (const url of [
    'http://oauth2.googleapis.com/token',
    'https://oauth2.googleapis.com/token/other',
    'https://ssl.bing.com:448/webmaster/api.svc/json/x',
    'https://user@api.webmaster.yandex.net/v4/user',
    'https://ssl.bing.com.example.com/webmaster/api.svc/json/x',
    'https://example.com/sitemap.xml',
    'https://www.googleapis.com/other',
    'https://api.webmaster.yandex.net/v4/users',
  ])
    assert.equal(officialEndpoint(new URL(url)), false);
});

const refresh26 = (env, action = 'status') =>
  post(env, 'refresh', { action, ...(action === 'status' ? {} : { confirmed: true }) });
test('collection accepts only authenticated owner, fixed operations and known bindings', async () => {
  const env = environment();
  const s = await refresh26(env);
  assert.equal(s.state, 'no_connections');
  assert.equal(s.total, 0);
  assert.equal((await call(env, '/api/refresh', { action: 'status' }, {}, {})).status, 401);
  assert.equal(
    (
      await call(
        env,
        '/api/refresh',
        { action: 'next', confirmed: true },
        { origin: 'https://elsewhere.example' },
      )
    ).status,
    403,
  );
  await post(env, 'refresh', { action: 'next' }, 403);
  await post(env, 'refresh', { action: 'next', confirmed: true, site: site_url }, 400);
  await post(env, 'refresh', { action: 'next', confirmed: true, mode: 'bridge' }, 400);
  await post(env, 'refresh', { action: 'status', token: 'x' }, 400);
  await setup(env, ['gsc', 'bing', 'yandex']);
  const initial = await refresh26(env);
  assert.deepEqual(initial.covered, { gsc: 1, bing: 1, yandex: 1, ga4: 0 });
  assert.equal(initial.total, 15);
  assert.deepEqual(initial.bySource.gsc, { total: 5, failed: 0, warnings: 0 });
  assert.equal(initial.bySource.yandex.total, 6);
  assert.equal(initial.activeSource, null);
  assert.equal(initial.complete, 0);
  assert.ok(!JSON.stringify(initial).includes(site_url));
  const { dateAt } = require('../lib/seo/store.ts');
  assert.equal(initial.through, dateAt(-2));
  let result = initial;
  for (let n = 0; n < 15 && result.state === 'pending'; n++) result = await refresh26(env, 'next');
  assert.equal(result.state, 'completed');
  assert.equal(result.complete, 15);
  for (const dimension of ['QUERY', 'URL']) {
    const input = {
      site_url,
      dimension,
      kind: 'history',
      start: historyDay,
      end: historyDay,
      prior: { start: '2026-12-19', end: '2026-12-19' },
    };
    const data = await post(env, 'yandex-report', input);
    assert.equal(data.complete, true);
    assert.equal(data.rows[0].gain, 1);
    assert.equal(data.rows[0].delta, 1);
    assert.equal(data.rows[0].text, dimension === 'QUERY' ? 'demo' : '/demo');
    await post(env, 'yandex-report', { ...input, kind: 'collectDetails', confirmed: true });
    const again = await post(env, 'yandex-report', {
      ...input,
      focus: data.rows[0].text,
      prior: { ...input.prior, start: '2026-12-18' },
    });
    assert.equal(again.daily[0].clicks, 2);
    assert.equal(again.previous[0].clicks, null);
    assert.equal(again.complete, false);
    assert.equal(again.rows[0].gain, null);
  }
  assert.equal(result.failed, 0);
  assert.equal(result.remaining, 0);
  const count = network.length;
  assert.deepEqual(await refresh26(env, 'next'), result);
  assert.deepEqual(await refresh26(env, 'retry'), result);
  assert.equal(network.length, count);
  const report = await wh(env, { action: 'status' });
  assert.ok(report.days.some((r) => r.dataset === 'performance' && r.source === 'google'));
  assert.ok(report.windows.some((r) => r.dataset === 'yandexHealth' && r.source === 'yandex'));
  assert.ok(report.windows.some((r) => r.dataset === 'bingSearch' && r.source === 'bing'));
  assert.equal(report.runs.length, 11);
  const list = await post(env, 'connect', { site: site_url, action: 'list' });
  await post(env, 'connect', {
    action: 'disconnect',
    confirmed: true,
    provider: 'gsc',
    site: site_url,
    updated: list.updated,
  });
  const later = await refresh26(env);
  assert.equal(later.total, 10);
  assert.equal(later.complete, 10);
  assert.equal(later.covered.gsc, 0);
});
test('a single failed report can be retried without repeating successful reports', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  const old = global.fetch;
  let fail = true,
    calls = 0;
  try {
    global.fetch = async (u, options) => {
      calls++;
      if (fail && JSON.parse(options.body).dimensions[0] === 'device')
        return Response.json({ error: { message: token } }, { status: 503 });
      return old(u, options);
    };
    const result = await refresh26(env, 'next');
    assert.equal(result.complete, 4);
    assert.equal(result.state, 'needs_attention');
    assert.equal(result.issues[0].dataset, 'devices');
    assert.equal(calls, 5);
    await refresh26(env, 'next');
    assert.equal(calls, 5);
    fail = false;
    const retry = await refresh26(env, 'retry');
    assert.equal(retry.state, 'completed');
    assert.equal(retry.complete, 5);
    assert.equal(calls, 6);
  } finally {
    global.fetch = old;
  }
});
test('overlapping callers cannot double-write, and a new Beijing day unlocks the next period', async () => {
  const env = environment();
  await setup(env, ['gsc']);
  const old = global.fetch,
    real = Date.now;
  let release, start;
  const pause = new Promise((y) => {
      release = y;
    }),
    started = new Promise((y) => {
      start = y;
    });
  try {
    global.fetch = async (u, opts) => {
      start();
      await pause;
      return old(u, opts);
    };
    const first = refresh26(env, 'next');
    await started;
    const second = await refresh26(env, 'next');
    assert.equal(second.state, 'running');
    assert.ok(second.leaseUntil > real());
    assert.equal(second.activeSource, 'gsc');
    release();
    const done = await first;
    assert.equal(done.complete, 5);
    assert.equal(done.activeSource, null);
    assert.equal((await wh(env, { action: 'status' })).runs.length, 5);
    Date.now = () => real() + 86400000;
    const later = await refresh26(env);
    assert.equal(later.complete, 0);
    assert.notEqual(later.day, done.day);
  } finally {
    release();
    global.fetch = old;
    Date.now = real;
  }
});
test('provider throttle stops additional reads, retains history and allows other engines', async () => {
  const env = environment();
  await setup(env, ['gsc', 'bing']);
  const old = global.fetch,
    real = Date.now;
  let clicks = 0;
  try {
    global.fetch = async (u, opts) => {
      if (new URL(u).hostname === 'www.googleapis.com') {
        clicks++;
        return Response.json({ error: token }, { status: 429 });
      }
      return old(u, opts);
    };
    Date.now = () => Date.parse('2026-12-30T02:00:00Z');
    let r = await refresh26(env, 'next');
    assert.equal(clicks, 1);
    assert.equal(r.failed, 5);
    assert.equal(r.bySource.gsc.failed, 5);
    assert.equal(r.bySource.bing.failed, 0);
    assert.equal(r.remaining, 4);
    r = await refresh26(env, 'next');
    assert.equal(r.complete, 4);
    r = await refresh26(env, 'retry');
    assert.equal(r.state, 'needs_attention');
    assert.equal(r.retryable, 0);
    assert.equal(clicks, 1);
    assert.equal(r.issues[0].code, 429);
    global.fetch = old;
    Date.now = () => Date.parse('2026-12-30T03:01:00Z');
    r = await refresh26(env, 'retry');
    assert.equal(r.complete, 9);
  } finally {
    global.fetch = old;
    Date.now = real;
  }
});

test('Yandex link history requests the required indicator and keeps sparse dates', async () => {
  const env = environment();
  await setup(env, ['yandex']);
  const old = global.fetch;
  let loaded = false;
  try {
    global.fetch = async (url, opts) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/links/external/history')) {
        assert.equal(u.searchParams.get('indicator'), 'LINKS_TOTAL_COUNT');
        assert.equal(u.hostname, 'api.webmaster.yandex.net');
        loaded = true;
        return Response.json({
          indicators: {
            LINKS_TOTAL_COUNT: [
              { date: '2026-11-30T11:00:00+03:00', value: '2' },
              { date: '2026-12-20T11:00:00+03:00', value: '9' },
            ],
          },
        });
      }
      return old(url, opts);
    };
    await sync(env, 'yandexLinks', { start: '2026-12-01', end: '2026-12-22' });
    const actual = await wh(env, {
      dataset: 'yandexLinks',
      channel: 'web',
      action: 'days',
      start: '2026-12-01',
      end: '2026-12-22',
    });
    assert.ok(loaded);
    assert.equal(actual.rows.length, 1);
    assert.equal(actual.rows[0].LINKS_TOTAL_COUNT, 9);
    assert.equal(actual.rows[0].date, '2026-12-20');
  } finally {
    global.fetch = old;
  }
});
test('the Yandex archive distinguishes capped samples from full event lists', async () => {
  const env = environment();
  await setup(env, ['yandex']);
  const old = global.fetch;
  let pages = 0;
  try {
    global.fetch = async (url, opts) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/search-urls/events/samples')) {
        pages++;
        const offset = Number(u.searchParams.get('offset'));
        return Response.json({
          count: 1001,
          samples: Array.from({ length: Math.min(100, 1001 - offset) }, (_, i) => ({
            url: site_url + 'post-' + (offset + i),
            event_date: '2026-12-20',
            event: 'APPEARED_IN_SEARCH',
          })),
        });
      }
      return old(url, opts);
    };
    const base = { start: '2026-12-01', end: '2026-12-22' };
    const limited = await sync(env, 'yandexIndex', { ...base, limit: 1000 });
    assert.equal(limited.state, 'partial');
    assert.equal(limited.count, 1000);
    assert.equal(pages, 10);
    const complete = await sync(env, 'yandexIndex', { ...base, limit: 5000 });
    assert.equal(complete.state, 'ok');
    assert.equal(complete.count, 1001);
    assert.equal(pages, 21);
  } finally {
    global.fetch = old;
  }
});

test('Yandex backfill paginates, preserves committed data on failure and reports new and lost terms', async () => {
  const env = environment();
  await setup(env, ['yandex']);
  const old = global.fetch;
  const args = { site_url, dimension: 'QUERY', kind: 'collectDetails', confirmed: true };
  try {
    const calls = [];
    global.fetch = async (u, init) => {
      const { offset } = JSON.parse(init.body);
      calls.push(offset);
      const entries = Array.from({ length: offset ? 1 : 500 }, (_, i) => ({
        text_indicator: { value: 'sample ' + (i + offset) },
        statistics: [{ date: offset ? '2025-01-02' : '2025-01-01', field: 'IMPRESSIONS', value: 10 }],
      }));
      return Response.json({ count: 501, text_indicator_to_statistics: entries });
    };
    const r = await post(env, 'yandex-report', args);
    assert.equal(r.count, 501);
    assert.deepEqual(calls, [0, 500]);
    global.fetch = async () => Response.json({ count: 501, text_indicator_to_statistics: [] });
    await post(env, 'yandex-report', args, 502);
    const d = await post(env, 'yandex-report', {
      ...args,
      kind: 'history',
      start: '2025-01-02',
      end: '2025-01-02',
      prior: { start: '2025-01-01', end: '2025-01-01' },
    });
    assert.equal(d.rows.filter((x) => x.status === 'lost').length, 500);
    assert.equal(d.rows.filter((x) => x.status === 'new').length, 1);
    assert.equal(d.rows[0].clicks, null);
  } finally {
    global.fetch = old;
  }
});

test('Bing reports keep official dates, isolate dimensions, skip unchanged imports and apply corrections', async () => {
  const env = environment();
  await setup(env, ['bing']);
  const old = global.fetch;
  let hits = 5;
  try {
    global.fetch = async (u) =>
      Response.json({
        d: ['2025-01-03', '2025-01-10'].map((date, i) => ({
          Date: '/Date(' + Date.parse(date) + '-0800)/',
          Query: String(u).includes('GetPageStats') ? 'https://www.example.com/demo' : 'demo',
          Clicks: i ? hits : 2,
          Impressions: i ? 30 : 10,
          AvgImpressionPosition: i ? 2 : 4,
        })),
      });
    for (const dimension of ['QUERY', 'URL']) {
      const args = { site_url, dimension, kind: 'collectDetails', confirmed: true };
      const call = (b) => post(env, 'bing-history', b);
      const name = dimension === 'QUERY' ? 'demo' : 'https://www.example.com/demo';
      const view = { ...args, kind: 'history', recent: true, focus: name };
      hits = 5;
      await post(env, 'bing-history', { ...args, confirmed: false }, 400);
      await post(env, 'bing-history', { ...args, bing_site: 'https://other.example/' }, 403);
      const r = await call(args);
      assert.equal(r.coverage, 2);
      assert.equal(r.count, 2);
      await call(args);
      const d = await call(view);
      assert.equal(d.complete, true);
      assert.equal(d.daily.length, 1);
      assert.equal(d.daily[0].date, '2025-01-10');
      assert.equal(d.rows[0].text, name);
      assert.equal(d.rows[0].gain, 2);
      assert.equal(d.rows[0].delta, 3);
      hits = 7;
      await call(args);
      const changed = await call({
        ...view,
        recent: false,
        start: '2025-01-01',
        end: '2025-01-14',
        prior: { start: '2024-12-18', end: '2024-12-31' },
      });
      assert.equal(changed.observed, 2);
      assert.equal(changed.complete, false);
      assert.equal(changed.rows[0].clicks, 9);
      assert.equal(changed.rows[0].position, 2.5);
      assert.equal(changed.rows[0].gain, null);
    }
    global.fetch = async () => Response.json({ d: [] });
    const args = { site_url, dimension: 'QUERY', kind: 'collectDetails', confirmed: true };
    assert.equal((await post(env, 'bing-history', args)).state, 'empty');
    assert.equal(
      (await post(env, 'bing-history', { ...args, kind: 'history', recent: true })).rows[0].clicks,
      7,
    );
  } finally {
    global.fetch = old;
  }
});

for (const source of ['bing', 'yandex'])
  test(source + ' retains omitted detail, updates corrections, archives prior chunks', async () => {
    const env = environment();
    await setup(env, [source]);
    const old = global.fetch;
    const route = source === 'bing' ? 'bing-history' : 'yandex-report';
    const args = { site_url, dimension: 'QUERY', kind: 'collectDetails', confirmed: true };
    const date = '2025-01-03';
    try {
      for (const names of [['A', 'B'], ['B', 'C'], ['B']]) {
        global.fetch = async () =>
          Response.json(
            source === 'bing'
              ? {
                  d: names.map((Query) => ({
                    Query,
                    Date: '/Date(' + Date.parse(date) + '-0800)/',
                    Clicks: 1,
                    Impressions: names.length * 10,
                    AvgImpressionPosition: 3,
                  })),
                }
              : {
                  count: names.length,
                  text_indicator_to_statistics: names.map((value) => ({
                    text_indicator: { value },
                    statistics: [{ date, field: 'IMPRESSIONS', value: names.length * 10 }],
                  })),
                },
          );
        await post(env, route, args);
      }
      const data = await post(env, route, { ...args, kind: 'history', start: date, end: date });
      assert.deepEqual(data.rows.map((x) => [x.text, x.impressions]).sort(), [
        ['A', 20],
        ['B', 10],
        ['C', 20],
      ]);
      assert.equal(
        env.sql.prepare("SELECT count(*) n FROM preferences WHERE pref_key LIKE '@previous:%'").get().n,
        1,
      );
    } finally {
      global.fetch = old;
    }
  });
test('Bing compares selected aggregates without inferring losses from capped lists', () => {
  const { buildBingWindow } = require('../components/console/bing-analysis.ts');
  const report = (day, clicks) => ({
    period: { start: day, end: day },
    daily: [],
    total_queries: 2,
    total_pages: 2,
    queries: [{ query: 'q', clicks, prev_clicks: 1 }],
    pages: [{ page: 'p', clicks, prev_clicks: 1 }],
  });
  const cur = report('2025-06-01', 3),
    prev = report('2024-06-01', 9);
  prev.queries.push({ query: 'other', clicks: 12 });
  const result = buildBingWindow(cur, prev, new Map());
  assert.equal(result.queries[0].prev_clicks, 9);
  assert.equal(result.pages[0].prev_clicks, 9);
  assert.deepEqual(result.lost_queries, []);
});
test('failed generation retries after cooldown, successful skip closes day', async () => {
  const env = environment(),
    id = 'u1',
    user = { id, email: 'demo@example.test' },
    key = '@report-email:' + site_url;
  const { put, read } = require('../lib/seo/store.ts'),
    { encrypt } = require('../lib/seo/accounts.ts');
  const provider = require('../lib/seo/provider.ts'),
    { mailControl } = require('../lib/seo/mail.ts');
  const now = Date.now,
    original = provider.runTool;
  let time = Date.parse('2026-12-31T03:00:00Z');
  Date.now = () => time;
  try {
    const senderVersion = await put(
      env,
      id,
      '@outgoing-mail',
      { sealed: await encrypt(env, id, '@outgoing-mail', 'mock') },
      0,
    );
    await put(env, id, key, { alert: true, senderVersion, watch: {} }, 0);
    const run = () => mailControl(env, user, { action: 'tick', site: site_url });
    provider.runTool = async () => {
      throw Error('offline');
    };
    await assert.rejects(run(), /offline/);
    assert.equal((await read(env, id, key, {})).value.done_alert, undefined);
    assert.deepEqual(await run(), { idle: true });
    time += 301000;
    provider.runTool = async () => ({
      period: {
        current: { start: '2026-12-22', end: '2026-12-28' },
        previous: { start: '2026-12-15', end: '2026-12-21' },
      },
      totals: { clicks: 12, impressions: 44 },
    });
    assert.deepEqual(await run(), { skipped: true });
    assert.deepEqual(await run(), { idle: true });
  } finally {
    Date.now = now;
    provider.runTool = original;
  }
});

test('weekly mail retries rejection but never replays unknown delivery', async () => {
  const env = environment(),
    id = 'u1',
    user = { id, email: 'demo@example.test' },
    key = '@report-email:' + site_url;
  const { put, read } = require('../lib/seo/store.ts'),
    { encrypt } = require('../lib/seo/accounts.ts');
  const provider = require('../lib/seo/provider.ts'),
    { mailControl } = require('../lib/seo/mail.ts');
  const now = Date.now,
    original = provider.runTool,
    old = global.fetch;
  let time = Date.parse('2026-12-28T03:00:00Z'),
    calls = 0;
  Date.now = () => time;
  try {
    const senderVersion = await put(
      env,
      id,
      '@outgoing-mail',
      { sealed: await encrypt(env, id, '@outgoing-mail', 'mock') },
      0,
    );
    await put(env, id, key, { weekly: true, senderVersion, watch: {} }, 0);
    const run = () => mailControl(env, user, { action: 'tick', site: site_url, kind: 'weekly' });
    provider.runTool = async () => ({
      period: {
        current: { start: '2026-12-22', end: '2026-12-28' },
        previous: { start: '2026-12-15', end: '2026-12-21' },
      },
      totals: { clicks: 12, impressions: 44 },
    });
    global.fetch = async () => {
      if (++calls === 1) return new Response(null, { status: 429 });
      throw Error('timeout');
    };
    await assert.rejects(run(), /429/);
    time += 301000;
    await assert.rejects(run(), /中断/);
    time += 301000;
    assert.deepEqual(await run(), { idle: true });
    assert.equal(calls, 2);
    assert.equal((await read(env, id, key, {})).value.done_weekly, undefined);
  } finally {
    Date.now = now;
    provider.runTool = original;
    global.fetch = old;
  }
});

test('GA4 joins only the selected host, keeps absent rows and weights positions', () => {
  const { joinSEO } = require('../lib/seo/ga.ts');
  const out = joinSEO(
    [{ name: '/x', sessions: 50, whatsapp_click: 0, generate_lead: 0 }, { name: '/new' }],
    ['/x?a', '/x', '/other']
      .map((p, i) => ({
        page: 'https://example.org' + p,
        clicks: 1,
        impressions: i ? 30 : 10,
        position: i ? 4 : 8,
      }))
      .concat([{ page: 'https://other.org/x', clicks: 100 }]),
    'example.org',
  );
  assert.equal(out.length, 3);
  assert.equal(out[0].position, 5);
  assert.equal(out[0].clicks, 2);
  assert.equal(out[0].opportunity, '检查联系入口');
  assert.equal(out.find((r) => r.name === '/new').clicks, undefined);
});
test('GA4 read-only binding, confirmed encrypted history, restricted data and disconnect', async () => {
  const env = environment();
  await setup(env);
  const prev = global.fetch;
  const scope = 'https://www.googleapis.com/auth/analytics.readonly';
  let limited = false;
  try {
    global.fetch = async (url, init) => {
      if (url.includes('oauth2.googleapis.com'))
        return Response.json({ access_token: token, scope, token_type: 'Bearer', expires_in: 3600 });
      if (url.includes('/dataStreams'))
        return Response.json({ dataStreams: [{ webStreamData: { defaultUri: site_url } }] });
      if (url.includes('analyticsadmin.'))
        return Response.json({
          name: 'properties/12345',
          timeZone: 'UTC',
          createTime: '2025-01-01T00:00:00Z',
        });
      assert.ok(url.includes('analyticsdata.googleapis.com'));
      const b = JSON.parse(init.body);
      return Response.json({
        dimensionHeaders: b.dimensions,
        metricHeaders: b.metrics,
        metadata: { subjectToThresholding: limited },
        rowCount: 1,
        rows: [
          {
            dimensionValues: [{ value: '20250102' }, { value: 'whatsapp_click' }],
            metricValues: b.metrics.map((m) => ({ value: m.name === 'sessions' ? '42' : '2' })),
          },
        ],
      });
    };
    const connect = {
      site: site_url,
      action: 'connect',
      provider: 'ga4',
      confirmed: true,
      updated: 0,
      property: '12345',
    };
    const grant = {
      client_id: 'mock-client.apps.googleusercontent.com',
      client_secret: token,
      refresh_token: token,
      scope,
    };
    await post(
      env,
      'connect',
      { ...connect, token: JSON.stringify({ ...grant, scope: scope + ' extra' }) },
      400,
    );
    const r = await post(env, 'connect', { ...connect, token: JSON.stringify(grant) });
    assert.ok(r.providers.ga4.connected);
    const params = { site_url, start_date: '2025-01-01', end_date: '2025-01-03', detail: 'events' };
    const job = { ...params, action: 'backfillDetail', confirmed: true };
    await post(env, 'ga4', { ...job, confirmed: false }, 403);
    await post(env, 'ga4', { ...job, detail: 'realtime' }, 400);
    await post(env, 'ga4', { ...job, detail: 'unknown' }, 400);
    const first = await post(env, 'ga4', job);
    assert.equal(first.count, 1);
    assert.equal((await post(env, 'ga4', job)).count, 0);
    const archived = await post(env, 'ga4', { ...params, end_date: '2025-01-04' });
    assert.equal(archived.covered, 3);
    assert.equal(archived.empty, 2);
    assert.deepEqual(archived.missing, ['2025-01-04']);
    assert.equal(archived.rows[0].name, 'whatsapp_click');
    assert.equal((await post(env, 'ga4', { ...params, offset: 1 })).rows.length, 0);
    assert.equal((await post(env, 'ga4', { ...params, summary: true })).count, 1);
    limited = true;
    assert.equal((await post(env, 'ga4', { ...job, detail: 'devices' })).kept, 3);
    assert.equal((await post(env, 'ga4', { ...params, detail: 'devices' })).covered, 0);
    limited = false;
    const b = { site_url, start_date: '2025-01-01', end_date: '2025-01-03', action: 'collect' };
    await post(env, 'ga4', b, 403);
    await post(env, 'ga4', { ...b, confirmed: true });
    limited = true;
    await post(env, 'ga4', { ...b, confirmed: true }, 502);
    const history = { ...b, action: 'read', view: 'archive' };
    const x = await post(env, 'ga4', history);
    assert.equal(x.rows.length, 1);
    assert.equal(x.rows[0].sessions, 42);
    assert.equal(x.rows[0].whatsapp_click, 2);
    await post(env, 'connect', { ...connect, action: 'disconnect', updated: r.updated });
    await post(env, 'ga4', history, 409);
  } finally {
    global.fetch = prev;
  }
});
test('Visitor intake is opt-in, scoped, masked, idempotent and pausable',async()=>{
 const env=environment(),site_url='https://shop.example.org/'
 const control=async(action)=>{const res=await call(env,'/api/visitors',{site_url,action});assert.equal(res.status,200,await res.clone().text());return res.json()}
 assert.equal((await control('read')).enabled,false)
 await require('../lib/seo/store.ts').put(env,'u1','@sites:registry:v1',{entries:[{site:site_url}]},0)
 const {install}=await control('enable')
 const post=(extra={},origin='https://shop.example.org',agent='Browser')=>call(env,'/api/visit',{install,sid:'session-0001',pid:'page-000001',path:'/products/item',seconds:45,ip:'192.0.2.123',events:['WhatsApp','private'],...extra},{origin,'user-agent':agent},{})
 await post({},'https://wrong.example.org')
 await post({},undefined,'Googlebot')
 await post({path:'/account/secret'})
 await post({path:'/pages/test?token=abc'})
 assert.equal((await control('read')).visits.length,0)
 await post({source:'Gemini',via:'来源域名',host:'gemini.google.com'})
 await post({seconds:5,events:[],source:'直接访问',via:'UTM',host:'wrong.example.org'})
 await post({pid:'page-000002',path:'/'})
 const [r]=(await control('read')).visits
 assert.equal(r.source,'Gemini')
 assert.equal(r.via,'来源域名')
 assert.equal(r.host,'gemini.google.com')
 assert.equal(r.pages.length,2)
 assert.equal(r.pages[0].seconds,45)
 assert.deepEqual(r.pages[0].events,['WhatsApp'])
 assert.equal(r.ip,'')
 assert.equal((await call(env,'/api/visitors',{site_url},{},{})).status,401)
 await control('disable')
 await post({sid:'session-0002'})
 assert.equal((await control('read')).visits.length,1)
})

test('Visitor journey keeps page order and rejects arbitrary source evidence',()=>{
 const {mergeVisit}=require('../lib/seo/visitors.ts')
 const base={sid:'session-test',pid:'page-00001',path:'/fr/products/sample',at:1000,seconds:3,source:'Google 搜索',via:'来源域名',host:'untrusted.example.org/test?q=private'}
 const visit=mergeVisit(null,base,3000)
 assert.equal(visit.host,'')
 const merged=mergeVisit(visit,{...base,at:500,pid:'page-00002',path:'/',seconds:6},3500)
 assert.deepEqual(merged.pages.map(p=>p.path),['/','/fr/products/sample'])
 assert.equal(mergeVisit(merged,base,4000).pages.length,2)
 assert.equal(mergeVisit(null,{...base,via:'UTM',host:'google.com'},3000).host,'')
})

const {analyze,depth,suspect}=require('../components/console/visit-analysis.ts');
function visit240(sid,paths,ip='',start=0){
 const pages=paths.map((path,i)=>({path,at:start+i*1000,seconds:1,events:[]}));
 return {sid,pages,ip,device:'手机',last:pages.at(-1).at+1000};
}
test('访客分析区分浏览深度、同页重复与跨路径续览',()=>{
 assert.deepEqual([1,2,3,5,6,100].map(depth),[0,1,2,2,3,3]);
 const rows=[visit240('a',['/','/']),visit240('b',['/','/b','/','/b'])];
 rows[1].pages[1].events=['WhatsApp'];rows[1].pages[3].events=['WhatsApp'];
 const s=analyze(rows);
 assert.equal(s.count('cross'),1);assert.equal(s.count('repeat'),1);
 assert.equal(s.entries[0].next,1);assert.equal(s.entries[0].contacts,1);
 assert.equal(s.transitions,3);assert.equal(s.edges[0].n,2);assert.equal(s.count(s.edges[0].key),1);
 assert.equal(s.actions[0].n,2);assert.equal(s.count(s.actions[0].key),1);
 assert.equal(analyze([]).count('unknown'),0);
});
test('国家缺失与高频行为分开，慢速浏览不误判',()=>{
 const fast=visit240('a',Array.from({length:8},(_,i)=>'/'+i));
 const repeats=visit240('b',Array(6).fill('/'));
 const slow=visit240('c',Array(9).fill('/'));
 slow.pages.forEach((p,i)=>p.at=i*10000);
 assert.ok(suspect(fast.pages));assert.ok(suspect(repeats.pages));assert.equal(suspect(slow.pages),'');
 const s=analyze([fast,repeats,slow,visit240('d',['/'])]);
 assert.equal(s.count('bot'),2);assert.equal(s.count('unknown'),4);
});
test('连续性提示仅匹配完整 IP、同终端及两分钟内的不同路径，不合并',()=>{
 const pair=(ip,at=121000,path='/b')=>analyze([visit240('a',['/'],ip),visit240('b',[path],ip,at)]);
 assert.equal(pair('192.0.2.1').count('split'),2);
 assert.equal(pair('192.0.2.*').eligible,0);assert.equal(pair('').count('split'),0);
 assert.equal(pair('192.0.2.1',121001).count('split'),0);
 assert.equal(pair('192.0.2.1',3000,'/').count('split'),0);
});
test('采集健康区分旧记录、零时长、时钟异常与页数上限',()=>{
 const a=visit240('a',['/']);a.pages[0].seconds=0;a.via='无来源信息';
 const b=visit240('b',Array(100).fill('/b'));b.pages[99].seconds=30;
 const s=analyze([a,b]);
 for(const key of ['legacy','zero','clock','cap'])assert.equal(s.count(key),1);
});

test('visitor location prefers the edge, preserves compatible fallback and expires stale cities',()=>{
 const {locate}=require('../lib/seo/visit-location.ts');
 const browser={ip:'192.0.2.*',country:'DE',city:'Berlin'};
 const edge={ip:'192.0.2.1',country:'DE'};
 const mixed=locate(null,browser,edge);
 assert.deepEqual(mixed.geoSources,{ip:'服务端',country:'服务端',city:'浏览器'});
 assert.equal(mixed.ip,browser.ip);
 assert.equal(locate(null,browser).city,'Berlin');
 const first=locate(null,browser,{...edge,city:'Bonn'});
 assert.deepEqual(locate(first,{...browser,country:'FR',city:'Paris'}),first);
 assert.equal(locate(first,browser,{...edge,country:'FR'}).city,'');
 assert.equal(locate(first,browser,{ip:'198.51.100.1',country:'DE'}).city,'');
 assert.equal(locate(null,{}, {ip:'2a06:98c0:3600::103',country:'DE'}).country,'');
 assert.equal(locate(null,{}, {ip:'10.0.0.1'}).ip,'');
 assert.equal(locate(null,{}, {ip:'2001:db8::1234'}).ip,'2001:db8:0:*');
});

test('forwarded location requires an explicitly trusted peer and is masked before storage',()=>{
 const {proxyLocation,locate}=require('../lib/seo/visit-location.ts');
 const h={'cf-connecting-ip':'192.0.2.1','cf-ipcountry':'DE','cf-ipcity':'M%C3%BCnchen'};
 assert.deepEqual(proxyLocation('127.0.0.1','',h),{});
 assert.deepEqual(proxyLocation('127.0.0.2','127.0.0.1',h),{});
 const r=locate(null,{},proxyLocation('::ffff:127.0.0.1','127.0.0.1',h));
 assert.equal(r.city,'München');
 assert.equal(r.ip,'192.0.2.*');
 assert.equal(locate(null,{ip:'192.0.2.1'}).ip,'');
});

test('Session attribution by hostname and campaign signals',()=>{
 const {classify}=require('../lib/seo/traffic.ts')
 const pairs=[
 ['www.google.co.uk','Google 搜索'],['cn.bing.com','Bing 搜索'],['search.yahoo.com','Yahoo 搜索'],['yandex.ru','Yandex 搜索'],['baidu.com','百度搜索'],['search.naver.com','Naver 搜索'],['duckduckgo.com','DuckDuckGo 搜索'],['ecosia.org','Ecosia 搜索'],['search.brave.com','Brave 搜索'],
 ['chatgpt.com','ChatGPT'],['gemini.google.com','Gemini'],['claude.ai','Claude'],['perplexity.ai','Perplexity'],['copilot.microsoft.com','Copilot'],['grok.com','Grok'],['chat.deepseek.com','DeepSeek'],['kimi.moonshot.cn','Kimi'],['doubao.com','豆包'],['qwen.ai','通义千问'],['meta.ai','Meta AI'],['you.com','You.com'],
 ['l.facebook.com','Facebook'],['l.instagram.com','Instagram'],['pinterest.co.uk','Pinterest'],['linkedin.com','LinkedIn'],['youtube.com','YouTube'],['tiktok.com','TikTok'],['t.co','X'],['reddit.com','Reddit'],['quora.com','Quora'],['threads.net','Threads'],
 ['wa.me','WhatsApp'],['t.me','Telegram'],['weixin.qq.com','微信'],['messenger.com','Messenger'],['mail.google.com','Gmail'],['outlook.live.com','Outlook'],
 ['chatgpt.com.example.org','外链推荐'],['google.ai','外链推荐'],['docs.google.com','外链推荐']]
 for(const [domain,expected] of pairs)assert.equal(classify({host:domain.replace(/^www\./,'')}).source,expected,domain)
 for(const brand of ['Google','Bing','Facebook','Instagram','LinkedIn','TikTok','Pinterest'])
   assert.equal(classify({utm:brand.toLowerCase(),medium:'cpc'}).source,brand+' Ads')
 assert.equal(classify({utm:'google',medium:'email'}).source,'邮件推广')
 assert.equal(classify({utm:'google',medium:'unpaid'}).source,'其他来源')
 assert.equal(classify({utm:'fb',medium:'paid_social'}).source,'Facebook Ads')
 assert.equal(classify({click:'google'}).source,'Google Ads')
 assert.equal(classify({click:'bing'}).source,'Bing Ads')
 assert.equal(classify({host:'example.org?private'}).host,'')
 assert.equal(classify({host:'example.org'}).host,'example.org')
 assert.equal(classify({direct:true}).source,'直接访问')
 assert.equal(classify({}).source,'未知来源')
 const {mergeVisit}=require('../lib/seo/visitors.ts')
 const v={sid:'session-12345',pid:'page-00001',path:'/',signals:1,host:'chat.deepseek.com',events:['WhatsApp']}
 const first=mergeVisit(null,v,1000)
 const next=mergeVisit(first,{...v,pid:'page-00002',path:'/pages/test',host:'google.com',events:[]},2000)
 assert.equal(next.source,'DeepSeek')
 assert.equal(next.host,v.host)
 const stats=require('../components/console/visit-analysis.ts').analyze([next])
 assert.deepEqual(stats.sources[0],{key:'source:DeepSeek',label:'DeepSeek',n:1,views:2,contacts:1,events:1})
 assert.equal(stats.count('source:DeepSeek'),1)
})

test('Traffic diagnostics keep ambiguous markers separate from paid clicks',()=>{
 const {classify}=require('../lib/seo/traffic.ts')
 const {diagnosis,confidence,analyze,suspect}=require('../components/console/visit-analysis.ts')
 for(const [mark,label] of [['fbclid','Meta'],['ttclid','TikTok'],['li_fat_id','LinkedIn'],['twclid','X'],['epik','Pinterest']]){
   const r=classify({direct:true,marks:[mark,'private-value']})
   assert.deepEqual(r.marks,[mark]);assert.equal(r.source,label);assert.equal(confidence(r),'中')
 }
 assert.equal(classify({host:'instagram.com',marks:['fbclid']}).source,'Instagram')
 assert.equal(confidence(classify({host:'linkedin.com',marks:['ttclid']})),'低')
 assert.equal(confidence(classify({utm:'google',medium:'email'})),'高')
 assert.equal(confidence(classify({host:'google.com'})),'高')
 assert.equal(diagnosis({source:'直接访问'}),'历史未记录')
 assert.equal(diagnosis(classify({direct:true})),'无引荐信息')
 const burst=Array.from({length:5},(_,i)=>({at:i*1000,path:'/products/'+i,seconds:0,events:[]}))
 assert.ok(suspect(burst));assert.ok(suspect(burst.slice(0,3),true));assert.equal(suspect(burst.slice(0,1),true),'')
 const rows=[{sid:'a',pages:burst,...classify({marks:['ttclid']})},{sid:'b',pages:burst.slice(0,1),...classify({direct:true})}]
 const before=JSON.stringify(rows)
 const stats=analyze(rows)
 assert.equal(stats.count('bot'),1);assert.equal(stats.count('identified'),1);assert.equal(stats.count('missing'),1)
 assert.equal(stats.count('direct:无引荐信息'),1)
 assert.equal(JSON.stringify(rows),before)
})
test('Beijing entry hours deduplicate cumulative clicks and identify legacy lower bounds',()=>{
 const {mergeVisit}=require('../lib/seo/visitors.ts')
 const {analyze}=require('../components/console/visit-analysis.ts')
 const at=Date.parse('2026-12-30T16:00:00Z')
 const payload={sid:'session-test',pid:'page-00001',path:'/',at,events:['WhatsApp'],waClicks:3}
 let visit=mergeVisit(null,payload,at)
 for(const waClicks of [3,1,999,-1])visit=mergeVisit(visit,{...payload,waClicks},at+100)
 visit=mergeVisit(visit,{...payload,pid:'page-00002',at:at+3600000,waClicks:2},at+3600000)
 const a=analyze([visit])
 assert.deepEqual(a.hours[0],{hour:0,total:1,contacts:1,intent:1,wa:1,clicks:5,forms:0,legacy:false})
 assert.equal(a.count('hour:0'),1)
 assert.equal(a.hours[1].total,0)
 const old=mergeVisit(null,{...payload,waClicks:undefined},at)
 assert.equal(analyze([old]).hours[0].legacy,true)
 assert.equal(analyze([old]).hours[0].clicks,1)
 assert.equal(analyze([mergeVisit(null,{...payload,events:['提交表单']},at)]).hours[0].clicks,0)
})

test('Visitor MCP authenticated reports, pagination, period comparison and privacy',async()=>{
 const env=environment(),{put,dateAt}=require('../lib/seo/store.ts'),{encrypt}=require('../lib/seo/accounts.ts')
 const day=dateAt(-1),at=Date.parse(day+'T11:00:00Z')
 const seed=async(user,when,i)=>{
  const sid='test-secret-'+String(i).padStart(4,'0'),key='@visits:'+encodeURIComponent(site_url)+':'+when+':'+sid
  const visit={sid,ip:'192.0.2.11',source:'Google 搜索',device:'手机',country:'CN',pages:[{at,path:'/',events:[],seconds:2},{at:at+4000,path:'/products/sample',events:['WhatsApp'],waClicks:2,seconds:5}]}
  await put(env,user,key,await encrypt(env,user,key,visit),0)
 }
 for(let i=0;i<101;i++)await seed('u1',day,i)
 await seed('u2',day,1);await seed('u1',dateAt(-2),1)
 const before=env.sql.prepare('select count(*) as n from preferences').get().n
 const list=(await (await call(env,'/mcp',{method:'tools/list',id:1,jsonrpc:'2.0'})).json()).result.tools.filter(t=>t.name!=='get_live_visitors' && /visitor|landing_page_performance/.test(t.name))
 assert.equal(list.length,10)
 const args={site_url,end_date:day,days:1}
 const run=(name,filters=args)=>({method:'tools/call',id:2,jsonrpc:'2.0',params:{name,arguments:filters}})
 assert.equal((await call(env,'/mcp',run(list[0].name),{},{})).status,401)
 for(const t of list){
  assert.ok(t.annotations.readOnlyHint)
  const reply=await (await call(env,'/mcp',run(t.name))).json()
  assert.ok(!reply.result.isError,t.name)
  const text=reply.result.content[0].text,data=JSON.parse(text)
  assert.doesNotMatch(text,/192\.0\.2|test-secret|install|"ip"/)
  assert.equal(data.total.sessions,101);assert.equal(data.total.wa_clicks,202)
  if(t.name==='get_visitor_sessions')assert.equal(data.next_offset,20)
  if(t.name==='get_visitor_hours'){assert.equal(data.rows[19].sessions,101);assert.equal(Object.values(data.slots)[0],101);const slot=Object.values(data.slot_metrics)[0];assert.equal(slot.wa_clicks,202);assert.equal(slot.contact_pct,100)}
  if(t.name==='get_visitor_conversions')assert.deepEqual(data.funnel,[101,101,101])
  if(t.name==='compare_visitor_periods'){assert.equal(data.change.sessions,100);assert.equal(data.daily[0].sessions,101);assert.equal(data.previous.daily[0].sessions,1)}
 }
 for(const segment of ['hour:19:00','event:WhatsApp','quality:跨路径','step:2','flow:/ → /products/sample','city:未知','slot:'+new Date(day).getUTCDay()+'-19:00','hour:11:00']){
  const response=await (await call(env,'/mcp',run('get_visitor_sessions',{...args,segment}))).json()
  assert.equal(JSON.parse(response.result.content[0].text).total.sessions,segment==='hour:11:00'?0:101)
 }
 for(const extra of [{wa_only:'true'},{segment:'bad'},{days:91},{start_date:day},{action:'disable'},{offset:-1},{country:4}]){
  const v=await (await call(env,'/mcp',run(list[0].name,{...args,...extra}))).json()
  assert.equal(v.result.isError,true)
 }
 const next=await (await call(env,'/mcp',run('compare_visitor_periods',{...args,compare_start:dateAt(-2),compare_end:dateAt(-2)}))).json()
 assert.equal(JSON.parse(next.result.content[0].text).change.sessions,100)
 const ui=await (await call(env,'/api/visitors',{action:'history',report:'get_visitor_summary',filters:{...args,country:'DE'}})).json()
 assert.equal(ui.total.sessions,0)
 const empty=await (await call(env,'/mcp',run('compare_visitor_periods',{...args,end_date:dateAt(-2)}))).json()
 assert.equal(JSON.parse(empty.result.content[0].text).change,null)
 assert.equal(env.sql.prepare('select count(*) as n from preferences').get().n,before)
 // Include a legacy click beyond the normal ten-page preview and a form-only session.
 for (const hasWA of [false,true]) {
  const sid='test-filter-'+Number(hasWA),key='@visits:'+encodeURIComponent(site_url)+':'+day+':'+sid
  const pages=Array.from({length:11},(_,i)=>({at:at+i*5000,path:'/path-'+i,seconds:4,events:i===10?[hasWA?'WhatsApp':'提交表单']:[]}))
  const visit={sid,source:'直接访问',device:'电脑',country:'FR',pages}
  await put(env,'u1',key,await encrypt(env,'u1',key,visit),0)
 }
 const history=async(report,extra)=> (await call(env,'/api/visitors',{action:'history',report,filters:{...args,country:'FR',...extra}})).json()
 assert.equal((await history('get_visitor_sessions',{wa_only:false})).total.sessions,2)
 assert.equal((await history('get_visitor_sessions',{segment:'quality:有联系'})).total.sessions,2)
 const carryDay=await history('get_visitor_hours',{country:'CN',end_date:dateAt(-2)})
 assert.equal(carryDay.carry,1)
 assert.equal(carryDay.total.sessions,0)
 assert.equal((await history('get_visitor_sessions',{country:'CN',end_date:dateAt(-2),segment:'hour:19:00'})).total.sessions,0)
 for(const t of list){
  const result=await history(t.name,{wa_only:true,days:28})
  assert.equal(result.total.sessions,1,t.name)
  assert.equal(result.total.wa_clicks,1)
  assert.equal(result.total.forms,0)
 }
 const detail=await history('get_visitor_sessions',{wa_only:true,source:'直接访问',segment:'quality:跨路径'})
 assert.equal(detail.rows[0].pages[10].wa_minimum,true)
 assert.equal(detail.rows[0].pages[10].wa_clicks,1)
 assert.equal(detail.rows[0].more_pages,false)
 assert.equal((await history('get_visitor_sessions',{wa_only:true,segment:'event:提交表单'})).total.sessions,0)

})

test('private journal includes old due notes, freezes mature stages, isolates scopes and preserves review state', async () => {
  const { dateAt, put } = require('../lib/seo/store.ts');
  const { saveResult } = require('../lib/seo/warehouse.ts');
  const { notesFor } = require('../lib/seo/owned-records.ts');
  const { workspaceEdit } = require('../lib/seo/workspace.ts');
  const { runReviews } = require('../lib/seo/journal.ts');
  const env = environment(),
    id = 'private-test',
    date = dateAt(-101),
    site = site_url;
  const notes = Array.from({ length: 81 }, (_, i) => ({
    id: i + 1,
    title: 'test ' + i,
    scope: 'all',
    date: i === 80 ? date : dateAt(-i),
    remind_on: i === 80 ? dateAt(-1) : null,
    page_urls: [],
  }));
  await put(env, id, '@sites:registry:v1', { independent: true, entries: [{ site, origin: 'user' }] }, 0);
  await put(env, id, '@owned:v1:' + site, { notes, groups: [], words: [], topics: [], imports: {} }, 0);
  const days = Array.from({ length: 181 }, (_, i) => ({
    date: dateAt(i - 90, date),
    clicks: i === 90 ? 999 : i < 90 ? 5 : 10,
    impressions: 100,
    position: 3,
  }));
  await saveResult(
    env,
    id,
    { site, dataset: 'performance', channel: 'web', start: days[0].date, end: days[180].date },
    'google',
    1,
    days,
    null,
    days.length,
  );
  const op = (action, b = {}) => workspaceEdit(env, id, { site, action, confirmed: true, ...b });
  assert.deepEqual((await op('note.inbox')).due, [81]);
  assert.equal((await notesFor(env, id, [site], { limit: 500 })).notes.at(-1).before_after.after.clicks, 280);
  await runReviews(env, id);
  const snapshot = await op('note.journal');
  const n = snapshot.notes.at(-1);
  assert.deepEqual(Object.keys(n.stages), ['3', '7', '14', '28', '56', '90']);
  assert.equal(n.stages[90].before.clicks, 450);
  assert.equal(n.stages[90].after.clicks, 900);
  assert.equal(n.baseline.clicks, 140);
  assert.deepEqual((await op('note.inbox')).due, [81]);
  env.sql.exec('DELETE FROM search_days');
  assert.equal((await op('note.journal')).notes.at(-1).stages[90].after.clicks, 900);
  const review = (mode, updated, delta = {}) =>
    op('note.review', { mode, updated, id: 81, kind: '内容更新', conclusion: 'Checked', ...delta });
  const saved = await review('save', snapshot.updated);
  assert.deepEqual((await op('note.inbox')).due, [81]);
  await assert.rejects(review('done', snapshot.updated));
  await assert.rejects(review('done', saved.updated, { id: 300 }));
  const task = await review('task', saved.updated, { task: 'check pages' });
  const later = await review('later', task.updated);
  assert.deepEqual((await op('note.inbox')).due, []);
  const w = (await op('note.journal')).notes.at(-1);
  assert.equal(w.review.later, dateAt(7));
  assert.equal(w.review.task, 'check pages');
  const finished = await review('finishTask', later.updated);
  const complete = await review('done', finished.updated);
  assert.equal((await op('note.journal')).notes.at(-1).review.done, dateAt());
  await op('note.save', {
    id: 81,
    updated: complete.updated,
    note: {
      site_url: site,
      title: 'changed',
      note_date: date,
      page_scope: 'specific',
      page_urls: [site + 'example'],
      remind_on: dateAt(-1),
    },
  });
  assert.deepEqual((await op('note.inbox')).due, [81]);
  assert.deepEqual((await op('note.journal')).notes.at(-1).stages, {});
  assert.equal((await workspaceEdit(env, 'other', { site, action: 'note.inbox' })).external, true);
  env.sql.close();
});
test('review windows require complete observations, protect newborns, mixed signals and interference', () => {
  const { verdict, strategyRows, coincides, localeOf, kind } = require('../lib/seo/review-model.ts');
  const { compareNote } = require('../lib/seo/local-note-stats.ts');
  const { dateAt } = require('../lib/seo/store.ts');
  const days = Array.from({ length: 57 }, (_, i) => ({
    date: dateAt(i - 28),
    clicks: i < 28 ? 8 : 10,
    impressions: 100,
    position: 4,
  }));
  const a = compareNote(dateAt(), days, 28),
    b = compareNote(dateAt(), days, 14);
  assert.equal(compareNote(dateAt(), days.slice(1), 28), null);
  const n = {
    title: 'content',
    scope: 'specific',
    id: 11,
    page_urls: ['https://example.test/es/page'],
    review: { done: 'yes' },
    stages: { 14: b, 28: a },
  };
  const v = (flags = []) => verdict(n, n.stages, flags);
  assert.equal(v().label, '有所增长');
  assert.equal(v(['update']).trust, '高');
  assert.equal(v(['update']).hint, '有同期干扰');
  assert.equal(verdict(n, { 3: a }).hint, '观察期短');
  assert.ok(verdict(n, { 28: { ...a, after: { ...a.after, ctr: 3 } } }).tips.length);
  assert.equal(verdict({ ...n, review: { kind: '访客追踪' } }, n.stages).check, '待核验');
  assert.equal(verdict({ ...n, review: { kind: '发布新页' } }, n.stages).direction, '点击增长');
  assert.equal(kind('301 redirects'), '301 合并');
  assert.equal(coincides(n, { scope: 'all', id: 12 }), true);
  assert.equal(
    coincides(n, { scope: 'specific', id: 12, page_urls: ['https://example.test/fr/page'] }),
    false,
  );
  assert.equal(localeOf(n.page_urls[0]), 'es');
  const row = { ...n, d: 28, category: '内容更新' };
  const result = strategyRows([row, { ...row, flags: ['update'] }, { ...row, review: {} }])[0];
  assert.deepEqual([result.n, result.reviewed, result.flagged], [3, 2, 1]);
  assert.equal(result.rate, 100);
  assert.equal(result.median, 25);
});

test('recover a missing journal window only for the saved URLs and preserve a comparison after archive expiry', async () => {
  const { dateAt, put } = require('../lib/seo/store.ts');
  const { saveResult } = require('../lib/seo/warehouse.ts');
  const { workspaceEdit } = require('../lib/seo/workspace.ts');
  const env = environment(),
    id = 'journal-demo',
    date = dateAt(-32),
    site = site_url;
  const url = site + 'a',
    other = site + 'b';
  const notes = [{ id: 2, title: 'SEO', scope: 'specific', date, page_urls: [url], remind_on: dateAt(-1) }];
  await put(env, id, '@sites:registry:v1', { independent: true, entries: [{ site, origin: 'user' }] }, 0);
  await put(env, id, '@owned:v1:' + site, { notes, groups: [], words: [], topics: [], imports: {} }, 0);
  const call = (action, b = {}) => workspaceEdit(env, id, { action, confirmed: true, site, id: 2, ...b });
  const existing = await call('note.journal');
  assert.equal(existing.notes[0].gaps[28], '后期归档缺失');
  const state = await call('note.review', {
    mode: 'save',
    updated: existing.updated,
    kind: '内容更新',
    keyword: 'gear',
  });
  const paths = [url, other].map((page) => ({
    query: 'gear',
    page,
    clicks: 5,
    impressions: 80,
    position: 5,
  }));
  await saveResult(
    env,
    id,
    { site, dataset: 'paths', channel: 'web', start: dateAt(-22), end: dateAt(-12) },
    'google',
    1,
    [],
    { rows: paths },
    paths.length,
  );
  const rows = Array.from({ length: 57 }, (_, i) => ({
    date: dateAt(i - 28, date),
    clicks: i === 28 ? 1000 : 5,
    impressions: 100,
    position: 2,
  }));
  let calls = 0,
    clipped = true;
  env.seo = {
    strict: true,
    resolve: async (name, args) => {
      assert.equal(name, 'query_gsc');
      assert.equal(args.site_url, site);
      assert.equal(args.dimension_filter_groups[0].filters[0].operator, 'includingRegex');
      assert.equal(new RegExp(args.dimension_filter_groups[0].filters[0].expression).test(url), true);
      assert.equal(new RegExp(args.dimension_filter_groups[0].filters[0].expression).test(other), false);
      calls++;
      return { data: { rows, has_more: clipped } };
    },
  };
  await assert.rejects(call('note.fill', { updated: state.updated, confirmed: false }));
  await assert.rejects(call('note.fill', { updated: state.updated, id: 900 }));
  assert.equal(calls, 0);
  await assert.rejects(call('note.fill', { updated: state.updated }));
  clipped = false;
  const checked = await call('note.fill', { updated: state.updated });
  assert.equal(checked.filled, 4);
  const saved = (await call('note.journal')).notes[0];
  assert.equal(saved.competitionWindow.pages, 2);
  assert.equal(saved.before_after.after.clicks, 140);
  assert.equal(saved.statsIssue, '');
  assert.deepEqual(saved.gaps, {});
  assert.equal(calls, 2);
  env.sql.close();
});
test('D+28 strategy uses selected data and includes unreviewed notes but skips missing windows', () => {
  const { strategyRows, verdict } = require('../lib/seo/review-model.ts');
  const stage = {
    before: { clicks: 60, ctr: 2 },
    after: { clicks: 72, ctr: 2.4 },
    click_change_pct: 20,
    position_change: 0,
  };
  const n = { category: '标题与摘要', review: { kind: '标题与摘要', done: 'yes' }, stages: { 28: stage } };
  const row = { ...n, d: 56, flags: ['subsequent change'], windows: { 28: { flags: [] } } };
  const out = strategyRows([row, { ...row, review: {} }, { ...row, stages: {} }], 28)[0];
  assert.deepEqual([out.n, out.up, out.reviewed, out.flagged], [2, 2, 1, 0]);
  assert.equal(out.rate, 100);
  assert.equal(out.median, 20);
  assert.equal(
    verdict({ ...n, review: { kind: '转化入口', measure: '有效询盘', first: 3, last: 5 } }).check,
    '实测改善',
  );
});

test('note click trend uses the displayed stage, aggregates pages, skips edit day and includes zeros', () => {
  const { observe } = require('../lib/seo/local-note-stats.ts');
  const { noteTrend } = require('../components/console/note-model.ts');
  const { dateAt } = require('../lib/seo/store.ts');
  const note = { date: dateAt(-6) };
  const rows = [99, 5, 0, 8, 99999, 1, 7, 12, 101].flatMap((clicks, i) =>
    [0, 1].map((p) => ({
      date: dateAt(i - 4, note.date),
      clicks: p ? Math.floor(clicks / 2) : Math.ceil(clicks / 2),
      impressions: 200,
    })),
  ).reverse();
  observe(note, rows, dateAt(4, note.date), true);
  assert.equal(note.before_after.before.clicks, 112);
  assert.deepEqual(note.clickTrend.values, [13, 9, 16, 20]);
  const plot = noteTrend(note.stages[3], note.clickTrend);
  assert.ok(plot.firstY > plot.lastY && plot.rolling);
  assert.equal(plot.direction, 'up');
  assert.equal(noteTrend(note.before_after, note.clickTrend).rolling, false);
  assert.equal(note.stages[3].clickTrend, undefined);
  const gap = { date: note.date };
  observe(gap, rows.filter((r) => r.date !== dateAt(2, note.date)), dateAt(4, note.date), true);
  assert.equal(gap.clickTrend, undefined);
});
test('note trend handles missing baselines, snapshot mismatches, flat and declining totals', () => {
  const { noteTrend } = require('../components/console/note-model.ts');
  const m = { before: { clicks: 8, start: 'A' }, after: { clicks: 0, end: 'B' }, click_change_pct: -100 };
  assert.equal(noteTrend(), null);
  assert.equal(noteTrend({ ...m, before: { clicks: 0 } }), null);
  assert.equal(noteTrend({ ...m, click_change_pct: null }), null);
  for (const values of [[8, NaN, 0], [42, 1, 0], [8, 5, 3], [8, null, 0]]) {
    const plot = noteTrend(m, { start: 'A', end: 'B', values });
    assert.equal(plot.direction, 'down');
    assert.ok(plot.firstY < plot.lastY && !plot.rolling);
    assert.equal(plot.points.split(' ').length, 2);
  }
  const flat = noteTrend({ ...m, after: { clicks: 8 }, click_change_pct: 0 });
  assert.equal(flat.direction, 'same');
  assert.equal(flat.firstY, flat.lastY);
  assert.doesNotMatch(flat.points, /NaN|Infinity/);
});

test('click direction, displayed grade and evidence are independent at all boundaries', () => {
  const { clickResult, verdict } = require('../lib/seo/review-model.ts');
  const change = (b, a) => ({
    before: { clicks: b }, after: { clicks: a },
    click_change_pct: b ? ((a - b) * 100) / b : null,
  });
  const n = { category: '内容更新', scope: 'specific' };
  for (const [a, label, direction] of [
    [131, '明显增长','点击增长'], [130, '明显增长','点击增长'], [129, '有所增长','点击增长'],
    [110, '有所增长','点击增长'], [109, '基本稳定','点击增长'], [100, '基本稳定','点击持平'],
    [99, '基本稳定','点击下降'], [90, '有所下降','点击下降'], [71, '有所下降','点击下降'],
    [70, '明显下降','点击下降'], [0, '明显下降','点击下降'],
  ]) {
    const v = verdict(n, { 14: change(100, a) }, ['update']);
    assert.deepEqual([v.direction, v.label, v.trust], [direction, label, '中']);
  }
  const small = verdict(n, { 14: change(8, 14) }, ['other edit']);
  assert.deepEqual([small.label, small.trust, small.hint], ['明显增长', '低', '样本偏小']);
  assert.equal(verdict(n, { 28: change(200, 201) }, ['edit']).trust, '高');
  assert.equal(verdict(n, { 7: change(20, 30) }).trust, '中');
  assert.equal(verdict(n, { 3: change(100, 150) }).trust, '低');
  for (const m of [change(0, 3), undefined, change(9, NaN), { ...change(70, 13), click_change_pct: null }])
    assert.equal(clickResult(m), null);
  assert.equal(verdict(n, { 7: change(0, 9) }).direction, '观察中');
  const page = { ...n, category: '发布新页' };
  assert.equal(verdict(page, { 7: change(0, 2) }).label, '已有点击');
  assert.equal(verdict({ ...page, firstImpression: '2026-04-01' }).label, '已有展示');
  assert.equal(verdict({ ...n, statsIssue: 'missing' }).label, '数据缺失');
  const c = verdict({ ...n, category:'转化入口' }, { 14: change(90, 120) });
  assert.deepEqual([c.label, c.check], ['明显增长', '需核对转化']);
});

test('strategy separates note counts from complete unique URL samples and ignores stale breakdowns', () => {
  const { strategyRows } = require('../lib/seo/review-model.ts');
  const { compareNote, pageChanges } = require('../lib/seo/local-note-stats.ts');
  const { dateAt } = require('../lib/seo/store.ts');
  const day = '2026-06-15';
  const daily = (b, a) => [-3,-2,-1,1,2,3].map((d) =>
    ({ date: dateAt(d, day), clicks: d < 0 ? b : a, impressions: 100 }));
  const urls = ['https://example.test/a', 'https://example.test/b', 'https://example.test/c'];
  const data = new Map([[urls[0], daily(3, 5)], [urls[1], daily(5, 3)], [urls[2], daily(1, 4).slice(1)]]);
  const stage = compareNote(day, [...data.values()].flat(), 3);
  const x = { id: 1, category:'内链优化', date:day, scope:'specific', page_urls:urls,
    d:3, stages:{ 3:stage }, flags:['update'] };
  x.pageChanges = pageChanges(x, urls, data);
  assert.deepEqual(x.pageChanges[3].deltas, [6, -6, null]);
  let row = strategyRows([x])[0];
  assert.deepEqual([row.n,row.pages,row.pageUp,row.flagged,row.average], [1,2,1,1,10]);
  const repeated = { ...x, id: 2, date: dateAt(2, day), page_urls: [urls[0]], stages: {3: compareNote(day, data.get(urls[1]), 3)} };
  row = strategyRows([repeated, x, {...x, scope:'all', id:3}])[0];
  assert.deepEqual([row.n,row.up,row.down,row.pageUp,row.pages], [3,2,1,0,2]);
  assert.equal(strategyRows([x], 14)[0].rate, null);
  x.pageChanges[3].after++;
  assert.equal(strategyRows([x])[0].pages, 0);
});

test('Behavior replay requires an allowed installation, owner, recent matching visit and safe structured events', async()=>{
 for(const r2 of [false,true]){
  const env=environment(),site_url='https://shop.example.org/', objects=new Map();
  if(r2)env.BUCKET={async put(k,v){objects.set(k,v)},async get(k){return objects.has(k)?{text:async()=>objects.get(k)}:null},async delete(keys){for(const k of [keys].flat())objects.delete(k)}};
  const control=(action,params={},who=owner)=>call(env,'/api/visitors',{site_url,action,...params},{},who);
  await require('../lib/seo/store.ts').put(env,'u1','@sites:registry:v1',{entries:[{site:site_url}]},0);
  const {install}=await (await control('enable')).json();
  const sid=Array.from({length:10},(_,i)=>'session-000'+i).find(s=>[...s].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,0)%5===0);
  const pid='page-000001',context={sid,pid},base={install,...context,path:'/products/item'};
  const headers={origin:'https://shop.example.org','user-agent':'Browser'};
  const post=(extra={},h=headers)=>call(env,'/api/behavior',{...base,consent:true,w:440,h:1200,v:680,depth:700,seq:1,ms:8200,clicks:[[222,333]],events:[[0,0,0,0],[100,2,120,360]],updates:[],layout:[[2,10,15,180,48,21,'Sample tile']],...extra},h,{});
  const list=async()=> (await (await control('behavior')).json()).rows;
  await post();assert.deepEqual(await list(),[]);
  await call(env,'/api/visit',base,headers,{});
  for(const bad of [{path:'/account'},{path:'/products/other'},{consent:false},{events:[[0,3,1,2]]},{clicks:[[0,1001]]},{layout:[[1,1,1,10,10,12,'https://bad.test/path']]},{layout:[[2,1,1,10,10,12,'a@example.org']]},{extra:'x'.repeat(40961)}])await post(bad);
  await post({},{...headers,origin:'https://other.example.org'});
  assert.deepEqual(await list(),[]);
  await post();await post({seq:3,depth:920});await post({seq:2});
  const rows=await list();
  assert.equal(rows.length,1);assert.equal(rows[0].depth,920);assert.ok(!rows[0].blob&&!rows[0].layout);
  assert.equal((await control('replay',context,{})).status,401);
  assert.equal((await control('replay',context,{...owner,'x-workspace-user-email':'other@example.org'})).status,403);
  assert.equal((await control('replay',{...context,site_url:'https://other.example.org/'})).status,404);
  const replay=await (await control('replay',context)).json();
  assert.equal(replay.layout[0][6],'Sample tile');assert.equal(replay.events.length,2);
  assert.equal(objects.size,r2?1:0);
  assert.ok(!JSON.stringify([...objects.values(),...env.sql.prepare('SELECT value FROM preferences').all()]).includes('Sample tile'));
  await control('disable');await post({seq:4});assert.equal((await list())[0].seq,3);
  const {dateAt}=require('../lib/seo/store.ts');
  assert.equal((await control('behavior',{day:dateAt(-15)})).status,400);
  const real=Date.now;
  try{Date.now=()=>real()+16*86400000;await list();assert.equal(objects.size,0);
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM preferences WHERE pref_key LIKE '%@behavior:%'").get().n,0);
  }finally{Date.now=real}
 }
});

test('V2 keeps the encrypted snapshot across cumulative updates and rejects untrusted metadata',async()=>{
 const {gzipSync}=require('node:zlib');
 for(const r2 of [false,true]){
  const env=environment(),site_url='https://shop.example.org/',blobs=new Map();
  if(r2)env.BUCKET={async put(k,v){blobs.set(k,v)},async get(k){return blobs.has(k)?{text:async()=>blobs.get(k)}:null},async delete(keys){for(const k of [keys].flat())blobs.delete(k)}};
  const admin=(action,extra={})=>call(env,'/api/visitors',{site_url,action,...extra});
  await require('../lib/seo/store.ts').put(env,'u1','@sites:registry:v1',{entries:[{site:site_url}]},0);
  const {install}=await (await admin('enable')).json();
  const sid=Array.from({length:10},(_,i)=>'sample-session-'+i).find(s=>[...s].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,0)%5===0);
  const pid='page-000001',visit={install,sid,pid,path:'/products/sample'};
  const headers={origin:'https://shop.example.org','user-agent':'Browser'};
  await call(env,'/api/visit',visit,headers,{});
  const list=async()=> (await (await admin('behavior')).json()).rows;
  const rr=gzipSync(JSON.stringify([{type:4,timestamp:10,data:{width:800,height:640}},{type:2,timestamp:11,data:{node:{type:0,id:1,childNodes:[]}}}])).toString('base64');
  const base={...visit,format:2,consent:true,w:800,v:640,h:2000,depth:500,seq:1,ms:10000,clicks:[[10,45]],targets:[['abcdef12','WhatsApp',1,100,400,1]],events:[],layout:[],updates:[]};
  const post=extra=>call(env,'/api/behavior?rr=1',{...base,...extra},headers,{});
  for(const extra of [{capture:'untrusted'},{capture:'out'},{limited:'bad'},{targets:[]},{targets:[['abcdef12','name@example.org',2,10,20,0]]},{rr:'invalid'},{tail:[{type:4}]},{rr,cdn:'not/cdn'},{consent:false}])await post(extra);
  assert.deepEqual(await list(),[]);
  await post({rr,cdn:'0000/0000/0001',capture:'ready'});
  await post({seq:2,capture:'ready',limited:true,changes:'',tail:[{type:3,timestamp:100,data:{source:5,text:'should not persist'}},{type:3,timestamp:101,data:{source:3,id:1,x:0,y:560}}]});
  const [index]=await list();
  assert.ok(index.rrweb&&index.replay&&!index.rr&&!index.tail&&!index.blob);
  assert.equal(index.targets[0][2],1);
  assert.equal(index.capture,'ready');assert.equal(index.limited,true);assert.equal(index.encodedBytes,rr.length);
  const replay=await (await admin('replay',{sid,pid})).json();
  assert.equal(replay.rr,rr);assert.equal(replay.tail.length,1);assert.equal(replay.tail[0].data.y,560);
  assert.equal(blobs.size,r2?1:0);
  assert.ok(!JSON.stringify([...blobs.values(),...env.sql.prepare('SELECT value FROM preferences').all()]).includes(rr));
  const unsampled={...base,sid:'session-unsampled-002'};
  await call(env,'/api/visit',{...visit,sid:unsampled.sid},headers,{});
  await post({...unsampled,rr,cdn:'0000/0000/0001'});
  assert.equal((await list()).length,1);
  await post(unsampled);assert.equal((await list()).length,2);
 }
});

test('V2 allowlist strips navigations, script execution, user input and contact data during replay',()=>{
 const {cleanEvent}=require('../lib/seo/replay-safe.ts');
 const snapshot=cleanEvent({type:2,timestamp:100,data:{node:{type:0,id:1,childNodes:[
 {type:2,id:2,tagName:'a',attributes:{onclick:'bad()',href:'https://bad.test/?secret=1',style:'background:url(https://bad.test/a)'},childNodes:[{type:3,id:3,textContent:'Published text and demo@example.org'}]},
 {type:2,id:4,tagName:'input',attributes:{value:'private value'}},
 {type:2,id:5,tagName:'script',attributes:{src:'https://bad.test/code'}},
 {type:2,id:6,tagName:'iframe',attributes:{srcdoc:'private value'}}
 ]}}},'0000/0000/0001');
 assert.match(JSON.stringify(snapshot),/Published text/);
 assert.doesNotMatch(JSON.stringify(snapshot),/private value|bad|example|onclick|srcdoc/);
 assert.equal(cleanEvent({type:3,timestamp:101,data:{source:5,text:'private value'}},''),undefined);
});

test('email slots follow contact events and merge by page without double counting', () => {
  const {mergeVisit} = require('../lib/seo/visitors.ts');
  const at = 10000;
  const payload = {sid:'sid-example-1',pid:'page-sample-1',path:'/es/pages/contact',at,events:['点击邮箱','复制邮箱']};
  let visit = mergeVisit(null, payload, at);
  assert.equal(visit.pages[0].emailActions, undefined);
  for (const n of [2, 1, 2, 0, -1, 121, 1.2, '9']) {
    visit = mergeVisit(visit, {...payload, emailActions:{contact_copy:n,contact_click:1,footer_click:1,unknown:8}}, at);
  }
  assert.deepEqual(visit.pages[0].emailActions, {contact_copy:2,contact_click:1,footer_click:1});
  visit = mergeVisit(visit,{...payload,pid:'page-sample-2',path:'/',events:['点击邮箱'],emailActions:{contact_copy:1,footer_click:2}},at+1);
  assert.deepEqual(visit.pages[1].emailActions, {footer_click:2});
  assert.equal(visit.pages[1].waClicks,undefined);
});

test('MCP discovery, docs and read key permissions match the actual dispatch table', async () => {
  const env = environment(),
    { manageKeys } = require('../lib/seo/keys.ts');
  const { version } = require('../lib/seo/version.ts');
  const req = async (method, params = {}, headers = {}) =>
    (await call(env, '/api/mcp', { id: 1, jsonrpc: '2.0', method, params }, headers)).json();
  const { result } = await req('initialize');
  assert.equal(result.serverInfo.version, version);
  assert.equal((await req('server/discover')).result.serverInfo.version, version);
  const catalog = await (await call(env, '/api/v1/mcp-tools')).json();
  assert.equal(catalog.version, version);
  assert.deepEqual(catalog.tools, (await req('tools/list')).result.tools);
  const guide = await (await call(env, '/api/v1/mcp.md')).text();
  assert.ok(guide.includes(version) && guide.includes('/api/mcp'));
  assert.equal(new Set(catalog.tools.map((t) => t.name)).size, catalog.tool_count);
  for (const t of catalog.tools) assert.ok(guide.includes(t.name), t.name);
  const key = await manageKeys(env, 'u1', {
    action: 'create',
    scope: 'read',
    kind: 'mcp',
    confirmed: true,
    updated: 0,
    name: 'test',
  });
  const hdr = { authorization: 'Bearer ' + key.token };
  const list = (await req('tools/list', {}, hdr)).result.tools;
  assert.equal(list.length, 57);
  for (const name of [
    'create_note',
    'inspect_urls',
    'apply_note_change',
    'preview_note_change',
    'refresh_search_history',
  ]) {
    assert.ok(!list.some((t) => t.name === name));
    const denied = await call(
      env,
      '/api/mcp',
      { method: 'tools/call', id: 3, jsonrpc: '2.0', params: { name, arguments: {} } },
      hdr,
    );
    if (name === 'refresh_search_history' && !catalog.tools.some((t) => t.name === name))
      assert.equal((await denied.json()).error.code, -32602);
    else assert.equal(denied.status, 403, name);
  }
  assert.ok(list.some((t) => t.name === 'get_live_visitors'));
  assert.ok(!guide.includes(key.token));
});
test('MCP filters live and historical sessions, distinguishes unobserved days and never discloses replay payloads', async () => {
  const env = environment(),
    { put, dateAt } = require('../lib/seo/store.ts'),
    { encrypt } = require('../lib/seo/accounts.ts');
  const day = dateAt(),
    now = Date.now(),
    sid = 'test-session-0001',
    pid = 'test-page-0001';
  await put(env, 'u1', '@sites:registry:v1', { independent: true, entries: [{ site: site_url }] }, 0);
  const run = async (name, extra = {}) =>
    (
      await (
        await call(env, '/mcp', {
          method: 'tools/call',
          id: 2,
          jsonrpc: '2.0',
          params: { name, arguments: { site_url, ...extra } },
        })
      ).json()
    ).result;
  const read = async (name, extra) => {
    const r = await run(name, extra);
    const text = r.content[0].text;
    assert.ok(!r.isError, text);
    assert.doesNotMatch(text, /192\.0\.2|test-session|test-page|secret-frame|"ip"|"sid"|"install"/);
    return JSON.parse(text);
  };
  assert.equal((await call(env, '/api/visitors', { action: 'enable', site_url })).status, 200);
  const save = async (key, row) => put(env, 'u1', key, await encrypt(env, 'u1', key, row), 0);
  for (const [i, events, emailActions] of [
    [1, ['点击邮箱', 'WhatsApp'], { footer_click: 2 }],
    [2, [], {}],
    [3, ['复制邮箱'], {}],
  ]) {
    const id = 'test-session-000' + i;
    await save('@visits:' + encodeURIComponent(site_url) + ':' + day + ':' + id, {
      sid: id,
      ip: '192.0.2.1',
      last: i === 1 ? now : now - 240000,
      source: i === 1 ? 'ChatGPT' : '直接访问',
      country: 'US',
      device: '手机',
      pages: [{ id: pid, path: '/pages/contact', events, emailActions, seconds: 4, at: now - 245000 }],
    });
  }
  await save('@behavior:' + day + ':' + encodeURIComponent(site_url) + ':' + sid + ':' + pid, {
    sid,
    pid,
    path: '/pages/contact',
    depth: 700,
    targets: [[1, 1, 2]],
    clicks: [[1, 1]],
    blob: 'secret-frame',
    replay: true,
  });
  const live = await read('get_live_visitors', {
    online_only: true,
    high_intent_only: true,
    ai_only: true,
    email_action: 'footer_click',
    wa_only: true,
  });
  assert.equal(live.raw_sessions, 3);
  assert.equal(live.excluded_low_interaction, 1);
  assert.equal(live.total.online, 1);
  assert.equal(live.rows[0].email_actions.footer_click, 2);
  assert.equal(live.rows[0].wa_minimum, true);
  const replay = await read('get_live_visitors', { replay_only: true });
  assert.equal(replay.total.sessions, 2);
  assert.equal(replay.count, 1);
  assert.equal((await read('get_live_visitors', { hide_low_interaction: false })).count, 3);
  assert.equal((await read('get_page_behavior', { quote_only: true })).rows[0].scroll_50, 1);
  assert.deepEqual(
    (
      await read('get_page_behavior', { view: 'funnel', steps: [{ kind: '进站' }, { kind: '询价点击' }] })
    ).rows.map((r) => r.sessions),
    [2, 1],
  );
  const history = await read('get_visitor_summary', { days: 2, email_action: 'contact_copy' });
  assert.equal(history.observed_days, 1);
  assert.equal(history.days_with_records, 0);
  assert.equal(history.rows[0].sessions, null);
  assert.equal(history.rows[1].sessions, 0);
  assert.equal((await read('get_visitor_sessions', { days: 1, email_action: 'copy' })).count, 1);
  assert.equal((await read('get_visitor_summary', { days: 1 })).total.footer_click, 2);
  for (const [name, args] of [
    ['get_live_visitors', { action: 'enable' }],
    ['get_live_visitors', { date: dateAt(-1), online_only: true }],
    ['get_page_behavior', { view: 'funnel' }],
    ['get_visitor_sessions', { email_action: 'mail' }],
    ['get_ga4_report', { detail: 'events', view: 'events' }],
    ['get_indexnow_status', { action: 'scan' }],
    ['get_index_coverage', { site_url: 'https://other.example.com/' }],
    ['get_bing_history', { kind: 'collectDetails' }],
  ])
    assert.equal((await run(name, args)).isError, true, name);
  assert.equal((await read('get_index_coverage')).indexed_pct, null);
  assert.equal((await read('get_indexnow_status')).configured, false);
  assert.equal((await read('get_indexnow_receipts')).rows.length, 0);
});
test('MCP evidence separates partial rankings, missing samples and invalid CTR from real zeros', () => {
  const { evidence } = require('../lib/seo/mcp-evidence.ts');
  const result = evidence(
    'get_bing_search',
    { days: 28 },
    {
      traffic_days: 28,
      prev_traffic_days: 27,
      position_days: 4,
      position_source: 'pages',
      prev_position_source: 'pages',
      summary: { position: 4, position_change: -1, click_change_pct: 3 },
      queries: [{ clicks: 3, impressions: 1, ctr: 300, prev_clicks: 0, prev_impressions: 0 }],
      lost_pages: [{ clicks: 0, impressions: 0, click_change_pct: -100 }],
      daily: [{ clicks: 0, impressions: 40, ctr: 0 }],
    },
  );
  assert.equal(result.queries[0].ctr, null);
  assert.equal(result.queries[0].clicks, 3);
  assert.equal(result.queries[0].prev_clicks, null);
  assert.equal(result.lost_pages[0].click_change_pct, null);
  assert.equal(result.summary.position_change, null);
  assert.equal(result.summary.click_change_pct, null);
  assert.equal(result.summary.position, 4);
  assert.equal(result.daily[0].ctr, 0);
  assert.ok(result.data_quality.warnings.length >= 3);
  assert.equal(
    evidence('query_gsc', { start_row: 10 }, { has_more: true, rows: [{}, {}] }).data_quality.next_start_row,
    12,
  );
  assert.equal(
    evidence('get_ga4_report', { detail: 'events', offset: 6 }, { limited: true, rows: [{}] }).next_offset,
    7,
  );
  const compare = evidence(
    'compare_visitor_periods',
    {},
    {
      observed_days: 1,
      days_without_records: ['2026-12-24'],
      days: 2,
      previous: { days: 2 },
      change: { sessions: -1 },
    },
  );
  assert.equal(compare.change, null);
});
test('MCP platform reports use only the active site binding and never forward raw credentials', async () => {
  const env = environment(),
    { put, dateAt } = require('../lib/seo/store.ts'),
    { encrypt } = require('../lib/seo/accounts.ts');
  const day = dateAt(-3),
    secret = 'mock-credential-not-returned';
  await put(env, 'u1', '@sites:registry:v1', { independent: true, entries: [{ site: site_url }] }, 0);
  const key = '@bindings:' + site_url;
  const providers = {
    bing: { sites: [site_url] },
    yandex: { user: 'u1', sites: [{ url: site_url, id: '1' }] },
    cloudflare: { host: 'www.example.com', zone: 'demo' },
    gmc: { account: '1234567890', method: 'token' },
  };
  const bindings = {};
  for (const [provider, info] of Object.entries(providers))
    bindings[provider] = {
      sealed: await encrypt(env, 'u1', key + '|' + provider, { ...info, token: secret }),
    };
  await put(env, 'u1', key, bindings, 0);
  const get = async (name, args) => {
    const r = (
      await (
        await call(env, '/mcp', {
          id: 2,
          method: 'tools/call',
          params: { name, arguments: { site_url, ...args } },
        })
      ).json()
    ).result;
    const data = r.content[0].text;
    assert.ok(!r.isError, name + ' ' + data);
    assert.ok(!data.includes(secret) && !data.includes('1234567890'));
    return JSON.parse(data);
  };
  const original = global.fetch;
  let reads = 0;
  try {
    global.fetch = async (url, opts) => {
      reads++;
      if (String(url).includes('graphql'))
        return Response.json({
          data: {
            viewer: {
              zones: [
                { b0: [{ count: 3, dimensions: { clientRequestPath: '/demo', edgeResponseStatus: 200 } }] },
              ],
            },
          },
        });
      if (String(url).includes('reports:search'))
        return Response.json({
          results: [{ productPerformanceView: { offerId: 'example', clicks: 2, impressions: 50 } }],
        });
      if (String(url).includes('search-queries/all/history'))
        return Response.json({
          indicators: { TOTAL_CLICKS: [{ date: day, value: 0 }], TOTAL_SHOWS: [{ date: day, value: 15 }] },
        });
      throw new Error('unexpected remote access');
    };
    for (const name of ['get_bing_history', 'get_yandex_history']) {
      const d = await get(name, { days: 7, compare: true });
      assert.equal(d.complete, false);
      assert.equal(d.observed, 0);
      assert.equal(d.rows.length, 0);
    }
    assert.equal(reads, 0);
    const ya = await get('get_yandex_search', { days: 2, end_date: day });
    assert.equal(ya.observed, 1);
    assert.equal(ya.daily[0].clicks, null);
    assert.equal(ya.daily[1].clicks, 0);
    assert.equal((await get('get_cloudflare_crawlers', { days: 1 })).rows[0].visits, 3);
    assert.equal((await get('get_merchant_report', { days: 28 })).rows[0].ctr, 4);
    assert.equal(reads, 3);
  } finally {
    global.fetch = original;
  }
});
test('MCP comparison rules preserve complete results, flag missing coverage and ignore empty error lists', () => {
  const { evidence } = require('../lib/seo/mcp-evidence.ts');
  const dash = evidence(
    'get_dashboard',
    {},
    { days: 7, observed_days: 6, previous_observed_days: 7, totals: { click_change_pct: 50, clicks: 30 } },
  );
  assert.equal(dash.totals.click_change_pct, null);
  assert.equal(dash.totals.clicks, 30);
  const portfolio = evidence(
    'get_portfolio_summary',
    {},
    {
      comparable_sites: 0,
      evaluated_sites: 1,
      sites: [{ partial: true, has_data: true, clicks_delta: 5 }],
      totals: { clicks_delta: 5 },
    },
  );
  assert.equal(portfolio.sites[0].clicks_delta, null);
  assert.equal(portfolio.totals.clicks_delta, null);
  const gsc = evidence(
    'query_gsc',
    { dimensions: ['date'] },
    {
      start_date: '2025-01-01',
      end_date: '2025-01-03',
      rows: [{ date: '2025-01-01' }, { date: '2025-01-03' }],
    },
  );
  assert.deepEqual(gsc.data_quality.days_without_rows, ['2025-01-02']);
  assert.deepEqual(evidence('get_decay_map', {}, { partial_failure: [] }).data_quality.warnings, []);
  const ok = evidence(
    'get_bing_search',
    { days: 7 },
    {
      traffic_days: 7,
      prev_traffic_days: 7,
      position_days: 7,
      prev_position_days: 7,
      position_source: 'traffic',
      prev_position_source: 'traffic',
      summary: { position_change: -2, click_change_pct: 10 },
    },
  );
  assert.equal(ok.summary.position_change, -2);
  assert.equal(ok.summary.click_change_pct, 10);
});
