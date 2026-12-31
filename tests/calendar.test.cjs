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
const { validDate, monthPage, pickInterval, spanDays } = require('../components/console/calendar-model.ts');

test('calendar uses Monday to Sunday rows, including adjacent months and leap days', () => {
  const december = monthPage('2026-12');
  assert.equal(december.previous, '2026-11');
  assert.equal(december.next, '2027-01');
  assert.equal(monthPage(december.next).previous, '2026-12');
  assert.equal(december.dates[0], '2026-11-30');
  assert.equal(december.dates.at(-1), '2027-01-03');
  assert.equal(december.dates.length, 35);
  assert.equal(monthPage('2021-02').dates.length, 28);
  assert.equal(monthPage('2026-11').dates.length, 42);
  assert.ok(monthPage('2024-02').dates.includes('2024-02-29'));
});

test('first click permits a single day, second click completes the ordered range', () => {
  const a = '2026-12-24', b = '2027-01-01';
  assert.deepEqual(pickInterval('', a), { start: a, end: a, anchor: a });
  assert.deepEqual(pickInterval(a, a), { start: a, end: a, anchor: '' });
  const expected = { start: a, end: b, anchor: '' };
  assert.deepEqual(pickInterval(a, b), expected);
  assert.deepEqual(pickInterval(b, a), expected);
  assert.equal(spanDays(a, b, a, b), 9);
  assert.equal(spanDays(a, a, a, b), 1);
});

test('manual date entry rejects malformed, impossible, reversed and out-of-bounds dates', () => {
  assert.ok(validDate('2024-02-29'));
  for (const input of ['2026-02-29', '2026-04-31', '2026-01', '', '2026-1-2', '2026-13-19']) {
    assert.equal(validDate(input), false);
  }
  const days = (a, b) => spanDays(a, b, '2025-01-01', '2026-06-30');
  assert.equal(days('2025-01-01', '2026-05-01'), 486);
  assert.equal(days('2025-01-01', '2026-05-02'), 0);
  assert.equal(days('2025-01-04', '2025-01-03'), 0);
  assert.equal(days('2024-12-31', '2025-01-04'), 0);
  assert.equal(days('2026-06-30', '2026-07-01'), 0);
  assert.equal(days('2026-02-29', '2026-03-01'), 0);
  assert.equal(days('2026-03-07', '2026-03-09'), 3);
});
