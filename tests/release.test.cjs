const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript');
require.extensions['.ts'] = (m, file) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
const { inference } = require('../components/console/inference.ts');
const { cloudLog, merchantData } = require('../lib/seo/cloud-data.ts');
const { due } = require('../lib/seo/mail.ts');
test('paired inference excludes buffer, detects lift and suppresses incomplete windows', () => {
  const rows = Array.from({ length: 43 }, (_, k) => ({
    date: String(100 + k),
    trial: k === 21 ? 9999 : k + 10 + (k > 21 ? 5 : 0) + (k % 3),
    control: k,
    wa: 1,
    wb: 1,
  }));
  const result = inference(rows, '121', '122');
  assert.equal(result.offset, 11);
  assert.ok(result.r > 0.98);
  assert.ok(result.interval.lo < 5 && result.interval.hi > 5 && result.interval.p < 0.05);
  assert.equal(inference(rows.slice(10), '121', '122').interval, null);
  rows[2].control = null;
  assert.equal(inference(rows, '121', '122').interval, null);
});
test('weighted baseline and constant series', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    date: String(i + 100),
    trial: i ? 1 : 4,
    control: 1,
    wa: i ? 1 : 7,
    wb: 1,
  }));
  const r = inference(rows, '115', '115');
  assert.equal(r.offset, 1);
  assert.equal(r.r, null);
});
test('Shanghai Monday mail gates and sent-day dedup', () => {
  const cfg = { weekly: true, alert: true };
  const monday = new Date('2026-12-28T01:00:00Z');
  assert.deepEqual(due(cfg, monday), ['alert', 'weekly']);
  assert.deepEqual(due({ ...cfg, done_alert: '2026-12-28', done_weekly: '2026-12-28' }, monday), []);
  assert.deepEqual(due(cfg, new Date('2026-12-28T00:29:00Z')), []);
});
test('full crawler set, skipped dates and partial feed diagnostics', async (t) => {
  const orig = global.fetch;
  t.after(() => {
    global.fetch = orig;
  });
  const zones = [
    Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        'b' + i,
        Array.from({ length: 160 }, () => ({
          count: 2,
          dimensions: { clientRequestPath: '/', edgeResponseStatus: 200 },
        })),
      ]),
    ),
  ];
  global.fetch = async () => Response.json({ data: { viewer: { zones } } });
  const r = await cloudLog(
    { host: 'example.com', zone: '1'.repeat(32), token: 'sample' },
    { days: 30, bot: 'all' },
  );
  assert.equal(new Set(r.rows.map((x) => x.bot)).size, 12);
  assert.ok(r.truncated && r.missing.length > 0);
  assert.equal(new Set([...r.rows.map((x) => x.date), ...r.missing]).size, 30);
  global.fetch = async (u) =>
    Response.json(
      String(u).includes('latest')
        ? { processingState: 'OK' }
        : { dataSources: Array.from({ length: 21 }, (_, i) => ({ dataSourceId: String(i), input: 'FILE' })) },
    );
  const v = await merchantData({ account: '123', method: 'token', token: 'sample' }, { view: 'sources' });
  assert.equal(v.rows[20].status, '本次未查询');
  assert.equal(v.truncated, true);
});
test('scheduled refresh waits for Shanghai morning', () => {
  const { ready } = require('../server/background.ts');
  assert.equal(ready(new Date('2026-12-30T00:59:00Z')), false);
  assert.equal(ready(new Date('2026-12-30T01:00:00Z')), true);
});
const path = require('node:path');
test('popup only queries the matching workspace and strips private URL components', async () => {
  const vm = require('node:vm');
  const src = fs.readFileSync(path.join(__dirname, '../components/console/settings-tools.tsx'), 'utf8');
  const body = src.split('const worker = `const origin=')[1].split('show();`')[0];
  const origin = 'https://studio.example.test',
    elements = {},
    calls = [];
  const document = { querySelector: (q) => (elements[q] ||= { value: '28', getContext: () => ({}) }) };
  const chrome = {
    tabs: {
      query: async (o) =>
        o.active ? [{ url: 'https://example.com/a?secret=hidden#token' }] : [{ id: 3, url: origin + '/app' }],
    },
    scripting: { executeScript: async (o) => [{ result: await o.func(...o.args) }] },
  };
  const fetch = async (route, init) => {
    assert.equal(route, '/api/data');
    const b = JSON.parse(init.body);
    calls.push(b);
    return Response.json({
      data:
        b.name === 'list_sites'
          ? { sites: [{ site_url: 'https://example.com/' }] }
          : { total_clicks: 2, total_impressions: 10, top_queries: [{ query: 'sample', clicks: 2 }] },
    });
  };
  const location = { origin, pathname: '/app' };
  const script = vm.runInNewContext('`const origin=' + body + 'show();`', { location });
  await vm.runInNewContext(script, { location, URL, document, chrome, fetch });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].args, {
    site_url: 'https://example.com/',
    page_url: 'https://example.com/a',
    days: 28,
    limit: 5,
  });
  assert.match(elements.strong.textContent, /20.00%/);
});
test('Gmail sends UTF-8 only after scoped refresh and rejects read access', async (t) => {
  const { parseGmail, sendGmail } = require('../lib/seo/gmail.ts');
  const g = parseGmail(
    JSON.stringify({
      client_id: 'test.apps.googleusercontent.com',
      client_secret: 'mock',
      refresh_token: 'fake',
      access_token: 'discard',
    }),
  );
  assert.equal(g.access_token, undefined);
  assert.throws(() => parseGmail('{}'));
  let calls = 0,
    broad = false;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++;
    assert.equal(init.redirect, 'error');
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(new URLSearchParams(init.body).get('grant_type'), 'refresh_token');
      return Response.json({
        scope: 'https://www.googleapis.com/auth/gmail.send' + (broad ? ' extra' : ''),
        expires_in: 3600,
        access_token: 'mock',
      });
    }
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(init.headers.Authorization, 'Bearer mock');
    const s = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString();
    assert.match(s, /To: receiver@example.org/);
    assert.equal(Buffer.from(s.split('\r\n\r\n')[1], 'base64').toString(), '测试正文');
    assert.equal(
      [...s.matchAll(/UTF-8\?B\?([^?]+)\?=/g)].map((x) => Buffer.from(x[1], 'base64').toString()).join(''),
      '测试每周报告 关键词排名变化',
    );
    return Response.json({ id: 'ok' });
  });
  const send = () =>
    sendGmail(
      g,
      'sender@example.org',
      'receiver@example.org',
      '测试每周报告 关键词排名变化',
      '测试正文',
      'abc',
    );
  assert.ok((await send()).accepted);
  broad = true;
  await assert.rejects(send);
  assert.equal(calls, 3);
});

