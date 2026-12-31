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
const { assess, queryLoss, validPoint, observedSlope, meanPoint } = require('../lib/seo/decay-model.ts');
const { decayReport, monthIntervals } = require('../lib/seo/page-reports.ts');
const { buildMonthRows, monthIdentity } = require('../components/console/monthly.ts');
const p = (clicks, impressions = 1000, position = 5) => ({ clicks, impressions, position });
const s = (...v) => v.map((n) => (n == null ? null : p(n)));
test('newer pages qualify without a record in the first calendar month', () => {
  const r = assess(s(null, null, null, 100, 80, 25));
  assert.equal(r.level, 'severe');
  assert.equal(r.start, 3);
  assert.equal(r.width, 2);
  assert.equal(r.clicks_lost, 65);
  assert.equal(r.drop_pct, 72.2);
  assert.equal(assess(s(null, null, 100, 70, 50, 38)).level, 'severe');
  assert.equal(assess(s(95, 90, null, 45, 40, 42)).level, 'stable');
  assert.equal(assess(s(5, 6, 200, 5, 6, 7)).level, 'stable');
});
test('severity, consecutive drops, rebound and thresholds are distinct', () => {
  assert.equal(assess(s(100, 90, 80)).level, 'continuous');
  assert.equal(assess(s(100, 102, 80)).level, 'decline');
  assert.equal(assess(s(100, 98, 90)).level, 'mild');
  assert.equal(assess(s(100, 90, 50)).level, 'severe');
  assert.equal(assess(s(100, 40, 44)).level, 'recovering');
  assert.equal(assess(s(100, 40, 44)).priority, 0);
  assert.equal(assess(s(8, 7, 5)).level, 'stable');
  assert.equal(assess(s(8, 7, 5), 1).level, 'continuous');
  assert.equal(assess(s(100, 60), 5, true).level, 'sudden');
  assert.equal(assess(s(100, 61), 5, true).level, 'decline');
  assert.equal(assess(s(100, 120), 5, true).level, 'stable');
});
test('no invented zero after a missing response and no rank inferred from missing positions', () => {
  for (const row of [s(100, 80, null), s(100, null, 50), s(null, 60, 10), s(1, 2, 0)]) {
    assert.equal(assess(row).level, 'insufficient');
    assert.equal(assess(row).clicks_lost, null);
  }
  assert.equal(validPoint(p(0, 0)), null);
  assert.equal(assess(s(100, 80, 0)).drop_pct, 100);
  assert.equal(observedSlope(s(null, 100, null, 50)), -25);
  assert.equal(meanPoint(p(10, 100, 2), p(40, 300, 6)).position, 5);
  assert.equal(assess([p(100), p(80), p(30, 500, 10)]).signal, 'ranking');
  assert.equal(assess([p(100), p(80), p(30, 500, null)]).signal, 'visibility');
  assert.equal(assess(s(100, 80, 30)).signal, 'ctr');
});
test('term comparison normalizes the two-month baseline and excludes unobserved terms', () => {
  const a = new Map([
      ['visible', p(8)],
      ['hidden', p(4)],
    ]),
    b = new Map([['visible', p(6)]]),
    c = new Map([['visible', p(2)]]);
  const r = queryLoss([a, b, c]);
  assert.equal(r.unmatched, 1);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].lost, 5);
  assert.equal(queryLoss([a, c]).items[0].lost, 6);
});
test('report uses the same snapshot and locale rules as heatmap, retains signed and positive loss fields', async () => {
  const site = 'https://example.org/',
    pages = ['caf%C3%A9/', 'en/guide', 'other'].map((x) => site + x);
  const urls = new Set([site + 'café', site + 'en/guide']);
  const end = '2026-05-08',
    periods = monthIntervals(end, 3);
  assert.deepEqual(
    periods.map((r) => r.end),
    ['2026-02-28', '2026-03-31', '2026-04-30'],
  );
  const q = {
    info: { truncated: false },
    read: async (_, range) =>
      pages.map((page) => ({ ...p([100, 70, 25][periods.findIndex((x) => x.start === range.start)]), page })),
  };
  const report = await decayReport(q, end, { exclude_locale_prefix: true }, urls);
  const visible = buildMonthRows(
    pages.map((page) => ({ page })),
    [],
    [],
    'clicks',
    new Set([...urls].map(monthIdentity)),
    true,
  );
  assert.deepEqual(
    report.declining_pages.map((x) => x.page),
    visible.map((x) => x.page),
  );
  assert.equal(report.page_count, 1);
  assert.equal(report.sitemap_filter_status, 'applied');
  const r = report.declining_pages[0];
  assert.deepEqual([r.clicks_lost, r.drop_pct, r.delta_clicks, r.delta_pct], [75, 75, -75, -75]);
  assert.equal((await decayReport(q, end, { sitemap_only: false, limit: 1 }, urls)).total_clicks_lost, 225);
  assert.equal((await decayReport(q, end, { min_clicks_lost: 80 }, urls)).total_decay_count, 0);
  assert.equal((await decayReport(q, end, {}, new Set())).sitemap_filter_status, 'not_configured');
});
