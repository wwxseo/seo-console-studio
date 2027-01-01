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
const { reserve, acknowledge, center, checkReceipts, interpret } = require('../lib/seo/indexnow-center.ts');
const { indexNow } = require('../lib/seo/indexnow.ts');
const { encrypt } = require('../lib/seo/accounts.ts');
const { randomSecret } = require('../lib/seo/seal.ts');
const { dateAt, put, read } = require('../lib/seo/store.ts');
const { pollBing } = require('../lib/seo/bing-sources.ts');
const site = 'https://example.org/',
  day = 86400000;
async function setup(t) {
  const db = new (require('node:sqlite').DatabaseSync)(':memory:');
  db.exec(
    require('node:fs').readFileSync(
      require('node:path').join(__dirname, '../drizzle/0002_loose_rattler.sql'),
      'utf8',
    ),
  );
  db.exec(
    'CREATE TABLE preferences(user_id text,pref_key text,value text,updated integer,PRIMARY KEY(user_id,pref_key))',
  );
  const original = global.fetch;
  t.after(() => {
    db.close();
    global.fetch = original;
  });
  const env = {
    SITE_VAULT_KEY: randomSecret(),
    DB: {
      prepare(sql) {
        const query = (...v) => ({
          async run() {
            return { meta: db.prepare(sql).run(...v) };
          },
          async first() {
            return db.prepare(sql).get(...v);
          },
          async all() {
            return { results: db.prepare(sql).all(...v) };
          },
        });
        return { ...query(), bind: query };
      },
      async batch(list) {
        return Promise.all(list.map((s) => s.run()));
      },
    },
  };
  const bind = '@bindings:' + site;
  await put(env, 'u', '@sites:registry:v1', { entries: [{ site }] }, 0);
  await put(
    env,
    'u',
    bind,
    { bing: { sealed: await encrypt(env, 'u', bind + '|bing', { sites: [site], token: 'sample' }) } },
    0,
  );
  return { db, env };
}
test('IndexNow tracks every URL, including retries and delayed milestones, and never assumes a crawl is indexed', async (t) => {
  const { db, env } = await setup(t),
    at = Date.now() - day - 10000;
  const paths = Object.fromEntries(Array.from({ length: 100 }, (_, i) => ['/fr/blogs/a/' + i, i]));
  await reserve(env, 'u', site, at - 100000, paths);
  await acknowledge(env, 'u', site, at - 100000, 429, at);
  await reserve(env, 'u', site, at, paths);
  await acknowledge(env, 'u', site, at, 202, 0);
  const first = await center(env, 'u', site, {});
  assert.equal(first.rows.length, 30);
  assert.equal(first.more, true);
  assert.equal(first.stats[0].total, 200);
  assert.equal(first.rows[0].attempt, 2);
  assert.equal(first.rows[0].code, 202);
  assert.equal(first.stats[0].waiting, 100);
  assert.equal((await center(env, 'v', site, {})).rows.length, 0);
  assert.equal((await center(env, 'u', site, { filter: 'failed' })).rows[0].retry, 0);
  let calls = 0;
  global.fetch = async (url) => {
    calls++;
    const u = new URL(url);
    assert.ok(u.pathname.endsWith('GetUrlInfo'));
    return Response.json({
      d: { Url: u.searchParams.get('url'), IsPage: true, LastCrawledDate: '/Date(' + (at + 10) + ')/' },
    });
  };
  await Promise.all([checkReceipts(env, 'u'), checkReceipts(env, 'u')]);
  assert.equal(calls, 5);
  const next = await center(env, 'u', site, { lang: 'fr', filter: 'waiting' });
  assert.equal(next.stats[0].indexed, 0);
  assert.equal(next.rows[0].checks[1].state, 'recrawled');
  assert.equal(next.rows[0].due, at + 3 * day);
  assert.equal(interpret({ Url: 'wrong', IsIndexed: true }, site, at).state, 'unknown');
  assert.equal(interpret({ Url: site, IsIndexed: false }, site, at).state, 'not_indexed');
  assert.equal(interpret({ Url: site, IsPage: true, HttpStatus: 0 }, site, at).state, 'unknown');
  assert.equal(db.prepare('SELECT count(*) n FROM indexnow_receipts').get().n, 200);
});
test('External tracking never posts to IndexNow, checks tenant, URL and time, handles offline intervals', async (t) => {
  const { env } = await setup(t);
  const form = {
    action: 'track',
    at: Date.now() - 8 * day,
    site,
    url: site + 'ja/pages/page',
    confirmed: true,
  };
  const user = (values = {}) => indexNow(env, 'u', { ...form, ...values });
  global.fetch = async () => assert.fail('no request when registering');
  await assert.rejects(user({ url: site + 'products/x' }));
  await assert.rejects(user({ url: 'https://else.example/pages/x' }));
  await assert.rejects(user({ confirmed: false }));
  await assert.rejects(indexNow(env, 'u::reader', form));
  await user();
  assert.equal((await user()).rows.length, 1);
  global.fetch = async () => Response.json({ d: { Url: form.url, IsIndexed: true } });
  await checkReceipts(env, 'u');
  const row = (await user({ action: 'center' })).rows[0];
  assert.equal(row.due, form.at + 14 * day);
  assert.equal(row.checks[7].state, 'indexed');
  assert.equal(row.checks[1], undefined);
});
test('Scheduled source collection authenticates owner, validates signed connection, publishes only matched days and disconnects', async (t) => {
  const { env, db } = await setup(t);
  env.BING_CLOUD_URL = 'https://cloud.example.org/v1';
  env.BING_CLOUD_KEY = randomSecret();
  const stamp = dateAt(-2),
    calls = [];
  const files = ['News', 'WebAndChat', 'Images', 'Videos', 'Knowledge'].map((k, i) => ({
    name: 'example.org_SearchPerformanceOverview_' + k + '_' + dateAt().replaceAll('-', '_') + '.csv',
    text: '日期,点击次数,印象数,平均排名\n' + stamp + ',' + (i === 1 ? '4,98,10' : '0,0,'),
  }));
  global.fetch = async (url, o) => {
    if (String(url).includes('GetRankAndTrafficStats'))
      return Response.json({ d: [{ Date: stamp, Clicks: 4, Impressions: 98 }] });
    assert.equal(url, env.BING_CLOUD_URL);
    assert.equal(
      o.headers['x-studio-mac'],
      require('node:crypto')
        .createHmac('sha256', env.BING_CLOUD_KEY)
        .update(o.headers['x-studio-time'] + '\n' + o.body)
        .digest('base64'),
    );
    const { op, site: s, id } = JSON.parse(o.body);
    assert.equal(s, site);
    assert.equal(id.length, 64);
    calls.push(op);
    return Response.json(
      op === 'start'
        ? { state: 'authorizing', url: 'https://live.browser.run/test', expires: Date.now() + 300000 }
        : op === 'finish'
          ? { state: 'queued' }
          : op === 'disconnect'
            ? { state: 'off' }
            : { state: 'ready', completed: Date.now(), files },
    );
  };
  const call = (op, who = 'u') =>
    bingSources(env, who, {
      site_url: site,
      bing_site: site,
      kind: op ? 'cloud' : 'read',
      confirmed: true,
      op,
    });
  await assert.rejects(call('start', 'u::sub'));
  await call('start');
  assert.ok(!JSON.stringify(await call()).includes('browser.run'));
  await call('finish');
  const key = '@bing:cloud:v1',
    jobs = await read(env, 'u', key, []);
  jobs.value[0].due = 1;
  await put(env, 'u', key, jobs.value, jobs.updated);
  await pollBing(env, 'u');
  await pollBing(env, 'u');
  const result = await call();
  assert.equal(result.cloud.days, 1);
  assert.equal(result.snapshot.clicks, 4);
  assert.ok(!JSON.stringify(result.cloud).includes('binding'));
  await call('disconnect');
  assert.equal((await call()).cloud.state, 'off');
  assert.equal((await call()).snapshot.impressions, 98);
  assert.deepEqual(calls, ['start', 'finish', 'read', 'disconnect']);
});

test('Cloud collector bindings survive the API boundary without unrelated settings or client disclosure', async (t) => {
  const { bingCloudBindings } = require('../lib/seo/bing-cloud-bindings.ts');
  const { env } = await setup(t);
  const input = { BING_CLOUD_KEY: randomSecret(), BING_CLOUD_URL: 'https://cloud.example.org/v1/', unrelated: 'private' };
  assert.deepEqual(bingCloudBindings({ BING_CLOUD_KEY: input.BING_CLOUD_KEY }), {});
  assert.deepEqual(bingCloudBindings({ ...input, BING_CLOUD_URL: 'http://cloud.example.org/v1' }), {});
  const api = { ...env, ...bingCloudBindings(input) };
  assert.equal(api.unrelated, undefined);
  assert.equal(api.BING_CLOUD_URL, 'https://cloud.example.org/v1');
  const status = await bingSources(api, 'u', { kind: 'read', site_url: site });
  assert.deepEqual(status.cloud, { state: 'off' });
  assert.ok(!JSON.stringify(status).includes(input.BING_CLOUD_KEY));
  assert.equal((await bingSources({ ...api, profileRef: 'secondary' }, 'u', { kind: 'read', site_url: site })).cloud, null);
});