test('email HTML is escaped, rank-aware and available with plain fallback', () => {
  const { layout } = require('../lib/seo/mail-layout.ts');
  const { mime } = require('../lib/seo/gmail.ts');
  const row = {
    name: '<img src=x>',
    clicks: 10,
    prev_clicks: 0,
    position: 5,
    prev_position: 8,
    impressions: 80,
    prev_impressions: 100,
  };
  const html = layout(
    'example.org',
    'alert',
    { current: {}, previous: {} },
    row,
    [{ label: '关键词', rows: [{ row, trigger: ['展示'] }] }],
    true,
  );
  assert.ok(
    html.includes('↑ 3 位') &&
      html.includes('↓ 20%') &&
      html.includes('触发 · 展示') &&
      !html.includes('<img'),
  );
  const msg = Buffer.from(
    mime('a@example.org', 'b@example.org', '中文', '备用', 'abc', html),
    'base64url',
  ).toString();
  assert.match(msg, /multipart\/alternative/);
  assert.ok(msg.indexOf('text/plain') < msg.indexOf('text/html'));
  assert.equal(
    Buffer.from(msg.split('text/html')[1].split('\r\n\r\n')[1].split('\r\n--')[0], 'base64').toString(),
    html,
  );
});
test('tab cache isolates keys and accounts, ignores errors and clears pending writes', async () => {
  const { startViews, viewSlot, resetViews, cacheable } = require('../components/console/quick-view.ts');
  const { randomSecret } = require('../lib/seo/seal.ts');
  const old = global.sessionStorage;
  try {
    const items = {};
    global.sessionStorage = new Proxy(
      { getItem: (k) => items[k], setItem: (k, v) => (items[k] = v), removeItem: (k) => delete items[k] },
      {
        ownKeys: () => Object.keys(items),
        getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
      },
    );
    const secret = randomSecret();
    startViews(secret, 'one');
    const slot = await viewSlot('one', 'private query');
    assert.equal(await viewSlot('two', 'private query'), undefined);
    await slot.save({ items: [{ error: 'failed' }] });
    assert.equal(await slot.get(), undefined);
    await slot.save({ title: 'private query' });
    assert.ok(!JSON.stringify(items).includes('private query'));
    assert.equal((await slot.get()).value.title, 'private query');
    startViews(randomSecret(), 'one');
    assert.equal(await (await viewSlot('one', 'private query')).get(), undefined);
    resetViews();
    await slot.save({ x: 1 });
    assert.equal(Object.keys(items).length, 0);
    for (const n of ['inspect_urls', 'get_notes', '@mail', '@access', '@session', '@changes'])
      assert.equal(cacheable(n, {}), false);
    assert.equal(cacheable('query_gsc', { data_state: 'all' }), false);
  } finally {
    global.sessionStorage = old;
    startViews('', '');
  }
});
test('monthly batches preserve clicks, isolate bindings, refresh on demand and retry failed months', async () => {
  const { monthPack, windowMonths } = require('../lib/seo/fast-months.ts');
  const { randomSecret } = require('../lib/seo/seal.ts');
  const { dateAt } = require('../lib/seo/store.ts');
  const site = 'https://example.org/',
    months = windowMonths(dateAt()).slice(0, 2);
  const rows = new Map();
  let calls = 0;
  const env = {
    SITE_VAULT_KEY: randomSecret(),
    seo: {
      strict: true,
      resolve: async (n, a) => {
        calls++;
        assert.equal(n, 'query_gsc');
        assert.equal(a.row_limit, 25000);
        if (calls === 2) throw Error('temporary');
        return { data: { source: 'google', rows: [{ page: site + 'test', clicks: 3, impressions: 23 }] } };
      },
    },
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              first: async () => rows.get(args.join('|')),
              run: async () => {
                const [u, k, v, t] = sql.startsWith('INSERT') ? args : [args[2], args[3], args[0], args[1]];
                rows.set(u + '|' + k, { value: v, updated: t });
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  };
  rows.set('u|@sites:registry:v1', { updated: 1, value: JSON.stringify({ entries: [{ site }] }) });
  rows.set('u|@bindings:' + site, { updated: 2, value: JSON.stringify({ gsc: { sealed: true } }) });
  const run = (args = {}) => monthPack(env, 'u', { site, months, ...args });
  const first = await run();
  assert.ok(first.items[1].error);
  assert.deepEqual(first.items[0].rows, [[site + 'test', 3, 23]]);
  assert.equal((await run()).items.length, 2);
  assert.equal(calls, 3);
  await run();
  assert.equal(calls, 3);
  await run({ force: true });
  assert.equal(calls, 5);
  rows.get('u|@bindings:' + site).updated++;
  await run();
  assert.equal(calls, 7);
  await assert.rejects(run({ site: 'https://other.example/' }));
  await assert.rejects(run({ months: ['2000-01'] }));
  assert.equal(calls, 7);
});

test('server snapshots isolate accounts, binding revisions, requests and manual refresh', async () => {
  const { DatabaseSync } = require('node:sqlite'),
    db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE preferences(user_id TEXT,pref_key TEXT,value TEXT,updated INTEGER,PRIMARY KEY(user_id,pref_key))',
  );
  const env = {
    SITE_VAULT_KEY: require('../lib/seo/seal.ts').randomSecret(),
    DB: {
      prepare(sql) {
        const s = db.prepare(sql);
        return {
          bind(...v) {
            return {
              first: () => s.get(...v),
              all: () => ({ results: s.all(...v) }),
              run: () => s.run(...v),
            };
          },
        };
      },
      batch: (list) => list.map((s) => s.run()),
    },
  };
  const { snapshot } = require('../lib/seo/snapshots.ts');
  let scans = 0;
  const decay = (refresh = false) =>
    snapshot(
      env,
      'decay',
      'get_decay_map',
      { site_url: 'https://example.com/', months: 12, sitemap_only: true },
      { enabled: true, refresh, hit: false },
      async () => ({ source: 'google', scan: ++scans, declining_pages: [] }),
    );
  assert.equal((await decay()).scan, 1);
  assert.equal((await decay()).scan, 1);
  db.prepare('INSERT INTO preferences VALUES(?,?,?,?)').run(
    'decay',
    '@map-queue:https://example.com/',
    '[]',
    Date.now(),
  );
  assert.equal((await decay()).scan, 1); // Inspection queue changes cannot alter the sitemap cohort.
  db.prepare('INSERT INTO preferences VALUES(?,?,?,?)').run(
    'site-baseline-v1',
    'baseline:history:https://example.com/',
    '[]',
    Date.now(),
  );
  assert.equal((await decay()).scan, 2);
  assert.equal((await decay(true)).scan, 3);
  db.prepare('DELETE FROM preferences WHERE user_id=?').run('decay');
  let calls = 0;
  const a = { site_url: 'https://example.com/', days: 90, limit: 1, view: 'all' };
  const run = (id = 'a', params = {}, refresh = false) =>
    snapshot(
      env,
      id,
      'get_rank_tracking',
      { ...a, ...params },
      { enabled: true, refresh, hit: false },
      async (args) => {
        calls++;
        assert.equal(args.limit, 10000);
        return {
          source: 'google',
          keywords: [
            { keyword: 'alpha term', position_change: 1 },
            { keyword: 'beta term', position_change: -2 },
          ],
        };
      },
    );
  assert.equal((await run()).matched, 2);
  const whole = await snapshot(
    env,
    'a',
    'get_rank_tracking',
    a,
    { enabled: true, rankRequest: a },
    async () => assert.fail('expected warm ranking snapshot'),
  );
  assert.equal(whole.keywords.length, 2);
  assert.equal((await run()).keywords.length, 1);
  assert.equal((await run('a', { search: 'Beta' })).keywords[0].keyword, 'beta term');
  assert.equal((await run('a', { view: 'improved' })).matched, 1);
  assert.equal(calls, 1);
  assert.ok(!db.prepare('SELECT value FROM preferences').get().value.includes('alpha term'));
  await run('b');
  await run('a', { days: 28 });
  await run('a', {}, true);
  assert.equal(calls, 4);
  for (const key of ['@bindings:', '@owned:v1:']) {
    db.prepare("INSERT INTO preferences VALUES('a',?,'{}',1)").run(key + a.site_url);
    await run();
  }
  assert.equal(calls, 6);
  const q = { site_url: a.site_url, dimensions: ['date'], days: 28, row_limit: 500 };
  let partial = 0;
  for (let i = 0; i < 2; i++)
    await snapshot(env, 'a', 'query_gsc', q, { enabled: true }, async () => {
      partial++;
      return { source: 'google', has_more: true };
    });
  assert.equal(partial, 2);
  db.close();
});
test('daily updates replace seven trailing days and reject gaps and incomplete baselines', () => {
  const { tailRange } = require('../lib/seo/snapshots.ts');
  const old = {
    start_date: '2026-06-01',
    end_date: '2026-06-28',
    rows: Array.from({ length: 28 }, (_, i) => ({ date: '2026-06-' + String(i + 1).padStart(2, '0') })),
  };
  const plan = (o) => tailRange(o, '2026-06-02', '2026-06-29');
  assert.equal(plan(old).from, '2026-06-23');
  assert.equal(plan(old).rows.length, 21);
  for (const other of [
    { metadata: {} },
    { has_more: true },
    { rows: old.rows.slice(2) },
    { truncated: true },
  ])
    assert.equal(plan({ ...old, ...other }), undefined);
});
test('verified cross-tab reports expire, isolate sessions and tolerate unavailable storage', async () => {
  const { startViews, viewSlot, resetViews, shareReport } = require('../components/console/quick-view.ts');
  const { randomSecret } = require('../lib/seo/seal.ts');
  const oldSession = global.sessionStorage,
    oldLocal = global.localStorage,
    clock = Date.now;
  const storage = () =>
    Object.create({
      getItem(k) {
        return this[k];
      },
      setItem(k, v) {
        this[k] = v;
      },
      removeItem(k) {
        delete this[k];
      },
    });
  try {
    global.sessionStorage = storage();
    global.localStorage = storage();
    const token = randomSecret();
    startViews(token, 'one');
    const slot = await viewSlot('one', 'secret path', true);
    for (const bad of [{ partial: true }, { items: [{ has_more: true }] }, { error: 'x' }])
      await slot.save(bad);
    assert.equal(Object.keys(global.localStorage).length, 0);
    await slot.save({ title: 'secret path' });
    global.sessionStorage = storage();
    assert.ok(!JSON.stringify(global.localStorage).includes('secret path'));
    assert.equal((await (await viewSlot('one', 'secret path', true)).get()).value.title, 'secret path');
    assert.equal(await (await viewSlot('one', 'secret path')).get(), undefined);
    startViews(randomSecret(), 'one');
    assert.equal(await (await viewSlot('one', 'secret path', true)).get(), undefined);
    startViews(token, 'one');
    Date.now = () => clock() + 301000;
    assert.equal(await (await viewSlot('one', 'secret path', true)).get(), undefined);
    assert.equal(Object.keys(global.localStorage).length, 0);
    assert.equal(shareReport('@baseline', { kind: 'tracking' }), false);
    assert.equal(shareReport('get_notes', {}), false);
    assert.equal(shareReport('query_gsc', { data_state: 'all' }), false);
    assert.ok(shareReport('@month-pack', {}));
    global.localStorage = undefined;
    const tab = await viewSlot('one', 'fresh', true);
    await tab.save({ ok: true });
    assert.ok((await tab.get()).value.ok);
    resetViews();
    assert.equal(await tab.get(), undefined);
  } finally {
    Date.now = clock;
    global.sessionStorage = oldSession;
    global.localStorage = oldLocal;
    startViews('', '');
  }
});

