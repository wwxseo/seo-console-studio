const { test } = require('node:test'),
  assert = require('node:assert/strict');
const ts = require('typescript'),
  fs = require('node:fs');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: {
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    f,
  );
const { rankReport, rankWindows } = require('../lib/seo/computed.ts');
const {
  rankURL,
  rankStart,
  rankBuckets,
  bucketPoints,
  sampleLevel,
  rankSignals,
  rankBand,
} = require('../lib/seo/rank-model.ts');
const { check } = require('../lib/seo/provider.ts');
const { dateAt } = require('../lib/seo/store.ts');
const { period, prior } = require('../lib/seo/source-query.ts');
const site = 'https://example.org/',
  last = dateAt(-4);
const fake = (read) => ({ live: true, read, info: { unavailable: [], truncated: false } });
test('rank windows anchor at the latest available final date before any query filter', async () => {
  const q = fake(async (d, r) => {
    assert.deepEqual(d, ['date']);
    return [{ date: last }, { date: dateAt(-2, last) }];
  });
  const a = await rankWindows(q, { days: 28 }, dateAt(-1));
  assert.deepEqual(a.current, period(28, last));
  assert.deepEqual(a.previous, prior(a.current));
  assert.equal((await rankWindows(q, { months: 12 }, dateAt(-1))).previous, null);
});
test('custom tracking never compares partial or future periods', async () => {
  const q = fake(async () => [{ date: last }]);
  assert.equal((await rankWindows(q, { days: 28, end_date: dateAt(-440) }, dateAt(-1))).previous, null);
  await assert.rejects(rankWindows(q, { end_date: dateAt(-1) }, dateAt(-1)), /尚未结算/);
  await assert.rejects(rankWindows(q, { days: 90, end_date: dateAt(-411) }, dateAt(-1)), /历史范围/);
  await assert.rejects(
    rankWindows(
      fake(async () => []),
      {},
      dateAt(-1),
    ),
    /最近两周/,
  );
  assert.equal(rankStart('2024-02-29', 12), '2023-03-01');
  assert.equal(rankStart('2024-08-31', 6), '2024-03-01');
});
test('detailed rank controls are opt-in and validated', () => {
  const run = (a) => check('get_rank_tracking', { site_url: site, ...a });
  run({ days: 90, limit: 100 });
  run({ days: 1, limit: 1000, insights: true, country: 'usa', device: 'MOBILE', end_date: last });
  for (const arg of [
    { limit: 101 },
    { country: 'usa' },
    { insights: true, months: 6, days: 30 },
    { insights: true, country: '@@@' },
    { insights: true, device: 'anything' },
  ])
    assert.throws(() => run(arg));
});
test('large watchlists, escaped terms, keyword exclusions, device and country apply to every series', async () => {
  const a = period(365, last),
    calls = [],
    words = Array.from({ length: 160 }, (_, i) => 'q+' + i);
  const q = fake(async (d, r, limit, filters) => {
    calls.push({ d, r, filters });
    assert.equal(r, a);
    assert.equal(filters[0].expression, 'usa');
    assert.equal(filters[1].expression, 'MOBILE');
    assert.ok(filters[2].expression.includes('q\\+'));
    return [];
  });
  const res = await rankReport(
    q,
    a,
    null,
    words,
    { insights: true, limit: 1000, country: 'USA', device: 'MOBILE' },
    [{ name: 'demo', rules: ['q'], exclude: [{ type: 'exact', value: 'q+1' }] }],
  );
  assert.equal(res.keywords.length, 160);
  assert.equal(res.truncated, false);
  assert.ok(calls.filter((c) => c.d.includes('date')).length >= 3);
  assert.deepEqual(res.keywords[1].groups, []);
  assert.deepEqual(res.keywords[0].groups, ['demo']);
  assert.equal(res.prev_distribution, null);
  assert.equal(res.keywords[2].prev_clicks, null);
});
test('rank daily gaps remain gaps, page fragments combine before top URL selection', async () => {
  const a = period(28, last),
    b = prior(a),
    r = { query: 'example', impressions: 100, position: 4, clicks: 2, ctr: 2 };
  const q = fake(async (d, range) => {
    if (d.includes('date'))
      return [
        { ...r, date: last },
        { ...r, date: dateAt(-3, last) },
      ];
    if (d.includes('page'))
      return range === a
        ? [
            { ...r, page: site + 'a#1' },
            { ...r, page: site + 'b', clicks: 3 },
            { ...r, page: site + 'a#2' },
          ]
        : [{ ...r, page: site + 'b' }];
    return [{ ...r, position: range === a ? 4 : 11 }];
  });
  const res = await rankReport(q, a, b, ['example'], { insights: true });
  const row = res.keywords[0];
  assert.equal(row.page, site + 'a');
  assert.equal(row.prev_page, site + 'b');
  assert.equal(row.pages[0].clicks, 4);
  assert.equal(row.observed_days, 2);
  assert.equal(row.position_change, -7);
  assert.deepEqual(row.trend.slice(-4), [4, null, null, 4]);
  const v = rankSignals(row, row.page, 28, true);
  assert.equal(v.pageState, 'takeover');
  assert.equal(v.level, 'thin');
  assert.ok(!v.flags.includes('entered'));
  const old = (await rankReport(q, a, b, ['example'], {})).keywords[0];
  assert.equal(old.page, site + 'b');
  assert.equal(old.daily, undefined);
});
test('heatmap weights positions by impressions and keeps missing days empty', () => {
  const list = [
    ['2024-02-28', 2, 1, 10],
    ['2024-02-29', 8, 0, 30],
  ];
  const daily = bucketPoints(list, rankBuckets('2024-02-27', '2024-03-01', 'day'));
  assert.deepEqual(
    daily.map((x) => x.position),
    [null, 2, 8, null],
  );
  for (const unit of ['week', 'month']) {
    const [a] = bucketPoints(list, rankBuckets('2024-02-27', '2024-03-01', unit));
    assert.equal(a.position, 6.5);
    assert.equal(a.clicks, 1);
    assert.equal(a.impressions, 40);
  }
});
test('sample thresholds, movements, top-ten crossings and multi-page hints', () => {
  assert.deepEqual(
    [0, 1, 9, 10, 49, 50, 199, 200].map((n) => sampleLevel(n, 10, 28)),
    ['none', 'thin', 'thin', 'low', 'low', 'fair', 'fair', 'high'],
  );
  const row = {
    position: 10.1,
    prev_position: 7,
    position_change: 3.1,
    recent_impressions: 120,
    impressions: 120,
    prev_impressions: 200,
    observed_days: 12,
    last_day: last,
    page: site + 'a',
    prev_page: site + 'b',
    pages: [{ impressions: 60 }, { impressions: 40 }],
    page_impressions: 100,
  };
  const flags = rankSignals(row, site + 'b', 28, true).flags;
  for (const k of ['exited', 'near', 'drop', 'competition', 'mismatch', 'switched'])
    assert.ok(flags.includes(k), k);
  assert.equal(rankBand(row, 'ten'), false);
  assert.equal(rankBand(row, 'twenty'), true);
  assert.equal(rankSignals({ ...row, prev_impressions: 5 }, '', 28, true).flags.includes('drop'), false);
  assert.equal(rankSignals(row, '', 28, true, false).flags.includes('drop'), false);
  assert.equal(
    rankSignals(
      { ...row, position: 10, prev_position: 11, position_change: -1, clicks: 0 },
      '',
      28,
      true,
    ).flags.includes('quiet'),
    true,
  );
  const daily = [18, 11, 4].map((d, i) => [dateAt(-d, last), 6 - i, 1, 20]);
  assert.ok(rankSignals({ ...row, daily }, '', 28, true).flags.includes('rising'));
});
test('targets stay inside the tracked property and ignore fragments', () => {
  assert.equal(rankURL('/guide#spec', site), site + 'guide');
  assert.equal(rankURL('https://fr.example.org/p', 'sc-domain:example.org'), 'https://fr.example.org/p');
  for (const v of [
    'not a path',
    'https://other.example.com/',
    'javascript:void(0)',
    'https://x@example.org/',
    'https://example.org.evil.example/',
  ])
    assert.equal(rankURL(v, site), '');
  assert.equal(rankURL('/other', site + 'fr/'), '');
});
