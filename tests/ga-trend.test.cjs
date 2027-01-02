const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, f);
const { gaCalendar, gaSeries, gaCardValues, gaCards } = require('../components/console/ga-trend.ts');
const { tileTrend } = require('../components/console/gsc-trend.ts');

test('GA4 calendar orders sparse daily results without changing exports or inventing zeroes', () => {
  const rows = [{date:'2024-03-01', sessions:0}, {date:'2024-02-28', sessions:15}];
  const days = gaCalendar(rows, '2024-02-28', '2024-03-02');
  assert.deepEqual(days.map(r => r.date), ['2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02']);
  assert.deepEqual(tileTrend(days, 'sessions').values, [15, null, 0, null]);
  assert.deepEqual(gaSeries(days, 'sessions', [], '2024-02-24').map(r => r.now), [15, null, 0, null]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sessions, 0);
});
test('GA4 compares by date offset even if a day is absent from either period', () => {
  const days = gaCalendar([{date:'2026-01-02', activeUsers:9}], '2025-12-31', '2026-01-03');
  const prior = [{date:'2025-11-03', activeUsers:0}, {date:'2025-11-01', activeUsers:6}];
  const lines = gaSeries(days, 'activeUsers', prior, '2025-11-01');
  assert.deepEqual(lines.map(r => r.before), [6, null, 0, null]);
  assert.deepEqual(lines.map(r => r.now), [null, null, 9, null]);
  assert.equal(lines[2].beforeDate, '2025-11-03');
});
test('GA4 compares interval totals for all eight cards, including unique users', () => {
  assert.deepEqual(gaCards, ['sessions','activeUsers','screenPageViews','engagementRate','avgSeconds','whatsapp_click','form_start','keyEvents']);
  for (const key of gaCards) {
    assert.deepEqual(gaCardValues({[key]:40}, {[key]:50}, key), {value:40,before:50,diff:-20});
    assert.equal(gaCardValues({[key]:0}, {[key]:50}, key).diff,-100);
    assert.equal(gaCardValues({[key]:3}, {[key]:0}, key).diff,null);
    assert.equal(gaCardValues({[key]:0}, undefined, key).diff,null);
    assert.equal(gaCardValues(undefined, {[key]:25}, key).diff,null);
  }
});
test('GA4 single day and rate metrics keep real values, isolated points and invalid gaps', () => {
  const days = gaCalendar([{date:'2026-07-05',keyEvents:0,bounceRate:.45}], '2026-07-05','2026-07-05');
  assert.equal(tileTrend(days,'keyEvents').dots.length,1);
  assert.equal(gaSeries(days, 'bounceRate', [], '')[0].now,.45);
  assert.equal(gaSeries([{date:'2026-07-05', bounceRate:NaN}], 'bounceRate', [], '')[0].now,null);
  assert.deepEqual(gaCalendar([], '2026-04-10','2026-04-09'), []);
});