test('MCP private note change safeguards', async () => {
  const { DatabaseSync } = require('node:sqlite'),
    db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE preferences(user_id TEXT,pref_key TEXT,value TEXT,updated INTEGER,PRIMARY KEY(user_id,pref_key))',
  );
  const env = {
    SITE_VAULT_KEY: require('../lib/seo/seal.ts').randomSecret(),
    DB: {
      prepare(sql) {
        const s = db.prepare(sql);
        return {
          bind(...v) {
            return {
              first: () => s.get(...v),
              all: () => ({ results: s.all(...v) }),
              run: () => ({ meta: s.run(...v) }),
            };
          },
        };
      },
      batch: (list) => list.map((s) => s.run()),
    },
  };
  env.seo = { strict: true };
  const { noteChange, workspaceEdit } = require('../lib/seo/workspace.ts');
  const site = 'https://example.com/',
    user = 'sample';
  const seed = (key, value) =>
    db.prepare('INSERT INTO preferences VALUES(?,?,?,1)').run(user, key, JSON.stringify(value));
  seed('@sites:registry:v1', { independent: true, entries: [{ site }] });
  seed('@owned:v1:' + site, {
    notes: [1, 2, 3].map((id) => ({
      id,
      title: 'entry' + id,
      description: 'description' + id,
      date: new Date().toISOString().slice(0, 10),
      scope: 'specific',
      page_urls: [site + id],
      shared: id === 3,
    })),
    words: [],
    groups: [],
    topics: [],
    imports: {},
  });
  const input = { site_url: site, action: 'merge', note_ids: [1, 2], title: 'merged' };
  const preview = (b) => noteChange(env, user, 'preview_note_change', b);
  const apply = (b, p) =>
    noteChange(env, user, 'apply_note_change', { confirmed: true, ...b, preview_token: p.preview_token });
  const list = () => workspaceEdit(env, user, { site, action: 'list' });
  for (const note_ids of [[1, 1], [1, 3], [1, 4], [1]]) await assert.rejects(preview({ ...input, note_ids }));
  const p = await preview(input);
  assert.deepEqual(p.kept.page_urls, [site + '1', site + '2']);
  assert.match(p.kept.description, /description2/);
  await assert.rejects(apply({ ...input, confirmed: false }, p));
  await assert.rejects(apply({ ...input, title: 'different' }, p));
  assert.equal((await list()).notes.length, 0);
  const del = { site_url: site, action: 'delete', note_ids: [1] };
  const stale = await preview(del);
  await apply(input, p);
  const scoped = await require('../lib/seo/source-router.ts').scopedSources({ ...env, seo: undefined }, user);
  const readNotes = async () => {
    const args = { site_url: site, include_metrics: false };
    return (
      (await require('../lib/seo/workspace.ts').editedRead(scoped, user, 'get_notes', args)) ??
      (await require('../lib/seo/provider.ts').runTool(scoped, 'get_notes', args))
    ).notes;
  };
  assert.deepEqual(
    (await readNotes()).filter((r) => r.id !== 3).map((r) => r.title),
    ['merged'],
  );
  await assert.rejects(apply(input, p));
  await assert.rejects(apply(del, stale));
  assert.equal((await list()).notes.find((n) => n.id === 2).deleted, true);
  await apply(del, await preview(del));
  assert.equal((await list()).notes.filter((n) => n.deleted).length, 2);
  assert.equal((await readNotes()).length, 1);
  for (const id of [1, 2])
    await workspaceEdit(env, user, {
      action: 'note.reset',
      site,
      id,
      confirmed: true,
      updated: (await list()).updated,
    });
  assert.deepEqual((await readNotes()).map((r) => r.title).sort(), ['entry1', 'entry2', 'entry3']);
  const { manageKeys, serviceIdentity } = require('../lib/seo/keys.ts');
  const keys = await manageKeys(env, user, { action: 'list' });
  const { token } = await manageKeys(env, user, {
    action: 'create',
    name: 'test',
    kind: 'mcp',
    scope: 'write',
    confirmed: true,
    writeConfirmed: true,
    updated: keys.updated,
  });
  const req = new Request(site, { headers: { authorization: 'Bearer ' + token } });
  await assert.rejects(serviceIdentity(req, env, 'mcp', 'apply_note_change'), /MCP/);
  db.close();
});

