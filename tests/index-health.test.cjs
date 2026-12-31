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
const {
  coverageDay,
  coverageBars,
  indexVerdict,
  indexGroup,
  ageDays,
  indexRate,
  mergeHistory,
  healthFlags,
  inspectionCSV,
  normalizeCheck,
  parseInspection,
} = require('../lib/seo/inspection.ts');
const site = 'https://example.org/',
  url = site + 'fr/blogs/a',
  today = '2025-05-27';
test('ratio cannot round a partial result to full coverage', () => {
  assert.equal(indexRate(994, 998), '99.60%');
  assert.equal(indexRate(1, 99999), '<0.01%');
  assert.equal(indexRate(99998, 99999), '>99.99%');
  assert.equal(indexRate(0, 0), '—');
  assert.equal(indexRate(6, 6), '100%');
});
test('undetermined verdicts, failed lookups and imported rows are distinct from known exclusions', () => {
  const result = parseInspection([
    { url, verdict: 'VERDICT_UNSPECIFIED', coverage_state: 'Submitted and indexed' },
    { url, error: 'timeout' },
    { url, verdict: 'NEUTRAL' },
    { url, verdict: 'FAIL' },
    { url, verdict: 'PASS' },
  ]);
  assert.deepEqual(
    result.map((x) => x.indexed),
    [null, null, false, false, true],
  );
  assert.equal(normalizeCheck({ status: 'timeout', indexed: false }).indexed, null);
  assert.equal(indexVerdict('Google 未知此 URL'), false);
  const parsed = inspectionCSV(
    site,
    'URL,索引状态\n/a,URL is unknown to Google\n/b,新状态\n/c,已索引\n/d,待检查',
  );
  assert.deepEqual(
    parsed.map((r) => r.indexed),
    [false, null, true],
  );
  const point = coverageDay(today, [...parsed, { pending: true }]);
  assert.deepEqual([point.total, point.indexed, point.unknown], [3, 1, 1]);
  assert.equal(coverageBars([point], 'no')[0].size, 1);
  assert.equal(coverageBars([point], 'unknown')[0].size, 1);
});
test('filtered bars use their own net difference and leave legacy reasons blank', () => {
  const yes = { indexed: true, status: '已索引' },
    no = { indexed: false, status: '未索引' };
  const points = [
    { date: '2025-05-25', parts: [['#ef4444', 1]], total: 1, indexed: 0 },
    coverageDay('2025-05-26', [yes, no, no]),
    coverageDay(today, [yes, yes, no]),
  ];
  for (const [mode, diff] of [
    ['all', 0],
    ['yes', 1],
    ['no', -1],
  ])
    assert.equal(coverageBars(points, mode)[2].delta, diff);
  const reasons = coverageBars(points, 'all', '未索引');
  assert.equal(reasons[0].missing, true);
  assert.equal(reasons[1].delta, 0);
  assert.equal(reasons[2].delta, -1);
});
test('only comparable checks produce gains and losses, unknown does not erase the prior verdict', () => {
  let state = { rows: [], series: [] };
  const add = (indexed, checked) => {
    state = mergeHistory(state.rows, [{ url, indexed, checked }], state.rows, state.series, today);
    assert.equal(state.series.length, 1);
    return state.rows[0];
  };
  assert.equal(add(true, '2025-05-01').change, undefined);
  assert.equal(add(null, '2025-05-03').change, undefined);
  const lost = add(false, '2025-05-05');
  assert.equal(lost.fromDate, '2025-05-01');
  assert.deepEqual(healthFlags(lost, today), ['stale', 'loss']);
  const still = add(false, '2025-05-19');
  assert.ok(healthFlags(still, today).includes('persistent'));
  assert.equal(add(true, '2025-05-02').indexed, false);
  assert.equal(add(true, today).change, 'gain');
  assert.deepEqual(healthFlags(state.rows[0], today), ['gain']);
  assert.deepEqual(healthFlags(add(null, today), today), ['unknown']);
});
test('pending rows, stale checks, language and page type use independent scopes', () => {
  assert.deepEqual(healthFlags({ pending: true }, today), ['pending']);
  assert.equal(ageDays('2025-02-30', today), null);
  assert.deepEqual(indexGroup(url), { language: 'fr', category: 'blogs' });
  assert.deepEqual(indexGroup(site + 'zh-cn/products/one'), { language: 'zh-cn', category: 'products' });
  assert.deepEqual(indexGroup(site + 'pages/one'), { language: 'root', category: 'pages' });
});
test('both automatic and manual work consume the shared allowance', () => {
  const { chooseBatch } = require('../lib/seo/coverage.ts');
  const plan = { limit: 1800, used: 1799, manual: 1, mode: 'priority' };
  assert.equal(chooseBatch([], [url], plan, today, 0).remaining, 0);
  const list = Array.from({ length: 20 }, (_, i) => site + i);
  const rows = [
    { url: site + 'old', checked: '2025-01-01', indexed: true },
    { url, checked: '2025-05-14', indexed: false, change: 'loss' },
  ];
  const selected = chooseBatch(rows, list, { ...plan, used: 0 }, today, 0).next;
  assert.equal(selected.length, 10);
  assert.equal(selected[0], url);
  assert.ok(selected.includes(site + 'old'));
});
test('background rotation uses only an enabled, due, registered site and calls the same gated tick', async () => {
  const router = require('../lib/seo/source-router.ts'),
    coverage = require('../lib/seo/coverage.ts'),
    store = require('../lib/seo/store.ts');
  const { runIndexRotation } = require('../lib/seo/index-rotation.ts');
  const originals = [router.registry, router.scopedSources, store.read, coverage.indexControl],
    calls = [];
  try {
    const plans = [
      { enabled: false },
      { enabled: true, date: store.dateAt(), used: 2, limit: 2 },
      { enabled: true, date: store.dateAt(), error: 'paused' },
    ];
    router.registry = async () => ({ value: { entries: plans.map((p, i) => ({ site: site + i + '/' })) } });
    router.scopedSources = async () => ({ scoped: true });
    store.read = async (env, owner, key) => ({ value: plans[Number(key.split('/').at(-2))] });
    coverage.indexControl = async (env, owner, b) => calls.push([env, owner, b]);
    await runIndexRotation({}, 'owner');
    assert.equal(calls.length, 0);
    plans.push({ enabled: true, date: '2025-01-01', used: 2, limit: 2 });
    await runIndexRotation({}, 'owner');
    assert.deepEqual(calls, [[{ scoped: true }, 'owner', { action: 'tick', site: site + '3/' }]]);
  } finally {
    [router.registry, router.scopedSources, store.read, coverage.indexControl] = originals;
  }
});
