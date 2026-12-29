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

test('a configured bridge is isolated in independent mode for web, MCP and importer', async () => {
  const env = environment();
  env.FSEO_API_KEY = 'unused';
  const first = await wh(env, { action: 'status' });
  assert.equal(first.canBridge, true);
  const added = await wh(env, { action: 'register', confirmed: true, updated: first.updated });
  const changed = await wh(env, { action: 'mode', confirmed: true, strict: true, updated: added.updated });
  const s = await wh(env, { action: 'status' });
  assert.equal(s.strict, true);
  assert.equal(s.canBridge, true);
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
  await wh(env, { action: 'mode', confirmed: true, strict: false, updated: changed.updated });
  assert.equal((await wh(env, { action: 'status' })).strict, false);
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