const { searchSeries, searchDetails } = require('../lib/seo/yandex-search.ts');
test('Yandex merges dated observations without counting gaps as zero', () => {
  const d = searchSeries(
    '2025-01-01',
    '2025-01-04',
    [
      { date: '2025-01-01', clicks: 1, impressions: 10, position: 2 },
      { date: '2025-01-02', clicks: 0, impressions: 0 },
      { date: '2025-01-03', clicks: null, impressions: 7 },
    ],
    [{ date: '2025-01-04', clicks: 3, impressions: 30, position: 6 }],
  );
  assert.equal(d.observed, 3);
  assert.equal(d.daily[1].clicks, 0);
  assert.equal(d.daily[2].clicks, null);
  assert.deepEqual(d.summary, { clicks: 4, impressions: 40, position: 5, ctr: 10 });
});
test('Yandex details compare adjacent weeks and preserve missing ranks', () => {
  const point = (date, position) =>
    ['CLICKS', 'IMPRESSIONS', 'POSITION'].map((field, i) => ({
      date: '2025-01-' + date,
      field,
      value: [1, 5, position][i],
    }));
  const data = searchDetails(
    {
      count: 503,
      text_indicator_to_statistics: [
        [6, 4],
        [4, 6],
        [null, 1],
      ].map(([a, b]) => ({
        text_indicator: { value: 'sample' },
        popular_complementary_indicator: { value: '/example' },
        statistics: [...point('07', a), ...point('14', b)],
      })),
    },
    500,
  );
  assert.deepEqual(
    data.rows.map((d) => d.gain),
    [2, -2, null],
  );
  assert.equal(data.rows[0].ctr, 20);
  assert.equal(data.rows[0].related, '/example');
  assert.equal(data.start, '2025-01-08');
  assert.equal(data.prior, '2025-01-01');
  assert.equal(data.offset, 500);
  assert.equal(data.count, 503);
  assert.throws(() => searchDetails({}, 0));
});
