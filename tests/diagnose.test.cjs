const { test } = require('node:test'),
  assert = require('node:assert/strict');
const ts = require('typescript'),
  fs = require('node:fs');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    f,
  );
const { candidates, locale, compareDays, diagnose } = require('../components/console/diagnose.ts');
const site = 'https://example.org/',
  urls = ['blogs/a', 'blogs/b'].map((x) => site + x);
const item = (page, impressions = 20, position = 5) => ({
  page,
  impressions,
  position,
  query: 'topic',
  clicks: 1,
});
test('ignore fragments, retain mixed intent candidates, never invent property totals', () => {
  const r = candidates(
    site,
    false,
    [item(urls[0]), item(urls[0] + '#part', 500), item(site + 'products/a'), item(site + 'low', 1)],
    10,
  );
  assert.equal(r.length, 1);
  assert.equal(r[0].volume, 40);
  assert.equal(r[0].total_impressions, null);
  assert.ok(r[0].fragment);
  assert.equal(candidates(site, false, [item(urls[0]), item(site + 'b#part')], 10).length, 0);
});
test('separate locale paths and language subdomains', () => {
  assert.equal(locale(site + 'es/products/one', site), 'es');
  assert.equal(locale(site + 'pt-BR/a', site), 'pt-br');
  assert.equal(locale('https://ja.example.org/a', 'sc-domain:example.org'), 'ja');
  assert.equal(candidates(site, true, [item(urls[0]), item(site + 'ja/b')], 10).length, 0);
});
const days = Array.from({ length: 90 }, (_, i) => ({
  date: String(i + 100),
  pages: new Map(urls.map((u, j) => [u, item(u, 10, 4 + ((i + j) % 2) * 2)])),
}));
test('sparse days, missing days and near ties break continuity', () => {
  for (const gap of [
    {},
    {
      pages: new Map([
        [urls[0], item(urls[0], 1)],
        [urls[1], item(urls[1])],
      ]),
    },
    { pages: new Map(urls.map((u) => [u, item(u)])) },
  ]) {
    assert.equal(compareDays([days[0], gap, days[1]], urls).changes, null);
  }
  assert.equal(compareDays(days, urls).changes, 89);
});
test('frequent switches alone do not justify a loss or an estimate', () => {
  const pages = urls.map((url) => ({ url, type: 'article' })),
    total = days.map((d) => ({ date: d.date, position: 5, impressions: 20, clicks: 3 }));
  const run = (partial = false) => diagnose(days, pages, total, urls[0], partial);
  assert.equal(run().gain, '—');
  total.slice(-28).forEach((r) => (r.clicks = 1));
  assert.equal(run().risk, '高风险待核实');
  assert.match(run().gain, /\d+–\d+/);
  assert.equal(run(true).gain, '—');
  assert.equal(run(true).risk, '证据不足');
  pages[1].type = 'product';
  assert.equal(run().risk, '可能互补');
});
test('a winner missing from the other day cannot switch', () => {
  const third = site + 'blogs/c';
  const next = { pages: new Map([[third, item(third, 12, 3)], [urls[1], item(urls[1], 10, 7)]]) };
  assert.equal(compareDays([days[0], next], [...urls, third]).changes, null);
});
