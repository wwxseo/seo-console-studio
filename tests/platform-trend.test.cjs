const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, f);
const { cloudCalendar, crawlerCalendar, crawlerSummary } = require('../components/console/platform-trend.ts');

test('Crawler status metrics keep client errors separate from missing days and observed zeroes', () => {
  const date = '2026-07-04';
  const rows = [
    { date, status: 200, path: '/a', visits: 9 },
    { date, status: 301, path: '/b', visits: 3 },
    { date, status: 404, path: '/a', visits: 2 },
    { date, status: 429, path: '/a', visits: 1 },
    { date, status: 503, path: '/c', visits: 7 },
  ];
  assert.deepEqual(crawlerSummary(rows), { visits: 22, urls: 3, ok: 9, redirect: 3, clientError: 3, error: 7 });
  const [gap, zero, all] = crawlerCalendar(rows, date, 3, ['2026-07-02'], 'all');
  assert.deepEqual(gap, { date: '2026-07-02', missing: true });
  assert.equal(zero.visits, 0);
  assert.equal(zero.filtered4xx, 0);
  assert.equal(all.missing, undefined);
  assert.equal(all.filtered4xx, 3);
  assert.equal(all.visits, 22);
  const [filtered] = crawlerCalendar(rows, date, 1, [], 'clientError');
  assert.equal(filtered.urls, 1);
  assert.equal(filtered.visits, 3);
  assert.equal(filtered.filtered5xx, 0);
  assert.equal(filtered.clientError, 3);
});

test('Operations use UTC+8, last daily or retry snapshot and valid backup changes', () => {
  const at = Date.parse('2026-05-30T16:00:00Z');
  const days = cloudCalendar({ operations: [
    { kind: 'retry', ok: true, at: at + 100, complete: 8, failed: 0, warnings: 1 },
    { kind: 'daily', ok: false, reason: 'collect', at, complete: 6, failed: 2, warnings: 1 },
    { kind: 'daily', ok: false, reason: 'connection', at: at + 500, complete: 0, failed: 0, warnings: 0 },
    { kind: 'backup', ok: true, at: at - 1, changed: 4 },
    { kind: 'backup', ok: false, at: at - 2, changed: 9 },
    { kind: 'backup', ok: true, at: at - 3, changed: 0 },
  ] }, at + 800);
  assert.deepEqual(days, [
    { date: '2026-05-30', runs: 3, failures: 1, changes: 4 },
    { date: '2026-05-31', runs: 3, failures: 2, at: at + 100, complete: 8, failed: 0, warnings: 1 },
  ]);
});

test('Storage only uses measured days, with current counters taking precedence and missing days left open', () => {
  const at = Date.parse('2026-06-02T10:00:00Z');
  assert.deepEqual(cloudCalendar({}, at), []);
  const days = cloudCalendar({
    samples: [{ day: '2026-04-01', bytes: 1024 }, { day: '2026-05-31', bytes: 1572864 }],
    current: { day: '2026-06-02', total: 25, complete: 25, failed: 0, warnings: 0 },
    operations: [{ kind: 'daily', at, ok: false, reason: 'collect', complete: 23, failed: 2, warnings: 1 }],
  }, at);
  assert.equal(days.length, 3);
  assert.equal(days[0].mib, 1.5);
  assert.deepEqual(days[1], { date: '2026-06-01' });
  assert.equal(days[2].complete, 25);
  assert.equal(days[2].failed, 0);
  assert.equal(days[2].warnings, 0);
  assert.equal(days[2].mib, undefined);
});
