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
